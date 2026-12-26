/**
 * 經緯度 → 畫面座標。純函式。
 * 用網路麥卡托（日本這個緯度範圍看起來最順眼），再套「縮放＋平移」。
 * 沖繩縣畫成插圖：整個平移到九州東南的太平洋（OKINAWA_INSET），所以真實經緯度要先經 toMapSpace 才能和縣界對上。
 */
import { japanBounds, prefBounds, type GeoBounds } from "./shapes";
import { PREF_IDS, type PrefId } from "./prefectures";

/** 沖繩插圖的平移（度）。必須和 tools/build-geo.mjs 的 INSET 一致 */
export const OKINAWA_INSET = { dx: 7.5, dy: 3.5 } as const;
/** 真實經緯度在這個框裡就算沖繩（北緯 27.2 以南、東經 122–132） */
const OKINAWA_BOX = { minLon: 122, maxLon: 132, minLat: 20, maxLat: 27.2 } as const;

const inOkinawaBox = (lon: number, lat: number): boolean => lon >= OKINAWA_BOX.minLon && lon <= OKINAWA_BOX.maxLon && lat >= OKINAWA_BOX.minLat && lat <= OKINAWA_BOX.maxLat;

/** 真實經緯度 → 地圖空間經緯度（沖繩平移到插圖） */
export function toMapSpace(lon: number, lat: number): { lon: number; lat: number } {
  return inOkinawaBox(lon, lat) ? { lon: lon + OKINAWA_INSET.dx, lat: lat + OKINAWA_INSET.dy } : { lon, lat };
}
/** 地圖空間 → 真實經緯度（插圖區域還原成沖繩的真實位置） */
export function fromMapSpace(lon: number, lat: number): { lon: number; lat: number } {
  const a = { lon: lon - OKINAWA_INSET.dx, lat: lat - OKINAWA_INSET.dy };
  return inOkinawaBox(a.lon, a.lat) && lon > 129.5 && lat > 27.3 ? a : { lon, lat };
}

const D2R = Math.PI / 180;
/** 麥卡托的 y（單位：度，和經度同尺度） */
export const mercY = (lat: number): number => Math.log(Math.tan(Math.PI / 4 + (lat * D2R) / 2)) / D2R;
export const invMercY = (y: number): number => (2 * Math.atan(Math.exp(y * D2R)) - Math.PI / 2) / D2R;

/** 視角：中心（地圖空間經緯度）與縮放（1＝剛好放下全日本） */
export interface GeoView {
  lon: number;
  lat: number;
  zoom: number;
}

export const MIN_ZOOM = 0.85;
/** 放到最大時，相距幾百公尺的站名也要分得開 */
export const MAX_ZOOM = 600;
export const clampZoom = (z: number): number => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));

/** 讓 bounds 剛好放進 w×h 的每度像素數 */
export function fitScale(b: GeoBounds, w: number, h: number, pad = 0.04): number {
  const dx = Math.max(b.maxLon - b.minLon, 1e-6);
  const dy = Math.max(mercY(b.maxLat) - mercY(b.minLat), 1e-6);
  return Math.min((w * (1 - 2 * pad)) / dx, (h * (1 - 2 * pad)) / dy);
}
const centerOf = (b: GeoBounds): { lon: number; lat: number } => ({ lon: (b.minLon + b.maxLon) / 2, lat: invMercY((mercY(b.minLat) + mercY(b.maxLat)) / 2) });

/** 全日本：框住所有縣與沖繩插圖 */
export function viewJapan(): GeoView {
  return { ...centerOf(japanBounds()), zoom: 1 };
}
/** 近畿特寫：大阪灣一帶，七縣大約佔滿畫面（以 1280×720 的畫面為準；視窗不同時用 viewOfPrefs 重算） */
export function viewKinki(): GeoView {
  return { lon: 135.45, lat: 34.75, zoom: 7.5 };
}
/** 某幾縣的特寫（含邊界留白）。w、h 是畫面大小 */
export function viewOfPrefs(ids: readonly PrefId[], w: number, h: number, pad = 0.12): GeoView {
  const list = ids.length ? ids : PREF_IDS;
  const b = list.map((i) => prefBounds(i)).reduce((a, c) => ({ minLon: Math.min(a.minLon, c.minLon), maxLon: Math.max(a.maxLon, c.maxLon), minLat: Math.min(a.minLat, c.minLat), maxLat: Math.max(a.maxLat, c.maxLat) }));
  const base = fitScale(japanBounds(), w, h, 0.04);
  return { ...centerOf(b), zoom: clampZoom(fitScale(b, w, h, pad) / base) };
}

export interface Projection {
  w: number;
  h: number;
  /** 每度（經度）幾個畫面像素 */
  scale: number;
  /** 地圖空間經緯度 → 畫面 */
  toScreen(lon: number, lat: number): { x: number; y: number };
  /** 畫面 → 地圖空間經緯度 */
  toLonLat(x: number, y: number): { lon: number; lat: number };
}

export function makeProjection(view: GeoView, w: number, h: number): Projection {
  const base = fitScale(japanBounds(), w, h, 0.04);
  const scale = base * clampZoom(view.zoom);
  const cx = view.lon;
  const cy = mercY(view.lat);
  return {
    w,
    h,
    scale,
    toScreen: (lon, lat) => ({ x: w / 2 + (lon - cx) * scale, y: h / 2 - (mercY(lat) - cy) * scale }),
    toLonLat: (x, y) => ({ lon: cx + (x - w / 2) / scale, lat: invMercY(cy - (y - h / 2) / scale) }),
  };
}

/** 拖曳平移：螢幕像素位移 → 新視角（中心限制在日本範圍附近） */
export function panBy(view: GeoView, w: number, h: number, dx: number, dy: number): GeoView {
  const c = makeProjection(view, w, h).toLonLat(w / 2 - dx, h / 2 - dy);
  const b = japanBounds();
  return { ...view, lon: Math.max(b.minLon - 1, Math.min(b.maxLon + 1, c.lon)), lat: Math.max(b.minLat - 1, Math.min(b.maxLat + 1, c.lat)) };
}

/** 以螢幕上某點為中心縮放（滾輪、雙指）：新視角讓該點底下的地理位置不動 */
export function zoomAt(view: GeoView, w: number, h: number, sx: number, sy: number, factor: number): GeoView {
  const before = makeProjection(view, w, h).toLonLat(sx, sy);
  const next: GeoView = { ...view, zoom: clampZoom(view.zoom * factor) };
  const now = makeProjection(next, w, h).toScreen(before.lon, before.lat);
  return panBy(next, w, h, sx - now.x, sy - now.y);
}
