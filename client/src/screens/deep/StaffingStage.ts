// 人力派遣・教育的動態場景（Pixi）：左邊是進駐商場的店（有才畫）、中間是補習班大樓（一班一扇亮窗，學生坐滿幾成跟昨天的人數走、
// 講師在黑板前走動）、右邊是派遣事務所與接送巴士（派出去的人排隊上車）；日夜、雨天。
// 沿用其他事業場景的做法（整數倍放大、ResizeObserver、lifeBegin/lifeEnd/retireApp）。
import "pixi.js/unsafe-eval";
import { Application, Container, Graphics } from "pixi.js";
import { lifeBegin, lifeEnd, retireApp } from "../../ui/pixiLife";
import { drawEntryMall } from "./entryMall";

export interface StaffingStageInput {
  /** 遊戲分鐘 0–1439 */
  minute: number;
  rain: boolean;
  classes: number;
  /** 教室坐滿幾成（0–1） */
  fill: number;
  workers: number;
  /** 派出去的比例（0–1） */
  placed: number;
  /** 進駐商場的店（true＝沒虧損） */
  entry: boolean[];
}

const W = 360;
const H = 170;
const GROUND_Y = 122;
const CLOTH = [0x6a7fb5, 0xe0b36a, 0xd9778a, 0x78b887, 0xb99be0, 0x8aa0a8];
const SKIN = 0xf0d5b5;

function person(g: Graphics, x: number, y: number, color: number): void {
  g.rect(x, y - 7, 3, 3).fill(SKIN);
  g.rect(x, y - 4, 3, 4).fill(color);
}

export class StaffingStage {
  private app!: Application;
  private world = new Container();
  private g = new Graphics();
  private input: StaffingStageInput | null = null;
  private t = 0;
  private destroyed = false;
  private ro: ResizeObserver | null = null;

  private constructor() {}

  static async create(host: HTMLElement): Promise<StaffingStage> {
    const s = new StaffingStage();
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
    host.appendChild(app.canvas);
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
    app.ticker.add((tk) => {
      if (s.destroyed || !s.input) return;
      s.t += tk.deltaMS / 1000;
      s.draw(s.input);
    });
    return s;
  }

  setInput(inp: StaffingStageInput): void {
    this.input = inp;
  }

  destroy(): void {
    this.destroyed = true;
    this.ro?.disconnect();
    if (this.app) retireApp(this.app, true, { children: true });
  }

  private fit(): void {
    const sw = this.app.screen.width;
    const sh = this.app.screen.height;
    const raw = Math.min(sw / W, sh / H);
    const sc = raw >= 1 ? Math.floor(raw * 4) / 4 : raw;
    this.world.scale.set(sc);
    this.world.position.set(Math.round((sw - W * sc) / 2), Math.round((sh - H * sc) / 2));
  }

  private draw(inp: StaffingStageInput): void {
    const g = this.g;
    const t = this.t;
    g.clear();
    const hour = inp.minute / 60;
    const night = hour < 6 || hour >= 18;
    g.rect(0, 0, W, H).fill(night ? 0x0b1030 : inp.rain ? 0x7d94ac : 0x8fc3e8);
    for (let x = 0, i = 0; x < W; x += 24, i++) g.rect(x, GROUND_Y - 20 - ((i * 13) % 28), 21, 20 + ((i * 13) % 28)).fill(night ? 0x151d36 : 0x9dbbd8);
    g.rect(0, GROUND_Y, W, H - GROUND_Y).fill(night ? 0x182030 : 0x6e8c5c);
    g.rect(0, GROUND_Y, W, 8).fill(night ? 0x2a2f3a : 0xbdbfc7);
    g.rect(0, GROUND_Y + 10, W, 14).fill(night ? 0x1c212b : 0x4a4f5a);
    drawEntryMall(g, inp.entry, { x: 6, bottom: GROUND_Y, night, t });
    this.drawSchool(g, inp, night);
    this.drawDispatch(g, inp, night);
    if (inp.rain) for (let i = 0; i < 50; i++) g.rect((i * 47 + t * 20) % W, (i * 31 + t * 130) % H, 1, 4).fill(0xb7cbe8);
  }

  private drawSchool(g: Graphics, inp: StaffingStageInput, night: boolean): void {
    const x = 74;
    const n = Math.min(12, inp.classes);
    const rows = Math.max(1, Math.ceil(n / 4));
    const h = 22 + rows * 20;
    const top = GROUND_Y - h;
    g.rect(x, top, 128, h).fill(night ? 0x2c3350 : 0xe6dccb);
    g.rect(x - 2, top - 4, 132, 5).fill(night ? 0x4a5478 : 0x9c6b52);
    g.rect(x + 46, top + 2, 36, 7).fill(0x3a8fb0);
    // 上課時段（9–21 點）才亮燈坐人
    const open = inp.minute >= 9 * 60 && inp.minute < 21 * 60;
    for (let i = 0; i < n; i++) {
      const cx = x + 4 + (i % 4) * 31;
      const cy = top + 12 + Math.floor(i / 4) * 20;
      g.rect(cx, cy, 28, 16).fill(open ? 0xfff0c4 : 0x39415c);
      g.rect(cx + 2, cy + 2, 12, 6).fill(0x2f6b4f);
      if (!open) continue;
      person(g, cx + 16 + Math.round(Math.sin(this.t * 1.3 + i) * 4), cy + 10, 0x44506e);
      const seats = Math.round(inp.fill * 6);
      for (let k = 0; k < seats; k++) g.rect(cx + 2 + k * 4, cy + 12 + (Math.sin(this.t * 3 + i + k) > 0.8 ? -1 : 0), 3, 3).fill(CLOTH[(i + k) % CLOTH.length]!);
    }
    g.rect(x + 55, GROUND_Y - 9, 18, 9).fill(0x6d86a8);
    if (open && n > 0) for (let i = 0; i < Math.round(inp.fill * 6); i++) person(g, x + 20 + ((this.t * 9 + i * 23) % 90), GROUND_Y + 7, CLOTH[i % CLOTH.length]!);
  }

  private drawDispatch(g: Graphics, inp: StaffingStageInput, night: boolean): void {
    const x = 220;
    g.rect(x, GROUND_Y - 40, 50, 40).fill(night ? 0x27304a : 0xd5dde8);
    g.rect(x - 1, GROUND_Y - 43, 52, 4).fill(night ? 0x3a4666 : 0x58698a);
    g.rect(x + 8, GROUND_Y - 36, 34, 7).fill(0xf0a030);
    for (let i = 0; i < 3; i++) g.rect(x + 5 + i * 15, GROUND_Y - 24, 11, 10).fill(night ? 0xffd78a : 0xfff4d0);
    // 巴士：開進來、停下載人、開走
    const phase = (this.t % 12) / 12;
    const bx = phase < 0.35 ? W + 10 - (phase / 0.35) * (W + 10 - 288) : phase < 0.65 ? 288 : 288 - ((phase - 0.65) / 0.35) * 330;
    g.rect(bx, GROUND_Y + 9, 44, 13).fill(0x52b788);
    for (let i = 0; i < 5; i++) g.rect(bx + 3 + i * 8, GROUND_Y + 11, 6, 5).fill(0xdff3ff);
    g.circle(bx + 9, GROUND_Y + 22, 3).fill(0x111318);
    g.circle(bx + 35, GROUND_Y + 22, 3).fill(0x111318);
    // 排隊的人（派出去的）與在事務所待命的人
    const out = Math.min(10, Math.round((inp.workers / 6) * inp.placed));
    for (let i = 0; i < out; i++) {
      const walk = (this.t * 7 + i * 6) % 40;
      person(g, x + 52 + walk, GROUND_Y + 6, CLOTH[i % CLOTH.length]!);
    }
    const idle = Math.min(6, Math.round((inp.workers / 6) * (1 - inp.placed)));
    for (let i = 0; i < idle; i++) person(g, x + 4 + i * 7, GROUND_Y + 6, 0x8a90a0);
  }
}
