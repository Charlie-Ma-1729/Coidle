// 房間剖面的像素場景（Pixi）：底圖用像素畫布畫一次，員工與客人用商場同一套小人走動，蒸氣、燈號、輸送帶每幀畫。
// 點擊由 DOM 熱區處理（CutawayView.tsx）。和藝人事務所同一套畫法。
import "pixi.js/unsafe-eval";
import { Application, Container, Graphics, Sprite, Texture } from "pixi.js";
import { retireApp, lifeBegin, lifeEnd } from "../../ui/pixiLife";
import { darken, lighten } from "../../stage/color";
import { getPersonTexture, makeCanvas, r, toTexture, type Ctx } from "../../stage/sprites";
import { dayTint, lampLevel } from "../../stage/lighting";
import { PAD, animateStreet, nightLights, paintStreet } from "./street";
import { type Plan, type Room, type Theme } from "./rooms";
import type { LiveFrame } from "../keiba/venueRace";

export interface View {
  scale: number;
  x: number;
  y: number;
}
export interface SceneInput {
  plan: Plan;
  minute: number;
  sign: number;
  /** 競馬：跑道間畫的是自家場地現在這一場 */
  race?: { frame: () => LiveFrame | null; workout: boolean };
}

const WALL: Record<Theme, number> = { teller: 0x6a5f4a, vault: 0x3a3f4a, cards: 0x4a4670, insurance: 0x3f6070, loan: 0x5a4438, broker: 0x1f2c3c, classroom: 0x54684a, dispatch: 0x5a4f40, kitchen: 0x6a6f7a, lab: 0x2f4a5a, shelf: 0x54604a, diner: 0x6a4436, office: 0x3f4466, boss: 0x3d3a46, drugstore: 0x4a6a5a, clinic: 0x7a8a9a, depot: 0x55504a, market: 0x26304f, fulfil: 0x4a4f62, locker: 0x445066, pay: 0x5a4a62, server: 0x1f2a40, track: 0x6f93c8, stand: 0x3a4266, stable: 0x6a4a34, pasture: 0x7fb0d8, foodcourt: 0x6a3a30, parking: 0x2f4a5a };
const FLOOR: Record<Theme, number> = { teller: 0xc8b890, vault: 0x6a707c, cards: 0x80809a, insurance: 0x8a9aa0, loan: 0x8a5a38, broker: 0x404a5a, classroom: 0xa9854f, dispatch: 0x7a7266, kitchen: 0x9aa0aa, lab: 0x8a96a0, shelf: 0xb09a6a, diner: 0x8a5a38, office: 0x5a5a72, boss: 0x5b4636, drugstore: 0xc0c4b8, clinic: 0xbcc4cc, depot: 0x6a6258, market: 0x3a4054, fulfil: 0x6a6a70, locker: 0x70747e, pay: 0x8a7a6a, server: 0x2a3248, track: 0xa97c50, stand: 0x8a8f9e, stable: 0xc9a86a, pasture: 0x5f9a48, foodcourt: 0x8a8f9e, parking: 0x4a4f5a };
const GOODS = [0xd9534f, 0x4f8fe3, 0x52b788, 0xf0c040, 0xe05fa2, 0x8a5ff0];

const box = (x: Ctx, px: number, py: number, w: number, h: number, col: number) => {
  r(x, col, px, py, w, h);
  r(x, lighten(col, 0.25), px, py, w, 1);
  r(x, darken(col, 0.3), px, py + h - 1, w, 1);
};
const shelves = (x: Ctx, px: number, floorY: number, cols: number, rows: number, seed: number) => {
  box(x, px, floorY - rows * 14 - 2, cols * 6 + 4, rows * 14 + 2, 0x8a6a4a);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) r(x, GOODS[(i * 3 + j + seed) % GOODS.length]!, px + 2 + i * 6, floorY - (j + 1) * 14 + 4 + (i % 2), 4, 9 - (i % 2));
};

const COATS = [0x8a4a2a, 0x3a2a26, 0xa86a3a, 0x8f8f9a, 0x5a3020];
type Put = (px: number, py: number, w: number, h: number, col: number) => void;
/** 側面的小馬（頭朝右），foot 是蹄的高度；gait 是腿的擺動相位（0＝站著） */
const horse = (put: Put, px: number, foot: number, coat: number, gait = 0) => {
  [2, 5, 13, 16].forEach((dx, i) => put(px + dx + (gait ? Math.round(Math.sin(gait + i * 1.8) * 2) : 0), foot - 6, 2, 6, darken(coat, 0.25)));
  put(px + 1, foot - 13, 18, 7, coat);
  put(px - 2, foot - 12, 3, 8, darken(coat, 0.45));
  put(px + 16, foot - 18, 5, 8, coat);
  put(px + 19, foot - 19, 7, 5, coat);
  put(px + 16, foot - 19, 2, 8, darken(coat, 0.45));
  put(px + 23, foot - 18, 1, 1, 0x101018);
};
const onCanvas = (x: Ctx): Put => (px, py, w, h, col) => r(x, col, px, py, w, h);

/** 每種房間的擺設；座標以地板（fy）與房間左緣（rx）為準 */
const PROPS: Record<Theme, (x: Ctx, rx: number, fy: number, n: number) => void> = {
  teller: (x, rx, fy, n) => {
    box(x, rx + 40, fy - 70, 48, 11, 0x2a2347);
    for (let i = 0; i < 5; i++) r(x, 0xe0c060, rx + 45 + i * 8, fy - 67, 5, 5);
    box(x, rx + 8, fy - 22, 112, 22, 0x9a7a4a);
    r(x, 0xf2efe6, rx + 6, fy - 24, 116, 3);
    for (let i = 0; i < Math.min(4, n + 1); i++) {
      r(x, 0xbfe6f2, rx + 14 + i * 28, fy - 46, 20, 22, 0.35);
      r(x, 0xd8dce4, rx + 14 + i * 28, fy - 46, 20, 1);
    }
  },
  vault: (x, rx, fy) => {
    box(x, rx + 62, fy - 64, 58, 64, 0x8a909c);
    for (let a = 0; a < 16; a++) {
      const px = Math.round(rx + 91 + Math.cos((a / 16) * Math.PI * 2) * 20);
      const py = Math.round(fy - 32 + Math.sin((a / 16) * Math.PI * 2) * 20);
      box(x, px - 2, py - 2, 5, 5, 0x4a505c);
    }
    r(x, 0x4a505c, rx + 82, fy - 33, 19, 3);
    r(x, 0x4a505c, rx + 90, fy - 41, 3, 19);
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4 - j; i++) box(x, rx + 8 + i * 12 + j * 6, fy - 8 - j * 7, 11, 6, 0xf0c040);
  },
  cards: (x, rx, fy, n) => {
    box(x, rx + 8, fy - 16, 80, 16, 0x6a6f7a);
    r(x, 0x20202c, rx + 12, fy - 12, 72, 3);
    for (let k = 0; k < Math.max(1, Math.min(3, n)); k++) {
      box(x, rx + 14 + k * 26, fy - 48, 20, 24, 0xd8dce4);
      r(x, 0x4fe3ff, rx + 17 + k * 26, fy - 44, 14, 8, 0.8);
    }
    box(x, rx + 94, fy - 60, 28, 18, 0xe0c060);
    r(x, 0x2a2347, rx + 94, fy - 55, 28, 4);
    r(x, 0xfffdf4, rx + 98, fy - 47, 12, 2);
  },
  insurance: (x, rx, fy) => {
    // 保護傘招牌
    for (let i = 0; i < 9; i++) r(x, i % 2 ? 0xd9534f : 0xf2efe6, rx + 24 - i * 2 + 8, fy - 64 + i * 2, 4 + i * 4, 2);
    r(x, 0xd8dce4, rx + 33, fy - 46, 2, 18);
    r(x, 0xd8dce4, rx + 29, fy - 28, 6, 2);
    for (let k = 0; k < 2; k++) {
      box(x, rx + 62 + k * 32, fy - 52, 26, 52, 0x7a808c);
      for (let j = 0; j < 4; j++) r(x, 0x3a3f4a, rx + 70 + k * 32, fy - 44 + j * 12, 10, 2);
    }
    box(x, rx + 10, fy - 14, 42, 4, 0x8a5a32);
    r(x, 0xfffdf4, rx + 18, fy - 17, 12, 3);
  },
  loan: (x, rx, fy) => {
    box(x, rx + 8, fy - 66, 46, 32, 0xf2efe6);
    for (let i = 0; i < 8; i++) r(x, 0x2fa36b, rx + 12 + i * 5, fy - 40 - i * 3, 4, 3);
    box(x, rx + 30, fy - 18, 66, 18, 0x6a4020);
    r(x, 0xa9774a, rx + 28, fy - 20, 70, 3);
    r(x, 0xfffdf4, rx + 42, fy - 24, 14, 4);
    box(x, rx + 68, fy - 28, 12, 8, 0x2fa36b);
    box(x, rx + 100, fy - 40, 22, 40, 0x5a606c);
    r(x, 0xf0c040, rx + 108, fy - 24, 6, 6);
  },
  broker: (x, rx, fy) => {
    box(x, rx + 8, fy - 68, 112, 46, 0x0e1428);
    for (let i = 0; i < 17; i++) {
      const up = (i * 7) % 3 !== 0;
      const y = fy - 34 - ((i * 13) % 24);
      r(x, up ? 0x6fdc8c : 0xff6b6b, rx + 14 + i * 6, y, 3, 8);
      r(x, up ? 0x6fdc8c : 0xff6b6b, rx + 15 + i * 6, y - 3, 1, 14);
    }
    box(x, rx + 14, fy - 14, 100, 4, 0x3a3f52);
    for (let k = 0; k < 3; k++) {
      r(x, 0x20202c, rx + 24 + k * 32, fy - 24, 14, 10);
      r(x, 0x4fe3ff, rx + 26 + k * 32, fy - 22, 10, 6, 0.8);
    }
  },
  classroom: (x, rx, fy, n) => {
    box(x, rx + 24, fy - 68, 80, 30, 0x2f5a44);
    for (let i = 0; i < 4; i++) r(x, 0xfffdf4, rx + 30, fy - 62 + i * 6, 26 + ((i * 17) % 40), 1);
    const desks = Math.max(1, Math.min(8, n * 2));
    for (let i = 0; i < desks; i++) {
      const px = rx + 14 + (i % 4) * 28;
      const py = fy - (i < 4 ? 14 : 2);
      box(x, px, py, 18, 3, 0xc9a86a);
      r(x, 0x6a4a30, px + 2, py + 3, 2, 7);
      r(x, 0x6a4a30, px + 14, py + 3, 2, 7);
    }
  },
  dispatch: (x, rx, fy, n) => {
    box(x, rx + 8, fy - 66, 54, 34, 0xc9a86a);
    for (let i = 0; i < 9; i++) r(x, i < n ? 0xfffdf4 : 0xb8985a, rx + 13 + (i % 3) * 16, fy - 62 + Math.floor(i / 3) * 10, 12, 7);
    for (let i = 0; i < 3; i++) box(x, rx + 74 + i * 17, fy - 56, 15, 56, 0x8a909c);
    box(x, rx + 14, fy - 12, 44, 5, 0x4f6a9a);
    r(x, 0x6a6f7a, rx + 16, fy - 7, 3, 7);
    r(x, 0x6a6f7a, rx + 53, fy - 7, 3, 7);
  },
  kitchen: (x, rx, fy) => {
    box(x, rx + 10, fy - 52, 50, 12, 0xc8ccd4);
    r(x, 0x6a6f7a, rx + 26, fy - 66, 14, 14);
    box(x, rx + 8, fy - 18, 56, 18, 0xb8bcc6);
    for (let i = 0; i < 3; i++) box(x, rx + 13 + i * 17, fy - 26, 12, 8, 0x4a4a55);
    box(x, rx + 74, fy - 40, 22, 40, 0xd8dce4);
    r(x, 0x6a6f7a, rx + 77, fy - 34, 2, 10);
    box(x, rx + 100, fy - 12, 22, 12, 0x9a6a3a);
  },
  lab: (x, rx, fy, n) => {
    box(x, rx + 8, fy - 16, 70, 4, 0xd8dce4);
    r(x, 0x6a6f7a, rx + 12, fy - 12, 3, 12);
    r(x, 0x6a6f7a, rx + 70, fy - 12, 3, 12);
    for (let i = 0; i < 5; i++) {
      r(x, 0xbfe6f2, rx + 14 + i * 13, fy - 28, 6, 12, 0.6);
      r(x, GOODS[i % GOODS.length]!, rx + 14 + i * 13, fy - 22, 6, 6);
    }
    box(x, rx + 86, fy - 44, 34, 30, 0x20283c);
    for (let i = 0; i < Math.min(6, n); i++) r(x, 0x8bff6f, rx + 90 + (i % 3) * 9, fy - 40 + Math.floor(i / 3) * 9, 5, 5);
  },
  shelf: (x, rx, fy, n) => {
    for (let k = 0; k < Math.max(1, Math.min(3, n)); k++) shelves(x, rx + 8 + k * 38, fy, 5, 3, k);
  },
  diner: (x, rx, fy, n) => {
    for (let i = 0; i < 9; i++) box(x, rx + 8 + i * 9, fy - 58, 8, 9, i % 2 ? 0xd9534f : 0xf2efe6);
    box(x, rx + 8, fy - 20, 60, 20, 0x9a5a34);
    r(x, 0xd9a86a, rx + 6, fy - 22, 64, 3);
    for (let i = 0; i < Math.max(1, Math.min(2, n)); i++) {
      box(x, rx + 78 + i * 24, fy - 11, 18, 3, 0xa9774a);
      r(x, 0x6a4020, rx + 86 + i * 24, fy - 8, 2, 8);
    }
    box(x, rx + 80, fy - 46, 34, 18, 0x3a2a20);
    for (let i = 0; i < 3; i++) r(x, 0xfffdf4, rx + 84, fy - 42 + i * 5, 20 + i * 2, 1);
  },
  office: (x, rx, fy) => {
    box(x, rx + 8, fy - 58, 52, 28, 0xf2efe6);
    for (let i = 0; i < 7; i++) r(x, i % 3 ? 0x4f8fe3 : 0xd9534f, rx + 12 + i * 6, fy - 34 - ((i * 7) % 20), 4, ((i * 7) % 20) + 1);
    for (let k = 0; k < 2; k++) {
      box(x, rx + 66 + k * 30, fy - 14, 24, 4, 0x8a5a32);
      r(x, 0x20202c, rx + 72 + k * 30, fy - 26, 13, 10);
      r(x, 0x4fe3ff, rx + 74 + k * 30, fy - 24, 9, 6, 0.8);
      r(x, 0x6a4020, rx + 68 + k * 30, fy - 10, 3, 10);
    }
  },
  boss: (x, rx, fy) => {
    r(x, 0x6f93c8, rx + 8, fy - 62, 46, 32);
    for (let k = 0; k < 6; k++) r(x, 0x2a3050, rx + 10 + k * 7, fy - 38 - ((k * 5) % 13), 6, 8 + ((k * 5) % 13));
    r(x, 0xd9d9e6, rx + 30, fy - 62, 2, 32);
    box(x, rx + 84, fy - 56, 36, 56, 0x6a4a30);
    for (let k = 0; k < 3; k++) for (let j = 0; j < 7; j++) r(x, GOODS[(j + k) % 4]!, rx + 88 + j * 4, fy - 52 + k * 16, 3, 10);
    box(x, rx + 16, fy - 14, 50, 4, 0x8a5a32);
    r(x, 0x20202c, rx + 30, fy - 28, 20, 13);
    r(x, 0x4fe3ff, rx + 32, fy - 26, 16, 9, 0.8);
    r(x, 0x6a4020, rx + 18, fy - 10, 6, 10);
    r(x, 0x6a4020, rx + 58, fy - 10, 6, 10);
  },
  drugstore: (x, rx, fy, n) => {
    box(x, rx + 46, fy - 68, 36, 12, 0xf2efe6);
    r(x, 0x2fa36b, rx + 61, fy - 66, 5, 8);
    r(x, 0x2fa36b, rx + 58, fy - 64, 11, 4);
    for (let k = 0; k < Math.max(1, Math.min(2, n)); k++) shelves(x, rx + 8 + k * 36, fy, 5, 3, k + 2);
    box(x, rx + 92, fy - 20, 30, 20, 0xd8dce4);
    r(x, 0x20202c, rx + 100, fy - 28, 10, 8);
  },
  clinic: (x, rx, fy) => {
    box(x, rx + 8, fy - 18, 44, 8, 0xf2f6fa);
    r(x, 0x8ab8d8, rx + 8, fy - 24, 12, 6);
    r(x, 0x6a6f7a, rx + 11, fy - 10, 3, 10);
    r(x, 0x6a6f7a, rx + 46, fy - 10, 3, 10);
    box(x, rx + 60, fy - 62, 24, 22, 0x20283c);
    for (let i = 0; i < 18; i += 2) r(x, 0x8bff6f, rx + 63 + i, fy - 51 - (i === 8 ? 6 : i === 10 ? -3 : 0), 2, 1);
    box(x, rx + 94, fy - 44, 28, 44, 0xf2f6fa);
    r(x, 0xd9534f, rx + 106, fy - 38, 4, 10);
    r(x, 0xd9534f, rx + 103, fy - 35, 10, 4);
  },
  depot: (x, rx, fy, n) => {
    const boxes = Math.max(2, Math.min(12, n * 4));
    for (let i = 0; i < boxes; i++) box(x, rx + 8 + (i % 4) * 17, fy - 14 - Math.floor(i / 4) * 14, 16, 13, 0xc8964f);
    box(x, rx + 84, fy - 50, 36, 50, 0x8a909c);
    for (let y = 4; y < 46; y += 6) r(x, 0x6a707c, rx + 86, fy - 50 + y, 32, 2);
  },
  track: (x, rx, fy) => {
    for (let i = 0; i < 6; i++) r(x, 0x4a7a3a, rx + 4 + i * 20, fy - 36 - ((i * 7) % 9), 22, 36 + ((i * 7) % 9));
    r(x, 0x5a9a44, rx, fy - 24, 128, 24);
    for (let k = 4; k < 128; k += 12) r(x, 0xf2efe6, rx + k, fy - 22, 2, 8);
    r(x, 0xf2efe6, rx, fy - 22, 128, 2);
    for (const px of [14, 110]) {
      r(x, 0x8a909c, rx + px, fy - 70, 2, 48);
      box(x, rx + px - 5, fy - 74, 12, 5, 0xf2efe6);
    }
    r(x, 0xf2efe6, rx + 98, fy - 34, 2, 30);
    box(x, rx + 94, fy - 44, 10, 10, 0xd9534f);
  },
  stand: (x, rx, fy, n) => {
    box(x, rx + 6, fy - 66, 116, 6, 0x9a3a44);
    for (let i = 0; i < 4; i++) r(x, 0x8a909c, rx + 10 + i * 36, fy - 60, 2, 58);
    const fill = Math.min(14, 4 + n);
    for (let row = 0; row < 3; row++) {
      const y = fy - 42 + row * 16;
      box(x, rx + 8, y, 112, 5, 0xaab0c0);
      for (let i = 0; i < fill; i++) {
        const px = rx + 12 + ((i * 29 + row * 13) % 102);
        r(x, GOODS[(i + row) % GOODS.length]!, px, y - 6, 5, 6);
        r(x, 0xf0c8a0, px + 1, y - 10, 3, 4);
      }
    }
  },
  stable: (x, rx, fy, n) => {
    for (let k = 0; k < 3; k++) {
      const px = rx + 6 + k * 40;
      box(x, px, fy - 52, 36, 52, 0x9a7a54);
      r(x, 0x2a1c14, px + 5, fy - 40, 26, 40);
      if (k < n) {
        const coat = COATS[(k * 2) % COATS.length]!;
        r(x, coat, px + 12, fy - 32, 11, 18);
        r(x, coat, px + 14, fy - 38, 12, 9);
        r(x, darken(coat, 0.45), px + 12, fy - 36, 3, 18);
        r(x, coat, px + 15, fy - 42, 2, 4);
        r(x, 0x101018, px + 21, fy - 36, 2, 2);
      }
      box(x, px + 5, fy - 16, 26, 16, 0x7a5a38);
    }
    box(x, rx + 100, fy - 9, 16, 9, 0xe0c060);
  },
  pasture: (x, rx, fy) => {
    r(x, 0x5f9a48, rx, fy - 20, 128, 20);
    for (let k = 6; k < 128; k += 18) r(x, 0x9a6a3a, rx + k, fy - 30, 3, 14);
    r(x, 0x9a6a3a, rx, fy - 28, 128, 2);
    r(x, 0x9a6a3a, rx, fy - 21, 128, 2);
    r(x, 0x6a4a2a, rx + 104, fy - 50, 5, 30);
    box(x, rx + 94, fy - 66, 26, 20, 0x3f7a34);
  },
  foodcourt: (x, rx, fy, n) => {
    for (let k = 0; k < Math.max(1, Math.min(3, n)); k++) {
      const px = rx + 6 + k * 40;
      for (let i = 0; i < 4; i++) box(x, px + i * 9, fy - 44, 9, 9, i % 2 ? 0xf2efe6 : [0xd9534f, 0x4f8fe3, 0xf0a040][k]!);
      r(x, 0x6a4020, px + 2, fy - 35, 2, 22);
      r(x, 0x6a4020, px + 32, fy - 35, 2, 22);
      box(x, px, fy - 17, 36, 13, 0x9a5a34);
    }
  },
  parking: (x, rx, fy, n) => {
    for (let i = 0; i < 6; i++) r(x, 0xf2efe6, rx + 6 + i * 20, fy - 26, 1, 24);
    for (let k = 0; k < Math.max(1, Math.min(5, n)); k++) {
      const px = rx + 9 + k * 20;
      box(x, px, fy - 16, 15, 9, [0xd9534f, 0x4f8fe3, 0xf0c040, 0x2fa36b, 0xf2efe6][k]!);
      box(x, px + 3, fy - 21, 9, 5, 0xbfe6f2);
    }
    box(x, rx + 8, fy - 56, 48, 20, 0xf0a040);
    for (let i = 0; i < 4; i++) r(x, 0xbfe6f2, rx + 13 + i * 11, fy - 52, 7, 7);
    for (const wx of [15, 43]) r(x, 0x20202c, rx + wx, fy - 37, 6, 5);
  },
  market: (x, rx, fy) => {
    box(x, rx + 8, fy - 66, 110, 44, 0x0e1428);
    for (let i = 0; i < 20; i++) r(x, i % 5 === 0 ? 0xff6b6b : 0x6fdc8c, rx + 14 + i * 5, fy - 32 - ((i * 11) % 26), 3, 3);
    for (let i = 0; i < 100; i += 4) r(x, 0x2a3a66, rx + 13 + i, fy - 45, 2, 1);
    box(x, rx + 24, fy - 14, 76, 4, 0x8a5a32);
    for (let k = 0; k < 3; k++) r(x, 0x20202c, rx + 32 + k * 24, fy - 23, 11, 9);
  },
  fulfil: (x, rx, fy, n) => {
    for (let k = 0; k < Math.max(1, Math.min(3, n)); k++) shelves(x, rx + 8 + k * 26, fy - 22, 3, 2, k);
    box(x, rx + 6, fy - 12, 100, 6, 0x3a3f52);
    for (let i = 0; i < 10; i++) r(x, 0x8a909c, rx + 8 + i * 10, fy - 6, 3, 6);
    box(x, rx + 108, fy - 40, 16, 40, 0x8a909c);
  },
  locker: (x, rx, fy, n) => {
    const cells = Math.max(6, Math.min(24, n * 2));
    for (let i = 0; i < cells; i++) {
      const px = rx + 10 + (i % 8) * 13;
      const py = fy - 18 - Math.floor(i / 8) * 17;
      box(x, px, py, 12, 16, i % 5 === 0 ? 0xf0c040 : 0x8fa6c8);
      r(x, 0x20202c, px + 8, py + 8, 2, 2);
    }
  },
  pay: (x, rx, fy) => {
    box(x, rx + 10, fy - 20, 56, 20, 0xc89a6a);
    box(x, rx + 20, fy - 34, 18, 14, 0x20202c);
    r(x, 0x4fe3ff, rx + 23, fy - 31, 12, 7, 0.8);
    box(x, rx + 46, fy - 28, 8, 8, 0x3a3a48);
    box(x, rx + 80, fy - 50, 22, 50, 0x4f8fe3);
    r(x, 0xbfe6f2, rx + 84, fy - 44, 14, 12);
    r(x, 0x20202c, rx + 86, fy - 26, 10, 3);
    for (let i = 0; i < 3; i++) r(x, 0xf0c040, rx + 108 + (i % 2) * 6, fy - 8 - i * 3, 8, 3);
  },
  server: (x, rx, fy, n) => {
    for (let k = 0; k < Math.max(2, Math.min(4, n)); k++) {
      box(x, rx + 8 + k * 22, fy - 54, 18, 54, 0x11182a);
      for (let y = 4; y < 50; y += 7) r(x, 0x2a3a66, rx + 11 + k * 22, fy - 54 + y, 12, 3);
    }
    // 鐵塔
    for (let y = 0; y < 56; y += 6) {
      const half = 2 + y / 7;
      r(x, 0xc8ccd4, rx + 111 - half, fy - 62 + y, 1, 6);
      r(x, 0xc8ccd4, rx + 111 + half, fy - 62 + y, 1, 6);
      r(x, 0x8a909c, rx + 111 - half, fy - 62 + y, half * 2 + 1, 1);
    }
  },
};

function drawRoom(x: Ctx, room: Room) {
  const { x: rx, y: ry, w, h, def, n } = room;
  const wall = WALL[def.theme];
  const fy = ry + h - 22;
  // 後牆只有一層樓高，上面是遮棚，再上面就是空地
  if (n <= 0) {
    // 還沒蓋：圍起來的空地、紙箱、三角錐
    r(x, 0xa98a62, rx + 4, fy - 26, w - 8, 46);
    for (let k = 0; k < 24; k++) r(x, 0x96784f, rx + 8 + ((k * 37) % (w - 16)), fy - 22 + ((k * 11) % 40), 3, 2);
    for (let px = rx + 4; px <= rx + w - 6; px += 17) r(x, 0x7a5230, px, fy - 36, 3, 16);
    r(x, 0x7a5230, rx + 4, fy - 32, w - 8, 2);
    r(x, 0xf0c040, rx + w - 22, fy - 76, 4, 66);
    for (let k = 0; k < 8; k++) r(x, 0x8a6a20, rx + w - 22, fy - 72 + k * 8, 4, 1);
    r(x, 0xf0c040, rx + 30, fy - 78, w - 46, 4);
    r(x, 0x4a4a52, rx + w - 18, fy - 78, 10, 8);
    r(x, 0x3a3a44, rx + 44, fy - 74, 1, 22);
    box(x, rx + 37, fy - 52, 15, 9, 0x8a909c);
    box(x, rx + 62, fy - 34, 36, 18, 0xf2efe6);
    for (let k = 0; k < 3; k++) r(x, 0x3a466e, rx + 66, fy - 30 + k * 5, 28 - k * 6, 2);
    box(x, rx + 26, fy - 8, 18, 14, 0xc8964f);
    box(x, rx + 44, fy - 4, 14, 10, 0xb0844a);
    for (let k = 0; k < 2; k++) {
      r(x, 0xff8a3a, rx + 82 + k * 16, fy + 4, 10, 4);
      r(x, 0xff8a3a, rx + 85 + k * 16, fy - 4, 4, 8);
      r(x, 0xf2efe6, rx + 85 + k * 16, fy - 1, 4, 2);
    }
    return;
  }
  const top = fy - 72;
  r(x, 0x000000, rx + 4, fy + 20, w - 2, 6, 0.18);
  r(x, wall, rx, top, w, fy - top);
  for (let k = 0; k < w; k += 12) r(x, darken(wall, 0.1), rx + k, top, 1, fy - top);
  r(x, darken(wall, 0.3), rx, fy - 3, w, 3);
  r(x, FLOOR[def.theme], rx, fy, w, 22);
  r(x, lighten(FLOOR[def.theme], 0.15), rx, fy, w, 1);
  for (let k = 0; k < 4; k++) r(x, darken(FLOOR[def.theme], 0.16), rx, fy + 4 + k * 5, w, 1);
  // 室內光影：天花板暗、兩側收邊、吊燈
  r(x, 0x000000, rx, top, w, 6, 0.22);
  r(x, 0x000000, rx + 3, top, 4, fy - top, 0.16);
  r(x, 0x000000, rx + w - 7, top, 4, fy - top, 0.16);
  for (const lx of [rx + 30, rx + w - 34]) {
    r(x, 0x20202c, lx + 2, top, 1, 4);
    r(x, 0x2a2a36, lx - 2, top + 4, 9, 3);
    r(x, 0xfff2c0, lx - 1, top + 7, 7, 1);
    r(x, 0xfff2c0, lx - 4, top + 8, 13, 10, 0.08);
  }
  PROPS[def.theme](x, rx, fy, n);
  // 門口盆栽與踏墊
  r(x, darken(FLOOR[def.theme], 0.3), rx + w / 2 - 14, fy + 16, 28, 5);
  for (const px of [rx + 6, rx + w - 13]) {
    r(x, 0xa8603a, px, fy + 13, 7, 7);
    r(x, 0x3f8a3a, px - 2, fy + 5, 11, 9);
    r(x, 0x5fae4a, px, fy + 3, 6, 5);
  }
  // 立柱與條紋遮棚
  const awning = lighten(wall, 0.3);
  r(x, 0x4a3222, rx, top, 3, fy - top + 20);
  r(x, 0x4a3222, rx + w - 3, top, 3, fy - top + 20);
  for (let k = 0; k * 12 < w + 4; k++) {
    const px = rx - 2 + k * 12;
    const wide = Math.min(12, rx + w + 2 - px);
    r(x, k % 2 ? 0xf2efe6 : awning, px, top - 11, wide, 11);
    r(x, k % 2 ? 0xf2efe6 : awning, px + 2, top, Math.max(0, wide - 4), 3);
  }
  r(x, darken(awning, 0.35), rx - 2, top - 13, w + 4, 3);
  void ry;
  void h;
}

/** 底圖：周邊街景（比房間範圍大一圈）＋房間 */
function paint(input: SceneInput): HTMLCanvasElement {
  const { plan } = input;
  const { c, x } = makeCanvas(plan.W + PAD * 2, plan.H + PAD * 2);
  paintStreet(x, plan);
  x.translate(PAD, PAD);
  for (const room of plan.rooms) drawRoom(x, room);
  return c;
}

const GRASS = 0x5f9a4e;

/** 房間裡有幾個人走動：設施越多越熱鬧 */
export const staffOf = (room: Room): number => (room.n <= 0 ? 0 : !room.def.count ? 1 : Math.min(3, 1 + Math.floor(room.n / 2)));

export class CutawayScene {
  private app!: Application;
  private world = new Container();
  private bg = new Sprite();
  private people = new Container();
  private fx = new Graphics();
  private night = new Graphics();
  private lamps = new Graphics();
  private input: SceneInput | null = null;
  private painted = "";
  private t = 0;
  private destroyed = false;
  private ro: ResizeObserver | null = null;
  private walkers: { sp: Sprite; room: Room; seed: number; staff: boolean }[] = [];
  private onView: (v: View) => void = () => {};

  static async create(host: HTMLElement, onView: (v: View) => void): Promise<CutawayScene> {
    const s = new CutawayScene();
    s.onView = onView;
    const app = new Application();
    lifeBegin();
    try {
      await app.init({ background: GRASS, resizeTo: host, antialias: false, resolution: Math.min(window.devicePixelRatio || 1, 2), autoDensity: true, roundPixels: true });
    } catch (e) {
      lifeEnd(null);
      throw e;
    }
    lifeEnd(app);
    s.app = app;
    host.appendChild(app.canvas);
    app.canvas.style.display = "block";
    s.bg.position.set(-PAD, -PAD);
    s.world.addChild(s.bg, s.fx, s.people, s.night, s.lamps);
    app.stage.addChild(s.world);
    s.ro = new ResizeObserver(() => {
      if (s.destroyed) return;
      s.app.resize();
      s.fit();
    });
    s.ro.observe(host);
    app.ticker.add((tk) => s.tick(tk.deltaMS / 1000));
    return s;
  }

  setInput(input: SceneInput): void {
    if (this.destroyed || !this.app) return;
    this.input = input;
    const key = `${input.plan.W}x${input.plan.H}:${input.plan.rooms.map((r0) => r0.n).join(",")}`;
    if (key !== this.painted) {
      this.painted = key;
      const old = this.bg.texture;
      this.bg.texture = toTexture(paint(input));
      if (old !== Texture.EMPTY) old.destroy(true);
      for (const w of this.walkers) w.sp.destroy();
      this.walkers = [];
      input.plan.rooms.forEach((room, ri) => {
        for (let i = 0; i < staffOf(room); i++) {
          const sp = new Sprite();
          this.people.addChild(sp);
          // 店面類房間的第二個人起是客人
          const shop = room.def.theme === "teller" || room.def.theme === "insurance" || room.def.theme === "loan" || room.def.theme === "broker" || room.def.theme === "diner" || room.def.theme === "shelf" || room.def.theme === "drugstore" || room.def.theme === "pay" || room.def.theme === "locker" || room.def.theme === "stand" || room.def.theme === "foodcourt";
          this.walkers.push({ sp, room, seed: ri * 31 + i * 17 + 3, staff: !shop || i === 0 });
        }
      });
    }
    this.fit();
  }

  destroy(): void {
    this.destroyed = true;
    this.ro?.disconnect();
    if (this.app) retireApp(this.app, true, { children: true });
  }

  private fit(): void {
    if (!this.app || !this.input) return;
    const sw = this.app.screen.width;
    const sh = this.app.screen.height;
    const { W, H } = this.input.plan;
    const f = Math.min(sw / W, sh / H);
    const scale = f >= 1 ? Math.floor(f * 8) / 8 : f;
    const x = Math.round((sw - W * scale) / 2);
    const y = Math.round((sh - H * scale) / 2);
    this.world.scale.set(scale);
    this.world.position.set(x, y);
    this.onView({ scale, x, y });
  }

  private tick(dt: number): void {
    const input = this.input;
    if (this.destroyed || !input) return;
    this.t += dt;
    const t = this.t;
    for (const w of this.walkers) {
      const speed = 0.25 + (w.seed % 5) * 0.06;
      const phase = t * speed + w.seed;
      const px = w.room.x + 16 + ((Math.sin(phase) + 1) / 2) * (w.room.w - 44);
      const moving = Math.abs(Math.cos(phase)) > 0.35;
      w.sp.texture = getPersonTexture(w.seed % 48, moving ? (Math.floor(t * 4 + w.seed) % 2 ? "stepA" : "stepB") : "idle", w.staff);
      w.sp.position.set(Math.round(px), w.room.y + w.room.h - 30);
    }
    const fx = this.fx;
    fx.clear();
    for (const room of input.plan.rooms) {
      if (room.n <= 0) continue;
      const rx = room.x;
      const fy = room.y + room.h - 22;
      const put: Put = (px, py, w, h, col) => void fx.rect(px, py, w, h).fill(col);
      switch (room.def.theme) {
        case "track": {
          const f = input.race?.frame();
          const one = (hx: number, foot: number, coat: number, silk: number, gait: number) => {
            horse(put, rx + Math.round(hx), foot, coat, gait);
            fx.rect(rx + Math.round(hx) + 8, foot - 19, 5, 6).fill(silk).rect(rx + Math.round(hx) + 10, foot - 22, 3, 3).fill(0xf0c8a0);
          };
          if (f && f.mode !== "empty") {
            // 和轉播同一場：領先馬固定在右側，超出房間的不畫
            f.horses.forEach((h, i) => {
              const hx = f.mode === "race" ? 92 - h.gap * 3 : f.mode === "gate" ? 80 : (f.t + 180) * 2 - i * 26;
              if (hx >= 4 && hx <= 100) one(hx, f.mode === "race" ? fy + 18 - Math.min(5, h.lane) * 3 : fy + 4 + (i % 5) * 3, h.coat, h.silk, f.mode === "gate" ? 0 : t * (f.mode === "race" ? 14 : 5) + h.no);
            });
          } else if (input.race?.workout) {
            for (let k = 0; k < 2; k++) one(((t * 14 + k * 46) % 92) + 6, fy + 6 + k * 8, COATS[k]!, GOODS[k]!, t * 8 + k);
          }
          break;
        }
        case "stand":
          for (let k = 0; k < 6; k++) if (Math.sin(t * 4 + k * 2) > 0.3) fx.rect(rx + 16 + k * 18, fy - 56 + (k % 3) * 16, 2, 4).fill(0xf0c8a0);
          break;
        case "stable":
          for (let k = 0; k < 3; k++) fx.rect(rx + 84 + ((t * 5 + k * 9) % 16), fy - 4 - ((t * 3 + k * 5) % 6), 2, 1).fill(0xe0c060);
          break;
        case "pasture":
          for (let k = 0; k < Math.min(3, room.n); k++) {
            const hx = 6 + k * 34 + Math.sin(t * 0.4 + k * 2) * 6;
            horse(put, rx + Math.round(hx), fy + 6 + (k % 2) * 9, COATS[(k + 1) % COATS.length]!, Math.cos(t * 0.4 + k * 2) > 0.6 ? t * 6 : 0);
          }
          break;
        case "foodcourt":
          for (let k = 0; k < 3; k++) fx.rect(rx + 20 + k * 40 + Math.sin(t * 3 + k) * 2, fy - 20 - ((t * 7 + k * 5) % 12), 3, 3).fill({ color: 0xffffff, alpha: 0.45 });
          break;
        case "parking":
          fx.rect(rx + 62 + ((t * 18) % 52), fy - 48, 14, 8).fill(0x6fdc8c).rect(rx + 65 + ((t * 18) % 52), fy - 40, 3, 3).fill(0x20202c);
          break;
        case "kitchen":
          for (let i = 0; i < 3; i++) for (let k = 0; k < 2; k++) {
            const up = (t * 9 + i * 7 + k * 11) % 20;
            fx.rect(rx + 17 + i * 17 + Math.sin(t * 3 + up) * 2, fy - 28 - up, 3, 3).fill({ color: 0xffffff, alpha: 0.5 * (1 - up / 20) });
          }
          break;
        case "lab":
          for (let i = 0; i < 5; i++) fx.rect(rx + 16 + i * 13, fy - 20 - ((t * 8 + i * 5) % 9), 2, 2).fill(0xffffff);
          break;
        case "diner":
          for (let k = 0; k < 3; k++) fx.rect(rx + 16 + k * 18, fy - 26 - ((t * 6 + k * 4) % 8), 2, 3).fill({ color: 0xffffff, alpha: 0.45 });
          break;
        case "fulfil":
          for (let k = 0; k < 4; k++) fx.rect(rx + 8 + ((t * 16 + k * 26) % 90), fy - 20, 10, 8).fill(0xc8964f).rect(rx + 8 + ((t * 16 + k * 26) % 90), fy - 17, 10, 1).fill(0x8a6030);
          break;
        case "server":
          for (let k = 0; k < Math.max(2, Math.min(4, room.n)); k++) for (let y = 4; y < 50; y += 7) fx.rect(rx + 11 + k * 22 + ((y + k) % 3) * 4, fy - 54 + y + 1, 2, 1).fill(Math.sin(t * 7 + k * 3 + y) > 0 ? 0x8bff6f : 0x2a4a3a);
          for (let k = 0; k < 2; k++) {
            const rad = ((t * 14 + k * 12) % 24) + 3;
            fx.circle(rx + 111, fy - 62, rad).stroke({ width: 1, color: 0x4fe3ff, alpha: 1 - rad / 27 });
          }
          break;
        case "broker":
          for (let k = 0; k < 3; k++) fx.rect(rx + 14 + ((t * 24 + k * 36) % 100), fy - 26, 8, 2).fill(k % 2 ? 0xff6b6b : 0x6fdc8c);
          break;
        case "cards":
          for (let k = 0; k < 4; k++) fx.rect(rx + 12 + ((t * 14 + k * 19) % 66), fy - 19, 10, 6).fill(0xe0c060).rect(rx + 12 + ((t * 14 + k * 19) % 66), fy - 17, 10, 1).fill(0x2a2347);
          break;
        case "vault":
          for (let k = 0; k < 3; k++) if (Math.sin(t * 2.5 + k * 2.1) > 0.7) fx.rect(rx + 13 + k * 14, fy - 8 - k * 8, 3, 3).fill(0xffffff);
          break;
        case "teller":
          fx.rect(rx + 98, fy - 70, 22, 10).fill(0x20283c);
          for (let k = 0; k < 1 + (Math.floor(t / 3) % 3); k++) fx.rect(rx + 101 + k * 6, fy - 67, 4, 4).fill(0xff8a3a);
          break;
        case "insurance":
          for (let k = 0; k < 4; k++) fx.rect(rx + 14 + k * 11, fy - 66 + ((t * 18 + k * 9) % 14), 1, 4).fill({ color: 0x9ad8ff, alpha: 0.8 });
          break;
        case "loan":
          fx.circle(rx + 74, fy - 34 - ((t * 7) % 16), 3).fill(0xf0c040);
          break;
        case "market":
          fx.rect(rx + 14 + ((t * 20) % 100), fy - 62, 1, 36).fill({ color: 0x4fe3ff, alpha: 0.7 });
          break;
        case "clinic":
          fx.rect(rx + 63 + ((t * 12) % 18), fy - 58, 2, 14).fill({ color: 0x8bff6f, alpha: 0.35 });
          break;
        case "locker":
          fx.rect(rx + 18 + (Math.floor(t * 0.7) % 8) * 13, fy - 10, 2, 2).fill(0x8bff6f);
          break;
        case "office":
        case "boss":
          fx.rect(rx + (room.def.theme === "boss" ? 34 : 76), fy - 23 + (Math.floor(t * 3) % 3) * 2, 7, 1).fill(0xffffff);
          break;
        default:
          break;
      }
    }
    const street = (px: number, py: number, w0: number, h0: number, col: number, alpha = 1) => void fx.rect(px, py, w0, h0).fill({ color: col, alpha });
    animateStreet(street, input.plan, t);
    for (const w0 of this.walkers) fx.ellipse(w0.sp.x + w0.sp.width / 2, w0.sp.y + w0.sp.height, 7, 2).fill({ color: 0x000000, alpha: 0.25 });
    // 走道上的路人
    const rows = [...new Set(input.plan.rooms.map((q) => q.y + q.h - 22))];
    rows.forEach((fy, i) => {
      const px = ((t * (9 + i * 3) + i * 97) % (input.plan.W + 30)) - 15;
      const at = i % 2 ? input.plan.W - px : px;
      const step = Math.floor(t * 4 + i) % 2;
      fx.rect(at, fy + 16, 5, 5).fill(0xf0c8a0).rect(at - 1, fy + 21, 7, 7).fill(GOODS[i % GOODS.length]!).rect(at + step, fy + 28, 2, 4).fill(0x20202c).rect(at + 3 - step, fy + 28, 2, 4).fill(0x20202c);
    });
    const tint = dayTint(input.minute);
    const lamp = lampLevel(input.minute);
    this.night.clear().rect(-PAD, -PAD, input.plan.W + PAD * 2, input.plan.H + PAD * 2).fill({ color: tint.color, alpha: Math.min(0.35, tint.alpha) });
    this.lamps.clear();
    nightLights((px, py, w0, h0, col, alpha = 1) => void this.lamps.rect(px, py, w0, h0).fill({ color: col, alpha }), input.plan, lamp);
    for (const room of input.plan.rooms) {
      if (room.n <= 0) {
                continue;
      }
      this.lamps.rect(room.x + room.w / 2 - 8, room.y + room.h - 92, 16, 2).fill({ color: 0xfff2c0, alpha: 0.4 + lamp * 0.6 });
      if (lamp > 0.05) this.lamps.ellipse(room.x + room.w / 2, room.y + room.h - 82, 34, 12).fill({ color: 0xffc870, alpha: 0.1 * lamp });
    }
  }
}
