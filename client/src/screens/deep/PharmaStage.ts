// 藥妝・醫療的動態場景（Pixi）：一條商店街——綠十字招牌的藥妝店（櫥窗裡四色貨架依庫存高低，晚上亮燈）、診所（候診區人數、爆滿時紅燈閃）、
// 配送倉（貨車進出）；街上行人流感高時戴口罩、打噴嚏冒白煙，花粉高時空氣中飄黃色粉點；下雨、日夜、口碑星星、右上流感／花粉 14 天走勢。
// 沿用不動產場景的做法（整數倍放大、ResizeObserver、lifeBegin/lifeEnd/retireApp）。
import "pixi.js/unsafe-eval";
import { Application, Container, Graphics } from "pixi.js";
import { makeRng } from "../../stage/crowd";
import { drawEntryMall } from "./entryMall";
import { lifeBegin, lifeEnd, retireApp } from "../../ui/pixiLife";
import { CAT_IDS } from "@coidle/shared";
import { CLINIC_W, DEPOT_W, LAB_W, GROUND_Y, H, STORE_W, W, daylight, fluLevel, layoutOf, pollenLevel, trafficOf, type Slot, type StageInput } from "./PharmaStage.sim";

const mix = (a: number, b: number, t: number): number => {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return (Math.round(ar + (br - ar) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t);
};
const SHELF_COLOR = { cold: 0x5aa9e6, allergy: 0xf2c94c, cosme: 0xe58fb1, daily: 0x6cc38a } as const;
const SKIN = 0xf0d5b5;
const CLOTH = [0x6a7fb5, 0xe0b36a, 0xd9778a, 0x78b887, 0xb99be0, 0x8aa0a8];

interface Walker {
  off: number;
  v: number;
  lane: number;
  col: number;
  /** 進店：往這間店的門走（slot index，-1＝只是路過） */
  visit: number;
  phase: number;
  masked: number;
}

export class PharmaStage {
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
  private dust: { x: number; y: number; v: number; ph: number }[] = [];
  private walkers: Walker[] = [];
  private puffs: { x: number; y: number; life: number }[] = [];
  private truck = { x: -60, dir: 1, wait: 0 };

  private constructor(private host: HTMLElement) {
    const r = makeRng(7117);
    for (let x = 0; x < W; ) {
      const w = Math.min(10 + Math.floor(r() * 16), W - x);
      this.skyline.push({ x, w, h: 14 + Math.floor(r() * 30) });
      x += w + 1;
    }
    for (let i = 0; i < 70; i++) this.rain.push({ x: r() * W, y: r() * H, v: 90 + r() * 70 });
    for (let i = 0; i < 46; i++) this.dust.push({ x: r() * W, y: r() * GROUND_Y, v: 6 + r() * 10, ph: r() * 6 });
    for (let i = 0; i < 14; i++) this.walkers.push({ off: r(), v: (0.012 + r() * 0.02) * (r() < 0.5 ? -1 : 1), lane: Math.floor(r() * 2), col: Math.floor(r() * CLOTH.length), visit: -1, phase: r() * 6, masked: r() });
  }

  static async create(host: HTMLElement): Promise<PharmaStage> {
    const s = new PharmaStage(host);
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
    if (light < 0.3) g.circle(318, 40, 6).fill(0xf4efd0, 0.9);
    else if (light > 0.6) g.circle(44, 40, 6).fill(0xfff2b0, stormy ? 0.2 : 0.9);
    for (const b of this.skyline) g.rect(b.x, GROUND_Y - b.h, b.w, b.h).fill(mix(0x121a30, 0xa3b7cf, day), 0.7);
    g.rect(0, GROUND_Y, W, H - GROUND_Y).fill(mix(0x182030, 0x6e8c5c, day));
    g.rect(0, GROUND_Y, W, 8).fill(mix(0x2a2f3a, 0xbdbfc7, day));
    g.rect(0, GROUND_Y + 10, W, 14).fill(mix(0x1c212b, 0x4a4f5a, day));
    for (let x = 0; x < W; x += 16) g.rect(x, GROUND_Y + 17, 8, 1).fill(0xe8e2b0, 0.6);

    const lay = layoutOf(inp);
    const ox = Math.max(0, Math.round((W - lay.width) / 2));
    drawEntryMall(g, inp.entry, { x: 6, bottom: GROUND_Y, night, t: this.t });
    for (const sl of lay.slots) {
      if (sl.kind === "store") this.drawStore(g, sl, ox, inp, night, day);
      else if (sl.kind === "clinic") this.drawClinic(g, sl, ox, inp, night, day);
      else if (sl.kind === "lab") this.drawLab(g, sl, ox, inp, night, day);
      else this.drawDepot(g, sl, ox, night, day, dt, inp.cold);
    }
    if (lay.slots.length === 0) {
      // 還沒開店：空地加出租牌
      g.rect(W / 2 - 30, GROUND_Y - 26, 60, 22).fill(mix(0x232b40, 0xd9d4c4, day));
      g.rect(W / 2 - 22, GROUND_Y - 22, 44, 8).fill(0x3aa76d);
      g.rect(W / 2 - 3, GROUND_Y - 25, 6, 14).fill(0xffffff);
      g.rect(W / 2 - 8, GROUND_Y - 21, 16, 6).fill(0xffffff);
    }
    // 超過畫面可顯示的店與診所：用圓點表示
    for (let i = 0; i < Math.min(8, lay.extra.stores); i++) g.circle(ox + 10 + i * 6, GROUND_Y + 30, 2).fill(0x3aa76d);
    for (let i = 0; i < Math.min(6, lay.extra.clinics); i++) g.circle(W - 10 - ox - i * 6, GROUND_Y + 30, 2).fill(0xe05a5a);

    this.drawPeople(g, inp, lay.slots, ox, day, night, dt);

    // 花粉：黃色粉點橫飄
    const pl = pollenLevel(inp.pollen);
    if (pl > 0.05 && !rainy) {
      const n = Math.round(this.dust.length * pl);
      for (let i = 0; i < n; i++) {
        const p = this.dust[i]!;
        p.x += (12 + p.v) * dt;
        p.y += Math.sin(this.t * 1.3 + p.ph) * 4 * dt + 2 * dt;
        if (p.x > W) p.x = -2;
        if (p.y > GROUND_Y + 4) p.y = 4;
        g.rect(Math.round(p.x), Math.round(p.y), 1, 1).fill(0xf2d34c, 0.85);
      }
    }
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

  private doorX(sl: Slot, ox: number): number {
    return ox + sl.x + sl.w / 2;
  }

  private drawStore(g: Graphics, sl: Slot, ox: number, inp: StageInput, night: boolean, day: number): void {
    const x = ox + sl.x;
    const w = STORE_W;
    const top = GROUND_Y - 44;
    const body = mix(0x1d2438, 0xece7da, day);
    g.rect(x, top, w, 44).fill(body);
    g.rect(x - 1, top - 2, w + 2, 3).fill(mix(body, 0x000000, 0.35));
    // 綠十字招牌
    g.rect(x + 2, top + 2, w - 4, 10).fill(0x2f9e63);
    g.rect(x + 6, top + 5, 7, 2).fill(0xffffff);
    g.rect(x + 8, top + 3, 3, 6).fill(0xffffff);
    g.rect(x + 16, top + 4, w - 22, 1).fill(0xffffff, 0.8);
    g.rect(x + 16, top + 7, w - 26, 1).fill(0xffffff, 0.6);
    // 遮陽棚
    for (let i = 0; i < 6; i++) g.rect(x + i * 6, top + 13, 6, 4).fill(i % 2 ? 0xffffff : 0x2f9e63, 0.95);
    // 櫥窗：四排貨架，長度＝庫存滿度；缺貨的品類露出空架
    const wx = x + 3;
    const wy = top + 19;
    g.rect(wx, wy, w - 6 - 9, 19).fill(night ? 0x3a3520 : mix(0x2a3550, 0xbfd8e8, day));
    CAT_IDS.forEach((id, k) => {
      const y = wy + 2 + k * 4;
      g.rect(wx + 1, y + 3, w - 8 - 9, 1).fill(0x7a6a50);
      const full = Math.max(0, Math.min(1, inp.shelves[id]));
      const len = Math.round((w - 8 - 9) * full);
      for (let px = 0; px < len; px += 3) g.rect(wx + 1 + px, y, 2, 3).fill(SHELF_COLOR[id]);
    });
    // 門
    g.rect(x + w - 11, top + 19, 8, 25).fill(night ? 0xffe9a3 : mix(0x2a3550, 0x9fc4d8, day), 0.9);
    g.rect(x + w - 8, top + 30, 1, 3).fill(0xffffff);
    if (night) g.rect(x + 2, top + 18, w - 4, 1).fill(0xffe9a3, 0.5);
  }

  private drawClinic(g: Graphics, sl: Slot, ox: number, inp: StageInput, night: boolean, day: number): void {
    const x = ox + sl.x;
    const w = CLINIC_W;
    const top = GROUND_Y - 52;
    const body = mix(0x1d2438, 0xdfe8f2, day);
    g.rect(x, top, w, 52).fill(body);
    g.rect(x - 1, top - 2, w + 2, 3).fill(mix(body, 0x000000, 0.35));
    // 紅十字
    g.rect(x + w / 2 - 6, top + 5, 12, 12).fill(0xffffff);
    g.rect(x + w / 2 - 1, top + 6, 3, 10).fill(0xd94b4b);
    g.rect(x + w / 2 - 5, top + 10, 11, 3).fill(0xd94b4b);
    // 窗：每層兩扇
    for (let f = 0; f < 2; f++)
      for (let c = 0; c < 3; c++) g.rect(x + 5 + c * 11, top + 21 + f * 10, 7, 6).fill(night ? 0xffe9a3 : mix(0x2a3550, 0xaecbe0, day), night ? 0.9 : 1);
    // 候診區：門口的人影
    const q = sl.i === 0 ? inp.queue : Math.max(0, inp.queue - 5);
    for (let i = 0; i < Math.min(5, q); i++) {
      const px = x + 4 + i * 6;
      g.rect(px, GROUND_Y - 7, 3, 5).fill(CLOTH[(i + sl.i * 2) % CLOTH.length]!);
      g.rect(px, GROUND_Y - 9, 3, 2).fill(SKIN);
    }
    g.rect(x + w / 2 - 4, GROUND_Y - 10, 8, 10).fill(night ? 0xffe9a3 : mix(0x2a3550, 0x9fc4d8, day), 0.9);
    // 許可：審查中掛施工布幕，爆滿時警示燈閃
    if (inp.license === "pending") {
      g.rect(x, top + 18, w, 32).fill(0xe0b44a, 0.35);
      for (let i = 0; i < w; i += 6) g.rect(x + i, top + 18, 3, 32).fill(0x1a1a1a, 0.25);
    }
    if (inp.ins) {
      // 保險看板：屋頂的藍傘
      g.moveTo(x + 2, top - 7).quadraticCurveTo(x + 9, top - 19, x + 16, top - 7).fill(0x4f8fe0);
      g.rect(x + 8.5, top - 8, 1, 6).fill(0xdfe8f2);
    }
    if (inp.overflow) g.circle(x + w - 5, top - 4, 3).fill(Math.floor(this.t * 3) % 2 === 0 ? 0xff4b4b : 0x4a1a1a);
  }

  /** 研究所：玻璃帷幕，每條研發一扇亮窗（階段越高燈越多；等決策時閃黃燈）、燒瓶冒氣泡、有上市產品掛星、召回時警示燈 */
  private drawLab(g: Graphics, sl: Slot, ox: number, inp: StageInput, night: boolean, day: number): void {
    const x = ox + sl.x;
    const w = LAB_W;
    const top = GROUND_Y - 58;
    const body = mix(0x1d2438, 0xcfd9e6, day);
    g.rect(x, top, w, 58).fill(body);
    g.rect(x - 1, top - 2, w + 2, 3).fill(mix(body, 0x000000, 0.4));
    g.rect(x + w / 2 - 6, top - 9, 12, 7).fill(0x2f9e63);
    g.rect(x + w / 2 - 1, top - 8, 3, 5).fill(0xffffff);
    g.rect(x + w / 2 - 4, top - 6, 9, 2).fill(0xffffff);
    // 煙囪蒸氣：有研發在跑才冒
    if (inp.pipes.length > 0) for (let i = 0; i < 3; i++) g.circle(x + w - 6 + Math.sin(this.t + i) * 2, top - 12 - i * 5 - ((this.t * 6) % 5), 2 + i * 0.6).fill(0xffffff, 0.5 - i * 0.12);
    g.rect(x + w - 8, top - 8, 4, 8).fill(mix(body, 0x000000, 0.3));
    for (let k = 0; k < 3; k++) {
      const pipe = inp.pipes[k];
      const wy = top + 6 + k * 14;
      const lit = !!pipe;
      const warn = pipe?.gate && Math.floor(this.t * 2) % 2 === 0;
      g.rect(x + 4, wy, w - 8, 10).fill(lit ? (warn ? 0xf2c94c : night ? 0x9de0ff : mix(0x2a3550, 0xbfe6f2, 0.7)) : night ? 0x182033 : mix(0x2a3550, 0x8fa5ba, day));
      if (pipe) for (let ph = 0; ph < pipe.phase; ph++) g.rect(x + 6 + ph * 7, wy + 6, 5, 3).fill(0x2f9e63);
      // 燒瓶
      if (pipe) g.rect(x + w - 11, wy + 2, 4, 5).fill(0xe58fb1, 0.6 + 0.3 * Math.sin(this.t * 3 + k));
    }
    g.rect(x + w / 2 - 3, GROUND_Y - 9, 6, 9).fill(night ? 0xffe9a3 : mix(0x2a3550, 0x9fc4d8, day), 0.9);
    // 上市產品：屋頂旁的星星
    for (let i = 0; i < Math.min(5, inp.products); i++) g.rect(x + 2 + i * 6, top - 6, 4, 4).fill(inp.recalling ? 0x7a3a3a : 0xf2c94c);
    if (inp.recalling) g.circle(x + 6, top - 12, 3).fill(Math.floor(this.t * 3) % 2 === 0 ? 0xff4b4b : 0x4a1a1a);
  }

  private drawDepot(g: Graphics, sl: Slot, ox: number, night: boolean, day: number, dt: number, cold: boolean): void {
    const x = ox + sl.x;
    const w = DEPOT_W;
    const top = GROUND_Y - 30;
    g.rect(x, top, w, 30).fill(mix(0x1d2438, 0xb4bcc8, day));
    g.rect(x - 1, top - 2, w + 2, 3).fill(mix(0x1d2438, 0x808894, day));
    g.rect(x + 4, top + 6, w - 8, 24).fill(mix(0x1a2030, 0x8f98a6, day));
    for (let i = 0; i < 6; i++) g.rect(x + 4, top + 8 + i * 4, w - 8, 1).fill(0x000000, 0.25);
    g.rect(x + 3, top + 3, 12, 3).fill(0x2f9e63);
    // 貨車：從左邊開到倉庫前停一下再開走
    const tr = this.truck;
    if (tr.wait > 0) tr.wait -= dt;
    else {
      tr.x += tr.dir * 26 * dt;
      const stop = x - 26;
      if (tr.dir > 0 && tr.x >= stop) {
        tr.x = stop;
        tr.dir = -1;
        tr.wait = 2.5;
      } else if (tr.dir < 0 && tr.x < -60) {
        tr.dir = 1;
        tr.wait = 3;
      }
    }
    const ty = GROUND_Y + 12;
    g.rect(tr.x, ty - 9, 20, 9).fill(cold ? 0x7fc8f0 : 0xf2f2f2);
    if (cold) {
      // 冷藏車：車頂冷凍機與冷氣
      g.rect(tr.x + 13, ty - 12, 7, 3).fill(0xdfe8f2);
      for (let i = 0; i < 3; i++) g.circle(tr.x - 3 - i * 4, ty - 4 + Math.sin(this.t * 4 + i) * 2, 1.5).fill({ color: 0xcfefff, alpha: 0.8 - i * 0.2 });
    }
    g.rect(tr.x + 20, ty - 6, 7, 6).fill(0x2f9e63);
    g.rect(tr.x + 22, ty - 5, 4, 2).fill(0xbfe3f5);
    g.rect(tr.x + 6, ty - 6, 3, 1).fill(0x2f9e63);
    g.rect(tr.x + 7, ty - 7, 1, 3).fill(0x2f9e63);
    g.circle(tr.x + 5, ty, 2).fill(0x14161c);
    g.circle(tr.x + 22, ty, 2).fill(0x14161c);
    if (night) g.rect(tr.x + 27, ty - 4, 4, 2).fill(0xfff6b0, 0.35);
    void night;
  }

  private drawPeople(g: Graphics, inp: StageInput, slots: Slot[], ox: number, day: number, night: boolean, dt: number): void {
    const tr = trafficOf(inp);
    const doors = slots.filter((s) => s.kind === "store" || s.kind === "clinic");
    const span = Math.max(120, ox * 2 + slots.reduce((m, s) => Math.max(m, s.x + s.w), 0));
    const flu = fluLevel(inp.flu);
    for (let i = 0; i < Math.min(tr.people, this.walkers.length); i++) {
      const p = this.walkers[i]!;
      let x = (((p.off + this.t * p.v) % 1) + 1) % 1 * span;
      // 有一部分人會繞進店裡（走到門口停一下、再走）
      if (doors.length > 0 && p.visit < 0 && i % 3 === 0) p.visit = (i * 7) % doors.length;
      let y = GROUND_Y + 2 + p.lane * 3;
      if (p.visit >= 0 && doors[p.visit]) {
        const door = this.doorX(doors[p.visit]!, ox);
        const k = (Math.sin(this.t * 0.35 + p.phase) + 1) / 2;
        if (k > 0.55) {
          x = door + (p.lane ? 2 : -2);
          y = GROUND_Y - 2;
        }
      }
      const c = CLOTH[p.col]!;
      g.rect(x, y, 2, 4).fill(c);
      g.rect(x, y - 2, 2, 2).fill(SKIN);
      if (p.masked < flu) g.rect(x, y - 1, 2, 1).fill(0xffffff);
      // 流感：偶爾打噴嚏冒白煙
      if (flu > 0.25 && p.masked < flu * 0.6 && Math.floor(this.t * 0.7 + p.phase) % 6 === 0 && this.puffs.length < 16 && Math.random() < dt * 2) this.puffs.push({ x, y: y - 4, life: 1 });
    }
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const f = this.puffs[i]!;
      f.life -= dt * 0.9;
      f.y -= 6 * dt;
      if (f.life <= 0) this.puffs.splice(i, 1);
      else g.circle(Math.round(f.x), Math.round(f.y), 2 + (1 - f.life) * 2).fill(0xffffff, f.life * 0.55);
    }
    for (let i = 0; i < tr.cars; i++) {
      const dir = i % 2 ? -1 : 1;
      const xx = ((((i * 0.37 + this.t * 0.05 * dir) % 1) + 1) % 1) * (W + 30) - 10;
      const col = [0xe05a47, 0x4f9dde, 0xe0a640, 0xf2f2f2][i % 4]!;
      const y = GROUND_Y + (dir > 0 ? 14 : 19);
      g.rect(xx, y, 10, 4).fill(col);
      g.rect(xx + 2, y - 2, 6, 2).fill(mix(col, 0xffffff, 0.3));
      if (night) g.rect(dir > 0 ? xx + 10 : xx - 4, y + 1, 4, 2).fill(0xfff6b0, 0.3);
    }
    void day;
  }

  private drawHud(g: Graphics, inp: StageInput): void {
    // 口碑星星（左上）
    const stars = Math.max(0, Math.min(5, Math.round(inp.rep / 20)));
    for (let i = 0; i < 5; i++) g.rect(8 + i * 7, 8, 5, 5).fill(i < stars ? 0xf2c94c : 0x2a3350);
    // 右上：流感（藍）與花粉（黃）的 14 天走勢
    const sx = W - 94;
    g.rect(sx - 3, 5, 92, 30).fill(0x0b1030, 0.55);
    const trend = inp.trend;
    trend.forEach((t, k) => {
      const x = sx + Math.floor((k * 86) / Math.max(1, trend.length));
      const fh = Math.max(1, Math.round(Math.min(1, t.flu / 3) * 24));
      const ph = Math.round(Math.min(1, t.pollen / 1.5) * 24);
      g.rect(x, 5 + 27 - fh, 3, fh).fill(0x5aa9e6, 0.9);
      if (ph > 0) g.rect(x + 3, 5 + 27 - ph, 2, ph).fill(0xf2c94c, 0.9);
    });
    g.rect(sx, 5 + 27, 86, 1).fill(0xffffff, 0.25);
    // 事件閃燈
    if (inp.event) {
      const on = Math.floor(this.t * 3) % 2 === 0;
      g.rect(10, 22, 2, 8).fill(0xffffff);
      g.circle(11, 21, 3).fill(on ? 0xff8a3b : 0x4a2a1a);
    }
  }
}
