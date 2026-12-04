// 科技・電商支付動態場景的純邏輯（可測）：把事業狀態轉成場景輸入、排建築位置、算貨車與行人數量。
// 場景本體（Pixi）在 TechStage.ts；這裡不碰 Pixi。
import { TECH, buysOf, fcOf, hubsOf, lockersOf, techOf, towersOf, wifiCoverOf, wifiOf, type GState } from "@coidle/shared";

export const W = 360;
export const H = 170;
export const GROUND_Y = 122;
/** 場景最多畫幾座：物流中心 3、取貨櫃站 3、支付營運中心 2（超過的用圓點表示） */
export const MAX_FC = 3;
export const MAX_LOCKER = 3;
export const MAX_HUB = 2;
/** 7.3b／c：基地台、館內網路燈柱、採購中心最多各畫 6 個 */
export const MAX_TOWER = 6;
export const MAX_WIFI = 6;
export const MAX_BUY = 6;
export const FC_W = 52;
export const LOCKER_W = 22;
export const HUB_W = 40;

export type WeatherKind = "clear" | "cloudy" | "rain" | "storm";

export interface StageInput {
  /** 進駐商場的店（true＝沒虧損） */
  entry?: boolean[];
  day: number;
  minute: number;
  weather: WeatherKind;
  fc: number;
  lockers: number;
  hubs: number;
  /** 物流中心負荷 0–1.2（訂單／出貨量）；>1 表示出不去 */
  load: number;
  /** 有出不去的訂單（物流中心塞住、紅燈） */
  late: boolean;
  /** 店內取貨占訂單比例 0–1 */
  pickup: number;
  /** 加盟店數（金流粒子的多寡）、點數方案、資安等級 */
  merchants: number;
  points: number;
  sec: number;
  /** 基地台、館內網路節點、採購中心；訂閱戶占上限比例 0–1；被涵蓋的店數；分析等級；分析的量測值（正規化 0–1，最舊在前） */
  towers: number;
  wifi: number;
  buys: number;
  subFill: number;
  covered: number;
  ana: number;
  anaBars: number[];
  /** 口碑 0–100 */
  rep: number;
  /** 最近 14 天的出貨單數與支付額（正規化到 0–1，最舊在前） */
  trend: { orders: number; pay: number }[];
  event: boolean;
}

export function snapshotOf(v: GState, ctx: { day: number; minute: number; weather: WeatherKind }, eventPending: boolean): StageInput {
  const d = techOf(v);
  const fc = fcOf(v);
  const cap = fc * TECH.fcCap;
  const hist = d.hist ?? [];
  const maxO = Math.max(1, ...hist.map((x) => x.orders));
  const maxP = Math.max(1, ...hist.map((x) => x.pay));
  const orders = d.orders ?? 0;
  return {
    entry: (v.entry?.stores ?? []).map((x) => (x.net ?? 0) >= 0),
    day: ctx.day,
    minute: ctx.minute,
    weather: ctx.weather,
    fc,
    lockers: lockersOf(v),
    hubs: hubsOf(v),
    load: cap > 0 ? Math.min(1.2, (d.demand ?? orders) / cap) : 0,
    late: cap > 0 && (d.demand ?? 0) > cap,
    pickup: orders > 0 ? Math.min(1, (d.pickups ?? 0) / orders) : 0,
    merchants: hubsOf(v) > 0 ? Math.round((d.ext ?? 0) + (d.link ?? 0)) : 0,
    points: d.points ?? 0,
    sec: d.sec ?? 0,
    towers: towersOf(v),
    wifi: wifiOf(v),
    buys: buysOf(v),
    subFill: towersOf(v) > 0 ? Math.min(1, (d.subs ?? 0) / (towersOf(v) * TECH.subPerTower)) : 0,
    covered: wifiCoverOf(wifiOf(v), d.link ?? 0),
    ana: wifiOf(v) > 0 ? (d.ana ?? 0) : 0,
    anaBars: (() => {
      const a = (d.anaHist ?? []).map((x) => x.seen);
      const m = Math.max(1, ...a);
      return a.map((x) => x / m);
    })(),
    rep: d.rep ?? 50,
    trend: hist.map((x) => ({ orders: x.orders / maxO, pay: x.pay / maxP })),
    event: eventPending,
  };
}

export interface Slot {
  kind: "fc" | "locker" | "hub";
  x: number;
  w: number;
  i: number;
}

/** 依序排：物流中心、取貨櫃站（放在中間靠近商場）、支付營運中心；回傳每座的左緣 x 與總寬（置中用） */
export function layoutOf(inp: Pick<StageInput, "fc" | "lockers" | "hubs">): { slots: Slot[]; width: number; extra: { fc: number; lockers: number; hubs: number } } {
  const slots: Slot[] = [];
  let x = 8;
  const nf = Math.min(MAX_FC, inp.fc);
  const nl = Math.min(MAX_LOCKER, inp.lockers);
  const nh = Math.min(MAX_HUB, inp.hubs);
  for (let i = 0; i < nf; i++, x += FC_W + 3) slots.push({ kind: "fc", x, w: FC_W, i });
  if (nf > 0) x += 6;
  for (let i = 0; i < nl; i++, x += LOCKER_W + 3) slots.push({ kind: "locker", x, w: LOCKER_W, i });
  if (nl > 0) x += 6;
  for (let i = 0; i < nh; i++, x += HUB_W + 3) slots.push({ kind: "hub", x, w: HUB_W, i });
  return { slots, width: x + 8, extra: { fc: Math.max(0, inp.fc - nf), lockers: Math.max(0, inp.lockers - nl), hubs: Math.max(0, inp.hubs - nh) } };
}

/** 行人與貨車數量（依資產與口碑；最多 12／3） */
export function trafficOf(inp: Pick<StageInput, "fc" | "lockers" | "hubs" | "rep" | "load"> & { wifi?: number }): { people: number; vans: number } {
  const n = inp.fc + inp.lockers + inp.hubs + Math.min(6, inp.wifi ?? 0);
  return { people: Math.min(12, n === 0 ? 2 : Math.round(3 + n * 0.8 + inp.rep / 30)), vans: inp.fc === 0 ? 0 : Math.min(3, Math.max(1, Math.round(inp.load * inp.fc))) };
}
