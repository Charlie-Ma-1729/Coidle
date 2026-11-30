// 私鐵路網圖的純邏輯（可測）：把事業狀態（路網、施工佇列、營運數字）轉成共用地圖的圖釘與連線。
// 路線與節點定義在 shared/src/game/railNet.ts（虛構站名，近畿）。這裡不碰 Pixi。
import {
  RAIL_NODES,
  RAIL_ROUTES,
  RAIL_ROUTE_IDS,
  parseRailNode,
  railCanExtend,
  railNodeReachable,
  railSegEnds,
  type RailNet,
  type RailNode,
  type RailQueueItem,
  type RailRouteId,
} from "@coidle/shared";
import type { GeoLink, GeoPin } from "../../ui/geomap/types";
import type { StageInput } from "./RailStage.sim";

/** 商場圖釘放在昭和橋與梅北之間（契約簽了就用虛線連到最近的車站） */
export const MALL_POS = { lon: 135.47, lat: 34.67 };

export type MapNodeKind = "station" | "building" | "junction" | "candidate";
export interface MapNode extends RailNode {
  kind: MapNodeKind;
  /** 營運車站的順位（0 起算，給客流示意用） */
  rank?: number;
  /** candidate：延伸哪條線 */
  extend?: RailRouteId;
}

/** 施工中的案子加上進度（0–1），給地圖畫虛線與進度 */
export interface MapQueueItem extends RailQueueItem {
  progress: number;
}

export interface MapInput {
  stage: StageInput;
  net: RailNet;
  queue: MapQueueItem[];
}

const sum = (r: Record<RailRouteId, number>): number => r.a + r.b + r.c;

/** 含施工中的區間數 */
export function plannedOf(net: RailNet, queue: MapQueueItem[]): Record<RailRouteId, number> {
  const out = { ...net.segs };
  for (const q of queue) if (q.asset === "tracks") out[q.route ?? "a"] += 1;
  return out;
}

/** 路網上每個節點現在是什麼；還接不到的節點不畫 */
export function nodesOf(net: RailNet, queue: MapQueueItem[]): MapNode[] {
  const plan = plannedOf(net, queue);
  const pending = queue.filter((q) => q.asset === "stations" && q.node).map((q) => q.node!);
  const next = new Map<string, RailRouteId>();
  for (const r of RAIL_ROUTE_IDS) if (!railCanExtend(r, net.segs, plan)) next.set(`${r}${plan[r] + 1}`, r);
  const out: MapNode[] = [];
  for (const nd of RAIL_NODES) {
    const rank = net.stations.indexOf(nd.id);
    if (rank >= 0) out.push({ ...nd, kind: "station", rank });
    else if (pending.includes(nd.id)) out.push({ ...nd, kind: "building" });
    else if (railNodeReachable(nd.id, plan)) out.push({ ...nd, kind: "junction" });
    else if (next.has(nd.id)) out.push({ ...nd, kind: "candidate", extend: next.get(nd.id) });
  }
  return out;
}

/** 每座營運車站分到的載客：越前面的站越多（和引擎的 0.88 遞減同方向，只用來示意） */
export function stationShares(riders: number, count: number, decay = 0.88): number[] {
  if (count <= 0) return [];
  const w = Array.from({ length: count }, (_, i) => decay ** i);
  const total = w.reduce((a, b) => a + b, 0);
  return w.map((x) => Math.round((riders * x) / total));
}

/**
 * 視角：框住已蓋（含施工中、延伸候補）的路網與商場，路網越小放大越多。
 * 經驗值（地圖寬 W px、高 H px，約在日本緯度；基準縮放由高度決定，實測 H=460）：每度緯度 ≈ 0.0397·zoom·H px、每度經度 ≈ 0.0325·zoom·H px（麥卡托）。
 * 所以緯度方向能放多大只和路網的緯度跨度有關，經度方向才看寬高比。
 */
export function viewOf(nodes: MapNode[], w = 730, h = 460): { lon: number; lat: number; zoom: number } {
  const pts = [...nodes, MALL_POS];
  const lons = pts.map((p) => p.lon);
  const lats = pts.map((p) => p.lat);
  const lonSpan = Math.max(...lons) - Math.min(...lons);
  const latSpan = Math.max(...lats) - Math.min(...lats);
  const latNeed = Math.max(0.3, latSpan * 1.5);
  const lonNeed = Math.max(0.3, lonSpan * 1.5);
  const zoom = Math.min(55, 1 / (0.0397 * latNeed), w / (0.0325 * h * lonNeed));
  const round = (x: number): number => Math.round(x * 1000) / 1000;
  return { lon: round((Math.max(...lons) + Math.min(...lons)) / 2), lat: round((Math.max(...lats) + Math.min(...lats)) / 2), zoom: Math.round(zoom * 10) / 10 };
}

export const trainSpeedOf = (service: 1 | 2 | 3, suspended: boolean): number => (suspended ? 0 : [0, 0.7, 1, 1.35][service]!);

export function mapPins(m: MapInput, nodes: MapNode[], opts: { sel?: string | null; eventSeq?: number }): GeoPin[] {
  const { stage: input } = m;
  const shares = stationShares(input.riders, m.net.stations.length);
  const pins: GeoPin[] = [];
  for (const n of nodes) {
    const id = `node:${n.id}`;
    const sel = opts.sel === n.id;
    if (n.kind === "station") {
      pins.push({
        id,
        lon: n.lon,
        lat: n.lat,
        icon: "station",
        color: input.suspended ? 0x9aa3b8 : 0x59d6d6,
        label: n.name,
        sub: input.riders > 0 ? `${(shares[n.rank ?? 0] ?? 0).toLocaleString("en-US")} 人/日` : undefined,
        size: sel ? 1.5 : 1.2,
        ring: Math.min(1, input.util),
        alert: input.suspended ? "warn" : undefined,
        pulse: input.event && n.rank === 0 ? opts.eventSeq : undefined,
        priority: 50,
        labelAlways: true,
      });
    } else if (n.kind === "building") {
      pins.push({ id, lon: n.lon, lat: n.lat, icon: "station", color: 0xffd166, dim: true, label: `${n.name}（施工中）`, size: sel ? 1.4 : 1.1, priority: 30, labelAlways: true });
    } else if (n.kind === "junction") {
      pins.push({ id, lon: n.lon, lat: n.lat, icon: "dot", color: 0x8a93aa, label: sel ? n.name : undefined, size: sel ? 1.1 : 0.7, priority: 5 });
    } else {
      pins.push({ id, lon: n.lon, lat: n.lat, icon: "dot", color: 0xffd166, dim: true, label: sel ? `${n.name}（可延伸）` : undefined, size: sel ? 1.1 : 0.7, priority: 4 });
    }
  }
  pins.push({
    id: "mall",
    lon: MALL_POS.lon,
    lat: MALL_POS.lat,
    icon: "star",
    color: 0xffc857,
    label: "自家商場",
    sub: input.contract > 0 ? (input.contract === 2 ? "加強導流" : "標準導流") : "未簽契約",
    size: 1.3,
    ring: input.contract / 2,
    priority: 60,
    labelAlways: true,
  });
  return pins;
}

export function mapLinks(m: MapInput, nodes: MapNode[]): GeoLink[] {
  const { stage: input, net, queue } = m;
  const links: GeoLink[] = [];
  const speed = trainSpeedOf(input.service, input.suspended);
  const built = sum(net.segs);
  const flow = Math.max(0.12, Math.min(1, (built > 0 ? input.trains / built : 0) / 3));
  const have = new Set(nodes.map((n) => n.id));
  const ends = (r: RailRouteId, k: number): [string, string] | null => {
    const e = railSegEnds(r, k);
    return have.has(e[0]) && have.has(e[1]) ? e : null;
  };
  for (const r of RAIL_ROUTE_IDS) {
    for (let k = 1; k <= net.segs[r]; k++) {
      const e = ends(r, k);
      if (!e) continue;
      links.push({ id: `seg:${r}${k}`, from: `node:${e[0]}`, to: `node:${e[1]}`, flow, mover: "train", speed, both: true, curve: 0, state: input.suspended || input.util > 0.95 ? "warn" : "ok", color: 0x59d6d6, priority: 20 });
    }
    const q = queue.filter((x) => x.asset === "tracks" && (x.route ?? "a") === r);
    q.forEach((x, j) => {
      const e = ends(r, net.segs[r] + j + 1);
      if (!e) return;
      links.push({ id: `seg:${r}${net.segs[r] + j + 1}`, from: `node:${e[0]}`, to: `node:${e[1]}`, flow: 0.05, speed: 0, dashed: true, curve: 0, state: "idle", color: 0xffd166, label: `施工 ${Math.round(x.progress * 100)}%`, priority: 25 });
    });
  }
  const dist = (n: RailNode): number => (n.lon - MALL_POS.lon) ** 2 + (n.lat - MALL_POS.lat) ** 2;
  const st = nodes.filter((n) => n.kind === "station").sort((a, b) => dist(a) - dist(b))[0];
  if (input.contract > 0 && st) {
    links.push({ id: "contract", from: "mall", to: `node:${st.id}`, flow: input.contract === 2 ? 0.6 : 0.3, mover: "dot", speed: 0.6, both: true, state: "ok", color: 0xffc857, dashed: true, priority: 10 });
  }
  return links;
}

/** 這個節點上現在能做什麼（地圖下方的動作按鈕用） */
export type NodeAction = { kind: "extend"; route: RailRouteId } | { kind: "station" } | null;
export function actionOf(n: MapNode | undefined): NodeAction {
  if (!n) return null;
  if (n.kind === "candidate" && n.extend) return { kind: "extend", route: n.extend };
  if (n.kind === "junction") return { kind: "station" };
  return null;
}

export const routeNameOf = (id: string): string => {
  const p = parseRailNode(id);
  return p ? RAIL_ROUTES[p.route].name : "";
};
