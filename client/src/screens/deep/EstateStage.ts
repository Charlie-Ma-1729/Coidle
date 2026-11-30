// 不動產的動態場景（Pixi）：一排地塊——空地有圍籬與出售牌、施工中的有鷹架與吊車與進度、完工的住宅／商辦大樓依入居率亮窗、
// 新築招租期掛旗、街上人車、日夜與雨、3–4 月櫻花瓣（搬家旺季）、右上角地價走勢。沿用私鐵場景的做法（整數倍放大、ResizeObserver）。
import "pixi.js/unsafe-eval";
import { Application, Container, Graphics } from "pixi.js";
import { makeRng } from "../../stage/crowd";
import { lifeBegin, lifeEnd, retireApp } from "../../ui/pixiLife";
import { FLOOR_H, GROUND_Y, H, SLOT_W, W, daylight, districtSpans, floorsOf, slotX, trafficOf, windowLit, windowRank, type LotView, type StageInput } from "./EstateStage.sim";

const mix = (a: number, b: number, t: number): number => {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return (Math.round(ar + (br - ar) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t);
};
const DISTRICT_COLOR = { front: 0xe0b44a, town: 0x6aa0d8, suburb: 0x6fbf73 } as const;
const BODY = { housing: 0xd9c9b0, office: 0x8fa3bd } as const;

export class EstateStage {
  private app!: Application;
  private world = new Container();
  private g = new Graphics();
  private input: StageInput | null = null;
  private minute = 9 * 60;
  private t = 0;
  private destroyed = false;
  private ro: ResizeObserver | null = null;
  private skyline: { x: number; w: number; h: number }[] = [];
  private rain: { x: number; y: number; v: number }[] = [];
  private petals: { x: number; y: number; v: number; ph: number }[] = [];
  private walkers: { off: number; v: number; lane: number; col: number }[] = [];
  private cars: { off: number; v: number; col: number }[] = [];

  private constructor(private host: HTMLElement) {
    const r = makeRng(9021);
    for (let x = 0; x < W; ) {
      const w = Math.min(12 + Math.floor(r() * 18), W - x);
      this.skyline.push({ x, w, h: 18 + Math.floor(r() * 36) });
      x += w + 1;
    }
    for (let i = 0; i < 70; i++) this.rain.push({ x: r() * W, y: r() * H, v: 90 + r() * 70 });
    for (let i = 0; i < 30; i++) this.petals.push({ x: r() * W, y: r() * H, v: 8 + r() * 10, ph: r() * 6 });
    for (let i = 0; i < 14; i++) this.walkers.push({ off: r(), v: (0.012 + r() * 0.02) * (r() < 0.5 ? -1 : 1), lane: Math.floor(r() * 2), col: Math.floor(r() * 5) });
    for (let i = 0; i < 6; i++) this.cars.push({ off: r(), v: (0.05 + r() * 0.05) * (i % 2 ? -1 : 1), col: Math.floor(r() * 5) });
  }

  static async create(host: HTMLElement): Promise<EstateStage> {
    const s = new EstateStage(host);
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
    s.world.addChild(s.g);
    app.stage.addChild(s.world);
    s.fit();
    app.ticker.add((tk) => s.tick(tk.deltaMS / 1000));
    return s;
  }

  setInput(inp: StageInput): void {
    const resync = !this.input || Math.abs(inp.minute - this.minute) > 3 || inp.day !== this.input.day;
    this.input = inp;
    if (resync) this.minute = inp.minute;
  }

  destroy(): void {
    this.destroyed = true;
    this.ro?.disconnect();
    if (this.app) retireApp(this.app, true, { children: true });
  }

  private fit(): void {
    if (!this.app) return;
    const sw = this.app.screen.width;
    const sh = this.app.screen.height;
    const raw = Math.min(sw / W, sh / H);
    const sc = raw >= 1 ? Math.floor(raw * 4) / 4 : raw;
    this.world.scale.set(sc);
    this.world.position.set(Math.round((sw - W * sc) / 2), Math.round((sh - H * sc) / 2));
  }

  private tick(dt: number): void {
    if (this.destroyed || !this.input) return;
    this.t += dt;
    this.minute = (this.minute + dt * 6) % 1440;
    this.draw(this.input);
  }

  private draw(inp: StageInput): void {
    const g = this.g;
    g.clear();
    const light = daylight(this.minute);
    const stormy = inp.weather === "storm";
    const rainy = inp.weather === "rain" || stormy;
    const dim = stormy ? 0.55 : rainy ? 0.75 : 1;
    const day = light * dim;
    g.rect(0, 0, W, H).fill(mix(0x0b1030, 0x86bde8, day));
    if (light < 0.4 && !rainy) for (let i = 0; i < 26; i++) g.rect((i * 53) % W, (i * 29) % 60, 1, 1).fill(0xffffff, 0.8 - light);
    if (light < 0.3) g.circle(318, 70, 7).fill(0xf4efd0, 0.9);
    else if (light > 0.6) g.circle(48, 66, 7).fill(0xfff2b0, stormy ? 0.2 : 0.9);
    // 遠景天際線（淡）
    for (const b of this.skyline) g.rect(b.x, GROUND_Y - b.h, b.w, b.h).fill(mix(0x121a30, 0x9db4cf, day), 0.75);
    // 地面、人行道、馬路
    g.rect(0, GROUND_Y, W, H - GROUND_Y).fill(mix(0x182030, 0x6a8a58, day));
    g.rect(0, GROUND_Y, W, 8).fill(mix(0x2a2f3a, 0xb9bcc4, day));
    g.rect(0, GROUND_Y + 10, W, 14).fill(mix(0x1c212b, 0x4a4f5a, day));
    for (let x = 0; x < W; x += 16) g.rect(x, GROUND_Y + 17, 8, 1).fill(0xe8e2b0, 0.6);

    const night = light < 0.5;
    inp.lots.forEach((lot, i) => this.drawLot(g, lot, i, light, day, night));

    // 地區底帶（駅前金／住宅街藍／郊外綠）
    for (const sp of districtSpans(inp.lots)) {
      const x0 = slotX(sp.from);
      const x1 = slotX(sp.to) - 2;
      g.rect(x0, GROUND_Y + 28, x1 - x0, 3).fill(DISTRICT_COLOR[sp.district]);
      g.rect(x0, GROUND_Y + 28, 1, 6).fill(DISTRICT_COLOR[sp.district]);
      g.rect(x1 - 1, GROUND_Y + 28, 1, 6).fill(DISTRICT_COLOR[sp.district]);
    }
    if (inp.lots.length === 0) {
      g.rect(W / 2 - 40, GROUND_Y - 22, 80, 14).fill(0x2b3550);
      g.rect(W / 2 - 38, GROUND_Y - 20, 76, 10).fill(0x3a476b);
    }

    // 行人與車
    const tr = trafficOf(inp.lots);
    const span = Math.max(80, slotX(Math.max(1, inp.lots.length)) + 20);
    for (let i = 0; i < Math.min(tr.people, this.walkers.length); i++) {
      const p = this.walkers[i]!;
      const x = (((p.off + this.t * p.v) % 1) + 1) % 1 * span;
      const y = GROUND_Y + 2 + p.lane * 3;
      const c = [0x6a7fb5, 0xe0b36a, 0xd9778a, 0x78b887, 0xb99be0][p.col]!;
      g.rect(x, y, 2, 4).fill(c);
      g.rect(x, y - 2, 2, 2).fill(0xf0d5b5);
    }
    if (!stormy)
      for (let i = 0; i < Math.min(tr.cars, this.cars.length); i++) {
        const c = this.cars[i]!;
        const x = (((c.off + this.t * c.v) % 1) + 1) % 1 * (span + 30) - 10;
        const col = [0xe05a47, 0x4f9dde, 0xe0a640, 0xf2f2f2, 0x5bb581][c.col]!;
        const y = GROUND_Y + (c.v > 0 ? 14 : 19);
        g.rect(x, y, 10, 4).fill(col);
        g.rect(x + 2, y - 2, 6, 2).fill(mix(col, 0xffffff, 0.3));
        g.rect(c.v > 0 ? x + 9 : x, y + 1, 1, 2).fill(0xfff6b0);
        if (night) g.rect(c.v > 0 ? x + 10 : x - 4, y + 1, 4, 2).fill(0xfff6b0, 0.3);
      }

    // 搬家旺季：櫻花瓣
    if (inp.spring && !rainy)
      for (const p of this.petals) {
        p.y += p.v * (1 / 60);
        p.x += Math.sin(this.t + p.ph) * 0.2 + 0.1;
        if (p.y > H) p.y = -3;
        if (p.x > W) p.x = 0;
        g.rect(p.x, p.y, 2, 1).fill(0xf6b4c6, 0.85);
      }
    // 雨
    if (rainy) {
      const n = stormy ? this.rain.length : Math.floor(this.rain.length * 0.5);
      for (let i = 0; i < n; i++) {
        const r = this.rain[i]!;
        r.y += r.v * (stormy ? 1.6 : 1) * (1 / 60);
        r.x -= stormy ? 1.2 : 0.3;
        if (r.y > H) {
          r.y = -4;
          r.x = (r.x + W) % W;
        }
        g.rect(r.x, r.y, 1, stormy ? 5 : 3).fill(0xb7cbe8, 0.55);
      }
    }
    // 地價走勢（右上）：最近 60 天，高於 1 偏金、低於 1 偏紅
    const sx = W - 96;
    g.rect(sx - 3, 5, 92, 28).fill(0x0b1030, 0.55);
    const lo = 0.82;
    const hi = 1.18;
    g.rect(sx, 5 + 24 - Math.round(((1 - lo) / (hi - lo)) * 22), 86, 1).fill(0xffffff, 0.2);
    inp.trend.forEach((v, k) => {
      const h = Math.max(1, Math.round(((v - lo) / (hi - lo)) * 22));
      g.rect(sx + Math.floor((k * 86) / inp.trend.length), 5 + 24 - h, 1, h).fill(v >= 1 ? 0xe0b44a : 0xd9645a, 0.9);
    });
    g.circle(sx + 85, 5 + 24 - Math.round(((inp.land - lo) / (hi - lo)) * 22), 2).fill(0xffffff);
    // 事件閃燈
    if (inp.event) {
      const on = Math.floor(this.t * 3) % 2 === 0;
      g.rect(10, 8, 2, 8).fill(0xffffff);
      g.circle(11, 7, 3).fill(on ? 0xff8a3b : 0x4a2a1a);
    }
    if (inp.tieUp > 0) for (let k = 0; k < inp.tieUp; k++) g.circle(12 + k * 7, 26, 2).fill(0xe0b44a);
  }

  private drawLot(g: Graphics, lot: LotView, i: number, light: number, day: number, night: boolean): void {
    const x = slotX(i);
    const w = SLOT_W - 6;
    const bx = x + 2;
    const gy = GROUND_Y;
    if (!lot.kind && !lot.building) {
      // 空地：草皮、圍籬、出售牌
      g.rect(bx, gy - 3, w, 3).fill(mix(0x1f3a22, 0x7fa860, day));
      for (let fx = bx; fx <= bx + w; fx += 5) g.rect(fx, gy - 9, 1, 8).fill(mix(0x3a3f4a, 0xb08a4a, day));
      g.rect(bx, gy - 8, w, 1).fill(mix(0x3a3f4a, 0xb08a4a, day));
      g.rect(bx + 7, gy - 22, 1, 14).fill(0xcfd3da);
      g.rect(bx + 3, gy - 24, 11, 7).fill(0xd94b4b);
      g.rect(bx + 5, gy - 22, 7, 1).fill(0xffffff);
      g.rect(bx + 5, gy - 20, 5, 1).fill(0xffffff);
      return;
    }
    if (lot.building) {
      const kind = lot.building.kind;
      const total = floorsOf(kind) * FLOOR_H;
      const upto = Math.max(2, Math.round(total * lot.building.progress));
      // 基礎與鷹架
      g.rect(bx, gy - 3, w, 3).fill(mix(0x2a2f3a, 0x8a8f99, day));
      g.rect(bx + 2, gy - 3 - upto, w - 4, upto).fill(mix(0x3a3f4a, 0x9aa0aa, day), 0.55);
      for (let sy = gy - 6; sy > gy - 3 - upto; sy -= 6) g.rect(bx, sy, w, 1).fill(0xe8c14a, 0.9);
      g.rect(bx, gy - 3 - total, 1, total).fill(0xe8c14a, 0.5);
      g.rect(bx + w - 1, gy - 3 - total, 1, total).fill(0xe8c14a, 0.5);
      // 吊車：塔身＋旋轉的吊臂＋吊鉤
      const cx = bx + w - 3;
      const top = gy - 3 - total - 10;
      g.rect(cx, top, 2, total + 10).fill(0xe8c14a);
      const sw = Math.sin(this.t * 0.8 + i) * 6;
      g.rect(cx - 16 + sw / 2, top, 26, 2).fill(0xe8c14a);
      g.rect(cx - 12 + sw, top + 2, 1, 9 + Math.sin(this.t * 1.5 + i) * 2).fill(0xcccccc);
      g.rect(cx - 14 + sw, top + 11, 5, 3).fill(0xe07a3a);
      g.rect(bx, gy + 6, w * lot.building.progress, 2).fill(0x4fd1c5);
      return;
    }
    const kind = lot.kind!;
    const floors = floorsOf(kind);
    const h = floors * FLOOR_H;
    const body = mix(mix(0x1d2438, BODY[kind], day), 0x1d2438, 0.1);
    g.rect(bx, gy - 3 - h, w, h).fill(body);
    g.rect(bx - 1, gy - 4 - h, w + 2, 2).fill(mix(body, 0x000000, 0.35));
    const cols = kind === "housing" ? 3 : 4;
    const stepX = kind === "housing" ? 6 : 5;
    const ox = kind === "housing" ? 3 : 2;
    for (let f = 0; f < floors; f++)
      for (let c = 0; c < cols; c++) {
        const k = f * cols + c;
        const lit = windowLit(lot.occ, windowRank(i, k), this.minute, kind);
        const wy = gy - 3 - h + f * FLOOR_H + 1;
        const col = lit ? (night ? 0xffd66b : mix(0xcfe3f6, 0xffe9a3, 0.3)) : night ? 0x182033 : mix(0x6c819c, 0x9fb7d2, light * 0.5);
        g.rect(bx + ox + c * stepX, wy, 3, 2).fill(col, lit && !night ? 0.8 : 1);
      }
    // 入口
    g.rect(bx + w / 2 - 2, gy - 6, 4, 3).fill(night ? 0xffe9a3 : 0x4a5568);
    // 招租旗（新築還在爬坡）
    if (lot.leasing) {
      g.rect(bx + 2, gy - 3 - h - 10, 1, 9).fill(0xcfd3da);
      const wave = Math.sin(this.t * 4 + i) * 1;
      g.rect(bx + 3, gy - 3 - h - 10, 8 + wave, 4).fill(0xff9a3d);
    }
    // 屋頂設備（商辦）
    if (kind === "office") {
      g.rect(bx + w - 7, gy - 3 - h - 4, 5, 3).fill(mix(body, 0xffffff, 0.2));
      g.rect(bx + 3, gy - 3 - h - 6, 1, 5).fill(0xb0b6c0);
      if (night) g.circle(bx + 3, gy - 3 - h - 7, 1).fill(Math.floor(this.t * 2) % 2 ? 0xff3b3b : 0x4a1a1a);
    }
  }
}
