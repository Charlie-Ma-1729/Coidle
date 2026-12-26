// 藝人事務所主畫面的像素場景（Pixi）：六個房間的剖面樓房。房間底圖用像素畫布畫一次，
// 藝人用商場同一套小人走動，燈光、ON AIR、音符、打呼另外用 Graphics 每幀畫。點擊由 DOM 熱區處理（TalentGame.tsx）。
import "pixi.js/unsafe-eval";
import { Application, Container, Graphics, Sprite, Texture } from "pixi.js";
import { retireApp, lifeBegin, lifeEnd } from "../../../ui/pixiLife";
import { darken, lighten, mix } from "../../../stage/color";
import { getBubbleTexture, getPersonTexture, makeCanvas, r, toTexture, type Ctx, type Frame, type IconKey } from "../../../stage/sprites";
import { dayTint, lampLevel } from "../../../stage/lighting";
import { ROOF, type Actor, type Plan, type Room, type RoomId } from "./office";

export interface SceneInput {
  plan: Plan;
  actors: Actor[];
  minute: number;
  rooms: number;
  studios: number;
  /** 尚未解鎖（沒選專攻）時，除櫃台與社長室外拉下鐵門 */
  locked: boolean;
  offers: number;
  cands: number;
}

export interface View {
  scale: number;
  x: number;
  y: number;
}

const WALL: Record<RoomId, number> = { stage: 0x2c2352, studio: 0x223a55, practice: 0x35405f, lounge: 0x4a3550, desk: 0x54402f, office: 0x3d3a46 };
const FLOOR: Record<RoomId, number> = { stage: 0x6b3f34, studio: 0x2a2f3c, practice: 0xb98a55, lounge: 0x6d4a63, desk: 0x8a6a48, office: 0x5b4636 };
const MARK_ICON: Record<NonNullable<Actor["mark"]>, { icon: IconKey; tone: "urgent" | "decision" | "opportunity" }> = {
  poach: { icon: "exclaim", tone: "urgent" },
  contract: { icon: "lease", tone: "decision" },
  tired: { icon: "face", tone: "decision" },
  hurt: { icon: "exclaim", tone: "urgent" },
  idle: { icon: "quest", tone: "opportunity" },
};

const hash = (s: string): number => [...s].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);

function plant(x: Ctx, px: number, py: number) {
  r(x, 0x8a4f32, px, py - 7, 8, 7);
  r(x, 0xb5704a, px, py - 7, 8, 2);
  r(x, 0x3f8a55, px - 1, py - 15, 10, 8);
  r(x, 0x5cb371, px + 1, py - 18, 6, 5);
  r(x, 0x2e6a40, px + 1, py - 10, 3, 2);
}

function drawRoom(x: Ctx, room: Room, i: { rooms: number; studios: number; offers: number; cands: number }) {
  const { x: rx, y: ry, w, h, id } = room;
  const wall = WALL[id];
  const floorY = ry + h - 22;
  // 牆與踢腳
  r(x, wall, rx, ry, w, h);
  for (let k = 0; k < w; k += 12) r(x, darken(wall, 0.1), rx + k, ry + 2, 1, floorY - ry - 2);
  r(x, lighten(wall, 0.18), rx, ry, w, 2);
  r(x, darken(wall, 0.3), rx, floorY - 3, w, 3);
  // 地板
  r(x, FLOOR[id], rx, floorY, w, 22);
  r(x, lighten(FLOOR[id], 0.15), rx, floorY, w, 1);
  for (let k = 0; k < 4; k++) r(x, darken(FLOOR[id], 0.18), rx, floorY + 4 + k * 5, w, 1);
  for (let k = 0; k < 9; k++) r(x, darken(FLOOR[id], 0.18), rx + ((k * 29) % w), floorY + (k % 4) * 5, 1, 5);

  // 牆上的東西跟著地板走（房間拉高時多出來的是天花板下的空牆）
  const ty = ry + h - 96;
  if (id === "stage") {
    // LED 牆、布幕、喇叭、舞台前緣
    r(x, 0x0d0b22, rx + 26, ty + 10, 76, 34);
    for (let a = 0; a < 18; a++) for (let b = 0; b < 7; b++) r(x, mix(0x3a2a7a, 0xff4f8b, ((a * 7 + b * 3) % 11) / 11), rx + 29 + a * 4, ty + 13 + b * 4, 3, 3, 0.75);
    for (let k = 0; k < 4; k++) {
      r(x, k % 2 ? 0x8a2440 : 0xa52e4e, rx + 2 + k * 5, ty + 4, 5, floorY - ry - 6);
      r(x, k % 2 ? 0x8a2440 : 0xa52e4e, rx + w - 7 - k * 5, ty + 4, 5, floorY - ry - 6);
    }
    for (const sx of [rx + 25, rx + w - 37]) {
      r(x, 0x14121e, sx, floorY - 24, 12, 24);
      r(x, 0x4a4660, sx + 3, floorY - 20, 6, 6);
      r(x, 0x4a4660, sx + 2, floorY - 11, 8, 8);
    }
    r(x, 0xe0b44a, rx, floorY, w, 2);
  } else if (id === "studio") {
    // 吸音牆、玻璃、混音台、麥克風
    for (let a = 0; a < 7; a++) for (let b = 0; b < 3; b++) r(x, (a + b) % 2 ? 0x2d4a6b : 0x1b2d44, rx + 6 + a * 17, ty + 8 + b * 15, 15, 13);
    r(x, 0x9fd8ee, rx + 8, ty + 20, 52, 28, 0.22);
    r(x, 0x8ab8d8, rx + 8, ty + 20, 52, 1);
    r(x, 0x8ab8d8, rx + 33, ty + 20, 1, 28);
    r(x, 0x3a3f52, rx + 68, floorY - 14, 46, 14);
    r(x, 0x55607a, rx + 68, floorY - 16, 46, 3);
    for (let k = 0; k < 10; k++) r(x, k % 3 ? 0x8bff4f : 0xffe14f, rx + 72 + k * 4, floorY - 11, 2, 3);
    r(x, 0xc8c8d0, rx + 20, floorY - 26, 2, 26);
    r(x, 0x20202c, rx + 17, floorY - 32, 8, 7);
    r(x, 0x6a6a8a, rx + 19, floorY - 30, 4, 3);
    for (let k = 0; k < Math.min(3, i.studios); k++) r(x, 0xffe14f, rx + 100 + k * 8, ty + 56, 5, 3);
  } else if (id === "practice") {
    // 鏡牆、扶手、窗、練習室間數
    r(x, 0x9fb8d8, rx + 6, ty + 10, 86, floorY - ty - 16);
    for (let k = 0; k < 5; k++) r(x, 0xffffff, rx + 14 + k * 17, ty + 12, 3, floorY - ty - 20, 0.28);
    r(x, 0x6a7a9a, rx + 6, ty + 10, 86, 2);
    r(x, 0xc9a24a, rx + 6, floorY - 20, 86, 2);
    for (let k = 0; k < 4; k++) r(x, 0x8a6a2a, rx + 10 + k * 26, floorY - 18, 2, 14);
    r(x, 0x2a2018, rx + 100, floorY - 12, 20, 12);
    r(x, 0x6a6a8a, rx + 103, floorY - 9, 6, 6);
    r(x, 0x6a6a8a, rx + 111, floorY - 9, 6, 6);
    for (let k = 0; k < Math.min(8, i.rooms); k++) r(x, 0x8bff6f, rx + 98 + (k % 4) * 7, ty + 14 + Math.floor(k / 4) * 7, 4, 4);
  } else if (id === "lounge") {
    // 沙發、矮桌、飲水機、海報、盆栽
    r(x, 0xe0b44a, rx + 16, ty + 14, 20, 26);
    r(x, 0xe05fa2, rx + 19, ty + 18, 14, 10);
    r(x, 0x4f8fe3, rx + 44, ty + 16, 20, 24);
    r(x, 0xfffdf4, rx + 48, ty + 20, 12, 8);
    r(x, 0x8a3f6a, rx + 8, floorY - 18, 62, 8);
    r(x, 0xb0558a, rx + 8, floorY - 10, 62, 9);
    r(x, 0x8a3f6a, rx + 6, floorY - 16, 5, 16);
    r(x, 0x8a3f6a, rx + 68, floorY - 16, 5, 16);
    r(x, 0x6a4a30, rx + 80, floorY - 7, 22, 3);
    r(x, 0x4a3020, rx + 83, floorY - 4, 3, 4);
    r(x, 0x4a3020, rx + 96, floorY - 4, 3, 4);
    r(x, 0xd9d9e6, rx + 108, floorY - 22, 10, 22);
    r(x, 0x8fd0f2, rx + 109, floorY - 30, 8, 9);
    plant(x, rx + 116, floorY + 8);
  } else if (id === "desk") {
    // 佈告欄（有幾位候選就貼幾張）、櫃台、信箱
    r(x, 0x8a6a3a, rx + 10, ty + 10, 58, 36);
    r(x, 0xc9a86a, rx + 12, ty + 12, 54, 32);
    for (let k = 0; k < 3; k++) {
      const on = k < i.cands;
      r(x, on ? 0xfffdf4 : 0xb8985a, rx + 16 + k * 17, ty + 17, 13, 20);
      if (on) {
        r(x, 0x4a3020, rx + 19 + k * 17, ty + 20, 7, 4);
        r(x, 0xf4d3b0, rx + 20 + k * 17, ty + 23, 5, 4);
        r(x, 0x4f8fe3, rx + 19 + k * 17, ty + 27, 7, 5);
      }
      r(x, 0xd9534f, rx + 21 + k * 17, ty + 15, 3, 3);
    }
    r(x, 0xd9534f, rx + 94, floorY - 34, 18, 16);
    r(x, 0xb03a3a, rx + 101, floorY - 18, 4, 18);
    r(x, 0x20202c, rx + 97, floorY - 30, 12, 2);
    for (let k = 0; k < Math.min(3, i.offers); k++) r(x, 0xfffdf4, rx + 96 + k * 3, floorY - 40 - k * 3, 12, 7);
    r(x, 0xa9774a, rx + 6, floorY - 15, 70, 15);
    r(x, 0xd9a86a, rx + 4, floorY - 17, 74, 3);
    for (let k = 0; k < 4; k++) r(x, 0x8a5a32, rx + 12 + k * 17, floorY - 11, 12, 8);
  } else {
    // 社長室：窗景、辦公桌、電腦、書櫃、獎座
    r(x, 0x6f93c8, rx + 8, ty + 10, 46, 32);
    for (let k = 0; k < 6; k++) r(x, 0x2a3050, rx + 10 + k * 7, ty + 42 - 8 - ((k * 5) % 13), 6, 8 + ((k * 5) % 13));
    r(x, 0xd9d9e6, rx + 30, ty + 10, 2, 32);
    r(x, 0x6a4a30, rx + 84, ty + 10, 36, floorY - ry - 10);
    for (let k = 0; k < 3; k++) {
      r(x, 0x4a3020, rx + 86, ty + 24 + k * 16, 32, 2);
      for (let j = 0; j < 7; j++) r(x, [0xd9534f, 0x4f8fe3, 0x52b788, 0xf0c040][(j + k) % 4]!, rx + 88 + j * 4, ty + 14 + k * 16, 3, 10);
    }
    r(x, 0xf0c040, rx + 68, ty + 30, 8, 8);
    r(x, 0xf0c040, rx + 70, ty + 38, 4, 4);
    r(x, 0x8a5a32, rx + 16, floorY - 14, 50, 4);
    r(x, 0x6a4020, rx + 18, floorY - 10, 6, 10);
    r(x, 0x6a4020, rx + 58, floorY - 10, 6, 10);
    r(x, 0x20202c, rx + 30, floorY - 28, 20, 13);
    r(x, 0x4fe3ff, rx + 32, floorY - 26, 16, 9, 0.8);
    plant(x, rx + 72, floorY + 6);
  }
  // 樓板與柱
  r(x, 0x171327, rx, ry + h - 2, w, 2);
  r(x, 0x171327, rx, ry, 2, h);
  r(x, 0x171327, rx + w - 2, ry, 2, h);
}

function paint(input: SceneInput): HTMLCanvasElement {
  const { plan } = input;
  const { c, x } = makeCanvas(plan.W, plan.H);
  // 夜空、遠景大樓
  r(x, 0x1a1a3d, 0, 0, plan.W, plan.H);
  for (let k = 0; k < plan.W; k += 22) {
    const hh = 10 + ((k * 7) % 17);
    r(x, 0x26264f, k, ROOF - hh, 18, hh);
    for (let j = 0; j < 3; j++) r(x, 0xffd98a, k + 3 + j * 5, ROOF - hh + 3, 2, 2, (k + j) % 3 ? 0.7 : 0.15);
  }
  // 屋頂招牌
  r(x, 0x3a2f5c, 4, ROOF - 6, plan.W - 8, 6);
  r(x, 0x2a2347, plan.W / 2 - 34, 4, 68, 17);
  r(x, 0xff4f8b, plan.W / 2 - 34, 4, 68, 2);
  r(x, 0x4fd8ff, plan.W / 2 - 34, 19, 68, 2);
  for (let k = 0; k < 5; k++) {
    const sx = plan.W / 2 - 26 + k * 12;
    r(x, 0xffe14f, sx + 2, 7, 2, 3);
    r(x, 0xffe14f, sx - 1, 10, 8, 2);
    r(x, 0xffe14f, sx + 1, 12, 4, 2);
    r(x, 0xffe14f, sx, 14, 2, 2);
    r(x, 0xffe14f, sx + 4, 14, 2, 2);
  }
  for (const room of plan.rooms) drawRoom(x, room, input);
  // 街面
  const gy = plan.H - 14;
  r(x, 0x6a6a7a, 0, gy, plan.W, 5);
  r(x, 0x2c2c3a, 0, gy + 5, plan.W, 9);
  for (let k = 0; k < plan.W; k += 18) r(x, 0xe0c060, k + 3, gy + 9, 8, 1);
  for (let k = 0; k < 40; k++) r(x, 0x3c3c4c, (k * 37) % plan.W, gy + 6 + ((k * 5) % 7), 2, 1);
  return c;
}

export class OfficeScene {
  private app!: Application;
  private world = new Container();
  private bg = new Sprite();
  private people = new Container();
  private fx = new Graphics();
  private night = new Graphics();
  private lamps = new Graphics();
  private input: SceneInput | null = null;
  private painted = "";
  private t = 0;
  private destroyed = false;
  private ro: ResizeObserver | null = null;
  private sprites = new Map<string, { body: Sprite; mark: Sprite; bar: Graphics }>();
  private onView: (v: View) => void = () => {};

  static async create(host: HTMLElement, onView: (v: View) => void): Promise<OfficeScene> {
    const s = new OfficeScene();
    s.onView = onView;
    const app = new Application();
    lifeBegin();
    try {
      await app.init({ background: 0x1a1a3d, resizeTo: host, antialias: false, resolution: Math.min(window.devicePixelRatio || 1, 2), autoDensity: true, roundPixels: true });
    } catch (e) {
      lifeEnd(null);
      throw e;
    }
    lifeEnd(app);
    s.app = app;
    host.appendChild(app.canvas);
    app.canvas.style.display = "block";
    s.world.addChild(s.bg, s.people, s.fx, s.night, s.lamps);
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

  setInput(input: SceneInput): void {
    if (this.destroyed || !this.app) return;
    this.input = input;
    const key = `${input.plan.W}:${input.rooms}:${input.studios}:${input.offers}:${input.cands}`;
    if (key !== this.painted) {
      this.painted = key;
      const old = this.bg.texture;
      this.bg.texture = toTexture(paint(input));
      if (old !== Texture.EMPTY) old.destroy(true);
    }
    this.sync(input);
    this.fit();
  }

  destroy(): void {
    this.destroyed = true;
    this.ro?.disconnect();
    if (this.app) retireApp(this.app, true, { children: true });
  }

  /** 整棟樓放進畫面：靠整數的 1/4 倍放大，像素才整齊 */
  private fit(): void {
    if (!this.app || !this.input) return;
    const sw = this.app.screen.width;
    const sh = this.app.screen.height;
    const { W, H } = this.input.plan;
    const f = Math.min(sw / W, sh / H);
    const scale = f >= 1 ? Math.floor(f * 8) / 8 : f;
    const x = Math.round((sw - W * scale) / 2);
    const y = Math.round((sh - H * scale) / 2);
    this.world.scale.set(scale);
    this.world.position.set(x, y);
    this.onView({ scale, x, y });
  }

  private sync(input: SceneInput): void {
    const seen = new Set<string>();
    for (const a of input.actors) {
      seen.add(a.id);
      let s = this.sprites.get(a.id);
      if (!s) {
        s = { body: new Sprite(), mark: new Sprite(), bar: new Graphics() };
        this.people.addChild(s.body, s.bar, s.mark);
        this.sprites.set(a.id, s);
      }
      s.mark.visible = !!a.mark;
      if (a.mark) s.mark.texture = getBubbleTexture(MARK_ICON[a.mark].icon, MARK_ICON[a.mark].tone);
    }
    for (const [id, s] of this.sprites) {
      if (seen.has(id)) continue;
      s.body.destroy();
      s.mark.destroy();
      s.bar.destroy();
      this.sprites.delete(id);
    }
  }

  private tick(dt: number): void {
    const input = this.input;
    if (this.destroyed || !input) return;
    this.t += dt;
    const t = this.t;
    const fx = this.fx;
    fx.clear();
    for (const a of input.actors) {
      const s = this.sprites.get(a.id);
      if (!s) continue;
      const h = hash(a.id);
      const phase = t * 3 + (h % 17);
      let frame: Frame = "idle";
      let dx = 0;
      let dy = 0;
      if (a.pose === "lesson") frame = Math.floor(phase) % 2 ? "stepA" : "stepB";
      else if (a.pose === "live") {
        frame = Math.floor(phase * 1.5) % 2 ? "stepA" : "stepB";
        dy = -Math.abs(Math.round(Math.sin(phase * 2) * 3));
        dx = Math.round(Math.sin(phase) * 5);
      } else if (a.pose === "idle") {
        const w = Math.sin(t * 0.5 + h);
        dx = Math.round(w * 6);
        frame = Math.abs(Math.cos(t * 0.5 + h)) > 0.5 ? (Math.floor(t * 4) % 2 ? "stepA" : "stepB") : "idle";
      } else if (a.pose === "rest" || a.pose === "hurt") frame = "sit";
      s.body.texture = getPersonTexture(h % 48, frame);
      s.body.position.set(a.x - 6 + dx, a.y - 22 + dy);
      s.mark.position.set(a.x - 7 + dx, a.y - 42 + dy + Math.round(Math.sin(t * 4 + h) * 1));
      s.bar.clear();
      s.bar.rect(a.x - 6 + dx, a.y + 1, 12, 2).fill(0x14121e);
      s.bar.rect(a.x - 6 + dx, a.y + 1, Math.max(1, Math.round((12 * a.stamina) / 100)), 2).fill(a.stamina < 40 ? 0xff6b6b : 0x6fdc8c);
      if (a.pose === "rest") fx.rect(a.x + 4, a.y - 26 - ((t * 8) % 8), 3, 1).fill(0x9fd8ee).rect(a.x + 7, a.y - 32 - ((t * 8) % 8), 4, 1).fill(0x9fd8ee);
      if (a.pose === "hurt") fx.rect(a.x + 5, a.y - 22, 2, 6).fill(0xff6b6b).rect(a.x + 3, a.y - 20, 6, 2).fill(0xff6b6b);
      if (a.pose === "record") {
        const up = (t * 10 + h) % 20;
        fx.rect(a.x + 7, a.y - 24 - up, 2, 4).fill(0xffe14f).rect(a.x + 5, a.y - 21 - up, 3, 2).fill(0xffe14f);
      }
    }

    const room = (id: RoomId) => input.plan.rooms.find((x) => x.id === id)!;
    const stage = room("stage");
    const live = input.actors.some((a) => a.pose === "live");
    for (let k = 0; k < 3; k++) {
      const cx = stage.x + 30 + k * 34;
      const sway = Math.sin(t * (live ? 1.6 : 0.4) + k * 2) * 16;
      fx.poly([cx - 2, stage.y + 2, cx + 2, stage.y + 2, cx + sway + 12, stage.y + stage.h - 22, cx + sway - 12, stage.y + stage.h - 22]).fill({ color: [0xff4f8b, 0x4fd8ff, 0xffe14f][k]!, alpha: live ? 0.16 : 0.05 });
    }
    for (let k = 0; k < 14; k++) {
      const up = live ? Math.abs(Math.sin(t * 5 + k)) * 4 : 0;
      fx.rect(stage.x + 8 + k * 8, stage.y + stage.h - 8 - up, 5, 6).fill(0x14121e);
      if (live) fx.rect(stage.x + 10 + k * 8, stage.y + stage.h - 14 - up, 1, 5).fill([0xff4f8b, 0x4fd8ff, 0xffe14f, 0x8bff4f][k % 4]!);
    }
    const studio = room("studio");
    const rec = input.actors.some((a) => a.pose === "record");
    fx.rect(studio.x + 96, studio.y + studio.h - 88, 26, 9).fill(rec && Math.floor(t * 2) % 2 === 0 ? 0xff3b3b : 0x5a2030);
    if (rec) for (let k = 0; k < 10; k++) fx.rect(studio.x + 72 + k * 4, studio.y + studio.h - 44 - Math.abs(Math.sin(t * 7 + k)) * 8, 2, Math.abs(Math.sin(t * 7 + k)) * 8).fill(0x8bff4f);
    // 街上的路人與車
    const gy = input.plan.H - 14;
    for (let k = 0; k < 3; k++) {
      const x = ((t * (10 + k * 4) + k * 97) % (input.plan.W + 30)) - 15;
      const px = k % 2 ? input.plan.W - x : x;
      fx.rect(px, gy - 6, 4, 4).fill(0xf4d3b0).rect(px - 1, gy - 2, 6, 6).fill([0x4f8fe3, 0xe05fa2, 0x52b788][k]!);
    }

    // 日夜：整棟蓋一層天色，室內燈在晚上透出暖光
    const tint = dayTint(input.minute);
    const lamp = lampLevel(input.minute);
    this.night.clear().rect(0, 0, input.plan.W, input.plan.H).fill({ color: tint.color, alpha: Math.min(0.35, tint.alpha) });
    this.lamps.clear();
    for (const r0 of input.plan.rooms) {
      const shut = input.locked && r0.id !== "desk" && r0.id !== "office";
      if (shut) {
        for (let y = r0.y + 2; y < r0.y + r0.h - 2; y += 5) this.lamps.rect(r0.x + 2, y, r0.w - 4, 4).fill(y % 10 < 5 ? 0x55556a : 0x48485c);
        continue;
      }
      this.lamps.rect(r0.x + r0.w / 2 - 8, r0.y + 2, 16, 2).fill({ color: 0xfff2c0, alpha: 0.4 + lamp * 0.6 });
      if (lamp > 0.05) this.lamps.ellipse(r0.x + r0.w / 2, r0.y + 12, 34, 12).fill({ color: 0xffc870, alpha: 0.1 * lamp });
    }
  }
}
