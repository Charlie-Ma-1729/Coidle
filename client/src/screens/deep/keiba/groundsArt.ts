// 賽馬場園區裡看台、攤位街、停車接駁三區的畫法，以及園區外圍的行道樹。每幀重畫（Pixi Graphics）。
import type { Graphics } from "pixi.js";
import { darken, lighten } from "../../../stage/color";

const SHIRTS = [0xd9534f, 0x4f8fe3, 0x52b788, 0xf0c040, 0xe05fa2, 0x8a5ff0, 0xf2efe6];
const SKIN = 0xf0c8a0;
const hash = (n: number): number => Math.abs(Math.sin(n * 91.7) * 24634.6345) % 1;

const head = (g: Graphics, x: number, y: number, shirt: number, step = 0): void => {
  g.ellipse(x + 2, y + 4, 4, 1.5).fill({ color: 0x000000, alpha: 0.25 });
  g.rect(x, y - 9, 4, 4).fill(SKIN).rect(x, y - 10, 4, 2).fill(0x3a2a20).rect(x - 1, y - 5, 6, 6).fill(shirt).rect(x + step, y + 1, 1, 3).fill(0x1c1c28).rect(x + 3 - step, y + 1, 1, 3).fill(0x1c1c28);
};
const tree = (g: Graphics, x: number, y: number, k: number): void => {
  const c = [0x3f7a34, 0x4a8a3c, 0x356a2e][k % 3]!;
  g.ellipse(x, y + 1, 8, 3).fill({ color: 0x000000, alpha: 0.22 });
  g.rect(x - 1, y - 8, 3, 9).fill(0x6a4a30);
  g.circle(x, y - 13, 8).fill(c).circle(x - 5, y - 9, 5).fill(c).circle(x + 5, y - 9, 5).fill(darken(c, 0.15)).circle(x - 2, y - 16, 4).fill(lighten(c, 0.18));
};

/** 園區外圍：草地、碎石步道與行道樹（畫面比版面寬或高時不留空白） */
export function drawSurround(g: Graphics, W: number, H: number): void {
  const P = 360;
  g.rect(-P, -P, W + P * 2, H + P * 2).fill(0x2f5a34);
  for (let k = 0; k < 500; k++) g.rect(-P + hash(k) * (W + P * 2), -P + hash(k + 999) * (H + P * 2), 2, 2).fill(k % 2 ? 0x3a6b3f : 0x28502e);
  g.rect(-9, -9, W + 18, H + 18).stroke({ width: 5, color: 0xa89a78 });
  for (let x = -P; x < W + P; x += 26) {
    for (const [y, k] of [[-22, 0], [H + 34, 1], [-64, 2], [H + 78, 0]] as const) tree(g, x + (k % 2) * 11, y, k + Math.floor(x / 26) + P);
  }
  for (let y = 4; y < H; y += 30) {
    for (const [x, k] of [[-24, 0], [W + 24, 1], [-54, 2], [W + 54, 0]] as const) tree(g, x, y + k * 7, k + Math.floor(y / 30));
  }
}

export function drawStand(g: Graphics, x: number, y: number, w: number, h: number, t: number, o: { stands: number; fill: number; racing: boolean }): void {
  g.rect(x, y, w, h).fill(0x565d74);
  const blocks = Math.min(15, o.stands);
  const n = 5;
  const bw = (w - 10) / n;
  const rows = 4;
  const rh = (h - 16) / rows;
  for (let b = 0; b < n; b++) {
    const bx = x + 5 + b * bw;
    const built = blocks > b;
    if (!built) {
      // 還沒蓋：草坡和鷹架
      g.rect(bx, y + 12, bw - 4, h - 16).fill(0x45603c);
      for (let px = bx + 3; px < bx + bw - 6; px += 9) g.rect(px, y + 14, 1, h - 20).fill(0x8a7a50);
      for (let k = 0; k < 3; k++) g.rect(bx + 1, y + 16 + k * 11, bw - 6, 1).fill(0x8a7a50);
      continue;
    }
    for (let row = 0; row < rows; row++) {
      const ry = y + 13 + row * rh;
      g.rect(bx, ry, bw - 4, rh).fill(row % 2 ? 0x8c93a8 : 0x9aa1b6);
      g.rect(bx, ry + rh - 2, bw - 4, 2).fill(0x4a5066);
      const seats = Math.floor((bw - 6) / 5);
      for (let i = 0; i < seats; i++) {
        const px = bx + 2 + i * 5;
        g.rect(px, ry + rh - 5, 4, 3).fill(b % 2 ? 0x3f6fb8 : 0xb8473f);
        if (hash(b * 131 + row * 17 + i) >= o.fill) continue;
        const hop = o.racing ? Math.abs(Math.round(Math.sin(t * 9 + i + row * 2) * 2)) : 0;
        g.rect(px, ry + rh - 7 - hop, 4, 4).fill(SHIRTS[(i + row * 3 + b) % SHIRTS.length]!).rect(px + 1, ry + rh - 10 - hop, 2, 3).fill(SKIN);
        if (o.racing && i % 5 === row) g.rect(px + 4, ry + rh - 11 - hop, 2, 2).fill(0xfffdf4);
      }
    }
    g.rect(bx + bw - 4, y + 12, 4, h - 14).fill(0x6c7288); // 走道階梯
    for (let k = 0; k < (h - 16) / 4; k++) g.rect(bx + bw - 4, y + 13 + k * 4, 4, 1).fill(0xc8ccd8);
  }
  // 雨棚、柱子、旗子、照明
  g.rect(x, y, w, 9).fill(0x9a3a44).rect(x, y + 9, w, 3).fill({ color: 0x000000, alpha: 0.3 });
  for (let px = x; px < x + w - 4; px += 14) g.rect(px, y + 6, 7, 3).fill(0xf2efe6);
  for (let b = 0; b <= n; b++) {
    const px = x + 3 + b * bw;
    g.rect(px, y + 9, 2, h - 9).fill(0xd8dce6);
    const wave = Math.round(Math.sin(t * 4 + b) * 1.5);
    g.rect(px, y - 6, 1, 7).fill(0xd8dce6).poly([px + 1, y - 6, px + 9, y - 4 + wave, px + 1, y - 2]).fill(SHIRTS[b % SHIRTS.length]!);
  }
  g.rect(x, y + h - 3, w, 3).fill(0xf2efe6);
  for (let px = x + 2; px < x + w; px += 7) g.rect(px, y + h - 6, 1, 4).fill(0xf2efe6);
}

export function drawStalls(g: Graphics, x: number, y: number, w: number, h: number, t: number, o: { stalls: { slot: number; color: number; level: number }[]; open: boolean }): void {
  g.rect(x, y, w, h).fill(0xb3a58c);
  for (let j = 0; j * 6 < h; j++) for (let i = 0; i * 10 < w; i++) g.rect(x + i * 10 + (j % 2) * 5, y + j * 6, 1, 5).fill(0x988a72);
  const step = (w - 4) / 10;
  for (let i = 0; i < 10; i++) {
    const px = x + 2 + i * step;
    const s = o.stalls.find((q) => q.slot === i);
    const sw = step - 3;
    if (!s) {
      for (let k = 0; k < sw - 2; k += 5) g.rect(px + 2 + k, y + 8, 3, 1).fill(0x6a5a40).rect(px + 2 + k, y + 31, 3, 1).fill(0x6a5a40);
      g.rect(px + sw / 2 - 1, y + 22, 2, 9).fill(0x6a4a30).rect(px + sw / 2 - 7, y + 14, 14, 9).fill(0xf2efe6).rect(px + sw / 2 - 5, y + 16, 10, 1).fill(0xb8473f).rect(px + sw / 2 - 5, y + 19, 7, 1).fill(0x3a466e);
      continue;
    }
    g.ellipse(px + sw / 2 + 1, y + 32, sw / 2 + 2, 3).fill({ color: 0x000000, alpha: 0.25 });
    g.rect(px + 2, y + 10, sw - 2, 14).fill(0x3a2a20);
    g.rect(px + 2, y + 10, 2, 21).fill(0x8a5a34).rect(px + sw - 2, y + 10, 2, 21).fill(0x8a5a34);
    head(g, px + sw / 2 - 2, y + 22, 0xf2efe6);
    g.rect(px + 1, y + 22, sw, 10).fill(0x9a5a34).rect(px + 1, y + 22, sw, 2).fill(0xd8a86a);
    for (let k = 0; k < Math.floor((sw - 4) / 4); k++) g.rect(px + 3 + k * 4, y + 24, 3, 3).fill([0xf0c040, 0xd9534f, 0x52b788][(k + i) % 3]!);
    g.poly([px - 1, y + 11, px + 3, y + 3, px + sw - 1, y + 3, px + sw + 3, y + 11]).fill(s.color);
    for (let k = 0; k < 3; k++) g.poly([px + 3 + (k * (sw - 6)) / 3, y + 3, px + 3 + (k * (sw - 6)) / 3 + (sw - 6) / 6, y + 3, px - 1 + (k * (sw + 2)) / 3 + (sw + 2) / 6, y + 11, px - 1 + (k * (sw + 2)) / 3, y + 11]).fill(0xf2efe6);
    for (let k = 0; k < sw; k += 4) g.rect(px + 1 + k, y + 11, 3, 3 + Math.round(Math.sin(t * 2 + k + i))).fill(s.color);
    for (let k = 0; k < s.level; k++) g.circle(px + 6 + k * 5, y + 19 - ((t * 7 + k * 4 + i) % 9), 1.5).fill({ color: 0xffffff, alpha: 0.55 });
    // 排隊的客人（開賽日人多）
    for (let k = 0; k < (o.open ? Math.min(3, s.level + 1) : 0); k++) head(g, px + 3 + k * 6, y + 40 + (k % 2) * 3 + Math.round(Math.sin(t * 2 + i + k)), SHIRTS[(i + k * 2) % SHIRTS.length]!);
  }
  // 走道上的人、提燈串
  for (let k = 0; k < (o.open ? 6 : 2); k++) {
    const dir = k % 2 ? -1 : 1;
    const run = (t * (9 + (k % 3) * 3) + k * 71) % (w - 8);
    head(g, x + (dir > 0 ? run : w - 8 - run), y + h - 6, SHIRTS[(k * 3) % SHIRTS.length]!, Math.floor(t * 5 + k) % 2);
  }
  for (let px = x + 6, k = 0; px < x + w - 4; px += 16, k++) {
    const sag = Math.round(Math.sin((k % 4) * (Math.PI / 4)) * 2);
    g.rect(px - 8, y + 1 + sag, 16, 1).fill(0x3a2a20).roundRect(px - 2, y + 1 + sag, 5, 6, 2).fill(k % 2 ? 0xd9483b : 0xf2efe6).circle(px + 0.5, y + 4 + sag, 5).fill({ color: 0xffd890, alpha: 0.16 });
  }
}

const car = (g: Graphics, x: number, y: number, c: number, kind: number): void => {
  g.ellipse(x + 6, y + 12, 8, 2).fill({ color: 0x000000, alpha: 0.3 });
  g.roundRect(x, y + 4, 13, 7, 2).fill(c);
  if (kind % 3 === 0) g.roundRect(x + 1, y, 11, 6, 2).fill(c).rect(x + 2, y + 1, 9, 3).fill(0xbfe6f2).rect(x + 6, y + 1, 1, 3).fill(c);
  else g.roundRect(x + 3, y + 1, 7, 5, 2).fill(c).rect(x + 4, y + 2, 5, 2).fill(0xbfe6f2);
  g.rect(x + 1, y + 10, 3, 3).fill(0x14141c).rect(x + 9, y + 10, 3, 3).fill(0x14141c);
  g.rect(x, y + 6, 1, 2).fill(0xfff6c0).rect(x + 12, y + 6, 1, 2).fill(0xff5a4a);
};

export function drawParking(g: Graphics, x: number, y: number, w: number, h: number, t: number, o: { parking: number; shuttle: number; open: boolean }): void {
  g.rect(x, y, w, h).fill(0x50545f);
  for (let k = 0; k < 60; k++) g.rect(x + hash(k + 40) * (w - 2), y + hash(k + 80) * (h - 2), 1, 1).fill(0x60646f);
  const road = y + h - 17;
  const lot = w - 40;
  const slots = Math.max(1, Math.floor((lot - 6) / 16));
  for (let row = 0; row < 2; row++) {
    const ry = y + 2 + row * 18;
    for (let i = 0; i <= slots; i++) g.rect(x + 4 + i * 16, ry, 1, 15).fill(0xe8e8ec);
    g.rect(x + 4, ry, slots * 16, 1).fill(0xe8e8ec);
    const used = Math.min(slots, Math.max(0, o.parking * 4 - row * slots));
    for (let i = 0; i < used; i++) {
      if (!o.open && hash(i * 7 + row * 29) < 0.7) continue;
      car(g, x + 6 + i * 16, ry + 1, SHIRTS[(i * 5 + row * 3) % SHIRTS.length]!, i + row);
    }
  }
  // 收費亭和柵欄
  const gx = x + lot + 2;
  g.rect(gx, y + 4, 10, 16).fill(0xd8dce6).rect(gx, y + 2, 10, 3).fill(0x3a466e).rect(gx + 2, y + 8, 6, 5).fill(0x3a466e);
  const up = Math.max(0, Math.sin(t * 0.9));
  g.moveTo(gx + 10, y + 16).lineTo(gx + 10 + 18 * Math.cos(up * 1.3), y + 16 - 18 * Math.sin(up * 1.3)).stroke({ width: 2, color: 0xd9534f });
  // 候車亭
  const bx = x + w - 26;
  g.rect(bx, road - 17, 22, 3).fill(0x2fa36b).rect(bx + 2, road - 14, 1, 14).fill(0xd8dce6).rect(bx + 19, road - 14, 1, 14).fill(0xd8dce6).rect(bx + 4, road - 6, 14, 2).fill(0x8a5a34);
  for (let k = 0; k < (o.open && o.shuttle > 0 ? 3 : 1); k++) head(g, bx + 4 + k * 6, road - 5, SHIRTS[(k * 2 + 1) % SHIRTS.length]!);
  tree(g, x + w - 6, y + 16, 1);
  // 車道與接駁車
  g.rect(x, road - 1, w, 2).fill(0xd8d2c4).rect(x, road + 1, w, h - (road - y) - 1).fill(0x2c2e38);
  for (let px = x + 4; px < x + w - 8; px += 18) g.rect(px, road + 8, 9, 1).fill(0xe0c060);
  for (let k = 0; k < Math.min(4, Math.ceil(o.shuttle / 4)); k++) {
    const px = x + ((t * 26 + k * 70) % (w + 40)) - 30;
    if (px < x || px > x + w - 32) continue;
    g.ellipse(px + 16, road + 16, 17, 2).fill({ color: 0x000000, alpha: 0.35 });
    g.roundRect(px, road + 1, 32, 13, 3).fill(0x2fa36b).rect(px, road + 9, 32, 2).fill(0xf2efe6);
    for (let i = 0; i < 4; i++) g.rect(px + 3 + i * 6, road + 3, 5, 5).fill(0xbfe6f2);
    g.rect(px + 27, road + 3, 4, 9).fill(0xbfe6f2).circle(px + 7, road + 14, 3).fill(0x14141c).circle(px + 25, road + 14, 3).fill(0x14141c).rect(px + 31, road + 10, 1, 2).fill(0xfff6c0);
  }
}
