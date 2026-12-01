// 廣告街景的像素美術（程式生成、無外部素材）：沿用商場舞台的 makeCanvas／r()／color／glyphs，
// 一次畫成離屏 canvas 再轉成 Pixi 貼圖（nearest 取樣）。畫面是 320×200 的邏輯像素，整數倍放大。
import { Texture } from "pixi.js";
import { makeCanvas, r, toTexture, mix, lighten, darken, type Ctx } from "../../stage/sprites";
import { makeRng } from "../../stage/crowd";
import { GLYPHS, GLYPH_TONE, glyphPalette, type GlyphKey } from "../../stage/glyphs";
import { ANCHORS, MAP_H, MAP_W } from "./AdsMap";

// ───────── 小工具 ─────────
/** 有明暗的方塊：亮面（上、左）、本色、暗面（下、右） */
export function bx(x: Ctx, px: number, py: number, w: number, h: number, col: number): void {
  r(x, col, px, py, w, h);
  r(x, lighten(col, 0.22), px, py, w, 1);
  r(x, lighten(col, 0.1), px, py, 1, h);
  r(x, darken(col, 0.28), px, py + h - 1, w, 1);
  r(x, darken(col, 0.18), px + w - 1, py, 1, h);
}
export const hsl = (h: number, s: number, l: number): number => {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number): number => {
    const k = (n + h / 30) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return (Math.round(f(0) * 255) << 16) | (Math.round(f(8) * 255) << 8) | Math.round(f(4) * 255);
};
export function glyph(x: Ctx, key: GlyphKey, px: number, py: number, tone = GLYPH_TONE[key]): void {
  const pal = glyphPalette(tone);
  GLYPHS[key].forEach((row, j) => [...row].forEach((ch, i) => ch !== "." && pal[ch] !== undefined && r(x, pal[ch]!, px + i, py + j, 1, 1)));
}
const dither = (x: Ctx, col: number, px: number, py: number, w: number, h: number, a = 0.5): void => {
  for (let j = 0; j < h; j++) for (let i = (j & 1); i < w; i += 2) r(x, col, px + i, py + j, 1, 1, a);
};

// ───────── 小圖示（廣告主的產業標誌，7×7） ─────────
const ICONS: Record<string, string[]> = {
  food: ["..###..", ".#####.", "#######", "#######", ".#####.", "..###..", "......."],
  alcohol: [".#####.", "#.###.#", "#.###.#", "#.###.#", "#.###.#", "#.###.#", ".#####."],
  health: ["..###..", ".#####.", "#######", "#######", "#######", ".#####.", "..###.."],
  finance: [".#####.", "#..#..#", "#.###.#", "#..#..#", "#.###.#", "#..#..#", ".#####."],
  tech: [".#####.", ".#...#.", ".#...#.", ".#...#.", ".#...#.", ".#####.", "..###.."],
  auto: ["..###..", ".#####.", "#######", "#######", "#######", ".#...#.", "......."],
  estate: ["...#...", "..###..", ".#####.", "#######", "#.#.#.#", "#.#.#.#", "#######"],
  logistics: ["#######", "#######", "#######", "#######", ".#...#.", "..#.#..", "......."],
  energy: ["...##..", "..##...", ".###...", "#######", "...###.", "..##...", ".##...."],
  travel: ["...#...", "...#...", "#######", ".#####.", "...#...", "..###..", "......."],
  entertainment: ["...#...", "...#...", "#######", ".#####.", "..###..", ".##.##.", ".#...#."],
  edu: ["#######", "#.....#", "#.###.#", "#.....#", "#.###.#", "#.....#", "#######"],
  retail: [".#...#.", ".#####.", "#######", "#######", "#######", "#######", "#######"],
  local: [".#####.", "#######", "#######", ".#####.", "..###..", "..###..", ".#####."],
};
const iconOf = (industry: string): string[] => ICONS[industry] ?? ICONS.retail!;

// ───────── 廣告素材（會輪播） ─────────
const creativeCache = new Map<string, Texture>();
/** 一面看板上現在播的廣告：廣告主色相＋產業標誌；frame 0–2 是輪播的三個畫面。dim 是疲勞（變灰暗） */
export function creativeTexture(w: number, h: number, hue: number, industry: string, frame: number, dim: number): Texture {
  const key = `${w}x${h}_${hue}_${industry}_${frame % 3}_${Math.round(dim * 4)}`;
  const hit = creativeCache.get(key);
  if (hit) return hit;
  const { c, x } = makeCanvas(w, h);
  const s = 0.7 - 0.35 * dim;
  const a = hsl(hue, s, 0.42);
  const b = hsl((hue + 30) % 360, s, 0.62);
  const fr = frame % 3;
  // 背景：斜向漸層（上下兩色）
  for (let j = 0; j < h; j++) r(x, mix(a, b, (j + (fr === 1 ? h / 2 : 0)) / (h * (fr === 1 ? 1.4 : 1))), 0, j, w, 1);
  if (fr === 2) for (let i = -h; i < w; i += 4) for (let j = 0; j < h; j++) r(x, lighten(b, 0.25), i + j, j, 1, 1, 0.5);
  // 標誌：塞得下就畫（小看板只畫一個小點與兩條字）
  const ic = iconOf(industry);
  const big = w >= 26 && h >= 12;
  const ix = big ? 3 : Math.max(0, Math.floor((w - 7) / 2));
  const iy = Math.max(0, Math.floor((h - 7) / 2));
  if (w >= 9 && h >= 7) ic.forEach((row, j) => [...row].forEach((ch, i) => ch === "#" && r(x, fr === 1 ? darken(a, 0.45) : 0xffffff, ix + i, iy + j, 1, 1)));
  else r(x, 0xffffff, 1, 1, Math.max(1, w - 2), 1);
  // 文字條：輪播時長度不同，像字幕
  if (big) {
    const tx = 13;
    r(x, 0xffffff, tx, 3, Math.min(w - tx - 3, 12 + fr * 5), 2);
    r(x, lighten(b, 0.5), tx, 7, Math.min(w - tx - 3, 18 - fr * 4), 1);
    if (h >= 18) r(x, lighten(b, 0.6), tx, 10, Math.min(w - tx - 3, 9 + fr * 3), 1);
  } else if (w >= 20) {
    r(x, 0xffffff, 10, 1, Math.min(w - 11, 5 + fr * 2), 1);
    if (h >= 6) r(x, lighten(b, 0.5), 10, 3, Math.min(w - 11, 8 - fr), 1);
  }
  // 螢幕玻璃感：上緣亮、掃描線、邊框
  r(x, 0xffffff, 0, 0, w, 1, 0.22);
  for (let j = 2; j < h; j += 3) r(x, 0x000000, 0, j, w, 1, 0.12);
  r(x, darken(a, 0.6), 0, h - 1, w, 1, 0.5);
  const t = toTexture(c);
  creativeCache.set(key, t);
  return t;
}

const slotTexCache = new Map<string, Texture>();
/** 沒在播的螢幕：關著（黑）、待機（暗藍有小燈）、剩餘聯播（灰藍掃描）、未購買的位置（虛線框） */
export function standbyTexture(kind: "off" | "idle" | "remnant" | "empty", w: number, h: number, frame = 0): Texture {
  const key = `${kind}_${w}x${h}_${kind === "remnant" ? frame % 4 : kind === "idle" ? frame % 2 : 0}`;
  const hit = slotTexCache.get(key);
  if (hit) return hit;
  const { c, x } = makeCanvas(w, h);
  if (kind === "empty") {
    for (let i = 0; i < w; i += 2) {
      r(x, 0xaab4e8, i, 0, 1, 1, 0.55);
      r(x, 0xaab4e8, i, h - 1, 1, 1, 0.55);
    }
    for (let j = 0; j < h; j += 2) {
      r(x, 0xaab4e8, 0, j, 1, 1, 0.55);
      r(x, 0xaab4e8, w - 1, j, 1, 1, 0.55);
    }
    r(x, 0xaab4e8, Math.floor(w / 2) - 1, Math.floor(h / 2), 3, 1, 0.7);
    r(x, 0xaab4e8, Math.floor(w / 2), Math.floor(h / 2) - 1, 1, 3, 0.7);
  } else {
    r(x, kind === "off" ? 0x0c0e16 : kind === "idle" ? 0x1d2233 : 0x28324d, 0, 0, w, h);
    r(x, 0xffffff, 0, 0, w, 1, 0.1);
    if (kind === "idle" && frame % 2 === 0) r(x, 0x6a7ab8, w - 2, h - 2, 1, 1);
    if (kind === "remnant") r(x, 0x8fb0ff, 0, (frame % 4) * Math.max(1, Math.floor(h / 4)), w, 1, 0.6);
  }
  const t = toTexture(c);
  slotTexCache.set(key, t);
  return t;
}

/** 螢幕的外框與吊線／立柱（畫在世界底圖上，每個位置都有，買了才亮） */
function housings(x: Ctx): void {
  for (const [id, list] of Object.entries(ANCHORS)) {
    for (const a of list) {
      const outdoorPanel = id === "street" || id === "entrance" || id === "arcade" || id === "parking";
      const frame = outdoorPanel ? 0x9aa0b4 : id === "directory" || id === "kiosk" ? 0x2b2f44 : 0x1c2030;
      r(x, 0x000000, a.x - 1, a.y + a.h, a.w + 2, 1, 0.25);
      r(x, frame, a.x - 1, a.y - 1, a.w + 2, a.h + 2);
      r(x, lighten(frame, 0.2), a.x - 1, a.y - 1, a.w + 2, 1);
      if (id === "screens") r(x, 0x5a6080, a.x + Math.floor(a.w / 2), 114, 1, a.y - 114);
      if (id === "directory" || id === "kiosk") {
        r(x, 0x4a5070, a.x + Math.floor(a.w / 2) - 1, a.y + a.h, 2, id === "kiosk" ? 4 : 6);
        r(x, 0x3a3f58, a.x + Math.floor(a.w / 2) - 3, a.y + a.h + (id === "kiosk" ? 4 : 6), 6, 1);
      }
      if (id === "arcade") r(x, 0x5a3a28, a.x + 3, 52, 1, 3);
    }
  }
}

// ───────── 世界底圖（日景）與燈光層 ─────────
export interface WorldTextures {
  base: Texture;
  lights: Texture;
}

function windows(x: Ctx, lit: Ctx, px: number, py: number, cols: number, rows: number, dx: number, dy: number, w: number, h: number, seed: number, body: number): void {
  const rng = makeRng(seed);
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const wx = px + i * dx;
      const wy = py + j * dy;
      r(x, darken(body, 0.35), wx - 1, wy - 1, w + 2, h + 2);
      r(x, 0x6f8fb8, wx, wy, w, h);
      r(x, lighten(0x6f8fb8, 0.3), wx, wy, w, 1);
      r(x, 0xffffff, wx + 1, wy + 1, 1, 1, 0.5);
      if (rng() < 0.62) {
        r(lit, 0xffd98a, wx, wy, w, h);
        r(lit, 0xfff4cf, wx, wy, w, 1);
      }
    }
}

export function buildWorld(): WorldTextures {
  const { c, x } = makeCanvas(MAP_W, MAP_H);
  const { c: lc, x: lit } = makeCanvas(MAP_W, MAP_H);
  const rng = makeRng(2027);

  // 天空（上緣深、地平線淡）
  for (let j = 0; j < 62; j++) r(x, mix(0x5a9ee0, 0xcfe6f6, j / 62), 0, j, MAP_W, 1);
  // 遠景天際線（兩層，帶窗點）
  for (let layer = 0; layer < 2; layer++) {
    const col = layer === 0 ? 0x9bb0d2 : 0x8197bd;
    let px = -6 + layer * 9;
    while (px < MAP_W) {
      const w = 14 + Math.floor(rng() * 16);
      const top = (layer === 0 ? 36 : 42) + Math.floor(rng() * 14);
      r(x, col, px, top, w, 88 - top);
      r(x, lighten(col, 0.12), px, top, w, 1);
      for (let k = 0; k < w * 0.3; k++) {
        const wx = px + 2 + Math.floor(rng() * (w - 4));
        const wy = top + 3 + Math.floor(rng() * (40 - (top - 36)));
        r(x, lighten(col, 0.28), wx, wy, 1, 1);
        if (rng() < 0.5) r(lit, 0xffd98a, wx, wy, 1, 1);
      }
      px += w + 1;
    }
  }
  // 高架軌道（電車行駛的地方）：橋面、護欄、橋墩、電線桿
  r(x, 0x4f566f, 0, 29, MAP_W, 4);
  r(x, 0x8a92ad, 0, 29, MAP_W, 1);
  r(x, 0x373d52, 0, 32, MAP_W, 1);
  for (let px = 0; px < MAP_W; px += 3) r(x, 0x6a7290, px, 27, 1, 2);
  r(x, 0x6a7290, 0, 27, MAP_W, 1);
  for (let px = 18; px < MAP_W; px += 46) {
    r(x, 0x5d6585, px, 33, 4, 56);
    r(x, lighten(0x5d6585, 0.2), px, 33, 1, 56);
    r(x, 0x3a3f58, px - 2, 33, 8, 2);
  }
  for (let px = 40; px < MAP_W; px += 92) {
    r(x, 0x2e3248, px, 12, 1, 15);
    r(x, 0x2e3248, px - 4, 14, 9, 1);
  }

  // ── 車站（左）：深灰屋頂、站名牌、拱形入口、閘門、雨棚、自行車
  bx(x, 0, 36, 56, 52, 0xcfc6ae);
  r(x, 0xa65f4a, 0, 36, 56, 5);
  r(x, lighten(0xa65f4a, 0.25), 0, 36, 56, 1);
  r(x, 0x2a4a8a, 6, 43, 44, 10);
  r(x, lighten(0x2a4a8a, 0.3), 6, 43, 44, 1);
  for (let i = 0; i < 4; i++) r(x, 0xffffff, 10 + i * 9, 46, 6, 3);
  r(x, 0xffffff, 10, 50, 36, 1, 0.6);
  r(lit, 0xbfe0ff, 6, 43, 44, 10, 0.5);
  windows(x, lit, 6, 57, 5, 1, 9, 0, 6, 8, 11, 0xcfc6ae);
  r(x, 0x1c2036, 10, 70, 36, 18);
  r(x, 0x2c3150, 10, 70, 36, 2);
  for (let i = 0; i < 4; i++) r(x, 0x6a728e, 14 + i * 9, 78, 3, 10);
  r(lit, 0xffd98a, 12, 72, 32, 3, 0.6);
  r(x, 0x2a8a5a, 0, 66, 56, 4);
  for (let i = 0; i < 14; i++) r(x, i % 2 ? 0x3aa070 : 0x2a8a5a, i * 4, 66, 4, 4);
  r(x, darken(0x2a8a5a, 0.3), 0, 69, 56, 1);
  // 磚紋
  for (let j = 0; j < 4; j++) for (let i = 0; i < 14; i++) r(x, 0xb8ae96, i * 4 + (j & 1) * 2, 59 + j * 3 + 6, 2, 1, 0.5);

  // ── 看板大樓（街頭巨幕）
  bx(x, 58, 34, 40, 54, 0x6d7894);
  for (let j = 0; j < 3; j++) r(x, 0x56607c, 58, 36 + j * 15, 40, 1);
  r(x, 0x3a4058, 56, 33, 44, 3);
  r(x, 0x8a92ad, 56, 33, 44, 1);
  r(x, 0x3a4058, 94, 36, 2, 52);
  windows(x, lit, 60, 82, 4, 1, 9, 0, 5, 5, 12, 0x6d7894);
  r(x, 0x3a3f58, 70, 26, 2, 8);
  r(x, 0xd9534f, 70, 25, 2, 1);
  r(lit, 0xff6a5a, 69, 24, 4, 3, 0.9);

  // ── 商場本體
  bx(x, 100, 34, 130, 54, 0x8e99b5);
  r(x, 0xb4bdd6, 100, 34, 130, 3);
  r(x, 0x5a6486, 100, 56, 130, 2);
  // 玻璃帷幕：直框、反光斜線
  r(x, 0x9fd0ee, 102, 59, 126, 22);
  for (let i = 0; i < 126; i += 9) r(x, 0x5a6486, 102 + i, 59, 1, 22);
  for (let i = 0; i < 126; i += 6) for (let k = 0; k < 8; k++) r(x, 0xffffff, 104 + i + k, 61 + k, 1, 1, 0.35);
  r(x, 0xffd98a, 102, 59, 126, 22, 0);
  r(lit, 0xffe3a0, 102, 59, 126, 22, 0.28);
  r(x, 0x5a6486, 102, 80, 126, 2);
  // 入口雨棚與玻璃門
  bx(x, 138, 70, 54, 4, 0xe8e8f0);
  r(x, 0x20243a, 146, 76, 38, 12);
  r(x, 0x3a4a70, 147, 77, 17, 11);
  r(x, 0x3a4a70, 166, 77, 17, 11);
  r(x, lighten(0x3a4a70, 0.3), 147, 77, 17, 1);
  r(lit, 0xffe3a0, 148, 78, 15, 10, 0.5);
  r(lit, 0xffe3a0, 167, 78, 15, 10, 0.5);
  // 屋頂設備
  for (const [px, w] of [[110, 10], [128, 8], [196, 12], [214, 8]] as const) {
    bx(x, px, 31, w, 4, 0x707a96);
    r(x, 0x3a4058, px + 1, 32, w - 2, 1);
  }
  r(x, 0x3a3f58, 164, 26, 1, 8);
  r(x, 0xd9534f, 164, 25, 1, 1);
  // 一樓店面（兩側）：招牌用商場同一套圖示
  const shopSigns: GlyphKey[] = ["store", "coin", "star", "news"];
  for (let i = 0; i < 6; i++) {
    const px = i < 3 ? 104 + i * 14 : 190 + (i - 3) * 13;
    const col = [0xd9534f, 0x4f8fe3, 0x52b788, 0xf0c040, 0xe05fa2, 0x8a5ff0][i]!;
    r(x, col, px, 74, 12, 3);
    for (let k = 0; k < 6; k++) r(x, 0xffffff, px + k * 2, 74, 1, 3, 0.6);
    r(x, darken(col, 0.4), px, 77, 12, 1);
    r(x, 0x2c3150, px + 1, 78, 10, 10);
    r(x, 0xffe3a0, px + 2, 79, 8, 8, 0.5);
    glyph(x, shopSigns[i % 4]!, px + 2, 79);
    r(lit, 0xffd98a, px + 1, 78, 10, 10, 0.6);
  }

  // ── 停車場
  bx(x, 232, 58, 44, 30, 0x9096a8);
  for (let j = 0; j < 3; j++) r(x, 0x6e748a, 232, 60 + j * 9, 44, 2);
  r(x, 0x3a4058, 232, 56, 44, 3);
  r(x, 0x2a4a8a, 258, 62, 12, 12);
  r(x, 0xffffff, 262, 64, 4, 8);
  r(x, 0xffffff, 262, 64, 6, 2);
  r(x, 0xffffff, 266, 64, 2, 5);
  r(x, 0xffffff, 262, 68, 6, 2);
  r(lit, 0x9fd0ff, 258, 62, 12, 12, 0.6);
  r(x, 0x1c2036, 236, 78, 26, 10);
  r(x, 0xf0c040, 236, 77, 26, 1);
  for (let i = 0; i < 6; i++) r(x, i % 2 ? 0x1c2036 : 0xf0c040, 236 + i * 4, 77, 2, 1);
  // 天橋（商場—停車場）
  r(x, 0x3a4058, 224, 82, 16, 2);
  r(x, 0x9fd0ee, 224, 70, 16, 12, 0.55);
  r(x, 0x5a6486, 224, 70, 16, 1);
  for (let i = 0; i < 16; i += 5) r(x, 0x5a6486, 224 + i, 70, 1, 12);
  r(x, 0x5a6486, 227, 83, 2, 5);
  r(x, 0x5a6486, 235, 83, 2, 5);
  r(lit, 0xffe3a0, 225, 71, 14, 10, 0.35);

  // ── 昭和老街（右）：瓦屋頂、木造店面、暖簾、紙燈籠
  bx(x, 278, 50, 42, 38, 0x7a5236);
  for (let i = 0; i < 42; i += 3) r(x, 0x5e3d28, 278 + i, 52, 1, 36, 0.5);
  r(x, 0x3a3f58, 276, 42, 46, 7);
  for (let i = 0; i < 46; i += 4) r(x, 0x2c3048, 276 + i, 45, 2, 4);
  r(x, 0x5a6080, 276, 42, 46, 1);
  r(x, 0x2c3048, 276, 49, 46, 2);
  const noren = [0xd9534f, 0x2a4a8a, 0xd9534f, 0x2a8a5a];
  for (let i = 0; i < 4; i++) {
    const px = 280 + i * 10;
    r(x, 0xe9e0c8, px, 78, 8, 9);
    r(x, noren[i]!, px, 78, 8, 6);
    r(x, darken(noren[i]!, 0.4), px + 3, 78, 1, 6);
    r(x, 0xf0e8d0, px + 2, 80, 4, 1, 0.8);
    r(lit, 0xffd98a, px, 78, 8, 9, 0.35);
  }
  // 自動販賣機、自行車、長椅
  bx(x, 296, 78, 8, 10, 0xd9534f);
  r(x, 0xcfe8f5, 298, 80, 4, 5);
  r(x, 0xffffff, 298, 86, 4, 1);
  r(lit, 0xffffff, 298, 80, 4, 5, 0.8);

  // ── 人行道、路緣、馬路、斑馬線
  r(x, 0xb4b2c0, 0, 88, MAP_W, 10);
  for (let px = 0; px < MAP_W; px += 8) r(x, 0xa09eb0, px, 88, 1, 10, 0.6);
  r(x, 0xc8c6d4, 0, 88, MAP_W, 1);
  r(x, 0x80839a, 0, 98, MAP_W, 2);
  r(x, 0x3b3e50, 0, 100, MAP_W, 12);
  for (let px = 0; px < MAP_W; px += 20) r(x, 0xe8e4c8, px, 107, 10, 1, 0.8);
  for (let i = 0; i < 6; i++) r(x, 0xe8e8f0, 190 + i * 3, 100, 2, 12, 0.9);
  r(x, 0x2a2c3a, 0, 111, MAP_W, 1);
  for (let k = 0; k < 90; k++) r(x, rng() < 0.5 ? 0x464a5e : 0x34374a, Math.floor(rng() * MAP_W), 100 + Math.floor(rng() * 11), 1, 1);
  // 行道樹、路燈、公車站牌、花盆
  for (const px of [52, 100, 228, 278]) {
    r(x, 0x4a3320, px, 78, 2, 12);
    r(x, 0x000000, px - 5, 90, 12, 2, 0.2);
    for (const [dx, dy, rr] of [[-4, 70, 5], [1, 66, 6], [5, 72, 4], [-1, 74, 5]] as const) {
      r(x, 0x3d8a4c, px + dx - rr, dy - rr + 4, rr * 2, rr * 2 - 2);
    }
    r(x, 0x56a864, px - 5, 64, 6, 4);
    r(x, 0x2a6a3a, px - 6, 76, 12, 2);
  }
  for (const px of [32, 98, 190, 276]) {
    r(x, 0x3a3f58, px, 62, 2, 28);
    r(x, 0x3a3f58, px - 4, 62, 6, 1);
    r(x, 0xfff1c0, px - 4, 63, 4, 2);
    r(lit, 0xfff1c0, px - 4, 63, 4, 2);
  }
  // 公車站牌
  r(x, 0x3a3f58, 204, 76, 1, 14);
  bx(x, 200, 72, 9, 6, 0x2a8a5a);
  r(x, 0xffffff, 202, 74, 5, 1);
  // 室內剖面
  housingsAndInterior(x, lit, rng);
  housings(x);
  return { base: toTexture(c), lights: toTexture(lc) };
}

function housingsAndInterior(x: Ctx, lit: Ctx, rng: () => number): void {
  // 基底與天花板
  r(x, 0x1f2235, 0, 112, MAP_W, 3);
  r(x, 0xdcd4c4, 0, 115, MAP_W, 62);
  for (let j = 0; j < 62; j += 2) r(x, 0xcfc6b4, 0, 115 + j, MAP_W, 1, 0.35);
  r(x, 0x4a4f66, 0, 112, MAP_W, 4);
  r(x, 0x6a7090, 0, 112, MAP_W, 1);
  for (let px = 12; px < MAP_W; px += 24) {
    r(x, 0xfff1c0, px, 115, 6, 1);
    r(lit, 0xfff1c0, px - 1, 115, 8, 2, 0.8);
  }
  // 地板（磁磚、反光）
  r(x, 0x9a917f, 0, 177, MAP_W, 23);
  for (let px = 0; px < MAP_W; px += 16) r(x, 0x8a8170, px, 177, 1, 23, 0.7);
  for (let j = 177; j < 200; j += 7) r(x, 0x8a8170, 0, j, MAP_W, 1, 0.7);
  r(x, 0xb4ab98, 0, 177, MAP_W, 1);
  dither(x, 0xffffff, 170, 178, 100, 5, 0.06);
  // 一樓店面（左上）：招牌用商場同一套圖示，窗內暖光
  const sg: GlyphKey[] = ["store", "coin", "news", "star", "lease"];
  for (let i = 0; i < 6; i++) {
    const px = 8 + i * 15;
    const col = [0xd9534f, 0x4f8fe3, 0x52b788, 0xf0c040, 0xe05fa2, 0x8a5ff0][i]!;
    r(x, 0x6a5a48, px, 135, 14, 12);
    r(x, 0xffe3a0, px + 1, 139, 12, 8);
    r(lit, 0xffe3a0, px + 1, 139, 12, 8, 0.6);
    r(x, col, px, 135, 14, 4);
    glyph(x, sg[i % sg.length]!, px + 3, 139 - 1, 0x6a5a48);
    for (let k = 0; k < 7; k++) r(x, 0xffffff, px + k * 2, 135, 1, 4, 0.5);
  }
  // 手扶梯本體（斜）
  for (let i = 0; i < 6; i++) {
    const px = 10 + i * 14;
    const py = 172 - Math.round(i * 3.6);
    bx(x, px - 1, py + 6, 13, 3, 0x6a728e);
    r(x, 0x2c3150, px - 1, py + 9, 13, 5);
  }
  for (let px = 8; px < 98; px += 3) {
    const t = (px - 8) / 90;
    const py = 178 - Math.round(t * 22);
    r(x, 0x4a5070, px, py, 3, 1);
    r(x, 0x8a92ad, px, py - 1, 1, 1);
  }
  r(x, 0x3a3f58, 4, 150, 3, 28);
  r(x, 0x3a3f58, 96, 134, 4, 44);
  // 中庭：天窗、盆栽
  r(x, 0xbfe6ff, 176, 116, 104, 3, 0.8);
  r(lit, 0xffffff, 176, 116, 104, 3, 0.2);
  for (const px of [100, 232, 280]) {
    r(x, 0x8a5a3a, px, 168, 10, 8);
    r(x, darken(0x8a5a3a, 0.3), px, 175, 10, 1);
    r(x, 0x3d8a4c, px - 2, 156, 14, 12);
    r(x, 0x56a864, px, 152, 10, 8);
    r(x, 0x2a6a3a, px + 1, 162, 8, 6);
  }
  // 電梯井
  bx(x, 282, 114, 34, 64, 0x6f7794);
  r(x, 0xc8d0e8, 296, 118, 1, 56);
  r(x, 0xc8d0e8, 298, 118, 1, 56);
  bx(x, 298, 164, 14, 14, 0x9fa6c0);
  r(x, 0x3a3f58, 304, 164, 1, 14);
  // 廁所標示牌
  r(x, 0x2a4a8a, 112, 138, 14, 8);
  r(x, 0xffffff, 114, 140, 4, 4);
  r(x, 0xff7aa8, 121, 140, 4, 4);
  // 洗手間牆上鏡面螢幕底板
  r(x, 0x8a92ad, 114, 146, 68, 10, 0.2);
  // 地面反光與落影（人行道上的樹影、建築影）
  r(x, 0x000000, 0, 98, MAP_W, 1, 0.18);
  for (let k = 0; k < 120; k++) r(x, rng() < 0.5 ? 0xa8a090 : 0x8e8574, Math.floor(rng() * MAP_W), 178 + Math.floor(rng() * 22), 1, 1);
}

// ───────── 車、公車、電車、雲、鳥 ─────────
const vehCache = new Map<string, Texture>();
const cached = (key: string, make: () => Texture): Texture => {
  let t = vehCache.get(key);
  if (!t) {
    t = make();
    vehCache.set(key, t);
  }
  return t;
};
const CAR_COLORS = [0xd9534f, 0x4f8fe3, 0xeeeeee, 0x52b788, 0xf0c040, 0x2c3150];

/** 汽車（朝右）：車身、車窗、輪胎、落影 */
export function carTexture(v: number): Texture {
  return cached(`car${v % CAR_COLORS.length}`, () => {
    const { c, x } = makeCanvas(17, 8);
    const col = CAR_COLORS[v % CAR_COLORS.length]!;
    r(x, 0x000000, 1, 7, 15, 1, 0.3);
    bx(x, 1, 3, 15, 4, col);
    bx(x, 4, 1, 8, 3, col);
    r(x, 0xbfe0ff, 5, 2, 3, 1);
    r(x, 0xbfe0ff, 9, 2, 2, 1);
    r(x, 0x20243a, 3, 6, 3, 2);
    r(x, 0x20243a, 11, 6, 3, 2);
    r(x, 0xfff1a0, 15, 4, 1, 1);
    r(x, 0xd9534f, 1, 4, 1, 1);
    return toTexture(c);
  });
}

/** 公車（朝右）：側面有廣告（色相取自某個廣告主），車窗一排 */
export function busTexture(hue: number, industry: string): Texture {
  return cached(`bus${hue}_${industry}`, () => {
    const { c, x } = makeCanvas(46, 16);
    const body = 0xf4f0e0;
    r(x, 0x000000, 1, 14, 44, 2, 0.3);
    bx(x, 1, 1, 44, 13, body);
    r(x, hsl(hue, 0.65, 0.5), 1, 9, 44, 3);
    for (let i = 0; i < 5; i++) {
      r(x, 0x6f8fb8, 4 + i * 6, 3, 5, 4);
      r(x, 0xbfe0ff, 4 + i * 6, 3, 5, 1);
    }
    r(x, 0x6f8fb8, 36, 3, 8, 7);
    // 車側廣告
    const ad = creativeAdPixels(hue, industry);
    r(x, ad.bg, 6, 8, 26, 5);
    r(x, ad.fg, 8, 9, 6, 3);
    r(x, lighten(ad.bg, 0.4), 16, 9, 12, 1);
    r(x, lighten(ad.bg, 0.4), 16, 11, 8, 1);
    r(x, 0x20243a, 6, 13, 6, 3);
    r(x, 0x20243a, 33, 13, 6, 3);
    r(x, 0xfff1a0, 44, 9, 1, 2);
    return toTexture(c);
  });
}
const creativeAdPixels = (hue: number, _ind: string): { bg: number; fg: number } => ({ bg: hsl(hue, 0.7, 0.4), fg: 0xffffff });

/** 電車一列（朝右）：每節 18 寬、窗戶亮黃 */
export function trainTexture(v: number, wrapped = 0, hue = -1): Texture {
  return cached(`train${v % 3}_${wrapped}_${hue < 0 ? "x" : Math.round(hue / 10)}`, () => {
    const cars = 4;
    const { c, x } = makeCanvas(cars * 19 + 1, 15);
    const stripe = [0x2a8a5a, 0x2a4a8a, 0xd9534f][v % 3]!;
    for (let k = 0; k < cars; k++) {
      const px = k * 19;
      bx(x, px, 1, 18, 12, 0xe4e6ee);
      r(x, stripe, px, 9, 18, 2);
      for (let i = 0; i < 4; i++) {
        r(x, 0x24304a, px + 2 + i * 4, 3, 3, 4);
        r(x, 0xffe3a0, px + 2 + i * 4, 3, 3, 4, 0.55);
      }
      r(x, 0x2c3150, px + 3, 12, 4, 2);
      r(x, 0x2c3150, px + 11, 12, 4, 2);
      r(x, 0x6a728e, px + 18, 6, 1, 3);
      if (k < wrapped) {
        // 車廂看板：整節包裝成廣告電車（私鐵協同）；沒有檔期就是空白的虛線版位
        if (hue >= 0) {
          const ad = creativeAdPixels(hue, "railcar");
          r(x, ad.bg, px, 2, 18, 8);
          r(x, 0x24304a, px + 2, 3, 3, 3);
          r(x, 0xffe3a0, px + 2, 3, 3, 3, 0.5);
          r(x, 0x24304a, px + 13, 3, 3, 3);
          r(x, 0xffe3a0, px + 13, 3, 3, 3, 0.5);
          r(x, ad.fg, px + 6, 4, 6, 3);
          r(x, lighten(ad.bg, 0.4), px + 5, 8, 8, 1);
        } else {
          for (let i = 0; i < 18; i += 2) {
            r(x, 0x8a92ad, px + i, 2, 1, 1);
            r(x, 0x8a92ad, px + i, 9, 1, 1);
          }
          r(x, 0x8a92ad, px, 3, 1, 6, 0.6);
          r(x, 0x8a92ad, px + 17, 3, 1, 6, 0.6);
        }
      }
    }
    r(x, 0xfff1a0, cars * 19, 6, 1, 3);
    return toTexture(c);
  });
}

export function cloudTexture(v: number): Texture {
  return cached(`cloud${v % 3}`, () => {
    const { c, x } = makeCanvas(36, 11);
    const rows: [number, number, number][][] = [
      [[4, 5, 20], [1, 3, 26], [6, 0, 14]],
      [[6, 6, 16], [2, 3, 24]],
      [[2, 5, 28], [8, 2, 16], [0, 7, 20]],
    ];
    for (const [px, py, w] of rows[v % 3]!) {
      r(x, 0xffffff, px, py, w, 3, 0.92);
      r(x, 0xe3ecf8, px, py + 2, w, 1, 0.9);
    }
    return toTexture(c);
  });
}

export function birdTexture(frame: number): Texture {
  return cached(`bird${frame % 2}`, () => {
    const { c, x } = makeCanvas(7, 4);
    if (frame % 2 === 0) {
      r(x, 0x2a2f44, 0, 1, 2, 1);
      r(x, 0x2a2f44, 2, 2, 3, 1);
      r(x, 0x2a2f44, 5, 1, 2, 1);
    } else {
      r(x, 0x2a2f44, 0, 2, 2, 1);
      r(x, 0x2a2f44, 2, 1, 3, 1);
      r(x, 0x2a2f44, 5, 2, 2, 1);
    }
    return toTexture(c);
  });
}

export function pigeonTexture(): Texture {
  return cached("pigeon", () => {
    const { c, x } = makeCanvas(7, 6);
    r(x, 0x8a92ad, 1, 2, 4, 3);
    r(x, 0xb4bcd6, 4, 1, 2, 2);
    r(x, 0xf0a030, 5, 2, 1, 1);
    r(x, 0xd9534f, 2, 5, 1, 1);
    r(x, 0xd9534f, 4, 5, 1, 1);
    return toTexture(c);
  });
}

export function puffTexture(): Texture {
  return cached("puff", () => {
    const { c, x } = makeCanvas(5, 5);
    r(x, 0xffffff, 1, 0, 3, 5, 0.7);
    r(x, 0xffffff, 0, 1, 5, 3, 0.7);
    return toTexture(c);
  });
}

/** 紙燈籠（老街屋簷下，會晃） */
export function lanternTexture(): Texture {
  return cached("lantern", () => {
    const { c, x } = makeCanvas(5, 8);
    r(x, 0x3a2a20, 2, 0, 1, 2);
    r(x, 0xd9534f, 0, 2, 5, 5);
    r(x, lighten(0xd9534f, 0.35), 1, 2, 1, 5);
    r(x, darken(0xd9534f, 0.35), 0, 4, 5, 1);
    r(x, 0xf0c040, 1, 7, 3, 1);
    return toTexture(c);
  });
}

/** 紅綠燈（斑馬線旁）：mode 0 紅 1 綠 */
export function signalTexture(mode: 0 | 1): Texture {
  return cached(`sig${mode}`, () => {
    const { c, x } = makeCanvas(5, 12);
    r(x, 0x2a2f44, 2, 5, 1, 7);
    r(x, 0x1c2030, 0, 0, 5, 5);
    r(x, mode === 0 ? 0xff4a3a : 0x4a1a1a, 1, 1, 3, 1);
    r(x, mode === 1 ? 0x4aff7a : 0x1a4a2a, 1, 3, 3, 1);
    return toTexture(c);
  });
}

export function confettiTexture(v: number): Texture {
  return cached(`conf${v % 6}`, () => {
    const { c, x } = makeCanvas(2, 2);
    r(x, [0xff5a7a, 0xffd166, 0x4fe3ff, 0x7aff9a, 0xb07aff, 0xffffff][v % 6]!, 0, 0, 2, 2);
    return toTexture(c);
  });
}

export function fenceTexture(w: number, col: number): Texture {
  return cached(`fence${w}_${col}`, () => {
    const { c, x } = makeCanvas(w, 5);
    r(x, col, 0, 1, w, 1);
    for (let i = 0; i < w; i += 3) r(x, col, i, 0, 1, 5);
    return toTexture(c);
  });
}
