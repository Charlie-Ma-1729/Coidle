// 事業招式的小場景（Pixi）：每個事業一幅自己的畫面，檔位、存量、進度直接畫在場景裡。
import "pixi.js/unsafe-eval";
import { Application, Container, Graphics } from "pixi.js";
import type { SpecialKind } from "@coidle/shared";
import { lifeBegin, lifeEnd, retireApp } from "../ui/pixiLife";

export interface SceneInput {
  kind: SpecialKind;
  mode: number;
  stock: number;
  /** 0–1 */
  meter: number;
  active: boolean;
  pick: number;
  inside: boolean;
  scandal: boolean;
}

const W = 320;
const H = 110;
const GOLD = 0xf2c94c;
const RED = 0xe8453a;
type Draw = (g: Graphics, i: SceneInput, t: number) => void;

function person(g: Graphics, x: number, y: number, body: number): void {
  g.rect(x - 3, y - 11, 7, 11).fill(body);
  g.circle(x + 0.5, y - 14, 3.5).fill(0xe8b896);
}
const coin = (g: Graphics, x: number, y: number, c = GOLD) => g.circle(x, y, 3).fill(c).stroke({ width: 1, color: 0x6a5210 });
const floor = (g: Graphics, wall: number, ground: number) => {
  g.rect(0, 0, W, 82).fill(wall);
  g.rect(0, 82, W, H - 82).fill(ground);
};
function flash(g: Graphics, x: number, y: number, t: number, k: number): void {
  if (Math.sin(t * 7 + k * 3) > 0.9) g.circle(x, y, 7).fill({ color: 0xffffff, alpha: 0.85 });
}

const DRAW: Record<SpecialKind, Draw> = {
  // 帳房：股價牆上的線越灌越高；洗錢時門口有人拎皮箱進來
  finance(g, i, t) {
    floor(g, 0x1a2140, 0x3a2f2a);
    g.rect(16, 12, 130, 54).fill(0x0a0f20).stroke({ width: 1, color: 0x8a90b8 });
    let y = 56;
    g.moveTo(20, y);
    for (let k = 1; k <= 12; k++) g.lineTo(20 + k * 10, (y = 56 - k * i.mode * 1.6 - Math.sin(k + t) * 4 - 4));
    g.stroke({ width: 2, color: i.mode ? RED : 0x6fd08c });
    g.rect(180, 62, 66, 8).fill(0x6a4a30);
    person(g, 212, 68, 0x2b2f3d);
    for (let k = 0; k < 2 + i.mode * 3; k++) g.rect(228, 60 - k * 3, 12, 2).fill(0xf6f3d8);
    if (i.inside) {
      const x = 300 - ((t * 22) % 70);
      person(g, x, 100, 0x111116);
      g.rect(x + 4, 92, 9, 7).fill(0x8a5a2b);
    }
  },
  // 貨車過檢查哨：車斗裡紅箱越多越扎眼
  logistics(g, i, t) {
    floor(g, 0x141c33, 0x333844);
    for (let x = 0; x < W; x += 24) g.rect((x - t * 60) % W < 0 ? ((x - t * 60) % W) + W : (x - t * 60) % W, 94, 10, 2).fill(0xe8e2b0);
    const bob = Math.sin(t * 9);
    g.rect(70, 46 + bob, 110, 40).fill(0x5a6b8a);
    g.roundRect(182, 56 + bob, 36, 30, 6).fill(0x8aa0c8);
    g.rect(194, 62 + bob, 16, 10).fill(0x1a2440);
    for (let k = 0; k < 9; k++) g.rect(76 + (k % 5) * 20, 66 - Math.floor(k / 5) * 17 + bob, 16, 15).fill(k < i.mode * 3 ? RED : 0xb8925a);
    for (const x of [92, 160, 204]) g.circle(x, 90, 8).fill(0x0c0c12);
    g.rect(262, 34, 3, 52).fill(0x8a93a3);
    g.circle(263, 32, 6).fill(i.mode && Math.sin(t * 6) > 0 ? RED : 0x444a58);
    person(g, 280, 86, 0x1f3a6b);
  },
  // 地下工作室：螢幕上洗版的留言不斷往上冒
  ads(g, i, t) {
    floor(g, 0x17132a, 0x2a2438);
    for (let k = 0; k < 5; k++) {
      const x = 24 + k * 58;
      g.rect(x, 52, 34, 22).fill(i.active ? 0x6fd0e8 : 0x243050);
      person(g, x + 17, 100, [0x6b4a32, 0x32506b, 0x55555f][k % 3]!);
      g.rect(x - 4, 78, 42, 5).fill(0x6a4a30);
      if (i.active) {
        const y = 48 - ((t * 24 + k * 13) % 40);
        g.roundRect(x + 2, y, 30, 9, 3).fill(k % 2 ? RED : 0xf6f3d8);
      }
    }
    if (i.scandal) g.rect(0, 2, W, 6).fill({ color: RED, alpha: 0.4 + 0.4 * Math.sin(t * 5) });
  },
  // 記者堵藝人：醜聞時閃光燈狂閃，平時紅毯安靜
  talent(g, i, t) {
    floor(g, 0x241634, 0x3a2030);
    g.rect(120, 82, 80, 28).fill(0x9a2a3a);
    g.circle(160, 30, 26).fill({ color: 0xfff1c0, alpha: 0.12 });
    person(g, 160, 92, 0xf0d060);
    for (let k = 0; k < 6; k++) {
      const x = k < 3 ? 40 + k * 24 : 232 + (k - 3) * 24;
      if (!i.scandal && k % 2) continue;
      person(g, x, 100, 0x32384a);
      g.rect(x - 3, 82, 7, 5).fill(0x0c0c12);
      if (i.scandal) flash(g, x, 82, t, k);
    }
  },
  // 老街拆遷：怪手推進、釘子戶亮燈，進度越多空地越多
  estate(g, i, t) {
    floor(g, i.pick === 1 && i.active ? 0x2a1420 : 0x1a2a44, 0x4a4030);
    const gone = Math.floor(i.meter * 6);
    for (let k = 0; k < 6; k++) {
      const x = 30 + k * 42;
      if (i.active && k < gone) {
        g.rect(x, 76, 32, 6).fill(0x6a5a48);
        continue;
      }
      g.rect(x, 48, 32, 34).fill(0x8a6a50);
      g.poly([x - 3, 48, x + 16, 36, x + 35, 48]).fill(0x4a3a38);
      g.rect(x + 11, 62, 10, 9).fill(0xffe9a3);
    }
    if (i.active) {
      const x = 8 + gone * 42 + Math.sin(t * 3) * 3;
      g.rect(x, 90, 34, 12).fill(GOLD);
      g.moveTo(x + 30, 90).lineTo(x + 46, 70 + Math.sin(t * 5) * 6).stroke({ width: 4, color: GOLD });
      if (i.pick === 1) for (const d of [0, 12]) person(g, x + 60 + d, 104, 0x111116);
    }
  },
  // 機房：資料越多，亮燈的機櫃越多；蒐集中有光點流進來
  tech(g, i, t) {
    floor(g, 0x0a1622, 0x18222e);
    const lit = Math.ceil((i.stock / 30) * 40);
    for (let k = 0; k < 40; k++) {
      const x = 90 + (k % 10) * 18;
      const y = 22 + Math.floor(k / 10) * 15;
      g.rect(x, y, 14, 11).fill(0x1c2c3c);
      if (k < lit) g.rect(x + 3, y + 4, 8, 3).fill(Math.sin(t * 6 + k) > 0 ? 0x6fe0b0 : 0x2a8060);
    }
    person(g, 56, 96, 0x2b2f3d);
    g.rect(40, 70, 30, 18).fill(0x6fd0e8);
    if (i.mode) for (let k = 0; k < 6; k++) g.rect((t * 50 + k * 55) % 80, 30 + k * 9, 3, 3).fill(0xf6f3d8);
  },
  // 實驗室：試管冒泡，牆上的曲線「漂亮」得很；風險期紅燈
  pharma(g, i, t) {
    floor(g, 0x182a30, 0xc8d0d4);
    for (let k = 0; k < 7; k++) {
      const x = 40 + k * 22;
      g.rect(x, 54, 8, 28).fill({ color: 0xffffff, alpha: 0.25 });
      g.rect(x, 66, 8, 16).fill([0x6fd08c, 0x6fb6e8, 0xd9778a][k % 3]!);
      g.circle(x + 4, 64 - ((t * 14 + k * 7) % 16), 2).fill({ color: 0xffffff, alpha: 0.7 });
    }
    g.rect(200, 14, 100, 48).fill(0xf6f3d8);
    g.moveTo(206, 54).lineTo(232, 48).lineTo(258, i.active ? 24 : 42).lineTo(294, i.active ? 18 : 38).stroke({ width: 2, color: 0x2a6a4a });
    person(g, 180, 92, 0xf6f3d8);
    if (i.active) g.circle(20, 16, 7).fill({ color: RED, alpha: 0.5 + 0.5 * Math.sin(t * 4) });
  },
  // 產線貼標：摻假越多，換上招牌貼紙的箱子越多
  food(g, i, t) {
    floor(g, 0x2a2418, 0x4a4030);
    g.rect(0, 74, W, 10).fill(0x555c68);
    for (let k = 0; k < 8; k++) {
      const x = (k * 44 + t * 30) % (W + 40) - 20;
      const fake = k % 8 < [0, 2, 5][i.mode]!;
      g.rect(x, 56, 26, 18).fill(fake ? 0x8a6a50 : 0xd8c08a);
      if (x > 160) g.rect(x + 5, 61, 16, 8).fill(fake ? GOLD : 0x78b887);
    }
    g.rect(150, 26, 20, 26).fill(0x8a93a3);
    g.rect(154, 52, 12, 8 + Math.max(0, Math.sin(t * 8)) * 6).fill(0x5a6270);
    person(g, 134, 104, 0xf6f3d8);
  },
  // 旅館走廊：關著的門透出燈光，把柄是一張張照片
  hotel(g, i, t) {
    floor(g, 0x2a1a22, 0x5a2a30);
    for (let k = 0; k < 4; k++) {
      const x = 30 + k * 72;
      g.rect(x, 28, 34, 54).fill(0x6a4a30);
      g.circle(x + 28, 56, 2).fill(GOLD);
      if (i.mode && Math.sin(t * 0.7 + k * 2) > 0) g.rect(x, 80, 34, 2).fill(0xffe9a3);
    }
    if (i.mode) {
      const x = (t * 26) % (W + 60) - 30;
      person(g, x, 102, 0x32384a);
      person(g, x - 16, 102, 0x9a2a5a);
    }
    for (let k = 0; k < i.stock; k++) {
      g.rect(8 + k * 17, 6, 13, 16).fill(0xf6f3d8);
      g.rect(10 + k * 17, 8, 9, 9).fill(0x32384a);
    }
  },
  // 路線圖：三條虛線，押的那條插旗，列車跑向它
  rail(g, i, t) {
    floor(g, 0x102030, 0x1c3028);
    const ends = [
      [250, 18],
      [290, 62],
      [236, 100],
    ];
    g.moveTo(10, 62).lineTo(110, 62).stroke({ width: 4, color: 0x8a93a3 });
    ends.forEach(([x, y], k) => {
      const on = i.active && i.pick === k;
      for (let d = 0; d < 1; d += 0.08) g.circle(110 + (x! - 110) * d, 62 + (y! - 62) * d, on ? 2.5 : 1.5).fill(on ? GOLD : 0x5a6a80);
      g.circle(x!, y!, 5).fill(0xf6f3d8);
      if (on) {
        g.rect(x! + 6, y! - 18, 2, 18).fill(0xc8ced8);
        g.rect(x! + 8, y! - 18, 14 + Math.sin(t * 4) * 2, 9).fill(RED);
      }
    });
    g.roundRect((t * 30) % 90 + 4, 55, 26, 12, 4).fill(0x6fb6e8);
    if (i.inside) g.circle(130, 24, 8 + Math.sin(t * 3)).stroke({ width: 2, color: GOLD });
  },
  // 電廠：隱患越多，鏽斑與火花越多
  energy(g, i, t) {
    floor(g, 0x131a2c, 0x2c3038);
    for (const x of [40, 120]) {
      g.poly([x, 82, x + 10, 30, x + 40, 30, x + 50, 82]).fill(0x8a93a3);
      for (let k = 0; k < 4; k++) g.circle(x + 25 + Math.sin(t + k) * 6, 26 - ((t * 9 + k * 8) % 26), 5 + k).fill({ color: 0xc8ced8, alpha: 0.25 });
    }
    for (let k = 0; k < Math.ceil(i.meter * 24); k++) {
      const x = 44 + ((k * 37) % 120);
      const y = 36 + ((k * 23) % 42);
      g.circle(x, y, 2.5).fill(0xb05a28);
      if (k % 5 === 0 && Math.sin(t * 9 + k) > 0.8) g.circle(x, y, 6).fill(GOLD);
    }
    g.rect(220, 40, 70, 42).fill(0x39404f);
    for (let k = 0; k < 4; k++) g.rect(228 + k * 15, 50, 8, 8).fill(i.meter > k / 4 + 0.1 ? RED : 0x6fd08c);
    person(g, i.mode ? 212 : 100 + Math.sin(t) * 60, 104, 0xe0b36a);
    if (i.mode) g.rect(216, 92, 10, 8).fill(0xf6f3d8);
  },
  // 工地：派遣工排隊進場；假承攬時換上別家背心
  staffing(g, i, t) {
    floor(g, 0x1a2436, 0x5a4a38);
    for (let k = 0; k < 5; k++) g.rect(200 + k * 20, 26, 4, 56).fill(0x8a93a3);
    for (const y of [40, 62]) g.rect(196, y, 100, 4).fill(0x8a93a3);
    for (let k = 0; k < 7; k++) {
      const x = (k * 30 + t * 18) % 190;
      person(g, x, 100, i.mode ? 0x55555f : 0x32506b);
      g.rect(x - 3, 81, 7, 3).fill(GOLD);
      if (i.mode && x > 110) g.rect(x - 3, 92, 7, 6).fill(0xd8905a);
    }
    g.rect(108, 40, 3, 60).fill(0xc8ced8);
    for (let k = 0; k < i.mode * 3; k++) coin(g, 130 + k * 12, 20 + Math.sin(t * 4 + k) * 3);
  },
};

export class SpecialScene {
  private app!: Application;
  private world = new Container();
  private g = new Graphics();
  private input: SceneInput | null = null;
  private t = 0;
  private destroyed = false;
  private ro: ResizeObserver | null = null;

  static async create(host: HTMLElement): Promise<SpecialScene> {
    const s = new SpecialScene();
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

  setInput(i: SceneInput): void {
    this.input = i;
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
    if (this.destroyed || !this.input) return;
    this.t += dt;
    this.g.clear();
    DRAW[this.input.kind](this.g, this.input, this.t);
  }
}
