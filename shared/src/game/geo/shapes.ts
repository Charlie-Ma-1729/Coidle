/**
 * 簡化後的縣界多邊形（geo.data.json，來源 Natural Earth，見 docs/geomap.md）。
 * 資料是 delta 編碼、量化到 0.01 度的外環；沖繩已經平移到「插圖」位置（project.ts 的 OKINAWA_INSET）。
 * 解碼是惰性的，第一次用才做。
 */
import raw from "./geo.data.json";
import { PREF_IDS, type PrefId } from "./prefectures";

/** 一個外環：[lon0, lat0, lon1, lat1, …]（已在地圖空間，沖繩是插圖位置） */
export type Ring = Float64Array;

export interface GeoBounds {
  minLon: number;
  maxLon: number;
  minLat: number;
  maxLat: number;
}

interface RawData {
  q: number;
  rings: Record<string, number[][]>;
}

let cache: Record<PrefId, Ring[]> | null = null;

export function prefRings(): Readonly<Record<PrefId, Ring[]>> {
  if (cache) return cache;
  const data = raw as RawData;
  const out = {} as Record<PrefId, Ring[]>;
  for (const id of PREF_IDS) {
    out[id] = (data.rings[id] ?? []).map((flat) => {
      const r = new Float64Array(flat.length);
      let x = 0;
      let y = 0;
      for (let i = 0; i < flat.length; i += 2) {
        x += flat[i]!;
        y += flat[i + 1]!;
        r[i] = x / data.q;
        r[i + 1] = y / data.q;
      }
      return r;
    });
  }
  cache = out;
  return out;
}

export function ringBounds(r: Ring): GeoBounds {
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (let i = 0; i < r.length; i += 2) {
    const x = r[i]!;
    const y = r[i + 1]!;
    if (x < minLon) minLon = x;
    if (x > maxLon) maxLon = x;
    if (y < minLat) minLat = y;
    if (y > maxLat) maxLat = y;
  }
  return { minLon, maxLon, minLat, maxLat };
}

export function mergeBounds(list: GeoBounds[]): GeoBounds {
  return list.reduce((a, b) => ({ minLon: Math.min(a.minLon, b.minLon), maxLon: Math.max(a.maxLon, b.maxLon), minLat: Math.min(a.minLat, b.minLat), maxLat: Math.max(a.maxLat, b.maxLat) }));
}

let boundsCache: { all: GeoBounds; byPref: Record<PrefId, GeoBounds> } | null = null;
function boundsData() {
  if (boundsCache) return boundsCache;
  const rings = prefRings();
  const byPref = {} as Record<PrefId, GeoBounds>;
  for (const id of PREF_IDS) byPref[id] = mergeBounds(rings[id].map(ringBounds));
  boundsCache = { all: mergeBounds(Object.values(byPref)), byPref };
  return boundsCache;
}
/** 全日本（含沖繩插圖）的範圍，地圖空間 */
export const japanBounds = (): GeoBounds => boundsData().all;
export const prefBounds = (id: PrefId): GeoBounds => boundsData().byPref[id];

/** 射線法：點是否在環內 */
export function pointInRing(x: number, y: number, r: Ring): boolean {
  let inside = false;
  const n = r.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    const xi = r[i]!;
    const yi = r[i + 1]!;
    const xj = r[j]!;
    const yj = r[j + 1]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** 環的面積與重心（平面近似，只用來擺標籤） */
export function ringCentroid(r: Ring): { x: number; y: number; area: number } {
  let a = 0;
  let cx = 0;
  let cy = 0;
  const n = r.length;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n;
    const f = r[i]! * r[j + 1]! - r[j]! * r[i + 1]!;
    a += f;
    cx += (r[i]! + r[j]!) * f;
    cy += (r[i + 1]! + r[j + 1]!) * f;
  }
  if (Math.abs(a) < 1e-9) return { x: r[0] ?? 0, y: r[1] ?? 0, area: 0 };
  return { x: cx / (3 * a), y: cy / (3 * a), area: Math.abs(a) / 2 };
}

/** 縣的標籤位置：最大那個環的重心（地圖空間經緯度） */
export function prefCentroid(id: PrefId): { lon: number; lat: number } {
  let best = { x: 0, y: 0, area: -1 };
  for (const r of prefRings()[id]) {
    const c = ringCentroid(r);
    if (c.area > best.area) best = c;
  }
  return { lon: best.x, lat: best.y };
}

/** 地圖空間的點落在哪一縣（沒有＝海上）。先比範圍框再射線法。 */
export function prefectureAt(lon: number, lat: number): PrefId | null {
  const rings = prefRings();
  for (const id of PREF_IDS) {
    const b = prefBounds(id);
    if (lon < b.minLon || lon > b.maxLon || lat < b.minLat || lat > b.maxLat) continue;
    for (const r of rings[id]) if (pointInRing(lon, lat, r)) return id;
  }
  return null;
}
