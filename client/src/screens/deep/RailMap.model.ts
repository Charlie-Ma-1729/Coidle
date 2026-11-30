// 私鐵路線圖的純邏輯（可測）：固定的一條虛構路線（近畿，大阪灣→大阪→京都→滋賀），把事業狀態轉成地圖的圖釘與連線。
// 站名都是虛構的；座標只決定畫在地圖的哪裡。地圖元件在 ../../ui/geomap/，這裡不碰 Pixi。
import type { GeoLink, GeoPin } from "../../ui/geomap/types";
import { nextFreeBoundary, stationBoundaries, type StageInput } from "./RailStage.sim";

export interface RouteNode {
  name: string;
  lon: number;
  lat: number;
  /** 所在府縣（顯示用） */
  pref: string;
}

/** 路線的 9 個節點（最多 8 段區間）。蓋到哪、站設在哪由玩家決定；沒蓋的部分不畫 */
export const ROUTE: readonly RouteNode[] = [
  { name: "湊町", lon: 135.3, lat: 34.55, pref: "大阪府" },
  { name: "昭和橋", lon: 135.43, lat: 34.63, pref: "大阪府" },
  { name: "梅北", lon: 135.5, lat: 34.74, pref: "大阪府" },
  { name: "千里台", lon: 135.58, lat: 34.86, pref: "大阪府" },
  { name: "洛南", lon: 135.7, lat: 34.97, pref: "京都府" },
  { name: "洛東", lon: 135.82, lat: 35.06, pref: "京都府" },
  { name: "大津浜", lon: 135.92, lat: 35.17, pref: "滋賀縣" },
  { name: "近江平", lon: 136.02, lat: 35.28, pref: "滋賀縣" },
  { name: "湖北", lon: 136.12, lat: 35.4, pref: "滋賀縣" },
];

/** 商場圖釘放在昭和橋旁（契約簽了就用虛線連到車站） */
export const MALL_POS = { lon: 135.34, lat: 34.7 };

export type MapNodeKind = "station" | "building" | "junction" | "future";
export interface MapNode extends RouteNode {
  index: number;
  kind: MapNodeKind;
  /** 營運中的車站順位（0 起算，給客流分配用） */
  rank?: number;
}

/** 路線上每個節點現在是什麼：營運車站、施工中的車站、只是軌道經過的點、還沒蓋到的未來節點 */
export function nodesOf(input: StageInput): MapNode[] {
  const bt = input.building.filter((b) => b.asset === "tracks").length;
  const reach = Math.min(ROUTE.length - 1, input.tracks + bt); // 最遠蓋到第幾個節點
  const open = stationBoundaries(input.tracks, input.stations);
  const buildingStations = input.building.filter((b) => b.asset === "stations").length;
  const pend: number[] = [];
  const taken = [...open];
  for (let i = 0; i < buildingStations; i++) {
    const b = nextFreeBoundary(input.tracks, input.stations, taken);
    if (taken.includes(b)) break;
    pend.push(b);
    taken.push(b);
  }
  return ROUTE.map((n, index): MapNode => {
    const rank = open.indexOf(index);
    if (rank >= 0) return { ...n, index, kind: "station", rank };
    if (pend.includes(index)) return { ...n, index, kind: "building" };
    return { ...n, index, kind: index <= reach ? "junction" : "future" };
  });
}

/** 每座營運車站分到的載客：越前面的站越多（和引擎的 0.88 遞減同方向，只用來示意） */
export function stationShares(riders: number, count: number, decay = 0.88): number[] {
  if (count <= 0) return [];
  const w = Array.from({ length: count }, (_, i) => decay ** i);
  const sum = w.reduce((a, b) => a + b, 0);
  return w.map((x) => Math.round((riders * x) / sum));
}

/**
 * 視角：框住已蓋（含施工中）的路線與商場，路線越短放大越多。
 * 經驗值（地圖寬 W px、高 H px，約在日本緯度；基準縮放由高度決定，實測 H=460）：每度緯度 ≈ 0.0397·zoom·H px、每度經度 ≈ 0.0325·zoom·H px（麥卡托）。
 * 所以緯度方向能放多大只和路線的緯度跨度有關，經度方向才看寬高比。
 */
export function viewOf(nodes: MapNode[], w = 730, h = 460): { lon: number; lat: number; zoom: number } {
  const pts = [...nodes.filter((n) => n.kind !== "future"), { lon: MALL_POS.lon, lat: MALL_POS.lat }];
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

export function mapPins(input: StageInput, nodes: MapNode[], opts: { sel?: number | null; eventSeq?: number }): GeoPin[] {
  const shares = stationShares(input.riders, nodes.filter((n) => n.kind === "station").length);
  const pins: GeoPin[] = [];
  for (const n of nodes) {
    if (n.kind === "future") continue;
    const id = `node:${n.index}`;
    if (n.kind === "station") {
      pins.push({
        id,
        lon: n.lon,
        lat: n.lat,
        icon: "station",
        color: input.suspended ? 0x9aa3b8 : 0x59d6d6,
        label: n.name,
        sub: input.riders > 0 ? `${(shares[n.rank ?? 0] ?? 0).toLocaleString("en-US")} 人/日` : undefined,
        size: opts.sel === n.index ? 1.5 : 1.2,
        ring: Math.min(1, input.util),
        alert: input.suspended ? "warn" : undefined,
        pulse: input.event && n.rank === 0 ? opts.eventSeq : undefined,
        priority: 50,
        labelAlways: true,
      });
    } else if (n.kind === "building") {
      pins.push({ id, lon: n.lon, lat: n.lat, icon: "station", color: 0xffd166, dim: true, label: `${n.name}（施工中）`, size: 1.1, priority: 30, labelAlways: true });
    } else {
      pins.push({ id, lon: n.lon, lat: n.lat, icon: "dot", color: 0x8a93aa, size: 0.6, priority: 5 });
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

export function mapLinks(input: StageInput, nodes: MapNode[]): GeoLink[] {
  const links: GeoLink[] = [];
  const done = Math.min(input.tracks, nodes.length - 1);
  const bt = input.building.filter((b) => b.asset === "tracks").length;
  const speed = trainSpeedOf(input.service, input.suspended);
  const trainsPerSeg = done > 0 ? input.trains / done : 0;
  const flow = Math.max(0.12, Math.min(1, trainsPerSeg / 3));
  for (let i = 0; i < done; i++) {
    links.push({
      id: `seg:${i}`,
      from: `node:${i}`,
      to: `node:${i + 1}`,
      flow,
      mover: "train",
      speed,
      both: true,
      curve: 0,
      state: input.suspended ? "warn" : input.util > 0.95 ? "warn" : "ok",
      color: 0x59d6d6,
      priority: 20,
    });
  }
  for (let j = 0; j < bt; j++) {
    const i = done + j;
    if (i + 1 >= nodes.length) break;
    const prog = input.building.filter((b) => b.asset === "tracks")[j]?.progress ?? 0;
    links.push({ id: `seg:${i}`, from: `node:${i}`, to: `node:${i + 1}`, flow: 0.05, speed: 0, dashed: true, curve: 0, state: "idle", color: 0xffd166, label: `施工 ${Math.round(prog * 100)}%`, priority: 25 });
  }
  const st = nodes.filter((n) => n.kind === "station").sort((a, b) => Math.abs(a.index - 1) - Math.abs(b.index - 1))[0];
  if (input.contract > 0 && st) {
    links.push({ id: "contract", from: "mall", to: `node:${st.index}`, flow: input.contract === 2 ? 0.6 : 0.3, mover: "dot", speed: 0.6, both: true, state: "ok", color: 0xffc857, dashed: true, priority: 10 });
  }
  return links;
}
