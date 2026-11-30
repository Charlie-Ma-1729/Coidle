// 私鐵路線圖的純邏輯（可測）：把事業狀態與全服路線現況轉成共用地圖的圖釘與連線。
// 兩種畫面：還沒領許可時是「選線」（全部路線，點一條看誰在經營、領許可）；領了之後是「單線」（自己這條的車站、區間、施工，其他路線淡淡地當背景）。
// 路線目錄在 shared/src/game/railLines.ts。這裡不碰 Pixi。
import {
  RAIL_LINES,
  RAIL_REGION_BY_ID,
  type RailRegionId,
  RAIL_LINE_BY_ID,
  railCanExtend,
  railSegEnds,
  type RailLineDef,
  type RailLineId,
  type RailLineView,
  type RailNet,
  type RailNode,
  type RailQueueItem,
} from "@coidle/shared";
import type { GeoLink, GeoPin } from "../../ui/geomap/types";
import type { StageInput } from "./RailStage.sim";

/** 商場圖釘（契約簽了就用虛線連到最近的車站）：放在大阪灣的商業區 */
export const mallOf = (region: RailRegionId): { lon: number; lat: number } => RAIL_REGION_BY_ID[region].mall;
const regionOfNet = (net: RailNet): RailRegionId => (net.line ? RAIL_LINE_BY_ID[net.line]!.region : "kinki");

export type MapNodeKind = "station" | "building" | "junction" | "candidate" | "future";
export interface MapNode extends RailNode {
  kind: MapNodeKind;
  /** 營運車站的順位（0 起算，給客流示意用） */
  rank?: number;
}

/** 施工中的案子加上進度（0–1） */
export interface MapQueueItem extends RailQueueItem {
  progress: number;
}

export interface MapInput {
  stage: StageInput;
  net: RailNet;
  queue: MapQueueItem[];
  /** 全服路線現況（還沒載入就是空的） */
  lines: RailLineView[];
}

/** 含施工中的區間數 */
export const plannedOf = (net: RailNet, queue: MapQueueItem[]): number => net.segs + queue.filter((q) => q.asset === "tracks").length;

/** 自己這條線上每個節點現在是什麼 */
export function nodesOf(net: RailNet, queue: MapQueueItem[]): MapNode[] {
  if (!net.line) return [];
  const def = RAIL_LINE_BY_ID[net.line]!;
  const plan = plannedOf(net, queue);
  const pending = queue.filter((q) => q.asset === "stations" && q.node).map((q) => q.node!);
  const canExtend = railCanExtend(net.line, plan) === null;
  return def.nodes.map((nd, i): MapNode => {
    const rank = net.stations.indexOf(nd.id);
    if (rank >= 0) return { ...nd, kind: "station", rank };
    if (pending.includes(nd.id)) return { ...nd, kind: "building" };
    if (i <= plan) return { ...nd, kind: "junction" };
    if (i === plan + 1 && canExtend) return { ...nd, kind: "candidate" };
    return { ...nd, kind: "future" };
  });
}

/** 每座營運車站分到的載客：越前面的站越多（和引擎的 0.88 遞減同方向，只用來示意） */
export function stationShares(riders: number, count: number, decay = 0.88): number[] {
  if (count <= 0) return [];
  const w = Array.from({ length: count }, (_, i) => decay ** i);
  const total = w.reduce((a, b) => a + b, 0);
  return w.map((x) => Math.round((riders * x) / total));
}

/**
 * 視角：框住一組點。經驗值（地圖寬 W px、高 H px，約在日本緯度；基準縮放由高度決定，實測 H=460）：
 * 每度緯度 ≈ 0.0397·zoom·H px、每度經度 ≈ 0.0325·zoom·H px（麥卡托）。
 * 所以緯度方向能放多大只和緯度跨度有關，經度方向才看寬高比。
 */
export function viewOf(points: { lon: number; lat: number }[], w = 730, h = 460): { lon: number; lat: number; zoom: number } {
  const lons = points.map((p) => p.lon);
  const lats = points.map((p) => p.lat);
  const lonSpan = Math.max(...lons) - Math.min(...lons);
  const latSpan = Math.max(...lats) - Math.min(...lats);
  const latNeed = Math.max(0.3, latSpan * 1.35);
  const lonNeed = Math.max(0.3, lonSpan * 1.35);
  const zoom = Math.min(55, 1 / (0.0397 * latNeed), w / (0.0325 * h * lonNeed));
  const round = (x: number): number => Math.round(x * 1000) / 1000;
  return { lon: round((Math.max(...lons) + Math.min(...lons)) / 2), lat: round((Math.max(...lats) + Math.min(...lats)) / 2), zoom: Math.round(zoom * 10) / 10 };
}

/** 單線畫面的視角：自己的整條線＋商場 */
export const lineView = (def: RailLineDef, w?: number, h?: number) => viewOf([...def.nodes, mallOf(def.region)], w, h);
/** 選線畫面的視角：所有路線 */
export type PickRegion = RailRegionId | "all";
/** 選線畫面的視角：一個區域，或「全日本」 */
export const allView = (region: PickRegion, w?: number, h?: number) => viewOf(RAIL_LINES.filter((l) => region === "all" || l.region === region).flatMap((l) => l.nodes), w, h);

export const trainSpeedOf = (service: 1 | 2 | 3, suspended: boolean): number => (suspended ? 0 : [0, 0.7, 1, 1.35][service]!);

const OWN = 0x59d6d6; // 自己的線
const LISTED = 0xb58cff; // 上市私鐵
const OTHER = 0xff9f5a; // 別的玩家集團
const FREE = 0x8fb8ff; // 空線
const SEL = 0xffd166;

const statusOf = (v: RailLineView | undefined, def: RailLineDef): "listed" | "group" | "mine" | "free" =>
  def.listed ? "listed" : v?.owner ? (v.owner.mine ? "mine" : "group") : "free";
const colorOf = (st: ReturnType<typeof statusOf>): number => ({ listed: LISTED, group: OTHER, mine: OWN, free: FREE })[st];

/** 路線的標籤：線名（誰在經營） */
export function ownerText(v: RailLineView | undefined, def: RailLineDef): string {
  if (def.listed) return `${def.listed.company}（上市）`;
  if (!v?.owner) return "空線";
  return v.owner.partner ? `${v.owner.name} × ${v.owner.partner}（合資）` : v.owner.name;
}

/** 選線畫面：每條線的節點小點與區間線；點圖釘或線選一條路線 */
export function pickPins(lines: RailLineView[], sel: RailLineId | null, region: PickRegion): GeoPin[] {
  const by = new Map(lines.map((l) => [l.id, l]));
  const out: GeoPin[] = [];
  for (const def of RAIL_LINES) {
    if (region !== "all" && def.region !== region) continue;
    const st = statusOf(by.get(def.id), def);
    const on = sel === def.id;
    def.nodes.forEach((n, i) => {
      if (i !== 0 && i !== def.nodes.length - 1) return; // 中間站不畫圖釘：一覽圖只要看得出路線起訖與走向（線本身可以點）
      out.push({ id: `line:${def.id}:${i}`, lon: n.lon, lat: n.lat, icon: "dot", color: on ? SEL : colorOf(st), dim: st !== "free" && !on && st !== "mine", size: on ? 0.8 : 0.28, ...(i === 0 ? { label: def.name, sub: ownerText(by.get(def.id), def), priority: on ? 90 : st === "free" ? 40 : 30, labelAlways: on } : { priority: 1 }) });
    });
  }
  return out;
}

export function pickLinks(lines: RailLineView[], sel: RailLineId | null, region: PickRegion, suspended = false): GeoLink[] {
  const by = new Map(lines.map((l) => [l.id, l]));
  const out: GeoLink[] = [];
  for (const def of RAIL_LINES) {
    if (region !== "all" && def.region !== region) continue;
    const v = by.get(def.id);
    const st = statusOf(v, def);
    const on = sel === def.id;
    const live = st === "listed" ? def.nodes.length - 1 : st === "free" ? 0 : (v?.segs ?? 0);
    for (let k = 1; k < def.nodes.length; k++) {
      const A = def.nodes[k - 1]!;
      const B = def.nodes[k]!;
      const built = k <= live;
      out.push({
        id: `line:${def.id}:${k}`,
        from: { lon: A.lon, lat: A.lat },
        to: { lon: B.lon, lat: B.lat },
        flow: built ? 0.25 : 0.05,
        mover: built && st !== "free" ? "train" : undefined,
        speed: built && !suspended ? 0.8 : 0,
        both: true,
        curve: 0,
        dashed: !built,
        state: "idle",
        color: on ? SEL : colorOf(st),
        priority: on ? 60 : 10,
      });
    }
  }
  return out;
}

/** 單線畫面的圖釘：自己這條線的節點，加上商場，還有別條線的線名（背景） */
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
        color: input.suspended ? 0x9aa3b8 : OWN,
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
      pins.push({ id, lon: n.lon, lat: n.lat, icon: "station", color: SEL, dim: true, label: `${n.name}（施工中）`, size: sel ? 1.4 : 1.1, priority: 30, labelAlways: true });
    } else if (n.kind === "junction") {
      pins.push({ id, lon: n.lon, lat: n.lat, icon: "dot", color: 0x8a93aa, label: sel ? n.name : undefined, size: sel ? 1.1 : 0.7, priority: 5 });
    } else if (n.kind === "candidate") {
      pins.push({ id, lon: n.lon, lat: n.lat, icon: "dot", color: SEL, dim: true, label: sel ? `${n.name}（可延伸）` : undefined, size: sel ? 1.1 : 0.7, priority: 4 });
    } else {
      pins.push({ id, lon: n.lon, lat: n.lat, icon: "dot", color: 0x5b6579, dim: true, label: sel ? n.name : undefined, size: sel ? 0.9 : 0.45, priority: 2 });
    }
  }
  pins.push({
    id: "mall",
    lon: mallOf(regionOfNet(m.net)).lon,
    lat: mallOf(regionOfNet(m.net)).lat,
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
  if (net.line) {
    const def = RAIL_LINE_BY_ID[net.line]!;
    const speed = trainSpeedOf(input.service, input.suspended);
    const flow = Math.max(0.12, Math.min(1, (net.segs > 0 ? input.trains / net.segs : 0) / 3));
    const qTracks = queue.filter((x) => x.asset === "tracks");
    for (let k = 1; k < def.nodes.length; k++) {
      const [a, b] = railSegEnds(net.line, k);
      if (k <= net.segs) {
        links.push({ id: `seg:${k}`, from: `node:${a}`, to: `node:${b}`, flow, mover: "train", speed, both: true, curve: 0, state: input.suspended || input.util > 0.95 ? "warn" : "ok", color: OWN, priority: 20 });
      } else if (k - net.segs <= qTracks.length) {
        const x = qTracks[k - net.segs - 1]!;
        links.push({ id: `seg:${k}`, from: `node:${a}`, to: `node:${b}`, flow: 0.05, speed: 0, dashed: true, curve: 0, state: "idle", color: SEL, label: `施工 ${Math.round(x.progress * 100)}%`, priority: 25 });
      } else {
        links.push({ id: `seg:${k}`, from: `node:${a}`, to: `node:${b}`, flow: 0.04, speed: 0, dashed: true, curve: 0, state: "idle", color: 0x5b6579, priority: 3 });
      }
    }
    const mp = mallOf(regionOfNet(net));
    const dist = (n: RailNode): number => (n.lon - mp.lon) ** 2 + (n.lat - mp.lat) ** 2;
    const st = nodes.filter((n) => n.kind === "station").sort((a, b) => dist(a) - dist(b))[0];
    if (input.contract > 0 && st) {
      links.push({ id: "contract", from: "mall", to: `node:${st.id}`, flow: input.contract === 2 ? 0.6 : 0.3, mover: "dot", speed: 0.6, both: true, state: "ok", color: 0xffc857, dashed: true, priority: 10 });
    }
  }
  return links;
}

/** 單線畫面的背景：別條線淡淡地畫出來（標線名），自己的線不重複 */
export function backgroundLinks(lines: RailLineView[], own: RailLineId | null): GeoLink[] {
  const by = new Map(lines.map((l) => [l.id, l]));
  const out: GeoLink[] = [];
  const ownRegion = own ? RAIL_LINE_BY_ID[own]?.region : undefined;
  for (const def of RAIL_LINES) {
    if (def.id === own || def.region !== ownRegion) continue;
    const st = statusOf(by.get(def.id), def);
    const live = st === "listed" ? def.nodes.length - 1 : st === "free" ? 0 : (by.get(def.id)?.segs ?? 0);
    for (let k = 1; k < def.nodes.length; k++) {
      const A = def.nodes[k - 1]!;
      const B = def.nodes[k]!;
      out.push({ id: `bg:${def.id}:${k}`, from: { lon: A.lon, lat: A.lat }, to: { lon: B.lon, lat: B.lat }, flow: 0.04, speed: 0, dashed: k > live, curve: 0, state: "idle", color: colorOf(st), priority: 1, ...(k === 1 ? { label: `${def.name}・${ownerText(by.get(def.id), def)}` } : {}) });
    }
  }
  return out;
}

/** 這個節點上現在能做什麼（地圖下方的動作按鈕用） */
export type NodeAction = { kind: "extend" } | { kind: "station" } | null;
export function actionOf(n: MapNode | undefined): NodeAction {
  if (!n) return null;
  if (n.kind === "candidate") return { kind: "extend" };
  if (n.kind === "junction") return { kind: "station" };
  return null;
}
