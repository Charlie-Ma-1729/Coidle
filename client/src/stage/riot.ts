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

export interface Pt {
  x: number;
  y: number;
}

/** 一層樓裡跟上下樓有關的位置（像素） */
export interface FloorGeo {
  /** 手扶梯：人從這裡出現、消失 */
  stair: Pt;
  /** 主走道（鬧事的地方）與最下面那條走道的行走線 */
  top: number;
  bottom: number;
  width: number;
}

/** 手扶梯 → 中庭通道 → 主走道上的 x */
export const fromStair = (geo: FloorGeo, x: number): Pt[] => [geo.stair, { x: geo.stair.x, y: geo.bottom }, { x: geo.stair.x, y: geo.top }, { x, y: geo.top }];

/** 保全在一層樓的路線：從手扶梯出來繞一圈，再回手扶梯 */
export function patrolRoute(geo: FloorGeo): Pt[] {
  const l = 16;
  const r = geo.width - 16;
  return [...fromStair(geo, r), { x: r, y: geo.bottom }, { x: l, y: geo.bottom }, { x: l, y: geo.top }, { x: geo.stair.x, y: geo.top }, { x: geo.stair.x, y: geo.bottom }, geo.stair];
}

export const pathLength = (pts: readonly Pt[]): number => pts.slice(1).reduce((n, p, i) => n + Math.hypot(p.x - pts[i]!.x, p.y - pts[i]!.y), 0);

/** 沿路線走了 dist 像素時在哪（超出就停在兩端） */
export function walkPath(pts: readonly Pt[], dist: number): { x: number; y: number; face: 1 | -1 } {
  let left = Math.max(0, dist);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (left <= len || i === pts.length - 1) {
      const k = len ? Math.min(1, left / len) : 1;
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, face: b.x >= a.x ? 1 : -1 };
    }
    left -= len;
  }
  return { ...pts[0]!, face: 1 };
}

/** 一層樓巡多久（秒） */
export const PATROL_SECONDS = 90;

/**
 * 第 i 位保全現在在哪一層（樓層索引）、這一層走到幾成。
 * 全館就這幾個人：一層巡完上下一層，到頂再往下，彼此錯開。
 */
export function guardRound(i: number, count: number, floors: number, t: number): { floor: number; k: number } {
  const beat = t / PATROL_SECONDS + i / count;
  if (floors <= 1) return { floor: 0, k: beat % 1 };
  const cycle = (floors - 1) * 2;
  const step = (Math.floor(beat) + Math.floor((i * cycle) / count)) % cycle;
  return { floor: step < floors ? step : cycle - step, k: beat % 1 };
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

/** 人的移動速度（像素／秒）：客人走路約 15–35，跑步比走路快但不超過兩倍 */
export const WALK = 30;
export const RUN = 50;

/** 警察到場後的短片：[段落, 秒數]。走與跑的段落依實際路程算，不寫死秒數 */
export type PolicePhase = "drive" | "enter" | "approach" | "grab" | "escort" | "descend" | "board" | "leave";
export type PoliceScript = readonly (readonly [PolicePhase, number])[];

/** 鬧事在樓上時多了「上樓」「下樓」兩段；x＝鬧事的人在主走道上的位置 */
export function policeScript(upstairs: boolean, geo: FloorGeo, x: number): PoliceScript {
  const door = { x: PARK_X - 18, y: geo.bottom };
  const toStair = pathLength([door, { x: geo.stair.x, y: geo.bottom }, geo.stair]);
  const toSpot = upstairs ? pathLength(fromStair(geo, x - 46)) : pathLength([door, { x: geo.stair.x, y: geo.bottom }, { x: geo.stair.x, y: geo.top }, { x: x - 46, y: geo.top }]);
  // 押送是一整列人走：隊尾也走完才算
  const column = (len: number) => (len + 6 * GAP) / WALK;
  return [
    ["drive", 2.5],
    ...(upstairs ? ([["enter", (toStair + 2 * GAP) / RUN]] as const) : []),
    ["approach", (toSpot + 20) / RUN],
    ["grab", 1.5],
    ["escort", column(toSpot)],
    ...(upstairs ? ([["descend", column(toStair)]] as const) : []),
    ["board", 3],
    ["leave", 2.5],
  ];
}

/** 播到第幾段、這段走了幾成（0–1）；播完回 null */
export function policePhase(elapsed: number, script: PoliceScript): { phase: PolicePhase; k: number } | null {
  let from = 0;
  for (const [phase, len] of script) {
    if (elapsed < from + len) return { phase, k: Math.max(0, (elapsed - from) / len) };
    from += len;
  }
  return null;
}

/** 警車停在左側大門外的位置 */
const PARK_X = 52;
/** 一列人之間的距離 */
const GAP = 14;

export interface Arrest {
  elapsed: number;
  t: number;
  /** 鬧事的人最後的位置（主走道上的 x） */
  x: number;
  arrested: boolean;
  upstairs: boolean;
  script: PoliceScript;
  count: number;
  /** 這層是不是地面層（大門、警車）與鬧事現場 */
  ground: boolean;
  scene: boolean;
  geo: FloorGeo;
}

/** 畫警察到場的整段過程裡，這一層看得到的部分 */
export function drawArrest(g: Graphics, o: Arrest): void {
  const now = policePhase(o.elapsed, o.script);
  if (!now) return;
  const { phase, k } = now;
  const { geo } = o;
  const lerp = (a: number, b: number, p: number) => a + (b - a) * p;
  const n = Math.min(4, Math.max(2, o.count));
  // 大門在地面層的主走道（下面那條），鬧事在上面那條：中間走中庭通道
  const door = { x: PARK_X - 18, y: geo.bottom };
  const spot = (i: number) => o.x - 22 + i * 18;
  const officer = (x: number, y: number, pose: Pose, face: 1 | -1) => drawFigure(g, x, y, OFFICER_LOOK, pose, o.t, face);
  const rioter = (i: number, x: number, y: number, pose: Pose, face: 1 | -1) => drawFigure(g, x, y, RIOTERS[i % RIOTERS.length]!, pose, o.t + i, face);
  const caught: Pose = o.arrested ? "held" : "walk";
  if (o.ground) {
    const cx = phase === "drive" ? lerp(-60, PARK_X, 1 - (1 - k) * (1 - k)) : phase === "leave" ? lerp(PARK_X, -80, k * k) : PARK_X;
    const open = phase === "enter" || phase === "descend" || (phase === "approach" && !o.upstairs) || (phase === "escort" && !o.upstairs) || (phase === "board" && k < 0.75);
    drawPoliceCar(g, cx, geo.bottom - 4, o.t, open, phase === "drive" || phase === "leave");
  }
  // 整列人沿路線前進：第 j 個落後 j×GAP；走到終點（手扶梯、車門）就不畫了
  const line = (path: Pt[], p: number, members: ((x: number, y: number, face: 1 | -1) => void)[]) => {
    const total = pathLength(path) + members.length * GAP;
    members.forEach((draw, j) => {
      const d = p * total - j * GAP;
      if (d <= 0 || d >= pathLength(path)) return;
      const at = walkPath(path, d);
      draw(at.x, at.y, at.face);
    });
  };
  const officers = [0, 1].map(() => (x: number, y: number, face: 1 | -1) => officer(x, y, "walk", face));
  const column = [
    (x: number, y: number, face: 1 | -1) => officer(x, y, o.arrested ? "escort" : "walk", face),
    ...Array.from({ length: n }, (_, i) => (x: number, y: number, face: 1 | -1) => rioter(i, x, y, caught, face)),
    (x: number, y: number, face: 1 | -1) => officer(x, y, o.arrested ? "escort" : "block", face),
  ];
  const upToSpot = fromStair(geo, o.x - 46);
  const toDoor = [door, { x: geo.stair.x, y: geo.bottom }, geo.stair];
  const fromDoor = (x: number): Pt[] => [door, { x: geo.stair.x, y: geo.bottom }, { x: geo.stair.x, y: geo.top }, { x, y: geo.top }];
  const waiting = () => {
    for (let i = 0; i < n; i++) rioter(i, spot(i), geo.top + (i % 2) * 7, "yell", -1);
  };
  if (o.ground && o.upstairs) {
    if (phase === "enter") line(toDoor, k, officers);
    if (phase === "descend") line([...toDoor].reverse(), k, column);
  }
  if (o.scene) {
    if (phase === "drive" || phase === "enter") waiting();
    if (phase === "approach") {
      waiting();
      const path = o.upstairs ? upToSpot : fromDoor(o.x - 46);
      for (let j = 0; j < 2; j++) {
        const d = k * (pathLength(path) + 20) - j * 20;
        if (d <= 0) continue;
        const at = walkPath(path, d);
        officer(at.x, at.y + (k > 0.9 ? j * 8 : 0), "walk", at.face);
      }
    }
    if (phase === "grab") {
      for (let i = 0; i < n; i++) rioter(i, spot(i) + Math.sin(o.t * 14 + i) * 2, geo.top + (i % 2) * 7, o.arrested ? "held" : "stand", -1);
      for (let j = 0; j < 2; j++) officer(o.arrested ? spot(j) - 12 : o.x - 46 - j * 20, geo.top + j * 8, "block", 1);
    }
    if (phase === "escort") line(o.upstairs ? [...upToSpot].reverse() : fromDoor(o.x + 30).reverse(), k, column);
  }
  if (o.ground && phase === "board") {
    if (o.arrested) {
      // 一個一個被塞進後座
      for (let i = 0; i < n; i++) {
        const gone = k * (n + 0.5) - i;
        if (gone >= 1) continue;
        rioter(i, lerp(door.x + 14 + i * 13, door.x, Math.max(0, gone)), geo.bottom - Math.max(0, gone) * 6, "held", -1);
      }
      officer(door.x + 12, geo.bottom + 8, "escort", -1);
      officer(lerp(door.x + 20 + n * 13, door.x + 30, k), geo.bottom + 8, "walk", -1);
    } else {
      // 只能勸離：人自己走出大門
      for (let i = 0; i < n; i++) rioter(i, lerp(door.x + 14 + i * 13, -40, k), geo.bottom + 10, "walk", -1);
      officer(door.x + 10, geo.bottom, "block", -1);
      officer(door.x + 34, geo.bottom + 6, "stand", -1);
    }
  }
}
