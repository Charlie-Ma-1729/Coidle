// 私鐵的動態場景（Pixi）：一條沿線的剖面圖——區間一段段鋪出去、施工中的區段有吊車與進度、車站亮燈、月台上排隊的乘客、
// 列車來回跑、早晚尖峰人潮、雨與颱風（停駛）、平交道事件閃燈、站前商場的導流光。沿用飯店場景的做法（整數倍放大、ResizeObserver）。
import "pixi.js/unsafe-eval";
import { Application, Container, Graphics } from "pixi.js";
import { makeRng } from "../../stage/crowd";
import { lifeBegin, lifeEnd, retireApp } from "../../ui/pixiLife";
import { gateLights, H, LINE_Y, SLOTS, W, X0, X1, boundaryX, daylight, nextFreeBoundary, platformCrowd, slotsToDraw, stationBoundaries, trainPos, trainSpeed, trainsOnScreen, type StageInput } from "./RailStage.sim";

const mix = (a: number, b: number, t: number): number => {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return (Math.round(ar + (br - ar) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t);
};
const TRAIN_COLORS = [0xe05a47, 0x4f9dde, 0x5bb581, 0xe0a640, 0xa77bd6, 0x4fc7c0];

export class RailStage {
  private app!: Application;
  private world = new Container();
  private g = new Graphics();
  private input: StageInput | null = null;
  private minute = 8 * 60;
  private t = 0;
  private destroyed = false;
  private ro: ResizeObserver | null = null;
  private skyline: { x: number; w: number; h: number; lit: number }[] = [];
  private rain: { x: number; y: number; v: number }[] = [];
  private people: { st: number; off: number; ph: number }[] = [];

  private constructor(private host: HTMLElement) {
    const r = makeRng(4242);
    for (let x = 0; x < W; ) {
      const w = 10 + Math.floor(r() * 16);
      this.skyline.push({ x, w, h: 14 + Math.floor(r() * 34), lit: Math.floor(r() * 1000) });
      x += w + 2;
    }
    for (let i = 0; i < 70; i++) this.rain.push({ x: r() * W, y: r() * H, v: 90 + r() * 70 });
    for (let i = 0; i < 40; i++) this.people.push({ st: i, off: r(), ph: r() * 6 });
  }

  static async create(host: HTMLElement): Promise<RailStage> {
    const s = new RailStage(host);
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
    this.minute = (this.minute + dt * 6) % 1440; // 1 秒＝6 遊戲分（場景用，加快一點才看得到日夜）
    this.draw(this.input);
  }

  private draw(inp: StageInput): void {
    const g = this.g;
    g.clear();
    const light = daylight(this.minute);
    const stormy = inp.weather === "storm";
    const rainy = inp.weather === "rain" || stormy;
    const dim = stormy ? 0.55 : rainy ? 0.75 : 1;
    const sky = mix(0x0b1030, 0x7fb6e6, light * dim);
    g.rect(0, 0, W, H).fill(sky);
    // 星星與月亮
    if (light < 0.4 && !rainy) for (let i = 0; i < 28; i++) g.rect((i * 53) % W, (i * 29) % 70, 1, 1).fill(0xffffff, 0.8 - light);
    if (light < 0.3) g.circle(300, 24, 8).fill(0xf4efd0, 0.9);
    else if (light > 0.6) g.circle(60, 22, 7).fill(0xfff2b0, stormy ? 0.2 : 0.9);
    // 遠景
    g.rect(0, 84, W, 30).fill(mix(0x1a2540, 0x8fa6c0, light * dim));
    // 天際線：越多車站，沿線的樓越高、越亮（開發）
    const dev = Math.min(1, inp.stations / 6);
    for (const b of this.skyline) {
      const h = Math.round(b.h * (0.6 + 0.6 * dev));
      g.rect(b.x, LINE_Y - 6 - h, b.w, h).fill(mix(0x141b30, 0x6f7f99, light * dim));
      for (let wy = LINE_Y - 4 - h; wy < LINE_Y - 12; wy += 5)
        for (let wx = b.x + 2; wx < b.x + b.w - 2; wx += 4) {
          const on = (b.lit + wx * 7 + wy * 13) % 5 < 2 + (light < 0.5 ? 2 : 0);
          if (on) g.rect(wx, wy, 2, 2).fill(light < 0.5 ? 0xffd66b : 0xc8d6ec, light < 0.5 ? 0.9 : 0.35);
        }
    }
    // 地面與路基
    g.rect(0, LINE_Y + 8, W, H - LINE_Y - 8).fill(mix(0x182030, 0x5b7a4a, light * dim));
    g.rect(0, LINE_Y + 6, W, 3).fill(mix(0x2a2f3a, 0x8a8f99, light * dim));

    const draw = slotsToDraw(inp);
    const buildingTracks = inp.building.filter((b) => b.asset === "tracks");
    // 軌道：通車的實線、施工的虛線＋吊車、未建的淡線
    for (let i = 0; i < SLOTS; i++) {
      const x0 = boundaryX(i);
      const x1 = boundaryX(i + 1);
      if (i < inp.tracks) {
        g.rect(x0, LINE_Y + 3, x1 - x0, 1).fill(0xc9ced8);
        g.rect(x0, LINE_Y + 5, x1 - x0, 1).fill(0xc9ced8);
        for (let sx = x0; sx < x1; sx += 3) g.rect(sx, LINE_Y + 6, 1, 2).fill(0x6b5a45);
      } else if (i < draw) {
        const prog = buildingTracks[i - inp.tracks]?.progress ?? 0;
        for (let sx = x0; sx < x1; sx += 4) g.rect(sx, LINE_Y + 4, 2, 1).fill(0xe8c14a, 0.9);
        g.rect(x0, LINE_Y + 10, (x1 - x0) * prog, 2).fill(0x4fd1c5); // 進度條
        const cx = x0 + (x1 - x0) / 2;
        g.rect(cx - 1, LINE_Y - 22, 2, 25).fill(0xe8c14a);
        g.rect(cx - 1, LINE_Y - 22, 16, 2).fill(0xe8c14a);
        const sway = Math.sin(this.t * 2 + i) * 2;
        g.rect(cx + 14 + sway, LINE_Y - 20, 1, 8).fill(0xcccccc);
        g.rect(cx + 12 + sway, LINE_Y - 12, 5, 3).fill(0xe07a3a);
      } else {
        for (let sx = x0; sx < x1; sx += 6) g.rect(sx, LINE_Y + 4, 2, 1).fill(0x55607a, 0.35);
      }
    }
    // 車站：通車的亮燈月台、施工中的車站是鷹架
    const bounds = stationBoundaries(inp.tracks, inp.stations);
    const buildingStations = inp.building.filter((b) => b.asset === "stations");
    const sites: { x: number; built: boolean; prog: number }[] = bounds.map((b) => ({ x: boundaryX(b), built: true, prog: 1 }));
    const taken = [...bounds];
    for (const b of buildingStations) {
      const at = nextFreeBoundary(Math.max(inp.tracks, draw), inp.stations, taken);
      taken.push(at);
      sites.push({ x: boundaryX(at), built: false, prog: b.progress });
    }
    const nightLit = light < 0.5;
    sites.forEach((s, idx) => {
      if (s.built) {
        g.rect(s.x - 10, LINE_Y - 2, 20, 4).fill(0x9aa3b2);
        g.rect(s.x - 11, LINE_Y - 12, 22, 3).fill(0xc2483b);
        g.rect(s.x - 9, LINE_Y - 9, 1, 7).fill(0x6c7587);
        g.rect(s.x + 8, LINE_Y - 9, 1, 7).fill(0x6c7587);
        g.rect(s.x - 4, LINE_Y - 20, 8, 5).fill(nightLit ? 0xffe9a3 : 0xe9edf3);
        if (idx === 0 && inp.contract > 0) {
          // 站前商場：導流契約的光暈
          g.rect(s.x - 26, LINE_Y - 22, 14, 22).fill(mix(0x2b3550, 0xb88fd6, 0.6));
          for (let k = 0; k < 3; k++) g.rect(s.x - 24, LINE_Y - 19 + k * 6, 10, 3).fill(nightLit ? 0xffd66b : 0xdfe7f5);
          g.circle(s.x - 19, LINE_Y - 24, 3 + Math.sin(this.t * 3) * 1).fill(0xffd66b, 0.35 + 0.15 * inp.contract);
        }
      } else {
        g.rect(s.x - 8, LINE_Y - 14, 1, 16).fill(0xe8c14a);
        g.rect(s.x + 7, LINE_Y - 14, 1, 16).fill(0xe8c14a);
        g.rect(s.x - 8, LINE_Y - 14, 16, 1).fill(0xe8c14a);
        g.rect(s.x - 8, LINE_Y + 12, 16 * s.prog, 2).fill(0x4fd1c5);
      }
    });
    // 交通卡：每座車站的閘門，持卡乘客刷卡時綠燈閃一下；第一座車站旁多一個發卡櫃台（藍色小亭）
    const lights = gateLights(inp.cardCounters ?? 0, inp.cardShare ?? 0);
    if (lights > 0) {
      bounds.forEach((b, si) => {
        const gx = boundaryX(b) + 12;
        g.rect(gx, LINE_Y - 8, 3, 8).fill(0x5b6a86);
        g.rect(gx - 1, LINE_Y - 10, 5, 3).fill(0x2a3550);
        for (let k = 0; k < lights; k++) {
          const flash = Math.sin(this.t * (3 + k) + si * 1.7 + k * 2.1) > 0.35;
          g.rect(gx, LINE_Y - 9 + k * 0, 1, 1).fill(0x2a3550);
          g.circle(gx + 1.5, LINE_Y - 9, 1 + (flash ? 1 : 0)).fill(flash ? 0x5bff9a : 0x2f6b4a, flash ? 1 : 0.7);
        }
      });
      if (bounds.length > 0) {
        const cx = boundaryX(bounds[0]!) - 24;
        g.rect(cx, LINE_Y - 14, 9, 14).fill(0x2f6fd0);
        g.rect(cx + 1, LINE_Y - 12, 7, 4).fill(nightLit ? 0xffe9a3 : 0xdfe9ff);
        g.rect(cx + 2, LINE_Y - 6, 5, 2).fill(0x9fd0ff);
      }
    }
    // 月台上的乘客
    const crowd = platformCrowd(inp.riders, bounds.length, this.minute);
    for (let si = 0; si < bounds.length; si++) {
      const sx = boundaryX(bounds[si]!);
      for (let k = 0; k < crowd; k++) {
        const p = this.people[(si * 5 + k) % this.people.length]!;
        const px = sx - 8 + ((p.off * 16 + Math.sin(this.t * 0.8 + p.ph) * 1.2 + 16) % 16);
        g.rect(px, LINE_Y - 7, 2, 4).fill(mix(0x6a7fb5, 0xe0b36a, p.off));
        g.rect(px, LINE_Y - 9, 2, 2).fill(0xf0d5b5);
      }
    }
    // 列車
    if (inp.tracks > 0 && bounds.length >= 2) {
      const n = trainsOnScreen(inp.trains);
      const lineEnd = boundaryX(Math.max(...bounds));
      const lineStart = boundaryX(Math.min(...bounds));
      const sp = inp.suspended ? 0 : trainSpeed(inp.service);
      for (let i = 0; i < n; i++) {
        const { u, dir } = trainPos(i, n, inp.suspended ? 0 : this.t, sp);
        const len = 22;
        const x = lineStart + (lineEnd - lineStart - len) * (inp.suspended ? i / Math.max(1, n) : u);
        const col = TRAIN_COLORS[i % TRAIN_COLORS.length]!;
        const y = LINE_Y - 8 + (i % 2) * 0; // 上下行共用一條線，簡化
        g.rect(x, y, len, 8).fill(col);
        g.rect(x, y + 6, len, 2).fill(mix(col, 0x000000, 0.4));
        for (let w = 0; w < 5; w++) g.rect(x + 2 + w * 4, y + 2, 3, 3).fill(nightLit ? 0xffe9a3 : 0xcfe3f6);
        if (i < (inp.adCars ?? 0)) {
          // 廣告電車（車廂看板）：車身包成廣告色塊
          const ad = [0xff6b9d, 0xffb84d, 0x6bd6ff, 0xb48cff][i % 4]!;
          g.rect(x, y + 1, len, 5).fill(ad);
          for (let w = 0; w < 5; w++) g.rect(x + 2 + w * 4, y + 2, 3, 3).fill(nightLit ? 0xffe9a3 : 0xcfe3f6);
          g.rect(x + 1, y, len - 2, 1).fill(0xffffff, 0.7);
        }
        g.rect(dir > 0 ? x + len - 2 : x, y + 3, 2, 2).fill(0xfff6b0); // 前燈
        if (nightLit) g.rect(dir > 0 ? x + len : x - 5, y + 3, 5, 2).fill(0xfff6b0, 0.25);
      }
    }
    // 平交道閃燈（有待處理的事件）
    if (inp.event) {
      const bx = boundaryX(Math.max(1, Math.floor(draw / 2) || 1)) - 6;
      g.rect(bx, LINE_Y - 20, 1, 22).fill(0xffffff);
      const on = Math.floor(this.t * 3) % 2 === 0;
      g.circle(bx - 2, LINE_Y - 18, 2).fill(on ? 0xff3b3b : 0x4a1a1a);
      g.circle(bx + 3, LINE_Y - 18, 2).fill(on ? 0x4a1a1a : 0xff3b3b);
    }
    // 雨
    if (rainy) {
      const n = stormy ? this.rain.length : Math.floor(this.rain.length * 0.5);
      for (let i = 0; i < n; i++) {
        const r = this.rain[i]!;
        r.y += (r.v * (stormy ? 1.6 : 1)) * (1 / 60);
        r.x -= stormy ? 1.2 : 0.3;
        if (r.y > H) {
          r.y = -4;
          r.x = (r.x + W) % W;
        }
        g.rect(r.x, r.y, 1, stormy ? 5 : 3).fill(0xb7cbe8, 0.55);
      }
    }
    // 停駛牌
    if (inp.suspended) {
      g.rect(W / 2 - 22, 8, 44, 12).fill(0x7a1c1c);
      g.rect(W / 2 - 20, 10, 40, 8).fill(0xd94b4b);
    }
    // 旅客套票：月台旁的套票旗（和同縣飯店合作）
    if ((inp.pkgHotels ?? 0) > 0 && bounds.length > 0) {
      const sx = boundaryX(bounds[0]!);
      g.rect(sx + 10, LINE_Y - 24, 1, 16).fill(0xcfd6e6);
      g.rect(sx + 11, LINE_Y - 24, 14, 8).fill(0xe05fa2);
      g.rect(sx + 13, LINE_Y - 22, 10, 1).fill(0xffffff, 0.85);
      g.rect(sx + 13, LINE_Y - 20, 6, 1).fill(0xffffff, 0.85);
      g.rect(sx + 21, LINE_Y - 20, 2, 2).fill(0xffe9a3);
    }
    // 沿線大樓（不動產反向連動）：車站之間蓋起的住宅（暖色）／商辦（青綠），夜裡亮窗、屋頂有航空障礙燈
    const est = Math.min(8, inp.estBuildings ?? 0);
    if (est > 0 && bounds.length >= 2) {
      const lo = Math.min(...bounds);
      const hi = Math.max(...bounds);
      for (let k = 0; k < est; k++) {
        const bx = boundaryX(lo + ((hi - lo) * (k + 0.5)) / est) - 6;
        const h = 18 + ((k * 7) % 3) * 7;
        const office = k % 2 === 1;
        const top = LINE_Y - 27 - h;
        g.rect(bx - 1, top - 1, 14, h + 1).fill(0xffffff, 0.8);
        g.rect(bx, top, 12, h).fill(office ? 0x2fa3b8 : 0xe0954f);
        g.rect(bx + 9, top, 3, h).fill(0x000000, 0.18);
        for (let wy = 0; wy < Math.floor((h - 4) / 4); wy++) for (let wx = 0; wx < 2; wx++) g.rect(bx + 2 + wx * 5, top + 3 + wy * 4, 3, 2).fill(nightLit || (wy + wx + k) % 3 !== 0 ? 0xfff2b8 : 0xdbe8f7);
        if (Math.floor(this.t * 1.5 + k) % 2 === 0) g.circle(bx + 6, top - 3, 1.5).fill(0xff4d4d);
      }
    }
    // 運行密度燈：班次 1–3 顆
    for (let k = 0; k < 3; k++) g.rect(8 + k * 5, 8, 3, 3).fill(k < inp.service ? 0x4fd1c5 : 0x2a3a4a);
    void X0;
    void X1;
  }
}
