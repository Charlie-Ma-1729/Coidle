// 賽道的世界座標與攝影機投影（公尺；x 東、y 北、z 上）。轉播與賽馬場事業場景共用。
import type { Venue } from "@coidle/shared";

export interface V3 {
  x: number;
  y: number;
  z: number;
}
export const v3 = (x: number, y: number, z = 0): V3 => ({ x, y, z });

export const TRACK_WIDTH = 22;
/** 一個橫向車道的寬度 */
export const LANE_M = 1.6;

export interface Track {
  lap: number;
  straight: number;
  radius: number;
  /** 終點線的 x（左向跑道時） */
  finishX: number;
  /** 右向跑道＝左右鏡射 */
  mirror: 1 | -1;
}

export function trackOf(v: Pick<Venue, "lap" | "straight" | "turn">): Track {
  const radius = (v.lap - 2 * v.straight) / (2 * Math.PI);
  return { lap: v.lap, straight: v.straight, radius, finishX: v.straight / 2 - 40, mirror: v.turn === "left" ? 1 : -1 };
}

export interface Pose {
  pos: V3;
  /** 前進方向（單位向量） */
  dir: V3;
  /** 指向場外（單位向量） */
  out: V3;
  turning: boolean;
}

/** u＝從終點線往前沿賽道走的距離；off＝離內欄的公尺數 */
export function poseAt(tr: Track, u: number, off: number): Pose {
  const { straight: S, radius: R, finishX: F, mirror } = tr;
  const arc = Math.PI * R;
  let d = ((u % tr.lap) + tr.lap) % tr.lap;
  let x = 0;
  let y = 0;
  let dx = 1;
  let dy = 0;
  let turning = false;
  const lead = S / 2 - F;
  if (d < lead) {
    x = F + d;
    y = -off;
  } else if ((d -= lead) < arc) {
    const a = -Math.PI / 2 + d / R;
    x = S / 2 + Math.cos(a) * (R + off);
    y = R + Math.sin(a) * (R + off);
    dx = -Math.sin(a);
    dy = Math.cos(a);
    turning = true;
  } else if ((d -= arc) < S) {
    x = S / 2 - d;
    y = 2 * R + off;
    dx = -1;
  } else if ((d -= S) < arc) {
    const a = Math.PI / 2 + d / R;
    x = -S / 2 + Math.cos(a) * (R + off);
    y = R + Math.sin(a) * (R + off);
    dx = -Math.sin(a);
    dy = Math.cos(a);
    turning = true;
  } else {
    d -= arc;
    x = -S / 2 + d;
    y = -off;
  }
  // 前進方向右手邊是場外（左向跑道）
  const out = v3(dy, -dx);
  return { pos: v3(x * mirror, y), dir: v3(dx * mirror, dy), out: v3(out.x * mirror, out.y), turning };
}

export interface Camera {
  pos: V3;
  target: V3;
  /** 焦距（以畫面寬度為單位） */
  zoom: number;
}

export interface Projector {
  /** 回傳 [螢幕x, 螢幕y, 深度, 每公尺像素]；在鏡頭後面回傳 null */
  point(p: V3): [number, number, number, number] | null;
  /** 多邊形（先裁掉鏡頭後面的部分） */
  poly(pts: V3[]): number[] | null;
}

const NEAR = 0.6;

export function projector(cam: Camera, w: number, h: number): Projector {
  let fx = cam.target.x - cam.pos.x;
  let fy = cam.target.y - cam.pos.y;
  let fz = cam.target.z - cam.pos.z;
  const fl = Math.hypot(fx, fy, fz) || 1;
  fx /= fl;
  fy /= fl;
  fz /= fl;
  let rx = fy;
  let ry = -fx;
  const rl = Math.hypot(rx, ry) || 1;
  rx /= rl;
  ry /= rl;
  const ux = ry * fz;
  const uy = -rx * fz;
  const uz = rx * fy - ry * fx;
  const f = cam.zoom * w;
  const toCam = (p: V3): [number, number, number] => {
    const dx = p.x - cam.pos.x;
    const dy = p.y - cam.pos.y;
    const dz = p.z - cam.pos.z;
    return [dx * rx + dy * ry, dx * ux + dy * uy + dz * uz, dx * fx + dy * fy + dz * fz];
  };
  const screen = (c: [number, number, number]): [number, number] => [w / 2 + (f * c[0]) / c[2], h / 2 - (f * c[1]) / c[2]];
  return {
    point(p) {
      const c = toCam(p);
      if (c[2] < NEAR) return null;
      const [sx, sy] = screen(c);
      return [sx, sy, c[2], f / c[2]];
    },
    poly(pts) {
      const cs = pts.map(toCam);
      const out: [number, number, number][] = [];
      for (let i = 0; i < cs.length; i++) {
        const a = cs[i]!;
        const b = cs[(i + 1) % cs.length]!;
        if (a[2] >= NEAR) out.push(a);
        if (a[2] >= NEAR !== b[2] >= NEAR) {
          const k = (NEAR - a[2]) / (b[2] - a[2]);
          out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, NEAR]);
        }
      }
      return out.length < 3 ? null : out.flatMap(screen);
    },
  };
}
