// finance（金融業，階段 8.0）的規則與資料：開業門檻、鎖定準備金、分行的每日收支。純函式，client 與 server 共用。
// 金融業是「最後」的事業：門檻比其他事業高得多（集團、Lv.7、準備金、12 個遊戲月沒有逾期與重整、稽查沒有重大違規）。
// 8.1a 點數／信用卡、8.1b 保險、8.1c 證券手續費、8.2 玩家放款都建在這個骨架上；錢的規範見 docs/equity.md 原則 4 第十一條。
import { calendarDay } from "../calendar";
import { TICKS_PER_DAY } from "../data";
import { priceFactor } from "../facilityOps";
import { vCap, vScale } from "../economy";
import { marketHeat } from "../market/heat";
import type { MallState } from "../types";
import { assetOf, lineMult, priceOf, type GCtx, type GDay, type GState } from "../ventureKit";

export const FIN = {
  /** 開辦費（註冊時 ×scale×openMult） */
  openCost: 30_000_000,
  minLevel: 7,
  /** 開辦時鎖定的準備金（已經放大；鎖在事業帳上、不能撥出、不能當開辦費花掉） */
  reserveBase: vScale(25_000_000),
  /** 「12 個月無逾期無重整」＝遊戲月 12×30 日（約 60 真實日；使用者 2026-12-02 照預設） */
  cleanDays: 360,
  /** 分行：每日辦理件數上限、單件手續費、每日固定費 */
  branchCap: 5,
  feePerCase: vScale(6_000),
  branchUpkeep: vScale(8_000),
  /** 基本需求（件／日，已含 capMult） */
  baseDemand: 14 * 3,
  /** 8.1c 證券營業所：每間一天的委託基本量、處理上限、每筆手續費、每日固定費（熱度 ×1、休市日只付固定費） */
  brokerDemand: 70,
  brokerCap: 150,
  brokerFee: vScale(200),
  brokerUpkeep: vScale(9_000),
};

export interface FinanceDeep {
  /** 鎖定的準備金（包含在事業現金 cash 裡，但不能撥出、不能拿去付款；撤退或解散時才一起結清） */
  reserve: number;
  /** 歷來手續費收入（統計） */
  fees?: number;
  /** 開辦時的遊戲日 */
  opened?: number;
  /** 8.1a 集團點數／信用卡（沒有＝還沒發卡；熱更新、可選欄位） */
  card?: import("./financeCard").CardState;
  /** 8.1b 玩家保險（沒有＝沒開保險；可選欄位、熱更新） */
  ins?: import("./financeIns").InsDeep;
  /** 8.2 玩家放款（沒有＝沒開放款；可選欄位、熱更新） */
  lend?: import("./financeLend").LendDeep;
}

export const financeOf = (v: { deep?: Record<string, unknown> }): FinanceDeep => ((v.deep ??= {}).finance ??= { reserve: 0 }) as FinanceDeep;
/** 唯讀：沒有就是 0（熱更新、不寫入） */
export const reserveOf = (v: { deep?: Record<string, unknown> }): number => (v.deep?.finance as FinanceDeep | undefined)?.reserve ?? 0;

export interface GateInput {
  level: number;
  tick: number;
  group?: unknown;
  finance?: { restructure: unknown; history: { tick: number; outcome: string }[]; troubleTick?: number } | undefined;
  inspections?: { log: { tick: number; outcome: string }[] };
  /** 集團本部：紀錄看旗下過半商場（伺服器彙整在 gate） */
  hq?: { gate?: string[] };
}

/** 最近一次「逾期、重整、違約」的 tick（沒有＝0） */
export function lastTroubleTick(f: GateInput["finance"]): number {
  if (!f) return 0;
  let t = f.troubleTick ?? 0;
  for (const h of f.history) if (h.outcome === "defaulted") t = Math.max(t, h.tick);
  return t;
}

/** 開辦金融業還差什麼（空陣列＝符合）。準備金與開辦費是否買得起另外在開辦時檢查 */
export function finBizGate(s: GateInput): string[] {
  const out: string[] = [];
  if (!s.group) out.push("要先設立集團");
  if (s.level < FIN.minLevel) out.push(`商場要 Lv.${FIN.minLevel}（現在 ${s.level}）`);
  out.push(...(s.hq ? (s.hq.gate ?? []) : finRecordBlockers(s)));
  return out;
}

/** 一座商場自己的不良紀錄（重整、逾期、稽查罰款） */
export function finRecordBlockers(s: Pick<GateInput, "tick" | "finance" | "inspections">): string[] {
  const out: string[] = [];
  if (s.finance?.restructure) out.push("商場正在重整中");
  const trouble = lastTroubleTick(s.finance);
  const cleanTicks = FIN.cleanDays * TICKS_PER_DAY;
  if (trouble > 0 && s.tick - trouble < cleanTicks) out.push(`要連續 ${FIN.cleanDays} 個遊戲日沒有逾期或重整（還差 ${Math.ceil((cleanTicks - (s.tick - trouble)) / TICKS_PER_DAY)} 天）`);
  const bad = (s.inspections?.log ?? []).filter((r) => (r.outcome === "fine" || r.outcome === "suspend") && s.tick - r.tick < cleanTicks);
  if (bad.length > 0) out.push(`最近 ${FIN.cleanDays} 個遊戲日有 ${bad.length} 次稽查罰款或停業`);
  return out;
}

export const finBizGateOf = (s: Pick<MallState, "level" | "tick" | "group" | "finance" | "inspections" | "hq">): string[] => finBizGate(s as GateInput);

/** 金融的季節：三月決算、七月與十二月獎金季，手續費、匯款、理財都多一些 */
export const finSeason = (day: number): number => ({ 3: 1.15, 7: 1.1, 12: 1.2, 1: 0.95, 8: 0.95 } as Record<number, number>)[calendarDay(day).m] ?? 1;

const scaleOf = (c: GCtx): number => 1 + 0.03 * Math.max(0, c.shops - 5);
const r = (n: number): number => Math.round(n);
const r1 = (n: number): number => Math.round(n * 10) / 10;

/** 分行的每日收支（8.0 只有分行；之後的子事業各自加線）：需求隨商場規模、季節、手續費倍率；辦理件數受分行數量限制 */
export function financeDay(v: GState, c: GCtx): GDay {
  const branches = assetOf(v, "branch");
  const demand = FIN.baseDemand * scaleOf(c) * finSeason(c.day) * priceFactor(priceOf(v, "fee"));
  const cap = branches * FIN.branchCap;
  const cases = Math.min(cap, demand);
  // 8.1c 證券營業所：委託量隨行情熱度（休市日 0），每筆收手續費；營業所休市日也要付固定費
  const brokers = assetOf(v, "broker");
  const heat = marketHeat(c.day);
  const orderDemand = brokers * FIN.brokerDemand * scaleOf(c) * heat * priceFactor(priceOf(v, "fee"));
  const orders = Math.min(brokers * FIN.brokerCap, orderDemand);
  const active = branches > 0 || brokers > 0 ? ["retail"] : [];
  const lm = lineMult(v, "retail", active);
  const gross = cases * FIN.feePerCase * priceOf(v, "fee") * lm + orders * FIN.brokerFee * priceOf(v, "fee") * lm;
  const cost = branches * FIN.branchUpkeep + brokers * FIN.brokerUpkeep;
  return {
    day: c.day,
    revenue: r(gross),
    cost: r(cost),
    m: { demand: r1(demand), cases: r1(cases), util: cap > 0 ? Math.min(1, cases / cap) : 0, reserve: reserveOf(v), seasonX: Math.round(finSeason(c.day) * 100) / 100, heat: Math.round(heat * 100) / 100, orders: r1(orders) },
  };
}

export const finBranchMax = (level: number): number => Math.max(0, Math.min(6, level - 5));
