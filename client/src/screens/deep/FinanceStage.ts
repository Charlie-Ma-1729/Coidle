// 金融業的動態場景（Pixi）：左邊是總行大樓與金庫（金庫門後的金條堆高度＝鎖定準備金水位，水位低於開辦時的水準會閃紅），
// 右邊沿街是分行（窗口亮燈＝辦理中、門口排隊的人＝業務需求超過窗口），行人把硬幣送進分行、再有硬幣沿著管線流進金庫。
// 右上是最近 14 天辦理件數（藍）與營收（橘）走勢。沿用食品場景的做法（整數倍放大、ResizeObserver、lifeBegin/lifeEnd/retireApp）。
import "pixi.js/unsafe-eval";
import { Application, Container, Graphics } from "pixi.js";
import { makeRng } from "../../stage/crowd";
import { lifeBegin, lifeEnd, retireApp } from "../../ui/pixiLife";
import { daylight } from "./PharmaStage.sim";
import { BRANCH_W, GROUND_Y, barsOf, boardsOf, envelopesOf, cardsInSky, umbrellasOf, H, W, layoutOf, trafficOf, vaultLevel, type Slot, type StageInput } from "./FinanceStage.sim";

const mix = (a: number, b: number, t: number): number => {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return (Math.round(ar + (br - ar) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t);
};
const SKIN = 0xf0d5b5;
const CLOTH = [0x6a7fb5, 0xe0b36a, 0xd9778a, 0x78b887, 0xb99be0, 0x8aa0a8];
const BLUE = 0x4fa3e8;
const ORANGE = 0xf29a3c;
const GOLD = 0xf2c94c;

interface Walker {
  x: number;
  v: number;
  col: number;
  phase: number;
}
interface Coin {
  /** 0–1：走在「分行 → 總行 → 金庫」的路徑上 */
  t: number;
  from: number;
}

export class FinanceStage {
  private app!: Application;
  private world = new Container();
  private g = new Graphics();
  private input: StageInput | null = null;
  private minute = 10 * 60;
  private t = 0;
  private destroyed = false;
  private ro: ResizeObserver | null = null;
  private skyline: { x: number; w: number; h: number }[] = [];
  private rain: { x: number; y: number; v: number }[] = [];
  private walkers: Walker[] = [];
  private coins: Coin[] = [];
  private coinClock = 0;
  /** 街上空飄的信用卡（數量＝卡友數） */
  private cards: { x: number; y: number; v: number; ph: number; col: number }[] = [];

  private constructor(private host: HTMLElement) {
    const r = makeRng(6411);
    for (let x = 0; x < W; ) {
      const w = Math.min(10 + Math.floor(r() * 16), W - x);
      this.skyline.push({ x, w, h: 14 + Math.floor(r() * 34) });
      x += w + 1;
    }
    for (let i = 0; i < 70; i++) this.rain.push({ x: r() * W, y: r() * H, v: 90 + r() * 70 });
    for (let i = 0; i < 14; i++) this.cards.push({ x: r() * W, y: 74 + r() * 26, v: 10 + r() * 12, ph: r() * 6, col: [0x4fa3e8, 0xe0b36a, 0x78b887, 0xd9778a][i % 4]! });
    for (let i = 0; i < 10; i++) this.walkers.push({ x: r() * W, v: (8 + r() * 14) * (r() < 0.5 ? -1 : 1), col: Math.floor(r() * CLOTH.length), phase: r() * 6 });
  }

  static async create(host: HTMLElement): Promise<FinanceStage> {
    const s = new FinanceStage(host);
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
    else if (light > 0.6) g.circle(44, 34, 6).fill(0xfff2b0, stormy ? 0.2 : 0.9);
    for (const b of this.skyline) {
      g.rect(b.x, GROUND_Y - b.h, b.w, b.h).fill(mix(0x121a30, 0xa3b7cf, day), 0.7);
      if (night) for (let k = 0; k < 3; k++) g.rect(b.x + 2 + (k % 2) * 4, GROUND_Y - b.h + 3 + k * 6, 2, 2).fill(0xffd78a, 0.5);
    }
    g.rect(0, GROUND_Y, W, H - GROUND_Y).fill(mix(0x182030, 0x6e8c5c, day));
    g.rect(0, GROUND_Y, W, 8).fill(mix(0x2a2f3a, 0xbdbfc7, day));
    g.rect(0, GROUND_Y + 10, W, 14).fill(mix(0x1c212b, 0x4a4f5a, day));
    for (let x = 0; x < W; x += 16) g.rect(x, GROUND_Y + 17, 8, 1).fill(0xe8e2b0, 0.6);

    this.drawHeadquarters(g, inp, night, day);
    const lay = layoutOf(inp);
    for (const sl of lay.slots) this.drawBranch(g, sl, inp, night, day);
    for (let i = 0; i < Math.min(8, lay.extra); i++) g.circle(132 + i * 6, GROUND_Y + 28, 2).fill(GOLD);
    if (lay.slots.length === 0) {
      // 還沒有分行：總行門口掛「準備中」
      g.rect(84, GROUND_Y - 18, 36, 8).fill(0x2b2f38);
      g.rect(86, GROUND_Y - 16, 32, 4).fill(0xff4b4b, 0.6 + 0.3 * Math.sin(this.t * 3));
    }
    this.drawBoards(g, inp);
    this.drawLoans(g, inp);
    this.drawFlow(g, lay.slots, inp, dt);
    this.drawCards(g, inp, dt);
    this.drawUmbrellas(g, inp, stormy || rainy);
    this.drawPeople(g, lay.slots, inp, night, dt);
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

  /** 總行大樓（石柱、金色招牌、事件時閃黃燈）與旁邊的金庫（水位＝鎖定準備金；低於開辦水準閃紅） */
  private drawHeadquarters(g: Graphics, inp: StageInput, night: boolean, day: number): void {
    const x = 6;
    const w = 70;
    const top = GROUND_Y - 62;
    const body = mix(0x1d2438, 0xe6dfd0, day);
    g.rect(x, top, w, 62).fill(body);
    g.rect(x - 2, top - 4, w + 4, 5).fill(mix(body, 0x000000, 0.35));
    g.rect(x + 8, top - 10, w - 16, 7).fill(mix(body, 0x000000, 0.25)); // 屋頂的山形頂
    g.rect(x + 14, top + 5, w - 28, 9).fill(GOLD); // 招牌
    g.rect(x + 18, top + 8, w - 36, 3).fill(0x7a5a10);
    for (let c = 0; c < 5; c++) g.rect(x + 6 + c * 13, top + 18, 5, 32).fill(mix(0x2c3550, 0xf4efe4, day)); // 石柱
    for (let c = 0; c < 3; c++) g.rect(x + 12 + c * 20, top + 20, 9, 8).fill(night ? 0xffe9a3 : mix(0x2a3550, 0xbfe6f2, day * 0.8), night ? 0.85 : 1);
    g.rect(x + w / 2 - 5, GROUND_Y - 14, 10, 14).fill(night ? 0xffe9a3 : mix(0x2a3550, 0x7f8ea3, day)); // 大門
    g.circle(x + w - 5, top - 8, 2).fill(inp.event ? 0xf2c94c : 0x4ade80, inp.event ? 0.6 + 0.4 * Math.sin(this.t * 6) : 0.9);

    // 金庫：圓門＋水位條
    const vx = 80;
    const vw = 40;
    const vh = 34;
    const vy = GROUND_Y - vh;
    g.rect(vx, vy, vw, vh).fill(mix(0x232b40, 0x8a93a3, day));
    g.rect(vx + 2, vy + 2, vw - 4, vh - 4).fill(0x14192a);
    const lvl = vaultLevel(inp.reserveRatio);
    const bars = Math.round(lvl * 6);
    for (let k = 0; k < 6; k++) {
      const by = vy + vh - 6 - k * 5;
      g.rect(vx + 4, by, vw - 8, 4).fill(k < bars ? GOLD : mix(0x1f2638, 0x333c52, 0.5), k < bars ? 1 : 0.7);
    }
    g.circle(vx + vw - 7, vy + vh / 2, 6).fill(mix(0x3a4258, 0xaab4c6, day)).stroke({ width: 1, color: 0x0b0f1c });
    g.circle(vx + vw - 7, vy + vh / 2, 2).fill(0xd8dee9);
    // 發卡中心：總行屋頂上的藍色小機房（每座一個、最多 6 個），亮橫條＝有發點數
    for (let k = 0; k < Math.min(6, inp.centers); k++) {
      g.rect(x + 6 + k * 11, top - 17, 9, 7).fill(0x2f6fb3);
      g.rect(x + 6 + k * 11, top - 15, 9, 1).fill(inp.tier > 0 ? 0xffe9a3 : 0x8aa0b8);
    }
    // 負債水位條：未兌換點數／準備金上限（滿了＝停發，轉紅閃爍）
    const gx = vx + vw + 2;
    g.rect(gx, vy, 3, vh).fill(0x14192a);
    const gh = Math.round(Math.min(1, inp.liabRatio) * vh);
    if (gh > 0) g.rect(gx, vy + vh - gh, 3, gh).fill(inp.capped || inp.liabRatio >= 1 ? 0xff4b4b : inp.liabRatio > 0.7 ? 0xf29a3c : 0x4fa3e8, inp.capped ? 0.5 + 0.5 * Math.abs(Math.sin(this.t * 4)) : 1);
    const low = inp.reserveRatio < 0.99;
    g.circle(vx + 5, vy - 3, 2).fill(low ? 0xff4b4b : 0x4ade80, low ? 0.5 + 0.5 * Math.abs(Math.sin(this.t * 4)) : 0.9);
  }

  /** 分行：小樓（窗口亮燈數＝利用率）、門口排隊 */
  private drawBranch(g: Graphics, sl: Slot, inp: StageInput, night: boolean, day: number): void {
    const x = sl.x;
    const w = BRANCH_W;
    const h = 28;
    const top = GROUND_Y - h;
    const body = mix(0x1d2438, 0xdde3ea, day);
    g.rect(x, top, w, h).fill(body);
    g.rect(x - 1, top - 2, w + 2, 3).fill(mix(body, 0x000000, 0.4));
    g.rect(x + 3, top + 3, w - 6, 5).fill(GOLD);
    const lit = Math.max(0, Math.min(3, Math.round(inp.util * 3)));
    for (let k = 0; k < 3; k++) g.rect(x + 4 + k * 9, top + 11, 7, 6).fill(k < lit ? (night ? 0xffe9a3 : 0xf6e6a0) : mix(0x2a3550, 0x9fb0c4, day));
    g.rect(x + w / 2 - 3, GROUND_Y - 8, 6, 8).fill(night ? 0xffe9a3 : mix(0x2a3550, 0x7f8ea3, day), 0.9);
  }

  /** 硬幣：從有業務的分行門口，沿街滾到總行、再升進金庫（頻率＝辦理件數） */
  private drawFlow(g: Graphics, slots: Slot[], inp: StageInput, dt: number): void {
    if (slots.length === 0) return;
    this.coinClock += dt;
    const rate = Math.min(3, 0.4 + inp.cases / 10);
    if (this.coinClock > 1 / rate && this.coins.length < 20) {
      this.coinClock = 0;
      this.coins.push({ t: 0, from: Math.floor(Math.random() * slots.length) });
    }
    for (let i = this.coins.length - 1; i >= 0; i--) {
      const c = this.coins[i]!;
      c.t += dt * 0.35;
      if (c.t >= 1) {
        this.coins.splice(i, 1);
        continue;
      }
      const sx = (slots[c.from % slots.length]?.x ?? 130) + BRANCH_W / 2;
      const gx = 100;
      let x: number;
      let y: number;
      if (c.t < 0.7) {
        x = sx + (gx - sx) * (c.t / 0.7);
        y = GROUND_Y + 14 - Math.sin((c.t / 0.7) * Math.PI) * 4;
      } else {
        x = gx;
        y = GROUND_Y + 14 - ((c.t - 0.7) / 0.3) * 40;
      }
      g.circle(Math.round(x), Math.round(y), 1.6).fill(GOLD).stroke({ width: 0.5, color: 0x7a5a10 });
    }
  }

  /** 放款：每筆有效借款一個金色信封，從總行沿路邊滑向右邊的借款商場、再折回（還款）；放款上限的用量是金庫旁的青色水位條；沒開放放款＝信封變灰 */
  private drawLoans(g: Graphics, inp: StageInput): void {
    const gx = 80 + 40 + 2 + 5;
    g.rect(gx, GROUND_Y - 34, 3, 34).fill(0x14192a);
    const gh = Math.round(inp.lendRatio * 34);
    if (gh > 0) g.rect(gx, GROUND_Y - gh, 3, gh).fill(inp.lendRatio >= 0.95 ? 0xf29a3c : 0x2dd4bf);
    const n = envelopesOf(inp.loans);
    for (let i = 0; i < n; i++) {
      const ph = (this.t * 0.18 + i / Math.max(1, n)) % 1;
      const out = ph < 0.5;
      const x = Math.round(out ? 100 + (W - 120) * (ph / 0.5) : W - 20 - (W - 120) * ((ph - 0.5) / 0.5));
      const y = GROUND_Y + 21 + (i % 2) * 2;
      const col = !inp.lendOpen ? 0x7d8794 : out ? GOLD : 0x2dd4bf;
      g.rect(x, y, 7, 5).fill(col);
      g.rect(x, y, 7, 1).fill(0x7a5a10, 0.7);
      if (out) g.rect(x + 3, y + 2, 1, 1).fill(0x7a5a10);
    }
  }

  /** 行情看板（證券營業所）：天空左上一排電子看板，每間營業所一塊；K 棒跳動、紅綠隨機走勢，熱度越高越多根越高；休市日整塊暗掉、只亮一條橫線 */
  private drawBoards(g: Graphics, inp: StageInput): void {
    const n = boardsOf(inp.brokers);
    const bars = barsOf(inp.heat);
    for (let i = 0; i < n; i++) {
      const x = 6 + i * 34;
      const y = 8;
      g.rect(x, y, 31, 22).fill(0x0b1020, 0.85).stroke({ width: 1, color: bars > 0 ? 0x4fa3e8 : 0x3a4258 });
      if (bars === 0) {
        g.rect(x + 4, y + 11, 23, 1).fill(0x7d8794, 0.8);
        continue;
      }
      for (let k = 0; k < bars; k++) {
        const ph = this.t * (1.2 + inp.heat * 0.6) + i * 1.7 + k * 0.9;
        const up = Math.sin(ph * 0.7 + k) > 0;
        const h = 3 + Math.round((0.5 + 0.5 * Math.abs(Math.sin(ph))) * Math.min(12, 5 + inp.heat * 3));
        g.rect(x + 4 + k * 4, y + 19 - h, 3, h).fill(up ? 0x4ade80 : 0xff6b6b);
      }
    }
  }

  /** 保護傘：每張有效保單一把，撐在分行屋頂上方；下雨／暴風雨時撐得更開；重整中（系統墊付未還）變紅閃爍；沒開放承保時收攏成灰色 */
  private drawUmbrellas(g: Graphics, inp: StageInput, wet: boolean): void {
    const n = umbrellasOf(inp.policies);
    for (let i = 0; i < n; i++) {
      const x = 130 + i * 28;
      const y = GROUND_Y - 52 + (i % 2) * 3;
      const r = wet ? 11 : 9;
      const col = inp.advance > 0 ? (Math.sin(this.t * 5 + i) > 0 ? 0xff4b4b : 0xb23a3a) : inp.insOpen ? 0x4fa3e8 : 0x7d8794;
      g.rect(x - r, y, r * 2, 2).fill(col);
      g.rect(x - r + 2, y - 2, r * 2 - 4, 2).fill(col);
      g.rect(x - r + 5, y - 4, r * 2 - 10, 2).fill(col);
      g.rect(x, y + 2, 1, 9).fill(0xcfd6e2);
    }
  }

  /** 飄過街道上空的信用卡：越多卡友越多張；停發點數時變灰 */
  private drawCards(g: Graphics, inp: StageInput, dt: number): void {
    const n = cardsInSky(inp.holders);
    for (let i = 0; i < n; i++) {
      const c = this.cards[i]!;
      c.x += c.v * dt;
      if (c.x > W + 8) c.x = -8;
      c.ph += dt * 2;
      const y = Math.round(c.y + Math.sin(c.ph) * 3);
      const x = Math.round(c.x);
      g.rect(x, y, 8, 5).fill(inp.capped ? 0x7d8794 : c.col);
      g.rect(x, y + 1, 8, 1).fill(0x1b2236, 0.7);
      g.rect(x + 1, y + 3, 3, 1).fill(0xffffff, 0.8);
    }
  }

  private drawPeople(g: Graphics, slots: Slot[], inp: StageInput, night: boolean, dt: number): void {
    const { queue, people } = trafficOf(inp);
    // 排隊：站在第一間分行門口，一排小人
    for (let i = 0; i < queue; i++) {
      const bx = (slots[Math.min(slots.length - 1, i % Math.max(1, slots.length))]?.x ?? 128) + BRANCH_W / 2 + 6 + Math.floor(i / Math.max(1, slots.length)) * 5;
      this.person(g, bx, GROUND_Y + 6, CLOTH[i % CLOTH.length]!, 0);
    }
    for (let i = 0; i < people; i++) {
      const w = this.walkers[i]!;
      w.x += w.v * dt;
      if (w.x < -6) w.x = W + 6;
      if (w.x > W + 6) w.x = -6;
      w.phase += dt * 6;
      this.person(g, Math.round(w.x), GROUND_Y + 15, CLOTH[w.col]!, Math.sin(w.phase) > 0 ? 1 : 0);
    }
    void night;
  }

  private person(g: Graphics, x: number, y: number, col: number, step: number): void {
    g.rect(x, y - 7, 3, 4).fill(col);
    g.rect(x, y - 10, 3, 3).fill(SKIN);
    g.rect(x, y - 3, 1, 3 - step).fill(0x2b2f38);
    g.rect(x + 2, y - 3, 1, 2 + step).fill(0x2b2f38);
  }

  private drawHud(g: Graphics, inp: StageInput): void {
    // 右上：14 天辦理件數（藍）與營收（橘）
    const x0 = W - 86;
    const y0 = 8;
    g.rect(x0 - 3, y0 - 3, 82, 34).fill(0x0b1020, 0.55);
    const n = inp.trend.length;
    for (let i = 0; i < n; i++) {
      const t = inp.trend[i]!;
      const h1 = Math.max(1, Math.round(t.cases * 22));
      const h2 = Math.max(1, Math.round(t.rev * 22));
      g.rect(x0 + i * 5, y0 + 26 - h1, 2, h1).fill(BLUE);
      g.rect(x0 + i * 5 + 2, y0 + 26 - h2, 2, h2).fill(ORANGE);
    }
  }
}
