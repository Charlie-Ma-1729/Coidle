// 賽馬場園區的像素場景（Pixi）：跑道上跑的是轉播同一場、看台坐多少看入場人數、
// 廄舍／牧場／攤位／停車場照實際擁有的數量畫。點擊由 DOM 熱區處理（KeibaGame.tsx）。
import "pixi.js/unsafe-eval";
import { Application, Container, Graphics } from "pixi.js";
import { retireApp, lifeBegin, lifeEnd } from "../../../ui/pixiLife";
import { darken } from "../../../stage/color";
import { dayTint } from "../../../stage/lighting";
import type { LiveFrame, LiveHorse } from "../../keiba/venueRace";
import type { AreaId, GroundsPlan, Spot } from "./grounds";

export interface View {
  scale: number;
  x: number;
  y: number;
}
export interface GroundsInput {
  plan: GroundsPlan;
  spots: Spot[];
  minute: number;
  frame: () => LiveFrame | null;
  /** 非開賽日：跑道上是晨練 */
  workout: boolean;
  /** 0–1 看台坐滿程度 */
  fill: number;
  stands: number;
  screen: number;
  horses: number;
  stables: number;
  mares: number;
  stalls: { slot: number; color: number; level: number; out: boolean }[];
  parking: number;
  shuttle: number;
  /** 正在發生的狀況 */
  issues: { kind: string; x: number; y: number }[];
}

const COATS = [0x8a4a2a, 0x3a2a26, 0xa86a3a, 0x8f8f9a, 0x5a3020];
const SHIRTS = [0xd9534f, 0x4f8fe3, 0x52b788, 0xf0c040, 0xe05fa2, 0x8a5ff0];

export class GroundsScene {
  private app!: Application;
  private world = new Container();
  private g = new Graphics();
  private input: GroundsInput | null = null;
  private t = 0;
  private destroyed = false;
  private ro: ResizeObserver | null = null;
  private onView: (v: View) => void = () => {};

  static async create(host: HTMLElement, onView: (v: View) => void): Promise<GroundsScene> {
    const s = new GroundsScene();
    s.onView = onView;
    const app = new Application();
    lifeBegin();
    try {
      await app.init({ background: 0x24452a, resizeTo: host, antialias: false, resolution: Math.min(window.devicePixelRatio || 1, 2), autoDensity: true, roundPixels: true });
    } catch (e) {
      lifeEnd(null);
      throw e;
    }
    lifeEnd(app);
    s.app = app;
    host.appendChild(app.canvas);
    app.canvas.style.display = "block";
    s.world.addChild(s.g);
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

  setInput(input: GroundsInput): void {
    if (this.destroyed || !this.app) return;
    this.input = input;
    this.fit();
  }

  destroy(): void {
    this.destroyed = true;
    this.ro?.disconnect();
    if (this.app) retireApp(this.app, true, { children: true });
  }

  private fit(): void {
    if (!this.app || !this.input) return;
    const { W, H } = this.input.plan;
    const scale = Math.min(this.app.screen.width / W, this.app.screen.height / H);
    const x = Math.round((this.app.screen.width - W * scale) / 2);
    const y = Math.round((this.app.screen.height - H * scale) / 2);
    this.world.scale.set(scale);
    this.world.position.set(x, y);
    this.onView({ scale, x, y });
  }

  private person(x: number, y: number, shirt: number, step = 0): void {
    this.g.rect(x, y - 9, 4, 4).fill(0xf0c8a0).rect(x - 1, y - 5, 6, 6).fill(shirt).rect(x + step, y + 1, 1, 3).fill(0x1c1c28).rect(x + 3 - step, y + 1, 1, 3).fill(0x1c1c28);
  }

  /** 側面小馬，dir＝面向（1 右、-1 左） */
  private horse(x: number, y: number, coat: number, dir: number, gait = 0, silk?: number, s = 1): void {
    const g = this.g;
    const at = (dx: number, dy: number, w: number, h: number, c: number) => g.rect(x + (dir > 0 ? dx : -dx - w) * s, y + dy * s, w * s, h * s).fill(c);
    for (const [i, dx] of [-6, -3, 3, 6].entries()) at(dx + (gait ? Math.round(Math.sin(gait + i * 1.8) * 1.6) : 0), -4, 2, 4, darken(coat, 0.3));
    at(-7, -9, 14, 6, coat);
    at(-9, -8, 2, 6, darken(coat, 0.5));
    at(5, -13, 4, 6, coat);
    at(7, -13, 5, 4, coat);
    at(10, -12, 1, 1, 0x101018);
    if (silk !== undefined) {
      at(-2, -15, 5, 6, silk);
      at(0, -18, 3, 3, 0xf0c8a0);
    }
  }

  private tick(dt: number): void {
    const input = this.input;
    if (this.destroyed || !input) return;
    this.t += dt;
    const g = this.g.clear();
    g.rect(0, 0, input.plan.W, input.plan.H).fill(0x2f5a34);
    for (let k = 0; k < 90; k++) g.rect((k * 61) % input.plan.W, (k * 37) % input.plan.H, 2, 2).fill(0x3a6b3f);
    for (const a of input.plan.areas) this.draw(a.id, a.x, a.y, a.w, a.h, input);
    for (const q of input.issues) this.trouble(q.kind, q.x, q.y);
    const tint = dayTint(input.minute);
    g.rect(0, 0, input.plan.W, input.plan.H).fill({ color: tint.color, alpha: Math.min(0.3, tint.alpha) });
  }

  /** 狀況的現場：排隊人龍、塞住的車、雪花螢幕、雨、躺下的馬、垃圾；上面一顆跳動的驚嘆號 */
  private trouble(kind: string, x: number, y: number): void {
    const g = this.g;
    const t = this.t;
    if (kind === "queue") for (let i = 0; i < 6; i++) this.person(x - 2 + Math.round(Math.sin(t * 2 + i)), y + 2 + i * 6, SHIRTS[i % SHIRTS.length]!);
    else if (kind === "jam") for (let i = 0; i < 4; i++) g.rect(x - 34 + i * 17 + (Math.floor(t * 3 + i) % 2), y + 6, 15, 9).fill(SHIRTS[(i * 3) % SHIRTS.length]!).rect(x - 30 + i * 17, y + 8, 8, 3).fill(0x20283c).rect(x - 34 + i * 17, y + 7, 2, 2).fill(Math.floor(t * 4) % 2 ? 0xff5050 : 0x802020);
    else if (kind === "screen") for (let i = 0; i < 60; i++) g.rect(x - 24 + ((i * 17 + Math.floor(t * 20) * 7) % 48), y - 14 + ((i * 11 + Math.floor(t * 20) * 3) % 22), 2, 2).fill(i % 2 ? 0xffffff : 0x20202c);
    else if (kind === "rain") for (let i = 0; i < 50; i++) g.rect(x - 60 + ((i * 29) % 120), y - 34 + ((i * 13 + t * 90) % 60), 1, 5).fill({ color: 0x9fd8ff, alpha: 0.8 });
    else if (kind === "lame") {
      g.rect(x - 9, y + 4, 18, 6).fill(0x8a4a2a).rect(x + 7, y + 1, 6, 5).fill(0x8a4a2a).rect(x - 5, y + 9, 3, 4).fill(0xfffdf4);
    } else for (let i = 0; i < 14; i++) g.rect(x - 16 + ((i * 7) % 32), y + 2 + ((i * 5) % 9), 4, 3).fill(i % 3 ? 0xd8d0b8 : 0x6a8a5a);
    const up = Math.round(Math.abs(Math.sin(t * 4)) * 4);
    g.circle(x, y - 22 - up, 8).fill(0xe03a3a).stroke({ width: 1, color: 0xffffff });
    g.rect(x - 1, y - 27 - up, 3, 6).fill(0xffffff).rect(x - 1, y - 20 - up, 3, 2).fill(0xffffff);
  }

  private draw(id: AreaId, x: number, y: number, w: number, h: number, input: GroundsInput): void {
    const g = this.g;
    const t = this.t;
    if (id === "track") {
      const cx = x + w / 2;
      const cy = y + h / 2;
      const rx = w / 2 - 14;
      const ry = h / 2 - 16;
      g.ellipse(cx, cy, rx + 9, ry + 9).fill(0x9a7248);
      g.ellipse(cx, cy, rx + 9, ry + 9).stroke({ width: 1, color: 0xf2efe6 });
      g.ellipse(cx, cy, rx - 9, ry - 9).fill(0x4f8a44).stroke({ width: 1, color: 0xf2efe6 });
      g.ellipse(cx - rx * 0.3, cy, rx * 0.18, ry * 0.25).fill(0x3f7aa8);
      // 終點線在下方直道中央
      g.rect(cx, cy + ry - 9, 2, 18).fill(0xf2efe6);
      g.rect(cx - 1, cy + ry + 9, 4, 8).fill(0xd9534f);
      const at = (u: number, lane: number): [number, number] => {
        const a = Math.PI / 2 - u * Math.PI * 2;
        const off = 6 - Math.min(5, lane) * 2.2;
        return [cx + Math.cos(a) * (rx - off), cy + Math.sin(a) * (ry - off) + 4];
      };
      const run = (hs: LiveHorse, u: number, moving: boolean) => {
        const [px, py] = at(u, hs.lane);
        const below = py > cy;
        this.horse(px, py, hs.coat, below ? 1 : -1, moving ? t * 16 + hs.no : 0, hs.silk, 0.8);
      };
      const f = input.frame();
      if (f && f.mode !== "empty") {
        const order = [...f.horses].sort((p, q) => q.gap - p.gap);
        for (const hs of order) {
          if (f.mode === "race") run(hs, -(f.rest + hs.gap) / 1600, true);
          else if (f.mode === "gate") run({ ...hs, lane: hs.no * 0.3 }, -0.06, false);
          else run({ ...hs, lane: 1 }, t * 0.02 + hs.no / f.horses.length, true);
        }
        if (f.mode === "gate") {
          const [px, py] = at(-0.05, 1);
          g.rect(px + 4, py - 16, 2, 20).fill(0xc8ccd4);
        }
      } else if (input.workout && input.horses > 0) {
        for (let k = 0; k < Math.min(3, Math.ceil(input.horses / 40)); k++) run({ no: k, rank: k, silk: SHIRTS[k]!, coat: COATS[k]!, gap: 0, lane: k }, t * 0.05 + k / 3, true);
      }
    } else if (id === "stand") {
      g.rect(x, y, w, h).fill(0x3a3f5c);
      g.rect(x, y, w, 8).fill(0x9a3a44);
      const blocks = Math.min(15, input.stands);
      for (let b = 0; b < 5; b++) {
        const bx = x + 4 + b * ((w - 8) / 5);
        const bw = (w - 8) / 5 - 3;
        const built = blocks > b;
        for (let row = 0; row < 4; row++) {
          const ry = y + 14 + row * 10;
          g.rect(bx, ry, bw, 3).fill(built ? 0xaab0c0 : 0x2c3048);
          if (!built) continue;
          const n = Math.floor(bw / 6);
          for (let i = 0; i < n; i++) {
            if (((i * 17 + row * 31 + b * 7) % 100) / 100 >= input.fill) continue;
            const hop = input.frame()?.mode === "race" ? Math.abs(Math.round(Math.sin(t * 8 + i + row))) : 0;
            g.rect(bx + 1 + i * 6, ry - 5 - hop, 4, 5).fill(SHIRTS[(i + row + b) % SHIRTS.length]!).rect(bx + 2 + i * 6, ry - 8 - hop, 2, 3).fill(0xf0c8a0);
          }
        }
      }
      if (input.screen > 0) {
        const sx = x + w - 62;
        g.rect(sx, y + 1, 58, 26).fill(0x10131f).stroke({ width: 1, color: 0x6a7090 });
        const hs = input.frame()?.screen;
        for (let i = 0; i < 4; i++) {
          const one = hs?.[i];
          g.rect(sx + 4, y + 4 + i * 6, one ? 48 - i * 7 : 20 + ((i * 11 + Math.floor(t)) % 20), 4).fill(one ? one.silk : 0x4f8fe3);
        }
      }
    } else if (id === "stable") {
      g.rect(x, y, w, h).fill(0xc9a86a);
      g.rect(x, y, w, 8).fill(0x6a4a34);
      const stalls = Math.floor((w - 8) / 22);
      const rows = 2;
      const owned = Math.ceil(input.stables / 6);
      for (let i = 0; i < stalls * rows; i++) {
        const px = x + 4 + (i % stalls) * 22;
        const py = y + 12 + Math.floor(i / stalls) * 30;
        g.rect(px, py, 20, 26).fill(i < owned ? 0x7a5a38 : 0xa98a58);
        if (i >= owned) continue;
        g.rect(px + 3, py + 4, 14, 20).fill(0x2a1c14);
        if (i < Math.ceil(input.horses / 8)) {
          const coat = COATS[i % COATS.length]!;
          const nod = Math.round(Math.sin(t * 1.4 + i * 2));
          g.rect(px + 6, py + 12, 8, 12).fill(coat).rect(px + 6, py + 7 + nod, 9, 8).fill(coat).rect(px + 7, py + 4 + nod, 2, 4).fill(coat).rect(px + 12, py + 9 + nod, 2, 2).fill(0x101018);
        }
        g.rect(px, py + 20, 20, 6).fill(0x9a7a54);
      }
    } else if (id === "pasture") {
      g.rect(x, y, w, h).fill(0x6aa852);
      for (let px = x; px < x + w; px += 12) g.rect(px, y + 2, 2, 10).fill(0x9a6a3a).rect(px, y + h - 10, 2, 10).fill(0x9a6a3a);
      g.rect(x, y + 5, w, 2).fill(0x9a6a3a).rect(x, y + h - 6, w, 2).fill(0x9a6a3a);
      for (let i = 0; i < Math.min(6, Math.ceil(input.mares / 2)); i++) {
        const walk = Math.sin(t * 0.3 + i * 2.1);
        this.horse(x + 20 + (i % 3) * 40 + walk * 10, y + 28 + Math.floor(i / 3) * 42, COATS[i % COATS.length]!, Math.cos(t * 0.3 + i * 2.1) >= 0 ? 1 : -1, Math.abs(walk) < 0.6 ? t * 5 : 0);
      }
      for (const s of input.spots) if (s.kind === "foal") this.horse(s.x, s.y + 2, 0xc08a5a, Math.sin(t * 0.8 + s.x) > 0 ? 1 : -1, t * 3 + s.x, undefined, 0.65);
      for (const s of input.spots) if (s.alert && s.kind === "foal") g.rect(s.x - 1, s.y - 22 + Math.round(Math.sin(t * 5)), 3, 7).fill(0xffd23f).rect(s.x - 1, s.y - 13 + Math.round(Math.sin(t * 5)), 3, 3).fill(0xffd23f);
    } else if (id === "stalls") {
      g.rect(x, y, w, h).fill(0x8a8f9e);
      const step = (w - 4) / 10;
      for (let i = 0; i < 10; i++) {
        const px = x + 2 + i * step;
        const s = input.stalls.find((q) => q.slot === i);
        g.rect(px + 1, y + 4, step - 3, 26).fill(s ? 0x4a3428 : 0x6a6f7a);
        if (!s) continue;
        for (let k = 0; k < 4; k++) g.rect(px + 1 + k * ((step - 3) / 4), y + 4, (step - 3) / 4, 7).fill(k % 2 ? 0xf2efe6 : s.color);
        g.rect(px + 3, y + 20, step - 7, 10).fill(0x9a5a34);
        this.person(px + step / 2 - 3, y + 19, 0xffffff);
        for (let k = 0; k < s.level; k++) g.rect(px + 4 + k * 5, y + 17 - ((t * 7 + k * 4 + i) % 8), 2, 2).fill({ color: 0xffffff, alpha: 0.6 });
        if (s.out) g.rect(px + step / 2 - 2, y - 1, 4, 8).fill(0xff6b6b);
      }
    } else {
      g.rect(x, y, w, h).fill(0x4a4f5a);
      g.rect(x, y + h - 16, w, 16).fill(0x2c2c3a);
      for (let px = x + 4; px < x + w; px += 18) g.rect(px, y + h - 9, 8, 1).fill(0xe0c060);
      const slots = Math.floor((w - 8) / 16);
      for (let i = 0; i <= slots; i++) g.rect(x + 4 + i * 16, y + 4, 1, 16).fill(0xf2efe6);
      for (let i = 0; i < Math.min(slots, input.parking * 2); i++) g.rect(x + 6 + i * 16, y + 7, 12, 11).fill(SHIRTS[(i * 5) % SHIRTS.length]!).rect(x + 8 + i * 16, y + 9, 8, 4).fill(0x20283c);
      for (let k = 0; k < Math.min(4, Math.ceil(input.shuttle / 4)); k++) {
        const px = x + (((t * 26 + k * 70) % (w + 40)) - 30);
        if (px < x || px > x + w - 26) continue;
        g.rect(px, y + h - 15, 26, 11).fill(0x2fa36b).rect(px + 3, y + h - 13, 20, 4).fill(0xbfe6f2).rect(px + 4, y + h - 5, 4, 3).fill(0x101018).rect(px + 18, y + h - 5, 4, 3).fill(0x101018);
      }
    }
    for (const s of input.spots) {
      if (id !== "stable" || (s.kind !== "trainer" && s.kind !== "recruit")) continue;
      if (s.kind === "recruit") g.rect(s.x - 7, s.y - 14, 14, 10).fill(0xfffdf4).rect(s.x - 1, s.y - 4, 2, 7).fill(0x6a4a30).rect(s.x - 4, s.y - 11, 8, 2).fill(0xd9534f);
      else {
        const walk = Math.sin(t * 0.7 + s.x);
        this.person(s.x + Math.round(walk * 6), s.y, 0x2f6fb0, Math.floor(t * 4) % 2);
      }
    }
  }
}
