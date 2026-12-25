/**
 * 鬧事現場的畫法：鬧事的人、保全、警察、警車。
 * 只負責「畫在哪、什麼姿勢」，狀態一律以伺服器為準；警察到場後的過程是一段只播一次的短片。
 */
import type { Graphics } from "pixi.js";
import { darken, lighten } from "./color";

// 比例與畫法照 sprites.ts 的客人：12×22 像素、方塊拼成、不描邊、兩點眼睛。
// 這裡用 Graphics 一格一格畫（才做得出各種手勢），座標一律取整數。

const SKIN = 0xf4d3b0;
const EYE = 0x20202c;

export type Pose = "stand" | "walk" | "yell" | "throw" | "kick" | "block" | "held" | "escort";

export interface Look {
  shirt: number;
  pants: number;
  hair: number;
  skin?: number;
  /** 髮型／帽子 */
  head: "hair" | "hood" | "bald" | "cap" | "police" | "guard";
  shades?: boolean;
  /** 花襯衫、背心之類的胸前細節 */
  chest?: "flower" | "tank" | "zip" | "badge" | "vest";
}

export const RIOTERS: readonly Look[] = [
  { shirt: 0xd9534f, pants: 0x20202c, hair: 0x1c1c28, head: "hair", shades: true, chest: "flower" },
  { shirt: 0x6a6a8a, pants: 0x2a3050, hair: 0x2a2018, head: "hood", chest: "zip" },
  { shirt: 0xeeeeee, pants: 0x5a4a3a, hair: 0x2a2018, skin: 0xc58a5c, head: "bald", chest: "tank" },
  { shirt: 0x8a5ff0, pants: 0x3a3a48, hair: 0xd0842a, head: "cap", shades: true },
  { shirt: 0x52b788, pants: 0x20202c, hair: 0xb03a5a, skin: 0xe6b88a, head: "hair", chest: "zip" },
  { shirt: 0x3a3a48, pants: 0x4a5a7a, hair: 0x2a2018, skin: 0x8d5a3a, head: "bald", shades: true, chest: "flower" },
];
export const GUARD_LOOK: Look = { shirt: 0x4f8fe3, pants: 0x2a3050, hair: 0x2a3050, head: "guard", chest: "vest" };
export const OFFICER_LOOK: Look = { shirt: 0x3a4f9a, pants: 0x20202c, hair: 0x20284a, head: "police", chest: "badge" };

type Put = (col: number, dx: number, dy: number, w: number, h: number, alpha?: number) => void;

/** 以 (x, y) 為腳底中心的 12×22 畫布；face -1 時左右翻轉 */
function canvas(g: Graphics, x: number, y: number, face: 1 | -1): Put {
  const ox = Math.round(x);
  const oy = Math.round(y) - 22;
  return (col, dx, dy, w, h, alpha = 1) => {
    g.rect(face > 0 ? ox - 6 + dx : ox + 6 - dx - w, oy + dy, w, h).fill({ color: col, alpha });
  };
}

/**
 * 保全的巡邏路線：兩條以上走道就繞一圈（上排往右、右側通道下樓、下排往左、左側通道回來），
 * 只有一條就來回走。dist＝累積走過的像素。
 */
export function patrolPoint(lanes: readonly number[], width: number, dist: number): { x: number; y: number; face: 1 | -1 } {
  const left = 16;
  const span = Math.max(1, width - left * 2);
  const top = lanes[0]!;
  const bottom = lanes[lanes.length - 1]!;
  const drop = bottom - top;
  const d = dist % (span * 2 + drop * 2);
  if (d < span) return { x: left + d, y: top, face: 1 };
  if (d < span + drop) return { x: left + span, y: top + (d - span), face: -1 };
  if (d < span * 2 + drop) return { x: left + span - (d - span - drop), y: bottom, face: -1 };
  return { x: left, y: bottom - (d - span * 2 - drop), face: 1 };
}

/** 一個人。(x, y) 是腳底中心，face 1＝朝右 */
export function drawFigure(g: Graphics, x: number, y: number, look: Look, pose: Pose, t: number, face: 1 | -1 = 1): void {
  const put = canvas(g, x, y, face);
  const skin = look.skin ?? SKIN;
  const { shirt, pants, hair } = look;
  const moving = pose === "walk" || pose === "escort";
  const tick = Math.floor(t * 6) % 2;
  const fast = Math.floor(t * 10) % 2;
  const bob = moving || (pose === "yell" && tick) ? 1 : 0;

  put(0x000000, 2, 20, 8, 2, 0.28);
  // 腿
  if (pose === "kick" && tick) {
    put(pants, 3, 14, 3, 6);
    put(darken(pants, 0.4), 3, 19, 3, 1);
    put(pants, 6, 14, 6, 3);
    put(darken(pants, 0.4), 11, 14, 2, 3);
  } else {
    const la = moving ? (tick ? -1 : 1) : 0;
    put(pants, 3, 14 + (la > 0 ? 1 : 0), 3, 6 - (la > 0 ? 1 : 0));
    put(pants, 6, 14 + (la < 0 ? 1 : 0), 3, 6 - (la < 0 ? 1 : 0));
    put(darken(pants, 0.4), 3, 19, 3, 1);
    put(darken(pants, 0.4), 6, 19, 3, 1);
  }
  // 身體
  const ty = 8 - bob;
  put(shirt, 2, ty, 8, 7);
  put(lighten(shirt, 0.25), 2, ty, 8, 1);
  put(darken(shirt, 0.25), 2, ty + 6, 8, 1);
  if (look.chest === "flower") {
    put(0xf0c040, 3, ty + 2, 1, 1);
    put(0xf0c040, 7, ty + 3, 1, 1);
    put(0xf0c040, 4, ty + 5, 1, 1);
  } else if (look.chest === "tank") {
    put(skin, 4, ty, 4, 2);
  } else if (look.chest === "zip") {
    put(0xc8c8d0, 6, ty + 1, 1, 5);
  } else if (look.chest === "badge") {
    put(0xf0c040, 7, ty + 2, 2, 2);
    put(0x20202c, 2, ty + 5, 8, 1);
  } else if (look.chest === "vest") {
    put(0xf0c040, 3, ty + 2, 6, 1);
    put(0xf0c040, 3, ty + 4, 6, 1);
  }
  // 手臂（沒有特別動作就垂在兩側，跟客人一樣）
  const down = (side: "back" | "front", swing: number) => {
    const ax = side === "back" ? 1 : 10;
    put(shirt, ax, ty + 1 + swing, 1, 5);
    put(skin, ax, ty + 6, 1, 1);
  };
  if (pose === "block") {
    const k = fast;
    put(shirt, -3, ty + 1 + k, 5, 2);
    put(skin, -4, ty + 1 + k, 2, 2);
    put(shirt, 10, ty + 2 - k, 5, 2);
    put(skin, 14, ty + 2 - k, 2, 2);
  } else if (pose === "yell") {
    put(shirt, 1, ty - 2 - tick, 1, 5);
    put(skin, 1, ty - 3 - tick, 1, 1);
    put(shirt, 10, ty - 3 + tick, 1, 6);
    put(skin, 10, ty - 4 + tick, 1, 1);
  } else if (pose === "throw") {
    down("back", 0);
    if (tick) {
      put(shirt, 10, ty - 3, 1, 5);
      put(skin, 10, ty - 4, 1, 1);
    } else {
      put(shirt, 10, ty + 2, 4, 1);
      put(skin, 14, ty + 2, 1, 1);
    }
  } else if (pose === "held") {
    // 雙手反剪在背後
    put(shirt, 0, ty + 3, 2, 3);
    put(skin, 0, ty + 6, 2, 1);
    put(0xc8c8d0, 0, ty + 5, 2, 1);
  } else if (pose === "escort") {
    down("back", 0);
    put(shirt, 10, ty + 2, 4, 1);
    put(skin, 14, ty + 2, 1, 1);
  } else {
    const swing = moving ? (tick ? 1 : -1) : 0;
    down("back", swing > 0 ? 1 : 0);
    down("front", swing < 0 ? 1 : 0);
  }
  // 頭
  const hy = 1 - bob + (pose === "held" ? 1 : 0);
  put(skin, 3, hy + 1, 6, 7);
  if (look.head === "hair") {
    put(hair, 3, hy, 6, 3);
    put(hair, 2, hy + 1, 1, 4);
    put(hair, 9, hy + 1, 1, 4);
  } else if (look.head === "hood") {
    put(shirt, 3, hy, 6, 3);
    put(shirt, 2, hy + 1, 1, 6);
    put(shirt, 9, hy + 1, 1, 6);
  } else if (look.head === "bald") {
    put(lighten(skin, 0.35), 4, hy + 1, 2, 1);
  } else if (look.head === "cap") {
    put(hair, 3, hy, 6, 3);
    put(hair, 9, hy + 2, 3, 1);
    put(hair, 2, hy + 1, 1, 3);
  } else {
    // 制帽：帽身、帽簷、帽徽
    put(hair, 2, hy - 1, 8, 3);
    put(0x20202c, 2, hy + 2, 9, 1);
    put(look.head === "police" ? 0xf0c040 : 0xeeeeee, 5, hy, 2, 1);
  }
  if (look.shades) put(EYE, 4, hy + 4, 5, 1);
  else {
    put(EYE, 4, hy + 4, 1, 1);
    put(EYE, 7, hy + 4, 1, 1);
  }
  if (pose === "yell") put(0x6a2a2a, 5, hy + 6, 2, 2);
  else put(darken(skin, 0.15), 5, hy + 6, 2, 1);
}

/** 罵人時頭上的氣泡：跟店面氣泡同一個樣式 */
export function drawShout(g: Graphics, x: number, y: number, t: number): void {
  const px = Math.round(x) - 1;
  const py = Math.round(y) - 37 - (Math.floor(t * 6) % 2);
  g.rect(px + 1, py, 9, 12).fill(0xd9534f);
  g.rect(px, py + 1, 11, 10).fill(0xd9534f);
  g.rect(px + 1, py + 1, 9, 10).fill(0xfffdf4);
  g.rect(px + 4, py + 12, 3, 2).fill(0xd9534f);
  g.rect(px + 4, py + 3, 3, 4).fill(0xd9534f);
  g.rect(px + 4, py + 8, 3, 2).fill(0xd9534f);
}

/** 被掀翻的桌子（跟咖啡店的桌子同色）與散落一地的東西 */
export function drawMess(g: Graphics, x: number, y: number): void {
  const px = Math.round(x);
  const py = Math.round(y);
  const r = (col: number, dx: number, dy: number, w: number, h: number) => g.rect(px + dx, py + dy, w, h).fill(col);
  r(0xf0dcb6, -12, -8, 4, 12);
  r(0xfff3d6, -12, -8, 1, 12);
  r(0xc9ac7c, -9, -8, 1, 12);
  r(0x6b4426, -8, -3, 7, 3);
  for (const [dx, dy, col] of [[10, 2, 0xffffff], [15, -1, 0xe05fa2], [-19, 3, 0x4fe3ff], [20, 3, 0xfff3d6], [-16, -1, 0x52b788]] as const) r(col, dx, dy, 2, 2);
}

/** 丟出去的椅子：拋物線，四個方向輪著轉 */
export function drawFlyingChair(g: Graphics, x: number, y: number, t: number, face: 1 | -1): void {
  const k = (t * 0.8) % 1;
  const cx = Math.round(x + face * (10 + k * 44));
  const cy = Math.round(y - 20 - Math.sin(k * Math.PI) * 20 + k * 18);
  const turn = Math.floor(k * 8) % 4;
  const r = (col: number, dx: number, dy: number, w: number, h: number) => {
    const [a, b, c, d] = turn === 0 ? [dx, dy, w, h] : turn === 1 ? [-dy - h, dx, h, w] : turn === 2 ? [-dx - w, -dy - h, w, h] : [dy, -dx - w, h, w];
    g.rect(cx + a, cy + b, c, d).fill(col);
  };
  r(0x5a3a22, -3, -6, 6, 3);
  r(0x7a4f2e, -3, -3, 6, 5);
  r(0x4a2f1b, -3, 2, 1, 3);
  r(0x4a2f1b, 2, 2, 1, 3);
}

/** 警車：(x, y) 是車身中央的輪胎底；door＝後車門打開 */
export function drawPoliceCar(g: Graphics, x: number, y: number, t: number, door: boolean, moving: boolean): void {
  const px = Math.round(x);
  const py = Math.round(y);
  const flash = Math.floor(t * 6) % 2 === 0;
  const r = (col: number, dx: number, dy: number, w: number, h: number, alpha = 1) => g.rect(px + dx, py + dy, w, h).fill({ color: col, alpha });
  r(0x000000, -30, -1, 60, 4, 0.28);
  if (moving) for (let i = 0; i < 3; i++) r(0xffffff, -44 - i * 6, -12 + i * 4, 7, 1, 0.35);
  // 車身：上白下黑
  r(0xeeeeee, -30, -14, 60, 6);
  r(0xffffff, -30, -14, 60, 1);
  r(0x20202c, -30, -8, 60, 6);
  // 車頂與窗
  r(0xeeeeee, -18, -23, 34, 9);
  r(0xffffff, -18, -23, 34, 1);
  r(0x6b93c4, -15, -21, 13, 7);
  r(0x6b93c4, 1, -21, 12, 7);
  r(0xbfe0ff, -14, -20, 2, 5);
  r(0xbfe0ff, 2, -20, 2, 5);
  r(0xf0c040, 6, -7, 3, 3);
  r(0xfff2b8, 28, -12, 2, 3);
  r(0xd9534f, -30, -12, 2, 3);
  // 警示燈：紅藍輪流亮
  r(0x2a2a38, -8, -27, 16, 4);
  r(flash ? 0xff5f5f : 0x6a1f1f, -7, -26, 6, 2);
  r(flash ? 0x6a1f1f : 0xff5f5f, 1, -26, 6, 2);
  r(0xff5f5f, flash ? -11 : -1, -30, 12, 9, 0.2);
  for (const wx of [-22, 14]) {
    r(0x08060f, wx, -5, 8, 6);
    r(0x08060f, wx + 1, -6, 6, 8);
    r(0x8a8aa0, wx + 3, -3, 2, 2);
  }
  if (door) {
    r(0x20202c, -24, -13, 6, 12);
    r(0xeeeeee, -24, -13, 6, 1);
    r(0x6b93c4, -23, -11, 4, 3);
  }
}

/** 警察到場後的短片：各段長度（秒） */
export const POLICE_SCRIPT = [
  ["drive", 2.5],
  ["approach", 3],
  ["grab", 1.5],
  ["escort", 3.5],
  ["board", 2],
  ["leave", 2.5],
] as const;
export type PolicePhase = (typeof POLICE_SCRIPT)[number][0];

/** 播到第幾段、這段走了幾成（0–1）；播完回 null */
export function policePhase(elapsed: number): { phase: PolicePhase; k: number } | null {
  let from = 0;
  for (const [phase, len] of POLICE_SCRIPT) {
    if (elapsed < from + len) return { phase, k: Math.max(0, (elapsed - from) / len) };
    from += len;
  }
  return null;
}

/** 警車停在左側大門外的位置 */
const PARK_X = 52;

/**
 * 畫警察到場的整段過程。
 * scene＝鬧事位置（x, y）；car＝這層看不看得到大門口的車；arrested＝押走，否則勸離；inside＝這層是不是現場。
 */
export function drawArrest(
  g: Graphics,
  o: { elapsed: number; t: number; x: number; y: number; car: boolean; laneY: number; arrested: boolean; count: number },
): void {
  const now = policePhase(o.elapsed);
  if (!now) return;
  const { phase, k } = now;
  const lerp = (a: number, b: number, p: number) => a + (b - a) * p;
  const door = PARK_X - 26;
  const n = Math.min(4, Math.max(2, o.count));
  if (o.car) {
    const cx = phase === "drive" ? lerp(-60, PARK_X, 1 - (1 - k) * (1 - k)) : phase === "leave" ? lerp(PARK_X, -80, k * k) : PARK_X;
    drawPoliceCar(g, cx, o.laneY - 4, o.t, phase === "approach" || phase === "escort" || (phase === "board" && k < 0.75), phase === "drive" || phase === "leave");
  }
  const officer = (x: number, y: number, pose: Pose, face: 1 | -1) => drawFigure(g, x, y, OFFICER_LOOK, pose, o.t, face);
  const rioter = (i: number, x: number, y: number, pose: Pose, face: 1 | -1) => drawFigure(g, x, y, RIOTERS[i % RIOTERS.length]!, pose, o.t + i, face);
  const spot = (i: number) => o.x - 22 + i * 18;
  if (phase === "drive") {
    for (let i = 0; i < n; i++) rioter(i, spot(i), o.y + (i % 2) * 7, i % 2 ? "yell" : "stand", -1);
    return;
  }
  if (phase === "approach") {
    for (let i = 0; i < n; i++) rioter(i, spot(i), o.y + (i % 2) * 7, "yell", -1);
    for (let i = 0; i < 2; i++) officer(lerp(door - i * 18, o.x - 52 - i * 20, k), o.y + i * 8, "walk", 1);
    return;
  }
  if (phase === "grab") {
    for (let i = 0; i < n; i++) {
      rioter(i, spot(i) + Math.sin(o.t * 14 + i) * 2, o.y + (i % 2) * 7, o.arrested ? "held" : "stand", -1);
    }
    for (let i = 0; i < 2; i++) officer(o.arrested ? spot(i) - 12 : o.x - 52 - i * 20, o.y + i * 8, "block", 1);
    return;
  }
  if (phase === "escort") {
    // 排成一列往大門走；被抓的手在背後，勸離的自己走
    for (let i = 0; i < n; i++) rioter(i, lerp(spot(i), door + 14 + i * 13, k), lerp(o.y + (i % 2) * 7, o.laneY, k), o.arrested ? "held" : "walk", -1);
    officer(lerp(o.x - 52, door, k), o.laneY + 8, o.arrested ? "escort" : "walk", -1);
    officer(lerp(spot(n - 1) + 22, door + 20 + n * 13, k), o.laneY + 8, o.arrested ? "escort" : "block", -1);
    return;
  }
  if (phase === "board") {
    if (o.arrested) {
      // 一個一個被塞進後座
      for (let i = 0; i < n; i++) {
        const gone = k * (n + 0.5) - i;
        if (gone >= 1) continue;
        rioter(i, lerp(door + 14 + i * 13, door, Math.max(0, gone)), o.laneY - Math.max(0, gone) * 6, "held", -1);
      }
      officer(door + 12, o.laneY + 8, "escort", -1);
      officer(lerp(door + 20 + n * 13, door + 30, k), o.laneY + 8, "walk", -1);
    } else {
      for (let i = 0; i < n; i++) rioter(i, lerp(door + 14 + i * 13, -40, k), o.laneY + 10, "walk", -1);
      officer(door + 10, o.laneY, "block", -1);
      officer(door + 34, o.laneY + 6, "stand", -1);
    }
  }
}
