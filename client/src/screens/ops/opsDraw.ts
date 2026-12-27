// 營運看板的畫法：全景是一排據點建物；每個鏡位是那個據點的「場所內部」，每種場所長得不一樣。
import type { Graphics } from "pixi.js";
import type { OpsTheme } from "@coidle/shared";

export const W = 360;
export const H = 200;

const SKIN = 0xf0d5b5;
const SHIRT = [0xff6f91, 0x4fb0ff, 0xffb84f, 0x6fd08c, 0xb58cff, 0xf2e26a];
const shirt = (i: number): number => SHIRT[i % SHIRT.length]!;

const box = (g: Graphics, x: number, y: number, w: number, h: number, c: number): void => void g.rect(x, y, w, h).fill(c);
const dot = (g: Graphics, x: number, y: number, r: number, c: number, alpha = 1): void => void g.circle(x, y, r).fill({ color: c, alpha });

function person(g: Graphics, x: number, y: number, i: number, bob = 0): void {
  box(g, x - 4, y - 14 - bob, 8, 10, shirt(i));
  box(g, x - 3, y - 20 - bob, 6, 6, SKIN);
  box(g, x - 3, y - 22 - bob, 6, 2, 0x35283f);
  box(g, x - 3, y - 4, 2, 5, 0x2b2745);
  box(g, x + 1, y - 4, 2, 5, 0x2b2745);
}
/** 在 a～b 之間來回走 */
const walk = (t: number, a: number, b: number, speed: number, phase: number): number => {
  const u = (((t * speed + phase) % 2) + 2) % 2;
  return a + (b - a) * (u < 1 ? u : 2 - u);
};
function room(g: Graphics, wall: number, floor: number): void {
  box(g, 0, 0, W, 140, wall);
  box(g, 0, 140, W, H - 140, floor);
  box(g, 0, 138, W, 3, 0x333948);
}
const windows = (g: Graphics, n: number, y: number, night: boolean): void => {
  for (let i = 0; i < n; i++) box(g, 30 + i * ((W - 60) / n), y, (W - 60) / n - 14, 34, night ? 0x27314f : 0x9fd2f2);
};

/** 一個據點的內部；busy（0.6–1.7）決定人多不多，t 是秒 */
export function drawPlace(g: Graphics, theme: OpsTheme, t: number, busy: number, night: boolean, info?: PlaceInfo): void {
  paint(g, theme, t, busy, night);
  decorate(g, theme, t, night, info ?? { variant: 0, health: 80, alert: false });
}

export interface PlaceInfo {
  variant: number;
  health: number;
  alert: boolean;
  manager?: string;
}
const ACCENT = [0xff6f91, 0x4fb0ff, 0xffb84f, 0x6fd08c, 0xb58cff];
const OUTDOOR = new Set<OpsTheme>(["truck", "street", "station", "apartment", "tower", "bath", "field"]);

function plant(g: Graphics, x: number, y: number, health: number): void {
  box(g, x - 6, y - 8, 12, 9, 0x8a5a38);
  const leaf = health >= 50 ? 0x3fa35c : 0x8c8a52;
  dot(g, x, y - 15, 7, leaf);
  dot(g, x - 5, y - 11, 5, leaf);
  dot(g, x + 5, y - 11, 5, leaf);
}

/** 共通裝潢：招牌色、燈、窗景、時鐘、盆栽、各場所特有的小物，再疊上狀態與狀況 */
function decorate(g: Graphics, theme: OpsTheme, t: number, night: boolean, info: PlaceInfo): void {
  const accent = ACCENT[info.variant % ACCENT.length]!;
  const indoor = !OUTDOOR.has(theme);
  if (indoor) {
    // 天花板、燈具、腰線、地板接縫
    box(g, 0, 0, W, 8, 0x2b2f45);
    for (let i = 0; i < 4; i++) {
      const x = 45 + i * 90;
      box(g, x - 1, 8, 2, 5, 0x555b6e);
      box(g, x - 9, 13, 18, 4, 0x3a3f55);
      const flicker = info.health < 50 && i === 2 && Math.sin(t * 13) > 0.2;
      if (!flicker) g.poly([x - 9, 17, x + 9, 17, x + 30, 60, x - 30, 60]).fill({ color: 0xfff1b0, alpha: 0.09 });
    }
    box(g, 0, 134, W, 4, accent);
    for (let x = 20; x < W; x += 46) g.poly([x, 140, x + 1, 140, x - 14, H, x - 15, H]).fill({ color: 0x000000, alpha: 0.12 });
    // 窗外（貨架牆的店面不開窗，免得蓋到貨架）
    if (theme !== "shelf" && theme !== "shop") {
    const wx = info.variant % 2 ? 6 : 318;
      box(g, wx, 22, 36, 44, 0x6b7390);
      box(g, wx + 2, 24, 32, 40, night ? 0x1c2440 : 0x9fd2f2);
      for (let i = 0; i < 3; i++) box(g, wx + 4 + i * 10, 46 - ((i + info.variant) % 3) * 6, 8, 18 + ((i + info.variant) % 3) * 6, night ? 0x39425e : 0x7ba4c8);
      box(g, wx + 17, 22, 2, 44, 0x6b7390);
    }
    // 時鐘
    dot(g, 100, 18, 7, 0xffffff);
    g.moveTo(100, 18).lineTo(100 + Math.sin(t * 0.5) * 5, 18 - Math.cos(t * 0.5) * 5).stroke({ color: 0x14161e, width: 1 });
    g.moveTo(100, 18).lineTo(103, 19).stroke({ color: 0x14161e, width: 1.4 });
    plant(g, info.variant % 2 ? 348 : 12, 140, info.health);
  }
  // 各場所的小物
  switch (theme) {
    case "restaurant": {
      box(g, 128, 9, 104, 14, accent);
      for (let i = 0; i < 5; i++) {
        dot(g, 40 + i * 24, 30 + Math.sin(t * 1.5 + i) * 1.5, 7, 0xd2584a);
        box(g, 38 + i * 24, 26, 4, 8, 0xffe9a0);
      }
      for (let i = 0; i < 4; i++) box(g, 208 + i * 28, 54, 22, 26, i % 2 ? 0xf4e3c1 : 0xe8d0a0);
      break;
    }
    case "shop":
    case "shelf": {
      box(g, 110, 9, 140, 13, accent);
      for (let i = 0; i < 3; i++) box(g, 20 + i * 80, 30, 28, 9, 0xffe36a);
      box(g, 286, 112, 14, 9, 0x22293f);
      for (let i = 0; i < 4; i++) box(g, 18 + i * 14, 176 - i * 2, 12, 14 + i * 2, 0xb98a55);
      break;
    }
    case "factory": {
      for (let x = 0; x < W; x += 20) g.poly([x, 134, x + 10, 134, x + 4, 140, x - 6, 140]).fill(0xf2c230);
      box(g, 0, 26, W, 6, 0x555a66);
      for (let i = 0; i < 3; i++) dot(g, 75 + i * 110, 36, 4, Math.sin(t * 3 + i) > 0 && info.health >= 50 ? 0x4fff9a : 0xff5a5a);
      for (let i = 0; i < 4; i++) box(g, 290 + (i % 2) * 22, 174 - Math.floor(i / 2) * 18, 20, 16, 0xb98a55);
      break;
    }
    case "classroom": {
      for (let i = 0; i < 4; i++) box(g, 16 + (i % 2) * 20, 84 + Math.floor(i / 2) * 22, 16, 18, i % 2 ? accent : 0xffffff);
      box(g, 312, 80, 34, 50, 0x8a6a46);
      for (let i = 0; i < 9; i++) box(g, 315 + (i % 3) * 10, 84 + Math.floor(i / 3) * 15, 7, 11, ACCENT[i % 5]!);
      break;
    }
    case "clinic": {
      box(g, 130, 24, 90, 30, 0x1f2740);
      box(g, 138, 32, 20 + (Math.floor(t) % 4) * 12, 5, 0x4fff9a);
      box(g, 138, 42, 50, 3, 0x6fd8ff);
      break;
    }
    case "bank": {
      box(g, 120, 40, 120, 26, 0x141a30);
      for (let i = 0; i < 9; i++) box(g, 126 + i * 12, 58 - ((Math.floor(t + i * 1.7) * 7) % 14), 8, 4 + ((Math.floor(t + i * 1.7) * 7) % 14), i % 3 ? 0x4fd18b : 0xff6b6b);
      for (let i = 0; i < 5; i++) {
        box(g, 40 + i * 60, 152, 3, 16, 0xd9b45a);
        if (i < 4) box(g, 43 + i * 60, 156, 57, 2, 0x9b2f3f);
      }
      break;
    }
    case "warehouse": {
      for (let i = 0; i < 2; i++) {
        box(g, 262 + i * 44, 56, 38, 78, 0x3a3f55);
        for (let k = 0; k < 7; k++) box(g, 262 + i * 44, 60 + k * 10, 38, 2, 0x555b6e);
      }
      for (let x = 10; x < 250; x += 24) box(g, x, 156, 12, 3, 0xf2c230);
      break;
    }
    case "office":
    case "server": {
      box(g, 140, 24, 80, 32, 0xffffff);
      for (let i = 0; i < 5; i++) box(g, 148 + i * 14, 50 - ((i * 5 + info.variant * 3) % 18), 9, (i * 5 + info.variant * 3) % 18, accent);
      break;
    }
    case "lab": {
      for (let i = 0; i < 6; i++) box(g, 130 + i * 18, 62 - (i % 3) * 4, 10, 14 + (i % 3) * 4, ACCENT[i % 5]!);
      box(g, 124, 76, 120, 3, 0x55607a);
      break;
    }
    case "hotel": {
      for (let i = 0; i < 6; i++) box(g, 60 + i * 44, 54, 22, 30, i % 2 ? 0x8a6a46 : 0xc9a98a);
      box(g, 60, 150, 240, 4, 0xd9b45a);
      break;
    }
    case "locker":
      box(g, 120, 10, 120, 16, accent);
      break;
    case "depot":
      for (let x = 0; x < W; x += 30) box(g, x, 164, 18, 3, 0xf2c230);
      break;
    case "station": {
      box(g, 20, 8, 110, 20, 0x14161e);
      for (let i = 0; i < 9; i++) box(g, 26 + i * 11, 15 + (i % 2) * 4, 8, 3, 0xffb84f);
      box(g, 250, 12, 80, 14, accent);
      break;
    }
    case "bath": {
      for (const [x, y] of [[40, 130], [320, 120], [52, 182], [306, 184]] as const) {
        dot(g, x, y, 12, 0x77756e);
        dot(g, x + 10, y + 3, 8, 0x97958e);
      }
      break;
    }
    case "field":
      for (let x = 6; x < W; x += 22) box(g, x, 74, 2, 12, 0x6b5a3a);
      box(g, 0, 78, W, 2, 0x6b5a3a);
      break;
    case "street":
      for (let i = 0; i < 4; i++) {
        box(g, 12 + i * 90, 112, 70, 26, i === info.variant % 4 ? accent : 0x3a3f55);
        box(g, 20 + i * 90, 120, 20, 18, 0xffe9a0);
      }
      break;
    case "apartment":
    case "tower":
      plant(g, 70, 170, info.health);
      plant(g, 292, 170, info.health);
      break;
    case "truck":
      box(g, 8, 8, 70, 18, accent);
      break;
  }
  // 狀態差：地上的垃圾、整體變暗
  if (info.health < 65) for (let i = 0; i < Math.round((65 - info.health) / 5); i++) box(g, 24 + ((i * 67 + info.variant * 31) % 312), 150 + ((i * 29) % 44), 5, 3, i % 2 ? 0xd8d2c4 : 0x6b5a3a);
  if (info.health < 50) g.rect(0, 0, W, H).fill({ color: 0x101020, alpha: 0.22 });
  // 店長：站在左下角、別著名牌
  if (info.manager) {
    person(g, 30, 36, 5);
    box(g, 27, 27, 6, 3, 0xffffff);
  }
  // 有狀況：紅色警示燈閃爍
  if (info.alert && Math.sin(t * 6) > -0.2) {
    dot(g, W - 16, 14, 9, 0xff4f5f);
    box(g, W - 17.5, 8, 3, 8, 0xffffff);
    box(g, W - 17.5, 18, 3, 3, 0xffffff);
  }
}

function paint(g: Graphics, theme: OpsTheme, t: number, busy: number, night: boolean): void {
  const n = Math.max(1, Math.round(busy * 5));
  switch (theme) {
    case "classroom":
      room(g, 0xd9cfb4, 0x9a7a52);
      box(g, 60, 24, 240, 56, 0x2f5d46);
      for (let i = 0; i < 5; i++) box(g, 76 + i * 30, 38 + (i % 2) * 14, 22, 2, 0xe8f0e8);
      person(g, walk(t, 80, 280, 0.12, 0), 118, 4);
      for (let i = 0; i < Math.min(12, n * 2); i++) {
        const x = 44 + (i % 6) * 54;
        const y = 162 + Math.floor(i / 6) * 32;
        person(g, x, y - 4, i, Math.sin(t * 2 + i) > 0.8 ? 2 : 0);
        box(g, x - 16, y - 6, 32, 8, 0x6b4f35);
      }
      break;
    case "office":
      room(g, 0xc9d3e0, 0x55607a);
      windows(g, 4, 24, night);
      for (let i = 0; i < n; i++) {
        const x = 40 + (i % 5) * 68;
        const y = 166 + Math.floor(i / 5) * 28;
        person(g, x, y - 6, i);
        box(g, x - 20, y - 8, 40, 9, 0x8c6a48);
        box(g, x - 7, y - 20, 14, 10, 0x22293f);
        box(g, x - 5, y - 18, 10, 6, Math.sin(t * 3 + i) > 0 ? 0x6fd8ff : 0x4aa8d8);
      }
      break;
    case "server":
      room(g, 0x1f2740, 0x55607a);
      for (let i = 0; i < 8; i++) {
        box(g, 20 + i * 42, 30, 30, 100, 0x10162a);
        for (let k = 0; k < 9; k++) box(g, 24 + i * 42, 36 + k * 10, 4, 3, Math.sin(t * 4 + i * 3 + k) > 0 ? 0x4fff9a : 0x24503a);
      }
      for (let i = 0; i < Math.ceil(n / 3); i++) person(g, walk(t, 30, 330, 0.08, i * 0.7), 176, i);
      break;
    case "restaurant":
      room(g, 0x6e3b2e, 0x3f2b22);
      box(g, 20, 80, 140, 50, 0x8a5a38);
      for (let i = 0; i < 4; i++) {
        box(g, 30 + i * 32, 66, 18, 14, 0x555b6e);
        dot(g, 39 + i * 32, 58 - ((t * 12 + i * 7) % 18), 3, 0xffffff, 0.35);
      }
      person(g, walk(t, 40, 140, 0.3, 0), 84, 2);
      box(g, 200, 18, 130, 30, 0xf4e3c1);
      for (let i = 0; i < 4; i++) box(g, 214 + i * 30, 24, 4, 18, 0x6e3b2e);
      for (let i = 0; i < Math.min(8, n); i++) {
        const x = 190 + (i % 4) * 46;
        const y = 156 + Math.floor(i / 4) * 32;
        person(g, x, y - 4, i + 1);
        box(g, x - 14, y - 6, 28, 7, 0xa9774a);
        box(g, x - 4, y - 10, 8, 4, 0xfafafa);
      }
      person(g, walk(t, 40, 170, 0.18, 0.7), 186, 0);
      break;
    case "factory":
      room(g, 0x8b93a6, 0x555a66);
      for (let i = 0; i < 3; i++) {
        box(g, 50 + i * 110, 30, 50, 60, 0x636b80);
        box(g, 70 + i * 110, 70 + Math.abs(Math.sin(t * 3 + i)) * 16, 10, 24, 0xc9cede);
      }
      box(g, 10, 114, 340, 14, 0x2d3140);
      for (let i = 0; i < 9; i++) box(g, ((t * 30 + i * 40) % 320) + 10, 102, 16, 12, 0xd8a95c);
      for (let i = 0; i < n; i++) person(g, 30 + i * 38, 176, i, Math.sin(t * 5 + i) > 0.6 ? 2 : 0);
      break;
    case "shop":
    case "shelf":
      room(g, theme === "shop" ? 0xe4efe6 : 0xf1ead9, 0xbfb8a8);
      for (let r = 0; r < 3; r++) {
        box(g, 16, 40 + r * 34, 240, 4, 0x8a7a62);
        for (let i = 0; i < 20; i++) if ((i * 7 + r * 3) % (theme === "shelf" ? 9 : 13) !== 0) box(g, 22 + i * 11.5, 24 + r * 34, 8, 16, shirt(i + r));
      }
      box(g, 275, 108, 70, 30, 0x8a5a38);
      person(g, 310, 108, 3);
      for (let i = 0; i < n; i++) person(g, walk(t, 30, 320, 0.1 + i * 0.02, i * 0.6), 160 + (i % 3) * 16, i);
      break;
    case "clinic":
      room(g, 0xeaf6f6, 0x9fc4c4);
      box(g, 24, 30, 46, 46, 0xffffff);
      box(g, 42, 36, 10, 34, 0x3fbf7a);
      box(g, 30, 48, 34, 10, 0x3fbf7a);
      box(g, 250, 40, 90, 90, 0xc7dede);
      person(g, 290, 128, 4);
      for (let i = 0; i < Math.min(12, n + 2); i++) {
        box(g, 20 + i * 27, 172, 22, 8, 0x4a7fa8);
        person(g, 31 + i * 27, 170, i);
      }
      break;
    case "warehouse": {
      room(g, 0x6c7488, 0x4a4e5a);
      for (let r = 0; r < 3; r++) {
        box(g, 14, 50 + r * 34, 230, 4, 0xd28f3c);
        for (let i = 0; i < Math.min(9, n + 2); i++) box(g, 20 + i * 25, 30 + r * 34, 20, 20, 0xb98a55);
      }
      const x = walk(t, 30, 300, 0.16, 0);
      box(g, x - 14, 164, 30, 18, 0xf2c230);
      box(g, x + 16, 140, 3, 42, 0x333948);
      box(g, x + 19, 150, 16, 14, 0xb98a55);
      dot(g, x - 8, 184, 5, 0x1c1f2a);
      dot(g, x + 10, 184, 5, 0x1c1f2a);
      person(g, 330, 184, 1);
      break;
    }
    case "truck":
      box(g, 0, 0, W, 110, night ? 0x1c2440 : 0x9fcdf0);
      for (let i = 0; i < 7; i++) box(g, i * 56, 80 - (i % 3) * 14, 44, 30 + (i % 3) * 14, 0x6b7390);
      box(g, 0, 110, W, 90, 0x3a3d48);
      for (let i = 0; i < 6; i++) box(g, ((((i * 70 - t * 60) % 420) + 420) % 420) - 30, 155, 30, 3, 0xf2e9c8);
      for (let i = 0; i < Math.min(3, Math.ceil(n / 2)); i++) {
        const x = ((t * (22 + i * 8) + i * 140) % 440) - 60;
        const y = 112 + i * 26;
        box(g, x, y, 46, 24, 0xf4f4f4);
        box(g, x + 46, y + 8, 18, 16, 0x4fb0ff);
        dot(g, x + 10, y + 26, 5, 0x14161e);
        dot(g, x + 52, y + 26, 5, 0x14161e);
      }
      break;
    case "lab":
      room(g, 0xdfe6f2, 0x8792aa);
      windows(g, 3, 20, night);
      for (let i = 0; i < 4; i++) {
        box(g, 24 + i * 88, 112, 66, 14, 0x55607a);
        dot(g, 46 + i * 88, 100, 11, shirt(i + 1));
        for (let k = 0; k < 3; k++) dot(g, 70 + i * 88, 106 - ((t * 14 + k * 9 + i * 5) % 30), 2, 0x6fd8ff);
      }
      for (let i = 0; i < Math.ceil(n / 2); i++) person(g, walk(t, 30, 330, 0.07, i * 0.8), 176, 1);
      break;
    case "bank":
      room(g, 0x2d3b63, 0x8d8470);
      box(g, 130, 10, 100, 22, 0xd9b45a);
      for (let i = 0; i < 4; i++) person(g, 45 + i * 90, 100, 5);
      box(g, 0, 98, W, 30, 0x6b4a32);
      for (let i = 1; i < 4; i++) box(g, i * 90, 60, 2, 38, 0x9fb4d8);
      for (let i = 0; i < n; i++) person(g, 30 + i * 38 + Math.sin(t + i) * 2, 166 + (i % 2) * 18, i);
      break;
    case "street":
      box(g, 0, 0, W, 140, night ? 0x151c36 : 0x8ec4ee);
      for (let i = 0; i < 4; i++) {
        const top = 40 + (i % 2) * 16;
        box(g, 8 + i * 90, top, 78, 140 - top, 0x545c78);
        box(g, 18 + i * 90, top + 12, 58, 34, Math.floor(t * 0.5 + i) % 2 ? 0xff6f91 : 0x4fd0ff);
        box(g, 26 + i * 90, top + 24, 42, 4, 0xffffff);
      }
      box(g, 0, 140, W, 60, 0x767a86);
      for (let i = 0; i < n * 2; i++) person(g, ((t * (10 + (i % 4) * 4) + i * 47) % (W + 30)) - 15, 160 + (i % 3) * 16, i);
      break;
    case "station": {
      box(g, 0, 0, W, 140, night ? 0x1a2140 : 0xa8d2ee);
      box(g, 0, 34, W, 8, 0x4a536e);
      for (let i = 0; i < 5; i++) box(g, 30 + i * 75, 40, 5, 100, 0x4a536e);
      const x = ((t * 45) % 760) - 340;
      box(g, x, 84, 300, 48, 0xe9ecf4);
      box(g, x, 116, 300, 6, 0x2aa66a);
      for (let i = 0; i < 9; i++) box(g, x + 12 + i * 32, 94, 20, 16, 0x39425e);
      box(g, 0, 132, W, 8, 0x22242c);
      box(g, 0, 140, W, 60, 0x9a958a);
      box(g, 0, 140, W, 4, 0xf2d64b);
      for (let i = 0; i < n * 2; i++) person(g, 20 + ((i * 53) % 320), 166 + (i % 3) * 14, i);
      break;
    }
    case "depot":
      room(g, 0x7a8296, 0x4b4740);
      for (let r = 0; r < 2; r++) {
        const y = 30 + r * 66;
        box(g, 30, y, 250, 40, 0xe9ecf4);
        box(g, 30, y + 28, 250, 5, r ? 0xd2584a : 0x2aa66a);
        for (let i = 0; i < 7; i++) box(g, 42 + i * 34, y + 7, 22, 14, 0x39425e);
        box(g, 20, y + 44, 320, 3, 0x2b2d36);
      }
      for (let i = 0; i < n; i++) {
        const x = 40 + i * 40;
        person(g, x, 188, 2);
        if (Math.sin(t * 9 + i * 2) > 0.7) dot(g, x + 6, 170, 3, 0xfff1a0);
      }
      break;
    case "apartment":
    case "tower": {
      box(g, 0, 0, W, 170, night ? 0x141a33 : 0xa9d4f2);
      const office = theme === "tower";
      box(g, 90, 8, 180, 162, office ? 0x39496e : 0xc9a98a);
      for (let r = 0; r < 7; r++)
        for (let c = 0; c < 6; c++) {
          const lit = (r * 7 + c * 3 + Math.floor(t / 4)) % 10 < Math.round(busy * 5);
          box(g, 100 + c * 28, 16 + r * 20, office ? 24 : 18, 14, lit ? 0xffe9a0 : 0x4a5578);
          if (!office) box(g, 98 + c * 28, 30 + r * 20, 22, 2, 0x8a6e58);
        }
      box(g, 0, 170, W, 30, 0x6e7280);
      for (let i = 0; i < n; i++) person(g, ((t * (12 + i * 3) + i * 80) % (W + 30)) - 15, 194, i);
      break;
    }
    case "hotel":
      room(g, 0x5a3f52, 0x8a3f4a);
      box(g, 120, 16, 120, 30, 0xd9b45a);
      person(g, 160, 100, 0);
      person(g, 200, 100, 4);
      box(g, 130, 98, 100, 32, 0x6b4a32);
      for (let i = 0; i < n; i++) {
        const x = walk(t, 20, 330, 0.07 + i * 0.01, i * 0.5);
        const y = 166 + (i % 3) * 14;
        person(g, x, y, i);
        box(g, x + 6, y - 9, 7, 9, 0x39425e);
      }
      break;
    case "bath":
      box(g, 0, 0, W, 80, night ? 0x19213f : 0xb8d8ee);
      for (let i = 0; i < 9; i++) box(g, i * 42, 50, 36, 50, 0x8a6a46);
      box(g, 0, 100, W, 100, 0x8c8a84);
      g.roundRect(50, 108, 260, 78, 30).fill(0x6fc6c9);
      for (let i = 0; i < Math.min(9, n + 1); i++) {
        box(g, 80 + i * 25, 130 + (i % 3) * 14, 7, 7, SKIN);
        box(g, 79 + i * 25, 127 + (i % 3) * 14, 9, 3, 0xffffff);
      }
      for (let i = 0; i < 12; i++) dot(g, 60 + i * 22, 112 - ((t * 9 + i * 13) % 50), 5, 0xffffff, 0.25);
      break;
    case "field":
      box(g, 0, 0, W, 80, night ? 0x18203c : 0x9ed0f4);
      dot(g, 300, 30, 16, night ? 0xdfe4ff : 0xffdf5a);
      box(g, 0, 80, W, 120, 0x5f8f4e);
      for (let r = 0; r < 3; r++)
        for (let c = 0; c < 6; c++) {
          const x = 16 + c * 56 + r * 8;
          const y = 92 + r * 34;
          g.poly([x, y + 20, x + 8, y, x + 48, y, x + 40, y + 20]).fill(0x2b3f7a);
          box(g, x + 10 + ((t * 20 + c * 9) % 26), y + 4, 4, 2, 0x8fb4ff);
        }
      person(g, walk(t, 20, 340, 0.05, 0), 192, 2);
      break;
    case "locker":
      room(g, 0xd7dbe6, 0x8d909c);
      box(g, 40, 30, 280, 108, 0x2f6fd0);
      for (let r = 0; r < 4; r++) for (let c = 0; c < 8; c++) box(g, 46 + c * 34, 36 + r * 25, 30, 21, (r + c + Math.floor(t)) % 7 === 0 ? 0xffd05a : 0xe9ecf4);
      for (let i = 0; i < n; i++) person(g, walk(t, 30, 330, 0.09 + i * 0.015, i * 0.7), 170 + (i % 2) * 18, i);
      break;
  }
}

const ROOF: Partial<Record<OpsTheme, number>> = { classroom: 0x2f5d46, restaurant: 0x8a3a2a, factory: 0x555a66, shop: 0x3fbf7a, clinic: 0x6fc6c9, warehouse: 0xd28f3c, bank: 0x2d3b63, hotel: 0x8a3f4a, bath: 0x6fc6c9, station: 0x2aa66a, server: 0x1f2740, field: 0x5f8f4e };

/** 全景裡的一棟小建物：下方狀態條，有待處理事件就跳驚嘆號 */
export function drawFacade(g: Graphics, theme: OpsTheme, x: number, y: number, w: number, health: number, alert: boolean, t: number): void {
  const open = health > 45;
  const lit = open ? 0xffe9a0 : 0x4a5070;
  const roof = ROOF[theme] ?? 0x5a6488;
  const mid = x + w / 2;
  g.ellipse(mid, y + 2, w / 2 + 5, 4).fill({ color: 0x000000, alpha: 0.18 });
  switch (theme) {
    case "factory":
    case "warehouse": {
      // 鋸齒屋頂、鐵捲門、煙囪或貨箱
      box(g, x, y - 34, w, 34, theme === "factory" ? 0xb9bcc6 : 0xd9c39a);
      for (let i = 0; i < 3; i++) g.poly([x + (i * w) / 3, y - 34, x + (i * w) / 3, y - 50, x + ((i + 1) * w) / 3, y - 34]).fill(roof);
      if (theme === "factory") {
        box(g, x + w - 12, y - 66, 8, 30, 0x8a3a2a);
        if (open) for (let i = 0; i < 3; i++) dot(g, x + w - 8 + i * 3 + Math.sin(t + i) * 2, y - 70 - ((t * 10 + i * 9) % 26), 3 + i, 0xeef0f5, 0.7);
      }
      box(g, x + 6, y - 24, 26, 24, 0x6b7080);
      for (let i = 0; i < 5; i++) box(g, x + 6, y - 22 + i * 5, 26, 1, 0x9aa0b0);
      for (let i = 0; i < 2; i++) box(g, x + 38 + i * 10, y - 26, 7, 9, lit);
      box(g, x + 40, y - 10, 10, 10, 0xb98a55);
      box(g, x + 50, y - 8, 8, 8, 0xa57a48);
      break;
    }
    case "shelf":
    case "shop": {
      // 整面玻璃＋貨架＋條紋雨棚
      box(g, x, y - 48, w, 48, 0xf1efe9);
      box(g, x - 2, y - 58, w + 4, 12, roof);
      for (let i = 0; i < 4; i++) box(g, x + 6 + i * ((w - 12) / 4), y - 55, (w - 12) / 4 - 3, 5, 0xffffff);
      box(g, x + 3, y - 34, w - 6, 34, open ? 0xbfe6f5 : 0x4a5070);
      for (let r = 0; r < 3; r++) for (let i = 0; i < 9; i++) if ((i + r) % 4) box(g, x + 6 + i * ((w - 12) / 9), y - 28 + r * 10, 4, 6, SHIRT[(i + r * 2) % SHIRT.length]!);
      box(g, mid - 6, y - 20, 12, 20, 0x8fc4dc);
      box(g, mid - 0.5, y - 20, 1, 20, 0xffffff);
      for (let i = 0; i < 7; i++) box(g, x + (i * w) / 7, y - 40, w / 7, 7, i % 2 ? 0xffffff : roof);
      break;
    }
    case "restaurant": {
      // 町屋：瓦屋頂、暖簾、紅燈籠
      box(g, x, y - 42, w, 42, 0x9a6b45);
      g.poly([x - 5, y - 42, x + 6, y - 58, x + w - 6, y - 58, x + w + 5, y - 42]).fill(0x3d4254);
      for (let i = 0; i < 9; i++) box(g, x + 4 + i * ((w - 8) / 9), y - 56, 1, 13, 0x555b70);
      box(g, x + 12, y - 40, w - 24, 8, 0xf4e3c1);
      box(g, x + 10, y - 26, w - 20, 26, lit);
      for (let i = 0; i < 4; i++) box(g, x + 11 + i * ((w - 22) / 4), y - 26, (w - 22) / 4 - 1.5, 11 + Math.sin(t * 2 + i) * 0.8, 0x9b2f3f);
      for (const lx of [x + 5, x + w - 5]) {
        dot(g, lx + Math.sin(t * 1.6) * 0.8, y - 24, 4.5, open ? 0xe4533f : 0x6b4a4a);
        box(g, lx - 2, y - 30, 4, 2, 0x22242e);
      }
      break;
    }
    case "classroom":
    case "clinic":
    case "bank":
    case "lab":
    case "office":
    case "server": {
      // 多層樓房：一格一格的窗、各自的招牌
      const top = theme === "bank" ? y - 52 : y - 56;
      box(g, x, top, w, y - top, theme === "bank" ? 0xe4dccb : theme === "clinic" || theme === "lab" ? 0xf2f6f8 : theme === "server" ? 0x7d8498 : 0xcfd6e4);
      for (let r = 0; r < 2; r++) for (let i = 0; i < 4; i++) box(g, x + 5 + i * ((w - 8) / 4), top + 10 + r * 13, (w - 8) / 4 - 4, 8, open && (i + r + Math.floor(t / 3)) % 5 ? 0xbfe6f5 : 0x6b7390);
      box(g, x - 2, top - 6, w + 4, 8, roof);
      if (theme === "bank") {
        g.poly([x - 2, top - 6, mid, top - 18, x + w + 2, top - 6]).fill(0xcfc6b0);
        for (let i = 0; i < 5; i++) box(g, x + 6 + i * ((w - 16) / 4), y - 22, 4, 22, 0xffffff);
      } else if (theme === "clinic") {
        box(g, mid - 3, top - 18, 6, 14, 0xe4533f);
        box(g, mid - 7, top - 14, 14, 6, 0xe4533f);
      } else if (theme === "server") {
        for (let i = 0; i < 6; i++) box(g, x + 8 + i * 8, top - 2, 3, 2, Math.sin(t * 5 + i) > 0 ? 0x4fff9a : 0x2a6a4a);
      } else if (theme === "classroom") {
        box(g, mid - 1, top - 20, 2, 14, 0x555a66);
        g.poly([mid + 1, top - 20, mid + 14, top - 17 + Math.sin(t * 3), mid + 1, top - 13]).fill(0xff6f91);
      }
      box(g, mid - 7, y - 16, 14, 16, 0x8fc4dc);
      box(g, mid - 0.5, y - 16, 1, 16, 0xffffff);
      break;
    }
    case "hotel":
    case "bath": {
      box(g, x, y - 38, w, 38, 0x8a6a46);
      g.poly([x - 6, y - 38, x + 8, y - 54, x + w - 8, y - 54, x + w + 6, y - 38]).fill(roof);
      for (let i = 0; i < 4; i++) box(g, x + 5 + i * ((w - 10) / 4), y - 32, (w - 10) / 4 - 4, 13, lit);
      box(g, mid - 8, y - 15, 16, 15, 0x3d2b1f);
      box(g, mid - 8, y - 15, 16, 6, 0x2f5d8a);
      if (theme === "bath" || open) for (let i = 0; i < 3; i++) dot(g, x + 14 + i * 17 + Math.sin(t + i) * 3, y - 56 - ((t * 7 + i * 6) % 18), 4, 0xffffff, 0.5);
      break;
    }
    default: {
      // 公寓、高樓、車站、車庫等
      const top = theme === "tower" ? y - 76 : y - 46;
      box(g, x, top, w, y - top, 0xd8d2c4);
      box(g, x - 3, top - 10, w + 6, 12, roof);
      for (let r = 0; r < Math.floor((y - top - 20) / 13); r++) for (let i = 0; i < 4; i++) box(g, x + 6 + i * ((w - 10) / 4), top + 8 + r * 13, (w - 10) / 4 - 4, 8, open && (i + r) % 3 ? 0xffe9a0 : 0x6b7390);
      box(g, mid - 6, y - 14, 12, 14, 0x6b4f35);
    }
  }
  // 名牌（文字畫在上面）與狀態條
  box(g, x - 1, y + 7, w + 2, 13, 0xffffff);
  box(g, x - 1, y + 22, w + 2, 5, 0x333948);
  box(g, x - 1, y + 22, ((w + 2) * health) / 100, 5, health >= 75 ? 0x4fd18b : health >= 50 ? 0xf2c230 : 0xff6b6b);
  // 狀態好的店有客人進出
  if (health >= 60) person(g, x + 6 + ((t * 8 + x) % (w - 12)), y + 1, Math.round(x));
  if (health >= 80) person(g, x + w - 8 - ((t * 6 + x * 2) % (w - 14)), y + 2, Math.round(x) + 3);
  if (alert) {
    const b = Math.abs(Math.sin(t * 4)) * 4;
    dot(g, x + w - 4, y - 62 - b, 9, 0xff4f5f);
    box(g, x + w - 5.5, y - 68 - b, 3, 8, 0xffffff);
    box(g, x + w - 5.5, y - 58 - b, 3, 3, 0xffffff);
  }
}

/** 全景的街道背景：天際線、馬路上的車、行人（忙季人多） */
export function drawTown(g: Graphics, t: number, count: number, busy: number, night = false): void {
  box(g, 0, 0, W, H, night ? 0x1c2440 : 0x9fcdf0);
  if (night) for (let i = 0; i < 24; i++) box(g, (i * 53) % W, (i * 29) % 60, 1, 1, 0xffffff);
  else for (let i = 0; i < 4; i++) {
    const x = ((i * 110 + t * 4) % 440) - 40;
    const y = 18 + (i % 2) * 12;
    dot(g, x, y, 9, 0xffffff, 0.85);
    dot(g, x + 11, y + 2, 7, 0xffffff, 0.85);
    dot(g, x - 11, y + 3, 6, 0xffffff, 0.85);
  }
  const ground = count <= 5 ? 140 : 174;
  for (let i = 0; i < 10; i++) {
    const h = 60 + ((i * 7) % 5) * 12;
    box(g, i * 38, ground - h, 32, h, night ? 0x2b3660 : 0x8bb4d8);
    for (let r = 0; r < h / 12 - 1; r++) for (let c = 0; c < 3; c++) if ((i + r * 2 + c) % (night ? 3 : 2) === 0) box(g, i * 38 + 4 + c * 9, ground - h + 6 + r * 12, 5, 6, night ? 0xffe9a0 : 0xbdd9ee);
  }
  if (count > 5) box(g, 0, 82, W, 12, 0x8d909c);
  box(g, 0, ground, W, 14, 0xbfc2ca);
  box(g, 0, ground + 14, W, H - ground - 14, 0x55596a);
  if (ground === 140) {
    for (let i = 0; i < Math.round(busy * 7); i++) person(g, ((t * (9 + (i % 3) * 4) + i * 61) % (W + 30)) - 15, 186 + (i % 2) * 8, i + 2);
    for (let i = 0; i < 2; i++) {
      const x = ((t * (30 + i * 14) + i * 190) % 440) - 50;
      box(g, x, 180 + i * 7, 34, 10, i ? 0xffb84f : 0x4fb0ff);
      dot(g, x + 7, 191 + i * 7, 3, 0x14161e);
      dot(g, x + 27, 191 + i * 7, 3, 0x14161e);
    }
  }
}

/** 都更基地：老屋一戶戶插上同意旗；開工後拆掉、吊車把大樓蓋上去 */
export function drawRenewal(g: Graphics, t: number, consent: number, build: number | null): void {
  box(g, 0, 0, W, H, 0x9fcdf0);
  for (let i = 0; i < 9; i++) box(g, i * 42, 70 - ((i * 5) % 4) * 9, 34, 80 + ((i * 5) % 4) * 9, 0x8bb4d8);
  box(g, 0, 150, W, H - 150, 0xbfb29a);
  box(g, 0, 176, W, 16, 0x55596a);
  if (build === null) {
    const agreed = Math.round((consent / 100) * 12);
    for (let i = 0; i < 12; i++) {
      const x = 26 + (i % 6) * 54;
      const y = i < 6 ? 120 : 164;
      box(g, x, y - 24, 40, 24, i % 3 ? 0xc9a57a : 0xb59a86);
      g.poly([x - 3, y - 24, x + 20, y - 40, x + 43, y - 24]).fill(i % 2 ? 0x6b4f46 : 0x555a66);
      box(g, x + 6, y - 17, 10, 8, 0xffe9a0);
      box(g, x + 24, y - 14, 9, 14, 0x5a4030);
      // 同意的插綠旗，還沒的掛問號牌
      const ok = i < agreed;
      box(g, x + 37, y - 44, 2, 22, 0x444a5a);
      g.poly([x + 39, y - 44, x + 52, y - 40 + Math.sin(t * 3 + i) * 2, x + 39, y - 35]).fill(ok ? 0x3fbf6a : 0xf2c230);
    }
    for (let i = 0; i < 3; i++) person(g, walk(t, 30, 320, 14 + i * 4, i * 2), 190, i);
    return;
  }
  const floors = Math.max(1, Math.round(build * 11));
  for (let f = 0; f < floors; f++) {
    const y = 160 - (f + 1) * 11;
    box(g, 110, y, 120, 11, 0xd8d2c4);
    for (let i = 0; i < 6; i++) box(g, 116 + i * 19, y + 2, 12, 7, f < floors - 2 ? 0xbfe6f5 : 0x6b7390);
  }
  const top = 160 - floors * 11;
  // 鷹架與吊車
  for (let y = top; y < 160; y += 11) box(g, 106, y, 128, 1, 0x8d909c);
  box(g, 262, 24, 6, 140, 0xf2b233);
  box(g, 150, 24, 160, 5, 0xf2b233);
  box(g, 296, 29, 14, 12, 0x555a66);
  const hx = 160 + ((Math.sin(t * 0.6) + 1) / 2) * 80;
  const hy = 44 + Math.max(0, top - 60) * ((Math.sin(t * 1.1) + 1) / 2);
  box(g, hx, 29, 1, hy - 29, 0x333948);
  box(g, hx - 9, hy, 19, 7, 0xa33b2b);
  for (let x = 8; x < W; x += 22) box(g, x, 158, 16, 14, x % 44 === 8 ? 0x3f8fd8 : 0xffffff);
  for (let i = 0; i < 4; i++) person(g, walk(t, 20, 90, 12 + i * 3, i), 156, 2);
}
