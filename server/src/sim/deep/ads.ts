// ads 的深度模擬（server 端，第一期：合約與版位）。設計見 docs/venture-ads.md；框架見 docs/venture-deep-framework.md。
// 這個檔案歸「ads」那個子對話所有。daily 在 spec.day 之後、入帳之前呼叫（整個換掉當天的營收與成本）；act 處理 ventureAct 指令。
// 全部決定性：亂數只用 hash32／createRng（種子＋日＋鍵），候選案與合約都依 id 排序後處理，所以追趕與逐日推進結果一致。
import {
  SYN,
  railSummary,
  COUNTER_STEPS,
  LOW_SAT,
  LOW_SAT_DAYS,
  adEconomy,
  calendarDay,
  lineMult,
  multiLineFee,
  priceFactor,
  priceOf,
  worldEntity,
  type GCtx,
  type GDay,
  type GState,
  type MallState, ventureCapexMult } from "@coidle/shared";
import { AD_ROLES, AD_SALARY, AUDIENCE_BY_ID, AWARD, BUNDLE_BY_ID, BUNDLE_PRICE, BUNDLE_SAT, PSA_MAX, PSA_REP, PSA_SCORE, audienceSat, bundleFits, staffMax, type AdRole, AD_REGION_BY_ID, REGION_FAME_PER_DAY, REGION_MAX_BOARDS, REGION_REV, REGION_STAGE, regionEntry, regionFill, regionRemote, regionRent } from "../../../../shared/src/game/deep/adsExtra";
import {
  AD_EVENT_BY_ID,
  AD_EVENT_DAYS,
  AD_EVENT_PCT,
  AD_ORDER_DAYS,
  ADS_TUNE,
  ADVERTISERS,
  ADVERTISER_BY_ENTITY,
  ALL_SLOTS,
  AUCTION_AHEAD_DAYS,
  AUCTION_MAX,
  CREATIVE_BY_ID,
  FATIGUE_MAX,
  PRIME_TYPES,
  REG_BASE_RISK,
  REG_EVENT,
  REVIEWS,
  SLOTS,
  fatigueEffect,
  fatigueNext,
  maskName,
  maskShare,
  COUNTER_MIN_STAGE,
  CPM_MIN_STAGE,
  OBJECTIVE_PLACEMENTS,
  PLACEMENTS,
  PLACEMENT_BY_ID,
  allocTotal,
  boardCount,
  boardImpressions,
  emptyAds,
  isImageObjective,
  isPlacementId,
  placementMax,
  rateOf,
  saturation,
  totalNoise,
  weatherMult,
  type AdContract,
  type AdFx,
  type AdLead,
  type AdObjective,
  type AdsDeep,
  type AdsPlacement,
  type AdsPlacementId,
} from "../../../../shared/src/game/deep/adsData";
import {
  ACHIEVEMENTS,
  ACH_REP,
  ACH_SCORE,
  DAILY_GOALS,
  GOAL_BY_ID,
  HIST_DAYS,
  MAX_STAGE,
  STAGE_FEE,
  TECH_BY_ID,
  WEEKLY_GOALS,
  researchBlock,
  techFx,
} from "../../../../shared/src/game/deep/adsGrowth";
import { AD_STAGES, noiseLimit } from "../../../../shared/src/game/deep/adsData";
import { createRng, hash32 } from "../rng";
import { credit, pay, walletOf } from "../wallet";
import { payRail } from "../synergy";
import type { DeepSim } from "./index";

type Err = string | null;
const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;
const r = (n: number): number => Math.round(n);
const ADS_SALT = 0xad5001;
/** 全服共用的世界種子：同一天所有商場的產業景氣一致 */
export const WORLD_SEED = 0x5eed2030;

export const adsOf = (v: GState): AdsDeep | undefined => v.deep?.ads as AdsDeep | undefined;

// ───────── 公式（純函式，掃描腳本與測試也用） ─────────
const strHash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h >>> 0;
};
const unit = (h: number): number => (h >>> 0) / 4294967296;

/** 每個產業一條 28 天為主的平滑景氣序列（0.8–1.2），全服同日同景氣 */
export function industryCycle(industry: string, day: number): number {
  const h = strHash(industry);
  const p1 = unit(hash32(WORLD_SEED, h));
  const p2 = unit(hash32(WORLD_SEED ^ 0x77, h));
  const wk = unit(hash32(hash32(WORLD_SEED ^ 0x1234, h), Math.floor(day / 7))) - 0.5;
  const v = 1 + 0.1 * Math.cos(2 * Math.PI * (day / 28 + p1)) + 0.05 * Math.cos(2 * Math.PI * (day / 11 + p2)) + 0.08 * wk;
  return Math.min(1.2, Math.max(0.8, v));
}

const peopleOf = (groups: number): number => groups * ADS_TUNE.peoplePerGroup;
const passersOf = (shops: number): number => ADS_TUNE.passerBase + ADS_TUNE.passerPerShop * shops;

/** 這份合約每天預期的曝光與該算的價（簽約時鎖定）。rateMul 是各版位刊例倍率 × 報價倍率的曝光加權平均 */
export function quoteAlloc(a: AdsDeep, v: GState, alloc: Partial<Record<AdsPlacementId, number>>, groups: number, passers: number, image: boolean, counterMult: number, satPrev: number, mask = ALL_SLOTS, riders = 0): { expected: number; flat: number; cpm: number; rateAvg: number } {
  let imps = 0;
  let money1000 = 0;
  let rateWeighted = 0;
  const line = priceOf(v, image ? "premium" : "rate");
  for (const p of PLACEMENTS) {
    const n = alloc[p.id] ?? 0;
    if (n <= 0) continue;
    const imp = n * boardImpressions(p, groups, passers, riders) * maskShare(mask);
    const rate = rateOf(a, p.id) * line;
    imps += imp;
    money1000 += imp * p.cpm * ADS_TUNE.cpmScale * rate;
    rateWeighted += imp * rate;
  }
  const cpm = imps > 0 ? (money1000 / imps) * counterMult : 0;
  return { expected: imps, flat: (money1000 / 1000) * counterMult * satPrev, cpm, rateAvg: imps > 0 ? rateWeighted / imps : 1 };
}

const occupied = (c: AdContract, day: number): boolean => c.startDay <= day && day < c.endDay;

/** 區間內某種版位在指定時段最多同時被占幾面（含排隊中的合約與上架的黃金檔）；用來檢查簽約、續約與上架排不排得下 */
function peakUse(a: AdsDeep, id: AdsPlacementId, from: number, to: number, ignore?: string, mask = ALL_SLOTS): number {
  let peak = 0;
  for (let d = from; d < to; d++) {
    for (const sl of SLOTS) {
      if ((mask & sl.bit) === 0) continue;
      let use = 0;
      for (const c of a.contracts) if (c.id !== ignore && occupied(c, d) && ((c.mask ?? ALL_SLOTS) & sl.bit) !== 0) use += c.alloc[id] ?? 0;
      if (sl.bit === 4) for (const l of a.auction ?? []) if (l.day === d && l.type === id) use += l.n;
      if (use > peak) peak = use;
    }
  }
  return peak + (id === "screens" ? a.psa ?? 0 : 0);
}

// ───────── 每日 ─────────
function leadWeights(a: AdsDeep, v: GState, day: number, level: number, personas: Record<string, number>, taken: Set<string>): number[] {
  const econ = adEconomy(day);
  const month = calendarDay(day).m;
  const total = Object.values(personas).reduce((t, n) => t + n, 0) || 1;
  const studio = v.assets.studio ?? 0;
  return ADVERTISERS.map((ad) => {
    if (taken.has(ad.entity)) return 0;
    if (ad.tier === "national" && a.rep < 40) return 0;
    if (!ad.objectives.some((o) => !isImageObjective(o) || studio > 0)) return 0;
    const share = ad.aud.reduce((t, p) => t + (personas[p] ?? 0), 0) / total;
    const fit = Math.min(1.5, Math.max(0.5, share / (ad.aud.length / 6)));
    const mid = (ad.budget[0] + ad.budget[1]) / 2;
    return Math.sqrt(mid / 60_000) * Math.pow(econ, ad.econSens * 2) * (ad.months?.[month] ?? 1) * industryCycle(ad.industry, day) * fit * (level >= 6 || ad.tier !== "national" ? 1 : 0.5);
  });
}

function makeLead(a: AdsDeep, v: GState, ad: (typeof ADVERTISERS)[number], day: number, groups: number, passers: number, riders: number, rng: ReturnType<typeof createRng>): AdLead {
  const studio = v.assets.studio ?? 0;
  const objs = ad.objectives.filter((o) => !isImageObjective(o) || studio > 0);
  const objective: AdObjective = objs[rng.int(0, objs.length - 1)]!;
  const econ = adEconomy(day) * industryCycle(ad.industry, day);
  const budget = r((ad.budget[0] + rng.next() * (ad.budget[1] - ad.budget[0])) * Math.min(1.3, Math.max(0.7, Math.pow(econ, ad.econSens * 2)))) ;
  // 想要的版位：依目的權重（和廣告主偏好）抽 1–3 種，面數依預算與單面日費估
  const weights = PLACEMENTS.filter((p) => p.stage <= a.stage).map((p) => (OBJECTIVE_PLACEMENTS[objective][p.id] ?? 0.3) * (ad.likes?.includes(p.id) ? 2 : 1));
  const pool = PLACEMENTS.filter((p) => p.stage <= a.stage);
  const picks: AdsPlacement[] = [];
  const kinds = rng.int(1, 3);
  const w = [...weights];
  for (let i = 0; i < kinds; i++) {
    const idx = rng.weighted(w);
    if (idx < 0) break;
    picks.push(pool[idx]!);
    w[idx] = 0;
  }
  const want: AdLead["want"] = {};
  const perKind = budget / Math.max(1, picks.length);
  for (const p of picks) {
    const fee = (boardImpressions(p, groups, passers, riders) / 1000) * p.cpm * ADS_TUNE.cpmScale;
    want[p.id] = Math.max(1, Math.min(6, Math.round(perKind / Math.max(1, fee))));
  }
  const termDays = AD_ORDER_DAYS[rng.int(0, AD_ORDER_DAYS.length - 1)]!;
  return { id: `L${a.nextId++}`, advertiser: ad.entity, objective, budget, termDays, want, eagerness: Math.round((0.3 + 0.7 * rng.next()) * 100) / 100, expireDay: day + ADS_TUNE.leadDays };
}

function closeContract(a: AdsDeep, c: AdContract, day: number, why: string): void {
  a.contracts = a.contracts.filter((x) => x.id !== c.id);
  a.closed.push({ id: c.id, advertiser: c.advertiser, endDay: day, sat: Math.round(c.sat), paid: Math.round(c.paid), why });
  if (a.closed.length > 20) a.closed.splice(0, a.closed.length - 20);
}
const note = (a: AdsDeep, day: number, text: string): void => {
  a.log.push({ day, text });
  if (a.log.length > 30) a.log.splice(0, a.log.length - 30);
};
const nameOf = (entity: string): string => worldEntity(entity)?.name ?? entity;

const dayCostOf = (v: GState): number => Math.max(v.last?.cost ?? 0, 50_000);

/** 事件效果（機率性後果在呼叫端先抽好）。回傳要付的錢 */
function applyFx(s: MallState, v: GState, a: AdsDeep, fx: AdFx[], contractId: string | undefined, day: number): void {
  const c = contractId ? a.contracts.find((x) => x.id === contractId) : undefined;
  for (const f of fx) {
    switch (f.t) {
      case "pay": {
        const n = Math.round(f.days * dayCostOf(v));
        pay(s, v, n);
        s.today.fixed += n;
        v.profit -= n;
        break;
      }
      case "rep":
        a.rep = Math.min(100, Math.max(0, a.rep + f.v));
        break;
      case "sat":
        if (f.scope === "all") for (const x of a.contracts) x.sat = Math.min(100, Math.max(0, x.sat + f.v));
        else if (c) c.sat = Math.min(100, Math.max(0, c.sat + f.v));
        break;
      case "cancel":
        if (c) closeContract(a, c, day, "事件撤檔");
        break;
      case "slump":
        v.slump = { until: day + f.days, mult: (v.slump && v.slump.until > day ? v.slump.mult : 1) * f.mult };
        break;
      case "fatigue":
        if (c?.cr) c.cr.fatigue = Math.min(FATIGUE_MAX, Math.max(0, c.cr.fatigue + f.v));
        break;
      case "moveNight":
        if (c) c.mask = 4;
        break;
    }
  }
}

function resolveEvent(s: MallState, v: GState, a: AdsDeep, optionId: string, day: number, auto: boolean): Err {
  const pend = a.event;
  const def = pend && AD_EVENT_BY_ID[pend.id];
  const opt = def?.options.find((o) => o.id === optionId);
  if (!pend || !def || !opt) return "沒有這個選項";
  const cost = opt.fx.reduce((n, f) => n + (f.t === "pay" ? Math.round(f.days * dayCostOf(v)) : 0), 0);
  if (!auto && cost > 0 && walletOf(s, v) < cost) return `資金不足（要 ${money(cost)}）`;
  applyFx(s, v, a, opt.fx, pend.contractId, day);
  let extra = "";
  if (opt.risk) {
    const roll = unit(hash32(hash32(s.seed ^ (ADS_SALT + 7), day), strHash(def.id + opt.id + (pend.contractId ?? ""))));
    if (roll < opt.risk.p) {
      applyFx(s, v, a, opt.risk.fx, pend.contractId, day);
      extra = `（${opt.risk.note}）`;
    }
  }
  note(a, day, `${def.icon} ${def.title}→${opt.label}${extra}${auto ? "（沒人處理，自動採預設）" : ""}`);
  delete a.event;
  return null;
}

function dailyDeep(s: MallState, v: GState, key: string, c: GCtx, a: AdsDeep): GDay {
  const day = c.day;
  const rain = c.weather?.hours.rain ?? 0;
  const storm = c.weather?.hours.storm ?? 0;
  const groups = c.groups;
  const visitors = peopleOf(groups);
  const passers = passersOf(c.shops);
  const riders = c.railRiders ?? 0; // 同集團私鐵昨日載客：車廂看板的曝光基數
  const econ = adEconomy(day);
  const cal = calendarDay(day);
  const quietMult = a.policy?.quiet ? 0.92 : 1;
  const fx = techFx(a);
  const st = (a.st ??= {});
  st.since ??= day;
  const wm = (p: AdsPlacement): number => {
    const m = weatherMult(p, rain, storm);
    return p.outdoor && m < 1 ? Math.min(1, m * fx.weatherBoost) : m;
  };
  const kio = (p: AdsPlacement): number => (p.id === "kiosk" ? fx.kioskImps : 1);
  if (a.research && a.research.doneDay <= day) {
    const t = TECH_BY_ID[a.research.id];
    if (t) {
      (a.tech ??= []).push(t.id);
      note(a, day, `${t.icon} 技術「${t.name}」研發完成。`);
    }
    delete a.research;
  }

  // 0. 逾時的事件採預設
  if (a.event && a.event.deadline <= day) st.timeoutDay = day;
  if (a.event && a.event.deadline <= day) resolveEvent(s, v, a, AD_EVENT_BY_ID[a.event.id]?.defaultOption ?? "", day, true);
  if (a.event && !AD_EVENT_BY_ID[a.event.id]) delete a.event;

  // 1. 在檔合約的曝光（依 id 排序；版位被賣掉時依比例縮水；時段遮罩決定占幾成曝光）
  const active = a.contracts.filter((x) => occupied(x, day)).sort((p, q) => (p.id < q.id ? -1 : 1));
  const slotUse: Record<string, number[]> = {};
  for (const x of active)
    for (const p of PLACEMENTS) {
      const n = x.alloc[p.id] ?? 0;
      if (n <= 0) continue;
      const arr = (slotUse[p.id] ??= [0, 0, 0]);
      SLOTS.forEach((sl, i) => {
        if (((x.mask ?? ALL_SLOTS) & sl.bit) !== 0) arr[i]! += n;
      });
    }
  const scale = (id: AdsPlacementId): number => {
    const u = Math.max(0, ...(slotUse[id] ?? [0]));
    return u <= 0 ? 1 : Math.min(1, boardCount(a, v.assets, id) / u);
  };
  const impOf = new Map<string, number>();
  let totalImps = 0;
  let boardsUsed = 0;
  let imageBoards = 0;
  for (const x of active) {
    let imp = 0;
    const share = maskShare(x.mask);
    for (const p of PLACEMENTS) {
      const n = (x.alloc[p.id] ?? 0) * scale(p.id);
      if (n <= 0) continue;
      imp += n * boardImpressions(p, groups, passers, riders) * share * wm(p) * kio(p) * quietMult;
      boardsUsed += n * share;
      if (isImageObjective(x.objective)) imageBoards += n * share;
    }
    impOf.set(x.id, imp);
    totalImps += imp;
  }

  // 1b. 黃金檔競標（今天的晚檔，第二高價成交）
  let aucRev = 0;
  let aucSold = 0;
  const todays = (a.auction ?? []).filter((l) => l.day === day).sort((p, q) => (p.id < q.id ? -1 : 1));
  for (const l of todays) {
    const p = PLACEMENT_BY_ID[l.type]!;
    const free = Math.max(0, boardCount(a, v.assets, l.type) - (slotUse[l.type]?.[2] ?? 0));
    const n = Math.min(l.n, free);
    const rng = createRng(hash32(hash32(s.seed ^ (ADS_SALT + 3), day), strHash(l.id)));
    const ref = (boardImpressions(p, groups, passers, riders) * 0.32 * wm(p) / 1000) * p.cpm * ADS_TUNE.cpmScale * (cal.offDay ? 1.25 : 1) * Math.pow(econ, 0.8);
    const bids = Array.from({ length: rng.poisson(2.2 * econ * (cal.offDay ? 1.4 : 1)) }, () => ref * (0.8 + 0.6 * rng.next())).sort((x, y) => y - x);
    const winners = bids.filter((b) => b >= l.reserve).slice(0, n);
    if (winners.length > 0) {
      const price = Math.max(l.reserve, bids[winners.length] ?? l.reserve);
      aucRev += winners.length * price;
      if (price / Math.max(1, ref) > (st.aucRatioDay === day ? st.aucRatio ?? 0 : 0)) {
        st.aucRatioDay = day;
        st.aucRatio = price / Math.max(1, ref);
      }
      aucSold += winners.length;
      const imp = winners.length * boardImpressions(p, groups, passers, riders) * 0.32 * wm(p) * quietMult;
      totalImps += imp;
      if (isImageObjective("awareness")) imageBoards += winners.length * 0.32;
      boardsUsed += winners.length * 0.32;
      slotUse[l.type] ??= [0, 0, 0];
      slotUse[l.type]![2]! += winners.length;
      note(a, day, `${p.name}的晚檔拍賣成交 ${winners.length} 面，每面 ${money(price)}。`);
    } else {
      st.unsoldDay = day;
      note(a, day, `${p.name}的晚檔拍賣流標。`);
    }
  }
  if (a.auction) a.auction = a.auction.filter((l) => l.day > day);

  // 1c. 剩餘聯播：沒賣掉的檔位以底價比例自動填
  let remRev = 0;
  let freeUnits = 0;
  const rem = a.policy?.remnant;
  for (const p of PLACEMENTS) {
    const own = boardCount(a, v.assets, p.id);
    if (own <= 0) continue;
    const psaHere = p.id === "screens" ? a.psa ?? 0 : 0;
    const used = (slotUse[p.id] ?? [0, 0, 0]).map((u) => u + psaHere);
    const free = used.reduce((t, u, i) => t + Math.max(0, own - u) * SLOTS[i]!.share, 0);
    freeUnits += free;
    if (rem?.on && a.stage >= CPM_MIN_STAGE) {
      const imp = free * boardImpressions(p, groups, passers, riders) * wm(p) * kio(p) * quietMult;
      remRev += (imp / 1000) * p.cpm * ADS_TUNE.cpmScale * Math.min(0.5, Math.max(0.3, rem.floor) * fx.remnant);
      totalImps += imp;
    }
  }
  const satf = saturation(totalImps, visitors);
  remRev *= satf;

  // 2. 結算每份合約
  const lines = new Set<string>();
  let retailGross = 0;
  let imageGross = 0;
  let guaranteedTotal = 0;
  let fatSum = 0;
  let fatN = 0;
  for (const x of active) {
    const imp = impOf.get(x.id) ?? 0;
    let rev: number;
    if (x.billing === "cpm") {
      rev = (Math.min(imp, x.guaranteed * ADS_TUNE.guaranteeCap) / 1000) * x.cpm * satf * fx.cpmRev * (a.stage >= 6 ? 1.08 : 1);
      x.owed = Math.max(0, x.owed + Math.max(0, x.guaranteed - imp) - Math.max(0, imp - x.guaranteed));
      guaranteedTotal += x.guaranteed;
    } else {
      rev = x.fee;
    }
    rev = Math.min(rev, x.cap);
    x.delivered += imp;
    const image = isImageObjective(x.objective);
    lines.add(image ? "premium" : "retail");
    if (image) imageGross += rev;
    else retailGross += rev;
    // 素材疲勞與品質
    let fatDrag = 0;
    let qBonus = 0;
    if (x.cr) {
      const kind = CREATIVE_BY_ID[x.cr.kind];
      x.cr.fatigue = fatigueNext(x.cr.fatigue, visitors > 0 ? imp / visitors : 0, (kind?.fatigue ?? 1) * fx.fatigue * (1 - 0.1 * (a.staff?.creative ?? 0)));
      fatDrag = 18 * fatigueEffect(x.cr.fatigue);
      qBonus = (x.cr.q + fx.qAdd - 1) * 40;
      if (day - x.cr.since > 14) fatDrag += 5;
      fatSum += x.cr.fatigue;
      fatN++;
    }
    // 滿意度：交付率、價格感、曝光飽和、素材
    const perf = x.expected > 0 ? imp / x.expected : 1;
    const target = Math.min(100, Math.max(0, 75 + (Math.min(perf, 1.1) - 1) * 80 - (1 - satf) * 40 - Math.max(0, (x.counter ?? 1) - 1.2) * 60 - fatDrag + qBonus + fx.satAdd));
    const aud = x.aud ? AUDIENCE_BY_ID[x.aud] : undefined;
    const audAdd = aud ? audienceSat(aud, ADVERTISER_BY_ENTITY[x.advertiser]?.aud ?? [], s.today.groupsByPersona as Record<string, number>, a.tech?.includes("privacy") ? 1.1 : 1) : 0;
    const bonus = audAdd + (x.bundle ? BUNDLE_SAT : 0);
    x.sat += (Math.min(100, Math.max(0, target + bonus)) - x.sat) * 0.25;
    x.lowDays = x.sat < LOW_SAT ? x.lowDays + 1 : 0;
    x.paid += rev;
  }
  const activeLines = [...lines];
  // 2b. 地區市場：自己的看板網收入、場地租金與遠距維運費
  let regionRev = 0;
  let regionCost = 0;
  const street = PLACEMENT_BY_ID.street!;
  for (const [id, m] of Object.entries(a.markets ?? {})) {
    const rg = AD_REGION_BY_ID[id];
    if (!rg) continue;
    regionCost += regionRent(rg) + m.boards * regionRemote(rg);
    if (m.boards <= 0) continue;
    const imp = m.boards * boardImpressions(street, groups, passers) * rg.flow * wm(street) * regionFill(rg, m.fame);
    regionRev += (imp / 1000) * street.cpm * ADS_TUNE.cpmScale * rg.cpm * REGION_REV;
    totalImps += imp;
    m.fame = Math.min(100, m.fame + REGION_FAME_PER_DAY);
  }
  const lm = (line: string): number => lineMult(v, line, activeLines);
  const gross = retailGross * lm("retail") + imageGross * lm("premium") * fx.imageRev * (a.stage >= 7 ? 1.05 : 1) + aucRev + remRev + regionRev;

  // 3. 嫌吵、成本
  const noise = totalNoise(a, v.assets);
  const opCost = PLACEMENTS.reduce((t, p) => t + boardCount(a, v.assets, p.id) * ADS_TUNE.opCost * p.opMult, 0) * fx.opCost * (1 - 0.08 * (a.staff?.ops ?? 0));
  const salary = AD_ROLES.reduce((n, role) => n + (a.staff?.[role.id] ?? 0), 0) * AD_SALARY;
  const carBoards = riders > 0 ? boardCount(a, v.assets, "railcar") : 0;
  const carRent = carBoards > 0 ? payRail(s, "ads", carBoards * (boardImpressions(PLACEMENT_BY_ID.railcar!, groups, passers, riders) / 1000) * PLACEMENT_BY_ID.railcar!.cpm * ADS_TUNE.cpmScale * SYN.carRentRate) : 0; // 車廂看板租金：付給同集團私鐵（鐵路下次結算入帳）
  a.railPaid = (a.railPaid ?? 0) + carRent;
  const cost = opCost + salary + regionCost + carRent + (v.assets.studio ?? 0) * ADS_TUNE.studioCost + multiLineFee(activeLines, gross);

  // 4. 媒體分、口碑、狀態
  a.imps += totalImps;
  a.score += totalImps / ADS_TUNE.scorePerImps;
  a.clutter = Math.round(noise * 10) / 10;
  a.sat = Math.round(satf * 100) / 100;
  a.vis = visitors;
  a.pass = passers;
  a.rail = riders;

  // 4b. 公益檔與年度廣告獎（只給口碑與媒體分）
  const psa = Math.min(a.psa ?? 0, v.assets.screens ?? 0);
  if (psa > 0) {
    a.rep = Math.min(100, a.rep + psa * PSA_REP);
    a.score += psa * PSA_SCORE;
  }
  if (day % AWARD.everyDays === 0 && a.stage >= AWARD.stage && a.rep >= AWARD.rep) {
    const cs = (a.hist ?? []).filter((h) => h.csat > 0);
    if (cs.length > 0 && cs.reduce((n, h) => n + h.csat, 0) / cs.length >= AWARD.csat) {
      (a.awards ??= []).push(day);
      a.rep = Math.min(100, a.rep + AWARD.giveRep);
      a.score += AWARD.giveScore;
      note(a, day, "🏆 拿下年度廣告獎！");
    }
  }

  // 5. 結案、撤檔、欠量補償（依 id 排序）
  for (const x of [...a.contracts].sort((p, q) => (p.id < q.id ? -1 : 1))) {
    if (x.lowDays >= LOW_SAT_DAYS) {
      a.rep = Math.max(0, a.rep - 2);
      closeContract(a, x, day, "客戶不滿，撤檔");
      note(a, day, `${nameOf(x.advertiser)} 連續不滿意，撤掉了檔期（口碑 −2）。`);
      continue;
    }
    if (day + 1 >= x.endDay && occupied(x, day)) {
      let why = "到期結案";
      if (x.billing === "cpm" && x.guaranteed > 0 && x.owed > x.guaranteed * x.term * ADS_TUNE.owedLimit) {
        const comp = Math.round((x.owed / 1000) * x.cpm * 0.5);
        pay(s, v, comp);
        s.today.fixed += comp;
        v.profit -= comp;
        x.sat = Math.max(0, x.sat - 15);
        why = `曝光欠量，賠償 ${money(comp)}`;
        note(a, day, `${nameOf(x.advertiser)} 曝光沒達保證，賠償 ${money(comp)}。`);
      }
      if (x.sat >= 70) {
        a.score += 10;
        a.rep = Math.min(100, a.rep + 0.8);
      } else if (x.sat < 50) a.rep = Math.max(0, a.rep - 0.5);
      closeContract(a, x, day, why);
    }
  }

  // 5b. 開檔當天：帶規範標籤的合約可能違規（素材來源、審稿決定機率）；剩餘聯播可能出品牌安全問題
  const evRng = createRng(hash32(hash32(s.seed ^ (ADS_SALT + 5), day), strHash(key)));
  if (!a.event) {
    for (const x of [...a.contracts].sort((p, q) => (p.id < q.id ? -1 : 1))) {
      if (x.startDay !== day) continue;
      const tags = ADVERTISER_BY_ENTITY[x.advertiser]?.reg ?? [];
      if (tags.length === 0) continue;
      const kind = x.cr ? CREATIVE_BY_ID[x.cr.kind] : undefined;
      const p = REG_BASE_RISK * (kind?.reg ?? 1) * (x.cr?.src === "studio" ? 0.6 : 1.3) * (1 - REVIEWS[x.cr?.review ?? "none"].catch) * (1 - 0.2 * (a.staff?.legal ?? 0)) * ((a.psa ?? 0) > 0 ? 0.8 : 1);
      if (evRng.next() < p) {
        const tag = tags[evRng.int(0, tags.length - 1)]!;
        a.event = { id: REG_EVENT[tag], deadline: day + AD_EVENT_DAYS, contractId: x.id };
        st.violDay = day;
        note(a, day, `${AD_EVENT_BY_ID[a.event.id]!.icon} ${nameOf(x.advertiser)} 的素材出了問題：${AD_EVENT_BY_ID[a.event.id]!.title}。`);
        break;
      }
    }
  }
  if (!a.event && rem?.on && freeUnits > 0 && evRng.next() < 0.012) {
    a.event = { id: "brandsafety", deadline: day + AD_EVENT_DAYS };
    note(a, day, `🎯 ${AD_EVENT_BY_ID.brandsafety!.title}。`);
  }
  const xRng = createRng(hash32(hash32(s.seed ^ (ADS_SALT + 21), day), strHash(key))); // 新事件用自己的亂數流，不改舊事件的抽選
  if (!a.event && storm >= 8 && xRng.next() < 0.5) {
    a.event = { id: "disaster", deadline: day + AD_EVENT_DAYS };
    note(a, day, `🚨 ${AD_EVENT_BY_ID.disaster!.title}。`);
  }
  const wired = PLACEMENTS.reduce((n, p) => n + boardCount(a, v.assets, p.id), 0);
  if (!a.event && wired >= 10 && xRng.next() < 0.006 * (1 - 0.25 * (a.staff?.ops ?? 0))) {
    a.event = { id: "hack", deadline: day + AD_EVENT_DAYS };
    note(a, day, `🕶️ ${AD_EVENT_BY_ID.hack!.title}。`);
  }
  if (!a.event && evRng.next() * 100 < AD_EVENT_PCT) {
    const act = a.contracts.filter((x) => occupied(x, day)).sort((p, q) => (p.id < q.id ? -1 : 1));
    const noisy = PLACEMENTS.some((p) => (p.id === "arcade" || p.id === "street") && boardCount(a, v.assets, p.id) > 0);
    const options: { id: string; c?: AdContract }[] = [{ id: "crowd" }];
    if (noisy) options.push({ id: "outdoor" }, { id: "neighbors" });
    if (a.stage >= 4 && boardCount(a, v.assets, "entrance") > 0 && boardCount(a, v.assets, "atrium") > 0) options.push({ id: "roadblock" });
    for (const x of act) {
      if (ADVERTISER_BY_ENTITY[x.advertiser]?.tier === "national") options.push({ id: "rival", c: x });
      if (x.cr && x.cr.q >= 1.1) options.push({ id: "viral", c: x });
      if (x.cr && x.cr.fatigue >= 1) options.push({ id: "stale", c: x });
    }
    const pick = options[evRng.int(0, options.length - 1)]!;
    a.event = { id: pick.id, deadline: day + AD_EVENT_DAYS, contractId: pick.c?.id };
    note(a, day, `${AD_EVENT_BY_ID[pick.id]!.icon} ${AD_EVENT_BY_ID[pick.id]!.title}。`);
  }

  // 6. 過期候選案、新候選案
  a.leads = a.leads.filter((l) => l.expireDay > day);
  const rng = createRng(hash32(hash32(s.seed ^ ADS_SALT, day), strHash(key)));
  const lambda = 0.7 + 0.15 * a.stage + a.rep / 100 + 0.35 * (a.staff?.sales ?? 0);
  const n = rng.poisson(lambda);
  const taken = new Set([...a.leads.map((l) => l.advertiser), ...a.contracts.map((x) => x.advertiser)]);
  for (let i = 0; i < n && a.leads.length < ADS_TUNE.leadMax; i++) {
    const idx = rng.weighted(leadWeights(a, v, day, c.level, s.today.groupsByPersona as Record<string, number>, taken));
    if (idx < 0) break;
    const ad = ADVERTISERS[idx]!;
    a.leads.push(makeLead(a, v, ad, day, groups, passers, riders, rng));
    taken.add(ad.entity);
  }

  growthTail(s, v, key, a, day, { rev: gross, cost, imps: totalImps, boardsUsed, active, impOf, storm, shops: c.shops });

  return {
    day,
    revenue: r(gross),
    cost: r(cost),
    m: {
      slots: a.leads.length,
      filled: Math.round(boardsUsed * 10) / 10,
      econ: Math.round(econ * 100) / 100,
      premiumFilled: Math.round(imageBoards * 10) / 10,
      imp: r(totalImps),
      guar: r(guaranteedTotal),
      satf: a.sat,
      noise: a.clutter,
      auc: r(aucRev),
      aucN: aucSold,
      rem: r(remRev),
      fat: fatN > 0 ? Math.round((fatSum / fatN) * 100) / 100 : 0,
    },
  };
}

interface TailInfo {
  rev: number;
  cost: number;
  imps: number;
  boardsUsed: number;
  active: AdContract[];
  impOf: Map<string, number>;
  storm: number;
  shops: number;
}

/** 每日收尾：報表、目標、成就（都只給媒體分與口碑，不給現金，避免變成資金出口） */
function growthTail(s: MallState, v: GState, key: string, a: AdsDeep, day: number, t: TailInfo): void {
  const st = (a.st ??= {});
  const owned = PLACEMENTS.reduce((n, p) => n + boardCount(a, v.assets, p.id), 0);
  const fill = owned > 0 ? Math.min(1, t.boardsUsed / owned) : 0;
  const csat = t.active.length > 0 ? t.active.reduce((n, x) => n + x.sat, 0) / t.active.length : 0;
  const hist = (a.hist ??= []);
  hist.push({ day, rev: r(t.rev), cost: r(t.cost), imp: r(t.imps), fill: Math.round(fill * 100) / 100, sat: a.sat ?? 1, csat: Math.round(csat) });
  if (hist.length > HIST_DAYS) hist.splice(0, hist.length - HIST_DAYS);

  const guars = t.active.filter((x) => x.billing === "cpm" && x.guaranteed > 0);
  const guarMet = guars.length > 0 && guars.every((x) => (t.impOf.get(x.id) ?? 0) >= x.guaranteed);
  const g = (a.goals ??= { day: -1, ids: [], done: [], week: -1, wids: [], wdone: [] });
  const pick = (pool: { id: string }[], n: number, salt: number): string[] => {
    const rng = createRng(hash32(hash32(s.seed ^ (ADS_SALT + salt), day), strHash(key)));
    const bag = pool.map((x) => x.id);
    const out: string[] = [];
    while (out.length < n && bag.length > 0) out.push(bag.splice(rng.int(0, bag.length - 1), 1)[0]!);
    return out;
  };
  if (g.day !== day) {
    g.day = day;
    g.ids = pick(DAILY_GOALS, 3, 11);
    g.done = [];
  }
  const wk = Math.floor(day / 7);
  if (g.week !== wk) {
    g.week = wk;
    g.wids = pick(WEEKLY_GOALS, 2, 12);
    g.wdone = [];
  }
  const award = (id: string, done: string[]): void => {
    if (done.includes(id)) return;
    done.push(id);
    const goal = GOAL_BY_ID[id]!;
    a.score += goal.score;
    a.rep = Math.min(100, a.rep + 0.05);
    st.goalsDone = (st.goalsDone ?? 0) + 1;
  };
  const daily: Record<string, boolean> = {
    d_guar: guarMet,
    d_sign: st.signDay === day,
    d_fresh: t.active.length > 0 && t.active.every((x) => (x.cr?.fatigue ?? 0) < 0.8),
    d_quiet: (a.clutter ?? 0) <= noiseLimit(t.shops),
    d_event: st.timeoutDay !== day,
    d_auction: st.aucRatioDay === day && (st.aucRatio ?? 0) >= 1.2,
  };
  // 沒有在檔合約就不算（不能靠空轉拿媒體分）
  if (t.active.length > 0) for (const id of g.ids) if (daily[id]) award(id, g.done);
  if (day % 7 === 6) {
    const wkStart = wk * 7;
    const closedWk = a.closed.filter((x) => x.endDay >= wkStart);
    const last7 = hist.slice(-7);
    const weekly: Record<string, boolean> = {
      w_sat: closedWk.length > 0 && closedWk.reduce((n, x) => n + x.sat, 0) / closedWk.length >= 70,
      w_fill: last7.length > 0 && last7.reduce((n, x) => n + x.fill, 0) / last7.length >= 0.75,
      w_clean: (st.violDay ?? -1) < wkStart,
      w_auction: (st.unsoldDay ?? -1) < wkStart,
    };
    if (last7.some((x) => x.rev > 0)) for (const id of g.wids) if (weekly[id]) award(id, g.wdone);
  }

  // 成就
  const ach = (a.ach ??= {});
  const nationals = new Set(t.active.filter((x) => ADVERTISER_BY_ENTITY[x.advertiser]?.tier === "national").map((x) => x.advertiser)).size;
  const cond: Record<string, boolean> = {
    first: a.closed.length > 0,
    imp1m: a.imps >= 1_000_000,
    imp10m: a.imps >= 10_000_000,
    imp100m: a.imps >= 100_000_000,
    full: owned >= 6 && fill >= 0.999,
    auc2x: st.aucRatioDay === day && (st.aucRatio ?? 0) >= 2,
    clean84: day - Math.max(st.violDay ?? -1, (st.since ?? day) - 1) >= 84,
    nat8: nationals >= 8,
    storm: t.storm >= 6 && guarMet,
    rep75: a.rep >= 75,
    m5: a.stage >= MAX_STAGE,
    tech12: (a.tech?.length ?? 0) >= 12,
  };
  for (const x of ACHIEVEMENTS) {
    if (ach[x.id] !== undefined || !cond[x.id]) continue;
    ach[x.id] = day;
    a.score += ACH_SCORE;
    a.rep = Math.min(100, a.rep + ACH_REP);
    note(a, day, `${x.icon} 成就「${x.name}」達成（媒體分 +${ACH_SCORE}、口碑 +${ACH_REP}）。`);
  }
}

const sanitizeAlloc = (raw: unknown): Partial<Record<AdsPlacementId, number>> | string => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "沒有指定版位";
  const out: Partial<Record<AdsPlacementId, number>> = {};
  for (const [k, n] of Object.entries(raw as Record<string, unknown>)) {
    if (!isPlacementId(k)) return "沒有這種版位";
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0) return "面數無效";
    if (n > 0) out[k] = n;
  }
  return allocTotal(out) > 0 ? out : "沒有指定版位";
};

/** 沒有深度狀態的舊事業：daily 回傳規格原來的算法（熱更新，不強制升級） */
export const adsSim: DeepSim = {
  init: (_s, v, _key, day) => {
    v.deep ??= {};
    v.deep.ads = emptyAds(day);
  },
  daily: (s, v, key, c, base) => {
    const a = adsOf(v);
    return a ? dailyDeep(s, v, key, c, a) : base;
  },
  act: (s, v, _key, action, args, day) => {
    if (action === "upgrade") {
      if (adsOf(v)) return "已經是媒體網了";
      v.deep ??= {};
      v.deep.ads = emptyAds(day);
      return null;
    }
    const a = adsOf(v);
    if (!a) return "先升級成媒體網";
    const lead = (): AdLead | undefined => a.leads.find((l) => l.id === String(args.leadId));
    const contract = (): AdContract | undefined => a.contracts.find((x) => x.id === String(args.contractId));
    switch (action) {
      case "advance": {
        const n = a.stage + 1;
        const spec = AD_STAGES.find((x) => x.n === n);
        if (!spec || n > MAX_STAGE) return "已經是最高階了";
        if (a.score < spec.score) return `媒體分要 ${spec.score}（現在 ${Math.floor(a.score)}）`;
        if (s.level < spec.level) return `商場要 Lv.${spec.level}`;
        if (n === 6 && !a.tech?.includes("network")) return "要先研發「聯播傳輸與計費協定」";
        const fee = STAGE_FEE[n] ?? 0;
        if (walletOf(s, v) < fee) return `資金不足（升階費 ${money(fee)}）`;
        pay(s, v, fee);
        s.today.fixed += fee;
        v.profit -= fee;
        a.stage = n;
        note(a, day, `升到媒體網第 ${n} 階「${spec.name}」，付升階費 ${money(fee)}。`);
        return null;
      }
      case "research": {
        const id = String(args.id);
        const why = researchBlock(a, id, day);
        if (why) return why;
        const t = TECH_BY_ID[id]!;
        if (walletOf(s, v) < t.cost) return `資金不足（研發費 ${money(t.cost)}）`;
        pay(s, v, t.cost);
        s.today.fixed += t.cost;
        v.profit -= t.cost;
        a.research = { id, doneDay: day + t.days };
        note(a, day, `${t.icon} 開始研發「${t.name}」（${t.days} 天，${money(t.cost)}）。`);
        return null;
      }
      case "hire": {
        const role = String(args.role) as AdRole;
        if (!AD_ROLES.some((x) => x.id === role)) return "沒有這個職位";
        const n = args.n;
        if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > staffMax(a.stage)) return `人數 0–${staffMax(a.stage)}`;
        (a.staff ??= {})[role] = n;
        return null;
      }
      case "market": {
        const rg = AD_REGION_BY_ID[String(args.region)];
        if (!rg || (args.country !== undefined && args.country !== "JP")) return "沒有這個地區";
        const cur = a.markets?.[rg.id];
        const spend = (n: number): void => {
          pay(s, v, n);
          s.today.fixed += n;
          v.profit -= n;
        };
        const unit = Math.round(PLACEMENT_BY_ID.street!.cost * (1 + 0.1 * rg.d));
        if (args.op === "open") {
          if (cur) return "已經開了";
          if (a.stage < REGION_STAGE) return `地區市場要媒體網第 ${REGION_STAGE} 階`;
          const fee = regionEntry(rg);
          if (walletOf(s, v) < fee) return `資金不足（進入費 ${money(fee)}）`;
          spend(fee);
          (a.markets ??= {})[rg.id] = { boards: 0, fame: 0 };
          return null;
        }
        if (!cur) return "還沒開這個市場";
        if (args.op === "close") {
          const out = regionRent(rg) * 15;
          const back = Math.round(cur.boards * unit * 0.32);
          if (walletOf(s, v) + back < out) return `資金不足（剩餘租約 ${money(out)}）`;
          if (back > 0) {
            credit(s, v, back);
            v.profit += back;
            s.today.repairs = Math.max(0, s.today.repairs - back);
          }
          spend(out);
          delete a.markets![rg.id];
          return null;
        }
        const n = args.n;
        if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > REGION_MAX_BOARDS) return `面數 0–${REGION_MAX_BOARDS}`;
        if (n > cur.boards) {
          const cost = (n - cur.boards) * unit;
          if (walletOf(s, v) < cost) return `資金不足（要 ${money(cost)}）`;
          spend(cost);
        } else if (n < cur.boards) {
          const back = Math.round((cur.boards - n) * unit * 0.32);
          credit(s, v, back);
          v.profit += back;
          s.today.repairs = Math.max(0, s.today.repairs - back);
        }
        cur.boards = n;
        return null;
      }
      case "psa": {
        const n = args.n;
        const cur = a.psa ?? 0;
        if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > PSA_MAX) return `公益檔 0–${PSA_MAX} 面`;
        if (n > cur && peakUse(a, "screens", day, day + 60) + (n - cur) > (v.assets.screens ?? 0)) return "天吊屏不夠（要留給在檔合約）";
        a.psa = n;
        return null;
      }
      case "setBoard": {
        const id = String(args.type);
        if (!isPlacementId(id) || id === "screens") return "這種版位請在資產列買賣";
        const p = PLACEMENT_BY_ID[id]!;
        const n = args.n;
        if (typeof n !== "number" || !Number.isInteger(n) || n < 0) return "面數無效";
        const cur = a.boards[id] ?? 0;
        if (id === "railcar" && n > cur && railSummary(s.ventures as Record<string, GState | undefined>).stations <= 0) return "要先有同集團的私鐵（至少一座營運中的車站）才能掛車廂看板";
        if (n > placementMax(id, s.level)) return `以現在的規模，${p.name}最多 ${placementMax(id, s.level)} 面`;
        if (n > cur && a.stage < p.stage) return `${p.name}要媒體網第 ${p.stage} 階才開放`;
        if (n < cur) {
          const peak = peakUse(a, id, day, day + 60);
          if (peak > n) return `${p.name}還有合約占用 ${peak} 面，先處理合約`;
        }
        const cost = (n - cur) * p.cost;
        if (cost > 0 && walletOf(s, v) < cost) return `資金不足（要 ${money(cost)}）`;
        const refund = n < cur ? (cur - n) * p.cost * (0.32 / ventureCapexMult("ads")) : 0;
        if (cost > 0) {
          pay(s, v, cost);
          s.today.fixed += cost;
          v.profit -= cost;
        }
        if (refund > 0) {
          credit(s, v, refund);
          s.today.repairs = Math.max(0, s.today.repairs - refund);
          v.profit += refund;
        }
        a.boards[id] = n;
        return null;
      }
      case "rate": {
        const id = String(args.type);
        const m = args.mult;
        if (!isPlacementId(id)) return "沒有這種版位";
        if (typeof m !== "number" || !Number.isFinite(m) || m < 0.7 || m > 1.5) return "倍率要在 0.7–1.5 之間";
        a.rate[id] = Math.round(m * 100) / 100;
        return null;
      }
      case "decline": {
        const l = lead();
        if (!l) return "這個案子已經不在了";
        a.leads = a.leads.filter((x) => x.id !== l.id);
        return null;
      }
      case "counter": {
        const l = lead();
        if (!l) return "這個案子已經不在了";
        if (a.stage < COUNTER_MIN_STAGE) return `媒體網第 ${COUNTER_MIN_STAGE} 階才能還價`;
        if (l.countered) return "每案只能還價一次";
        const step = Number(args.step);
        const si = (COUNTER_STEPS as readonly number[]).indexOf(step);
        if (si < 0) return "還價幅度無效";
        const econ = adEconomy(day);
        const p = Math.max(0.02, Math.min(0.95, l.eagerness * 1.1 - 0.2 * (si + 1)) * (econ >= 1 ? 1 : 0.8));
        const roll = unit(hash32(hash32(s.seed ^ (ADS_SALT + 1), day), strHash(l.id)));
        l.countered = true;
        if (roll < p) {
          l.cpmMult = step;
          note(a, day, `${nameOf(l.advertiser)} 接受了 +${Math.round((step - 1) * 100)}% 的價碼。`);
        } else {
          a.leads = a.leads.filter((x) => x.id !== l.id);
          note(a, day, `${nameOf(l.advertiser)} 不接受還價，案子沒了。`);
        }
        return null;
      }
      case "resolveEvent":
        return resolveEvent(s, v, a, String(args.option), day, false);
      case "policy": {
        if (args.quiet !== undefined) a.policy = { ...a.policy, quiet: !!args.quiet };
        const rm = args.remnant as { on?: unknown; floor?: unknown } | undefined;
        if (rm && typeof rm === "object") {
          if (a.stage < CPM_MIN_STAGE) return `媒體網第 ${CPM_MIN_STAGE} 階才有剩餘聯播`;
          const floor = typeof rm.floor === "number" && Number.isFinite(rm.floor) ? Math.min(0.5, Math.max(0.3, rm.floor)) : 0.35;
          a.policy = { ...a.policy, remnant: { on: !!rm.on, floor } };
        }
        return null;
      }
      case "auction": {
        const id = String(args.type);
        if (!isPlacementId(id) || !PRIME_TYPES.includes(id)) return "這種版位不開放黃金檔競標";
        const d = Number(args.day);
        const n = Number(args.n);
        const reserve = Number(args.reserve ?? 0);
        if (!Number.isInteger(d) || d <= day || d > day + AUCTION_AHEAD_DAYS) return `只能上架明天起 ${AUCTION_AHEAD_DAYS} 天內的晚檔`;
        if (!Number.isInteger(n) || n < 1) return "面數無效";
        if (!Number.isFinite(reserve) || reserve < 0) return "底價無效";
        if ((a.auction?.length ?? 0) >= AUCTION_MAX) return `最多同時上架 ${AUCTION_MAX} 檔`;
        const listed = (a.auction ?? []).filter((l) => l.day === d && l.type === id).reduce((t, l) => t + l.n, 0);
        if (peakUse(a, id, d, d + 1, undefined, 4) + listed + n > boardCount(a, v.assets, id)) return "那天的晚檔排不下";
        (a.auction ??= []).push({ id: `A${a.nextId++}`, type: id, day: d, n, reserve: Math.round(reserve) });
        return null;
      }
      case "cancelAuction": {
        const before = a.auction?.length ?? 0;
        a.auction = (a.auction ?? []).filter((l) => l.id !== String(args.auctionId));
        return a.auction.length === before ? "沒有這檔競標" : null;
      }
      case "refresh": {
        const x = contract();
        if (!x?.cr) return "沒有這份合約的素材";
        if (x.sat < 40) return "客戶太不滿意，不同意換版";
        const kind = CREATIVE_BY_ID[x.cr.kind]!;
        const cost = Math.round(kind.cost * 0.5 * techFx(a).refreshCost);
        if (walletOf(s, v) < cost) return `資金不足（要 ${money(cost)}）`;
        pay(s, v, cost);
        s.today.fixed += cost;
        v.profit -= cost;
        x.cr.fatigue = Math.round(x.cr.fatigue * 0.3 * 100) / 100;
        x.cr.since = day;
        return null;
      }
      case "sign": {
        const l = lead();
        if (!l) return "這個案子已經不在了";
        const alloc = sanitizeAlloc(args.alloc);
        if (typeof alloc === "string") return alloc;
        const billing = args.billing === "cpm" ? "cpm" : "flat";
        if (billing === "cpm" && a.stage < CPM_MIN_STAGE) return `媒體網第 ${CPM_MIN_STAGE} 階才有曝光保證合約`;
        const mask = args.mask === undefined ? ALL_SLOTS : Number(args.mask);
        if (!Number.isInteger(mask) || mask < 1 || mask > ALL_SLOTS) return "時段無效";
        const kindId = String(args.creative ?? "anim15");
        const kind = CREATIVE_BY_ID[kindId];
        if (!kind) return "沒有這種素材";
        if (a.stage < kind.stage) return `${kind.name}要媒體網第 ${kind.stage} 階才開放`;
        const src = args.src === "studio" ? "studio" : "client";
        if (src === "studio" && (v.assets.studio ?? 0) < 1) return "要有內容製作室才能代做素材";
        const review = (["none", "basic", "strict"] as const).find((x) => x === args.review) ?? "none";
        const wantTotal = allocTotal(l.want);
        if (allocTotal(alloc) > wantTotal) return `這個廣告主最多要 ${wantTotal} 面`;
        const jobs = a.contracts.filter((x) => x.cr?.src === "studio" && x.startDay > day).length;
        const delay = (src === "studio" ? Math.max(0, kind.studioDays - 1) + (jobs >= 2 * (v.assets.studio ?? 0) ? 2 : 0) : 0) + REVIEWS[review].days;
        const start = day + 1 + delay;
        const end = start + l.termDays;
        for (const [id, n] of Object.entries(alloc) as [AdsPlacementId, number][]) {
          if (boardCount(a, v.assets, id) < n) return `${PLACEMENT_BY_ID[id]!.name}不夠（有 ${boardCount(a, v.assets, id)} 面）`;
          if (peakUse(a, id, start, end, undefined, mask) + n > boardCount(a, v.assets, id)) return `${PLACEMENT_BY_ID[id]!.name}在那段期間排不下`;
        }
        const aud = args.aud ? AUDIENCE_BY_ID[String(args.aud)] : undefined;
        if (args.aud && !aud) return "沒有這個受眾";
        if (aud && a.stage < 4) return "受眾定向要媒體網第 4 階";
        const bundle = args.bundle ? BUNDLE_BY_ID[String(args.bundle)] : undefined;
        if (args.bundle && !bundle) return "沒有這個套餐";
        if (bundle && a.stage < 4) return "套餐要媒體網第 4 階";
        if (bundle && !bundleFits(bundle, alloc as Record<string, number>, mask)) return `排入的版位或時段湊不成「${bundle.name}」`;
        const upfront = (src === "studio" ? kind.cost : 0) + REVIEWS[review].cost;
        if (upfront > 0 && walletOf(s, v) < upfront) return `資金不足（素材與審稿要 ${money(upfront)}）`;
        const groups = Math.max(1, Math.round((a.vis ?? s.shops.length * 60 * ADS_TUNE.peoplePerGroup) / ADS_TUNE.peoplePerGroup));
        const passers = a.pass ?? passersOf(s.shops.length);
        const image = isImageObjective(l.objective);
        const mult = l.cpmMult ?? 1;
        const q = quoteAlloc(a, v, alloc, groups, passers, image, mult, a.sat ?? 1, mask, a.rail ?? 0);
        const cap = Math.round(l.budget * priceFactor(q.rateAvg) * mult * Math.max(0.4, maskShare(mask) / 0.8) * (bundle ? BUNDLE_PRICE : 1));
        const fee = Math.min(Math.round(q.flat * (bundle ? BUNDLE_PRICE : 1)), cap);
        (a.st ??= {}).signDay = day;
        const id = `C${a.nextId++}`;
        const u = unit(hash32(hash32(s.seed ^ (ADS_SALT + 9), day), strHash(id)));
        const [q0, q1] = kind.q;
        const qMid = (q0 + q1) / 2;
        const quality = (src === "studio" ? qMid + u * (q1 - qMid) : q0 + u * (qMid - q0)) + Math.min(0.1, 0.05 * (a.staff?.creative ?? 0));
        if (upfront > 0) {
          pay(s, v, upfront);
          s.today.fixed += upfront;
          v.profit -= upfront;
        }
        a.contracts.push({
          id,
          advertiser: l.advertiser,
          objective: l.objective,
          startDay: start,
          endDay: end,
          alloc,
          billing,
          fee: billing === "cpm" ? 0 : fee,
          cpm: billing === "cpm" ? Math.round(q.cpm * ADS_TUNE.cpmPremium) : Math.round(q.cpm),
          guaranteed: billing === "cpm" ? Math.round(q.expected * ADS_TUNE.guaranteeShare) : 0,
          cap: billing === "cpm" ? Math.round(cap * ADS_TUNE.cpmPremium) : cap,
          expected: Math.round(q.expected),
          term: l.termDays,
          counter: l.cpmMult,
          delivered: 0,
          owed: 0,
          paid: 0,
          sat: 60,
          lowDays: 0,
          mask,
          aud: aud?.id,
          bundle: bundle?.id,
          cr: { kind: kind.id, src, q: Math.round(quality * 100) / 100, fatigue: 0, review, since: day },
        });
        a.leads = a.leads.filter((x) => x.id !== l.id);
        note(a, day, `和 ${nameOf(l.advertiser)} 簽下 ${l.termDays} 天${maskName(mask)}檔期（${billing === "cpm" ? "曝光保證" : "固定檔費"}，${kind.name}${src === "studio" ? "・自製" : ""}）。`);
        return null;
      }
      case "renew": {
        const x = contract();
        if (!x) return "沒有這份合約";
        if (x.renewed) return "這份合約已經處理過續約";
        if (day < x.endDay - 3 || day >= x.endDay) return "快到期（最後 3 天）才能談續約";
        const mode = String(args.mode ?? "renew");
        if (mode === "release") {
          x.renewed = true;
          return null;
        }
        if (mode !== "renew" && mode !== "raise") return "續約方式無效";
        if (mode === "raise" && x.sat < 65) {
          x.renewed = true;
          note(a, day, `${nameOf(x.advertiser)} 不滿意要加價，不續約了。`);
          return null;
        }
        for (const [id, n] of Object.entries(x.alloc) as [AdsPlacementId, number][]) {
          if (peakUse(a, id, x.endDay, x.endDay + x.term, x.id, x.mask ?? ALL_SLOTS) + n > boardCount(a, v.assets, id)) return `${PLACEMENT_BY_ID[id]!.name}在續約期間排不下`;
        }
        const up = mode === "raise" ? 1.1 : 1;
        x.endDay += x.term;
        x.fee = Math.round(x.fee * up);
        x.cpm = Math.round(x.cpm * up);
        x.cap = Math.round(x.cap * up);
        x.renewed = true;
        a.rep = Math.min(100, a.rep + 0.2);
        note(a, day, `${nameOf(x.advertiser)} 續約 ${x.term} 天${mode === "raise" ? "（加價 10%）" : ""}。`);
        return null;
      }
      case "terminate": {
        const x = contract();
        if (!x) return "沒有這份合約";
        const from = Math.max(day + 1, x.startDay);
        const remaining = Math.max(0, x.endDay - from);
        const daily = x.billing === "cpm" ? (x.guaranteed / 1000) * x.cpm : x.fee;
        const penalty = Math.round(remaining * daily * ADS_TUNE.terminatePenalty);
        if (walletOf(s, v) < penalty) return `資金不足（違約金 ${money(penalty)}）`;
        if (penalty > 0) {
          pay(s, v, penalty);
          s.today.fixed += penalty;
          v.profit -= penalty;
        }
        a.rep = Math.max(0, a.rep - 2);
        closeContract(a, x, day, `撤檔，違約金 ${money(penalty)}`);
        note(a, day, `撤掉 ${nameOf(x.advertiser)} 的檔期，付違約金 ${money(penalty)}（口碑 −2）。`);
        return null;
      }
    }
    return "沒有這個動作";
  },
};
