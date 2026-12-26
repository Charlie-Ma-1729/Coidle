/**
 * 共用地圖的像素風繪製（不依賴 Pixi，只用 Canvas2D 與位元組陣列）。
 * 商場舞台是「邏輯像素＋整數倍放大（最近鄰）」；地圖同樣在低解析度的邏輯網格上畫，再由 Pixi 整數倍放大。
 *  - TerrainRenderer：把縣界多邊形光柵化到邏輯網格，再逐像素上色（陸地三階明暗＋抖色、海岸輪廓、縣界線、淺水帶、會動的波紋、夜色）。
 *  - PixelBuf：疊加層（連線、圖釘、移動物件、城市、雲）的像素緩衝，支援 alpha、線、圓、位圖貼圖。
 */
import { GEO_PREF_BY_ID, PREF_IDS, mercY, prefBounds, prefRings, type GeoView, type PrefId } from "@coidle/shared";
import { mixColor } from "./geomapModel";

// ───────── 雜湊與雜訊（決定性，用世界座標，平移時不會游動） ─────────
export function hash2(x: number, y: number, s = 0): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
export function valueNoise(x: number, y: number, s = 0): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, s);
  const b = hash2(xi + 1, yi, s);
  const c = hash2(xi, yi + 1, s);
  const d = hash2(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export const fbm = (x: number, y: number): number => valueNoise(x, y) * 0.65 + valueNoise(x * 2.3 + 17, y * 2.3 - 9) * 0.35;

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export const bayer = (x: number, y: number): number => (BAYER[((y & 3) << 2) | (x & 3)]! + 0.5) / 16;

// ───────── 顏色 ─────────
export const rgbOf = (c: number): [number, number, number] => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
export const lighten = (c: number, t: number): number => mixColor(c, 0xffffff, t);
export const darken = (c: number, t: number): number => mixColor(c, 0x05081a, t);

// ───────── 像素緩衝（疊加層） ─────────
export class PixelBuf {
  readonly data: Uint8ClampedArray;
  constructor(readonly w: number, readonly h: number, data?: Uint8ClampedArray) {
    this.data = data ?? new Uint8ClampedArray(w * h * 4);
  }
  clear(): void {
    this.data.fill(0);
  }
  /** 預乘以外的直接 alpha（src-over） */
  put(x: number, y: number, rgb: number, a = 1): void {
    x |= 0;
    y |= 0;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || a <= 0) return;
    const i = (y * this.w + x) * 4;
    const d = this.data;
    const sr = (rgb >> 16) & 255;
    const sg = (rgb >> 8) & 255;
    const sb = rgb & 255;
    const da = d[i + 3]! / 255;
    if (a >= 0.999 || da === 0) {
      d[i] = sr;
      d[i + 1] = sg;
      d[i + 2] = sb;
      d[i + 3] = Math.round(Math.max(a, 0) * 255);
      return;
    }
    const oa = a + da * (1 - a);
    d[i] = (sr * a + d[i]! * da * (1 - a)) / oa;
    d[i + 1] = (sg * a + d[i + 1]! * da * (1 - a)) / oa;
    d[i + 2] = (sb * a + d[i + 2]! * da * (1 - a)) / oa;
    d[i + 3] = oa * 255;
  }
  rect(x: number, y: number, w: number, h: number, rgb: number, a = 1): void {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.put(x + i, y + j, rgb, a);
  }
  /** 粗細 t 的像素線（取樣直線；dash＝每幾個像素一段，0＝實線） */
  line(x0: number, y0: number, x1: number, y1: number, rgb: number, t = 1, a = 1, dash = 0): void {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
    const off = Math.floor((t - 1) / 2);
    for (let i = 0; i <= n; i++) {
      if (dash && Math.floor(i / dash) % 2 === 1) continue;
      const x = Math.round(x0 + ((x1 - x0) * i) / n) - off;
      const y = Math.round(y0 + ((y1 - y0) * i) / n) - off;
      for (let j = 0; j < t; j++) for (let k = 0; k < t; k++) this.put(x + k, y + j, rgb, a);
    }
  }
  circleOutline(cx: number, cy: number, r: number, rgb: number, a = 1, dash = 0): void {
    const n = Math.max(8, Math.round(r * 6.3));
    let last = "";
    for (let i = 0; i < n; i++) {
      if (dash && Math.floor(i / dash) % 2 === 1) continue;
      const ang = (i / n) * Math.PI * 2;
      const x = Math.round(cx + Math.cos(ang) * r);
      const y = Math.round(cy + Math.sin(ang) * r);
      const k = `${x},${y}`;
      if (k === last) continue;
      last = k;
      this.put(x, y, rgb, a);
    }
  }
  /** 實心圓（dither：只填棋盤格的點） */
  disc(cx: number, cy: number, r: number, rgb: number, a = 1, dither = false): void {
    const r2 = r * r + 0.5;
    for (let y = Math.floor(-r); y <= r; y++)
      for (let x = Math.floor(-r); x <= r; x++) {
        if (x * x + y * y > r2) continue;
        if (dither && ((Math.round(cx) + x + Math.round(cy) + y) & 1)) continue;
        this.put(Math.round(cx) + x, Math.round(cy) + y, rgb, a);
      }
  }
  /** 位圖貼圖：rows 每列一個字串，palette 把字元對到顏色，'.' 與空白＝透明 */
  stamp(rows: readonly string[], cx: number, cy: number, pal: Record<string, number>, flip = false, a = 1): void {
    const h = rows.length;
    const w = rows[0]!.length;
    const ox = Math.round(cx) - (w >> 1);
    const oy = Math.round(cy) - (h >> 1);
    for (let y = 0; y < h; y++) {
      const row = rows[y]!;
      for (let x = 0; x < w; x++) {
        const ch = row[flip ? w - 1 - x : x]!;
        if (ch === "." || ch === " ") continue;
        const c = pal[ch];
        if (c !== undefined) this.put(ox + x, oy + y, c, a);
      }
    }
  }
}

// ───────── 位圖 ─────────
export const PIN_ICONS: Record<string, readonly string[]> = {
  dot: [".........", ".........", "...lll...", "..lllaa..", "..laaaa..", "..aaaad..", "...ddd...", ".........", "........."],
  truck: [".........", ".........", ".wwwww...", ".wwwwwaa.", ".wwwwwaaa", ".wwwwwakk", ".kkwkkkak", "..k..k.k.", "........."],
  box: [".........", "..lllll..", ".lllllla.", ".aaakaaa.", ".aaakaaa.", ".aaakaaa.", ".aaaaaad.", "..ddddd..", "........."],
  bolt: ["......yy.", ".....yyy.", "....yyy..", "...yyyyy.", ".....yy..", "....yy...", "...yy....", "..yy.....", "..y......"],
  plant: [".l...l...", ".a...a...", ".a..aaaa.", ".aaaaaaaa", "aaaaaaaaa", "akakakaka", "aaaaaaaaa", "ddddddddd", "........."],
  hotel: ["..aaaaa..", "..alala..", "..akaka..", "..alala..", "..akaka..", "..alala..", "..akaka..", "..aakaa..", "..ddddd.."],
  onsen: [".w..w..w.", "..w..w...", ".w..w..w.", ".........", ".aaaaaaa.", "aaaaaaaaa", ".adddddd.", "..ddddd..", "........."],
  warehouse: ["....a....", "...aaa...", "..aaaaa..", ".aaaaaaa.", "aaaaaaaaa", "aaakkkaaa", "aaakwkaaa", "aaakkkaaa", "ddddddddd"],
  port: ["....a....", "...a.a...", "....a....", ".aaaaaaa.", "....a....", "....a....", "a...a...a", ".aaaaaaa.", "...aaa..."],
  ship: [".........", "....w....", "...www...", ".aaaaaaa.", ".aaaaaaa.", "..ddddd..", ".........", "lllllllll", "........."],
  plane: ["....a....", "....a....", "...aaa...", "aaaaaaaaa", ".aaaaaaa.", "....a....", "....a....", "...aaa...", "........."],
  flag: [".k.......", ".kaaaa...", ".kaaaaaa.", ".kaaaa...", ".k.......", ".k.......", ".k.......", ".k.......", "kkk......"],
  star: ["....y....", "....y....", "...yyy...", "yyyyyyyyy", ".yyyyyyy.", "..yyyyy..", "..yy.yy..", ".yy...yy.", "........."],
  house: ["....a....", "...aaa...", "..aaaaa..", ".aaaaaaa.", "aaaaaaaaa", ".aaaaaaa.", ".aakkkaa.", ".aakkkaa.", ".ddddddd."],
  alert: ["....a....", "...aaa...", "...aka...", "..aakaa..", "..aakaa..", ".aaaaaaa.", ".aaakaaa.", "aaaaaaaaa", "........."],
  drill: ["....a....", "...a.a...", "...aaa...", "..a.a.a..", "..aaaaa..", ".a..a..a.", ".aaaaaaa.", "a...a...a", "aaaaaaaaa"],
  sun: ["....y....", ".y..y..y.", "..yyyyy..", ".yyyyyyy.", "yyyyyyyyy", ".yyyyyyy.", "..yyyyy..", ".y..y..y.", "....y...."],
  wind: ["....a....", "....a....", "..a.a.a..", "...aaa...", "....w....", "....w....", "....w....", "...www...", "..wwwww.."],
  train: [".........", ".wwwwwww.", ".wkwkwkw.", ".wwwwwww.", ".aaaaaaa.", ".aaaaaaay", "..k...k..", "kkkkkkkkk", "........."],
  station: ["...aaa...", "..aaaaa..", ".aaaaaaa.", "aaaaaaaaa", ".wkwkwkw.", ".wwwwwww.", ".wkwwwkw.", ".wkwwwkw.", "ddddddddd"],
};

/** 連線上跑的小圖（比圖釘小一點，貨車左右會翻面） */
export const MOVER_ICONS: Record<string, readonly string[]> = {
  truck: ["kkkkkkkk....", "kwwwwwwkkkk.", "kwwwwwwkaaak", "kwwwwwwkaaak", "kkkkkkkkkkkk", ".kk..kk..kk."],
  box: ["lllll", "laaal", "laaal", "adddd"],
  ship: ["..w..", ".www.", "aaaaaaa", ".ddddd."],
  plane: ["..a..", "..a..", "aaaaa", "..a..", ".aaa."],
  train: ["aaaaaaaaaaaa", "awkwkwkwkwky", "awwwwwwwwwwa", "aaaaaaaaaaaa", ".kk..kk..kk."],
};

export function iconPalette(color: number, dim = false): Record<string, number> {
  const base = dim ? mixColor(color, 0x55627d, 0.6) : color;
  return { a: base, l: lighten(base, 0.45), d: darken(base, 0.42), k: 0x0b1226, w: dim ? 0x9aa6c0 : 0xf4f7ff, y: dim ? 0xb0a37a : 0xffd45a };
}

// ───────── 地形渲染 ─────────
interface RingXY {
  lon: Float64Array;
  my: Float64Array;
}
let ringCache: Record<PrefId, RingXY[]> | null = null;
function worldRings(): Record<PrefId, RingXY[]> {
  if (ringCache) return ringCache;
  const src = prefRings();
  const out = {} as Record<PrefId, RingXY[]>;
  for (const id of PREF_IDS) {
    out[id] = src[id].map((r) => {
      const n = r.length / 2;
      const lon = new Float64Array(n);
      const my = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        lon[i] = r[i * 2]!;
        my[i] = mercY(r[i * 2 + 1]!);
      }
      return { lon, my };
    });
  }
  ringCache = out;
  return out;
}

export interface TerrainInput {
  /** 視角、邏輯畫面（可能是小數）的大小與每度像素數（來自 makeProjection(view, cw, ch)） */
  view: GeoView;
  cw: number;
  ch: number;
  scale: number;
  fills: Map<PrefId, number>;
  dim: Set<PrefId>;
  hover: Set<PrefId>;
  selected: Set<PrefId>;
  outline: Map<PrefId, number>;
  /** 0–1 夜色、0–1 黃昏暖色 */
  night: number;
  warm: number;
  time: number;
  coast: boolean;
  borders: boolean;
  land?: [number, number][][];
}

const SEA_DEEP_TOP = 0x0f1d3d;
const SEA_DEEP_BOTTOM = 0x0a1330;
const SHALLOW = [0x3a78b4, 0x2b5f9c, 0x214b84, 0x183a6a];

export class TerrainRenderer {
  readonly out: HTMLCanvasElement;
  private octx: CanvasRenderingContext2D;
  private idc: HTMLCanvasElement;
  private ictx: CanvasRenderingContext2D;
  private ids: Uint8Array;
  private dSea: Uint8Array;
  private dLand: Uint8Array;

  constructor(readonly w: number, readonly h: number) {
    this.out = document.createElement("canvas");
    this.out.width = w;
    this.out.height = h;
    this.octx = this.out.getContext("2d")!;
    this.idc = document.createElement("canvas");
    this.idc.width = w;
    this.idc.height = h;
    this.ictx = this.idc.getContext("2d", { willReadFrequently: true })!;
    this.ids = new Uint8Array(w * h);
    this.dSea = new Uint8Array(w * h);
    this.dLand = new Uint8Array(w * h);
  }

  render(t: TerrainInput): void {
    const { w, h, ictx } = this;
    const cx = t.view.lon;
    const cy = mercY(t.view.lat);
    const s = t.scale;
    // 自訂陸地借用一個縣的位置畫（整塊同色、不分界）
    const rings: Record<PrefId, RingXY[]> = t.land
      ? (Object.fromEntries(PREF_IDS.map((id) => [id, id === "tokyo" ? t.land!.map((r) => ({ lon: Float64Array.from(r, (p) => p[0]), my: Float64Array.from(r, (p) => mercY(p[1])) })) : []])) as Record<PrefId, RingXY[]>)
      : worldRings();
    ictx.clearRect(0, 0, w, h);
    ictx.imageSmoothingEnabled = false;
    PREF_IDS.forEach((id, idx) => {
      const b = prefBounds(id);
      const x0 = t.cw / 2 + (b.minLon - cx) * s;
      const x1 = t.cw / 2 + (b.maxLon - cx) * s;
      const y0 = t.ch / 2 - (mercY(b.maxLat) - cy) * s;
      const y1 = t.ch / 2 - (mercY(b.minLat) - cy) * s;
      if (t.land ? !rings[id].length : x1 < 0 || x0 > w || y1 < 0 || y0 > h) return;
      ictx.fillStyle = `rgb(${(idx + 1) * 5},0,0)`;
      ictx.beginPath();
      for (const r of rings[id]) {
        for (let i = 0; i < r.lon.length; i++) {
          const x = t.cw / 2 + (r.lon[i]! - cx) * s;
          const y = t.ch / 2 - (r.my[i]! - cy) * s;
          if (i === 0) ictx.moveTo(x, y);
          else ictx.lineTo(x, y);
        }
        ictx.closePath();
      }
      ictx.fill();
      if (t.land) {
        // 小島不到一個像素：描邊讓它看得見
        ictx.strokeStyle = ictx.fillStyle;
        ictx.lineWidth = 2;
        ictx.stroke();
      }
    });
    const src = ictx.getImageData(0, 0, w, h).data;
    const ids = this.ids;
    for (let i = 0; i < w * h; i++) {
      if (src[i * 4 + 3]! < 128) ids[i] = 0;
      else ids[i] = Math.max(1, Math.min(47, Math.round(src[i * 4]! / 5)));
    }
    this.distances();

    // 各縣的色階
    const tone = PREF_IDS.map((id) => {
      let c = t.fills.get(id) ?? 0x2a4166;
      if (t.dim.has(id)) c = mixColor(c, 0x1a2238, 0.55);
      if (t.hover.has(id)) c = lighten(c, 0.14);
      if (t.selected.has(id)) c = lighten(c, 0.2);
      return { base: rgbOf(c), dark: rgbOf(darken(c, 0.24)), light: rgbOf(lighten(c, 0.2)), edge: rgbOf(darken(c, 0.5)), border: rgbOf(mixColor(c, 0x0a1022, 0.5)), rim: rgbOf(lighten(c, 0.1)) };
    });
    const img = this.octx.createImageData(w, h);
    const d = img.data;
    const nightK = t.night * 0.55;
    const night = rgbOf(0x0a1030);
    const warm = rgbOf(0xff9a4d);
    const wk = t.warm * 0.08;
    const frame = Math.floor(t.time * 2.5);
    const sel = t.selected;
    const hov = t.hover;
    for (let y = 0; y < h; y++) {
      const wy = cy - (y - t.ch / 2) / s;
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const id = ids[i]!;
        let r: number;
        let g: number;
        let b: number;
        if (id === 0) {
          const dl = this.dLand[i]!;
          const k = y / h;
          const sn = fbm((cx + (x - t.cw / 2) / s) * 3, (wy) * 3);
          let c = mixColor(mixColor(SEA_DEEP_TOP, SEA_DEEP_BOTTOM, k), 0x16295a, Math.max(0, sn - 0.45) * 0.9);
          if (t.coast && dl >= 1 && dl <= 4) {
            c = SHALLOW[dl - 1]!;
            if (dl === 1 && hash2(x, y, 3) < 0.28) c = 0xa9cbef;
            else if (dl === 4) c = bayer(x, y) < 0.5 ? c : mixColor(SEA_DEEP_TOP, SEA_DEEP_BOTTOM, k);
          } else {
            // 會動的波紋：往右慢慢漂
            const wv = hash2((x + frame) >> 1, y, 11);
            if (wv < 0.03) c = mixColor(c, 0x5b8fd6, 0.4);
            else if (hash2((x - (frame >> 1)) >> 2, y >> 1, 5) < 0.018) c = mixColor(c, 0x7fb0ec, 0.3);
          }
          [r, g, b] = rgbOf(c);
        } else {
          const tn = tone[id - 1]!;
          const ds = this.dSea[i]!;
          const wx = cx + (x - t.cw / 2) / s;
          const e = fbm(wx * 5.5, wy * 5.5);
          let c: [number, number, number];
          if (t.coast && ds === 1) c = tn.edge;
          else {
            const v = e + (bayer(x, y) - 0.5) * 0.4;
            c = v < 0.36 ? tn.dark : v > 0.64 ? tn.light : tn.base;
            if (ds === 2) c = tn.rim;
            if (e > 0.74 && hash2(x, y, 7) < 0.3) c = tn.light;
          }
          if (t.borders) {
            const idr = x + 1 < w ? ids[i + 1]! : id;
            const idd = y + 1 < h ? ids[i + w]! : id;
            const other = idr !== id && idr !== 0 ? idr : idd !== id && idd !== 0 ? idd : 0;
            if (other) {
              const a1 = PREF_IDS[id - 1]!;
              const a2 = PREF_IDS[other - 1]!;
              const edgeSel = sel.has(a1) !== sel.has(a2) || hov.has(a1) !== hov.has(a2);
              c = edgeSel ? [255, 214, 102] : tn.border;
            }
          }
          [r, g, b] = c;
        }
        if (nightK > 0) {
          r += (night[0] - r) * nightK;
          g += (night[1] - g) * nightK;
          b += (night[2] - b) * nightK;
        }
        if (wk > 0) {
          r += (warm[0] - r) * wk;
          g += (warm[1] - g) * wk;
          b += (warm[2] - b) * wk;
        }
        const o = i * 4;
        d[o] = r;
        d[o + 1] = g;
        d[o + 2] = b;
        d[o + 3] = 255;
      }
    }
    // 外框高亮（outline）：區塊邊緣上色
    if (t.outline.size) {
      for (let y = 1; y < h - 1; y++)
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          const id = ids[i]!;
          if (id === 0) continue;
          const col = t.outline.get(PREF_IDS[id - 1]!);
          if (col === undefined) continue;
          if (ids[i - 1] !== id || ids[i + 1] !== id || ids[i - w] !== id || ids[i + w] !== id) {
            const [r, g, b] = rgbOf(col);
            const o = i * 4;
            d[o] = r;
            d[o + 1] = g;
            d[o + 2] = b;
          }
        }
    }
    this.octx.putImageData(img, 0, 0);
  }

  /** 到陸地／海的距離（L1，兩次掃描，上限 6） */
  private distances(): void {
    const { w, h, ids, dSea, dLand } = this;
    const CAP = 6;
    for (let i = 0; i < w * h; i++) {
      dSea[i] = ids[i] === 0 ? 0 : CAP;
      dLand[i] = ids[i] !== 0 ? 0 : CAP;
    }
    // 畫面邊緣當作與自己同類（避免邊緣出現一圈假海岸）
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (x > 0) {
          dSea[i] = Math.min(dSea[i]!, dSea[i - 1]! + 1);
          dLand[i] = Math.min(dLand[i]!, dLand[i - 1]! + 1);
        }
        if (y > 0) {
          dSea[i] = Math.min(dSea[i]!, dSea[i - w]! + 1);
          dLand[i] = Math.min(dLand[i]!, dLand[i - w]! + 1);
        }
      }
    for (let y = h - 1; y >= 0; y--)
      for (let x = w - 1; x >= 0; x--) {
        const i = y * w + x;
        if (x < w - 1) {
          dSea[i] = Math.min(dSea[i]!, dSea[i + 1]! + 1);
          dLand[i] = Math.min(dLand[i]!, dLand[i + 1]! + 1);
        }
        if (y < h - 1) {
          dSea[i] = Math.min(dSea[i]!, dSea[i + w]! + 1);
          dLand[i] = Math.min(dLand[i]!, dLand[i + w]! + 1);
        }
      }
  }
}

/** 縣廳所在地的都市群（像素大樓）：越大的城市越高 */
export const BIG_CITIES: Record<string, number> = { tokyo: 3, osaka: 3, aichi: 2, fukuoka: 2, hokkaido: 2, miyagi: 1, hiroshima: 1, kanagawa: 2 };
export const CITY_LIST = PREF_IDS.map((id) => ({ id, lon: GEO_PREF_BY_ID[id].lon, lat: GEO_PREF_BY_ID[id].lat, size: BIG_CITIES[id] ?? 0 }));

/** 新幹線（裝飾用鐵道）：縣廳連線 */
export const RAIL_ROUTES: PrefId[][] = [
  ["tokyo", "kanagawa", "shizuoka", "aichi", "shiga", "kyoto", "osaka", "hyogo", "okayama", "hiroshima", "yamaguchi", "fukuoka", "kumamoto", "kagoshima"],
  ["tokyo", "saitama", "tochigi", "fukushima", "miyagi", "iwate", "aomori"],
  ["tokyo", "gunma", "niigata"],
  ["gunma", "nagano", "toyama", "ishikawa", "fukui"],
];
