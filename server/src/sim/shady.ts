import { HQ_LEGAL, POLITICS, PEEK_CAUGHT_P, PEEK_COST_RATE, PEEK_FINE_MULT, openBid, specOfKey, tenderById, dayOfTick, HIDDEN_LAPSE_DAYS, BRIBE_TRAIL_DAYS, BRIBE_TRAIL_P, CUT_FINE_DAYS, CUT_REP, cutDefOf, CATEGORY_BY_ID, EXPOSE_REP, GANG_EXPOSE_P, OFFICIAL_AUDIT_MULT, OFFICIAL_EXPOSE_P, TIE_FEE, directPenalty, gangFee, stationById, ACCT_DEPTS, AUDIT_DAILY_P, AUDIT_PENALTY, AUDIT_REP, EVASION, SEIZURE_DAILY_P, SEIZURE_FINE_DAYS, SEIZURE_REP, SEIZURE_STOCK, TICKS_PER_DAY, UNDERCURRENT, type DayStats, type MallState } from "@coidle/shared";
import { applyIndexDelta } from "./events";
import { createRng, hash32 } from "./rng";
import { addLog } from "./state";

// 暗潮湧動：逃漏稅、查緝、追徵、走私查扣。每日結算在報稅之後呼叫。

function say(s: MallState, text: string): void {
  addLog(s, "warn", text);
  if (s.today.systemNotes.length < 8) s.today.systemNotes.push(text);
}

/** 稅務調查：有漏報的帳就追徵（含加算稅），分期扣到繳清 */
export function auditMall(s: MallState): boolean {
  const sh = s.shady;
  if (!sh || !sh.hidden || sh.hidden <= 0) return false;
  const tier = sh.hiddenTier ?? 1;
  const total = Math.round(sh.hidden * (1 + AUDIT_PENALTY[tier]!));
  sh.debt = (sh.debt ?? 0) + total;
  sh.hidden = 0;
  sh.hiddenTier = 0;
  sh.evade = 0;
  sh.auditUntil = s.tick + TICKS_PER_DAY;
  if (AUDIT_REP[tier]) applyIndexDelta(s, "localRep", AUDIT_REP[tier]!);
  say(s, `🕵️ 稅務調查官上門，認定漏報。追徵本稅與加算稅共 ¥${total.toLocaleString("en-US")}，繳清前每天從現金扣。`);
  return true;
}

export function shadyDaily(s: MallState, day: number, closed: DayStats): void {
  if (!UNDERCURRENT.enabled) return;
  cutsDaily(s, day);
  groupDaily(s, day);
  if (s.hq) return;
  if (s.ties) tiesDaily(s, day);
  if (!s.shady) return;
  const sh = s.shady;
  // 1. 短報：當天的所得與銷項稅少報一部分，省下的稅記在帳外
  const tier = sh.evade ?? 0;
  if (tier > 0) {
    const frac = EVASION[tier]!.hide;
    const pretax = closed.revenue + closed.rentIncome - closed.outTax - (closed.purchases - closed.inTax) - (closed.fixed - closed.fixedCredit) - closed.repairs;
    const hide = Math.max(0, pretax) * frac;
    const tax = closed.outTax * frac;
    if (s.consolidated) s.consolidatedProfit = (s.consolidatedProfit ?? 0) - hide;
    else s.tax.fy.profit -= hide;
    s.tax.quarter.outputTax -= tax;
    sh.hidden = (sh.hidden ?? 0) + hide * 0.3 + tax;
    sh.hiddenTier = Math.max(sh.hiddenTier ?? 0, tier) as 1 | 2 | 3;
  }
  if (sh.hidden) sh.hidden *= 1 - 1 / HIDDEN_LAPSE_DAYS;
  // 2. 查緝：做得越大越容易被盯上；會計部降低機率
  if ((sh.hidden ?? 0) > 0) {
    const rng = createRng(hash32(s.seed ^ 0x7a3d, day));
    if (rng.chance(AUDIT_DAILY_P[sh.hiddenTier ?? 1]! * ACCT_DEPTS[sh.acct ?? 0]!.risk * (s.ties?.official ? OFFICIAL_AUDIT_MULT : 1))) auditMall(s);
  }
  // 3. 追徵款分期扣
  if ((sh.debt ?? 0) > 0) {
    const pay = Math.min(sh.debt!, Math.max(0, s.funds));
    s.funds -= pay;
    sh.debt = sh.debt! - pay;
  }
  // 4. 走私與假貨被查扣
  const g = sh.smuggle ?? 0;
  if (g >= 2 && createRng(hash32(s.seed ^ 0x51c3, day)).chance(SEIZURE_DAILY_P[g]!)) {
    for (const shop of s.shops) shop.stock = Math.floor(shop.stock * (1 - SEIZURE_STOCK));
    const fine = Math.min(Math.max(0, s.funds), Math.round(closed.purchases * SEIZURE_FINE_DAYS));
    s.funds -= fine;
    applyIndexDelta(s, "localRep", SEIZURE_REP[g]!);
    sh.smuggle = 0;
    sh.auditUntil = s.tick + TICKS_PER_DAY;
    say(s, `🚓 來路不明的貨被查扣，庫存被搬走一部分，罰款 ¥${fine.toLocaleString("en-US")}。`);
  }
}

function pay(s: MallState, amount: number): number {
  const p = Math.min(Math.max(0, s.funds), Math.round(amount));
  s.funds -= p;
  return p;
}

const yen = (n: number): string => `¥${n.toLocaleString("en-US")}`;

/** 這座商場違反暴力團排除規定時是否直接受罰（看所在地） */
export function penalizedDirectly(s: MallState): boolean {
  const food = s.shops.some((x) => CATEGORY_BY_ID[x.category]?.group === "food");
  return directPenalty(stationById(s.site?.station), food);
}

function officialExposed(s: MallState): void {
  const fine = pay(s, TIE_FEE.official * 250);
  applyIndexDelta(s, "localRep", EXPOSE_REP.official);
  scandalize(s, dayOfTick(s.tick));
  s.ties = { ...s.ties, official: false, guild: false, bribedUntil: 0 };
  s.shady = { ...s.shady, auditUntil: s.tick + TICKS_PER_DAY };
  say(s, `⚖️ 行賄案立案偵辦，罰款 ${yen(fine)}，商場名聲重挫。`);
}

/** 月費、糾纏與東窗事發 */
export function tiesDaily(s: MallState, day: number): void {
  const t = s.ties!;
  const rng = createRng(hash32(s.seed ^ 0x19c7, day));
  if (t.guild) pay(s, TIE_FEE.guild);
  if (t.official) {
    pay(s, TIE_FEE.official);
    if (rng.chance(OFFICIAL_EXPOSE_P)) officialExposed(s);
  } else if ((t.bribedUntil ?? 0) > day && rng.chance(BRIBE_TRAIL_P)) officialExposed(s);
  if (t.gang !== undefined) {
    pay(s, gangFee(t.gang, day));
    if (!rng.chance(GANG_EXPOSE_P)) return;
    if (penalizedDirectly(s)) {
      const fine = pay(s, TIE_FEE.gang * 150);
      applyIndexDelta(s, "localRep", EXPOSE_REP.gangPenalty);
      s.ties = { ...s.ties, gang: undefined, guild: false };
      say(s, `🚨 支付保護費被查獲，本館位在重點取締區域，直接裁罰 ${yen(fine)}。`);
    } else if (s.ties?.warned === undefined || day - s.ties.warned > 365) {
      s.ties = { ...s.ties, warned: day };
      say(s, "⚠️ 公安委員會發出勸告：停止與暴力團的往來。再被查到就會公開商場名稱。");
    } else {
      applyIndexDelta(s, "localRep", EXPOSE_REP.gangPublic);
      scandalize(s, day);
      s.ties = { ...s.ties, gang: undefined, guild: false };
      say(s, "📰 不聽勸告、繼續往來，商場名稱被公開，往來廠商紛紛切割。");
    }
  }
}

/** 主動斷絕往來或自首。回傳付出的金額 */
export function quitTie(s: MallState, kind: "gang" | "official" | "guild", day: number, confess: boolean): number {
  if (kind === "guild") {
    s.ties = { ...s.ties, guild: false };
    return 0;
  }
  if (kind === "gang") {
    // 主動切割：直罰區域自首減免一半；其他地區不罰，但對方會上門糾纏一天
    const fine = penalizedDirectly(s) ? pay(s, TIE_FEE.gang * 15) : 0;
    s.ties = { ...s.ties, gang: undefined };
    s.rowdy = { from: s.tick, until: s.tick + TICKS_PER_DAY, caught: false };
    applyIndexDelta(s, "localRep", -2);
    say(s, "✋ 斷了保護費。對方不甘心，今天上門糾纏。");
    return fine;
  }
  if (!confess) {
    s.ties = { ...s.ties, official: false, bribedUntil: day + BRIBE_TRAIL_DAYS };
    return 0;
  }
  const fine = pay(s, TIE_FEE.official * 20);
  applyIndexDelta(s, "localRep", EXPOSE_REP.confess);
  s.ties = { ...s.ties, official: false, bribedUntil: 0 };
  say(s, `🙇 主動向檢方說明，繳納 ${yen(fine)}，事情就此了結。`);
  return fine;
}

/** 事業的捷徑：每天多賺一點，偶爾被查獲（罰款、掉口碑、停掉捷徑） */
export function cutsDaily(s: MallState, day: number): void {
  for (const vkey of Object.keys(s.cuts ?? {})) {
    const def = cutDefOf(vkey);
    const v = (s.ventures as Record<string, { last?: { revenue?: number }; cash?: number; profit?: number } | undefined> | undefined)?.[vkey];
    if (!def || !v) {
      delete s.cuts![vkey];
      continue;
    }
    const revenue = Math.max(0, v.last?.revenue ?? 0);
    const extra = Math.round(revenue * def.gain);
    if (v.cash !== undefined) v.cash += extra;
    else s.funds += extra;
    if (createRng(hash32(s.seed ^ 0x6b21, day * 131 + vkey.length + vkey.charCodeAt(0))).chance(def.expose)) {
      groupPay(s, revenue * CUT_FINE_DAYS * legalOf(s).fineMult);
      scandalize(s, day);
      applyIndexDelta(s, "localRep", CUT_REP);
      delete s.cuts![vkey];
      say(s, `📰 ${def.news}。罰款、商譽受損，這條捷徑只能收手。`);
    }
  }
}

const legalOf = (s: MallState) => HQ_LEGAL[s.hqLegal ?? 0] ?? HQ_LEGAL[0]!;

/** 出醜聞：股權估值打折幾天（有法務本部比較快收場） */
export function scandalize(s: MallState, day: number): void {
  s.scandal = Math.max(s.scandal ?? 0, day + legalOf(s).scandalDays);
}

/** 集團層的花費：本部從集團庫出，商場從自己的資金出。回傳實付 */
export function groupPay(s: MallState, amount: number): number {
  if (!s.hq || !s.group) return pay(s, amount);
  const p = Math.min(Math.max(0, s.group.treasury ?? 0), Math.round(amount));
  s.group.treasury = (s.group.treasury ?? 0) - p;
  return p;
}
export const groupCash = (s: MallState): number => (s.hq ? (s.group?.treasury ?? 0) : s.funds);

/** 集團法務本部的薪水、政界人脈的效期與東窗事發 */
export function groupDaily(s: MallState, day: number): void {
  if (!s.group) return;
  const wage = legalOf(s).wage;
  if (wage > 0) groupPay(s, wage);
  const p = s.politics;
  if (!p) return;
  if (p.until <= day) {
    delete s.politics;
    say(s, "🗳️ 改選了，之前經營的政界人脈得重新來過。");
    return;
  }
  const def = POLITICS[p.level];
  if (def && def.expose > 0 && createRng(hash32(s.seed ^ 0x3fa9, day)).chance(def.expose)) {
    groupPay(s, def.cost * 3 * legalOf(s).fineMult);
    scandalize(s, day);
    delete s.politics;
    say(s, "📰 政治資金的流向被起底，集團上了版面。");
  }
}

/** 打探標案底價：知道對手最高分，偶爾被抓 */
export function peekTender(s: MallState, kind: string, tenderId: string, day: number): string | null {
  const spec = specOfKey(kind);
  const tender = tenderById(tenderId);
  if (!spec || !Object.hasOwn(s.ventures ?? {}, kind) || !tender || tender.kind !== spec.kind || tender.closes < day) return "沒有這份可以投的標案";
  const cost = Math.round(tender.budget * PEEK_COST_RATE);
  if (groupCash(s) < cost) return "資金不足";
  groupPay(s, cost);
  if (createRng(hash32(s.seed ^ 0x51ee, day * 31 + tender.id.length + tender.closes)).chance(PEEK_CAUGHT_P)) {
    groupPay(s, cost * PEEK_FINE_MULT * legalOf(s).fineMult);
    scandalize(s, day);
    say(s, `🚨 打探「${tender.title}」底價被發現，挨罰又上新聞。`);
    return null;
  }
  const best = openBid(tender, { tenderId: tender.id, price: tender.budget, deposit: 0, quality: 0, credit: 0, at: day, nonce: 0 }).ranking.filter((x) => !x.player)[0];
  say(s, best ? `🕵️ 「${tender.title}」：最有力的對手是 ${best.name}，評分約 ${best.score}。` : `🕵️ 「${tender.title}」目前沒有像樣的對手。`);
  return null;
}
