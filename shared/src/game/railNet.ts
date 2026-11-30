// 私鐵路網（階段 5 ①補）：固定的三條路線（虛構站名，近畿），玩家決定每條蓋到哪、哪些節點設站。
// 路網是一棵樹：湖東線 a 從湊町出發，生駒線 b 與臨海線 c 分別從 a 的昭和橋、梅北岔出，所以「節點數＝區間數＋1」，
// 和 rail.ts 裡「通車車站 ≤ 區間＋1」的算法一致，營收公式不用改。
// 狀態是可選欄位：沒有 segs／nodes 的舊存檔視為「只有 a 線、車站依舊式均勻分布」。
import type { GState } from "./ventureKit";
import { assetOf } from "./ventureKit";

export type RailRouteId = "a" | "b" | "c";
export const RAIL_ROUTE_IDS: readonly RailRouteId[] = ["a", "b", "c"];

export interface RailNode {
  /** 節點代號，例如 "a3"、"b2"（b0、c0 就是 a1、a2，不另外存在） */
  id: string;
  name: string;
  lon: number;
  lat: number;
  /** 所在府縣（顯示用） */
  pref: string;
}

export interface RailRouteDef {
  id: RailRouteId;
  name: string;
  /** 岔出的位置：從哪條線的第幾個節點接出來（a 線沒有） */
  attach?: { route: RailRouteId; idx: number };
  /** 這條線最多幾段區間 */
  maxSegs: number;
  /** 節點 idx 0..maxSegs；b、c 的 idx 0 是接點，用接點所在線的節點（nodes[0] 為 null） */
  nodes: (RailNode | null)[];
}

const n = (id: string, name: string, lon: number, lat: number, pref: string): RailNode => ({ id, name, lon, lat, pref });

export const RAIL_ROUTES: Record<RailRouteId, RailRouteDef> = {
  a: {
    id: "a",
    name: "湖東線",
    maxSegs: 8,
    nodes: [
      n("a0", "湊町", 135.3, 34.55, "大阪府"),
      n("a1", "昭和橋", 135.43, 34.63, "大阪府"),
      n("a2", "梅北", 135.5, 34.74, "大阪府"),
      n("a3", "千里台", 135.58, 34.86, "大阪府"),
      n("a4", "洛南", 135.7, 34.97, "京都府"),
      n("a5", "洛東", 135.82, 35.06, "京都府"),
      n("a6", "大津浜", 135.92, 35.17, "滋賀縣"),
      n("a7", "近江平", 136.02, 35.28, "滋賀縣"),
      n("a8", "湖北", 136.12, 35.4, "滋賀縣"),
    ],
  },
  b: {
    id: "b",
    name: "生駒線",
    attach: { route: "a", idx: 1 },
    maxSegs: 5,
    nodes: [
      null,
      n("b1", "河内野", 135.56, 34.6, "大阪府"),
      n("b2", "生駒口", 135.68, 34.62, "大阪府"),
      n("b3", "學園前", 135.77, 34.66, "奈良縣"),
      n("b4", "奈良北", 135.85, 34.7, "奈良縣"),
      n("b5", "平城", 135.93, 34.66, "奈良縣"),
    ],
  },
  c: {
    id: "c",
    name: "臨海線",
    attach: { route: "a", idx: 2 },
    maxSegs: 5,
    nodes: [
      null,
      n("c1", "阪北", 135.4, 34.77, "大阪府"),
      n("c2", "尼崎浜", 135.3, 34.76, "兵庫縣"),
      n("c3", "夙川口", 135.2, 34.75, "兵庫縣"),
      n("c4", "神戶港", 135.1, 34.71, "兵庫縣"),
      n("c5", "須磨台", 135.0, 34.68, "兵庫縣"),
    ],
  },
};

/** 全部節點（不含 null） */
export const RAIL_NODES: readonly RailNode[] = RAIL_ROUTE_IDS.flatMap((r) => RAIL_ROUTES[r].nodes.filter((x): x is RailNode => !!x));
export const RAIL_NODE_BY_ID: Record<string, RailNode> = Object.fromEntries(RAIL_NODES.map((x) => [x.id, x]));

export const parseRailNode = (id: string): { route: RailRouteId; idx: number } | null => {
  const m = /^([abc])(\d)$/.exec(id);
  if (!m) return null;
  const route = m[1] as RailRouteId;
  const idx = Number(m[2]);
  const def = RAIL_ROUTES[route];
  if (idx > def.maxSegs || (idx === 0 && route !== "a")) return null;
  return { route, idx };
};

/** 區間 k（第 route 線的第 k 段，k 從 1 起）連接的兩端節點 id */
export function railSegEnds(route: RailRouteId, k: number): [string, string] {
  const def = RAIL_ROUTES[route];
  const from = k === 1 && def.attach ? `${def.attach.route}${def.attach.idx}` : `${route}${k - 1}`;
  return [from, `${route}${k}`];
}

export interface RailQueueItem {
  id: string;
  asset: "tracks" | "stations" | "trains";
  start: number;
  due: number;
  /** 區間：蓋在哪條線（舊存檔沒有＝a） */
  route?: RailRouteId;
  /** 車站：設在哪個節點（舊存檔沒有＝完工時自動挑） */
  node?: string;
}
export interface RailNetState {
  /** 各線已通車的區間數 */
  segs?: Partial<Record<RailRouteId, number>>;
  /** 營運中的車站所在節點 */
  nodes?: string[];
}

/** 舊式的車站分布：把 stations 座均勻散在 0..tracks 的邊界（第一座在起點、最後一座在終點） */
export function legacyStationIdx(tracks: number, stations: number): number[] {
  if (stations <= 0) return [];
  if (stations === 1) return [0];
  const k = Math.min(stations, tracks + 1);
  return Array.from({ length: k }, (_, i) => Math.round((i * tracks) / (k - 1)));
}

export interface RailNet {
  segs: Record<RailRouteId, number>;
  /** 營運車站的節點 id（照出現順序） */
  stations: string[];
}

type Deep = RailNetState & { queue?: RailQueueItem[] };
const deepOf = (v: { deep?: Record<string, unknown> }): Deep => (v.deep?.rail as Deep | undefined) ?? {};

/** 路網現況：沒有 segs／nodes 的舊存檔用 a 線＋均勻分布推出來 */
export function railNetOf(v: GState): RailNet {
  const d = deepOf(v);
  const tracks = assetOf(v, "tracks");
  const stations = assetOf(v, "stations");
  const segs: Record<RailRouteId, number> = d.segs ? { a: d.segs.a ?? 0, b: d.segs.b ?? 0, c: d.segs.c ?? 0 } : { a: Math.min(8, tracks), b: 0, c: 0 };
  const list = d.nodes ?? legacyStationIdx(segs.a, Math.min(stations, segs.a + 1)).map((i) => `a${i}`);
  return { segs, stations: list };
}

/** 含施工中的區間數 */
export function railPlannedSegs(v: GState): Record<RailRouteId, number> {
  const net = railNetOf(v);
  const out = { ...net.segs };
  for (const q of deepOf(v).queue ?? []) if (q.asset === "tracks") out[q.route ?? "a"] += 1;
  return out;
}

/** 這個節點目前（含施工中的區間）接得到嗎 */
export function railNodeReachable(id: string, segs: Record<RailRouteId, number>): boolean {
  const p = parseRailNode(id);
  if (!p) return false;
  if (p.idx > segs[p.route]) return false;
  const att = RAIL_ROUTES[p.route].attach;
  return !att || segs[att.route] >= att.idx;
}

/** 下一段區間能不能蓋在這條線上（要先接得到接點、沒到上限） */
export function railCanExtend(route: RailRouteId, built: Record<RailRouteId, number>, planned: Record<RailRouteId, number>): string | null {
  const def = RAIL_ROUTES[route];
  if (planned[route] >= def.maxSegs) return `${def.name}已經蓋到終點`;
  if (def.attach && built[def.attach.route] < def.attach.idx) return `要先把${RAIL_ROUTES[def.attach.route].name}蓋到${RAIL_ROUTES[def.attach.route].nodes[def.attach.idx]!.name}`;
  return null;
}

/** 設站候選：接得到、還沒有車站的節點（舊式自動選址用，a 線優先） */
export function railFirstFreeNode(segs: Record<RailRouteId, number>, taken: string[]): string | null {
  for (const r of RAIL_ROUTE_IDS) for (let i = 0; i <= RAIL_ROUTES[r].maxSegs; i++) {
    const id = `${r}${i}`;
    if (parseRailNode(id) && railNodeReachable(id, segs) && !taken.includes(id)) return id;
  }
  return null;
}
