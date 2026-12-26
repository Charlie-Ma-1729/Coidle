// 用立體骨架畫馬與騎手：每個部位都投影到畫面上，所以任何鏡位、任何角度都成立。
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
}

const shade = (hex: string, k: number): number => {
  const n = parseInt(hex.slice(1), 16);
  const c = (s: number) => Math.min(255, Math.round(((n >> s) & 255) * k));
  return (c(16) << 16) | (c(8) << 8) | c(0);
};

interface Part {
  a: V3;
  b: V3;
  r: number;
  color: number;
}

export function drawHorse(g: Graphics, pj: Projector, at: V3, dir: V3, look: HorseLook): void {
  const side = v3(-dir.y, dir.x);
  const G = look.gallop;
  const bob = Math.sin(look.phase * Math.PI * 2) * 0.08 * G;
  const P = (x: number, y: number, z: number): V3 => v3(at.x + dir.x * x + side.x * y, at.y + dir.y * x + side.y * y, z + bob);
  const coat = shade(look.coat, 1);
  const dark = shade(look.coat, 0.68);
  const hair = shade(look.coat, 0.4);
  const parts: Part[] = [];
  const add = (a: V3, b: V3, r: number, color: number) => parts.push({ a, b, r, color });

  add(P(-0.72, 0, 1.33), P(0.6, 0, 1.36), 0.34, coat);
  add(P(-0.72, 0, 1.4), P(-0.6, 0, 1.4), 0.4, coat);
  add(P(0.62, 0, 1.45), P(1.18, 0, 1.92 - 0.12 * G), 0.17, coat);
  add(P(1.18, 0, 1.94 - 0.12 * G), P(1.55, 0, 1.66 - 0.08 * G), 0.12, coat);
  add(P(1.16, 0.07, 2.02 - 0.12 * G), P(1.14, 0.09, 2.16 - 0.12 * G), 0.035, dark);
  add(P(1.16, -0.07, 2.02 - 0.12 * G), P(1.14, -0.09, 2.16 - 0.12 * G), 0.035, dark);
  add(P(0.62, 0, 1.68), P(1.1, 0, 2.02 - 0.12 * G), 0.07, hair);
  add(P(-1.0, 0, 1.5), P(-1.45 - 0.2 * G, 0, 1.0 + 0.45 * G), 0.09, hair);

  // 四條腿：後左、後右、前左、前右
  const offs = G > 0.5 ? [0, 0.12, 0.5, 0.62] : [0, 0.5, 0.75, 0.25];
  offs.forEach((o, i) => {
    const front = i >= 2;
    const y = i % 2 === 0 ? 0.2 : -0.2;
    const ph = (look.phase + o) * Math.PI * 2;
    const reach = 0.25 + 0.55 * G;
    const hx = front ? 0.58 : -0.66;
    const foot = P(hx + Math.sin(ph) * reach, y, Math.max(0, Math.cos(ph)) * (0.12 + 0.45 * G) + 0.04);
    const kx = hx + Math.sin(ph) * reach * 0.45 + (front ? 0.08 : -0.16) * (1 + Math.max(0, Math.cos(ph)));
    const knee = P(kx, y, 0.62 + Math.max(0, Math.cos(ph)) * 0.22 * G);
    add(P(hx, y, 1.22), knee, 0.1, i % 2 === 0 ? coat : dark);
    add(knee, foot, 0.06, i % 2 === 0 ? dark : hair);
  });

  if (look.rider) {
    const silk = shade(look.silk, 1);
    const up = 0.14 * G;
    add(P(0.05, 0.3, 1.82 + up), P(0.36, 0.34, 1.46), 0.09, 0xf4f4f4);
    add(P(0.05, -0.3, 1.82 + up), P(0.36, -0.34, 1.46), 0.09, 0xf4f4f4);
    add(P(0.02, 0, 1.9 + up), P(0.55, 0, 2.08 + up), 0.19, silk);
    add(P(0.45, 0.2, 2.05 + up), P(0.92, 0.16, 1.72), 0.055, silk);
    add(P(0.45, -0.2, 2.05 + up), P(0.92, -0.16, 1.72), 0.055, silk);
    add(P(0.68, 0, 2.3 + up), P(0.7, 0, 2.31 + up), 0.15, silk);
    add(P(0.75, 0, 2.24 + up), P(0.77, 0, 2.23 + up), 0.09, 0xe9b98f);
  }

  // 影子
  const shadow = pj.poly([P(-1.1, 0.35, 0), P(1.1, 0.35, 0), P(1.1, -0.35, 0), P(-1.1, -0.35, 0)].map((p) => v3(p.x, p.y, 0.01)));
  if (shadow) g.poly(shadow).fill({ color: 0x000000, alpha: 0.22 });

  // 由遠到近畫
  const drawn = parts.flatMap((p) => {
    const a = pj.point(p.a);
    const b = pj.point(p.b);
    return a && b ? [{ a, b, r: p.r, color: p.color, depth: (a[2] + b[2]) / 2 }] : [];
  });
  drawn.sort((x, y) => y.depth - x.depth);
  for (const d of drawn) {
    const width = Math.max(1, d.r * (d.a[3] + d.b[3]));
    g.moveTo(d.a[0], d.a[1]).lineTo(d.b[0] + 0.01, d.b[1]).stroke({ width, color: d.color, cap: "round" });
  }
}
