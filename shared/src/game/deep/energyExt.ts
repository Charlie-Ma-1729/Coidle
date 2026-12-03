// 電力深度事業第三批：研發、維護與磨耗、地方關係、避險、容量拍賣、補助、16 個事件、每日／每週目標、成就、月報。
// 設計見 docs/venture-energy.md（A 9–14、C2、E、F）。純函式：只改 EnergyDeep，錢透過 EnergyEnv；**不 import energyCore**（核心 import 這裡）。
import { dayWeather } from "../weather";
import { powerPrice } from "../ventureSpecs";
import { SITE_BY_ID, brandOf } from "./energyPool";
import { avgPublic30, extremeOf, sunIndex, u01 } from "./energyPrice";
import { BALANCE, GEN_TYPES, type EnergyDay, type EnergyDeep, type EnergySite, type Fx, type GenType, type Hedge, type MonthAcc } from "./energyTypes";
import { vScale } from "../economy";

type Err = string | null;
export interface ExtEnv {
  seed: number;
  salt: number;
  cash: () => number;
  pay: (n: number) => void;
  credit: (n: number) => void;
}
const EPOCH = Math.floor(Date.UTC(2027, 3, 1) / 86_400_000);
const yen = (n: number): string => `¥${Math.round(n).toLocaleString("en-US")}`;
const siteOf = (e: EnergyDeep, id: unknown): EnergySite | undefined => e.sites.find((s) => s.id === id);
const sum = (a: number[]): number => a.reduce((p, c) => p + c, 0);
const hs = (x: string): number => {
  let h = 2166136261;
  for (let i = 0; i < x.length; i++) h = Math.imul(h ^ x.charCodeAt(i), 16777619);
  return h >>> 0;
};

export const EXT = {
  /** 磨耗：每日基準（×廠牌故障率）、對出力的影響、小修／大修／無人機的費用（每組）與停機天數 */
  wearDay: 0.003,
  wearOut: 0.15,
  maint: { small: { cost: vScale(15_000), down: 1, wear: 0.5, rank: 0 }, major: { cost: vScale(60_000), down: 3, wear: 1, rank: 2 }, drone: { cost: vScale(8_000), down: 0, wear: 0.25, rank: 0 } },
  /** 地方關係 */
  fundCost: vScale(2_000_000),
  fundDaily: vScale(2_000),
  hearingCost: vScale(600_000),
  plantCost: vScale(400_000),
  localCool: 30,
  /** 避險 */
  hedgeSpread: 0.03,
  hedgeMargin: 0.15,
  hedgeMaxShare: 0.6,
  hedgeCapShare: 0.1,
  weatherLoad: 1.15,
  /** 容量拍賣：清算價區間（¥／kW／日）、尖峰警報日罰款倍數 */
  capLow: 5,
  capHigh: 9,
  capPenalty: 3,
  /** 補助 */
  subPct: 0.2,
  subCap: vScale(12_000_000),
  subWin: 0.35,
  subDays: 60,
} as const;

// ───────── C2 研發 ─────────
export interface TechDef {
  id: string;
  name: string;
  desc: string;
  cost: number;
  days: number;
  rank: number;
  pre?: string;
}
export const TECHS: TechDef[] = [
  { id: "r_forecast", name: "日照風況預測系統", desc: "日前競標的不平衡費 −30%", cost: vScale(6_000_000), days: 10, rank: 3 },
  { id: "r_pv_eff", name: "高效率面板包", desc: "太陽能出力 +5%", cost: vScale(8_000_000), days: 14, rank: 0 },
  { id: "r_bifacial", name: "雙面板與追日架", desc: "太陽能出力 +6%", cost: vScale(12_000_000), days: 20, rank: 0, pre: "r_pv_eff" },
  { id: "r_bigblade", name: "大型葉片", desc: "風力出力 +8%", cost: vScale(14_000_000), days: 20, rank: 2 },
  { id: "r_scada", name: "遠端監視（SCADA）", desc: "運維費 −8%、磨耗速度 −25%", cost: vScale(7_000_000), days: 12, rank: 0 },
  { id: "r_drone", name: "無人機巡檢", desc: "運維費 −6%、解鎖無人機巡檢（不停機的維護）、冰雹損害機率 ×0.7", cost: vScale(5_000_000), days: 8, rank: 0, pre: "r_scada" },
  { id: "r_cell", name: "電池化學升級", desc: "蓄電循環劣化 −25%、往返效率 +3 點", cost: vScale(15_000_000), days: 24, rank: 3 },
  { id: "r_turbine", name: "小水力水車效率", desc: "小水力出力 +6%", cost: vScale(9_000_000), days: 14, rank: 1 },
  { id: "r_reinject", name: "地熱還原井", desc: "地熱出力 +4%、結垢事件機率 ×0.4", cost: vScale(18_000_000), days: 28, rank: 5 },
  { id: "r_vpp", name: "虛擬電廠聚合", desc: `${3} 個以上場址聚合賣需給調整力，每天多領近 7 日平均營收 4%`, cost: vScale(20_000_000), days: 30, rank: 6 },
];
export const TECH_BY_ID: Record<string, TechDef> = Object.fromEntries(TECHS.map((t) => [t.id, t]));
/** VPP：研發完成且 ≥3 個有機組的場址，每天多領近 7 日平均營收的 4% */
export const VPP = { rate: 0.04, sites: 3 };
export const vppActive = (e: EnergyDeep): boolean => has(e, "r_vpp") && e.sites.filter((s) => s.units.length > 0).length >= VPP.sites;

export type EsgGrade = "D" | "C" | "B" | "A" | "AA";
/** ESG 評級＝註銷的証書度數占累計發電的比例 */
export function esgGrade(e: EnergyDeep): EsgGrade {
  const r = e.stats.genKWh > 0 ? (e.retired ?? 0) / e.stats.genKWh : 0;
  return r >= 0.2 ? "AA" : r >= 0.1 ? "A" : r >= 0.05 ? "B" : r >= 0.01 ? "C" : "D";
}

/** 同業標竿「ひかり再生エネルギー」本月的平均度電成本（決定性；只供比較） */
export const peerLcoe = (day: number): number => 14 + ((Math.floor(day / 30) * 7919) % 100) / 25;

export const RP_VALUE = vScale(200_000); // 1 點研發點折抵的研發費

const has = (e: EnergyDeep, id: string): boolean => e.tech?.done.includes(id) ?? false;
/** 科技對各電源出力的倍率（總加成 ≤ +18%） */
export function techOut(e: EnergyDeep, t: GenType): number {
  let m = 0;
  if (t === "solar") m = (has(e, "r_pv_eff") ? 0.05 : 0) + (has(e, "r_bifacial") ? 0.06 : 0);
  else if (t === "wind") m = has(e, "r_bigblade") ? 0.08 : 0;
  else if (t === "hydro") m = has(e, "r_turbine") ? 0.06 : 0;
  else if (t === "geo") m = has(e, "r_reinject") ? 0.04 : 0;
  return 1 + Math.min(0.18, m);
}
/** 運維費倍率（≥ 0.8） */
export const techOpex = (e: EnergyDeep): number => Math.max(0.8, 1 - (has(e, "r_scada") ? 0.08 : 0) - (has(e, "r_drone") ? 0.06 : 0));
export const techImbalance = (e: EnergyDeep): number => (has(e, "r_forecast") ? 0.7 : 1);
export const techBatLife = (e: EnergyDeep): number => (has(e, "r_cell") ? 0.75 : 1);
export const techRte = (e: EnergyDeep): number => (has(e, "r_cell") ? 0.03 : 0);

export function researchStart(e: EnergyDeep, env: ExtEnv, args: Record<string, unknown>, day: number): Err {
  const t = typeof args.id === "string" ? TECH_BY_ID[args.id] : undefined;
  if (!t) return "沒有這項研發";
  const r = (e.tech ??= { done: [], rp: 0 });
  if (r.cur) return "同時只能研發一項";
  if (r.done.includes(t.id)) return "已經完成了";
  if (e.rank < t.rank) return `需要電氣事業資格 rank ${t.rank}`;
  if (t.pre && !r.done.includes(t.pre)) return `要先完成「${TECH_BY_ID[t.pre]!.name}」`;
  const rp = Math.min(Math.floor(r.rp), Math.floor((t.cost * 0.5) / RP_VALUE));
  const cost = t.cost - rp * RP_VALUE;
  if (env.cash() < cost) return `現金不足：${yen(cost)}${rp ? `（已折抵 ${rp} 點研發點）` : ""}`;
  env.pay(cost);
  r.rp -= rp;
  r.cur = { id: t.id, start: day, end: day + t.days };
  return null;
}

// ───────── A10 維護與磨耗、A11 地方關係 ─────────
export const wearOf = (s: EnergySite): number => s.wear ?? 0;
export const localOf = (s: EnergySite): number => s.local ?? 100 - (SITE_BY_ID[s.pool]?.oppose0 ?? 20);
export const outWear = (s: EnergySite): number => 1 - EXT.wearOut * wearOf(s);
export const isDown = (e: EnergyDeep, s: EnergySite, day: number): boolean => (s.down ?? 0) > day || (e.fx ?? []).some((f) => f.kind === "down" && f.until > day && (f.site === undefined || f.site === s.id));
/** 事件造成的出力倍率（暫時） */
export const fxOut = (e: EnergyDeep, s: EnergySite, day: number): number => (e.fx ?? []).filter((f) => f.kind === "out" && f.until > day && (f.site === undefined || f.site === s.id)).reduce((p, f) => p * f.v, 1);

const unitCount = (s: EnergySite): number => s.units.reduce((p, u) => p + u.n, 0) + (s.battery?.n ?? 0);

export function maintDo(e: EnergyDeep, env: ExtEnv, args: Record<string, unknown>, day: number): Err {
  const s = siteOf(e, args.site);
  if (!s) return "沒有這個場址";
  const kind = args.depth as keyof typeof EXT.maint;
  const m = EXT.maint[kind];
  if (!m) return "沒有這種維護";
  if (e.rank < m.rank) return `大修需要 rank ${m.rank}`;
  if (kind === "drone" && !has(e, "r_drone")) return "需要先完成「無人機巡檢」研發";
  const n = unitCount(s);
  if (n === 0) return "場址上還沒有設備";
  if (isDown(e, s, day)) return "這個場址正在停機中";
  if (wearOf(s) < 0.02) return "設備狀況良好，不需要維護";
  const cost = m.cost * n;
  if (env.cash() < cost) return `現金不足：${yen(cost)}`;
  env.pay(cost);
  s.wear = Math.max(0, wearOf(s) - m.wear);
  if (m.down > 0) s.down = day + m.down;
  const cnt = (e.cnt ??= {});
  cnt.maintWeek = (cnt.maintWeek ?? 0) + 1;
  return null;
}

export function localDeal(e: EnergyDeep, env: ExtEnv, args: Record<string, unknown>, day: number): Err {
  const s = siteOf(e, args.site);
  if (!s) return "沒有這個場址";
  const offer = args.offer;
  if (offer === "fund") {
    if (s.fund) return "已經有回饋金協議了";
    if (env.cash() < EXT.fundCost) return `現金不足：${yen(EXT.fundCost)}`;
    env.pay(EXT.fundCost);
    s.fund = true;
    s.local = Math.min(100, localOf(s) + 25);
    return null;
  }
  if (offer !== "hearing" && offer !== "plant") return "沒有這種做法";
  if (s.localAt !== undefined && day - s.localAt < EXT.localCool) return `${EXT.localCool} 天內只能做一次（還要 ${EXT.localCool - (day - s.localAt)} 天）`;
  const cost = offer === "hearing" ? EXT.hearingCost : EXT.plantCost;
  if (env.cash() < cost) return `現金不足：${yen(cost)}`;
  env.pay(cost);
  s.localAt = day;
  s.local = Math.min(100, localOf(s) + (offer === "hearing" ? 15 : 8));
  return null;
}

// ───────── A9 避險 ─────────
const gen7 = (e: EnergyDeep): number => (e.gen7 && e.gen7.length > 0 ? sum(e.gen7) / e.gen7.length : e.last?.genTotal ?? 0);
const fwdPrice = (day: number, tenor: number): number => {
  let s = 0;
  for (let k = 0; k < tenor; k++) s += powerPrice(day + k);
  return s / tenor;
};
const notionalUsed = (e: EnergyDeep, day: number): number => (e.hedges ?? []).filter((h) => h.end > day).reduce((p, h) => p + h.notional, 0);

/** 天氣保險的保費（每度名目、全期）：用過去 30 天的日照指數分布估期望賠付 × 115% */
function weatherPremium(day: number, tenor: number, thr: number): number {
  let ex = 0;
  for (let k = 1; k <= 30; k++) ex += Math.max(0, thr - sunIndex(day - k));
  return (ex / 30) * tenor * EXT.weatherLoad;
}
export const SUN_BASE = 8.6; // 日照指數的典型值（固定門檻用）

export function hedgeOpen(e: EnergyDeep, env: ExtEnv, args: Record<string, unknown>, day: number): Err {
  if (e.rank < 4) return "避險需要 rank 4（FIP・避險資格）";
  const kind = args.kind as Hedge["kind"];
  if (kind !== "swap" && kind !== "collar" && kind !== "weather") return "沒有這種避險";
  if (kind === "weather" && !has(e, "r_forecast")) return "天氣保險需要先完成「日照風況預測系統」研發";
  const notional = Math.round(Number(args.notional));
  const tenor = Math.round(Number(args.tenor ?? 7));
  if (!Number.isFinite(notional) || notional < 100) return "名目量至少 100 度／日";
  if (tenor !== 7 && tenor !== 14) return "期間只能是 7 或 14 天";
  const cap = gen7(e) * EXT.hedgeMaxShare;
  if (notionalUsed(e, day) + notional > cap + 1e-6) return `名目量超過近 7 日平均發電的 ${EXT.hedgeMaxShare * 100}%（還剩 ${Math.max(0, Math.floor(cap - notionalUsed(e, day))).toLocaleString("en-US")} 度／日）`;
  if ((e.hedges ?? []).filter((h) => h.end > day).length >= 4) return "同時最多 4 筆避險";
  const fwd = fwdPrice(day, tenor);
  const fee = notional * tenor * fwd * EXT.hedgeSpread;
  const margin = notional * tenor * fwd * EXT.hedgeMargin;
  const h: Hedge = { id: `${kind}@${day}@${notional}`, kind, start: day + 1, end: day + 1 + tenor, notional, margin, pnl: 0 };
  let upfront = fee;
  if (kind === "swap") h.fixed = Math.round(fwd * 100) / 100;
  else if (kind === "collar") {
    h.floor = Math.round(fwd * 0.92 * 100) / 100;
    h.cap = Math.round(fwd * 1.12 * 100) / 100;
  } else {
    h.thr = SUN_BASE * 0.9;
    upfront = notional * weatherPremium(day, tenor, h.thr) * fwd * 0.12;
  }
  if (env.cash() < upfront + margin) return `現金不足：手續費／保費 ${yen(upfront)}＋保證金 ${yen(margin)}（到期返還）`;
  env.pay(upfront + margin);
  (e.hedges ??= []).push(h);
  return null;
}
export function hedgeClose(e: EnergyDeep, env: ExtEnv, args: Record<string, unknown>, day: number): Err {
  const i = (e.hedges ?? []).findIndex((h) => h.id === args.id);
  if (i < 0) return "沒有這筆避險";
  const h = e.hedges![i]!;
  const left = Math.max(0, h.end - Math.max(day, h.start));
  env.credit(Math.round(h.margin));
  if (h.kind !== "weather") env.pay(Math.round(h.notional * left * ((h.fixed ?? h.floor ?? 0) * 0.01))); // 提前平倉成本
  e.hedges!.splice(i, 1);
  return null;
}
function hedgeDaily(e: EnergyDeep, env: ExtEnv, day: number, spotAvg: number): number {
  let pnl = 0;
  const keep: Hedge[] = [];
  for (const h of e.hedges ?? []) {
    if (day >= h.start && day < h.end) {
      let p = 0;
      if (h.kind === "swap") p = h.notional * (h.fixed! - spotAvg);
      else if (h.kind === "collar") p = h.notional * (Math.max(0, h.floor! - spotAvg) - Math.max(0, spotAvg - h.cap!));
      else p = h.notional * powerPrice(day) * Math.max(0, (h.thr! - sunIndex(day)) / SUN_BASE) * 2.2;
      h.pnl += p;
      pnl += p;
    }
    if (h.end <= day + 1 && day >= h.end - 1) env.credit(Math.round(h.margin)); // 到期返還保證金
    else keep.push(h);
  }
  e.hedges = keep;
  // 30 天累計損益上限：不超過 30 天發電收入的 10%
  const hc = (e.hcum ??= { from: day, pnl: 0 });
  if (day - hc.from >= 30) {
    hc.from = day;
    hc.pnl = 0;
  }
  const rev30 = (e.rev7 && e.rev7.length > 0 ? sum(e.rev7) / e.rev7.length : 0) * 30;
  const lim = rev30 * EXT.hedgeCapShare;
  const next = Math.max(-lim, Math.min(lim, hc.pnl + pnl));
  const applied = lim > 0 ? next - hc.pnl : 0;
  hc.pnl = lim > 0 ? next : hc.pnl;
  return applied;
}

// ───────── A13 容量拍賣 ─────────
const quarterOf = (day: number): number => Math.floor((day - EPOCH) / 90);
export const capClear = (q: number, salt: number): number => EXT.capLow + (EXT.capHigh - EXT.capLow) * u01(salt, q, 0xca9);
/** 可承諾的容量（kW）：生質 ＋ 運轉模式不是閒置的蓄電 */
export function dispatchableKw(e: EnergyDeep): number {
  let kw = 0;
  for (const s of e.sites) {
    kw += s.units.filter((u) => u.type === "bio").reduce((p, u) => p + u.n * BALANCE.bioMaxH, 0);
    if (s.battery && s.battery.mode !== "idle") kw += s.battery.n * BALANCE.batPower * (1 - s.battery.reserve / 100 + (s.battery.reserve > 0 ? 0 : 0)) * s.battery.soh;
  }
  return Math.floor(kw);
}
export function capBid(e: EnergyDeep, env: ExtEnv, args: Record<string, unknown>, day: number): Err {
  if (e.rank < 3) return "容量拍賣需要 rank 3";
  const q = quarterOf(day);
  if (day - (EPOCH + q * 90) >= 10) return "每季只有前 10 天可以報價";
  if (e.cap && e.cap.q === q) return "這一季已經報過價了";
  const kw = Math.floor(Number(args.kw));
  const price = Number(args.price);
  if (!Number.isFinite(kw) || kw < 100) return "容量至少 100 kW";
  if (kw > dispatchableKw(e)) return `可調度容量只有 ${dispatchableKw(e)} kW（生質＋運轉中的蓄電）`;
  if (!Number.isFinite(price) || price < 1 || price > 40) return "報價要在 ¥1–40／kW／日";
  const clear = capClear(q, env.salt);
  e.cap = { q, kw, price, won: price <= clear, clear: Math.round(clear * 100) / 100, earned: 0, penalty: 0 };
  return null;
}

// ───────── A14 補助 ─────────
/** 蓋機組時的補助折扣（第一筆開工款之前呼叫；回傳折扣額並消耗額度） */
export function subDiscount(e: EnergyDeep, total: number, day: number): number {
  const s = e.sub;
  if (!s || day > s.until || s.left <= 0) return 0;
  const d = Math.min(total * s.pct, s.left);
  s.left -= d;
  return Math.round(d);
}

// ───────── E 事件 ─────────
export interface EvOpt {
  id: string;
  label: string;
  hint: string;
  run: (c: EvCtx) => string;
}
export interface EvDef {
  id: string;
  icon: string;
  title: string;
  text: string;
  when: (c: EvCtx) => boolean;
  opts: EvOpt[];
  def: string;
}
export interface EvCtx {
  e: EnergyDeep;
  env: ExtEnv;
  day: number;
  /** 成本單位 D：近 7 日平均日營收（至少 ¥50k） */
  D: number;
  site?: EnergySite;
  roll: (tag: number) => number;
  cash: (n: number) => void;
  fx: (f: Fx) => void;
}
const hasType = (e: EnergyDeep, t: GenType): boolean => e.sites.some((s) => s.units.some((u) => u.type === t && u.n > 0));
const sitesWith = (e: EnergyDeep, t: GenType): EnergySite[] => e.sites.filter((s) => s.units.some((u) => u.type === t && u.n > 0));
const hasBat = (e: EnergyDeep): boolean => e.sites.some((s) => s.battery);
const ppaShare = (e: EnergyDeep, day: number): number => {
  const cs = (e.contracts ?? []).filter((c) => c.end > day);
  return cs.length ? Math.min(1, sum(cs.map((c) => c.share)) / Math.max(1, e.sites.filter((s) => s.units.length).length)) : 0;
};
const pay = (c: EvCtx, d: number): void => c.cash(-Math.round(c.D * d));
const D_ = (c: EvCtx, d: number): string => yen(c.D * d);

export const EVENTS: EvDef[] = [
  {
    id: "heat", icon: "🥵", title: "酷暑尖峰警報", text: "氣溫衝上 33 度，晚間尖峰電價看漲。",
    when: (c) => dayWeather(c.day).temp >= 33 || powerPrice(c.day) >= 26,
    opts: [
      { id: "a", label: "全力放電＋加開生質", hint: "成本 0.2 天營收；70% 抓到尖峰、賺 0.5 天營收，30% 白磨損", run: (c) => { pay(c, 0.2); if (c.roll(1) < 0.7) { c.cash(c.D * 0.5); return "抓到尖峰，額外進帳"; } return "尖峰晚到，白磨損了"; } },
      { id: "b", label: "照常", hint: "什麼都不做", run: () => "照常運轉" },
      { id: "c", label: "提前解約部分 PPA 改賣現貨", hint: "違約金 1.5 天營收；賭尖峰持續（55% 賺 3 天營收）", run: (c) => { pay(c, 1.5); if (c.roll(2) < 0.55) { c.cash(c.D * 3); return "賭對了，現貨價撐了三天"; } return "尖峰沒撐住，白付違約金"; } },
    ], def: "b",
  },
  {
    id: "cold", icon: "🥶", title: "寒流", text: "氣溫探底，風力出力高、燃料現貨貴。",
    when: (c) => dayWeather(c.day).temp <= 2,
    opts: [
      { id: "a", label: "啟動備用生質", hint: "風險：燃料現貨 +20%（10 天）", run: (c) => { c.fx({ kind: "fuel", until: c.day + 10, v: 1.2 }); c.cash(c.D * 0.3); return "生質多開了幾天，燃料變貴"; } },
      { id: "b", label: "加碼 swap 避險", hint: "價差 0.1 天營收；寒流若提早結束＝白費", run: (c) => { pay(c, 0.1); return "鎖了價，但這次價差不大"; } },
      { id: "c", label: "不動", hint: "風力出力高，順風", run: () => "順風，沒事" },
    ], def: "c",
  },
  {
    id: "typhoon", icon: "🌀", title: "颱風接近", text: "暴風雨來襲，風機要不要順槳停機？",
    when: (c) => dayWeather(c.day).kind === "storm" && hasType(c.e, "wind"),
    opts: [
      { id: "a", label: "風機順槳停機＋蓄電全充", hint: "停發 1 天，0 損傷", run: (c) => { for (const s of sitesWith(c.e, "wind")) c.fx({ kind: "down", site: s.id, until: c.day + 1, v: 0 }); return "停機避風頭，安然無恙"; } },
      { id: "b", label: "硬撐", hint: "35% 葉片損壞（約 1.5 天營收 + 停 3 天）、否則賺到暴風價 0.4 天營收", run: (c) => { if (c.roll(3) < 0.35) { pay(c, 1.5); for (const s of sitesWith(c.e, "wind")) c.fx({ kind: "down", site: s.id, until: c.day + 3, v: 0 }); return "葉片損壞，停機搶修"; } c.cash(c.D * 0.4); return "撐過去了，賺到暴風價"; } },
      { id: "c", label: "搶在颱風前把電池放空賣尖峰", hint: "賺 0.15 天營收", run: (c) => { c.cash(hasBat(c.e) ? c.D * 0.15 : 0); return hasBat(c.e) ? "電池放空賣了尖峰" : "沒有蓄電可放"; } },
    ], def: "a",
  },
  {
    id: "hail", icon: "🌩️", title: "冰雹與強風", text: "強對流來襲，面板可能受損。",
    when: (c) => dayWeather(c.day).kind === "storm" && hasType(c.e, "solar"),
    opts: [
      { id: "a", label: "加保加固", hint: "成本 0.3 天營收", run: (c) => { pay(c, 0.3); return "加固完成，無損失"; } },
      { id: "b", label: "臨時覆蓋", hint: "成本 0.15 天營收，70% 有效", run: (c) => { pay(c, 0.15); if (c.roll(4) < 0.7) return "覆蓋有效"; pay(c, 2); return "覆蓋被吹掉，面板受損"; } },
      { id: "c", label: "不管", hint: `${40}% 面板受損（修繕 5 天營收；有無人機降到 28%）`, run: (c) => { if (c.roll(5) < (has(c.e, "r_drone") ? 0.28 : 0.4)) { pay(c, 5); return "面板受損，修繕費用不小"; } return "運氣好，沒事"; } },
    ], def: "c",
  },
  {
    id: "fitcut", icon: "📜", title: "收購價調降公告", text: "政府公告 FIT 新認定價下修，7 天內舊價申請有效。",
    when: (c) => c.e.sites.some((s) => s.route === "fit") || c.e.rank >= 1,
    opts: [
      { id: "a", label: "趕在期限前申請認定鎖舊價", hint: "手續 0.4 天營收；工期賭局（60% 趕上，賺 1.2 天營收）", run: (c) => { pay(c, 0.4); if (c.roll(6) < 0.6) { c.cash(c.D * 1.2); return "趕上了，鎖住舊價"; } return "來不及，保證金沒收"; } },
      { id: "b", label: "轉 FIP 或市場", hint: "價格持平、波動上升", run: () => "改走市場，價格持平" },
      { id: "c", label: "吃下降價", hint: "7 天營收 ×0.92", run: (c) => { c.fx({ kind: "rev", until: c.day + 7, v: 0.92 }); return "吃下降價"; } },
    ], def: "c",
  },
  {
    id: "fipcut", icon: "🏛️", title: "制度改革：FIP 基準價下修", text: "FIP 的基準價將下修。",
    when: (c) => c.e.sites.some((s) => s.route === "fip"),
    opts: [
      { id: "a", label: "立刻轉市場", hint: "放棄溢價、保留上檔", run: (c) => { for (const s of c.e.sites) if (s.route === "fip" && s.fip) s.fip.until = c.day; return "轉為市場價"; } },
      { id: "b", label: "續留 FIP", hint: "溢價減少 15%（30 天）", run: (c) => { c.fx({ kind: "rev", until: c.day + 30, v: 0.985 }); return "溢價變少"; } },
      { id: "c", label: "加簽 collar", hint: "價差 0.2 天營收", run: (c) => { pay(c, 0.2); return "加簽了下限保護"; } },
    ], def: "b",
  },
  {
    id: "inverter", icon: "🔌", title: "變流器故障", text: "有場址的變流器跳了。",
    when: (c) => c.e.sites.some((s) => wearOf(s) > 0.15 && s.units.length > 0),
    opts: [
      { id: "a", label: "立刻維修", hint: "0.4 天營收", run: (c) => { pay(c, 0.4); if (c.site) c.site.wear = Math.max(0, wearOf(c.site) - 0.3); return "修好了"; } },
      { id: "b", label: "等廠商", hint: "60% 該場址 3 天出力 ×0.85", run: (c) => { if (c.roll(7) < 0.6 && c.site) c.fx({ kind: "out", site: c.site.id, until: c.day + 3, v: 0.85 }); return "廠商慢慢來"; } },
      { id: "c", label: "換新一代變流器", hint: "1.5 天營收，磨耗歸零", run: (c) => { pay(c, 1.5); if (c.site) c.site.wear = 0; return "換新了，磨耗歸零"; } },
    ], def: "b",
  },
  {
    id: "blackout", icon: "⚡", title: "區域停電（電網事故）", text: "電網節點發生事故。",
    when: (c) => c.e.sites.length > 0,
    opts: [
      { id: "a", label: "孤島運轉", hint: "需蓄電且保留 ≥ 30%：賺備援補償 0.8 天營收，否則 0", run: (c) => { const ok = c.e.sites.some((s) => s.battery && s.battery.reserve >= 30); if (ok) c.cash(c.D * 0.8); return ok ? "孤島運轉，領到備援補償" : "條件不符，只能停機"; } },
      { id: "b", label: "停機等復電", hint: "當天損失 0.3 天營收", run: (c) => { pay(c, 0.3); return "停機等復電"; } },
      { id: "c", label: "趁停電維護", hint: "所有場址磨耗 −0.3，不另外損失", run: (c) => { for (const s of c.e.sites) s.wear = Math.max(0, wearOf(s) - 0.3); return "趁機做了維護"; } },
    ], def: "b",
  },
  {
    id: "oppose", icon: "🏘️", title: "地方居民反對", text: "附近居民對場址有意見。",
    when: (c) => c.e.sites.some((s) => localOf(s) < 40 && s.units.some((u) => u.type === "wind" || u.type === "geo")),
    opts: [
      { id: "a", label: "回饋金協議", hint: "1.2 天營收，之後每日 ¥2,000 永久", run: (c) => { pay(c, 1.2); if (c.site) { c.site.fund = true; c.site.local = Math.min(100, localOf(c.site) + 25); } return "簽了回饋金協議"; } },
      { id: "b", label: "說明會＋景觀植栽", hint: "0.5 天營收，60% 平息", run: (c) => { pay(c, 0.5); if (c.roll(8) < 0.6 && c.site) { c.site.local = Math.min(100, localOf(c.site) + 20); return "居民接受了"; } return "沒談成"; } },
      { id: "c", label: "強行推進", hint: "45% 訴訟停工 20 天、關係 −20", run: (c) => { if (c.roll(9) < 0.45 && c.site) { c.fx({ kind: "down", site: c.site.id, until: c.day + 20, v: 0 }); c.site.local = Math.max(0, localOf(c.site) - 20); return "訴訟，場址停工 20 天"; } return "無事"; } },
    ], def: "c",
  },
  {
    id: "curtail", icon: "📉", title: "出力抑制指令", text: "電網壅塞，non-firm 場址被要求削減出力。",
    when: (c) => c.e.sites.some((s) => !s.grid.firm && s.units.length > 0),
    opts: [
      { id: "a", label: "配合", hint: "當日損失 0.2 天營收，無補償", run: (c) => { pay(c, 0.2); return "配合削減"; } },
      { id: "b", label: "付費升級 firm", hint: "2 天營收；之後不再被抑制", run: (c) => { pay(c, 2); const s = c.e.sites.find((x) => !x.grid.firm && x.units.length > 0); if (s) s.grid.firm = true; return "升級為 firm"; } },
      { id: "c", label: "用蓄電吸收", hint: "需有蓄電：只損失 0.05 天營收", run: (c) => { if (hasBat(c.e)) { pay(c, 0.05); return "蓄電吸收了"; } pay(c, 0.2); return "沒有蓄電，只能配合"; } },
    ], def: "a",
  },
  {
    id: "gridreview", icon: "🧮", title: "併網審查結果", text: "電力公司的併網審查回覆了。",
    when: (c) => c.e.sites.some((s) => s.grid.tier >= 1),
    opts: [
      { id: "a", label: "接受縮減容量", hint: "不花錢，該場址併網上限不變但 7 天出力 ×0.9", run: (c) => { if (c.site) c.fx({ kind: "out", site: c.site.id, until: c.day + 7, v: 0.9 }); return "接受縮減"; } },
      { id: "b", label: "付工事負擔金擴建", hint: "3 天營收，滿額併網", run: (c) => { pay(c, 3); return "擴建完成"; } },
      { id: "c", label: "改 non-firm", hint: "省 0.5 天營收，但會被抑制", run: (c) => { c.cash(c.D * 0.5); const s = c.site; if (s) s.grid.firm = false; return "改為 non-firm"; } },
    ], def: "a",
  },
  {
    id: "credit", icon: "🏢", title: "買家信用惡化", text: "PPA 買家的信用出了狀況。",
    when: (c) => (c.e.contracts ?? []).some((x) => x.end > c.day),
    opts: [
      { id: "a", label: "提前解約收保證金", hint: "損失剩餘合約溢價；收回 0.3 天營收", run: (c) => { const k = (c.e.contracts ?? []).findIndex((x) => x.end > c.day); if (k >= 0) c.e.contracts!.splice(k, 1); c.cash(c.D * 0.3); return "解約收回保證金"; } },
      { id: "b", label: "降價續約換延長", hint: "價 −4%、期 +60 天", run: (c) => { const x = (c.e.contracts ?? []).find((y) => y.end > c.day); if (x) { x.price *= 0.96; x.end += 60; } return "降價續約"; } },
      { id: "c", label: "要求擔保", hint: "70% 買家接受、30% 解約", run: (c) => { if (c.roll(10) < 0.3) { const k = (c.e.contracts ?? []).findIndex((x) => x.end > c.day); if (k >= 0) c.e.contracts!.splice(k, 1); return "買家解約了"; } return "買家接受擔保"; } },
    ], def: "b",
  },
  {
    id: "green", icon: "🌱", title: "企業想買綠電", text: "有企業想要簽綠電附加的 PPA。",
    when: (c) => c.e.rep >= 15 && c.e.sites.length > 0,
    opts: [
      { id: "a", label: "簽綠電附加", hint: "手續 0.2 天營收；80% 履約，賺 0.6 天營收", run: (c) => { pay(c, 0.2); if (c.roll(11) < 0.8) { c.cash(c.D * 0.6); return "對方履約，賺到綠電附加"; } return "對方沒履約"; } },
      { id: "b", label: "還價", hint: "50% 談成賺 0.7 天營收、50% 對方走掉", run: (c) => { if (c.roll(12) < 0.5) { c.cash(c.D * 0.7); return "還價成功"; } return "對方走掉"; } },
      { id: "c", label: "婉拒", hint: "不影響", run: () => "婉拒" },
    ], def: "c",
  },
  {
    id: "fuel", icon: "🔥", title: "燃料價格飆漲", text: "生質燃料現貨價大漲。",
    when: (c) => hasType(c.e, "bio"),
    opts: [
      { id: "a", label: "轉長約", hint: "價 +5%，但鎖定 20 天", run: (c) => { c.fx({ kind: "fuel", until: c.day + 20, v: 1.05 }); return "轉為長約"; } },
      { id: "b", label: "停機", hint: "損失 0.3 天營收", run: (c) => { pay(c, 0.3); for (const s of sitesWith(c.e, "bio")) c.fx({ kind: "down", site: s.id, until: c.day + 3, v: 0 }); return "停機三天"; } },
      { id: "c", label: "買現貨續跑", hint: "燃料 +25%（5 天）", run: (c) => { c.fx({ kind: "fuel", until: c.day + 5, v: 1.25 }); return "吃下燃料漲價"; } },
    ], def: "c",
  },
  {
    id: "subsidy", icon: "🎰", title: "補助公募", text: "新一季的再エネ補助開始公募。",
    when: (c) => c.day - (EPOCH + quarterOf(c.day) * 90) < 12 && (c.e.cnt?.subQ ?? -1) !== quarterOf(c.day),
    opts: [
      { id: "a", label: "申請", hint: "0.3 天營收；抽中 35%：資本支出折扣 20%（上限 ¥12M、60 天內開工）", run: (c) => { pay(c, 0.3); (c.e.cnt ??= {}).subQ = quarterOf(c.day); if (c.roll(13) < EXT.subWin) { c.e.sub = { pct: EXT.subPct, left: EXT.subCap, until: c.day + EXT.subDays }; return "抽中了！60 天內蓋機組有折扣"; } return "沒抽中"; } },
      { id: "b", label: "放棄", hint: "不花錢", run: (c) => { (c.e.cnt ??= {}).subQ = quarterOf(c.day); return "放棄這季"; } },
    ], def: "b",
  },
  {
    id: "drought", icon: "🌊", title: "渇水／土砂堆積／地熱結垢", text: "小水力或地熱場址出了狀況。",
    when: (c) => hasType(c.e, "hydro") || hasType(c.e, "geo"),
    opts: [
      { id: "a", label: "立刻清砂／洗井", hint: "0.5 天營收", run: (c) => { pay(c, 0.5); return "處理完成"; } },
      { id: "b", label: "延後", hint: "出力 −20%（10 天）", run: (c) => { for (const s of [...sitesWith(c.e, "hydro"), ...sitesWith(c.e, "geo")]) c.fx({ kind: "out", site: s.id, until: c.day + 10, v: 0.8 }); return "延後處理，出力下降"; } },
      { id: "c", label: "趁機升級設備", hint: "1.2 天營收＋停機 2 天，之後同類事件機率 ×0.5", run: (c) => { pay(c, 1.2); (c.e.cnt ??= {}).droughtUp = 1; for (const s of [...sitesWith(c.e, "hydro"), ...sitesWith(c.e, "geo")]) c.fx({ kind: "down", site: s.id, until: c.day + 2, v: 0 }); return "設備升級了"; } },
    ], def: "b",
  },
];
export const EVENT_BY_ID: Record<string, EvDef> = Object.fromEntries(EVENTS.map((x) => [x.id, x]));
export const EVENT_DAYS = 2;

function evCtx(e: EnergyDeep, env: ExtEnv, day: number, site?: EnergySite): EvCtx {
  const D = Math.max(vScale(50_000), e.rev7 && e.rev7.length > 0 ? sum(e.rev7) / e.rev7.length : 0);
  return {
    e, env, day, D, site,
    roll: (tag) => u01(env.seed, day * 31 + hs(e.ev?.id ?? "x"), 0xe500 + tag),
    cash: (n) => (n >= 0 ? env.credit(Math.round(n)) : env.pay(Math.round(-n))),
    fx: (f) => { (e.fx ??= []).push(f); },
  };
}
function pickSite(e: EnergyDeep, def: EvDef, day: number, seed: number): EnergySite | undefined {
  const list = def.id === "inverter" ? e.sites.filter((s) => wearOf(s) > 0.15 && s.units.length > 0) : def.id === "oppose" ? e.sites.filter((s) => localOf(s) < 40 && s.units.some((u) => u.type === "wind" || u.type === "geo")) : e.sites.filter((s) => s.units.length > 0 || s.grid.tier >= 1);
  return list.length ? list[Math.floor(u01(seed, day, 0xe9e) * list.length) % list.length] : undefined;
}

export function eventPick(e: EnergyDeep, env: ExtEnv, args: Record<string, unknown>, day: number): Err {
  const ev = e.ev;
  if (!ev) return "現在沒有待處理的事件";
  const def = EVENT_BY_ID[ev.id]!;
  const opt = def.opts.find((o) => o.id === args.opt);
  if (!opt) return "沒有這個選項";
  settleEvent(e, env, day, opt.id);
  return null;
}
function settleEvent(e: EnergyDeep, env: ExtEnv, day: number, optId: string): void {
  const ev = e.ev!;
  const def = EVENT_BY_ID[ev.id]!;
  const opt = def.opts.find((o) => o.id === optId) ?? def.opts.find((o) => o.id === def.def)!;
  const c = evCtx(e, env, ev.day, ev.site ? siteOf(e, ev.site) : undefined);
  const text = opt.run(c);
  (e.evLog ??= []).push({ day, id: def.id, opt: opt.label, text });
  if (e.evLog.length > 12) e.evLog.shift();
  if (def.id === "inverter") (e.cnt ??= {}).faultWeek = ((e.cnt ??= {}).faultWeek ?? 0) + 1;
  delete e.ev;
}
function eventDaily(e: EnergyDeep, env: ExtEnv, day: number): void {
  if (e.ev && day > e.ev.deadline) settleEvent(e, env, day, EVENT_BY_ID[e.ev.id]!.def);
  if (e.ev || e.sites.length === 0 || e.noEvents) return;
  // 故障（磨耗高）優先；其他 8%／日
  let id: string | undefined;
  const worn = e.sites.filter((s) => wearOf(s) > 0.15 && s.units.length > 0 && !isDown(e, s, day));
  if (worn.some((s) => u01(env.seed, day * 17 + hs(s.id), 0xfa11) < 0.004 + 0.02 * wearOf(s) * (brandOf(s.units[0]!.brand)?.fail ?? 1))) id = "inverter";
  if (!id && u01(env.seed, day, 0xe0) < 0.08) {
    const c = evCtx(e, env, day);
    const pool = EVENTS.filter((d) => d.id !== "inverter" && d.when(c));
    // 機率修正：寒流／酷暑本來就罕見，天氣類事件優先
    const weight = (d: EvDef): number => (d.id === "heat" || d.id === "cold" || d.id === "typhoon" || d.id === "hail" ? 4 : d.id === "drought" && (e.cnt?.droughtUp ?? 0) > 0 ? 0.5 : d.id === "subsidy" ? 6 : 1);
    const total = sum(pool.map(weight));
    let r = u01(env.seed, day, 0xe1) * total;
    for (const d of pool) {
      r -= weight(d);
      if (r <= 0) { id = d.id; break; }
    }
  }
  if (!id) return;
  const def = EVENT_BY_ID[id]!;
  e.ev = { id, day, deadline: day + EVENT_DAYS, site: pickSite(e, def, day, env.seed)?.id };
}

// ───────── F 目標、成就 ─────────
export interface GoalDef {
  id: number;
  name: string;
  ok: (e: EnergyDeep, d: EnergyDay, day: number) => boolean;
  applies?: (e: EnergyDeep) => boolean;
}
const rated = (d: EnergyDay): boolean => d.cf > 0;
export const DAILY_GOALS: GoalDef[] = [
  { id: 0, name: "今日容量因數 ≥ 22%", ok: (_e, d) => d.cf >= 0.22 },
  { id: 1, name: "今天零棄電", ok: (_e, d) => rated(d) && d.curtailed < 1 },
  { id: 2, name: "蓄電淨利 ≥ ¥20,000", ok: (_e, d) => d.batteryNet >= vScale(20_000), applies: (e) => hasBat(e) },
  { id: 3, name: "日前競標不平衡費 < ¥3,000", ok: (_e, d) => Math.abs(d.rev?.imbalance ?? 0) < vScale(3_000), applies: (e) => (e.bid?.share ?? 0) > 0 },
  { id: 4, name: "今日捕獲價 ≥ 當日均價", ok: (_e, d) => d.captureAvg >= d.spotAvg, applies: (e) => e.sites.some((s) => s.units.length > 0) },
  { id: 5, name: "所有場址磨耗低於 30%", ok: (e) => e.sites.length > 0 && e.sites.every((s) => wearOf(s) < 0.3) },
  { id: 6, name: "今天沒有場址停機", ok: (e, _d, day) => e.sites.length > 0 && e.sites.every((s) => !isDown(e, s, day)) },
  { id: 7, name: "生質今天有運轉", ok: (_e, d) => (d.gen.bio ?? 0) > 0, applies: (e) => hasType(e, "bio") },
  { id: 8, name: "今天賣出証書", ok: (e, _d, day) => e.soldCertDay === day, applies: (e) => e.rank >= 3 },
  { id: 9, name: "所有場址地方關係 ≥ 50", ok: (e) => e.sites.length > 0 && e.sites.every((s) => localOf(s) >= 50) },
];
export const WEEKLY_GOALS: { id: number; name: string; ok: (e: EnergyDeep, a: NonNullable<EnergyDeep["weekly"]>["acc"]) => boolean; applies?: (e: EnergyDeep) => boolean }[] = [
  { id: 0, name: "週容量因數 ≥ 20%", ok: (_e, a) => a.rated > 0 && a.gen / (a.rated * 24 * 7) >= 0.2 },
  { id: 1, name: "週度電成本 ≤ ¥14", ok: (_e, a) => a.gen > 0 && a.cost / a.gen <= 14 },
  { id: 2, name: "週避險損益絕對值 ≤ 週營收 5%", ok: (_e, a) => a.hedgeAbs <= a.rev * 0.05, applies: (e) => (e.hedges ?? []).length > 0 },
  { id: 3, name: "完成 1 次維護且沒有故障", ok: (_e, a) => a.maint >= 1 && a.fault === 0 },
  { id: 4, name: "本週 PPA 都有履約", ok: (_e, a) => a.ppa >= 7, applies: (e) => (e.contracts ?? []).length > 0 },
  { id: 5, name: "週營收 ≥ 週成本的 1.1 倍", ok: (_e, a) => a.cost > 0 && a.rev >= a.cost * 1.1 },
];

export interface AchDef {
  id: string;
  icon: string;
  name: string;
  text: string;
}
export const ACHIEVEMENTS: AchDef[] = [
  { id: "first", icon: "☀️", name: "第一度電", text: "首次併網發電" },
  { id: "wind1m", icon: "🌬️", name: "風來了", text: "風力累計發電 100 萬度" },
  { id: "hydro360", icon: "💧", name: "細水長流", text: "小水力連續運轉 360 天" },
  { id: "geo", icon: "🌋", name: "地熱開鑿", text: "地熱成功出電" },
  { id: "peak", icon: "🔋", name: "尖峰獵人", text: "單日蓄電淨利 ≥ ¥50,000" },
  { id: "ppa3", icon: "📝", name: "契約之人", text: "同時 3 份 PPA 履約" },
  { id: "hedge90", icon: "🛡️", name: "保險不是賭", text: "避險運轉 90 天，累計損益在營收 ±5% 內" },
  { id: "cert5m", icon: "🌍", name: "綠電達人", text: "累計賣出 500 萬度非化石証書" },
  { id: "cf60", icon: "🏔️", name: "滿載而歸", text: "單日容量因數 ≥ 60%（需有風力／水力／地熱）" },
  { id: "nocurt7", icon: "🧮", name: "零棄電週", text: "連續 7 天零棄電" },
  { id: "five", icon: "🏭", name: "五種電源", text: "五種電源同時運轉" },
  { id: "lcoe9", icon: "💴", name: "度電成本王", text: "單日度電成本 ≤ ¥9" },
];
const ACH_RP = 3;

function pickN(seed: number, key: number, pool: number[], n: number): number[] {
  const ids: number[] = [];
  const left = [...pool];
  for (let k = 0; k < n && left.length > 0; k++) {
    const i = Math.floor(u01(seed, key * 7 + k, 0x90a1) * left.length) % left.length;
    ids.push(left.splice(i, 1)[0]!);
  }
  return ids;
}

function goalsDaily(e: EnergyDeep, env: ExtEnv, day: number, d: EnergyDay): void {
  const rp = (n: number): void => {
    const t = (e.tech ??= { done: [], rp: 0 });
    t.rp += n;
  };
  // 每日目標
  if (!e.goals || e.goals.day !== day) {
    const pool = DAILY_GOALS.filter((g) => !g.applies || g.applies(e)).map((g) => g.id);
    const ids = pickN(env.seed, day, pool, 3);
    e.goals = { day, ids, done: ids.map(() => false) };
  }
  // 今天的目標以「今天的結算」判定（抽籤在結算前用前一日的狀態，所以在這裡直接評分）
  e.goals.ids.forEach((gid, i) => {
    if (!e.goals!.done[i] && DAILY_GOALS[gid]!.ok(e, d, day)) {
      e.goals!.done[i] = true;
      rp(0.15);
      e.rep = Math.min(100, e.rep + 0.1);
    }
  });
  // 每週目標
  const wk = Math.floor((day - EPOCH) / 7);
  if (!e.weekly || e.weekly.week !== wk) {
    if (e.weekly) {
      const w = e.weekly;
      w.ids.forEach((gid, i) => {
        if (WEEKLY_GOALS[gid]!.ok(e, w.acc)) {
          w.done[i] = true;
          rp(1.5);
          e.rep = Math.min(100, e.rep + 0.3);
        }
      });
    }
    const pool = WEEKLY_GOALS.filter((g) => !g.applies || g.applies(e)).map((g) => g.id);
    const ids = pickN(env.seed, wk + 1000, pool, 2);
    e.weekly = { week: wk, ids, done: ids.map(() => false), acc: { gen: 0, rated: 0, rev: 0, cost: vScale(0), hedgeAbs: 0, maint: 0, fault: 0, ppa: 0 } };
    if (e.cnt) {
      e.cnt.maintWeek = 0;
      e.cnt.faultWeek = 0;
    }
  }
  const a = e.weekly.acc;
  a.gen += d.genTotal;
  a.rev += d.revenue;
  a.cost += d.cashCost + d.depr;
  a.rated += d.cf > 0 ? d.genTotal / (d.cf * 24) : 0;
  a.maint = e.cnt?.maintWeek ?? 0;
  a.fault = e.cnt?.faultWeek ?? 0;
  if ((e.contracts ?? []).length > 0) a.ppa += 1;
}

function achDaily(e: EnergyDeep, env: ExtEnv, day: number, d: EnergyDay): void {
  const ach = (e.ach ??= {});
  const cnt = (e.cnt ??= {});
  const give = (id: string): void => {
    if (ach[id] !== undefined) return;
    ach[id] = day;
    (e.tech ??= { done: [], rp: 0 }).rp += ACH_RP;
    e.rep = Math.min(100, e.rep + 1);
  };
  if (d.genTotal > 0) give("first");
  cnt.windKWh = (cnt.windKWh ?? 0) + (d.gen.wind ?? 0);
  if (cnt.windKWh >= 1_000_000) give("wind1m");
  const hydroSites = sitesWith(e, "hydro");
  cnt.hydroDays = hydroSites.length > 0 && hydroSites.every((s) => !isDown(e, s, day)) ? (cnt.hydroDays ?? 0) + 1 : 0;
  if (cnt.hydroDays >= 360) give("hydro360");
  if ((d.gen.geo ?? 0) > 0) give("geo");
  if (d.batteryNet >= vScale(50_000)) give("peak");
  if ((e.contracts ?? []).filter((c) => c.start <= day && c.end > day).length >= 3) give("ppa3");
  // 避險：有避險運轉的日子累計，累計損益 ±5% 營收內
  if ((e.hedges ?? []).length > 0) {
    cnt.hedgeDays = (cnt.hedgeDays ?? 0) + 1;
  }
  cnt.hedgeRev = (cnt.hedgeRev ?? 0) + d.revenue;
  if ((cnt.hedgeDays ?? 0) >= 90 && Math.abs(cnt.hedgePnl ?? 0) <= 0.05 * (cnt.hedgeRev ?? 0)) give("hedge90");
  if ((e.certs?.sold ?? 0) >= 5_000_000) give("cert5m");
  if (d.cf >= 0.6 && (hasType(e, "wind") || hasType(e, "hydro") || hasType(e, "geo"))) give("cf60");
  cnt.noCurt = d.genTotal > 0 && d.curtailed < 1 ? (cnt.noCurt ?? 0) + 1 : 0;
  if (cnt.noCurt >= 7) give("nocurt7");
  if (GEN_TYPES.every((t) => (d.gen[t] ?? 0) > 0)) give("five");
  if (d.genTotal > 0 && d.lcoe <= 9) give("lcoe9");
}

// ───────── F5 月報 ─────────
const emptyAcc = (from: number): MonthAcc => ({ from, rev: { market: 0, fit: 0, fip: 0, ppa: 0, da: 0, imbalance: 0 }, extra: { hedge: 0, capacity: 0, penalty: 0, cert: 0 }, cash: 0, fuel: 0, depr: 0, capex: 0, gen: 0, out: 0, spot: 0, days: 0, sites: {} });

// ───────── 每日整合 ─────────
export interface ExtPre {
  /** 對所有場址的營收倍率（事件） */
  revMult: number;
  fuelMult: number;
}
/** 結算前：研發完成、磨耗、事件過期與抽籤 */
export function extPre(e: EnergyDeep, env: ExtEnv, day: number): ExtPre {
  const r = e.tech?.cur;
  if (r && day >= r.end) {
    e.tech!.done.push(r.id);
    delete e.tech!.cur;
    e.rep = Math.min(100, e.rep + 0.5);
  }
  e.fx = (e.fx ?? []).filter((f) => f.until > day);
  for (const s of e.sites) {
    if (s.units.length === 0 && !s.battery) continue;
    const fail = s.units.length ? sum(s.units.map((u) => (brandOf(u.brand)?.fail ?? 1) * u.n)) / Math.max(1, sum(s.units.map((u) => u.n))) : 1;
    const wearRate = EXT.wearDay * fail * (has(e, "r_scada") ? 0.75 : 1);
    s.wear = Math.min(1, wearOf(s) + wearRate);
    const def = SITE_BY_ID[s.pool];
    if (def && s.units.some((u) => u.type === "wind" || u.type === "geo") && !s.fund) s.local = Math.max(0, localOf(s) - 0.03);
  }
  // 補助：逾期未開工收回
  for (const s of e.sites) {
    for (const b of s.builds) {
      if (b.sub && day > b.start + (b.done - b.start) * 1.5 + 10) {
        env.pay(b.sub);
        b.sub = 0;
      }
    }
  }
  eventDaily(e, env, day);
  const ev = (k: Fx["kind"]): number => (e.fx ?? []).filter((f) => f.kind === k && f.until > day && f.site === undefined).reduce((p, f) => p * f.v, 1);
  return { revMult: ev("rev"), fuelMult: ev("fuel") };
}

/** 結算中：避險、容量、回饋金等「額外收支」 */
export function extExtras(e: EnergyDeep, env: ExtEnv, day: number, spotAvg: number): { revenue: number; cost: number; hedge: number; capacity: number; penalty: number } {
  let revenue = 0;
  let cost = 0;
  const hedge = hedgeDaily(e, env, day, spotAvg);
  revenue += hedge;
  let capacity = 0;
  let penalty = 0;
  const c = e.cap;
  if (c && c.q === quarterOf(day) && c.won) {
    capacity = c.kw * c.clear;
    c.earned += capacity;
    if (extremeOf(day) >= 0.5) {
      const short = Math.max(0, c.kw - dispatchableKw(e));
      penalty = short * c.clear * EXT.capPenalty;
      c.penalty += penalty;
    }
    revenue += capacity;
    cost += penalty;
  }
  for (const s of e.sites) if (s.fund) cost += EXT.fundDaily;
  if (vppActive(e) && e.rev7?.length) revenue += (e.rev7.reduce((p, x) => p + x, 0) / e.rev7.length) * VPP.rate;
  return { revenue, cost, hedge, capacity, penalty };
}

/** 結算後：目標、成就、月報累計 */
export function extPost(e: EnergyDeep, env: ExtEnv, day: number, d: EnergyDay, x: { hedge: number; capacity: number; penalty: number }, siteGen: Record<string, { gen: number; rev: number }>): void {
  e.rev7 = [...(e.rev7 ?? []), d.revenue].slice(-7);
  e.gen7 = [...(e.gen7 ?? []), d.genTotal].slice(-7);
  if (e.weekly) e.weekly.acc.hedgeAbs += Math.abs(x.hedge);
  (e.cnt ??= {}).hedgePnl = (e.cnt.hedgePnl ?? 0) + x.hedge;
  goalsDaily(e, env, day, d);
  achDaily(e, env, day, d);
  const a = (e.acc30 ??= emptyAcc(day));
  if (d.rev) for (const k of Object.keys(a.rev) as (keyof typeof a.rev)[]) a.rev[k] += d.rev[k];
  a.extra.hedge += x.hedge;
  a.extra.capacity += x.capacity;
  a.extra.penalty += x.penalty;
  a.cash += d.cashCost;
  a.fuel += d.fuel;
  a.depr += d.depr;
  a.capex += d.capexPaid;
  a.gen += d.genTotal;
  a.out += sum(d.hours.map((h) => h.out));
  a.spot += d.spotAvg;
  a.days += 1;
  for (const [id, v] of Object.entries(siteGen)) {
    const s = (a.sites[id] ??= { gen: 0, rev: 0 });
    s.gen += v.gen;
    s.rev += v.rev;
  }
  if (day - a.from >= 29) {
    const totalRev = sum(Object.values(a.rev)) + a.extra.hedge + a.extra.capacity;
    const rep = {
      from: a.from, to: day, rev: a.rev, extra: a.extra, cash: a.cash, fuel: a.fuel, depr: a.depr, capex: a.capex, gen: a.gen, out: a.out,
      spotAvg: a.spot / a.days,
      captureAvg: a.out > 0 ? totalRev / a.out : 0,
      lcoe: a.gen > 0 ? (a.cash + a.depr) / a.gen : 0,
      sites: Object.entries(a.sites).map(([id, v]) => ({ id, ...v })),
    };
    e.reports = [...(e.reports ?? []), rep].slice(-6);
    e.acc30 = emptyAcc(day + 1);
  }
  void avgPublic30;
}
