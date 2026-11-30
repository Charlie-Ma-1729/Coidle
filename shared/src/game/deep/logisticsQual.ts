// 物流的入札資格（A–D）與營業所車隊（常駐／轉運）。純函式，決定性。設計見 docs/venture-logistics.md §I、§J。
import { VEHICLES, VEHICLE_BY_ID, ZONE_BY_ID } from "./logisticsData";
import type { LogiGrade, LogiQual, LogisticsExt } from "./logisticsTypes";
import type { GState } from "../ventureKit";

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
type V = Pick<GState, "assets" | "cash">;

export const GRADES: LogiGrade[] = ["D", "C", "B", "A"];
/** 各等級在該地方可投的案值上限（政府標案用；標案系統就緒前只在畫面顯示） */
export const GRADE_CAP: Record<LogiGrade, number> = { D: 8_000_000, C: 30_000_000, B: 100_000_000, A: 400_000_000 };
/** 等級對該地方路線市占的加成（有資格的承運商貨主比較放心） */
export const GRADE_SHARE: Record<LogiGrade, number> = { D: 1, C: 1.02, B: 1.04, A: 1.06 };
export const REVIEW_DAYS = 28;
/** 升級條件（累計趟數、經營審查分）；C 另需近 90 日無違規，B 另需規模，A 另需近 365 日無重大事故與 P3 */
export const GRADE_REQ: Record<LogiGrade, { trips: number; pts: number }> = { D: { trips: 0, pts: 0 }, C: { trips: 200, pts: 50 }, B: { trips: 1500, pts: 70 }, A: { trips: 6000, pts: 85 } };

export const qualOf = (st: LogisticsExt, zone: string): LogiQual => st.qual?.[zone] ?? { grade: "D", pts: 0, since: 0 };
export const nextGrade = (g: LogiGrade): LogiGrade | undefined => GRADES[GRADES.indexOf(g) + 1];

const fleetSum = (v: V, st: LogisticsExt): number => VEHICLES.reduce((n, x) => n + (x.id === "trucks" ? v.assets.trucks ?? 0 : st.fleet[x.id] ?? 0), 0);

/** 經營審查分 0–100：規模 20＋實績 20＋準點 25＋信用 20＋財務 15 */
export function reviewPts(v: V, st: LogisticsExt, zoneTrips: number): number {
  const scale = Math.min(20, fleetSum(v, st) * 1.5);
  const record = Math.min(20, (zoneTrips / 6000) * 20);
  const punctual = clamp((st.score - 0.85) / 0.14, 0, 1) * 25;
  const rep = clamp(st.rep / 100, 0, 1) * 20;
  const finance = v.cash === undefined || v.cash > 0 ? 15 : 0;
  return Math.round((scale + record + punctual + rep + finance) * 10) / 10;
}

/** 審查後的等級：一次最多升一階；掉太多分（或 A 級出重大事故）降一階 */
export function reviewGrade(v: V, st: LogisticsExt, q: LogiQual, day: number): { grade: LogiGrade; pts: number } {
  const trips = q.trips ?? 0;
  const pts = reviewPts(v, st, trips);
  const coldWh = (v.assets.cold ?? 0) > 0 || Object.keys(st.wh).some((k) => k.includes("cold") && (st.wh[k] ?? 0) > 0);
  const clean90 = st.lastViol === undefined || day - st.lastViol >= 90;
  const noMajor365 = st.lastMajor === undefined || day - st.lastMajor >= 365;
  const meets = (g: LogiGrade): boolean => {
    const r = GRADE_REQ[g];
    if (trips < r.trips || pts < r.pts) return false;
    if (g === "C" && !clean90) return false;
    if (g === "B" && !(clean90 && (fleetSum(v, st) >= 8 || coldWh))) return false;
    if (g === "A" && !(clean90 && noMajor365 && st.permit >= 3)) return false;
    return true;
  };
  const cur = q.grade;
  const up = nextGrade(cur);
  if (up && meets(up)) return { grade: up, pts };
  if (cur !== "D" && (pts < GRADE_REQ[cur].pts - 10 || (cur === "A" && !noMajor365))) return { grade: GRADES[GRADES.indexOf(cur) - 1]!, pts };
  return { grade: cur, pts };
}

/** 地方之間的「站數」（大約每 500 km 一站），轉運與跨區出車的代價依此算 */
export function zoneHops(a: string, b: string): number {
  const za = ZONE_BY_ID[a];
  const zb = ZONE_BY_ID[b];
  if (!za || !zb || a === b) return 0;
  const dx = (za.hub.lon - zb.hub.lon) * 91;
  const dy = (za.hub.lat - zb.hub.lat) * 111;
  return Math.round((Math.hypot(dx, dy) / 500) * 100) / 100;
}

// ── 營業所車隊
const totalOf = (v: Pick<GState, "assets">, st: LogisticsExt, id: string): number => (id === "trucks" ? v.assets.trucks ?? 0 : st.fleet[id] ?? 0);
export const inTransit = (st: LogisticsExt, id: string): number => (st.moving ?? []).filter((m) => m.id === id).reduce((n, m) => n + m.n, 0);

/** 某營業所現在常駐某車型幾輛（沒啟用常駐制＝全部算在營運重心）；營運重心＝總數扣掉其他營業所與轉運中的 */
export function fleetAt(v: Pick<GState, "assets">, st: LogisticsExt, zone: string, id: string): number {
  const all = totalOf(v, st, id);
  if (!st.home) return zone === st.region ? all : 0;
  if (zone !== st.region) return Math.max(0, st.home[zone]?.[id] ?? 0);
  let others = inTransit(st, id);
  for (const [z, m] of Object.entries(st.home)) if (z !== st.region) others += m[id] ?? 0;
  return Math.max(0, all - others);
}
export const zoneFleetTotal = (v: Pick<GState, "assets">, st: LogisticsExt, zone: string): number => VEHICLES.reduce((n, x) => n + fleetAt(v, st, zone, x.id), 0);

/** 到站的轉運車進營業所；車賣掉後把超出的部分從遠方營業所扣掉（最多的先扣）。回傳要寫日誌的訊息 */
export function settleFleet(v: Pick<GState, "assets">, st: LogisticsExt, day: number): string[] {
  const notes: string[] = [];
  if (!st.home) return notes;
  if (st.moving?.length) {
    const rest: NonNullable<LogisticsExt["moving"]> = [];
    for (const m of st.moving) {
      if (m.at > day) {
        rest.push(m);
        continue;
      }
      const to = st.bases.includes(m.to) ? m.to : st.region;
      const h = (st.home[to] ??= {});
      h[m.id] = (h[m.id] ?? 0) + m.n;
      notes.push(`${m.n} 輛${VEHICLE_BY_ID[m.id]?.name ?? m.id}抵達${ZONE_BY_ID[to]?.name ?? to}營業所`);
    }
    st.moving = rest;
  }
  for (const veh of VEHICLES) {
    const all = totalOf(v, st, veh.id);
    const zs = Object.keys(st.home).filter((z) => z !== st.region);
    let over = inTransit(st, veh.id) + zs.reduce((n, z) => n + (st.home![z]![veh.id] ?? 0), 0) - all;
    while (over > 0) {
      const z = zs.filter((x) => (st.home![x]![veh.id] ?? 0) > 0).sort((a, b) => (st.home![b]![veh.id] ?? 0) - (st.home![a]![veh.id] ?? 0))[0];
      if (z) st.home![z]![veh.id]!--;
      else {
        const m = st.moving?.find((x) => x.id === veh.id && x.n > 0);
        if (!m) break;
        m.n--;
        st.moving = st.moving!.filter((x) => x.n > 0);
      }
      over--;
    }
  }
  return notes;
}

/** 啟用常駐制前把「全部在營運重心」寫實；改營運重心前也要呼叫，車才不會跟著搬家 */
export function materializeHome(v: Pick<GState, "assets">, st: LogisticsExt): void {
  const home: Record<string, Record<string, number>> = {};
  for (const z of st.bases) {
    const m: Record<string, number> = {};
    for (const veh of VEHICLES) {
      const n = fleetAt(v, st, z, veh.id);
      if (n > 0) m[veh.id] = n;
    }
    home[z] = m;
  }
  st.home = home;
}

/** 轉運一批車的費用與天數 */
export function transferQuote(from: string, to: string, id: string, n: number): { cost: number; days: number } {
  const hops = zoneHops(from, to);
  const price = VEHICLE_BY_ID[id]?.price ?? 0;
  return { cost: Math.round(n * price * 0.01 * (1 + hops)), days: Math.max(1, Math.ceil(1 + hops * 2)) };
}

/** 車對某條區域線的耗 slot 修正：營業所在地車 −12%（熟路、不用回送空車；營運重心已有市占加成，不重複）；外地車 +25% 起，每遠一站 +15%；幹線（沒有地方）不分 */
export function homePenalty(poolZone: string | undefined, jobZone: string | undefined, hub?: string): number {
  if (poolZone === undefined || jobZone === undefined) return 0;
  if (poolZone === jobZone) return poolZone === hub ? 0 : -0.25;
  return 0.25 + 0.15 * zoneHops(poolZone, jobZone);
}
