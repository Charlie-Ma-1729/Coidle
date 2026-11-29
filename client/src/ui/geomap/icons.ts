/**
 * 圖釘與移動物件的向量圖示（用 Pixi Graphics 直接畫，不用圖檔）。
 * 座標是以圖示中心為原點、半徑約 1 的單位；s＝實際半徑（像素）。flip 左右鏡射、rot 旋轉（弧度）。
 */
import type { Graphics } from "pixi.js";
import type { GeoIcon } from "./types";

export interface IconOpts {
  flip?: boolean;
  rot?: number;
  /** 圖示上「挖空」的顏色（窗戶、門），預設深藍 */
  hole?: number;
}

type Pts = number[];

export function drawIcon(g: Graphics, icon: GeoIcon, x: number, y: number, s: number, color: number, o: IconOpts = {}): void {
  const cos = Math.cos(o.rot ?? 0);
  const sin = Math.sin(o.rot ?? 0);
  const fx = o.flip ? -1 : 1;
  const hole = o.hole ?? 0x0b1226;
  const tx = (px: number, py: number): [number, number] => {
    const a = px * fx;
    return [x + (a * cos - py * sin) * s, y + (a * sin + py * cos) * s];
  };
  const poly = (pts: Pts, c = color, a = 1): void => {
    const out: number[] = [];
    for (let i = 0; i < pts.length; i += 2) out.push(...tx(pts[i]!, pts[i + 1]!));
    g.poly(out, true).fill({ color: c, alpha: a });
  };
  const rect = (rx: number, ry: number, rw: number, rh: number, c = color): void => poly([rx, ry, rx + rw, ry, rx + rw, ry + rh, rx, ry + rh], c);
  const circ = (cx: number, cy: number, r: number, c = color): void => {
    const [px, py] = tx(cx, cy);
    g.circle(px, py, r * s).fill({ color: c });
  };
  const line = (pts: Pts, w = 0.2, c = color): void => {
    const [x0, y0] = tx(pts[0]!, pts[1]!);
    g.moveTo(x0, y0);
    for (let i = 2; i < pts.length; i += 2) {
      const [px, py] = tx(pts[i]!, pts[i + 1]!);
      g.lineTo(px, py);
    }
    g.stroke({ width: Math.max(1, w * s), color: c, cap: "round", join: "round" });
  };

  switch (icon) {
    case "dot":
      circ(0, 0, 0.55);
      break;
    case "truck":
      rect(-1.05, -0.55, 1.35, 0.95);
      poly([0.38, -0.2, 0.85, -0.2, 1.1, 0.12, 1.1, 0.4, 0.38, 0.4]);
      circ(-0.5, 0.52, 0.27);
      circ(0.65, 0.52, 0.27);
      circ(-0.5, 0.52, 0.1, hole);
      circ(0.65, 0.52, 0.1, hole);
      break;
    case "box":
      rect(-0.75, -0.75, 1.5, 1.5);
      rect(-0.08, -0.75, 0.16, 1.5, hole);
      break;
    case "bolt":
      poly([0.25, -1, -0.65, 0.15, -0.05, 0.15, -0.3, 1, 0.65, -0.25, 0.05, -0.25]);
      break;
    case "plant":
      poly([-1, 0.9, -1, -0.1, -0.35, -0.5, -0.35, -0.1, 0.3, -0.5, 0.3, -0.1, 1, -0.1, 1, 0.9]);
      rect(0.45, -1, 0.35, 0.95);
      rect(-0.6, 0.35, 0.28, 0.3, hole);
      rect(-0.1, 0.35, 0.28, 0.3, hole);
      rect(0.4, 0.35, 0.28, 0.3, hole);
      break;
    case "hotel":
      rect(-0.62, -0.95, 1.24, 1.9);
      for (const wy of [-0.65, -0.2, 0.25]) {
        rect(-0.4, wy, 0.25, 0.2, hole);
        rect(0.15, wy, 0.25, 0.2, hole);
      }
      rect(-0.15, 0.62, 0.3, 0.33, hole);
      break;
    case "onsen":
      poly([-0.95, 0.15, 0.95, 0.15, 0.7, 0.8, -0.7, 0.8]);
      line([-0.5, -0.1, -0.7, -0.45, -0.3, -0.75, -0.5, -1], 0.17);
      line([0, -0.1, -0.2, -0.45, 0.2, -0.75, 0, -1], 0.17);
      line([0.5, -0.1, 0.3, -0.45, 0.7, -0.75, 0.5, -1], 0.17);
      break;
    case "warehouse":
      poly([-1, -0.1, 0, -0.95, 1, -0.1, 1, 0.9, -1, 0.9]);
      rect(-0.45, 0.1, 0.9, 0.8, hole);
      rect(-0.45, 0.4, 0.9, 0.12, color);
      break;
    case "port":
      line([0, -0.7, 0, 0.8], 0.2);
      line([-0.45, -0.25, 0.45, -0.25], 0.2);
      line([-0.85, 0.15, -0.5, 0.65, 0, 0.9, 0.5, 0.65, 0.85, 0.15], 0.2);
      circ(0, -0.8, 0.22);
      break;
    case "ship":
      poly([-1, 0.1, 1, 0.1, 0.65, 0.75, -0.65, 0.75]);
      rect(-0.45, -0.4, 0.8, 0.5);
      rect(0.1, -0.85, 0.22, 0.45);
      break;
    case "plane":
      poly([1.05, 0, 0.1, -0.2, -0.2, -1, -0.5, -1, -0.35, -0.15, -0.9, -0.15, -1.05, -0.45, -1.2, -0.45, -1.05, 0, -1.2, 0.45, -1.05, 0.45, -0.9, 0.15, -0.35, 0.15, -0.5, 1, -0.2, 1, 0.1, 0.2]);
      break;
    case "flag":
      line([-0.55, -0.95, -0.55, 0.95], 0.2);
      poly([-0.5, -0.9, 0.9, -0.45, -0.5, 0.05]);
      break;
    case "star": {
      const p: number[] = [];
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 1 : 0.42;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        p.push(Math.cos(a) * r, Math.sin(a) * r);
      }
      poly(p);
      break;
    }
    case "house":
      poly([-1, -0.05, 0, -0.95, 1, -0.05, 0.75, -0.05, 0.75, 0.9, -0.75, 0.9, -0.75, -0.05]);
      rect(-0.2, 0.3, 0.4, 0.6, hole);
      break;
    case "alert":
      poly([0, -1, 1, 0.85, -1, 0.85]);
      rect(-0.09, -0.35, 0.18, 0.7, hole);
      circ(0, 0.58, 0.11, hole);
      break;
    case "drill":
      line([-0.8, 0.9, 0, -0.9, 0.8, 0.9], 0.2);
      line([-0.45, 0.2, 0.45, 0.2], 0.16);
      line([-0.2, -0.45, 0.2, -0.45], 0.16);
      line([0, 0.9, 0, 0.2], 0.16);
      break;
    case "sun": {
      circ(0, 0, 0.45);
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        line([Math.cos(a) * 0.72, Math.sin(a) * 0.72, Math.cos(a) * 1, Math.sin(a) * 1], 0.16);
      }
      break;
    }
    case "wind": {
      line([0, -0.2, 0, 0.95], 0.18);
      circ(0, -0.2, 0.17);
      for (let i = 0; i < 3; i++) {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / 3;
        line([0, -0.2, Math.cos(a) * 0.95, -0.2 + Math.sin(a) * 0.95], 0.17);
      }
      break;
    }
  }
}
