// 電力場景的像素貼圖（程式生成，沿用商場舞台的 makeCanvas／r／color 與同一套人物）。
// 每個物件 3–4 階明暗（亮面、本色、暗面、輪廓），離屏 canvas → nearest 取樣貼圖，有快取。
import { Texture } from "pixi.js";
import { darken, lighten, makeCanvas, mix, r, toTexture, type Ctx } from "../../stage/sprites";

const cache = new Map<string, Texture>();
function cached(key: string, w: number, h: number, draw: (x: Ctx) => void): Texture {
  const hit = cache.get(key);
  if (hit) return hit;
  const { c, x } = makeCanvas(w, h);
  draw(x);
  const t = toTexture(c);
  cache.set(key, t);
  return t;
}

export const hash2 = (a: number, b: number): number => {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return ((h >>> 0) % 100000) / 100000;
};

/** 在 (cx,cy) 畫一個橢圓落影 */
function shadow(x: Ctx, cx: number, cy: number, rx: number, ry: number, a = 0.3): void {
  for (let j = -ry; j <= ry; j++) {
    const w = Math.round(rx * Math.sqrt(1 - (j / ry) ** 2));
    r(x, 0x000000, cx - w, cy + j, w * 2, 1, a);
  }
}

// ───────── 太陽能板（斜放、有支架、反光邊）；一個「組」畫成一列 4 片 ─────────
function drawPanel(x: Ctx, ox: number): void {
  shadow(x, ox + 8, 10, 7, 1, 0.28);
  r(x, 0x4b5563, ox + 3, 7, 1, 3); // 支架
  r(x, 0x4b5563, ox + 11, 7, 1, 3);
  r(x, 0x9ca3af, ox + 3, 7, 1, 1);
  for (let j = 0; j < 6; j++) {
    const x0 = ox + 3 - Math.floor(j / 2) + 1;
    const w = 10 + Math.floor(j / 2) * 2 - 1;
    const row = 0x24407a;
    r(x, row, x0, 1 + j, w, 1);
    for (let i = 0; i < w; i += 3) r(x, lighten(row, 0.18), x0 + i, 1 + j, 1, 1);
  }
  r(x, 0xd6dde8, ox + 4, 1, 9, 1); // 上緣亮邊
  r(x, 0x93a4ba, ox + 2, 6, 13, 1); // 下緣（受光厚度）
  r(x, 0x1c2b4e, ox + 2, 7, 13, 1);
  r(x, 0x5f87c9, ox + 5, 3, 2, 1);
  r(x, 0x5f87c9, ox + 9, 4, 2, 1);
}
export function panelTexture(): Texture {
  return cached("panel", 16, 12, (x) => drawPanel(x, 0));
}
export const PANEL_ROW_W = 64;
export function panelRowTexture(): Texture {
  return cached("panelRow", PANEL_ROW_W, 12, (x) => {
    for (let k = 0; k < 4; k++) drawPanel(x, k * 16 - 1);
  });
}
export function hutTexture(): Texture {
  return cached("hut", 30, 24, (x) => {
    shadow(x, 15, 22, 13, 2, 0.28);
    r(x, 0x3f4756, 2, 8, 26, 13);
    r(x, 0xd8dde6, 3, 9, 24, 11);
    r(x, 0xffffff, 3, 9, 24, 1);
    r(x, 0xa9b2bf, 3, 19, 24, 1);
    r(x, 0x2f6fa8, 1, 5, 28, 4); // 屋頂
    r(x, 0x4f94d6, 1, 5, 28, 1);
    r(x, 0x93c5fd, 5, 12, 7, 5); // 窗
    r(x, 0xdbeafe, 5, 12, 7, 1);
    r(x, 0x6b4f35, 17, 12, 5, 8); // 門
    r(x, 0xfacc15, 24, 11, 2, 2); // 燈
    r(x, 0x9ca3af, 21, 1, 1, 5); // 天線
    r(x, 0x9ca3af, 19, 2, 5, 1);
  });
}
export function crateTexture(k: number): Texture {
  return cached(`crate${k % 2}`, 12, 10, (x) => {
    shadow(x, 6, 9, 5, 1, 0.3);
    if (k % 2) {
      r(x, 0x374151, 2, 1, 7, 8); // 油桶
      r(x, 0x4b5563, 2, 1, 2, 8);
      r(x, 0x1f2937, 2, 4, 7, 1);
      r(x, 0xf59e0b, 2, 6, 7, 1);
    } else {
      r(x, 0x8a6a42, 1, 3, 10, 6);
      r(x, 0xb48a56, 1, 3, 10, 1);
      r(x, 0x5f4528, 1, 8, 10, 1);
      r(x, 0x5f4528, 5, 3, 1, 6);
    }
  });
}

// ───────── 風機：塔＋機艙；葉片 12 個旋轉影格 ─────────
export function towerTexture(): Texture {
  return cached("tower", 9, 40, (x) => {
    shadow(x, 4, 38, 4, 1, 0.3);
    for (let j = 6; j < 38; j++) {
      const w = 3 + Math.floor((j - 6) / 14);
      const x0 = 4 - Math.floor(w / 2);
      r(x, 0xe8edf3, x0, j, w, 1);
      r(x, 0xb4bfcc, x0 + w - 1, j, 1, 1); // 暗面
      r(x, 0xffffff, x0, j, 1, 1);
    }
    r(x, 0xcdd5df, 2, 37, 5, 1);
    // 機艙
    r(x, 0xdfe5ec, 1, 3, 7, 4);
    r(x, 0xffffff, 1, 3, 7, 1);
    r(x, 0xa3afbd, 1, 6, 7, 1);
    r(x, 0xf0a030, 6, 4, 2, 1); // 航空障礙燈位置
  });
}
export const BLADE_FRAMES = 12;
export function bladeTexture(i: number): Texture {
  const f = ((i % BLADE_FRAMES) + BLADE_FRAMES) % BLADE_FRAMES;
  return cached(`blade${f}`, 31, 31, (x) => {
    const c = 15;
    for (let b = 0; b < 3; b++) {
      const a = (f / BLADE_FRAMES) * (Math.PI * 2 / 3) + (b * Math.PI * 2) / 3 - Math.PI / 2;
      for (let s = 2; s <= 14; s++) {
        const px = Math.round(c + Math.cos(a) * s);
        const py = Math.round(c + Math.sin(a) * s);
        const thick = s < 6 ? 2 : 1;
        r(x, s < 7 ? 0xffffff : 0xf1f4f8, px, py, thick, thick);
        r(x, 0xa9b4c2, px + 1, py + 1, 1, 1, 0.8); // 葉片背光暗面
      }
    }
    r(x, 0xcbd3de, c - 1, c - 1, 3, 3);
    r(x, 0xf05a4a, c, c, 1, 1);
  });
}

// ───────── 蓄電貨櫃、變電所、電塔 ─────────
export function containerTexture(color = 0x3b82c4): Texture {
  return cached(`cont${color}`, 24, 14, (x) => {
    shadow(x, 12, 12, 11, 1, 0.3);
    r(x, darken(color, 0.55), 1, 3, 22, 9); // 輪廓
    r(x, color, 2, 4, 20, 7);
    r(x, lighten(color, 0.3), 2, 4, 20, 1);
    r(x, darken(color, 0.25), 2, 10, 20, 1);
    for (let i = 5; i < 21; i += 3) r(x, darken(color, 0.3), i, 5, 1, 5); // 波紋
    r(x, 0x9ca3af, 2, 2, 20, 1); // 屋頂空調
    r(x, 0xd1d5db, 4, 1, 5, 2);
    r(x, 0x374151, 15, 1, 5, 2);
    r(x, 0xe5e7eb, 2, 11, 20, 1, 0.5);
  });
}
export function substationTexture(): Texture {
  return cached("subst", 36, 28, (x) => {
    shadow(x, 18, 26, 16, 2, 0.28);
    r(x, 0x6b7280, 1, 12, 34, 14); // 圍牆內地面
    r(x, 0x9aa3af, 1, 12, 34, 1);
    // 變壓器
    for (const [bx, w] of [[4, 11], [20, 11]] as const) {
      r(x, 0x4b5563, bx, 15, w, 9);
      r(x, 0x6b7a8d, bx, 15, w, 2);
      r(x, 0x1f2937, bx, 23, w, 1);
      for (let i = 0; i < w - 2; i += 2) r(x, 0x8b97a6, bx + 1 + i, 18, 1, 5); // 散熱片
      for (let k = 0; k < 3; k++) {
        r(x, 0xf3f4f6, bx + 1 + k * 4, 11, 2, 4); // 礙子
        r(x, 0xcfd6dd, bx + 1 + k * 4, 11, 2, 1);
        r(x, 0xfacc15, bx + 1 + k * 4, 10, 2, 1);
      }
    }
    // 龍門架
    r(x, 0x9ca3af, 2, 2, 1, 10);
    r(x, 0x9ca3af, 33, 2, 1, 10);
    r(x, 0xb8c0cc, 2, 2, 32, 1);
    r(x, 0xb8c0cc, 2, 5, 32, 1);
    // 圍欄
    for (let i = 0; i < 36; i += 2) r(x, 0x4b5563, i, 24, 1, 3);
    r(x, 0x374151, 0, 25, 36, 1);
    r(x, 0xef4444, 15, 7, 6, 3); // 警告牌
    r(x, 0xfef08a, 16, 8, 4, 1);
  });
}
export function pylonTexture(): Texture {
  return cached("pylon", 18, 48, (x) => {
    shadow(x, 9, 46, 6, 1, 0.3);
    const steel = 0x6b7686;
    for (let j = 6; j < 46; j++) {
      const w = 2 + Math.floor((j - 6) / 5);
      const x0 = 9 - Math.floor(w / 2);
      r(x, steel, x0, j, 1, 1);
      r(x, steel, x0 + w - 1, j, 1, 1);
      if (j % 5 === 0) r(x, lighten(steel, 0.25), x0, j, w, 1); // 斜撐橫桿
      else if (j % 5 === 2) for (let k = 0; k < w; k += 2) r(x, darken(steel, 0.2), x0 + k, j, 1, 1);
    }
    r(x, 0x8a97a8, 1, 8, 16, 1); // 橫臂
    r(x, 0x8a97a8, 3, 15, 12, 1);
    r(x, 0xcfd6dd, 1, 9, 1, 2);
    r(x, 0xcfd6dd, 16, 9, 1, 2);
    r(x, 0xcfd6dd, 3, 16, 1, 2);
    r(x, 0xcfd6dd, 14, 16, 1, 2);
    r(x, 0xef4444, 8, 4, 2, 2);
  });
}
export function poleTexture(): Texture {
  return cached("pole", 8, 20, (x) => {
    shadow(x, 4, 18, 3, 1, 0.3);
    r(x, 0x5a3f28, 3, 3, 2, 16);
    r(x, 0x7a5a3a, 3, 3, 1, 16);
    r(x, 0x4a3320, 1, 4, 6, 1);
    r(x, 0xe5e7eb, 1, 3, 1, 1);
    r(x, 0xe5e7eb, 6, 3, 1, 1);
  });
}

// ───────── 水力、地熱、生質 ─────────
export function powerhouseTexture(): Texture {
  return cached("hydroHouse", 30, 22, (x) => {
    shadow(x, 15, 20, 14, 2, 0.28);
    r(x, 0x5a4a3d, 2, 8, 20, 11);
    r(x, 0x8c7a66, 2, 8, 20, 2);
    r(x, 0x3f342b, 2, 18, 20, 1);
    for (let i = 4; i < 20; i += 5) r(x, 0xfde68a, i, 12, 3, 3); // 窗
    r(x, 0xb45309, 1, 4, 22, 4); // 屋頂
    r(x, 0xd97706, 1, 4, 22, 1);
    r(x, 0x7c2d12, 3, 8, 18, 1);
    r(x, 0x6b7280, 24, 12, 4, 7); // 壓力管
    r(x, 0x9ca3af, 24, 12, 1, 7);
  });
}
export const WHEEL_FRAMES = 8;
export function wheelTexture(i: number): Texture {
  const f = ((i % WHEEL_FRAMES) + WHEEL_FRAMES) % WHEEL_FRAMES;
  return cached(`wheel${f}`, 14, 14, (x) => {
    const c = 7;
    for (let a = 0; a < 360; a += 10) r(x, 0x6b4f35, Math.round(c + Math.cos((a * Math.PI) / 180) * 6), Math.round(c + Math.sin((a * Math.PI) / 180) * 6), 1, 1);
    for (let b = 0; b < 4; b++) {
      const ang = (f / WHEEL_FRAMES) * (Math.PI / 2) + (b * Math.PI) / 2;
      for (let s = 1; s <= 6; s++) r(x, 0x8a6a48, Math.round(c + Math.cos(ang) * s), Math.round(c + Math.sin(ang) * s), 1, 1);
    }
    r(x, 0x3f2a18, c, c, 2, 2);
  });
}
export function coolingTowerTexture(): Texture {
  return cached("cooling", 22, 26, (x) => {
    shadow(x, 11, 24, 10, 2, 0.28);
    for (let j = 3; j < 24; j++) {
      const half = 7 + Math.round(Math.abs(j - 12) * 0.22);
      r(x, 0xcfd5dc, 11 - half, j, half * 2, 1);
      r(x, 0xf3f5f8, 11 - half, j, 3, 1);
      r(x, 0x8f9aa8, 11 + half - 4, j, 4, 1);
    }
    r(x, 0x5b6573, 4, 3, 14, 1);
    r(x, 0x6b7280, 2, 24, 18, 1);
  });
}
export function wellTexture(): Texture {
  return cached("well", 14, 14, (x) => {
    shadow(x, 7, 12, 6, 1, 0.3);
    r(x, 0x6b7280, 5, 2, 4, 10);
    r(x, 0xb45309, 3, 10, 8, 2);
    r(x, 0xf59e0b, 4, 1, 6, 2);
    r(x, 0x9ca3af, 5, 2, 1, 10);
  });
}
export function bioShedTexture(): Texture {
  return cached("bioShed", 34, 34, (x) => {
    shadow(x, 15, 32, 14, 2, 0.28);
    r(x, 0x7c4a2a, 2, 14, 22, 16);
    r(x, 0xa86a3c, 2, 14, 22, 2);
    for (let i = 4; i < 24; i += 4) r(x, 0x5a3319, i, 16, 1, 14);
    r(x, 0x374151, 5, 8, 16, 7);
    r(x, 0x4b5563, 5, 8, 16, 1);
    r(x, 0x1f2937, 9, 21, 8, 9);
    r(x, 0x6b7280, 26, 2, 5, 28); // 煙囪
    r(x, 0x9ca3af, 26, 2, 1, 28);
    r(x, 0xb45309, 26, 6, 5, 1);
    r(x, 0xb45309, 26, 12, 5, 1);
    r(x, 0x374151, 26, 2, 5, 1);
    // 木屑堆
    for (let j = 0; j < 5; j++) r(x, j % 2 ? 0xc59a5a : 0xb78a4a, 25 - j, 30 + Math.min(3, j), 5 + j * 2, 1);
  });
}

// ───────── 小鎮（用電大戶）：日間與亮燈兩張，亮燈疊在上面依 lamp 淡入 ─────────
export interface BuildingDef {
  w: number;
  h: number;
  wall: number;
  roof: number;
  kind: "house" | "apt" | "shop" | "factory" | "station";
}
export const TOWN: BuildingDef[] = [
  { w: 14, h: 13, wall: 0xd9c7a8, roof: 0xa8473a, kind: "house" },
  { w: 18, h: 30, wall: 0x9fb0c4, roof: 0x5a6b82, kind: "apt" },
  { w: 16, h: 16, wall: 0xe0d2b0, roof: 0x3f6b5a, kind: "shop" },
  { w: 30, h: 22, wall: 0xb8bec6, roof: 0x6b7280, kind: "factory" },
  { w: 14, h: 20, wall: 0xc9a5a5, roof: 0x7a4a4a, kind: "apt" },
  { w: 22, h: 12, wall: 0xcfd6e0, roof: 0x8a5a3a, kind: "station" },
];
function windows(x: Ctx, b: BuildingDef, lit: boolean): void {
  const cols = Math.max(1, Math.floor((b.w - 2) / 4));
  const rows = Math.max(1, Math.floor((b.h - 6) / 5));
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const wx = 2 + i * 4;
    const wy = 5 + j * 5;
    const on = hash2(i * 7 + b.w, j * 13 + b.h) < 0.72;
    if (lit) {
      if (on) {
        r(x, 0xffe08a, wx, wy, 2, 3);
        r(x, 0xfff3c4, wx, wy, 2, 1);
      }
    } else r(x, mix(b.wall, 0x3b4a63, 0.65), wx, wy, 2, 3);
  }
}
export function buildingTexture(i: number, lit: boolean): Texture {
  const b = TOWN[i % TOWN.length]!;
  return cached(`bld${i % TOWN.length}${lit ? "L" : "D"}`, b.w + 2, b.h + 4, (x) => {
    if (!lit) {
      shadow(x, Math.round(b.w / 2) + 3, b.h + 2, Math.round(b.w / 2), 1, 0.25);
      r(x, darken(b.wall, 0.45), 0, 4, b.w + 2, b.h);
      r(x, b.wall, 1, 5, b.w, b.h - 2);
      r(x, lighten(b.wall, 0.25), 1, 5, b.w, 1);
      r(x, darken(b.wall, 0.2), b.w - 2, 6, 2, b.h - 3);
      r(x, b.roof, 0, 2, b.w + 2, 3);
      r(x, lighten(b.roof, 0.25), 0, 2, b.w + 2, 1);
      if (b.kind === "factory") {
        r(x, 0x6b7280, b.w - 8, 0, 4, 4);
        r(x, 0x4b5563, b.w - 8, 0, 4, 1);
      }
      r(x, 0x4a3a2a, Math.round(b.w / 2) - 1, b.h + 1, 4, 3); // 入口
    }
    x.save();
    x.translate(1, 0);
    windows(x, b, lit);
    x.restore();
  });
}

// ───────── 植被、石頭、雲、鳥、卡車、煙 ─────────
export function treeTexture(kind: number): Texture {
  const k = ((kind % 3) + 3) % 3;
  return cached(`tree${k}`, 18, 26, (x) => {
    shadow(x, 9, 24, 7, 1, 0.3);
    r(x, 0x4a3320, 8, 17, 2, 7);
    if (k === 0) {
      // 杉（針葉）
      for (let j = 0; j < 4; j++) {
        const w = 5 + j * 3;
        r(x, 0x1f5a34, 9 - Math.floor(w / 2), 3 + j * 4, w, 4);
        r(x, 0x2c7a46, 9 - Math.floor(w / 2), 3 + j * 4, Math.floor(w / 2), 2);
        r(x, 0x174a2a, 9 - Math.floor(w / 2) + w - 2, 5 + j * 4, 2, 2);
      }
    } else {
      const c = k === 1 ? 0x3f8a3c : 0x6aa339;
      for (const [cx, cy, rr] of [[9, 9, 7], [5, 12, 4], [13, 12, 4]] as const) {
        for (let j = -rr; j <= rr; j++) {
          const w = Math.round(Math.sqrt(rr * rr - j * j));
          r(x, c, cx - w, cy + j, w * 2, 1);
        }
      }
      r(x, lighten(c, 0.3), 5, 4, 6, 2);
      r(x, lighten(c, 0.2), 4, 8, 3, 2);
      r(x, darken(c, 0.35), 10, 14, 6, 2);
      r(x, darken(c, 0.35), 4, 16, 5, 1);
    }
  });
}
export function bushTexture(): Texture {
  return cached("bush", 10, 7, (x) => {
    shadow(x, 5, 6, 4, 1, 0.25);
    r(x, 0x2f7a3a, 1, 2, 8, 4);
    r(x, 0x3f9a4a, 2, 1, 6, 2);
    r(x, 0x62b55a, 3, 1, 2, 1);
    r(x, 0x23602c, 2, 5, 7, 1);
    r(x, 0xf0a0c0, 6, 3, 1, 1);
  });
}
export function rockTexture(): Texture {
  return cached("rock", 10, 7, (x) => {
    shadow(x, 5, 6, 4, 1, 0.3);
    r(x, 0x6b7280, 1, 2, 8, 4);
    r(x, 0x9ca3af, 2, 1, 5, 2);
    r(x, 0xd1d5db, 3, 1, 2, 1);
    r(x, 0x4b5563, 6, 4, 3, 2);
  });
}
export function cloudTexture(kind: number): Texture {
  const k = kind % 3;
  const w = [34, 46, 26][k]!;
  return cached(`cloud${k}`, w, 14, (x) => {
    const bumps = k === 0 ? [[8, 8, 6], [17, 6, 7], [26, 8, 5]] : k === 1 ? [[9, 8, 7], [20, 6, 8], [32, 7, 7], [39, 9, 5]] : [[8, 8, 6], [18, 7, 6]];
    for (const [cx, cy, rr] of bumps as number[][]) {
      for (let j = -rr!; j <= rr!; j++) {
        const hw = Math.round(Math.sqrt(rr! * rr! - j * j));
        const jj = cy! + j;
        r(x, jj > cy! + 1 ? 0xc9d2e0 : 0xffffff, cx! - hw, jj, hw * 2, 1);
      }
    }
    r(x, 0xb4c0d2, 2, 11, w - 6, 2, 0.8);
  });
}
export function birdTexture(f: number): Texture {
  return cached(`bird${f % 2}`, 7, 4, (x) => {
    const c = 0x1f2433;
    if (f % 2) {
      r(x, c, 0, 2, 2, 1);
      r(x, c, 2, 1, 1, 1);
      r(x, c, 3, 2, 1, 1);
      r(x, c, 4, 1, 1, 1);
      r(x, c, 5, 2, 2, 1);
    } else {
      r(x, c, 0, 0, 2, 1);
      r(x, c, 2, 1, 2, 1);
      r(x, c, 4, 0, 2, 1);
      r(x, c, 3, 2, 1, 1);
    }
  });
}
export function puffTexture(tone: number): Texture {
  return cached(`puff${tone}`, 9, 9, (x) => {
    for (let j = -4; j <= 4; j++) {
      const w = Math.round(Math.sqrt(16 - j * j));
      r(x, tone, 4 - w, 4 + j, w * 2 + 1, 1, 0.9);
    }
    r(x, lighten(tone, 0.4), 3, 2, 3, 1, 0.9);
  });
}
export function truckTexture(f: number): Texture {
  return cached(`truck${f % 2}`, 26, 14, (x) => {
    shadow(x, 13, 13, 11, 1, 0.3);
    r(x, 0x374151, 2, 6, 14, 5); // 貨斗
    r(x, 0xf8fafc, 2, 3, 14, 5);
    r(x, 0xffffff, 2, 3, 14, 1);
    r(x, 0xcbd5e1, 2, 7, 14, 1);
    r(x, 0xf59e0b, 4, 5, 10, 1);
    r(x, 0xf8fafc, 16, 5, 8, 6); // 駕駛室
    r(x, 0x93c5fd, 19, 6, 4, 3);
    r(x, 0xdbeafe, 19, 6, 2, 1);
    r(x, 0xef4444, 23, 9, 1, 1);
    r(x, 0xfde047, 24, 8, 1, 1);
    for (const wx of [5, 19]) {
      r(x, 0x111827, wx, 9, 5, 4);
      r(x, 0x6b7280, wx + 1, 10 + (f % 2), 3, 2);
    }
  });
}
export function coneTexture(): Texture {
  return cached("cone", 5, 6, (x) => {
    r(x, 0xf97316, 2, 0, 1, 1);
    r(x, 0xf97316, 1, 1, 3, 3);
    r(x, 0xffffff, 1, 2, 3, 1);
    r(x, 0x374151, 0, 4, 5, 1);
  });
}
export function signTexture(): Texture {
  return cached("sign", 16, 14, (x) => {
    shadow(x, 8, 13, 6, 1, 0.3);
    r(x, 0x5a3f28, 3, 8, 1, 5);
    r(x, 0x5a3f28, 12, 8, 1, 5);
    r(x, 0x7c3f1d, 1, 1, 14, 8);
    r(x, 0xfbbf24, 2, 2, 12, 6);
    r(x, 0xfde68a, 2, 2, 12, 1);
    for (let i = 0; i < 4; i++) r(x, 0x7c3f1d, 4 + i * 2, 4, 1, 3);
  });
}

// ───────── 地面（整張背景烘成一張貼圖） ─────────
export interface GroundParams {
  w: number;
  h: number;
  horizon: number;
  /** 院區（碎石地）矩形 */
  yard: { x: number; y: number; w: number; h: number };
  seed: number;
  season: number; // 0 冬 1 春 2 夏 3 秋
  night?: boolean;
}
const GRASS: Record<number, number[]> = {
  0: [0x7a8a6a, 0x6d7d60, 0x8a9a7a],
  1: [0x6fae4e, 0x5f9c44, 0x82c05c],
  2: [0x4f9a3f, 0x428836, 0x5fae4a],
  3: [0x8a9a3f, 0x7a8a36, 0xa0a850],
};
/** 烘一張背景：天空漸層以外的所有靜態地形（遠山三層、草地紋理、院區碎石、道路、田埂） */
export function groundTexture(p: GroundParams): Texture {
  const key = `ground${p.w}x${p.h}:${p.horizon}:${p.yard.x},${p.yard.y},${p.yard.w},${p.yard.h}:${p.seed}:${p.season}`;
  return cached(key, p.w, p.h, (x) => {
    const g = GRASS[p.season] ?? GRASS[2]!;
    const snow = p.season === 0;
    // 遠山三層（遠→近，顏色漸暖、輪廓用多重正弦）
    const layers: [number, number, number, number][] = [
      [0x7d8fb0, p.horizon - 22, 14, 0.035],
      [0x5f7f8f, p.horizon - 12, 10, 0.055],
      [0x4f7a58, p.horizon - 4, 7, 0.08],
    ];
    layers.forEach(([col, base, amp, fr], li) => {
      for (let i = 0; i < p.w; i++) {
        const hgt = base - Math.round(amp * (0.5 + 0.5 * Math.sin(i * fr + p.seed + li * 2) * 0.7 + 0.3 * Math.sin(i * fr * 2.3 + li)));
        for (let j = hgt; j < p.horizon + 2; j++) {
          const tone = j - hgt < 2 ? lighten(col, 0.22) : hash2(i + li * 31, j) < 0.1 ? darken(col, 0.1) : col;
          r(x, tone, i, j, 1, 1);
        }
        if (li === 0 && (snow || (hgt < base - amp + 5))) r(x, 0xf3f6fb, i, hgt, 1, 2);
      }
    });
    // 草地
    for (let j = p.horizon; j < p.h; j++) {
      for (let i = 0; i < p.w; i++) {
        const n = hash2(i, j + p.seed * 7);
        let col = g[0]!;
        if (n < 0.18) col = g[1]!;
        else if (n > 0.9) col = g[2]!;
        if ((i + j) % 5 === 0 && n > 0.5) col = mix(col, g[1]!, 0.5);
        if (j < p.horizon + 3) col = darken(col, 0.12 - (j - p.horizon) * 0.03); // 遠處略暗
        r(x, snow ? mix(col, 0xe8eef5, 0.6) : col, i, j, 1, 1);
        if (!snow && n > 0.985) r(x, i % 2 ? 0xfde68a : 0xf9a8d4, i, j, 1, 1); // 小花
        if (n < 0.012) r(x, darken(g[0]!, 0.3), i, j - 1, 1, 2); // 草叢
      }
    }
    // 道路（前景），中央虛線
    const roadY = p.h - 20;
    for (let j = roadY; j < roadY + 11; j++) for (let i = 0; i < p.w; i++) {
      const n = hash2(i * 3, j);
      r(x, n < 0.1 ? 0x4b5260 : j === roadY ? 0x6b7280 : 0x59606e, i, j, 1, 1);
    }
    for (let i = 0; i < p.w; i += 10) r(x, 0xe5e7eb, i, roadY + 5, 5, 1);
    r(x, 0x8a93a2, 0, roadY - 1, p.w, 1);
    r(x, 0x3b4252, 0, roadY + 11, p.w, 1);
    // 院區碎石地
    const y = p.yard;
    for (let j = y.y; j < y.y + y.h; j++) for (let i = y.x; i < y.x + y.w; i++) {
      const n = hash2(i + 91, j + 17);
      r(x, n < 0.15 ? 0x8a8576 : n > 0.9 ? 0xc8c2ae : 0xa9a28e, i, j, 1, 1);
    }
    r(x, 0xd6d0bc, y.x, y.y, y.w, 1);
    r(x, 0x6f6a5a, y.x, y.y + y.h - 1, y.w, 1);
    // 圍籬（四邊，前緣畫柱子、後緣只畫橫桿）
    for (let i = y.x; i < y.x + y.w; i += 4) {
      r(x, 0x9ca3af, i, y.y - 3, 1, 4);
      r(x, 0x9ca3af, i, y.y + y.h - 3, 1, 4);
    }
    r(x, 0xcbd5e1, y.x, y.y - 2, y.w, 1);
    r(x, 0xcbd5e1, y.x, y.y + y.h - 2, y.w, 1);
    // 通往道路的便道
    for (let j = y.y + y.h; j < roadY; j++) for (let i = y.x + 14; i < y.x + 28; i++) r(x, hash2(i, j) < 0.2 ? 0x8a8576 : 0xa59e88, i, j, 1, 1);
  });
}
