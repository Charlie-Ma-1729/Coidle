// 金融業動態場景的純邏輯（可測）：把事業狀態轉成場景輸入、排分行位置、算客人與金流數量。
// 場景本體（Pixi）在 FinanceStage.ts；這裡不碰 Pixi。
import { FIN, assetOf, cardView, insView, lendLimit, lendOutstanding, lendView, liabRatio, reserveOf, type GState } from "@coidle/shared";

export const W = 360;
export const H = 170;
export const GROUND_Y = 124;
/** 場景最多畫幾間分行（超過的用「＋N」表示）與每間寬度 */
export const MAX_BRANCH = 6;
export const BRANCH_W = 34;

export type WeatherKind = "clear" | "cloudy" | "rain" | "storm";

export interface StageInput {
  day: number;
  minute: number;
  weather: WeatherKind;
  branches: number;
  /** 分行利用率 0–1（辦理件數／上限） */
  util: number;
  /** 業務需求與辦理（件，畫面排隊用） */
  demand: number;
  cases: number;
  /** 鎖定準備金占「開辦時的準備金」的倍數（金庫水位；1＝剛好開辦時的水準） */
  reserveRatio: number;
  /** 鎖定的準備金（金額，畫面標示用） */
  reserve: number;
  /** 最近 14 天的辦理件數與營收（正規化到 0–1，最舊在前） */
  trend: { cases: number; rev: number }[];
  event: boolean;
  /** 8.1a 集團卡：發卡中心數、卡友數、還元方案、未兌換點數占上限的比例（≥1 或 capped＝停發）、是否停發 */
  centers: number;
  holders: number;
  tier: number;
  liabRatio: number;
  capped: boolean;
  /** 8.1b 保險：有效保單數、系統墊付未還（>0＝重整中）、是否開放承保 */
  policies: number;
  advance: number;
  insOpen: boolean;
  /** 8.1c 證券營業所：間數、行情熱度（0＝休市）、當日委託筆數 */
  /** 8.2 放款：有效借款筆數（含 NPC）、未收回本金占放款上限的比例、是否開放放款 */
  loans: number;
  lendRatio: number;
  lendOpen: boolean;
  brokers: number;
  heat: number;
  orders: number;
}

/** 街上滑動的借款信封數（每筆有效借款一個，最多 8 個） */
export const envelopesOf = (loans: number): number => Math.min(8, Math.max(0, loans));

/** 天空的行情看板：每間營業所一塊（最多 6 塊） */
export const boardsOf = (brokers: number): number => Math.min(6, Math.max(0, brokers));
/** 看板上跳動的 K 棒數（熱度越高越多根、越高；休市 0） */
export const barsOf = (heat: number): number => (heat <= 0 ? 0 : Math.min(6, 2 + Math.round(heat * 2)));

/** 畫在分行上空的保護傘數量（每張保單一把，最多 8 把） */
export const umbrellasOf = (policies: number): number => Math.min(8, Math.max(0, policies));

/** 飄在街上空的信用卡數量（每 1,500 位卡友一張，最多 14 張） */
export const cardsInSky = (holders: number): number => Math.min(14, Math.floor(holders / 1500) + (holders > 0 ? 1 : 0));

export function snapshotOf(v: GState, ctx: { day: number; minute: number; weather: WeatherKind }, eventPending: boolean): StageInput {
  const hist = v.hist ?? [];
  const maxC = Math.max(1, ...hist.map((x) => Number(x.m.cases ?? 0)));
  const maxR = Math.max(1, ...hist.map((x) => x.revenue));
  const m = v.last?.m ?? {};
  const reserve = reserveOf(v);
  return {
    day: ctx.day,
    minute: ctx.minute,
    weather: ctx.weather,
    branches: assetOf(v, "branch"),
    util: Number(m.util ?? 0),
    demand: Number(m.demand ?? 0),
    cases: Number(m.cases ?? 0),
    reserveRatio: FIN.reserveBase > 0 ? reserve / FIN.reserveBase : 0,
    reserve,
    trend: hist.slice(-14).map((x) => ({ cases: Number(x.m.cases ?? 0) / maxC, rev: x.revenue / maxR })),
    event: eventPending,
    centers: assetOf(v, "center"),
    holders: cardView(v).holders,
    tier: cardView(v).tier,
    liabRatio: liabRatio(cardView(v).liab, reserve),
    capped: !!cardView(v).capped,
    policies: Object.keys(insView(v).policies).length,
    advance: insView(v).advance,
    insOpen: insView(v).open,
    loans: Object.keys(lendView(v).loans).length,
    lendRatio: lendLimit(lendView(v), reserve) > 0 ? Math.min(1, lendOutstanding(lendView(v)) / lendLimit(lendView(v), reserve)) : 0,
    lendOpen: lendView(v).open,
    brokers: assetOf(v, "broker"),
    heat: Number(m.heat ?? 0),
    orders: Number(m.orders ?? 0),
  };
}

export interface Slot {
  x: number;
  w: number;
  i: number;
}

/** 分行排在街道右側（左側留給總行與金庫）；回傳每間的左緣 x 與超出的數量 */
export function layoutOf(inp: Pick<StageInput, "branches">): { slots: Slot[]; extra: number } {
  const n = Math.min(MAX_BRANCH, inp.branches);
  const slots: Slot[] = [];
  for (let i = 0; i < n; i++) slots.push({ x: 128 + i * (BRANCH_W + 3), w: BRANCH_W, i });
  return { slots, extra: Math.max(0, inp.branches - n) };
}

/** 排隊的人與走動的人數（依需求與辦理；最多 12／10） */
export function trafficOf(inp: Pick<StageInput, "branches" | "demand" | "cases" | "util">): { queue: number; people: number } {
  if (inp.branches === 0) return { queue: 0, people: 2 };
  const backlog = Math.max(0, inp.demand - inp.cases);
  return { queue: Math.min(12, Math.round(inp.util * 5 + backlog / 6)), people: Math.min(10, 3 + Math.round(inp.cases / 4)) };
}

/** 金庫水位 0–1（1.5 倍開辦準備金以上＝滿） */
export const vaultLevel = (reserveRatio: number): number => Math.min(1, Math.max(0, reserveRatio / 1.5));
