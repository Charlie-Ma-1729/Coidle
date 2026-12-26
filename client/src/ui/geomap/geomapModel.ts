/**
 * 共用地圖的純模型：色階、解析資料層、連線曲線與移動物件、標籤避讓、點選判斷、日夜。
 * 不依賴 Pixi／DOM，可以單獨測試（geomapModel.test.ts）。
 */
import { GEO_PREF_BY_ID, PREF_IDS, groupIdOf, prefsInGroup, toMapSpace, type GeoGroup, type PrefId, type Projection } from "@coidle/shared";
import { GEOMAP_CAPS, type GeoChoropleth, type GeoCircle, type GeoColor, type GeoColorStop, type GeoEnd, type GeoLink, type GeoLinkState, type GeoPin, type GeoRegionStyle, type GeoScaleName } from "./types";

// ───────── 顏色 ─────────
export function toNum(c: GeoColor | undefined, fallback = 0xffffff): number {
  if (c === undefined) return fallback;
  if (typeof c === "number") return c;
  const m = /^#?([0-9a-f]{6})$/i.exec(c.trim());
  if (m) return parseInt(m[1]!, 16);
  const s = /^#?([0-9a-f]{3})$/i.exec(c.trim());
  if (s) {
    const [r, g, b] = s[1]!.split("");
    return parseInt(`${r}${r}${g}${g}${b}${b}`, 16);
  }
  return fallback;
}

export function mixColor(a: number, b: number, t: number): number {
  const k = Math.max(0, Math.min(1, t));
  const r = Math.round(((a >> 16) & 255) * (1 - k) + ((b >> 16) & 255) * k);
  const g = Math.round(((a >> 8) & 255) * (1 - k) + ((b >> 8) & 255) * k);
  const bl = Math.round((a & 255) * (1 - k) + (b & 255) * k);
  return (r << 16) | (g << 8) | bl;
}
export const cssHex = (n: number): string => `#${(n >>> 0).toString(16).padStart(6, "0")}`;

export const SCALES: Record<GeoScaleName, GeoColorStop[]> = {
  /** 0＝過剩（藍）→ 0.5＝平衡（深灰藍）→ 1＝缺電（紅） */
  shortage: [{ t: 0, color: 0x2b78d6 }, { t: 0.32, color: 0x2a5a96 }, { t: 0.5, color: 0x2e3b57 }, { t: 0.68, color: 0xb0583a }, { t: 1, color: 0xe5483f }],
  heat: [{ t: 0, color: 0x25345a }, { t: 0.45, color: 0x8a6a2c }, { t: 0.75, color: 0xe08a2e }, { t: 1, color: 0xf2514a }],
  seq: [{ t: 0, color: 0x22324f }, { t: 0.5, color: 0x1f7f86 }, { t: 1, color: 0x7ee3c5 }],
  occupancy: [{ t: 0, color: 0x2a3552 }, { t: 0.5, color: 0x6d6b3a }, { t: 1, color: 0xf5c451 }],
};

export function colorScale(scale: GeoScaleName | GeoColorStop[] | undefined, t: number): number {
  const stops = typeof scale === "string" || !scale ? SCALES[scale ?? "heat"] : scale;
  const k = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0));
  if (stops.length === 0) return 0x888888;
  if (k <= stops[0]!.t) return stops[0]!.color;
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1]!;
    const b = stops[i]!;
    if (k <= b.t) return mixColor(a.color, b.color, (k - a.t) / Math.max(1e-9, b.t - a.t));
  }
  return stops[stops.length - 1]!.color;
}

// ───────── 區塊填色 ─────────
export interface ResolvedFill {
  color: number;
  alpha: number;
  outline?: number;
  dim: boolean;
}

/** 沒有資料層時，各區塊的底色：同一分組用同一色相，相鄰不同分組色相錯開，一眼分得出分區 */
const BASE_PALETTE = [0x25395f, 0x2c4a66, 0x2a3f73, 0x33466d, 0x28506a, 0x30426a, 0x2b4d5c, 0x354264, 0x2a4672, 0x2f4f66];
export function baseFill(group: GeoGroup, pref: PrefId): number {
  if (group === "prefecture") return BASE_PALETTE[GEO_PREF_BY_ID[pref].code % BASE_PALETTE.length]!;
  const id = groupIdOf(group, pref);
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return BASE_PALETTE[h % BASE_PALETTE.length]!;
}

export interface ChoroplethDomain {
  lo: number;
  hi: number;
}
export function choroplethDomain(c: GeoChoropleth): ChoroplethDomain {
  if (c.domain) return { lo: c.domain[0], hi: c.domain[1] };
  const v = Object.values(c.values).filter((x) => Number.isFinite(x));
  if (v.length === 0) return { lo: 0, hi: 1 };
  return { lo: Math.min(...v), hi: Math.max(...v) };
}

/** 每縣最後的填色：明確的 regions[...].fill 優先，其次資料層，最後底色 */
export function resolveFills(group: GeoGroup, regions: Record<string, GeoRegionStyle> | undefined, choropleth: GeoChoropleth | undefined): Record<PrefId, ResolvedFill> {
  const out = {} as Record<PrefId, ResolvedFill>;
  const dom = choropleth ? choroplethDomain(choropleth) : null;
  for (const pref of PREF_IDS) {
    const gid = groupIdOf(group, pref);
    const st = regions?.[gid];
    let color = baseFill(group, pref);
    let alpha = 1;
    if (choropleth && dom && gid in choropleth.values) {
      const v = choropleth.values[gid]!;
      color = colorScale(choropleth.scale, dom.hi === dom.lo ? 0.5 : (v - dom.lo) / (dom.hi - dom.lo));
    }
    if (st?.fill !== undefined) color = toNum(st.fill);
    if (st?.alpha !== undefined) alpha = st.alpha;
    const dim = !!st?.dim;
    if (dim) color = mixColor(color, 0x1a2238, 0.6);
    out[pref] = { color, alpha, outline: st?.outline !== undefined ? toNum(st.outline) : undefined, dim };
  }
  return out;
}

// ───────── 圖釘、連線 ─────────
export const STATE_COLOR: Record<GeoLinkState, number> = { ok: 0x59d6a0, warn: 0xf5c451, danger: 0xf2514a, idle: 0x6b7a99 };

export interface ScreenPoint {
  x: number;
  y: number;
}

/** 真實經緯度 → 畫面（含沖繩插圖） */
export function project(p: Projection, lon: number, lat: number): ScreenPoint {
  const m = toMapSpace(lon, lat);
  return p.toScreen(m.lon, m.lat);
}

export function capPins(pins: GeoPin[] | undefined): GeoPin[] {
  return (pins ?? []).slice(0, GEOMAP_CAPS.pins);
}
export function capLinks(links: GeoLink[] | undefined): GeoLink[] {
  return (links ?? []).slice(0, GEOMAP_CAPS.links);
}
export function capCircles(c: GeoCircle[] | undefined): GeoCircle[] {
  return (c ?? []).slice(0, GEOMAP_CAPS.circles);
}

export function resolveEnd(e: GeoEnd, pins: Map<string, GeoPin>): { lon: number; lat: number } | null {
  if (typeof e === "string") {
    const p = pins.get(e);
    return p ? { lon: p.lon, lat: p.lat } : null;
  }
  return Number.isFinite(e.lon) && Number.isFinite(e.lat) ? e : null;
}

export interface Pt {
  x: number;
  y: number;
}
export interface Curve {
  a: Pt;
  c: Pt;
  b: Pt;
  len: number;
}

/** 兩端點之間的二次曲線：預設依距離微彎（朝畫面上方），curve 可以覆蓋（-1~1） */
export function linkCurve(a: Pt, b: Pt, curve?: number, seed = 0): Curve {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  const k = curve ?? (0.16 + ((seed % 5) - 2) * 0.02);
  // 法線方向（朝上）
  let nx = dy / (d || 1);
  let ny = -dx / (d || 1);
  if (ny > 0) {
    nx = -nx;
    ny = -ny;
  }
  const c = { x: (a.x + b.x) / 2 + nx * d * k, y: (a.y + b.y) / 2 + ny * d * k };
  // 近似弧長
  const len = (d + (Math.hypot(c.x - a.x, c.y - a.y) + Math.hypot(b.x - c.x, b.y - c.y))) / 2;
  return { a, c, b, len };
}

export function curvePoint(cv: Curve, t: number): Pt {
  const u = 1 - t;
  return { x: u * u * cv.a.x + 2 * u * t * cv.c.x + t * t * cv.b.x, y: u * u * cv.a.y + 2 * u * t * cv.c.y + t * t * cv.b.y };
}
export function curveAngle(cv: Curve, t: number): number {
  const u = 1 - t;
  const dx = 2 * u * (cv.c.x - cv.a.x) + 2 * t * (cv.b.x - cv.c.x);
  const dy = 2 * u * (cv.c.y - cv.a.y) + 2 * t * (cv.b.y - cv.c.y);
  return Math.atan2(dy, dx);
}

/** 線寬（畫面像素）：流量 0–1 → 1.2–5.5 */
export const linkWidth = (flow: number | undefined): number => 1.2 + Math.max(0, Math.min(1, flow ?? 0.3)) * 4.3;

/** 流量 → 移動物件數（每條線上限 8） */
export function moverCount(flow: number | undefined, len: number): number {
  const f = Math.max(0, Math.min(1, flow ?? 0.3));
  if (f <= 0.001 || len < 8) return 0;
  return Math.max(1, Math.min(8, Math.round(1 + f * 6 * Math.min(1, len / 160))));
}

/** 第 i 個移動物件在時間 time（秒）的位置參數 0–1；速度以「每秒像素」為準，長線不會看起來更快 */
export function moverT(i: number, n: number, time: number, speed: number, len: number): number {
  const pxPerSec = 46 * speed;
  const period = Math.max(1.2, len / Math.max(1, pxPerSec));
  const t = (time / period + i / Math.max(1, n)) % 1;
  return t < 0 ? t + 1 : t;
}

/** 限制所有連線的移動物件總數（超過就按比例減少） */
export function allocMovers(counts: number[], cap = GEOMAP_CAPS.movers): number[] {
  const total = counts.reduce((a, b) => a + b, 0);
  if (total <= cap) return counts;
  const k = cap / total;
  return counts.map((c) => (c > 0 ? Math.max(1, Math.floor(c * k)) : 0));
}

/** 公里 → 畫面像素（麥卡托：1 公里 ≈ 1/(111.32·cos 緯度) 度經度） */
export function kmToPx(km: number, lat: number, scale: number): number {
  return (km / (111.32 * Math.cos((lat * Math.PI) / 180))) * scale;
}

// ───────── 標籤避讓 ─────────
export interface LabelBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  priority: number;
  force?: boolean;
  /** 原位置被佔時依序改試的位置；選中的會寫回 x、y */
  alts?: { x: number; y: number }[];
}

/** 貪婪避讓：優先序高的先放；強制顯示的一定留；互相重疊的後者隱藏。回傳要顯示的 id */
export function layoutLabels(items: LabelBox[], maxCount: number = GEOMAP_CAPS.labels): Set<string> {
  const sorted = [...items].sort((a, b) => Number(!!b.force) - Number(!!a.force) || b.priority - a.priority);
  const placed: LabelBox[] = [];
  const shown = new Set<string>();
  for (const it of sorted) {
    if (shown.size >= maxCount && !it.force) break;
    const free = (x: number, y: number) => !placed.some((p) => Math.abs(p.x - x) * 2 < p.w + it.w && Math.abs(p.y - y) * 2 < p.h + it.h);
    const at = [{ x: it.x, y: it.y }, ...(it.alts ?? [])].find((q) => free(q.x, q.y));
    if (!at && !it.force) continue;
    if (at) {
      it.x = at.x;
      it.y = at.y;
    }
    placed.push(it);
    shown.add(it.id);
  }
  return shown;
}

// ───────── 點選 ─────────
export const distToSegment = (px: number, py: number, ax: number, ay: number, bx: number, by: number): number => {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
};

/** 到曲線的距離（折線近似） */
export function distToCurve(px: number, py: number, cv: Curve, steps = 14): number {
  let best = Infinity;
  let prev = cv.a;
  for (let i = 1; i <= steps; i++) {
    const q = curvePoint(cv, i / steps);
    best = Math.min(best, distToSegment(px, py, prev.x, prev.y, q.x, q.y));
    prev = q;
  }
  return best;
}

/** 圖釘的點擊半徑（畫面像素）：手機要夠大 */
export const pinRadius = (size: number | undefined): number => 8 + 4 * Math.max(0.5, Math.min(2.5, size ?? 1));
export const pinHitRadius = (size: number | undefined): number => Math.max(16, pinRadius(size) + 6);

// ───────── 日夜與天氣 ─────────
/** 遊戲分鐘 → 夜色深度 0（白天）–1（深夜）。日出 6:00、日落 18:00，各有一小時黃昏 */
export function nightAmount(minute: number | undefined): number {
  if (minute === undefined || !Number.isFinite(minute)) return 0;
  const m = ((minute % 1440) + 1440) % 1440;
  const h = m / 60;
  if (h >= 7 && h <= 17) return 0;
  if (h >= 19 || h <= 5) return 1;
  if (h < 7) return Math.max(0, Math.min(1, (7 - h) / 2));
  return Math.max(0, Math.min(1, (h - 17) / 2));
}

/** 黃昏／黎明的暖色程度 0–1（夜色在 0.2–0.8 之間最暖） */
export function duskWarmth(night: number): number {
  return night <= 0 || night >= 1 ? 0 : Math.sin(night * Math.PI);
}

/** 天氣粒子數：依畫面大小與強度，有上限 */
export function weatherCount(kind: "clear" | "cloud" | "rain" | "snow", w: number, h: number, intensity = 0.6): number {
  if (kind === "clear") return 0;
  const area = (w * h) / (800 * 600);
  const base = kind === "rain" ? 140 : kind === "snow" ? 90 : 9;
  return Math.max(0, Math.min(kind === "cloud" ? 16 : 320, Math.round(base * area * (0.4 + intensity * 1.2))));
}

// ───────── 區塊懸停提示 ─────────
export function regionTitle(group: GeoGroup, pref: PrefId, regions: Record<string, GeoRegionStyle> | undefined): string {
  const gid = groupIdOf(group, pref);
  return regions?.[gid]?.label ?? (group === "prefecture" ? GEO_PREF_BY_ID[pref].zh : "");
}

/** 一個分組裡有哪些縣（包含沒資料的縣） */
export const prefsOf = prefsInGroup;
