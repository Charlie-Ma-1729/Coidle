// 用立體骨架畫馬與騎手：每個部位都投影到畫面上，所以任何鏡位、任何角度都成立。
// 部位是兩端粗細不同的圓角段（大腿粗、管骨細），由遠到近畫；鏡頭拉近才畫五官、馬具與服飾細節。
import type { Graphics } from "pixi.js";
import { v3, type Projector, type V3 } from "./world";

export interface HorseLook {
  coat: string;
  silk: string;
  /** 0–1 的步伐相位 */
  phase: number;
  /** 奔跑程度：0 走步、1 襲步 */
  gallop: number;
  rider: boolean;
  /** 馬號：決定白章、白襪與勝負服花紋 */
  no?: number;
}

const shade = (hex: string, k: number): number => {
  const n = parseInt(hex.slice(1), 16);
  const c = (s: number) => Math.min(255, Math.round(((n >> s) & 255) * k));
  return (c(16) << 16) | (c(8) << 8) | c(0);
};

interface Part {
  a: V3;
  b: V3;
  ra: number;
  rb: number;
  color: number;
  /** 上緣的反光色（立體感） */
  light?: number;
  /** 排序時往鏡頭靠多少（公尺），給貼在表面的小東西 */
  bias: number;
}

/** 螢幕上一公尺超過這麼多像素才畫細節 */
const DETAIL_PX = 22;

function capsule(g: Graphics, ax: number, ay: number, ar: number, bx: number, by: number, br: number, color: number): void {
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len > 0.5) {
    const nx = -dy / len;
    const ny = dx / len;
    g.poly([ax + nx * ar, ay + ny * ar, bx + nx * br, by + ny * br, bx - nx * br, by - ny * br, ax - nx * ar, ay - ny * ar]).fill(color);
  }
  g.circle(ax, ay, ar).fill(color);
  g.circle(bx, by, br).fill(color);
}

export function drawHorse(g: Graphics, pj: Projector, at: V3, dir: V3, look: HorseLook): void {
  const side = v3(-dir.y, dir.x);
  const G = look.gallop;
  const no = look.no ?? 1;
  const bob = Math.sin(look.phase * Math.PI * 2) * 0.08 * G;
  const P = (x: number, y: number, z: number): V3 => v3(at.x + dir.x * x + side.x * y, at.y + dir.y * x + side.y * y, z + bob);
  /** 地面上的點不跟著身體起伏 */
  const Q = (x: number, y: number, z: number): V3 => v3(at.x + dir.x * x + side.x * y, at.y + dir.y * x + side.y * y, z);

  const coat = shade(look.coat, 1);
  const sheen = shade(look.coat, 1.22);
  const far = shade(look.coat, 0.74);
  const point = shade(look.coat, 0.5);
  const hair = shade(look.coat, 0.32);
  const hoof = 0x1c1410;
  const white = 0xf1ece2;

  const centre = pj.point(P(0, 0, 1.3));
  if (!centre) return;
  const detail = centre[3] > DETAIL_PX;

  const parts: Part[] = [];
  const add = (a: V3, b: V3, ra: number, rb: number, color: number, light?: number, bias = 0) => parts.push({ a, b, ra, rb, color, light, bias });
  const dot = (p: V3, r: number, color: number, bias: number) => add(p, p, r, r, color, undefined, bias);

  // 軀幹：臀、腰腹、胸、鬐甲
  add(P(-0.66, 0, 1.38), P(-0.46, 0, 1.36), 0.4, 0.37, coat, sheen);
  add(P(-0.46, 0, 1.33), P(0.3, 0, 1.3), 0.35, 0.34, coat, sheen);
  add(P(0.3, 0, 1.31), P(0.6, 0, 1.33), 0.35, 0.33, coat, sheen);
  add(P(0.22, 0, 1.52), P(0.56, 0, 1.55), 0.17, 0.16, coat);

  // 頸與頭：衝刺時往前伸低
  const poll = { x: 1.1 + 0.2 * G, z: 2.08 - 0.26 * G };
  const muzzle = { x: poll.x + 0.46 + 0.06 * G, z: poll.z - 0.36 + 0.1 * G };
  add(P(0.58, 0, 1.45), P(poll.x, 0, poll.z - 0.06), 0.27, 0.13, coat, sheen);
  add(P(poll.x, 0, poll.z), P(poll.x + 0.18, 0, poll.z - 0.13), 0.15, 0.135, coat, sheen, 0.02);
  add(P(poll.x + 0.16, 0, poll.z - 0.12), P(muzzle.x, 0, muzzle.z), 0.12, 0.075, coat, undefined, 0.03);
  add(P(muzzle.x - 0.04, 0, muzzle.z + 0.01), P(muzzle.x + 0.02, 0, muzzle.z - 0.03), 0.082, 0.07, point, undefined, 0.05);
  for (const s of [1, -1]) {
    add(P(poll.x - 0.01, 0.07 * s, poll.z + 0.1), P(poll.x - 0.05, 0.11 * s, poll.z + 0.27), 0.045, 0.008, s > 0 ? coat : far);
    if (!detail) continue;
    dot(P(poll.x + 0.14, 0.13 * s, poll.z - 0.08), 0.028, 0x120c08, 0.09);
    dot(P(muzzle.x + 0.01, 0.065 * s, muzzle.z), 0.018, 0x0a0605, 0.09);
  }
  // 白章：依馬號有的有、有的沒有
  if (no % 3 === 0) add(P(poll.x + 0.13, 0, poll.z + 0.02), P(muzzle.x - 0.06, 0, muzzle.z + 0.08), 0.04, 0.028, white, undefined, 0.13);
  else if (no % 3 === 1) add(P(poll.x + 0.14, 0, poll.z), P(poll.x + 0.18, 0, poll.z - 0.04), 0.04, 0.02, white, undefined, 0.13);

  // 鬃毛與前髮：一撮一撮，跑起來往後飄
  const strands = detail ? 9 : 4;
  for (let i = 0; i < strands; i++) {
    const k = i / (strands - 1);
    const x = 0.55 + (poll.x - 0.55) * k;
    const z = 1.66 + (poll.z + 0.07 - 1.66) * k;
    const flap = Math.sin(look.phase * Math.PI * 4 + i) * 0.04 * G;
    add(P(x, 0, z), P(x - 0.14 - 0.12 * G, 0.07, z - 0.08 + 0.1 * G + flap), 0.06, 0.008, hair, undefined, 0.1);
  }
  add(P(poll.x + 0.02, 0, poll.z + 0.13), P(poll.x + 0.13 - 0.22 * G, 0.03, poll.z + 0.03 + 0.08 * G), 0.04, 0.008, hair, undefined, 0.14);

  // 尾巴：根部加三股毛
  const bend = P(-1.2 - 0.14 * G, 0, 1.42 + 0.16 * G);
  add(P(-0.98, 0, 1.55), bend, 0.1, 0.11, hair);
  for (const [i, y] of [-0.09, 0, 0.09].entries()) {
    const wave = Math.sin(look.phase * Math.PI * 2 + i * 1.6) * 0.08 * (0.4 + G);
    add(bend, P(-1.34 - 0.5 * G - Math.abs(y), y, 0.72 + 0.72 * G + wave), 0.085, 0.01, i === 1 ? point : hair);
  }

  // 四條腿：後左、後右、前左、前右；大腿→膝／飛節→球節→蹄
  const offs = G > 0.5 ? [0, 0.12, 0.5, 0.62] : [0, 0.5, 0.75, 0.25];
  offs.forEach((o, i) => {
    const front = i >= 2;
    const s = i % 2 === 0 ? 1 : -1;
    const y = 0.19 * s;
    const body = s > 0 ? coat : far;
    const ph = (look.phase + o) * Math.PI * 2;
    const reach = 0.22 + 0.62 * G;
    const lift = Math.max(0, Math.cos(ph));
    const hx = front ? 0.52 : -0.62;
    const fx = hx + Math.sin(ph) * reach;
    const fz = lift * (0.1 + 0.5 * G);
    const top = P(hx, y, front ? 1.22 : 1.3);
    // 前膝抬腿時往前頂；後腿的飛節永遠朝後
    const jx = hx + Math.sin(ph) * reach * 0.45 + (front ? 0.04 + lift * 0.22 : -0.2 - lift * 0.06);
    const joint = P(jx, y, (front ? 0.66 : 0.72) + lift * 0.22 * G);
    const fetlock = Q(fx - 0.05 - (front ? lift * 0.14 * G : 0), y, fz + 0.17);
    const foot = Q(fx, y, fz + 0.055);
    if (front) add(P(hx - 0.04, y * 0.85, 1.42), top, 0.19, 0.15, body);
    else add(P(hx - 0.02, y * 0.85, 1.45), P(hx + 0.02, y, 1.18), 0.27, 0.19, body);
    add(top, joint, front ? 0.13 : 0.17, 0.066, body);
    const sock = (no + i) % 4 === 0;
    const shin = sock ? white : s > 0 ? point : hair;
    add(joint, fetlock, 0.056, 0.044, shin);
    if (detail) dot(joint, 0.07, s > 0 ? point : hair, 0);
    add(fetlock, foot, 0.048, 0.044, shin);
    add(foot, Q(fx + 0.07, y, fz + 0.035), 0.062, 0.07, hoof);
  });

  // 馬具：號碼布、鞍、腹帶、水勒與韁繩
  const cloth = shade(look.silk, 1);
  for (const s of [1, -1]) {
    add(P(-0.2, 0.33 * s, 1.5), P(0.24, 0.33 * s, 1.5), 0.15, 0.15, 0xffffff, undefined, 0.04);
    add(P(-0.12, 0.45 * s, 1.5), P(0.16, 0.45 * s, 1.5), 0.075, 0.075, cloth, undefined, 0.07);
    if (!detail) continue;
    add(P(0.3, 0.3 * s, 1.56), P(0.34, 0.26 * s, 1.0), 0.028, 0.028, 0x3a2416, undefined, 0.08);
    add(P(poll.x + 0.04, 0.14 * s, poll.z + 0.02), P(muzzle.x - 0.1, 0.085 * s, muzzle.z + 0.05), 0.016, 0.016, 0x241608, undefined, 0.11);
    add(P(muzzle.x - 0.11, 0.09 * s, muzzle.z + 0.08), P(muzzle.x - 0.08, 0.085 * s, muzzle.z - 0.06), 0.016, 0.016, 0x241608, undefined, 0.11);
  }
  add(P(-0.14, 0, 1.68), P(0.2, 0, 1.7), 0.08, 0.07, 0x3a2416, undefined, 0.05);

  if (look.rider) {
    const silk = shade(look.silk, 1);
    const silkDark = shade(look.silk, 0.72);
    // 勝負服第二色：淺色服配深色花紋
    const n = parseInt(look.silk.slice(1), 16);
    const bright = ((n >> 16) & 255) * 0.3 + ((n >> 8) & 255) * 0.6 + (n & 255) * 0.1 > 150;
    const trim = bright ? 0x23304f : 0xf6f6f6;
    const breeches = 0xf4f4f4;
    const skin = 0xe9b98f;
    const boot = 0x15151b;
    const mix = (walk: number, run: number): number => walk + (run - walk) * G;
    // 走步時坐直，衝刺時蹲低前傾
    const hip = { x: mix(0, -0.06), z: mix(1.86, 2.06) };
    const chest = { x: mix(0.1, 0.5), z: mix(2.34, 2.22) };
    const head = { x: mix(0.16, 0.78), z: mix(2.66, 2.38) };
    const hand = { x: mix(0.6, 0.98), z: 1.86 };
    const spine = (k: number, y: number, lift: number): V3 => P(hip.x + (chest.x - hip.x) * k, y, hip.z + (chest.z - hip.z) * k + lift);
    for (const s of [1, -1]) {
      const knee = P(mix(0.36, 0.38), 0.34 * s, mix(1.58, 1.82));
      const ankle = P(mix(0.22, 0.04), 0.36 * s, mix(1.12, 1.46));
      add(P(hip.x, 0.14 * s, hip.z), knee, 0.12, 0.085, breeches, undefined, 0.06);
      add(knee, ankle, 0.08, 0.05, breeches, undefined, 0.09);
      add(P(mix(0.27, 0.12), 0.355 * s, mix(1.32, 1.62)), ankle, 0.064, 0.056, boot, undefined, 0.11);
      add(ankle, P(mix(0.34, 0.17), 0.36 * s, mix(1.09, 1.43)), 0.054, 0.042, boot, undefined, 0.11);
      const shoulder = P(chest.x, 0.2 * s, chest.z);
      const elbow = P(mix(0.18, 0.58), 0.27 * s, mix(2.0, 1.94));
      const fist = P(hand.x, 0.12 * s, hand.z);
      add(shoulder, elbow, 0.085, 0.066, s > 0 ? silk : silkDark, undefined, 0.08);
      add(elbow, fist, 0.064, 0.048, s > 0 ? silk : silkDark, undefined, 0.1);
      if (detail) {
        // 袖章、手套、韁繩與鐙革
        dot(v3((shoulder.x + elbow.x) / 2, (shoulder.y + elbow.y) / 2, (shoulder.z + elbow.z) / 2), 0.082, trim, 0.09);
        dot(fist, 0.052, 0x2a2a30, 0.12);
        add(fist, P(muzzle.x - 0.1, 0.09 * s, muzzle.z), 0.012, 0.012, 0x2b1a0c, undefined, 0.04);
        add(P(0.24, 0.32 * s, 1.66), ankle, 0.012, 0.012, 0xb9bcc4, undefined, 0.05);
      }
    }
    add(P(hip.x, 0, hip.z), P(hip.x + 0.02, 0, hip.z + 0.03), 0.17, 0.16, breeches, undefined, 0.04);
    add(spine(0.08, 0, 0.06), P(chest.x, 0, chest.z), 0.15, 0.2, silk, shade(look.silk, 1.25), 0.07);
    if (detail) {
      // 胸前花紋：依馬號分環帶、縱條、星點
      for (const s of [1, -1]) {
        if (no % 3 === 0) add(spine(0.35, 0.18 * s, 0), spine(0.65, 0.19 * s, 0), 0.04, 0.04, trim, undefined, 0.14);
        else if (no % 3 === 1) add(spine(0.1, 0.13 * s, 0.1), spine(1, 0.17 * s, 0.02), 0.028, 0.028, trim, undefined, 0.14);
        else for (const k of [0.3, 0.62]) dot(spine(k, 0.19 * s, 0.04), 0.038, trim, 0.14);
      }
      add(P(chest.x + 0.04, 0, chest.z + 0.08), P(head.x - 0.05, 0, head.z - 0.08), 0.062, 0.058, skin, undefined, 0.08);
    }
    // 臉、頭盔帽、帽舌、風鏡
    add(P(head.x, 0, head.z), P(head.x + 0.03, 0, head.z - 0.03), 0.11, 0.1, skin, undefined, 0.1);
    add(P(head.x - 0.03, 0, head.z + 0.06), P(head.x + 0.04, 0, head.z + 0.06), 0.128, 0.122, silk, shade(look.silk, 1.3), 0.13);
    add(P(head.x + 0.1, 0, head.z + 0.05), P(head.x + 0.2, 0, head.z + 0.02), 0.05, 0.022, trim, undefined, 0.16);
    if (detail) {
      for (const s of [1, -1]) add(P(head.x + 0.1, 0.045 * s, head.z - 0.01), P(head.x + 0.06, 0.11 * s, head.z - 0.01), 0.032, 0.022, 0x1a2a3a, undefined, 0.18);
      const swing = Math.max(0, Math.sin(look.phase * Math.PI * 2)) * 0.3 * G;
      add(P(hand.x - 0.05, -0.15, hand.z), P(hand.x - 0.62, -0.3, hand.z + 0.12 + swing), 0.014, 0.008, 0x101010, undefined, 0.05);
    }
  }

  // 影子
  const shadow = pj.poly([Q(-1.15, 0.2, 0.01), Q(-0.7, 0.44, 0.01), Q(0.6, 0.44, 0.01), Q(1.15, 0.2, 0.01), Q(1.15, -0.2, 0.01), Q(0.6, -0.44, 0.01), Q(-0.7, -0.44, 0.01), Q(-1.15, -0.2, 0.01)]);
  if (shadow) g.poly(shadow).fill({ color: 0x000000, alpha: 0.24 });

  // 由遠到近畫
  const drawn = parts.flatMap((p) => {
    const a = pj.point(p.a);
    const b = pj.point(p.b);
    return a && b ? [{ a, b, p, depth: (a[2] + b[2]) / 2 - p.bias }] : [];
  });
  drawn.sort((x, y) => y.depth - x.depth);
  for (const { a, b, p } of drawn) {
    const ar = Math.max(0.5, p.ra * a[3]);
    const br = Math.max(0.5, p.rb * b[3]);
    capsule(g, a[0], a[1], ar, b[0], b[1], br, p.color);
    if (p.light !== undefined && detail) capsule(g, a[0], a[1] - ar * 0.42, ar * 0.42, b[0], b[1] - br * 0.42, br * 0.42, p.light);
  }
}
