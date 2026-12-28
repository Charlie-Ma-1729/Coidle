// 攤位街的像素場景（Pixi）：一排排屋台、掌櫃、排隊和路過的客人；開賽日才開張。點擊由 DOM 熱區處理（StallStreet.tsx）。
import "pixi.js/unsafe-eval";
import { Application, Container, Graphics, Sprite } from "pixi.js";
import { retireApp, lifeBegin, lifeEnd } from "../../../ui/pixiLife";
import { darken, lighten } from "../../../stage/color";
import { getPersonTexture, personVariantCount } from "../../../stage/sprites";

export const CELL_W = 96;
export const CELL_H = 104;
const HEAD = 58;
const FOOT = 40;

export interface StallLayout {
  W: number;
  H: number;
  cols: number;
  scale: number;
  x: number;
  y: number;
  /** 每個櫃位左上角（場景座標） */
  cells: { x: number; y: number }[];
}

/** 直式兩欄、橫式五欄，整條街置中縮放到放得下 */
export function stallLayout(width: number, height: number, slots: number): StallLayout {
  const cols = width < height ? 2 : 5;
  const rows = Math.ceil(slots / cols);
  const W = cols * (CELL_W + 6) + 10;
  const H = HEAD + rows * CELL_H + FOOT;
  const scale = Math.max(0.1, Math.min(width / W, height / H));
  return {
    W,
    H,
    cols,
    scale,
    x: Math.round((width - W * scale) / 2),
    y: Math.round((height - H * scale) / 2),
    cells: Array.from({ length: slots }, (_, i) => ({ x: 8 + (i % cols) * (CELL_W + 6), y: HEAD + Math.floor(i / cols) * CELL_H })),
  };
}

export interface StallLook {
  category: string;
  color: number;
  level: number;
  /** 自有品牌進駐：金色招牌框 */
  own: boolean;
}
export interface StallInput {
  stalls: (StallLook | null)[];
  /** 開賽日：開張、排隊 */
  open: boolean;
  selected: number | null;
  /** 街外面是什麼：賽馬場跑道（預設）或球場草皮 */
  field?: "track" | "pitch";
}

const FLAGS = [0xd9534f, 0x2f6fb0, 0x2fa36b, 0xe0902a, 0xf2efe6];

export class StallScene {
  private app!: Application;
  private world = new Container();
  private back = new Graphics();
  private stalls = new Graphics();
  private vendors = new Container();
  private front = new Graphics();
  private people = new Container();
  private fx = new Graphics();
  private input: StallInput | null = null;
  private layout: StallLayout | null = null;
  private walkers: { s: Sprite; v: number; row: number; x: number; speed: number; queue: number | null; place: number }[] = [];
  private t = 0;
  private destroyed = false;
  private ro: ResizeObserver | null = null;
  private onLayout: (l: StallLayout) => void = () => {};

  static async create(host: HTMLElement, onLayout: (l: StallLayout) => void): Promise<StallScene> {
    const s = new StallScene();
    s.onLayout = onLayout;
    const app = new Application();
    lifeBegin();
    try {
      await app.init({ background: 0x8d8578, resizeTo: host, antialias: false, resolution: Math.min(window.devicePixelRatio || 1, 2), autoDensity: true, roundPixels: true });
    } catch (e) {
      lifeEnd(null);
      throw e;
    }
    lifeEnd(app);
    s.app = app;
    host.appendChild(app.canvas);
    app.canvas.style.display = "block";
    s.world.addChild(s.back, s.stalls, s.vendors, s.front, s.people, s.fx);
    app.stage.addChild(s.world);
    s.ro = new ResizeObserver(() => {
      if (s.destroyed) return;
      s.app.resize();
      s.redraw();
    });
    s.ro.observe(host);
    app.ticker.add((tk) => s.tick(Math.min(0.1, tk.deltaMS / 1000)));
    return s;
  }

  setInput(input: StallInput): void {
    if (this.destroyed || !this.app) return;
    this.input = input;
    this.redraw();
  }

  destroy(): void {
    this.destroyed = true;
    this.ro?.disconnect();
    if (this.app) retireApp(this.app, true, { children: true });
  }

  /** 靜態部分：版面或店家變了才重畫 */
  private redraw(): void {
    const input = this.input;
    if (!this.app || !input) return;
    const l = stallLayout(this.app.screen.width, this.app.screen.height, input.stalls.length);
    this.layout = l;
    this.world.scale.set(l.scale);
    this.world.position.set(l.x, l.y);
    this.onLayout(l);
    this.drawBack(l);
    this.stalls.clear();
    this.front.clear();
    this.vendors.removeChildren().forEach((c) => c.destroy());
    input.stalls.forEach((st, i) => this.drawStall(l.cells[i]!, st, i, input));
    this.spawn(l, input);
  }

  private drawBack(l: StallLayout): void {
    const g = this.back.clear();
    // 畫面比街寬或高時，背景一路鋪到邊緣
    const left = -l.x / l.scale;
    const top = -l.y / l.scale;
    const w = this.app.screen.width / l.scale;
    const bottom = top + this.app.screen.height / l.scale;
    for (let y = HEAD - 4; y < bottom; y += 12)
      for (let x = left - (Math.floor(y / 12) % 2) * 12; x < left + w; x += 24) g.rect(x, y, 23, 11).fill((Math.floor(x / 24) + Math.floor(y / 12)) % 3 ? 0xb9b0a0 : 0xaea594);
    // 看台：天空、紅屋頂、觀眾
    g.rect(left, top, w, HEAD - 4 - top).fill(0x9cc4e0);
    g.rect(left, 6, w, 9).fill(0x9a2f3c).rect(left, 15, w, 2).fill(0xe4e4ea);
    g.rect(left, 17, w, 29).fill(0x5a6078);
    for (let row = 0; row < 3; row++) {
      for (let x = left + 3 + ((row * 4) % 8); x < left + w; x += 8) {
        const k = Math.abs(Math.floor(x * 7 + row * 13));
        g.rect(x + 1, 19 + row * 9, 3, 3).fill(0xf0c8a0).rect(x, 22 + row * 9, 5, 4).fill(FLAGS[k % 5]!);
      }
      g.rect(left, 26 + row * 9, w, 2).fill(0x9aa0b4);
    }
    for (let x = left; x < left + w; x += 46) g.rect(x, 15, 2, 33).fill(0xd8d8e0);
    const end = l.H - FOOT + 4;
    if (this.input?.field === "pitch") {
      // 街底：護欄、直條紋草皮、白線
      for (let x = left, i = 0; x < left + w; x += 40, i++) g.rect(x, end, 40, Math.max(FOOT, bottom - end)).fill(i % 2 ? 0x2f7d46 : 0x379152);
      g.rect(left, end, w, 8).fill(0x2b4a7a).rect(left, end + 8, w, 2).fill(0xfffdf4).rect(left, end + 24, w, 2).fill(0xfffdf4);
      return;
    }
    // 街底：草皮、白欄杆、泥地跑道
    g.rect(left, end, w, Math.max(FOOT, bottom - end)).fill(0x5f9a48);
    for (let x = left; x < left + w; x += 32) g.rect(x, end, 16, 12).fill(0x6aa852);
    g.rect(left, end + 6, w, 2).fill(0xfffdf4).rect(left, end + 13, w, 1).fill(0xfffdf4);
    for (let x = left + 4; x < left + w; x += 18) g.rect(x, end + 6, 2, 12).fill(0xfffdf4);
    g.rect(left, end + 18, w, Math.max(18, bottom - end - 18)).fill(0xa97c50);
    for (let i = 0; i < 90; i++) g.rect(left + ((i * 83) % Math.max(1, w)), end + 20 + ((i * 29) % 16), 3, 1).fill(0x8e663f);
  }

  private drawStall(c: { x: number; y: number }, st: StallLook | null, i: number, input: StallInput): void {
    const g = this.stalls;
    const f = this.front;
    const { x, y } = c;
    g.ellipse(x + CELL_W / 2, y + 74, CELL_W / 2 - 4, 8).fill({ color: 0x000000, alpha: 0.18 });
    if (input.selected === i) f.rect(x, y + 2, CELL_W, 82).stroke({ width: 2, color: 0xffd34d });
    if (!st) {
      // 空地：木棧板、招租立牌
      for (let k = 0; k < 5; k++) g.rect(x + 12, y + 44 + k * 7, CELL_W - 24, 5).fill(k % 2 ? 0x9a7650 : 0x8a6844);
      g.rect(x + 46, y + 40, 4, 22).fill(0x5a4030).rect(x + 28, y + 24, 40, 20).fill(0xf2efe6).stroke({ width: 1, color: 0x5a4030 });
      g.rect(x + 33, y + 30, 30, 3).fill(0xd9534f).rect(x + 36, y + 36, 24, 2).fill(0x6a6a72);
      return;
    }
    const color = st.color;
    // 後牆與柱子
    g.rect(x + 8, y + 26, CELL_W - 16, 34).fill(0x6a4a34);
    for (let k = 0; k < 6; k++) g.rect(x + 8 + k * 13.5, y + 26, 1, 34).fill(0x55392a);
    g.rect(x + 6, y + 14, 4, 62).fill(0x4a3222).rect(x + CELL_W - 10, y + 14, 4, 62).fill(0x4a3222);
    if (input.open) {
      const v = new Sprite(getPersonTexture(i * 5 + 3, "idle", true));
      v.position.set(x + 42, y + 33);
      this.vendors.addChild(v);
    }
    // 櫃台與台上的東西
    f.rect(x + 4, y + 54, CELL_W - 8, 6).fill(0xd8b078).rect(x + 6, y + 60, CELL_W - 12, 16).fill(darken(color, 0.25));
    for (let k = 0; k < 4; k++) f.rect(x + 10 + k * 20, y + 62, 14, 12).fill(darken(color, k % 2 ? 0.35 : 0.15));
    if (input.open) this.goods(st.category, x + 44, y + 54);
    else {
      // 沒開賽：蓋帆布
      f.rect(x + 9, y + 28, CELL_W - 18, 28).fill(0x3f5f7a);
      for (let k = 0; k < 7; k++) f.rect(x + 14 + k * 11, y + 28, 2, 28).fill(0x35516a);
    }
    // 條紋遮棚
    for (let k = 0; k < 9; k++) {
      const px = x + 3 + k * 10;
      const stripe = k % 2 ? 0xfffaf0 : color;
      f.poly([px + 2, y + 10, px + 12, y + 10, px + 10, y + 26, px, y + 26]).fill(stripe).circle(px + 5, y + 26, 5).fill(stripe);
    }
    f.rect(x + 4, y + 7, CELL_W - 8, 4).fill(st.own ? 0xffd34d : lighten(color, 0.2));
    if (st.own) for (let k = 0; k < 3; k++) f.star(x + 34 + k * 14, y + 4, 5, 4).fill(0xffd34d);
    // 暖簾、燈籠（級數＝燈籠數）
    for (let k = 0; k < 4; k++) f.rect(x + 13 + k * 18, y + 31, 15, 7).fill(input.open ? darken(color, 0.1) : 0x44506a);
    for (let k = 0; k < st.level; k++) {
      const lx = x + 12 + k * 10;
      f.rect(lx, y + 39, 6, 2).fill(0x20202c).ellipse(lx + 3, y + 46, 4, 5).fill(input.open ? 0xff6a4a : 0x8a5a54).rect(lx, y + 50, 6, 2).fill(0x20202c);
    }
  }

  /** 櫃台上的招牌商品：麵碗、杯子、甜點、鐵板四種樣子 */
  private goods(category: string, x: number, y: number): void {
    const f = this.front;
    if (/ramen|udon|soba|curry|gyudon|oden|soup|noodle|don/.test(category)) {
      for (let k = 0; k < 3; k++) f.rect(x + k * 14, y - 6, 11, 6).fill(0xf2efe6).rect(x + k * 14 + 1, y - 7, 9, 2).fill(0xc9853a).rect(x + k * 14 + 2, y - 4, 7, 1).fill(0xd9534f);
    } else if (/tea|drink|cafe|coffee|juice|bar|izakaya|beer|boba/.test(category)) {
      for (let k = 0; k < 5; k++) f.rect(x + k * 9, y - 9, 6, 9).fill(0xeef6ff).rect(x + k * 9, y - 6, 6, 6).fill([0xc98a4a, 0x8ac46a, 0xf0a0b0][k % 3]!).rect(x + k * 9 + 3, y - 13, 1, 5).fill(0x30303c);
    } else if (/sweet|bakery|bread|dessert|crepe|ice|donut|cake|wagashi|taiyaki/.test(category)) {
      for (let k = 0; k < 5; k++) f.circle(x + 3 + k * 9, y - 4, 4).fill([0xf6c15a, 0xf08aa0, 0xfff1d0][k % 3]!).rect(x + 2 + k * 9, y - 9, 2, 2).fill(0xd9534f);
    } else {
      f.rect(x - 2, y - 4, 44, 4).fill(0x30303c);
      for (let row = 0; row < 2; row++) for (let k = 0; k < 6; k++) f.circle(x + 2 + k * 7 + row * 3, y - 5 - row * 3, 3).fill(0xc9853a).rect(x + k * 7 + row * 3 + 1, y - 7 - row * 3, 3, 1).fill(0x5a8a3a);
    }
  }

  private spawn(l: StallLayout, input: StallInput): void {
    this.people.removeChildren().forEach((c) => c.destroy());
    this.walkers = [];
    const n = personVariantCount();
    const add = (row: number, x: number, speed: number, queue: number | null, place: number) => {
      const v = (this.walkers.length * 7 + 1) % n;
      const s = new Sprite(getPersonTexture(v, "idle"));
      this.people.addChild(s);
      this.walkers.push({ s, v, row, x, speed, queue, place });
    };
    const rows = Math.ceil(input.stalls.length / l.cols);
    if (input.open)
      input.stalls.forEach((st, i) => {
        if (!st) return;
        for (let k = 0; k < 1 + st.level; k++) add(Math.floor(i / l.cols), l.cells[i]!.x + 50, 0, i, k);
      });
    for (let row = 0; row < rows; row++)
      for (let k = 0; k < (input.open ? l.cols + 1 : 1); k++) add(row, (k * 137 + row * 61) % l.W, (k % 2 ? -1 : 1) * (10 + ((k * 7 + row * 3) % 9)), null, 0);
  }

  private tick(dt: number): void {
    const l = this.layout;
    const input = this.input;
    if (this.destroyed || !l || !input) return;
    this.t += dt;
    for (const w of this.walkers) {
      const baseY = HEAD + w.row * CELL_H;
      if (w.queue !== null) {
        const cell = l.cells[w.queue]!;
        const sway = Math.round(Math.sin(this.t * 1.6 + w.place * 2 + w.queue));
        w.s.position.set(cell.x + 58 - w.place * 13 + sway, baseY + 70 + (w.place % 2) * 4);
        continue;
      }
      w.x += w.speed * dt;
      if (w.x > l.W + 20) w.x = -20;
      if (w.x < -20) w.x = l.W + 20;
      w.s.texture = getPersonTexture(w.v, Math.floor(this.t * 5 + w.v) % 2 ? "stepA" : "stepB");
      w.s.position.set(Math.round(w.x), baseY + 80);
    }
    // 熱氣與彩旗
    const f = this.fx.clear();
    if (input.open)
      input.stalls.forEach((st, i) => {
        if (!st) return;
        const c = l.cells[i]!;
        for (let k = 0; k < 4; k++) {
          const up = (this.t * 12 + k * 7 + i * 3) % 24;
          f.rect(c.x + 56 + k * 7 + Math.round(Math.sin(this.t * 3 + k)), c.y + 46 - up, 3, 3).fill({ color: 0xffffff, alpha: 0.55 * (1 - up / 24) });
        }
      });
    for (let x = 0, i = 0; x < l.W; x += 13, i++) {
      const sag = Math.round(Math.sin(((x % 104) / 104) * Math.PI) * 4);
      const flap = Math.round(Math.sin(this.t * 4 + i));
      f.rect(x, HEAD - 8 + sag, 13, 1).fill(0x4a4a55).poly([x + 2, HEAD - 7 + sag, x + 11, HEAD - 7 + sag, x + 6 + flap, HEAD + 1 + sag]).fill(FLAGS[i % 5]!);
    }
  }
}
