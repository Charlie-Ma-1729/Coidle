// 物流調度室的像素貼圖（程式生成，無外部素材）：七種車、叉車、貨箱與棧板、倉庫外觀（背景層）。
// 沿用商場舞台的 makeCanvas／r()／mix 系列，人物直接用 getPersonTexture（staff 外觀）。
import { Texture } from "pixi.js";
import { darken, lighten, makeCanvas, mix, r, toTexture, type Ctx } from "../../stage/sprites";

import { BAY_W, BAYS, DOOR_TOP, PLATFORM_Y, STAGE_H, STAGE_W, TRUCK_STYLE } from "./LogisticsStage.geo";
export { BAYS, BAY_W, DOCK_Y, DOOR_TOP, PLATFORM_Y, ROAD_Y, STAGE_H, STAGE_W } from "./LogisticsStage.geo";

/** 三階明暗的方塊：本色＋亮面（上緣）＋暗面（下緣） */
function shade(x: Ctx, col: number, px: number, py: number, w: number, h: number): void {
  r(x, col, px, py, w, h);
  r(x, lighten(col, 0.28), px, py, w, 1);
  r(x, darken(col, 0.28), px, py + h - 1, w, 1);
  r(x, darken(col, 0.12), px + w - 1, py + 1, 1, h - 2);
}

function wheel(x: Ctx, cx: number, cy: number): void {
  r(x, 0x14141c, cx - 4, cy - 3, 8, 7);
  r(x, 0x14141c, cx - 3, cy - 4, 6, 9);
  r(x, 0x5a5f70, cx - 1, cy - 1, 3, 3);
  r(x, 0x8a90a4, cx, cy, 1, 1);
}

const truckCache = new Map<string, Texture>();
/** 車（面向右、車頭在右）；cargoOpen＝後門開著（裝卸中） */
export function getTruckTexture(kind: string, open = false): Texture {
  const key = `${kind}${open ? "o" : ""}`;
  const hit = truckCache.get(key);
  if (hit) return hit;
  const st = TRUCK_STYLE[kind] ?? TRUCK_STYLE.trucks!;
  const { c, x } = makeCanvas(st.w, st.h);
  const bodyBottom = st.h - 6;
  const boxTop = bodyBottom - st.boxH;
  // 車廂（後面）
  if (kind === "ebike") {
    shade(x, st.box, 2, boxTop, st.boxLen, st.boxH);
    r(x, st.stripe, 2, boxTop + 3, st.boxLen, 2);
  } else {
    shade(x, st.box, 0, boxTop, st.boxLen, st.boxH);
    r(x, st.stripe, 0, boxTop + Math.round(st.boxH * 0.55), st.boxLen, 3);
    r(x, darken(st.box, 0.18), 0, boxTop + 3, 1, st.boxH - 4);
    for (let i = 5; i < st.boxLen - 3; i += 7) r(x, darken(st.box, 0.1), i, boxTop + 2, 1, st.boxH - 3);
    if (open) {
      r(x, 0x2a2438, 0, boxTop + 2, 3, st.boxH - 2);
      r(x, 0x6b4a2a, 1, boxTop + st.boxH - 8, 2, 7);
    }
  }
  if (st.fridge) {
    shade(x, 0x9aa5b5, st.boxLen - 14, boxTop - 4, 12, 4);
    r(x, 0x39b8e0, st.boxLen - 12, boxTop - 3, 2, 2);
    r(x, 0x39b8e0, st.boxLen - 8, boxTop - 3, 2, 2);
  }
  // 駕駛艙
  const cx0 = st.w - st.cabLen;
  const cabH = Math.round(st.boxH * 0.82);
  shade(x, st.cab, cx0, bodyBottom - cabH, st.cabLen, cabH);
  r(x, st.cab, cx0 + st.cabLen - 3, bodyBottom - cabH + 5, 3, cabH - 5);
  r(x, 0xbfe8f7, cx0 + 3, bodyBottom - cabH + 3, st.cabLen - 6, Math.round(cabH * 0.4));
  r(x, 0xffffff, cx0 + 3, bodyBottom - cabH + 3, 2, 2, 0.8);
  r(x, 0xffe9a0, st.w - 2, bodyBottom - 6, 2, 3); // 車頭燈
  r(x, 0xcc4444, st.w - 1, bodyBottom - 2, 1, 2);
  // 底盤、保險桿
  r(x, 0x20202c, 0, bodyBottom, st.w, 2);
  r(x, 0x8a90a4, st.w - 3, bodyBottom, 3, 2);
  if (st.trailer) {
    r(x, 0x20202c, st.boxLen - 2, bodyBottom - 2, 4, 3); // 連結
  }
  for (const wx of st.wheels) wheel(x, wx, st.h - 4);
  // 車身上的小標誌（品牌色塊）
  r(x, lighten(st.stripe, 0.5), 3, boxTop + 3, 5, 2);
  const t = toTexture(c);
  truckCache.set(key, t);
  return t;
}

let forkTex: Texture[] | null = null;
/** 叉車（面向右）兩個影格：叉子高低 */
export function getForkliftTextures(): Texture[] {
  if (forkTex) return forkTex;
  forkTex = [0, 1].map((up) => {
    const { c, x } = makeCanvas(26, 26);
    shade(x, 0xf0b429, 2, 10, 14, 8);
    r(x, 0x20202c, 2, 17, 14, 2);
    shade(x, 0xf0b429, 3, 5, 3, 6); // 護頂架柱
    r(x, 0x3a3a48, 3, 3, 11, 2);
    r(x, 0x3a3a48, 12, 4, 1, 7);
    r(x, 0xf2d3b0, 6, 6, 4, 4); // 駕駛員頭
    r(x, 0x3a5a9a, 5, 10, 5, 3);
    r(x, 0x6a7080, 17, 2, 2, 17); // 桅桿
    r(x, 0x8a90a4, 18, 2, 1, 17);
    const fy = up ? 6 : 14;
    r(x, 0x9aa0b4, 19, fy + 2, 7, 2); // 叉
    r(x, 0xfff3c0, 16, 12, 2, 2);
    wheel(x, 6, 22);
    wheel(x, 14, 22);
    r(x, 0xd9534f, 1, 8, 2, 2); // 警示燈
    return toTexture(c);
  });
  return forkTex;
}

let boxTex: Texture | null = null;
export function getCartonTexture(): Texture {
  if (boxTex) return boxTex;
  const { c, x } = makeCanvas(8, 8);
  shade(x, 0xc89a5a, 0, 0, 8, 8);
  r(x, 0xe8d9a8, 3, 0, 2, 8);
  r(x, 0x8a6a3a, 0, 5, 8, 1, 0.5);
  boxTex = toTexture(c);
  return boxTex;
}

let palletTex: Texture | null = null;
/** 棧板上的貨（3 層） */
export function getPalletTexture(): Texture {
  if (palletTex) return palletTex;
  const { c, x } = makeCanvas(16, 16);
  r(x, 0x8a6a3a, 0, 13, 16, 3);
  r(x, 0x5a4020, 1, 14, 3, 2);
  r(x, 0x5a4020, 6, 14, 4, 2);
  r(x, 0x5a4020, 12, 14, 3, 2);
  for (let j = 0; j < 3; j++) {
    for (let i = 0; i < 2; i++) {
      shade(x, j === 1 ? 0xd2a868 : 0xc89a5a, 1 + i * 7, 1 + j * 4, 7, 4);
      r(x, 0xe8d9a8, 4 + i * 7, 1 + j * 4, 1, 4);
    }
  }
  palletTex = toTexture(c);
  return palletTex;
}

let steamTex: Texture | null = null;
export function getPuffTexture(): Texture {
  if (steamTex) return steamTex;
  const { c, x } = makeCanvas(6, 6);
  r(x, 0xffffff, 1, 0, 4, 6, 0.8);
  r(x, 0xffffff, 0, 1, 6, 4, 0.8);
  steamTex = toTexture(c);
  return steamTex;
}

// ───────── 背景（一次畫好） ─────────

const hash = (a: number, b: number): number => {
  let h = (a * 374761393 + b * 668265263) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
};

export interface WindowSpot {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface BackdropInfo {
  texture: Texture;
  /** 夜裡會亮的窗 */
  windows: WindowSpot[];
  /** 路燈（燈頭位置） */
  lamps: { x: number; y: number }[];
  /** 屋頂線（積雪用）：x, y, w */
  roofs: { x: number; y: number; w: number }[];
  /** 冷凝器風扇位置 */
  fans: { x: number; y: number }[];
  /** 辦公室警示燈位置 */
  beacon: { x: number; y: number };
  coldBuilding: { x0: number; x1: number };
}

let backdropCache: BackdropInfo | null = null;

function skyline(x: Ctx): void {
  // 遠景：山與市區大樓剪影
  const mt = 0x2a3858;
  for (let i = 0; i < STAGE_W; i++) {
    const h = 26 + Math.round(14 * Math.sin(i / 38) + 8 * Math.sin(i / 13 + 1));
    r(x, mt, i, 118 - h, 1, h);
  }
  const bl = [0x34415f, 0x2e3a56, 0x3a4766];
  let px = 0;
  let k = 0;
  while (px < STAGE_W) {
    const w = 10 + (hash(k, 3) % 12);
    const h = 18 + (hash(k, 5) % 38);
    const col = bl[hash(k, 7) % 3]!;
    r(x, col, px, 126 - h, w, h);
    r(x, lighten(col, 0.1), px, 126 - h, w, 1);
    for (let wy = 126 - h + 3; wy < 122; wy += 4) for (let wx = px + 2; wx < px + w - 2; wx += 3) if (hash(wx, wy) % 5 < 2) r(x, 0x8a9bbf, wx, wy, 1, 2, 0.45);
    px += w + (hash(k, 11) % 3);
    k++;
  }
  r(x, 0x2e3a56, 0, 126, STAGE_W, 24);
}

function asphalt(x: Ctx, y0: number, y1: number, base: number): void {
  r(x, base, 0, y0, STAGE_W, y1 - y0);
  for (let j = y0; j < y1; j++) {
    for (let i = 0; i < STAGE_W; i++) {
      const hv = hash(i, j) % 23;
      if (hv === 0) r(x, lighten(base, 0.16), i, j, 1, 1);
      else if (hv === 1) r(x, darken(base, 0.2), i, j, 1, 1);
    }
  }
}

export function getBackdrop(): BackdropInfo {
  if (backdropCache) return backdropCache;
  const { c, x } = makeCanvas(STAGE_W, STAGE_H);
  const windows: WindowSpot[] = [];
  const lamps: { x: number; y: number }[] = [];
  const roofs: { x: number; y: number; w: number }[] = [];
  const fans: { x: number; y: number }[] = [];
  skyline(x);

  // 地面：碼頭前的水泥地、道路、前景
  asphalt(x, 150, 168, 0x6a6e7c); // 碼頭前水泥
  asphalt(x, 168, 212, 0x4a4e5c); // 柏油
  r(x, 0x3a3e4c, 0, 168, STAGE_W, 1);
  // 停車格線
  for (let i = 292; i < STAGE_W; i += 36) r(x, 0xe8e2c4, i, 150, 1, 18, 0.55);
  // 道路中線
  for (let i = 0; i < STAGE_W; i += 16) r(x, 0xe8d86a, i, 199, 9, 1);
  r(x, 0xd8d8d0, 0, 190, STAGE_W, 1, 0.5);
  r(x, 0xd8d8d0, 0, 208, STAGE_W, 1, 0.5);
  // 前景草地與圍欄
  r(x, 0x3f7a3a, 0, 212, STAGE_W, 13);
  for (let i = 0; i < STAGE_W; i++) {
    const hv = hash(i, 91) % 9;
    if (hv < 3) r(x, hv === 0 ? 0x5fa04e : 0x2f5f30, i, 212 + (hash(i, 7) % 12), 1, 2);
  }
  r(x, 0x2a2e3a, 0, 211, STAGE_W, 2);
  for (let i = 0; i < STAGE_W; i += 5) {
    r(x, 0x8a90a4, i, 214, 1, 11);
    r(x, 0x6a7080, i, 218, 5, 1, 0.7);
    r(x, 0x6a7080, i, 222, 5, 1, 0.7);
  }
  for (let i = 0; i < STAGE_W; i += 40) r(x, 0x5a6074, i, 212, 2, 13);

  // 主倉庫（背景中景）：x 84..312, y 90..160
  const BX0 = 84;
  const BX1 = 312;
  const BY0 = 88;
  shade(x, 0xaab4c4, BX0, BY0, BX1 - BX0, PLATFORM_Y - BY0);
  for (let i = BX0 + 2; i < BX1; i += 4) r(x, darken(0xaab4c4, 0.1), i, BY0 + 6, 1, PLATFORM_Y - BY0 - 6); // 波形鋼板
  r(x, 0x6b7388, BX0 - 2, BY0 - 4, BX1 - BX0 + 4, 5); // 屋簷
  r(x, 0x8a93a8, BX0 - 2, BY0 - 4, BX1 - BX0 + 4, 1);
  roofs.push({ x: BX0 - 2, y: BY0 - 5, w: BX1 - BX0 + 4 });
  // 招牌
  shade(x, 0x2b3a66, BX0 + 4, BY0 + 2, 70, 10);
  r(x, 0xf2c14e, BX0 + 7, BY0 + 5, 18, 4);
  r(x, 0xffffff, BX0 + 28, BY0 + 5, 40, 1);
  r(x, 0xffffff, BX0 + 28, BY0 + 8, 30, 1);
  // 四個碼頭門（內部：貨架與暗室）
  for (const bx of BAYS) {
    const x0 = bx - BAY_W / 2;
    r(x, 0x14161f, x0 - 1, DOOR_TOP, BAY_W + 2, PLATFORM_Y - DOOR_TOP);
    r(x, 0x23273a, x0, DOOR_TOP + 1, BAY_W, PLATFORM_Y - DOOR_TOP - 1);
    // 貨架
    for (const ry of [DOOR_TOP + 12, DOOR_TOP + 27, DOOR_TOP + 42]) {
      r(x, 0x4a6aa8, x0 + 1, ry + 8, BAY_W - 2, 2);
      r(x, 0xd9534f, x0 + 1, ry + 10, 1, 5);
      r(x, 0xd9534f, x0 + BAY_W - 2, ry + 10, 1, 5);
    }
    r(x, 0x8a90a4, x0 - 2, DOOR_TOP - 2, BAY_W + 4, 2); // 門框
    r(x, 0xf0b429, x0 - 2, PLATFORM_Y - 3, 3, 3); // 緩衝墊
    r(x, 0xf0b429, x0 + BAY_W - 1, PLATFORM_Y - 3, 3, 3);
  }
  // 窗戶（夜裡會亮）
  for (let i = BX0 + 14; i < BX1 - 8; i += 56) {
    const wx = i + 36;
    if (wx + 10 < BX1) {
      windows.push({ x: wx, y: BY0 + 16, w: 8, h: 6 });
      shade(x, 0x2a3350, wx, BY0 + 16, 8, 6);
    }
  }
  // 月台（碼頭平台）
  shade(x, 0x8a8e9c, BX0 - 4, PLATFORM_Y, BX1 - BX0 + 8, 8);
  r(x, 0xf0b429, BX0 - 4, PLATFORM_Y + 7, BX1 - BX0 + 8, 1);
  for (let i = BX0 - 4; i < BX1 + 4; i += 8) r(x, 0x20202c, i, PLATFORM_Y + 7, 4, 1);

  // 辦公室（右）：x 316..388
  const OX0 = 318;
  shade(x, 0xd9d2c0, OX0, 104, 70, 56);
  r(x, 0x6b4a3a, OX0 - 2, 100, 74, 5);
  roofs.push({ x: OX0 - 2, y: 99, w: 74 });
  shade(x, 0x2a3350, OX0 + 6, 116, 22, 16);
  windows.push({ x: OX0 + 6, y: 116, w: 22, h: 16 });
  shade(x, 0x2a3350, OX0 + 40, 116, 22, 16);
  windows.push({ x: OX0 + 40, y: 116, w: 22, h: 16 });
  r(x, 0x8a6a3a, OX0 + 30, 134, 8, 26); // 門
  r(x, 0xf2c14e, OX0 + 6, 106, 56, 3); // 看板
  r(x, 0x2b3a66, OX0 + 8, 107, 30, 1);
  // 調度板：窗內
  r(x, 0x4de08a, OX0 + 9, 120, 16, 1, 0.9);
  r(x, 0xf0c040, OX0 + 9, 123, 11, 1, 0.9);
  r(x, 0x6fa8ff, OX0 + 9, 126, 14, 1, 0.9);
  // 警示燈座
  r(x, 0x3a3e4c, OX0 + 32, 94, 5, 6);

  // 冷鏈倉庫（左）：x 4..78
  const CX0 = 4;
  shade(x, 0xb9d4e6, CX0, 92, 76, 68);
  r(x, 0x6a8aa8, CX0 - 2, 88, 80, 5);
  r(x, 0xdff0fa, CX0 - 2, 88, 80, 1);
  roofs.push({ x: CX0 - 2, y: 87, w: 80 });
  for (let i = CX0 + 3; i < CX0 + 74; i += 6) r(x, darken(0xb9d4e6, 0.08), i, 96, 1, 62);
  r(x, 0x2b6a9a, CX0 + 6, 98, 40, 8);
  r(x, 0xffffff, CX0 + 9, 101, 22, 2);
  shade(x, 0x2a3350, CX0 + 52, 108, 14, 8);
  windows.push({ x: CX0 + 52, y: 108, w: 14, h: 8 });
  // 冷凍門（厚簾）
  r(x, 0x14161f, CX0 + 12, 126, 28, 34);
  for (let i = 0; i < 28; i += 4) r(x, 0x8fc4e0, CX0 + 12 + i, 126, 3, 34, 0.55);
  // 屋頂冷凝器風扇
  for (const fx of [CX0 + 10, CX0 + 32, CX0 + 54]) {
    shade(x, 0x8a93a8, fx, 80, 16, 8);
    r(x, 0x14161f, fx + 2, 81, 12, 5);
    fans.push({ x: fx + 8, y: 83 });
  }
  r(x, 0x3a3e4c, CX0 + 76, 100, 2, 60); // 排水管

  // 路燈
  for (const lx of [60, 200, 300, 392]) {
    r(x, 0x3a3e4c, lx, 132, 2, 28);
    r(x, 0x3a3e4c, lx - 5, 131, 8, 2);
    lamps.push({ x: lx - 4, y: 134 });
  }
  // 路旁小樹與告示
  for (const tx of [80, 312]) {
    r(x, 0x5a4020, tx, 156, 2, 8);
    r(x, 0x2f6a34, tx - 4, 146, 10, 10);
    r(x, 0x4a9a48, tx - 3, 146, 8, 3);
  }
  const t = toTexture(c);
  backdropCache = { texture: t, windows, lamps, roofs, fans, beacon: { x: OX0 + 34, y: 92 }, coldBuilding: { x0: CX0, x1: CX0 + 76 } };
  return backdropCache;
}

export { mix };
