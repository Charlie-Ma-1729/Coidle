// 剖面場景的周邊街景（Pixi 像素畫布）：天空與遠景樓群、左右鄰屋與行道樹、每排店面前的人行道和馬路、路上的車。
// 畫得比房間範圍大一圈（PAD），不論手機直向、橫向或寬螢幕，畫面四周都是街道而不是空白草地。
import { r, type Ctx } from "../../stage/sprites";
import { darken, lighten } from "../../stage/color";
import type { Plan } from "./rooms";

export const PAD = 420;
const GRASS = 0x5f9a4e;
const hash = (n: number): number => Math.abs(Math.sin(n * 127.1) * 43758.5453) % 1;
export const rowsOf = (plan: Plan): number[] => [...new Set(plan.rooms.map((q) => q.y + q.h - 22))];

const tree = (x: Ctx, px: number, foot: number, seed: number) => {
  const leaf = [0x3f7a34, 0x4a8a3c, 0x356a2e, 0x5a9a44][seed % 4]!;
  r(x, 0x000000, px - 8, foot - 1, 16, 3, 0.2);
  r(x, 0x6a4a30, px - 1, foot - 12, 3, 12);
  r(x, leaf, px - 8, foot - 24, 17, 12);
  r(x, leaf, px - 5, foot - 29, 11, 6);
  r(x, lighten(leaf, 0.18), px - 5, foot - 27, 5, 3);
  r(x, darken(leaf, 0.2), px - 8, foot - 14, 17, 2);
};
const house = (x: Ctx, px: number, foot: number, seed: number) => {
  const wall = [0xd8c8a8, 0xb8c4d0, 0xc8a890, 0xa8b89a, 0xd0b0b8][seed % 5]!;
  const roof = [0x7a3a30, 0x3a4a6a, 0x4a4a4a, 0x2f5a44][(seed >> 2) % 4]!;
  const w = 36 + (seed % 3) * 10;
  const h = 34 + (seed % 4) * 9;
  r(x, 0x000000, px + 2, foot - 1, w, 4, 0.18);
  r(x, wall, px, foot - h, w, h);
  r(x, darken(wall, 0.2), px + w - 4, foot - h, 4, h);
  for (let k = 0; k < 6; k++) r(x, roof, px - 3 + k * 2, foot - h - 2 - k * 2, w + 6 - k * 4, 3);
  for (let j = 0; j < Math.floor((h - 16) / 14) + 1; j++)
    for (let i = 0; i < Math.floor((w - 8) / 14); i++) {
      r(x, 0x3a4660, px + 5 + i * 14, foot - h + 6 + j * 14, 8, 8);
      r(x, 0x9ad8ff, px + 6 + i * 14, foot - h + 7 + j * 14, 3, 3, 0.7);
    }
  r(x, darken(roof, 0.2), px + w / 2 - 4, foot - 13, 9, 13);
};

/** 靜態底圖；回傳的座標原點是 (-PAD, -PAD) */
export function paintStreet(x: Ctx, plan: Plan): void {
  const W = plan.W + PAD * 2;
  const H = plan.H + PAD * 2;
  const o = PAD; // plan 座標 → 畫布座標
  r(x, GRASS, 0, 0, W, H);
  for (let k = 0; k < 2600; k++) r(x, k % 2 ? 0x6aa85a : 0x548a48, Math.floor(hash(k) * W), Math.floor(hash(k + 7000) * H), 2, 2);
  // 天空：由深到淺，接遠景樓群
  const horizon = o + 48;
  [0x5f8fd0, 0x74a4dc, 0x8cb9e6, 0xa8cfee, 0xc4e0f4].forEach((c, i) => r(x, c, 0, i === 0 ? 0 : horizon - 190 + i * 30, W, i === 0 ? Math.max(0, horizon - 160) : 30));
  r(x, 0xd8ecf8, 0, horizon - 40, W, 40);
  for (let layer = 0; layer < 2; layer++) {
    for (let px = layer * 17, k = 0; px < W; k++) {
      const w = 26 + Math.floor(hash(k + layer * 90) * 30);
      const h = (layer ? 20 : 44) + Math.floor(hash(k * 3 + layer) * (layer ? 34 : 62));
      const col = layer ? 0x7f93b4 : 0xa3b6d2;
      r(x, col, px, horizon - h, w, h);
      r(x, lighten(col, 0.2), px, horizon - h, w, 2);
      for (let j = 0; j * 9 < h - 10; j++) for (let i = 0; i * 7 < w - 6; i++) r(x, darken(col, 0.18), px + 3 + i * 7, horizon - h + 6 + j * 9, 3, 4);
      if (k % 5 === 2) r(x, col, px + w / 2, horizon - h - 12, 1, 12);
      px += w + (layer ? 6 : 2);
    }
  }
  r(x, 0x8a8578, 0, horizon - 4, W, 4);
  const left = o - 8;
  const right = o + plan.W + 8;
  rowsOf(plan).forEach((fy, row) => {
    const g = o + fy;
    // 人行道、路緣、馬路
    r(x, 0xbdb4a4, 0, g + 14, W, 14);
    for (let k = 0; k < W; k += 16) r(x, 0xa89e8c, k, g + 14, 1, 14);
    r(x, 0xd8d2c4, 0, g + 28, W, 2);
    r(x, 0x474b56, 0, g + 30, W, 18);
    for (let k = 4; k < W; k += 26) r(x, 0xd8d0a0, k, g + 39, 13, 1);
    r(x, 0x6a6e78, 0, g + 48, W, 2);
    // 左右鄰屋與行道樹
    for (let px = left - 52, k = 0; px > -60; px -= 62, k++) {
      if (k % 3 === 2) tree(x, px + 20, g + 14, k + row);
      else house(x, px, g + 12, k * 7 + row * 3 + 1);
    }
    for (let px = right + 10, k = 0; px < W; px += 62, k++) {
      if (k % 3 === 1) tree(x, px + 20, g + 14, k + row + 1);
      else house(x, px, g + 12, k * 5 + row * 11 + 2);
    }
    tree(x, left, g + 14, row);
    tree(x, right, g + 14, row + 2);
    // 路燈桿
    for (const px of [left + 12, right - 12]) {
      r(x, 0x3a3f4a, px, g - 26, 2, 52);
      r(x, 0x3a3f4a, px - 3, g - 28, 8, 3);
    }
  });
}

type Fill = (px: number, py: number, w: number, h: number, col: number, alpha?: number) => void;

/** 會動的部分：雲、路上的車；座標是 plan 座標 */
export function animateStreet(put: Fill, plan: Plan, t: number): void {
  const span = plan.W + PAD * 2;
  for (let k = 0; k < 6; k++) {
    const px = ((t * (3 + (k % 3)) + k * 217) % span) - PAD;
    const py = -76 - (k % 3) * 34;
    put(px, py, 34, 8, 0xffffff, 0.8);
    put(px + 7, py - 6, 18, 6, 0xffffff, 0.8);
  }
  rowsOf(plan).forEach((fy, row) => {
    for (let k = 0; k < 3; k++) {
      const dir = (k + row) % 2 ? -1 : 1;
      const run = (t * (26 + ((k * 13 + row * 7) % 18)) + k * 233 + row * 131) % span;
      const px = Math.round((dir > 0 ? run : span - run) - PAD);
      const py = fy + (dir > 0 ? 36 : 29);
      const body = [0xd9534f, 0x4f8fe3, 0xf2efe6, 0xf0c040, 0x52b788][(k + row * 2) % 5]!;
      put(px, py + 3, 22, 7, body);
      put(px + 5, py - 1, 11, 5, body);
      put(px + 7, py, 8, 3, 0x9ad8ff);
      put(px + 3, py + 9, 4, 3, 0x14141c);
      put(px + 15, py + 9, 4, 3, 0x14141c);
      put(dir > 0 ? px + 21 : px, py + 5, 1, 2, 0xfff6c0);
    }
  });
}

/** 夜裡亮起的燈：路燈光暈與遠景窗戶 */
export function nightLights(put: Fill, plan: Plan, lamp: number): void {
  if (lamp <= 0.05) return;
  for (let k = 0; k < 90; k++) put(-PAD + Math.floor(hash(k + 11) * (plan.W + PAD * 2)), 44 - Math.floor(hash(k + 500) * 56), 3, 4, 0xffe9a0, 0.8 * lamp);
  for (const fy of rowsOf(plan))
    for (const px of [4, plan.W - 4]) {
      put(px - 3, fy - 28, 8, 4, 0xfff2c0, lamp);
      put(px - 12, fy + 14, 26, 12, 0xffd890, 0.14 * lamp);
    }
}
