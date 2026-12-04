// 外食・食品的動態場景（Pixi）：食品工廠（煙囪冒煙、輸送帶上的成品箱顏色＝品牌稀有度）、貨車開往超市與百貨、
// 路旁的外食分店（暖簾顏色＝站分級，客人進門，供貨不足掛「售完」）、左上品牌徽章（顏色與方塊數＝稀有度）、右上 14 天產量（藍）與營收（橘）走勢。
// 沿用科技場景的做法（整數倍放大、ResizeObserver、lifeBegin/lifeEnd/retireApp）。
import "pixi.js/unsafe-eval";
import { Application, Container, Graphics } from "pixi.js";
import { rarityTierIndex } from "@coidle/shared";
import { makeRng } from "../../stage/crowd";
import { lifeBegin, lifeEnd, retireApp } from "../../ui/pixiLife";
import { daylight } from "./PharmaStage.sim";
import { GROUND_Y, H, MAX_OUTLET, PLANT_W, SHELF_W, W, layoutOf, rarityColor, trafficOf, type Slot, type StageInput } from "./FoodStage.sim";

const mix = (a: number, b: number, t: number): number => {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return (Math.round(ar + (br - ar) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t);
};
const SKIN = 0xf0d5b5;
const CLOTH = [0x6a7fb5, 0xe0b36a, 0xd9778a, 0x78b887, 0xb99be0, 0x8aa0a8];
const BLUE = 0x4fa3e8;
const ORANGE = 0xf29a3c;
const NOREN: Record<string, number> = { xl: 0xf2c94c, l: 0xd9534f, m: 0xf29a3c, s: 0x9aa3b2 };

interface Walker {
  off: number;
  v: number;
  col: number;
  phase: number;
  target: number;
}
interface Box {
  x: number;
  slot: number;
  col: number;
}
interface Truck {
  x: number;
  from: number;
  wait: number;
}
interface Puff {
  x: number;
  y: number;
  t: number;
}

export class FoodStage {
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
  private walkers: Walker[] = [];
  private boxes: Box[] = [];
  private trucks: Truck[] = [];
  private puffs: Puff[] = [];
  private puffClock = 0;

  private constructor(private host: HTMLElement) {
    const r = makeRng(9127);
    for (let x = 0; x < W; ) {
      const w = Math.min(10 + Math.floor(r() * 16), W - x);
      this.skyline.push({ x, w, h: 14 + Math.floor(r() * 30) });
      x += w + 1;
    }
    for (let i = 0; i < 70; i++) this.rain.push({ x: r() * W, y: r() * H, v: 90 + r() * 70 });
    for (let i = 0; i < 10; i++) this.walkers.push({ off: r(), v: (0.012 + r() * 0.02) * (r() < 0.5 ? -1 : 1), col: Math.floor(r() * CLOTH.length), phase: r() * 6, target: Math.floor(r() * 12) });
    for (let i = 0; i < 3; i++) this.trucks.push({ x: -40, from: i, wait: i * 2.5 });
  }

  static async create(host: HTMLElement): Promise<FoodStage> {
    const s = new FoodStage(host);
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
    this.draw(this.input, dt);
  }

  private draw(inp: StageInput, dt: number): void {
    const g = this.g;
    g.clear();
    const light = daylight(this.minute);
    const stormy = inp.weather === "storm";
    const rainy = inp.weather === "rain" || stormy;
    const day = light * (stormy ? 0.55 : rainy ? 0.75 : 1);
    const night = light < 0.5;
    g.rect(0, 0, W, H).fill(mix(0x0b1030, 0x8fc3e8, day));
    if (light < 0.4 && !rainy) for (let i = 0; i < 26; i++) g.rect((i * 53) % W, (i * 29) % 60, 1, 1).fill(0xffffff, 0.8 - light);
    if (light < 0.3) g.circle(318, 44, 6).fill(0xf4efd0, 0.9);
    else if (light > 0.6) g.circle(44, 40, 6).fill(0xfff2b0, stormy ? 0.2 : 0.9);
    for (const b of this.skyline) {
      g.rect(b.x, GROUND_Y - b.h, b.w, b.h).fill(mix(0x121a30, 0xa3b7cf, day), 0.7);
      if (night) for (let k = 0; k < 3; k++) g.rect(b.x + 2 + (k % 2) * 4, GROUND_Y - b.h + 3 + k * 6, 2, 2).fill(0xffd78a, 0.5);
    }
    g.rect(0, GROUND_Y, W, H - GROUND_Y).fill(mix(0x182030, 0x6e8c5c, day));
    g.rect(0, GROUND_Y, W, 8).fill(mix(0x2a2f3a, 0xbdbfc7, day));
    g.rect(0, GROUND_Y + 10, W, 14).fill(mix(0x1c212b, 0x4a4f5a, day));
    for (let x = 0; x < W; x += 16) g.rect(x, GROUND_Y + 17, 8, 1).fill(0xe8e2b0, 0.6);

    const lay = layoutOf(inp);
    for (const sl of lay.slots) {
      if (sl.kind === "plant") this.drawPlant(g, sl, inp, night, day, dt);
      else this.drawShelf(g, sl, inp, night, day);
    }
    if (lay.slots.length === 0) {
      g.rect(W / 2 - 30, GROUND_Y - 26, 60, 22).fill(mix(0x232b40, 0xd9d4c4, day));
      g.rect(W / 2 - 22, GROUND_Y - 22, 44, 8).fill(ORANGE);
      g.rect(W / 2 - 8, GROUND_Y - 12, 16, 3).fill(0xffffff);
    }
    for (let i = 0; i < Math.min(8, lay.extra.plants); i++) g.circle(10 + i * 6, GROUND_Y + 28, 2).fill(BLUE);
    for (let i = 0; i < Math.min(8, lay.extra.shelves); i++) g.circle(W - 10 - i * 6, GROUND_Y + 28, 2).fill(0x5fbf7f);
    this.drawLab(g, inp, night, day);
    this.drawStores(g, inp, night, day);
    this.drawTrucks(g, lay.slots, inp, night, dt);
    this.drawOutlets(g, inp, night, day);
    if (rainy) {
      const n = stormy ? this.rain.length : Math.floor(this.rain.length * 0.5);
      for (let i = 0; i < n; i++) {
        const r = this.rain[i]!;
        r.y += r.v * (stormy ? 1.6 : 1) * dt;
        r.x -= stormy ? 1.2 : 0.3;
        if (r.y > H) {
          r.y = -4;
          r.x = (r.x + W) % W;
        }
        g.rect(r.x, r.y, 1, stormy ? 5 : 3).fill(0xb7cbe8, 0.55);
      }
    }
    this.drawHud(g, inp);
  }

  /** 食品工廠：煙囪冒煙（負荷越高越濃）、輸送帶上的成品箱（顏色＝品牌的稀有度）、沒有品牌就不開線 */
  private drawPlant(g: Graphics, sl: Slot, inp: StageInput, night: boolean, day: number, dt: number): void {
    const x = sl.x;
    const w = PLANT_W;
    const top = GROUND_Y - 34;
    const body = mix(0x1d2438, 0xdbd3c4, day);
    g.rect(x, top, w, 34).fill(body);
    g.rect(x - 1, top - 3, w + 2, 4).fill(mix(body, 0x000000, 0.4));
    g.rect(x + 3, top + 3, 16, 7).fill(ORANGE);
    g.rect(x + 6, top + 5, 10, 3).fill(0xffffff, 0.9);
    g.rect(x + w - 14, top - 16, 7, 16).fill(mix(0x2a3040, 0x9a8f80, day));
    g.rect(x + w - 15, top - 18, 9, 3).fill(mix(0x2a3040, 0x6c6258, day));
    const running = inp.hasBrand && inp.load > 0;
    if (sl.i === 0) this.puffClock += dt;
    if (running && sl.i === 0 && this.puffClock > 0.5 / Math.max(0.3, inp.load) && this.puffs.length < 18) {
      this.puffClock = 0;
      for (let k = 0; k < Math.min(3, inp.plants); k++) this.puffs.push({ x: 6 + k * (PLANT_W + 3) + w - 11, y: top - 18, t: 0 });
    }
    for (let k = 0; k < 3; k++) g.rect(x + 4 + k * 14, top + 12, 10, 7).fill(night ? 0xffe9a3 : mix(0x2a3550, 0xbfe6f2, day * 0.8), night ? 0.85 : 1);
    g.rect(x + 3, top + 27, w - 6, 3).fill(0x2b2f38);
    const col = inp.brands.length > 0 ? rarityColor(inp.brands[sl.i % inp.brands.length]!) : 0x555b66;
    if (running && Math.random() < inp.load * 2.4 * dt && this.boxes.length < 26) this.boxes.push({ x: x + 3, slot: sl.i, col });
    for (let i = this.boxes.length - 1; i >= 0; i--) {
      const b = this.boxes[i]!;
      if (b.slot !== sl.i) continue;
      b.x += 15 * dt;
      if (b.x > x + w - 5) this.boxes.splice(i, 1);
      else g.rect(Math.round(b.x), top + 23, 5, 4).fill(b.col);
    }
    g.circle(x + 6, top - 5, 2).fill(running ? 0x4ade80 : 0xff4b4b, 0.9);
    if (!inp.hasBrand) g.rect(x + 3, top + 20, w - 6, 2).fill(0xff4b4b, 0.6);
  }

  /** 通路櫃位：小超市（綠遮陽棚、貨架亮格＝知名度）與百貨（高樓、掛旗） */
  private drawShelf(g: Graphics, sl: Slot, inp: StageInput, night: boolean, day: number): void {
    const x = sl.x;
    const w = SHELF_W;
    const dept = sl.i === 1;
    const h = dept ? 46 : 30;
    const top = GROUND_Y - h;
    const body = mix(0x1d2438, dept ? 0xe8dccb : 0xd6dde6, day);
    g.rect(x, top, w, h).fill(body);
    g.rect(x - 1, top - 2, w + 2, 3).fill(mix(body, 0x000000, 0.4));
    if (dept) {
      g.rect(x + w / 2 - 1, top - 10, 2, 8).fill(0xcfd5df);
      g.rect(x + w / 2 + 1, top - 10, 7, 4).fill(0xd9534f);
      for (let f = 0; f < 3; f++) for (let c = 0; c < 2; c++) g.rect(x + 4 + c * 13, top + 5 + f * 11, 9, 7).fill(night ? 0xffe9a3 : mix(0x2a3550, 0xbfe6f2, day * 0.8), night ? 0.85 : 1);
    } else {
      g.rect(x, top + 4, w, 5).fill(0x3f9e63);
      for (let k = 0; k < w; k += 5) g.rect(x + k, top + 9, 3, 2).fill(0x2f7a4c);
      const lit = Math.round(8 * Math.min(1, inp.aw / 70));
      for (let k = 0; k < 8; k++) g.rect(x + 3 + (k % 4) * 6, top + 14 + Math.floor(k / 4) * 6, 4, 4).fill(k < lit ? (night ? 0xffe9a3 : 0xf2c94c) : mix(0x2a3550, 0x9aa8bb, day));
    }
    g.rect(x + w / 2 - 3, GROUND_Y - 7, 6, 7).fill(night ? 0xffe9a3 : mix(0x2a3550, 0x9fc4d8, day), 0.9);
  }

  /** 貨車：從工廠開往右邊的通路（負荷越高越多輛）；煙也在這裡畫 */
  private drawTrucks(g: Graphics, slots: Slot[], inp: StageInput, night: boolean, dt: number): void {
    const plants = slots.filter((s) => s.kind === "plant");
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i]!;
      p.t += dt * 0.5;
      if (p.t >= 1) {
        this.puffs.splice(i, 1);
        continue;
      }
      g.circle(p.x + Math.sin(p.t * 5) * 2, p.y - p.t * 22, 2 + p.t * 3).fill(0xe8edf5, 0.55 * (1 - p.t));
    }
    if (plants.length === 0) return;
    const n = trafficOf(inp).trucks;
    for (let i = 0; i < n; i++) {
      const v = this.trucks[i]!;
      if (v.wait > 0) {
        v.wait -= dt;
        if (v.wait <= 0) {
          v.from = i % plants.length;
          v.x = plants[v.from]!.x + PLANT_W - 6;
        }
        continue;
      }
      v.x += 26 * dt;
      if (v.x > W + 20) {
        v.wait = 1.5 + i;
        continue;
      }
      const y = GROUND_Y + 13;
      const col = inp.brands.length > 0 ? rarityColor(inp.brands[i % inp.brands.length]!) : 0x777f8c;
      g.rect(v.x, y - 8, 14, 8).fill(0xf2f2f2);
      g.rect(v.x + 14, y - 6, 6, 6).fill(ORANGE);
      g.rect(v.x + 15, y - 5, 4, 2).fill(0xbfe3f5);
      g.rect(v.x + 3, y - 6, 8, 2).fill(col);
      g.circle(v.x + 3, y, 2).fill(0x14161c);
      g.circle(v.x + 17, y, 2).fill(0x14161c);
      if (night) g.rect(v.x + 20, y - 4, 4, 2).fill(0xfff6b0, 0.35);
    }
  }

  /** 研發室：白色小樓，樓層高度＝級數；有案子在跑時燒瓶冒泡、窗戶閃藍光 */
  private drawLab(g: Graphics, inp: StageInput, night: boolean, day: number): void {
    const x = 170;
    const h = 20 + Math.min(7, inp.lab ?? 0) * 3;
    const top = GROUND_Y - h;
    const busy = (inp.rnd ?? 0) > 0;
    g.rect(x, top, 28, h).fill(mix(0x28324a, 0xeef3f8, day));
    g.rect(x - 1, top - 3, 30, 3).fill(0x5aa9f0);
    for (let row = top + 5; row < GROUND_Y - 10; row += 7) for (let k = 0; k < 3; k++) g.rect(x + 4 + k * 8, row, 5, 4).fill(busy && (Math.floor(this.t * 3) + k) % 3 === 0 ? 0x7fe3ff : night ? 0xffe9a3 : 0x8fb4d6);
    // 屋頂的燒瓶
    g.rect(x + 12, top - 11, 4, 4).fill(0xdfe8f2);
    g.poly([x + 12, top - 7, x + 16, top - 7, x + 20, top - 3, x + 8, top - 3]).fill(busy ? 0x7fe3ff : 0xdfe8f2);
    if (busy) for (let k = 0; k < 3; k++) g.circle(x + 14 + (k - 1) * 2, top - 13 - ((this.t * 7 + k * 4) % 12), 1.2).fill(0x7fe3ff, 0.7);
  }

  /** 進駐商場的店：中間的商場大樓，每間店一個金色招牌櫥窗（虧損的閃紅） */
  private drawStores(g: Graphics, inp: StageInput, night: boolean, day: number): void {
    const stores = inp.stores ?? [];
    if (stores.length === 0) return;
    const x = 204;
    g.rect(x, GROUND_Y - 46, 46, 46).fill(mix(0x1f2942, 0xc9d6e6, day));
    g.rect(x - 1, GROUND_Y - 49, 48, 4).fill(mix(0x3a4666, 0x7c8ca6, day));
    stores.slice(0, 8).forEach((ok, i) => {
      const sx = x + 3 + (i % 2) * 22;
      const sy = GROUND_Y - 43 + Math.floor(i / 2) * 10;
      g.rect(sx, sy, 18, 3).fill(ok || Math.floor(this.t * 2) % 2 === 0 ? 0xf2c94c : 0xff4b4b);
      g.rect(sx, sy + 3, 18, 5).fill(night ? 0xffd78a : 0xfff4d0, 0.9);
      const walk = (this.t * 4 + i * 5) % 14;
      g.rect(sx + 2 + walk, sy + 4, 2, 4).fill(CLOTH[i % CLOTH.length]!);
    });
  }

  /** 外食分店：路旁最多 6 間，暖簾顏色＝站分級；亮燈、客人進門；供貨不足掛閃紅牌、沒有品牌掛灰牌 */
  private drawOutlets(g: Graphics, inp: StageInput, night: boolean, day: number): void {
    const n = Math.min(MAX_OUTLET, inp.outlets.length);
    const xs: number[] = [];
    for (let i = 0; i < n; i++) {
      const x = 8 + i * 58;
      const y = GROUND_Y + 48;
      xs.push(x + 20);
      const noren = NOREN[inp.outlets[i]!] ?? ORANGE;
      g.rect(x, y - 22, 44, 22).fill(mix(0x241d2c, 0xe9d9c0, day));
      g.rect(x - 1, y - 25, 46, 4).fill(mix(0x3a2a22, 0x9b5a3a, day));
      g.rect(x + 3, y - 18, 38, 3).fill(noren);
      for (let k = 0; k < 6; k++) g.rect(x + 4 + k * 6, y - 15, 4, 5).fill(noren, 0.8);
      g.rect(x + 5, y - 9, 12, 9).fill(night ? 0xffe9a3 : mix(0x2a3550, 0xbfe6f2, day * 0.8), night ? 0.9 : 1);
      g.rect(x + 22, y - 9, 17, 9).fill(night ? 0xffd78a : mix(0x2a3550, 0xd9c79a, day), 0.9);
      if (!inp.hasBrand) g.rect(x + 14, y - 21, 16, 4).fill(0x777f8c);
      else if (inp.fill < 0.7) g.rect(x + 14, y - 21, 16, 4).fill(Math.floor(this.t * 2) % 2 === 0 ? 0xff4b4b : 0x6a2a2a);
      else for (let k = 0; k < 2; k++) g.circle(x + 30 + k * 4, y - 28 - ((this.t * 6 + k * 3) % 8), 1.5).fill(0xffffff, 0.35);
    }
    const people = trafficOf(inp).people;
    for (let i = 0; i < Math.min(people, this.walkers.length); i++) {
      const p = this.walkers[i]!;
      const idx = n > 0 ? p.target % n : -1;
      let x = (((p.off + this.t * p.v) % 1) + 1) % 1 * W;
      let y = GROUND_Y + 2 + (i % 2) * 3;
      if (idx >= 0 && inp.hasBrand && i % 2 === 0) {
        const k = (Math.sin(this.t * 0.5 + p.phase) + 1) / 2;
        if (k > 0.55) {
          x = xs[idx]! + (i % 4 === 0 ? -4 : 4);
          y = GROUND_Y + 36 + (i % 3);
        }
      }
      g.rect(x, y, 2, 4).fill(CLOTH[p.col]!);
      g.rect(x, y - 2, 2, 2).fill(SKIN);
    }
  }

  private drawHud(g: Graphics, inp: StageInput): void {
    const stars = Math.max(0, Math.min(5, Math.round(inp.rep / 20)));
    for (let i = 0; i < 5; i++) g.rect(8 + i * 7, 8, 5, 5).fill(i < stars ? 0xf2c94c : 0x2a3350);
    inp.brands.slice(0, 10).forEach((r, i) => {
      const x = 8 + i * 17;
      g.rect(x, 18, 15, 15).fill(0x0e1626, 0.85);
      g.rect(x, 18, 15, 15).stroke({ width: 1, color: rarityColor(r), alpha: 0.95 });
      const tier = rarityTierIndex(r) + 1;
      for (let k = 0; k < tier; k++) g.rect(x + 2 + k * 3, 29, 2, 2).fill(rarityColor(r));
      g.rect(x + 4, 21, 7, 5).fill(rarityColor(r), 0.8);
      g.rect(x + 5, 22, 5, 1).fill(0xffffff, 0.7);
    });
    const sx = W - 94;
    g.rect(sx - 3, 5, 92, 30).fill(0x0b1030, 0.55);
    inp.trend.forEach((t, k) => {
      const x = sx + Math.floor((k * 86) / Math.max(1, inp.trend.length));
      const oh = Math.round(t.units * 24);
      const ph = Math.round(t.rev * 24);
      if (oh > 0) g.rect(x, 5 + 27 - oh, 3, oh).fill(BLUE, 0.9);
      if (ph > 0) g.rect(x + 3, 5 + 27 - ph, 2, ph).fill(ORANGE, 0.9);
    });
    g.rect(sx, 5 + 27, 86, 1).fill(0xffffff, 0.25);
    if (inp.event) {
      const on = Math.floor(this.t * 3) % 2 === 0;
      g.rect(10, 38, 2, 8).fill(0xffffff);
      g.circle(11, 37, 3).fill(on ? 0xff8a3b : 0x4a2a1a);
    }
  }
}
