// 調度室場景的純邏輯（不依賴 Pixi，有測試）：把物流狀態變成「今天哪些車在哪條路線上跑」。動畫只是示意，帳目以伺服器為準。
import { h32 } from "../../../../shared/src/game/deep/logisticsData";
import { fleetCount, whCount } from "../../../../shared/src/game/deep/logisticsSim";
import { VEHICLES, WAREHOUSES } from "../../../../shared/src/game/deep/logisticsData";
import type { LogisticsExt } from "../../../../shared/src/game/deep/logisticsTypes";
import type { GState } from "@coidle/shared";

export type Pt = [number, number];
export const STAGE_W = 320;
export const STAGE_H = 200;
export const GARAGE: Pt = [118, 128];

const HUB: Pt = [240, 112];
const KOBE: Pt = [206, 120];
const KYOTO: Pt = [236, 80];
const NARA: Pt = [260, 126];
const WAKA: Pt = [234, 156];
const NAGOYA: Pt = [296, 62];
const KANTO: Pt = [306, 26];

/** 路線折線（舞台座標）；從車庫出發 */
export const ROUTE_PATHS: Record<string, Pt[]> = {
  rk_osaka: [GARAGE, HUB, [250, 102], HUB],
  rk_bay: [GARAGE, HUB, KOBE],
  rk_hanshin: [GARAGE, HUB, [222, 94], [206, 88]],
  rk_kyoto: [GARAGE, HUB, KYOTO],
  rk_nara: [GARAGE, HUB, NARA],
  rk_wakayama: [GARAGE, HUB, [238, 138], WAKA],
  r_nagoya: [GARAGE, HUB, KYOTO, [268, 68], NAGOYA],
  r_osaka: [GARAGE, HUB, KYOTO, NAGOYA, KANTO],
  r_night: [GARAGE, HUB, KYOTO, NAGOYA, KANTO],
};
export const CITIES: { name: string; at: Pt }[] = [
  { name: "大阪", at: HUB }, { name: "神戶", at: KOBE }, { name: "京都", at: KYOTO }, { name: "奈良", at: NARA },
  { name: "和歌山", at: WAKA }, { name: "名古屋", at: NAGOYA }, { name: "關東", at: KANTO },
];

export type RouteTone = "ok" | "busy" | "weak";
export interface StageRoute {
  id: string;
  open: boolean;
  /** 今日成交趟數 */
  placed: number;
  demand: number;
  /** 線粗用 */
  load: number;
}
export interface StageWarehouse {
  id: string;
  n: number;
  /** 出租儲位使用率 0–1（沒資料用 0.6） */
  fill: number;
}
export interface StageSnap {
  /** 每種車的數量 */
  fleet: { id: string; n: number }[];
  total: number;
  util: number;
  routes: StageRoute[];
  warehouses: StageWarehouse[];
  fatigue: number;
  hasEvent: boolean;
}

export function snapshotOf(v: GState, st: LogisticsExt): StageSnap {
  const fleet = VEHICLES.map((d) => ({ id: d.id, n: fleetCount(v, st, d.id) })).filter((x) => x.n > 0);
  const t = st.today;
  const routes = Object.keys(ROUTE_PATHS).map((id) => {
    const r = t?.routes[id];
    return { id, open: !!st.routes[id]?.open, placed: r?.p ?? 0, demand: r?.d ?? 0, load: Math.min(1, (r?.p ?? 0) / 8) };
  });
  const lastUtil = v.last?.m.palletUtil ?? 0.6;
  const warehouses = WAREHOUSES.map((d) => ({ id: d.id, n: whCount(v, st, d.id), fill: d.pallets > 0 ? lastUtil : 1 })).filter((x) => x.n > 0);
  return { fleet, total: fleet.reduce((n, x) => n + x.n, 0), util: t?.util ?? 0, routes, warehouses, fatigue: st.crew.fatigue, hasEvent: !!st.ev };
}

export interface StageVehicle {
  kind: string;
  /** 在哪條路線；undefined＝待命在車庫 */
  route?: string;
  /** 出發的時間偏移（秒，動畫用） */
  phase: number;
  /** 一趟要幾秒 */
  period: number;
}

export const MAX_VEHICLES = 40;

/** 今天的派車：出勤的車數＝車數×利用率，依各路線成交趟數分配；其餘待命。決定性（同快照同日同結果）。 */
export function planVehicles(snap: StageSnap, day: number): StageVehicle[] {
  const all: string[] = [];
  for (const f of snap.fleet) for (let i = 0; i < f.n; i++) all.push(f.id);
  const shown = all.slice(0, MAX_VEHICLES);
  const out = Math.round(shown.length * Math.min(1, snap.util));
  const open = snap.routes.filter((r) => r.open && r.placed > 0);
  const totalP = open.reduce((n, r) => n + r.placed, 0);
  const res: StageVehicle[] = [];
  let k = 0;
  for (let i = 0; i < shown.length; i++) {
    const kind = shown[i]!;
    if (i >= out || totalP <= 0) {
      res.push({ kind, phase: 0, period: 1 });
      continue;
    }
    // 依權重輪流分配路線
    let acc = (k++ + 0.5) / out * totalP;
    let pick = open[0]!;
    for (const r of open) {
      if (acc < r.placed) {
        pick = r;
        break;
      }
      acc -= r.placed;
    }
    const len = pathLength(ROUTE_PATHS[pick.id]!);
    res.push({ kind, route: pick.id, phase: (h32(day, i * 31 + 7) % 1000) / 1000, period: 8 + len / 14 });
  }
  return res;
}

export function pathLength(p: Pt[]): number {
  let n = 0;
  for (let i = 1; i < p.length; i++) n += Math.hypot(p[i]![0] - p[i - 1]![0], p[i]![1] - p[i - 1]![1]);
  return n;
}

/** 沿折線的位置：u 0..1 去、1..2 回（往返） */
export function pointOn(path: Pt[], u: number): Pt {
  const total = pathLength(path);
  const f = u % 2;
  let d = (f <= 1 ? f : 2 - f) * total;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!;
    const b = path[i]!;
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (d <= seg || i === path.length - 1) {
      const t = seg === 0 ? 0 : Math.min(1, d / seg);
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
    d -= seg;
  }
  return path[path.length - 1]!;
}

/** 某輛車在動畫時間 t（秒）的位置；待命車在車庫排成兩排 */
export function vehiclePos(v: StageVehicle, idx: number, t: number): Pt {
  if (!v.route) return [GARAGE[0] - 30 + (idx % 8) * 7, GARAGE[1] + 14 + Math.floor(idx / 8) * 7];
  return pointOn(ROUTE_PATHS[v.route]!, (t / v.period + v.phase) * 2);
}
