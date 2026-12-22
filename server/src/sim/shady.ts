import { ACCT_DEPTS, AUDIT_DAILY_P, AUDIT_PENALTY, AUDIT_REP, EVASION, SEIZURE_DAILY_P, SEIZURE_FINE_DAYS, SEIZURE_REP, SEIZURE_STOCK, TICKS_PER_DAY, UNDERCURRENT, type DayStats, type MallState } from "@coidle/shared";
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
  if (!UNDERCURRENT.enabled || !s.shady || s.hq) return;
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
  // 2. 查緝：做得越大越容易被盯上；會計部降低機率
  if ((sh.hidden ?? 0) > 0) {
    const rng = createRng(hash32(s.seed ^ 0x7a3d, day));
    if (rng.chance(AUDIT_DAILY_P[sh.hiddenTier ?? 1]! * ACCT_DEPTS[sh.acct ?? 0]!.risk)) auditMall(s);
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
