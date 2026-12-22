// 集團首頁的動態街景（Pixi）：後排總部大樓（亮窗層數＝集團庫規模、總部要重選時旗子閃紅）與旗下商場（顧客進出），
// 前排各事業（有狀況時頂上閃驚嘆號）；硬幣沿路往總部流＝賺錢，紅幣往外＝虧錢。馬路有車、人行道有人，跟著日夜與天氣。
import "pixi.js/unsafe-eval";
import { Application, Container, Graphics } from "pixi.js";
import { makeRng } from "../stage/crowd";
import { mix } from "../stage/color";
import { lifeBegin, lifeEnd, retireApp } from "../ui/pixiLife";
import { daylight } from "./deep/PharmaStage.sim";
import { BACK_Y, FRONT_Y, H, TOWER, W, coinAt, layoutTown, treasuryFloors, type TownInput, type TownSlot } from "./GroupTown.sim";

const COLORS = [0x6a7fb5, 0xe0b36a, 0xd9778a, 0x78b887, 0xb99be0, 0x8aa0a8, 0xd8905a, 0x6fb6c4];
const GOLD = 0xf2c94c;

export class GroupTown {
  private app!: Application;
  private world = new Container();
  private g = new Graphics();
  private input: TownInput | null = null;
  private minute = 600;
  private t = 0;
  private destroyed = false;
  private ro: ResizeObserver | null = null;
  private cars: { x: number; v: number; lane: number; col: number }[] = [];
  private walkers: { x: number; v: number; row: number; col: number }[] = [];
  private rain: { x: number; y: number; v: number }[] = [];

  private constructor(private host: HTMLElement) {
    const r = makeRng(5309);
    for (let i = 0; i < 6; i++) this.cars.push({ x: r() * W, v: 22 + r() * 24, lane: i % 2, col: COLORS[i % COLORS.length]! });
    for (let i = 0; i < 18; i++) this.walkers.push({ x: r() * W, v: (6 + r() * 10) * (r() < 0.5 ? -1 : 1), row: i % 2, col: COLORS[Math.floor(r() * COLORS.length)]! });
    for (let i = 0; i < 70; i++) this.rain.push({ x: r() * W, y: r() * H, v: 90 + r() * 70 });
  }

  static async create(host: HTMLElement): Promise<GroupTown> {
    const s = new GroupTown(host);
    const app = new Application();
    lifeBegin();
    try {
      await app.init({ background: 0x0a0e1d, resizeTo: host, antialias: false, resolution: Math.min(window.devicePixelRatio || 1, 2), autoDensity: true, roundPixels: true });
    } catch (e) {
      lifeEnd(null);
      throw e;
    }
    lifeEnd(app);
    s.app = app;
    host.prepend(app.canvas);
    app.canvas.style.display = "block";
    s.ro = new ResizeObserver(() => {
      if (s.destroyed) return;
      app.resize();
      s.fit();
    });
    s.ro.observe(host);
    s.world.addChild(s.g);
    app.stage.addChild(s.world);
    s.fit();
    app.ticker.add((tk) => s.tick(tk.deltaMS / 1000));
    return s;
  }

  setInput(inp: TownInput): void {
    if (!this.input || Math.abs(inp.minute - this.minute) > 3 || inp.day !== this.input.day) this.minute = inp.minute;
    this.input = inp;
  }

  destroy(): void {
    this.destroyed = true;
    this.ro?.disconnect();
    if (this.app) retireApp(this.app, true, { children: true });
  }

  private fit(): void {
    this.world.scale.set(this.app.screen.width / W, this.app.screen.height / H);
  }

  private tick(dt: number): void {
    const inp = this.input;
    if (this.destroyed || !inp) return;
    this.t += dt;
    this.minute = (this.minute + dt * 6) % 1440;
    const g = this.g;
    g.clear();
    const light = daylight(this.minute);
    const stormy = inp.weather === "storm";
    const rainy = inp.weather === "rain" || stormy;
    const day = light * (stormy ? 0.55 : rainy ? 0.75 : 1);
    const night = light < 0.5;
    const lay = layoutTown(inp);

    // 天空、遠景、地面
    g.rect(0, 0, W, H).fill(mix(0x0b1030, 0x8fc3e8, day));
    if (light < 0.4 && !rainy) for (let i = 0; i < 28; i++) g.rect((i * 53) % W, (i * 29) % 40, 1, 1).fill({ color: 0xffffff, alpha: 0.7 });
    for (let x = 0, i = 0; x < W; x += 19, i++) g.rect(x, BACK_Y - 18 - ((i * 11) % 24), 17, 18 + ((i * 11) % 24)).fill({ color: mix(0x121a30, 0xa3b7cf, day), alpha: 0.65 });
    g.rect(0, BACK_Y, W, H - BACK_Y).fill(mix(0x182030, 0x6e8c5c, day));
    g.rect(0, BACK_Y, W, 8).fill(mix(0x2a2f3a, 0xbdbfc7, day));
    g.rect(0, BACK_Y + 8, W, 22).fill(mix(0x1c212b, 0x4a4f5a, day));
    for (let x = 0; x < W; x += 16) g.rect(x, BACK_Y + 19, 8, 1).fill({ color: 0xe8e2b0, alpha: 0.6 });
    g.rect(0, FRONT_Y, W, 8).fill(mix(0x2a2f3a, 0xbdbfc7, day));

    this.tower(g, inp, night, day);
    lay.malls.forEach((s, i) => this.mall(g, s, i, night, day));
    lay.ventures.forEach((s, i) => this.venture(g, s, i, night, day));
    this.lots(g, lay.ventures, day);
    for (let i = 0; i < Math.min(6, lay.moreMalls); i++) g.rect(338 + (i % 3) * 6, BACK_Y - 8 - Math.floor(i / 3) * 6, 4, 4).fill(GOLD);

    this.shadows(g, inp);

    // 樹、路燈
    for (const x of [14, 84, 150, 207, 336]) {
      g.rect(x, BACK_Y - 5, 2, 8).fill(0x6a4a30);
      g.circle(x + 1, BACK_Y - 8 + Math.sin(this.t * 1.4 + x) * 0.6, 5).fill(mix(0x1f3a2c, 0x4f9a5a, day));
    }
    for (let x = 30; x < W; x += 90) {
      g.rect(x, BACK_Y + 20, 1, 14).fill(0x39404f);
      g.circle(x, BACK_Y + 20, 2).fill(night ? 0xffe9a3 : 0x8a93a3);
      if (night) g.circle(x, BACK_Y + 21, 9).fill({ color: 0xffe9a3, alpha: 0.12 });
    }

    // 車
    for (const c of this.cars) {
      const dir = c.lane ? -1 : 1;
      c.x = (c.x + c.v * dir * dt * (rainy ? 0.7 : 1) + W + 20) % (W + 20);
      const x = c.x - 10;
      const y = BACK_Y + 10 + c.lane * 11;
      g.rect(x, y + 2, 14, 5).fill(c.col);
      g.rect(x + 3, y, 7, 3).fill(mix(c.col, 0xffffff, 0.35));
      g.rect(x + 2, y + 7, 3, 2).fill(0x0b0d12);
      g.rect(x + 9, y + 7, 3, 2).fill(0x0b0d12);
      if (night) g.rect(dir > 0 ? x + 14 : x - 5, y + 3, 5, 2).fill({ color: 0xfff2b0, alpha: 0.6 });
    }

    // 行人（雨天撐傘）
    for (const p of this.walkers) {
      p.x = (p.x + p.v * dt + W) % W;
      const y = (p.row ? FRONT_Y : BACK_Y) + 1;
      const bob = Math.floor(this.t * 6 + p.x) % 2;
      g.rect(p.x, y - 1, 3, 3).fill(0xf0d5b5);
      g.rect(p.x, y + 2, 3, 3).fill(p.col);
      g.rect(p.x + (bob ? 0 : 2), y + 5, 1, 2).fill(0x14192a);
      if (rainy) g.rect(p.x - 2, y - 4, 7, 2).fill(mix(p.col, 0xffffff, 0.4));
    }

    // 金流
    for (const [i, s] of [...lay.malls, ...lay.ventures].entries()) {
      if (s.flow === "none") continue;
      for (let k = 0; k < 2; k++) {
        const c = coinAt(s, (this.t * 0.16 + i * 0.137 + k * 0.5) % 1);
        g.circle(c.x, c.y, 2.2).fill(s.flow === "in" ? GOLD : 0xff5a5a);
        g.circle(c.x - 0.6, c.y - 0.6, 0.8).fill({ color: 0xffffff, alpha: 0.8 });
      }
    }

    if (rainy)
      for (const d of this.rain.slice(0, stormy ? 70 : 36)) {
        d.y += d.v * (stormy ? 1.6 : 1) * dt;
        if (d.y > H) d.y = -4;
        g.rect(d.x, d.y, 1, stormy ? 5 : 3).fill({ color: 0xb7cbe8, alpha: 0.55 });
      }
  }

  /** 前排沒有事業的地方是待開發空地：圍籬、草叢，最左邊一塊有吊臂在擺 */
  private lots(g: Graphics, used: TownSlot[], day: number): void {
    let crane = false;
    for (let x = 4; x + 37 <= W; x += 45) {
      if (used.some((s) => x < s.x + s.w + 4 && x + 37 > s.x - 4)) continue;
      g.rect(x, FRONT_Y - 18, 37, 18).fill({ color: mix(0x2a2418, 0xb59a6c, day), alpha: 0.7 });
      for (let k = 0; k <= 36; k += 6) g.rect(x + k, FRONT_Y - 8, 1, 8).fill(0xd9d2c0);
      g.rect(x, FRONT_Y - 6, 37, 1).fill(0xd9d2c0);
      g.circle(x + 9, FRONT_Y - 11, 3).fill(mix(0x1f3a2c, 0x4f9a5a, day));
      if (crane) continue;
      crane = true;
      const swing = Math.sin(this.t * 0.8) * 8;
      g.rect(x + 28, FRONT_Y - 40, 2, 34).fill(GOLD);
      g.rect(x + 8, FRONT_Y - 40, 24, 2).fill(GOLD);
      g.rect(x + 12 + swing / 2, FRONT_Y - 38, 1, 12).fill(0xc8ced8);
      g.rect(x + 9 + swing / 2, FRONT_Y - 26, 7, 4).fill(0xd9778a);
    }
  }

  private tower(g: Graphics, inp: TownInput, night: boolean, day: number): void {
    const { x, w, h } = TOWER;
    const top = BACK_Y - h;
    g.rect(x, top, w, h).fill(mix(0x1d2a48, 0x7fa6d0, day));
    g.rect(x + 6, top - 6, w - 12, 6).fill(mix(0x18223c, 0x5c7fa8, day));
    const lit = treasuryFloors(inp.treasury);
    for (let f = 0; f < 8; f++)
      for (let c = 0; c < 4; c++) {
        const on = 7 - f < lit;
        g.rect(x + 4 + c * 10, top + 4 + f * 7, 6, 4).fill(on ? (night ? 0xffe9a3 : 0xf6f3d8) : mix(0x10162a, 0x486a92, day));
      }
    g.rect(x + w / 2 - 6, BACK_Y - 9, 12, 9).fill(night ? 0xffe9a3 : 0x2a3550);
    g.rect(x + w / 2 - 1, top - 18, 1, 12).fill(0xc8ced8);
    const flag = inp.needPref ? 0xff4b4b : GOLD;
    g.rect(x + w / 2, top - 18 + Math.sin(this.t * 4) * 0.8, 10, 6).fill({ color: flag, alpha: inp.needPref ? 0.5 + 0.5 * Math.sin(this.t * 6) : 1 });
  }

  /** 檯面下的事（暗潮湧動）：法務本部的西裝人、政界的黑頭車與看板、醜聞時圍在總部門口的記者 */
  private shadows(g: Graphics, inp: TownInput): void {
    const cx = TOWER.x + TOWER.w / 2;
    const foot = BACK_Y + 7;
    const person = (x: number, y: number, body: number) => {
      g.rect(x - 2, y - 7, 5, 7).fill(body);
      g.circle(x + 0.5, y - 9, 2.5).fill(0xe8b896);
    };
    for (let i = 0; i < (inp.legal ?? 0) * 2; i++) {
      const x = TOWER.x - 8 - i * 8;
      person(x, foot, 0x2b2f3d);
      g.rect(x + 3, foot - 3, 3, 3).fill(0x8a5a2b);
    }
    if (inp.politics) {
      const bx = TOWER.x + TOWER.w + 10;
      g.rect(bx + 1, BACK_Y - 26, 1, 26).fill(0x8a93a3);
      g.rect(bx - 6, BACK_Y - 38, 16, 14).fill(0xf6f3d8);
      g.circle(bx + 2, BACK_Y - 33, 3).fill(0xe8b896);
      g.rect(bx - 4, BACK_Y - 28, 12, 2).fill(0xd8433a);
      if (inp.politics >= 2) {
        const y = BACK_Y + 16;
        g.roundRect(cx + 16, y - 7, 30, 9, 3).fill(0x0c0c12).stroke({ width: 1, color: 0xc8ced8 });
        g.roundRect(cx + 23, y - 12, 15, 6, 2).fill(0x16161f);
        g.circle(cx + 22, y + 2, 2.5).fill(0x000000);
        g.circle(cx + 40, y + 2, 2.5).fill(0x000000);
      }
    }
    if (inp.scandal) {
      for (let i = 0; i < 5; i++) {
        const x = cx - 20 + i * 10 + Math.sin(this.t * 3 + i * 2) * 1.5;
        const y = foot + 3 + (i % 2) * 3;
        person(x, y, [0x6b4a32, 0x32506b, 0x55555f][i % 3]!);
        g.rect(x + 2, y - 8, 4, 3).fill(0x111111);
        if (Math.sin(this.t * 7 + i * 4) > 0.9) g.circle(x + 4, y - 7, 5).fill({ color: 0xffffff, alpha: 0.85 });
      }
    }
  }

  private mall(g: Graphics, s: TownSlot, i: number, night: boolean, day: number): void {
    const col = COLORS[(i + 1) % COLORS.length]!;
    const top = s.y - s.h;
    g.rect(s.x, top, s.w, s.h).fill(mix(0x232b40, 0xe9e2d4, day));
    g.rect(s.x - 1, top - 3, s.w + 2, 4).fill(col);
    for (let y = top + 4; y < s.y - 14; y += 7) for (let x = s.x + 4; x < s.x + s.w - 6; x += 9) g.rect(x, y, 6, 4).fill(night ? 0xffe9a3 : mix(0x2a3550, 0xbfe6f2, day));
    for (let x = s.x; x < s.x + s.w; x += 6) g.rect(x, s.y - 13, 6, 4).fill((x - s.x) % 12 ? 0xf4efe4 : col);
    g.rect(s.x + s.w / 2 - 7, s.y - 9, 14, 9).fill(night ? 0xffd78a : 0x3a4866);
    // 門口的顧客
    const k = (this.t * 0.5 + i * 0.3) % 1;
    g.rect(s.x + s.w / 2 - 14 + k * 12, s.y - 6, 3, 6).fill({ color: COLORS[(i + 3) % COLORS.length]!, alpha: 1 - k * 0.6 });
  }

  private venture(g: Graphics, s: TownSlot, i: number, night: boolean, day: number): void {
    const col = COLORS[(i + 3) % COLORS.length]!;
    const top = s.y - s.h;
    g.rect(s.x, top, s.w, s.h).fill(mix(mix(col, 0x0b1030, 0.7), mix(col, 0xffffff, 0.35), day));
    g.rect(s.x - 1, top - 3, s.w + 2, 4).fill(col);
    for (let x = s.x + 4; x < s.x + s.w - 5; x += 8) g.rect(x, top + 5, 5, 5).fill(night ? 0xffe9a3 : 0x2f4668);
    g.rect(s.x + s.w / 2 - 4, s.y - 8, 8, 8).fill(night ? 0xffd78a : 0x232b40);
    // 屋頂排氣：營運中的樣子
    for (let k = 0; k < 3; k++) {
      const u = (this.t * 0.4 + k / 3 + i * 0.17) % 1;
      g.circle(s.x + s.w - 6 + u * 4, top - 4 - u * 12, 1 + u * 2).fill({ color: 0xdfe6f0, alpha: 0.45 * (1 - u) });
    }
    if (s.event) {
      const y = top - 14 + Math.sin(this.t * 5) * 1.5;
      g.circle(s.x + 6, y, 5).fill(0xf29a3c);
      g.rect(s.x + 5.3, y - 3, 1.5, 4).fill(0xffffff);
      g.rect(s.x + 5.3, y + 2, 1.5, 1.5).fill(0xffffff);
    }
  }
}
