// 賽馬事業的動態場景（Pixi，像素風）：看台與人群、大螢幕、跑道上的馬、廄舍、牧場、攤位、場外發售所、停車場、夜間照明。
// 沿用其他事業場景的做法（整數倍放大、ResizeObserver、lifeBegin/lifeEnd/retireApp）。
import "pixi.js/unsafe-eval";
import { Application, Container, Graphics } from "pixi.js";
import { drawFigure } from "../../stage/riot";
import { makeRng } from "../../stage/crowd";
import { lifeBegin, lifeEnd, retireApp } from "../../ui/pixiLife";
import { placeWorld, type Cam } from "../../ui/camera";
import { daylight } from "./PharmaStage.sim";
import { H, W, layoutOf, type KeibaStageInput } from "./KeibaStage.sim";
import type { LiveFrame } from "../keiba/venueRace";

const mix = (a: number, b: number, t: number): number => {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return (Math.round(ar + (br - ar) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t);
};
const SHIRT = [0x6a7fb5, 0xe0b36a, 0xd9778a, 0x78b887, 0xb99be0, 0x8aa0a8];
/** 跑道上每公尺幾個像素、領先馬固定畫在哪個 x（鏡頭跟著領先馬，和轉播的側面跟拍一樣） */
const PPM = 5;
const LEAD_X = 270;
/** 晨操的騎手服色 */
const SILKS = [0xf2f2f2, 0x2b2b30, 0xd9534f, 0x3f7fd9, 0xf2c94c, 0x4caf6a, 0xf29a3c, 0xf08cb4];
const COATS = [0x8a4b2a, 0x6b3a22, 0x3a2a24, 0xa8673a, 0x9b9aa0, 0x5a2f1c];

export class KeibaStage {
  private app!: Application;
  private world = new Container();
  private g = new Graphics();
  private cam: Cam | null = null;
  private input: KeibaStageInput | null = null;
  private live: () => LiveFrame | null = () => null;
  private frame: LiveFrame | null = null;
  private minute = 9 * 60;
  private t = 0;
  private destroyed = false;
  private ro: ResizeObserver | null = null;
  private speckle: { x: number; y: number; c: number }[] = [];
  private rain: { x: number; y: number; v: number }[] = [];

  private constructor(private host: HTMLElement) {
    const r = makeRng(5521);
    for (let i = 0; i < 320; i++) this.speckle.push({ x: Math.floor(r() * W), y: Math.floor(r() * H), c: Math.floor(r() * 3) });
    for (let i = 0; i < 70; i++) this.rain.push({ x: r() * W, y: r() * H, v: 90 + r() * 70 });
  }

  static async create(host: HTMLElement): Promise<KeibaStage> {
    const s = new KeibaStage(host);
    const app = new Application();
    lifeBegin();
    try {
      await app.init({ background: 0x0a0e1d, resizeTo: host, antialias: false, resolution: Math.min(window.devicePixelRatio || 1, 2), autoDensity: true, roundPixels: true });
    } catch (e) {
      lifeEnd(null);
      throw e;
    }
    lifeEnd(app);
    if (s.destroyed) {
      retireApp(app, true, { children: true });
      return s;
    }
    s.app = app;
    host.appendChild(app.canvas);
    app.canvas.style.display = "block";
    s.ro = new ResizeObserver(() => {
      if (s.destroyed || !s.app) return;
      s.app.resize();
      s.fit();
    });
    s.ro.observe(host);
    // 跑出場景邊緣的馬要切掉
    const mask = new Graphics().rect(0, 0, W, H).fill(0xffffff);
    s.world.addChild(s.g, mask);
    s.world.mask = mask;
    app.stage.addChild(s.world);
    s.fit();
    app.ticker.add((tk) => s.tick(tk.deltaMS / 1000));
    return s;
  }

  setInput(inp: KeibaStageInput): void {
    const resync = !this.input || Math.abs(inp.minute - this.minute) > 3 || inp.day !== this.input.day;
    this.input = inp;
    if (resync) this.minute = inp.minute;
  }

  /** 自家場地現在這一場；跑道和大螢幕照它畫 */
  setLive(live: () => LiveFrame | null): void {
    this.live = live;
  }

  setCamera(c: Cam | null): void {
    this.cam = c;
    this.fit();
  }

  destroy(): void {
    this.destroyed = true;
    this.ro?.disconnect();
    if (this.app) retireApp(this.app, true, { children: true });
  }

  private fit(): void {
    if (!this.app) return;
    placeWorld(this.world, this.app.screen.width, this.app.screen.height, W, H, this.cam);
  }

  private tick(dt: number): void {
    if (this.destroyed || !this.input) return;
    this.t += dt;
    this.minute = (this.minute + dt * 6) % 1440;
    this.draw(this.input, dt);
  }

  private draw(inp: KeibaStageInput, dt: number): void {
    const g = this.g;
    const t = this.t;
    g.clear();
    const l = layoutOf(inp);
    this.frame = inp.course > 0 ? this.live() : null;
    const light = daylight(this.minute);
    const stormy = inp.weather === "storm";
    const rainy = inp.weather === "rain" || stormy;
    const snowy = inp.weather === "snow";
    const day = light * (stormy ? 0.55 : rainy ? 0.75 : 1);
    const night = light < 0.5;
    const lit = night && inp.night > 0;
    const tone = (c: number) => mix(mix(c, 0x0b1030, 0.55), c, lit ? Math.max(day, 0.8) : day);

    // 天空、遠山、雲
    g.rect(0, 0, W, 66).fill(mix(0x0b1030, 0x8fc3e8, day));
    if (light < 0.4 && !rainy) for (let i = 0; i < 26; i++) g.rect((i * 53) % W, (i * 29) % 40, 1, 1).fill(0xffffff, 0.8 - light);
    for (let i = 0; i < 4; i++) {
      const x = ((i * 101 + t * (3 + i)) % (W + 60)) - 30;
      g.rect(x, 8 + (i % 3) * 7, 22, 4).rect(x + 5, 5 + (i % 3) * 7, 12, 3).fill(mix(0x2a3358, 0xffffff, day), rainy ? 0.9 : 0.6);
    }
    for (let x = 0; x < W; x += 4) {
      const h = 12 + Math.round(6 * Math.sin(x / 37) + 4 * Math.sin(x / 13));
      g.rect(x, 62 - h, 4, h + 4).fill(tone(snowy ? 0x9fb4c4 : 0x3f6a54));
    }
    // 地面
    g.rect(0, 62, W, H - 62).fill(tone(snowy ? 0xdfe6ee : 0x5c9a4e));
    for (const s of this.speckle) if (s.y > 64) g.rect(s.x, s.y, 1, 1).fill(tone([0x6fae5c, 0x4c8441, 0x87bd6a][s.c]!), 0.7);

    this.drawStand(inp, l.stands, l.people, tone, night);
    this.drawScreen(inp, night);
    this.drawBarns(l.barns, tone, night);
    this.drawTrack(inp, l.runners, tone);
    this.drawFront(inp, l, tone, night);

    // 照明塔
    if (inp.night > 0) {
      for (const x of [6, 118, 232, 352]) {
        g.rect(x, 30, 2, 56).fill(tone(0x8a93a8));
        g.rect(x - 4, 27, 10, 5).fill(night ? 0xfff6c0 : 0xc8d0e0);
        if (night) g.poly([x + 1, 32, x - 22, 100, x + 24, 100]).fill({ color: 0xfff2b0, alpha: 0.1 });
      }
    }
    // 鳥
    if (!night && !rainy) for (let i = 0; i < 3; i++) {
      const x = ((t * (14 + i * 3) + i * 120) % (W + 20)) - 10;
      const y = 14 + i * 6 + Math.sin(t * 2 + i) * 2;
      const up = Math.floor(t * 6 + i) % 2;
      g.rect(x, y, 2, 1).rect(x - 2, y - up, 2, 1).rect(x + 2, y - up, 2, 1).fill(0x22263a);
    }
    if (rainy || snowy) for (const p of this.rain) {
      p.y += p.v * dt * (snowy ? 0.25 : 1);
      if (p.y > H) p.y -= H;
      g.rect(p.x + (snowy ? Math.sin(p.y / 9) * 3 : 0), p.y, 1, snowy ? 1 : 4).fill(snowy ? 0xffffff : 0x9fc8ff, 0.7);
    }
    if (inp.event) {
      const on = Math.floor(t * 3) % 2 === 0;
      g.rect(176, 2, 10, 10).fill(on ? 0xffd43b : 0x8a6d00);
      g.rect(180, 4, 2, 4).rect(180, 9, 2, 2).fill(0x3b2a17);
    }
  }

  private drawStand(inp: KeibaStageInput, stands: number, people: number, tone: (c: number) => number, night: boolean): void {
    const g = this.g;
    if (stands === 0) return;
    const w = 30;
    const width = stands * w;
    // 屋頂與支柱
    g.rect(8, 30, width + 4, 5).fill(tone(0xb7413e));
    g.rect(8, 35, width + 4, 2).fill(tone(0x7d2b2a));
    for (let i = 0; i <= stands; i++) g.rect(9 + i * w, 36, 2, 44).fill(tone(0x6c7488));
    // 三層座位
    for (let row = 0; row < 3; row++) {
      const y = 46 + row * 13;
      g.rect(10, y, width, 11).fill(tone(row % 2 ? 0x9aa0b4 : 0xaeb4c6));
      g.rect(10, y + 10, width, 3).fill(tone(0x5b6178));
      for (let x = 14; x < 8 + width; x += 6) g.rect(x, y + 6, 4, 3).fill(tone(0x3f4a72));
    }
    if (night) for (let i = 0; i < stands; i++) g.rect(13 + i * w, 38, 22, 3).fill(0xffe39a, 0.9);
    const r = makeRng(77);
    for (let i = 0; i < people; i++) {
      const row = i % 3;
      const x = 14 + Math.floor(r() * (width - 8));
      const cheer = inp.raceDay && Math.floor(this.t * 4 + i) % 7 === 0 ? 2 : 0;
      const y = 50 + row * 13 - cheer;
      g.rect(x, y, 3, 3).fill(0xf0d5b5);
      g.rect(x, y - 1, 3, 1).fill(0x2b2b30);
      g.rect(x - 1, y + 3, 5, 4).fill(tone(SHIRT[i % SHIRT.length]!));
      if (cheer) g.rect(x - 2, y + 1, 1, 3).rect(x + 4, y + 1, 1, 3).fill(0xf0d5b5);
    }
  }

  private drawScreen(inp: KeibaStageInput, night: boolean): void {
    const g = this.g;
    if (inp.course <= 0) return;
    const list = this.frame?.screen;
    g.rect(172, 58, 3, 24).rect(214, 58, 3, 24).fill(0x49506a);
    g.rect(164, 30, 62, 30).fill(0x171326);
    g.rect(166, 32, 58, 26).fill(list ? 0x1f5a36 : 0x16213f);
    if (list) {
      // 由上到下就是名次，越落後越靠左
      for (const h of list.slice(0, 6)) {
        const x = Math.max(168, 215 - h.gap * 2);
        const y = 34 + h.rank * 4;
        g.rect(x, y, 5, 2).rect(x + 4, y - 1, 2, 2).fill(h.coat);
        g.rect(x + 1, y - 1, 2, 2).fill(h.silk);
      }
    } else {
      // 沒在播比賽：一圈跑馬燈
      for (let i = 0; i < 9; i++) g.rect(170 + i * 6, 44, 3, 3).fill(Math.floor(this.t * 3 + i) % 3 === 0 ? 0xffd43b : 0x3d4a7a);
    }
    if (night) g.rect(162, 28, 66, 34).fill({ color: 0x8fd0ff, alpha: 0.08 });
  }

  private drawBarns(barns: number, tone: (c: number) => number, night: boolean): void {
    const g = this.g;
    for (let i = 0; i < barns; i++) {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const x = 242 + col * 38;
      const y = 38 + row * 23;
      g.poly([x - 2, y + 7, x + 17, y - 2, x + 36, y + 7]).fill(tone(0x8a4a32));
      g.rect(x, y + 7, 34, 15).fill(tone(0xd8b98a));
      for (let p = x + 4; p < x + 34; p += 6) g.rect(p, y + 7, 1, 15).fill(tone(0xb8956a));
      // 半截門與探頭的馬
      for (const dx of [5, 20]) {
        g.rect(x + dx, y + 11, 9, 11).fill(night ? 0x5a4a20 : 0x2a1d14);
        const bob = Math.round(Math.sin(this.t * 1.3 + i * 2 + dx) * 1.2);
        const coat = tone(COATS[(i * 2 + dx) % COATS.length]!);
        g.rect(x + dx + 2, y + 12 + bob, 4, 5).rect(x + dx + 4, y + 14 + bob, 4, 3).fill(coat);
        g.rect(x + dx + 2, y + 11 + bob, 1, 2).rect(x + dx + 5, y + 11 + bob, 1, 2).fill(coat);
        g.rect(x + dx + 4, y + 13 + bob, 1, 1).fill(0x111111);
        g.rect(x + dx, y + 18, 9, 4).fill(tone(0x6b4a2b));
      }
    }
  }

  private drawTrack(inp: KeibaStageInput, runners: number, tone: (c: number) => number): void {
    const g = this.g;
    if (inp.course <= 0) {
      // 還沒蓋跑道：整地中的空地
      g.rect(6, 84, W - 12, 38).fill(tone(0x9a7a52));
      for (let x = 14; x < W - 20; x += 26) g.rect(x, 90 + (x % 3) * 8, 10, 3).fill(tone(0x7e6040));
      g.rect(150, 90, 62, 16).fill(tone(0xf4e6c4));
      g.rect(153, 93, 56, 3).rect(153, 99, 40, 3).fill(tone(0x6b4a2b));
      g.rect(160, 106, 3, 10).rect(198, 106, 3, 10).fill(tone(0x6b4a2b));
      return;
    }
    const f = this.frame;
    const racing = f?.mode === "race";
    // 比賽中鏡頭跟著領先馬，地面與欄柱往左捲
    const scroll = racing ? f.lead * PPM : 0;
    const wrap = (x: number, span: number) => (((x - scroll) % span) + span) % span;
    g.rect(0, 86, W, 34).fill(tone(0xb98a5a));
    g.rect(0, 86, W, 9).fill(tone(0x6fae4c));
    for (const s of this.speckle) g.rect(wrap(s.x, W), 96 + (s.y % 23), 1, 1).fill(tone(s.c ? 0xa77a4c : 0xcfa06c));
    for (const y of [82, 121]) {
      g.rect(0, y, W, 2).fill(tone(0xf2f2f2));
      for (let i = 0; i < 30; i++) g.rect(wrap(4 + i * 12, 360), y + 2, 2, 3).fill(tone(0xc8c8d0));
    }
    // 終點柱：比賽中依剩下的距離靠近
    const post = racing ? LEAD_X + f.rest * PPM : 300;
    if (post > -10 && post < W) {
      g.rect(post, 66, 2, 20).fill(tone(0xf2f2f2));
      g.rect(post - 4, 62, 10, 8).fill(0xd9534f);
      g.rect(post - 1, 64, 4, 4).fill(0xffffff);
    }
    if (f?.mode === "race") {
      // 外側先畫，內側蓋在上面
      for (const h of [...f.horses].sort((a, b) => a.lane - b.lane)) {
        const x = LEAD_X - h.gap * PPM;
        const y = 118 - Math.min(5, h.lane) * 4;
        this.horse(x, y, h.coat, h.silk, this.t * 11 + h.no * 1.3, tone);
        g.rect(x - 14 - (Math.floor(this.t * 9 + h.no) % 3) * 2, y + 3, 2, 2).fill(tone(0xd8b48a), 0.7);
      }
    } else if (f?.mode === "gate") {
      f.horses.forEach((h, i) => this.horse(LEAD_X - 14, 98 + (i * 21) / f.horses.length, h.coat, h.silk, Math.floor(this.t * 2 + i), tone));
      g.rect(LEAD_X + 2, 80, 3, 42).rect(LEAD_X - 26, 80, 31, 3).fill(tone(0x2f7a4f));
      for (let y = 84; y < 120; y += 6) g.rect(LEAD_X - 1, y, 3, 2).fill(tone(0xf2f2f2));
    } else if (f?.mode === "parade") {
      f.horses.forEach((h, i) => this.horse((f.t + 180) * 4 - i * 26 - 12, 108 + (i % 2) * 6, h.coat, h.silk, this.t * 4 + i, tone));
    } else if (!inp.raceDay) {
      // 平日晨操
      for (let i = runners - 1; i >= 0; i--) {
        const x = ((this.t * 28 + i * 110) % (W + 60)) - 30;
        this.horse(x, 100 + (i % 4) * 6, COATS[i % COATS.length]!, SILKS[i % 8]!, this.t * 6 + i * 1.3, tone);
      }
    }
  }

  /** 一匹朝右跑的像素馬與騎手；(x, y) 是蹄下中心 */
  private horse(x: number, y: number, coat: number, silk: number, phase: number, tone: (c: number) => number): void {
    const g = this.g;
    const c = tone(coat);
    const dark = tone(mix(coat, 0x000000, 0.45));
    const hi = tone(mix(coat, 0xffffff, 0.22));
    const f = Math.floor(phase) % 4;
    const bob = f === 1 || f === 2 ? -1 : 0;
    // 放大 1.5 倍畫（馬要比人大）
    g.save();
    // Pixi 的矩陣 scale 會連已有的位移一起放大，所以先放大再平移
    g.scaleTransform(1.5, 1.5);
    g.translateTransform(Math.round(x), Math.round(y));
    const X = 0;
    const Y = bob;
    g.rect(X - 9, 0, 19, 2).fill(0x000000, 0.22);
    // 四條腿（遠側較暗）
    const legs: [number, number, number][] = [[-6, [-3, 0, 3, 1][f]!, 1], [-4, [1, -2, -1, 3][f]!, 0], [5, [3, 1, -3, 0][f]!, 1], [7, [-1, 3, 1, -2][f]!, 0]];
    for (const [dx, sw, far] of legs) {
      const col = far ? dark : c;
      g.rect(X + dx, Y - 6, 2, 3).rect(X + dx + Math.round(sw / 2), Y - 3, 1, 2).fill(col);
      g.rect(X + dx + Math.round(sw / 2) + (sw > 0 ? 0 : -1), Y - 1, 2, 1).fill(0x1a1a1a);
    }
    g.rect(X - 8, Y - 11, 16, 6).rect(X - 7, Y - 12, 6, 1).rect(X + 3, Y - 12, 4, 1).fill(c);
    g.rect(X - 7, Y - 11, 6, 1).fill(hi);
    g.rect(X - 6, Y - 6, 12, 1).fill(dark);
    // 脖子、頭、耳朵、鬃、尾
    g.rect(X + 6, Y - 14, 4, 5).rect(X + 8, Y - 17, 4, 4).rect(X + 11, Y - 15, 4, 3).fill(c);
    g.rect(X + 8, Y - 19, 1, 2).rect(X + 10, Y - 19, 1, 2).fill(c);
    g.rect(X + 6, Y - 16, 2, 5).fill(0x1d1512);
    g.rect(X + 11, Y - 16, 1, 1).rect(X + 14, Y - 13, 1, 1).fill(0x111111);
    const sway = f < 2 ? 0 : 1;
    g.rect(X - 11, Y - 11 + sway, 3, 3).rect(X - 13, Y - 9 + sway, 3, 3).fill(0x1d1512);
    // 鞍墊與騎手
    g.rect(X - 2, Y - 12, 6, 4).fill(tone(0xf2f2f2));
    g.rect(X, Y - 14, 3, 4).fill(tone(0xf5f5f5));
    g.rect(X - 1, Y - 18, 6, 4).fill(tone(silk));
    g.rect(X + 4, Y - 17, 3, 2).fill(tone(silk));
    g.rect(X + 2, Y - 21, 3, 3).fill(0xf0d5b5);
    g.rect(X + 2, Y - 22, 4, 2).fill(tone(silk));
    g.rect(X + 1, Y - 11, 2, 3).fill(0x1a1a1a);
    g.restore();
  }

  private drawFront(inp: KeibaStageInput, l: ReturnType<typeof layoutOf>, tone: (c: number) => number, night: boolean): void {
    const g = this.g;
    // 步道
    g.rect(0, 126, 226, H - 126).fill(tone(0x8d8f9c));
    for (let x = 0; x < 226; x += 14) for (let y = 128; y < H; y += 10) g.rect(x + (y % 20 ? 7 : 0), y, 12, 1).fill(tone(0x7a7c8a));
    // 攤位
    for (let i = 0; i < l.stalls; i++) {
      const x = 6 + i * 24;
      const roof = [0xd9534f, 0x3f7fd9, 0xf29a3c][i % 3]!;
      g.rect(x, 135, 20, 4).fill(tone(roof));
      for (let k = 0; k < 20; k += 8) g.rect(x + k, 139, 4, 2).fill(tone(roof));
      g.rect(x + 1, 141, 2, 9).rect(x + 17, 141, 2, 9).fill(tone(0x6b4a2b));
      g.rect(x + 1, 146, 18, 6).fill(tone(0xc49a6c));
      if (night) g.rect(x + 3, 141, 14, 4).fill(0xffd97a, 0.8);
      const puff = (this.t * 9 + i * 5) % 12;
      g.rect(x + 9, 134 - puff, 3, 2).fill(0xffffff, Math.max(0, 0.6 - puff / 20));
    }
    // 場外發售所
    for (let i = 0; i < l.booths; i++) {
      const x = 158 + i * 22;
      g.rect(x, 130, 20, 22).fill(tone(0xe8e2d0));
      g.rect(x, 130, 20, 5).fill(tone(0x2f7a4f));
      g.rect(x + 3, 138, 14, 7).fill(night ? 0xffe39a : 0x5a6a88);
      g.rect(x + 6, 146, 8, 6).fill(tone(0x6b4a2b));
    }
    // 停車場：有餐飲或看台就有車，開賽日停滿
    const cars = l.stalls + l.stands === 0 ? 0 : inp.raceDay ? 9 : 2;
    for (let i = 0; i < cars; i++) {
      const x = 8 + i * 24;
      const col = tone(SHIRT[(i * 5) % SHIRT.length]!);
      g.rect(x + 3, 157, 10, 4).rect(x, 160, 18, 5).fill(col);
      g.rect(x + 5, 158, 6, 2).fill(0xbfe4ff);
      g.rect(x + 2, 164, 4, 3).rect(x + 12, 164, 4, 3).fill(0x1a1a22);
      if (night) g.rect(x + 17, 161, 2, 2).fill(0xfff2b0);
    }
    // 行人
    const walkers = inp.raceDay ? 8 : 2;
    for (let i = 0; i < walkers && l.stalls + l.stands + l.booths > 0; i++) {
      const span = 236;
      const forward = i % 2 === 0;
      const p = (this.t * (9 + i) + i * 61) % span;
      drawFigure(g, forward ? p - 6 : span - p - 12, 156 + (i % 3), { shirt: SHIRT[i % SHIRT.length]!, pants: 0x2b2b3a, hair: i % 3 ? 0x2b2b30 : 0x8a5a30, head: i % 4 ? "hair" : "cap" }, "walk", this.t + i, forward ? 1 : -1);
    }
    // 牧場
    g.rect(230, 126, W - 230, H - 126).fill(tone(0x6fae4c));
    for (let x = 232; x < W; x += 10) g.rect(x, 126, 2, 8).fill(tone(0xc49a6c));
    g.rect(230, 128, W - 230, 2).rect(230, 132, W - 230, 1).fill(tone(0xc49a6c));
    for (let i = 0; i < l.mares; i++) this.grazer(240 + (i % 4) * 31, 148 + Math.floor(i / 4) * 17, 1, COATS[(i + 1) % COATS.length]!, i, tone);
    for (let i = 0; i < l.foals; i++) this.grazer(256 + i * 36 + Math.round(Math.sin(this.t * 0.8 + i) * 6), 158, 0.65, COATS[(i + 3) % COATS.length]!, i + 9, tone);
  }

  /** 牧場上低頭吃草、偶爾抬頭的馬 */
  private grazer(x: number, y: number, k: number, coat: number, seed: number, tone: (c: number) => number): void {
    const g = this.g;
    const c = tone(coat);
    const s = (n: number) => Math.max(1, Math.round(n * k));
    const down = Math.floor(this.t * 0.45 + seed * 0.7) % 3 !== 0;
    g.rect(x - s(8), y, s(18), 2).fill(0x000000, 0.2);
    for (const dx of [-7, -4, 3, 6]) g.rect(x + Math.round(dx * k), y - s(6), s(2), s(6)).rect(x + Math.round(dx * k), y - 1, s(2), 1).fill(c);
    g.rect(x - s(7), y - s(6), s(15), 1).fill(tone(mix(coat, 0x000000, 0.45)));
    g.rect(x - s(8), y - s(11), s(16), s(6)).fill(c);
    if (down) g.rect(x + s(7), y - s(10), s(3), s(6)).rect(x + s(8), y - s(5), s(6), s(4)).fill(c);
    else g.rect(x + s(6), y - s(15), s(4), s(6)).rect(x + s(9), y - s(16), s(5), s(3)).rect(x + s(8), y - s(18), 1, s(2)).fill(c);
    g.rect(x - s(10), y - s(10) + (Math.floor(this.t * 2 + seed) % 2), s(3), s(6)).fill(0x1d1512);
  }
}
