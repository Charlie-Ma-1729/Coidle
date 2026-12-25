/**
 * 鬧事現場的畫法：鬧事的人、保全、警察、警車。
 * 只負責「畫在哪、什麼姿勢」，狀態一律以伺服器為準；警察到場後的過程是一段只播一次的短片。
 */
import type { Graphics } from "pixi.js";

const OUT = 0x12101e;
const SKIN = 0xffd0b0;

export type Pose = "stand" | "walk" | "yell" | "throw" | "kick" | "block" | "held" | "escort";

export interface Look {
  shirt: number;
  pants: number;
  hair: number;
  /** 髮型／帽子 */
  head: "slick" | "hood" | "bald" | "cap" | "police" | "guard";
  shades?: boolean;
  /** 花襯衫、背心之類的胸前細節 */
  chest?: "flower" | "tank" | "zip" | "badge" | "vest";
}

export const RIOTERS: readonly Look[] = [
  { shirt: 0x9a2f3c, pants: 0x1b1b24, hair: 0x1a1410, head: "slick", shades: true, chest: "flower" },
  { shirt: 0x3b3f52, pants: 0x2a3550, hair: 0x2b2140, head: "hood", chest: "zip" },
  { shirt: 0xdcd6c4, pants: 0x3a2f22, hair: 0x000000, head: "bald", chest: "tank" },
  { shirt: 0x5b2a6a, pants: 0x22222c, hair: 0xe0a02a, head: "cap", shades: true },
  { shirt: 0x2f5a3a, pants: 0x1b1b24, hair: 0xc9302c, head: "slick", chest: "zip" },
  { shirt: 0x1f1f26, pants: 0x4a4a58, hair: 0x1a1410, head: "bald", shades: true, chest: "flower" },
];
export const GUARD_LOOK: Look = { shirt: 0x2f5fb8, pants: 0x1a2440, hair: 0x1a2f66, head: "guard", chest: "vest" };
export const OFFICER_LOOK: Look = { shirt: 0x223a78, pants: 0x0f1a38, hair: 0x0d1b4a, head: "police", chest: "badge" };

/** 一個人。(x, y) 是腳底中心，face 1＝朝右 */
export function drawFigure(g: Graphics, x: number, y: number, look: Look, pose: Pose, t: number, face: 1 | -1 = 1): void {
  const moving = pose === "walk" || pose === "escort";
  const step = moving ? Math.sin(t * 9) * 3 : 0;
  const bob = pose === "yell" ? Math.abs(Math.sin(t * 7)) * 2 : moving ? Math.abs(Math.cos(t * 9)) : 0;
  const lean = pose === "block" ? Math.sin(t * 8) * 1.5 : pose === "throw" ? Math.sin(t * 5) * 2 : pose === "held" ? Math.sin(t * 11) * 1.2 : 0;
  const bx = x + lean * face;
  const top = y - 19 - bob;
  g.ellipse(x, y + 1, 8, 2.8).fill({ color: 0x000000, alpha: 0.35 });
  // 腿與鞋（踢的時候前腳抬起來）
  const kick = pose === "kick" ? Math.max(0, Math.sin(t * 6)) : 0;
  g.rect(x - 4 - step * 0.5, y - 7, 3, 7).fill(look.pants);
  g.rect(x - 5 - step * 0.5, y - 1, 5, 2).fill(OUT);
  if (kick > 0.2) {
    g.moveTo(x + 2 * face, y - 7).lineTo(x + (6 + kick * 5) * face, y - 5 - kick * 4).stroke({ width: 3, color: look.pants });
    g.rect(x + (6 + kick * 5) * face - 2, y - 7 - kick * 4, 5, 3).fill(OUT);
  } else {
    g.rect(x + 1 + step * 0.5, y - 7, 3, 7).fill(look.pants);
    g.rect(x + step * 0.5, y - 1, 5, 2).fill(OUT);
  }
  // 身體
  g.roundRect(bx - 6, top, 12, 13, 3).fill(look.shirt).stroke({ width: 1, color: OUT });
  if (look.chest === "flower") for (const [dx, dy] of [[-3, 3], [2, 6], [-2, 9]] as const) g.circle(bx + dx, top + dy, 1.2).fill(0xffd45a);
  if (look.chest === "tank") g.rect(bx - 3, top, 6, 3).fill(SKIN);
  if (look.chest === "zip") g.rect(bx - 0.5, top + 1, 1, 11).fill(0xc8ccd8);
  if (look.chest === "badge") {
    g.star(bx + 2.5 * face, top + 4, 5, 2.2, 1).fill(0xffd45a);
    g.rect(bx - 6, top + 9, 12, 2).fill(OUT);
  }
  if (look.chest === "vest") {
    g.rect(bx - 6, top + 4, 12, 2).fill(0xd8ff5a);
    g.rect(bx - 6, top + 9, 12, 2).fill(OUT);
  }
  // 手臂
  const sh = top + 3;
  const arm = (side: 1 | -1, hx: number, hy: number) => {
    g.moveTo(bx + 5 * side, sh).lineTo(hx, hy).stroke({ width: 2.6, color: look.shirt });
    g.circle(hx, hy, 1.7).fill(SKIN);
  };
  if (pose === "block") {
    // 張開雙手擋人
    arm(-1, bx - 13, sh - 1 + Math.sin(t * 8) * 1.5);
    arm(1, bx + 13, sh - 1 - Math.sin(t * 8) * 1.5);
  } else if (pose === "yell") {
    const up = Math.sin(t * 7) * 3;
    arm(-1, bx - 10, sh - 8 + up);
    arm(1, bx + 10, sh - 8 - up);
  } else if (pose === "throw") {
    const k = (t * 1.6) % 1;
    arm((-face) as 1 | -1, bx - 7 * face, sh + 6);
    arm(face, bx + (-4 + k * 14) * face, sh - 8 + k * 9);
  } else if (pose === "held") {
    arm(-1, bx - 3, sh + 9);
    arm(1, bx + 3, sh + 9);
  } else if (pose === "escort") {
    arm((-face) as 1 | -1, bx - 6 * face, sh + 7);
    arm(face, bx + 11 * face, sh + 3);
  } else {
    arm(-1, bx - 8, sh + 7 + step);
    arm(1, bx + 8, sh + 7 - step);
  }
  // 頭
  const hy = top - 5.5 + (pose === "held" ? 1.5 : 0);
  g.circle(bx, hy, 5.8).fill(SKIN).stroke({ width: 1, color: OUT });
  if (look.head === "slick") g.roundRect(bx - 6, hy - 7, 12, 5, 2).fill(look.hair);
  else if (look.head === "hood") {
    g.moveTo(bx - 7, hy).arc(bx, hy, 7, Math.PI, Math.PI * 2).fill(look.shirt);
    g.rect(bx - 7, hy - 1, 2.5, 6).fill(look.shirt);
    g.rect(bx + 4.5, hy - 1, 2.5, 6).fill(look.shirt);
  } else if (look.head === "bald") g.circle(bx - 2 * face, hy - 3, 1.3).fill({ color: 0xffffff, alpha: 0.7 });
  else if (look.head === "cap") {
    g.roundRect(bx - 6, hy - 7.5, 12, 5, 2).fill(look.hair);
    g.rect(face > 0 ? bx + 4 : bx - 10, hy - 4, 6, 2).fill(look.hair);
  } else {
    // 制帽：帽身、帽簷、帽徽
    g.roundRect(bx - 6.5, hy - 9, 13, 6, 2).fill(look.hair).stroke({ width: 1, color: OUT });
    g.rect(bx - 7, hy - 4, 14, 2).fill(OUT);
    g.circle(bx, hy - 6, 1.6).fill(look.head === "police" ? 0xffd45a : 0xe8ecf6);
  }
  // 臉
  if (look.shades) g.rect(bx - 4 + face, hy - 1.5, 8, 2.4).fill(0x050508);
  else {
    g.rect(bx - 2.5 + face, hy - 1, 1.5, 1.8).fill(OUT);
    g.rect(bx + 1.5 + face, hy - 1, 1.5, 1.8).fill(OUT);
  }
  if (pose === "yell") g.ellipse(bx + face, hy + 3, 2, 1.6 + Math.abs(Math.sin(t * 12))).fill(0x6a1f1f);
  else if (pose === "throw" || pose === "kick" || pose === "held") g.rect(bx - 1.5 + face, hy + 2.5, 3, 1.2).fill(0x6a1f1f);
}

/** 罵人時頭上的爆炸框 */
export function drawShout(g: Graphics, x: number, y: number, t: number): void {
  const r = 8 + Math.sin(t * 10) * 1.2;
  g.star(x + 9, y - 42, 9, r + 2, r - 3).fill(0xfff2b8).stroke({ width: 1, color: 0x8a1f1f });
  g.rect(x + 8, y - 47, 2.4, 7).fill(0xd83a3a);
  g.rect(x + 8, y - 38.5, 2.4, 2.4).fill(0xd83a3a);
}

/** 被掀翻的桌子與散落一地的東西 */
export function drawMess(g: Graphics, x: number, y: number): void {
  g.poly([x - 14, y + 4, x + 6, y - 8, x + 9, y - 5, x - 11, y + 7]).fill(0xa8763a).stroke({ width: 1, color: 0x5a3a18 });
  g.moveTo(x - 8, y + 2).lineTo(x - 14, y - 7).moveTo(x + 2, y - 4).lineTo(x - 3, y - 13).stroke({ width: 2, color: 0x5a3a18 });
  for (const [dx, dy, c] of [[12, 3, 0xc9c2a8], [18, -1, 0x8a9a6a], [-22, 6, 0xd86a5a], [24, 5, 0xc9c2a8], [-18, -3, 0x6a8ac9]] as const) g.rect(x + dx, y + dy, 4, 3).fill(c);
}

/** 飛出去的椅子 */
export function drawFlyingChair(g: Graphics, x: number, y: number, t: number, face: 1 | -1): void {
  const k = (t * 0.8) % 1;
  const cx = x + face * (10 + k * 46);
  const cy = y - 24 - Math.sin(k * Math.PI) * 22 + k * 20;
  const a = k * Math.PI * 3 * face;
  const p = (dx: number, dy: number) => [cx + dx * Math.cos(a) - dy * Math.sin(a), cy + dx * Math.sin(a) + dy * Math.cos(a)] as const;
  g.moveTo(...p(-4, -7)).lineTo(...p(-4, 5)).moveTo(...p(-4, 0)).lineTo(...p(5, 0)).lineTo(...p(5, 5)).stroke({ width: 2, color: 0xc9a46a });
}

/** 警車：(x, y) 是車身中央的輪胎底；door＝後車門打開 */
export function drawPoliceCar(g: Graphics, x: number, y: number, t: number, door: boolean, moving: boolean): void {
  const flash = Math.sin(t * 12) > 0;
  g.ellipse(x, y + 2, 42, 5).fill({ color: 0x000000, alpha: 0.35 });
  if (moving) for (let i = 0; i < 3; i++) g.rect(x - 56 - i * 9, y - 16 + i * 5, 10, 1.5).fill({ color: 0xffffff, alpha: 0.35 });
  g.roundRect(x - 40, y - 18, 80, 15, 5).fill(0xf2f2f6).stroke({ width: 1, color: OUT });
  g.roundRect(x - 24, y - 31, 46, 15, 6).fill(0xf2f2f6).stroke({ width: 1, color: OUT });
  g.rect(x - 40, y - 11, 80, 8).fill(0x1b1b2a);
  g.roundRect(x - 20, y - 28, 18, 10, 2).fill(0x8ab8e8);
  g.roundRect(x + 1, y - 28, 17, 10, 2).fill(0x8ab8e8);
  g.moveTo(x - 17, y - 20).lineTo(x - 11, y - 27).stroke({ width: 1, color: 0xffffff });
  g.star(x + 10, y - 10, 5, 3.4, 1.6).fill(0xffd45a);
  g.rect(x + 37, y - 15, 3, 4).fill(0xfff2b8);
  g.rect(x - 40, y - 15, 3, 4).fill(0xd83a3a);
  // 警示燈：紅燈輪流亮，順便打在地上
  g.roundRect(x - 11, y - 37, 22, 6, 2).fill(0x2a2a3a);
  g.rect(x - 9, y - 36, 8, 4).fill(flash ? 0xff3b3b : 0x6a1a1a);
  g.rect(x + 1, y - 36, 8, 4).fill(flash ? 0x6a1a1a : 0xff3b3b);
  g.circle(x + (flash ? -5 : 5), y - 34, 13).fill({ color: 0xff3b3b, alpha: 0.22 });
  for (const wx of [x - 24, x + 24]) {
    g.circle(wx, y - 2, 6).fill(0x050508);
    g.circle(wx, y - 2, 2.4).fill(0x9aa0b8);
  }
  if (door) g.poly([x - 22, y - 17, x - 34, y - 14, x - 34, y + 1, x - 22, y - 3]).fill(0x1b1b2a).stroke({ width: 1, color: 0xf2f2f6 });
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
  const spot = (i: number) => o.x - 30 + i * 24;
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
    for (let i = 0; i < n; i++) rioter(i, lerp(spot(i), door + 14 + i * 16, k), lerp(o.y + (i % 2) * 7, o.laneY, k), o.arrested ? "held" : "walk", -1);
    officer(lerp(o.x - 52, door, k), o.laneY + 8, o.arrested ? "escort" : "walk", -1);
    officer(lerp(spot(n - 1) + 22, door + 22 + n * 16, k), o.laneY + 8, o.arrested ? "escort" : "block", -1);
    return;
  }
  if (phase === "board") {
    if (o.arrested) {
      // 一個一個被塞進後座
      for (let i = 0; i < n; i++) {
        const gone = k * (n + 0.5) - i;
        if (gone >= 1) continue;
        rioter(i, lerp(door + 14 + i * 16, door, Math.max(0, gone)), o.laneY - Math.max(0, gone) * 6, "held", -1);
      }
      officer(door + 12, o.laneY + 8, "escort", -1);
      officer(lerp(door + 22 + n * 16, door + 30, k), o.laneY + 8, "walk", -1);
    } else {
      for (let i = 0; i < n; i++) rioter(i, lerp(door + 14 + i * 16, -40, k), o.laneY + 10, "walk", -1);
      officer(door + 10, o.laneY, "block", -1);
      officer(door + 34, o.laneY + 6, "stand", -1);
    }
  }
}
