// 科技・電商支付的動態場景（Pixi）：街上的物流中心（包裹在輸送帶上排隊、貨車一輛輛開出去，塞住時紅燈閃）、
// 取貨櫃站（一格一格的置物櫃，取貨比例越高亮的格子越多）、支付營運中心（玻璃帷幕、掃碼光束、金流小圓點飛進大樓）；
// 行人低頭滑手機（點數開著頭上冒星星）、資安開著大樓掛綠盾；日夜、下雨、口碑星星、右上 14 天出貨（藍）與支付（橘）走勢。
// 沿用藥妝場景的做法（整數倍放大、ResizeObserver、lifeBegin/lifeEnd/retireApp）。
import "pixi.js/unsafe-eval";
import { Application, Container, Graphics } from "pixi.js";
import { makeRng } from "../../stage/crowd";
import { drawEntryMall } from "./entryMall";
import { lifeBegin, lifeEnd, retireApp } from "../../ui/pixiLife";
import { daylight } from "./PharmaStage.sim";
import { FC_W, GROUND_Y, H, HUB_W, LOCKER_W, MAX_BUY, MAX_TOWER, MAX_WIFI, W, layoutOf, trafficOf, type Slot, type StageInput } from "./TechStage.sim";

const mix = (a: number, b: number, t: number): number => {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return (Math.round(ar + (br - ar) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t);
};
const SKIN = 0xf0d5b5;
const CLOTH = [0x6a7fb5, 0xe0b36a, 0xd9778a, 0x78b887, 0xb99be0, 0x8aa0a8];
const BLUE = 0x4fa3e8;
const ORANGE = 0xf29a3c;

interface Walker {
  off: number;
  v: number;
  lane: number;
  col: number;
  phase: number;
}
interface Parcel {
  x: number;
  slot: number;
}
interface Coin {
  x: number;
  y: number;
  tx: number;
  ty: number;
  t: number;
}
interface Van {
  x: number;
  from: number;
  wait: number;
}

export class TechStage {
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
  private parcels: Parcel[] = [];
  private coins: Coin[] = [];
  private vans: Van[] = [];
  private coinClock = 0;

  private constructor(private host: HTMLElement) {
    const r = makeRng(7311);
    for (let x = 0; x < W; ) {
      const w = Math.min(10 + Math.floor(r() * 16), W - x);
      this.skyline.push({ x, w, h: 16 + Math.floor(r() * 34) });
      x += w + 1;
    }
    for (let i = 0; i < 70; i++) this.rain.push({ x: r() * W, y: r() * H, v: 90 + r() * 70 });
    for (let i = 0; i < 12; i++) this.walkers.push({ off: r(), v: (0.012 + r() * 0.02) * (r() < 0.5 ? -1 : 1), lane: Math.floor(r() * 2), col: Math.floor(r() * CLOTH.length), phase: r() * 6 });
    for (let i = 0; i < 3; i++) this.vans.push({ x: -40, from: i, wait: i * 2.5 });
  }

  static async create(host: HTMLElement): Promise<TechStage> {
    const s = new TechStage(host);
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
      if (night) for (let k = 0; k < 3; k++) g.rect(b.x + 2 + (k % 2) * 4, GROUND_Y - b.h + 3 + k * 6, 2, 2).fill(0x9de0ff, 0.5);
    }
    g.rect(0, GROUND_Y, W, H - GROUND_Y).fill(mix(0x182030, 0x6e8c5c, day));
    g.rect(0, GROUND_Y, W, 8).fill(mix(0x2a2f3a, 0xbdbfc7, day));
    g.rect(0, GROUND_Y + 10, W, 14).fill(mix(0x1c212b, 0x4a4f5a, day));
    for (let x = 0; x < W; x += 16) g.rect(x, GROUND_Y + 17, 8, 1).fill(0xe8e2b0, 0.6);

    this.drawTowers(g, inp, night, day);
    const lay = layoutOf(inp);
    const ox = Math.max(0, Math.round((W - lay.width) / 2));
    drawEntryMall(g, inp.entry, { x: 6, bottom: GROUND_Y, night, t: this.t });
    for (const sl of lay.slots) {
      if (sl.kind === "fc") this.drawFc(g, sl, ox, inp, night, day, dt);
      else if (sl.kind === "locker") this.drawLocker(g, sl, ox, inp, night, day);
      else this.drawHub(g, sl, ox, inp, night, day);
    }
    if (lay.slots.length === 0) {
      // 還沒蓋任何設施：空地加招租牌
      g.rect(W / 2 - 30, GROUND_Y - 26, 60, 22).fill(mix(0x232b40, 0xd9d4c4, day));
      g.rect(W / 2 - 22, GROUND_Y - 22, 44, 8).fill(BLUE);
      g.rect(W / 2 - 8, GROUND_Y - 12, 16, 3).fill(0xffffff);
    }
    for (let i = 0; i < Math.min(8, lay.extra.fc); i++) g.circle(ox + 10 + i * 6, GROUND_Y + 30, 2).fill(BLUE);
    for (let i = 0; i < Math.min(6, lay.extra.hubs + lay.extra.lockers); i++) g.circle(W - 10 - ox - i * 6, GROUND_Y + 30, 2).fill(ORANGE);

    this.drawWifi(g, inp, night, day);
    this.drawBuys(g, inp, night, day);
    this.drawAna(g, inp);
    this.drawVans(g, lay.slots, ox, inp, night, dt);
    this.drawPeople(g, inp, lay.slots, ox, dt);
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

  /** 基地台：遠景的鐵塔，頂端的訊號環一圈圈往外擴；訂閱戶越滿環越亮 */
  private drawTowers(g: Graphics, inp: StageInput, night: boolean, day: number): void {
    const n = Math.min(MAX_TOWER, inp.towers);
    for (let i = 0; i < n; i++) {
      const x = 24 + i * 58 + (i % 2) * 9;
      const h = 70 + (i % 3) * 8;
      const col = mix(0x2b3550, 0x7d8aa3, day);
      g.rect(x - 1, GROUND_Y - h, 2, h).fill(col);
      g.poly([x - 6, GROUND_Y, x, GROUND_Y - h, x + 6, GROUND_Y]).fill(col, 0.55);
      for (let k = 1; k < 4; k++) g.rect(x - 4 + k, GROUND_Y - (h * k) / 4, 8 - 2 * k + 2, 1).fill(col);
      g.rect(x - 4, GROUND_Y - h - 3, 8, 3).fill(0xe8edf5, night ? 0.9 : 0.8);
      g.circle(x, GROUND_Y - h - 5, 2).fill(Math.floor(this.t * 2 + i) % 2 === 0 ? 0xff5d5d : 0x5a1f1f);
      for (let k = 0; k < 3; k++) {
        const ph = (this.t * 0.7 + k / 3 + i * 0.21) % 1;
        g.circle(x, GROUND_Y - h - 5, 4 + ph * 16).stroke({ width: 1, color: 0x7cd4ff, alpha: (1 - ph) * (0.25 + 0.6 * inp.subFill) });
      }
    }
  }

  /** 館內網路：人行道上的燈柱，頂端有一圈 Wi-Fi 弧；涵蓋越多店弧越亮 */
  private drawWifi(g: Graphics, inp: StageInput, night: boolean, day: number): void {
    const n = Math.min(MAX_WIFI, inp.wifi);
    for (let i = 0; i < n; i++) {
      const x = 30 + i * 56;
      g.rect(x, GROUND_Y - 14, 2, 22).fill(mix(0x2a3040, 0x6c7482, day));
      g.rect(x - 3, GROUND_Y - 17, 8, 4).fill(mix(0x2a3550, 0x9fb0c6, day));
      const on = inp.covered > 0;
      for (let k = 1; k <= 3; k++) {
        const a = on ? (Math.floor(this.t * 2) % 4 >= k ? 0.9 : 0.25) : 0.2;
        g.rect(x + 1 - k * 3, GROUND_Y - 19 - k * 2, k * 6, 1).fill(night ? 0x9de0ff : 0x2f8fd6, a);
      }
    }
  }

  /** 採購中心：路邊的貨櫃＋機器手臂，手臂擺動搬運晶片箱 */
  private drawBuys(g: Graphics, inp: StageInput, night: boolean, day: number): void {
    const n = Math.min(MAX_BUY, inp.buys);
    for (let i = 0; i < n; i++) {
      const x = 14 + i * 58;
      const y = GROUND_Y + 40;
      g.rect(x, y - 12, 26, 12).fill(mix(0x2a3550, 0x7fa0c4, day));
      g.rect(x + 2, y - 10, 8, 4).fill(ORANGE);
      g.rect(x, y - 13, 26, 1).fill(0x000000, 0.3);
      const swing = Math.sin(this.t * 2 + i) * 5;
      g.rect(x + 18, y - 24, 2, 12).fill(0xcfd5df);
      g.rect(x + 18, y - 25, 7 + swing, 2).fill(0xcfd5df);
      g.rect(x + 22 + swing, y - 23, 4, 3).fill(0x3fb68b);
      if (night) g.circle(x + 6, y - 15, 1.5).fill(0xffe9a3, 0.9);
    }
  }

  /** 大數據客流分析：左上角的小螢幕，柱子是「量測到」的最近 7 天客流（有誤差，不是預測） */
  private drawAna(g: Graphics, inp: StageInput): void {
    if (inp.ana <= 0) return;
    const x = 8;
    const y = 18;
    g.rect(x, y, 46, 26).fill(0x0e1626, 0.85);
    g.rect(x, y, 46, 26).stroke({ width: 1, color: inp.ana > 1 ? 0x4ade80 : 0x7cd4ff, alpha: 0.9 });
    inp.anaBars.forEach((b, i) => g.rect(x + 4 + i * 6, y + 22 - Math.max(1, b * 16), 4, Math.max(1, b * 16)).fill(0x7cd4ff, 0.9));
    if (inp.anaBars.length === 0) g.rect(x + 6, y + 12, 34, 1).fill(0x7cd4ff, 0.5);
  }

  /** 物流中心：三個卷門、輸送帶上的包裹（負荷越高越擠）、塞住時門口堆包裹＋紅燈 */
  private drawFc(g: Graphics, sl: Slot, ox: number, inp: StageInput, night: boolean, day: number, dt: number): void {
    const x = ox + sl.x;
    const w = FC_W;
    const top = GROUND_Y - 36;
    const body = mix(0x1d2438, 0xc9d3e0, day);
    g.rect(x, top, w, 36).fill(body);
    g.rect(x - 1, top - 3, w + 2, 4).fill(mix(body, 0x000000, 0.4));
    g.rect(x + 3, top + 3, 16, 7).fill(BLUE);
    g.rect(x + 6, top + 5, 10, 3).fill(0xffffff, 0.9);
    // 卷門
    for (let k = 0; k < 3; k++) {
      const dx = x + 5 + k * 16;
      g.rect(dx, top + 14, 13, 22).fill(night ? 0x2a3550 : mix(0x2a3550, 0x8fa0b6, day));
      for (let y = 0; y < 22; y += 3) g.rect(dx, top + 14 + y, 13, 1).fill(0x000000, 0.25);
      if (night) g.rect(dx, top + 14, 13, 3).fill(0xffe9a3, 0.55);
    }
    // 輸送帶上的包裹：依負荷產生
    const rate = Math.min(1.2, inp.load) * 2.2;
    if (inp.fc > 0 && Math.random() < rate * dt && this.parcels.length < 24) this.parcels.push({ x: x + 3, slot: sl.i });
    for (let i = this.parcels.length - 1; i >= 0; i--) {
      const p = this.parcels[i]!;
      if (p.slot !== sl.i) continue;
      p.x += (inp.late ? 5 : 16) * dt;
      if (p.x > x + w - 5) this.parcels.splice(i, 1);
      else g.rect(Math.round(p.x), top + 12, 4, 3).fill(0xc79a5a);
    }
    g.rect(x + 3, top + 15, w - 6, 1).fill(0x1a1a1a, 0.5);
    // 塞住：門口堆包裹、紅燈
    if (inp.late) {
      for (let i = 0; i < 4; i++) g.rect(x + w - 10 + (i % 2) * 4, GROUND_Y - 4 - Math.floor(i / 2) * 4, 4, 4).fill(0xc79a5a);
      g.circle(x + w - 4, top - 6, 3).fill(Math.floor(this.t * 3) % 2 === 0 ? 0xff4b4b : 0x4a1a1a);
    } else {
      g.circle(x + w - 4, top - 6, 2).fill(0x4ade80, 0.85);
    }
  }

  /** 取貨櫃站：5×4 的置物櫃，亮起的格子比例＝店內取貨比例 */
  private drawLocker(g: Graphics, sl: Slot, ox: number, inp: StageInput, night: boolean, day: number): void {
    const x = ox + sl.x;
    const w = LOCKER_W;
    const top = GROUND_Y - 30;
    g.rect(x, top, w, 30).fill(mix(0x20283c, 0xe6e1d4, day));
    g.rect(x - 1, top - 2, w + 2, 3).fill(mix(0x20283c, 0x808894, day));
    g.rect(x + 2, top + 2, w - 4, 4).fill(ORANGE);
    const cells = 15;
    const lit = Math.round(cells * Math.min(1, inp.pickup * 1.4));
    for (let k = 0; k < cells; k++) {
      const cx = x + 2 + (k % 3) * 6;
      const cy = top + 8 + Math.floor(k / 3) * 4;
      const on = k < lit && (Math.floor(this.t * 1.5) + k) % 7 !== 0;
      g.rect(cx, cy, 5, 3).fill(on ? (night ? 0xffe9a3 : 0xf2c94c) : mix(0x2a3550, 0x9aa8bb, day));
    }
    g.rect(x + w / 2 - 2, GROUND_Y - 3, 4, 3).fill(0x1a1a1a, 0.4);
  }

  /** 支付營運中心：玻璃帷幕、掃碼光束；資安開著掛綠盾 */
  private drawHub(g: Graphics, sl: Slot, ox: number, inp: StageInput, night: boolean, day: number): void {
    const x = ox + sl.x;
    const w = HUB_W;
    const top = GROUND_Y - 54;
    const body = mix(0x1d2438, 0xd5dde8, day);
    g.rect(x, top, w, 54).fill(body);
    g.rect(x - 1, top - 2, w + 2, 3).fill(mix(body, 0x000000, 0.4));
    g.rect(x + 4, top + 4, 14, 7).fill(ORANGE);
    g.rect(x + 7, top + 6, 8, 3).fill(0xffffff, 0.9);
    for (let f = 0; f < 3; f++)
      for (let c = 0; c < 3; c++) g.rect(x + 4 + c * 11, top + 16 + f * 11, 8, 7).fill(night ? 0x9de0ff : mix(0x2a3550, 0xbfe6f2, day * 0.8), night ? 0.85 : 1);
    // 掃碼光束：一條從大樓門口往街上掃的光
    const beam = Math.floor(this.t * 2) % 4;
    g.rect(x + w / 2 - 6, GROUND_Y - 9, 12, 9).fill(night ? 0xffe9a3 : mix(0x2a3550, 0x9fc4d8, day), 0.9);
    if (inp.merchants > 0) g.rect(x + w / 2 - 5 + beam * 3, GROUND_Y - 8, 2, 7).fill(0x4ade80, 0.8);
    // 資安盾牌
    if (inp.sec > 0) {
      const sx = x + w - 11;
      g.rect(sx, top + 3, 8, 9).fill(0x2f9e63);
      g.rect(sx + 3, top + 5, 2, 5).fill(0xffffff);
      if (inp.sec > 1) g.rect(sx - 3, top + 3, 2, 9).fill(0x2f9e63, 0.7);
    }
  }

  /** 貨車：從物流中心開出去，繞過街上（負荷越高越多輛）；平常下午比較忙 */
  private drawVans(g: Graphics, slots: Slot[], ox: number, inp: StageInput, night: boolean, dt: number): void {
    const fcs = slots.filter((s) => s.kind === "fc");
    if (fcs.length === 0) return;
    const n = trafficOf(inp).vans;
    for (let i = 0; i < n; i++) {
      const v = this.vans[i]!;
      if (v.wait > 0) {
        v.wait -= dt;
        if (v.wait <= 0) {
          v.from = i % fcs.length;
          v.x = ox + fcs[v.from]!.x + FC_W - 6;
        }
        continue;
      }
      v.x += 28 * dt;
      if (v.x > W + 20) {
        v.wait = 1.5 + i;
        continue;
      }
      const y = GROUND_Y + 13;
      g.rect(v.x, y - 8, 14, 8).fill(0xf2f2f2);
      g.rect(v.x + 14, y - 6, 6, 6).fill(BLUE);
      g.rect(v.x + 15, y - 5, 4, 2).fill(0xbfe3f5);
      g.rect(v.x + 3, y - 6, 8, 2).fill(BLUE);
      g.circle(v.x + 3, y, 2).fill(0x14161c);
      g.circle(v.x + 17, y, 2).fill(0x14161c);
      if (night) g.rect(v.x + 20, y - 4, 4, 2).fill(0xfff6b0, 0.35);
    }
  }

  private drawPeople(g: Graphics, inp: StageInput, slots: Slot[], ox: number, dt: number): void {
    const tr = trafficOf(inp);
    const span = Math.max(120, ox * 2 + slots.reduce((m, s) => Math.max(m, s.x + s.w), 0));
    const hubs = slots.filter((s) => s.kind === "hub");
    const lockers = slots.filter((s) => s.kind === "locker");
    this.coinClock += dt;
    for (let i = 0; i < Math.min(tr.people, this.walkers.length); i++) {
      const p = this.walkers[i]!;
      let x = (((p.off + this.t * p.v) % 1) + 1) % 1 * span;
      let y = GROUND_Y + 2 + p.lane * 3;
      // 一部分人走到取貨櫃站前停一下（取貨）
      if (lockers.length > 0 && i % 3 === 0) {
        const lk = lockers[i % lockers.length]!;
        const k = (Math.sin(this.t * 0.4 + p.phase) + 1) / 2;
        if (k > 0.6) {
          x = ox + lk.x + LOCKER_W / 2 + (p.lane ? 3 : -3);
          y = GROUND_Y - 1;
        }
      }
      g.rect(x, y, 2, 4).fill(CLOTH[p.col]!);
      g.rect(x, y - 2, 2, 2).fill(SKIN);
      g.rect(x + 2, y + 1, 1, 1).fill(0x9de0ff); // 手機螢幕
      if (inp.points > 0 && Math.floor(this.t * 1.2 + p.phase) % 5 === 0) g.rect(x, y - 6, 1, 1).fill(0xf2c94c).rect(x - 1, y - 7, 3, 1).fill(0xf2c94c, 0.5);
      // 金流：加盟店越多，從行人頭上飛向營運中心的小圓點越多
      if (hubs.length > 0 && inp.merchants > 0 && this.coins.length < 18 && this.coinClock > 0.25 && Math.random() < Math.min(1, inp.merchants / 400) * dt * 2) {
        const h = hubs[(i + Math.floor(this.t)) % hubs.length]!;
        this.coins.push({ x, y: y - 4, tx: ox + h.x + HUB_W / 2, ty: GROUND_Y - 40, t: 0 });
      }
    }
    if (this.coinClock > 0.25) this.coinClock = 0;
    for (let i = this.coins.length - 1; i >= 0; i--) {
      const c = this.coins[i]!;
      c.t += dt * 0.8;
      if (c.t >= 1) {
        this.coins.splice(i, 1);
        continue;
      }
      const cx = c.x + (c.tx - c.x) * c.t;
      const cy = c.y + (c.ty - c.y) * c.t - Math.sin(c.t * Math.PI) * 12;
      g.rect(Math.round(cx), Math.round(cy), 2, 2).fill(ORANGE, 1 - c.t * 0.4);
    }
  }

  private drawHud(g: Graphics, inp: StageInput): void {
    const stars = Math.max(0, Math.min(5, Math.round(inp.rep / 20)));
    for (let i = 0; i < 5; i++) g.rect(8 + i * 7, 8, 5, 5).fill(i < stars ? 0xf2c94c : 0x2a3350);
    // 右上：14 天出貨（藍）與支付額（橘）走勢
    const sx = W - 94;
    g.rect(sx - 3, 5, 92, 30).fill(0x0b1030, 0.55);
    inp.trend.forEach((t, k) => {
      const x = sx + Math.floor((k * 86) / Math.max(1, inp.trend.length));
      const oh = Math.round(t.orders * 24);
      const ph = Math.round(t.pay * 24);
      if (oh > 0) g.rect(x, 5 + 27 - oh, 3, oh).fill(BLUE, 0.9);
      if (ph > 0) g.rect(x + 3, 5 + 27 - ph, 2, ph).fill(ORANGE, 0.9);
    });
    g.rect(sx, 5 + 27, 86, 1).fill(0xffffff, 0.25);
    if (inp.event) {
      const on = Math.floor(this.t * 3) % 2 === 0;
      g.rect(10, 22, 2, 8).fill(0xffffff);
      g.circle(11, 21, 3).fill(on ? 0xff8a3b : 0x4a2a1a);
    }
  }
}
