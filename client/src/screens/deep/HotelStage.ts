// 飯店的動態場景（Pixi，剖面圖）：客房一間間亮燈、大廳辦入住與退房、溫泉蒸氣、廚房煙囪、季節與天氣、事件的視覺反應。
// 沿用設施地圖的做法（facilityscene.ts）：整數倍放大、ResizeObserver、進到事業頁才載入 Pixi。
import "pixi.js/unsafe-eval";
import { Application, Container, Graphics } from "pixi.js";
import { makeRng } from "../../stage/crowd";
import { lifeBegin, lifeEnd, retireApp } from "../../ui/pixiLife";
import {
  BATHDOOR,
  COUNTER_X,
  EVENT_COLOR,
  GROUND,
  HotelCrowd,
  KITCHEN,
  LOBBY,
  POOL,
  B_W,
  B_X,
  FLOOR_H,
  H,
  W,
  EX,
  EY,
  cellAt,
  daylight,
  layoutRooms,
  roomStatus,
  type Layout,
  type RoomCell,
  type StageInput,
} from "./HotelStage.sim";
import type { RoomId } from "../../../../shared/src/game/deep/hotelData";
import { drawEntryMall } from "./entryMall";
import { placeWorld, type Cam } from "../../ui/camera";

const ROOM_ACCENT: Record<RoomId, number> = { single: 0x9aa3b8, twin: 0x6fa8dc, tatami: 0xb5a36a, wayo: 0xe07fa0, bathview: 0x52b788, open_air: 0x2ec4b6, hanare: 0xf0a030, suite: 0xd4af37 };
const mix = (a: number, b: number, t: number): number => {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return (Math.round(ar + (br - ar) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t);
};

const TECH_COLOR: Record<string, number> = { pms: 0x8fb8ff, rms: 0x7fe0a0, selfin: 0xffd66b, multi: 0xff8fb0, web: 0x66d9e8, eco: 0x6fbf73, iot: 0xff9f5a, barrier: 0xb89cff, haccp: 0xffffff, solar: 0xf0b429, roomiot: 0xa0c4ff, app: 0xe05fa2 };

export class HotelStage {
  private app!: Application;
  private world = new Container();
  private cam: Cam | null = null;

  setCamera(c: Cam | null): void {
    this.cam = c;
    this.fit();
  }
  private g = new Graphics();
  private crowd = new HotelCrowd();
  private input: StageInput | null = null;
  private layout: Layout = layoutRooms({});
  private layoutKey = "";
  private minute = 15 * 60;
  private t = 0;
  private destroyed = false;
  private ro: ResizeObserver | null = null;
  private stars: { x: number; y: number }[];
  private townItems: { kind: "house" | "pine" | "lamp"; x: number; w: number; h: number; lit: boolean }[] = [];

  private constructor(private host: HTMLElement) {
    const r = makeRng(77);
    for (let x = -EX; x < W + EX; ) {
      if (x > -8 && x < 354) {
        x += 8;
        continue;
      }
      const k = r();
      if (k < 0.45) {
        const w = 16 + Math.floor(r() * 16);
        this.townItems.push({ kind: "house", x, w, h: 18 + Math.floor(r() * 14), lit: r() < 0.7 });
        x += w + 6 + Math.floor(r() * 10);
      } else if (k < 0.8) {
        this.townItems.push({ kind: "pine", x, w: 8, h: Math.floor(r() * 16), lit: false });
        x += 12 + Math.floor(r() * 8);
      } else {
        this.townItems.push({ kind: "lamp", x, w: 2, h: 18, lit: true });
        x += 14;
      }
    }
    this.stars = Array.from({ length: 36 }, () => ({ x: -EX + r() * (W + 2 * EX), y: -EY * 0.7 + r() * (90 + EY * 0.7) }));
  }

  static async create(host: HTMLElement): Promise<HotelStage> {
    const s = new HotelStage(host);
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
    app.ticker.add((t) => s.tick(t.deltaMS / 1000));
    return s;
  }

  setInput(inp: StageInput): void {
    const resync = !this.input || Math.abs(inp.minute - this.minute) > 3 || inp.day !== this.input.day;
    this.input = inp;
    if (resync) this.minute = inp.minute;
    const key = JSON.stringify(inp.rooms);
    if (key !== this.layoutKey) {
      this.layoutKey = key;
      this.layout = layoutRooms(inp.rooms);
    }
  }

  /** 螢幕座標 → 房間（點房間看房型卡） */
  cellAtClient(cx: number, cy: number): RoomCell | null {
    const rect = this.app.canvas.getBoundingClientRect();
    const sc = this.world.scale.x || 1;
    const x = (cx - rect.left - this.world.position.x) / sc;
    const y = (cy - rect.top - this.world.position.y) / sc;
    return cellAt(this.layout, x, y);
  }

  destroy(): void {
    this.destroyed = true;
    this.ro?.disconnect();
    if (this.app) {
      retireApp(this.app, true, { children: true });
    }
  }

  private fit(): void {
    if (!this.app) return;
    const sw = this.app.screen.width;
    const sh = this.app.screen.height;
    // 全景：只框住建築到庭園（上面留一點天空），房子才不會小小一棟
    const top = Math.max(0, GROUND - 36 - this.layout.floors * FLOOR_H - 44);
    placeWorld(this.world, sw, sh, W, H, this.cam ?? { id: "all", label: "", x: 0, y: top, w: W, h: H - top });
  }

  private tick(dt: number): void {
    const inp = this.input;
    if (!inp || !this.app) return;
    dt = Math.min(dt, 0.1);
    this.t += dt;
    this.minute = (this.minute + (dt * 6) / 60) % 1440; // 和遊戲同速：TIME_SCALE=6，真實 1 秒＝0.1 遊戲分鐘
    const live = { ...inp, minute: this.minute };
    this.fit();
    this.crowd.update(dt, live, this.layout);
    this.draw(live);
  }

  // ───────── 繪製 ─────────
  private draw(inp: StageInput): void {
    const g = this.g;
    g.clear();
    const day = daylight(inp.minute);
    this.sky(g, inp, day);
    this.ground(g, inp, day);
    this.estateBack(g, inp, day);
    this.railBack(g, inp, day);
    drawEntryMall(g, inp.entry, { x: 306, bottom: POOL.y, night: day < 0.5, t: this.t });
    this.building(g, inp, day);
    this.pool(g, inp, day);
    this.actors(g, inp);
    this.windows(g, inp, day);
    this.techFx(g, inp);
    this.weather(g, inp);
    this.eventFx(g, inp);
  }

  /** 已建置的科技：左下角一排設備牌（建一項亮一塊），太陽熱給湯另外在屋頂放集熱板 */
  private techFx(g: Graphics, inp: StageInput): void {
    // 集團連動：右下角一面一面的旗子；未回覆差評：屋頂左邊冒紅色對話框
    for (let i = 0; i < (inp.links ?? 0); i++) {
      g.rect(300 - i * 13, GROUND + 5, 1, 12).fill(0xdfe3ee);
      g.rect(301 - i * 13, GROUND + 5 + Math.round(Math.sin(this.t * 3 + i)), 8, 5).fill(0x4f8fe0);
    }
    // 跨集團委託：左下角金色旗
    for (let i = 0; i < (inp.deals ?? 0); i++) {
      g.rect(8 + i * 13, GROUND + 5, 1, 12).fill(0xdfe3ee);
      g.rect(9 + i * 13, GROUND + 5 + Math.round(Math.sin(this.t * 3 + i)), 8, 5).fill(0xffd166);
    }
    for (let i = 0; i < Math.min(5, inp.bad ?? 0); i++) {
      const y = GROUND - 52 - this.layout.floors * FLOOR_H - Math.round(Math.sin(this.t * 2 + i) * 2);
      g.roundRect(40 + i * 14, y, 11, 8, 2).fill(0xe05a5a);
      g.rect(45 + i * 14, y + 2, 1, 3).fill(0xffffff);
      g.rect(45 + i * 14, y + 6, 1, 1).fill(0xffffff);
    }
    const tech = inp.tech ?? [];
    tech.forEach((id, i) => {
      const x = 6 + i * 9;
      g.rect(x, GROUND + 6, 7, 7).fill(0x2b3350);
      g.rect(x + 1, GROUND + 7, 5, 5).fill({ color: TECH_COLOR[id] ?? 0xdfe3ee, alpha: 0.75 + 0.25 * Math.sin(this.t * 2 + i) });
    });
    if (tech.includes("solar")) {
      const topY = GROUND - 36 - this.layout.floors * FLOOR_H;
      for (let i = 0; i < 4; i++) {
        g.rect(112 + i * 16, topY - 7, 13, 5).fill(0x2f5e9e);
        g.rect(112 + i * 16, topY - 5, 13, 1).fill(0xbfe3f5);
      }
    }
  }

  /** 同縣有同集團不動產大樓時的遠景：山腰上亮燈的辦公大樓（最多 5 棟） */
  private estateBack(g: Graphics, inp: StageInput, day: number): void {
    const n = Math.min(5, inp.estateTowers ?? 0);
    for (let k = 0; k < n; k++) {
      const x = 8 + k * 17;
      const h = 34 + ((k * 13) % 22);
      const y = GROUND - 70 - h;
      g.rect(x, y, 13, h + 40).fill(mix(0x252b4a, 0x8f9bb8, day));
      g.rect(x, y, 13, 2).fill(mix(0x3a4268, 0xc4cde0, day));
      for (let r = 0; r * 6 + 5 < h; r++)
        for (let c = 0; c < 3; c++) {
          const lit = (k * 7 + r * 5 + c * 3 + Math.floor(this.t / 3)) % 5 < 3;
          g.rect(x + 2 + c * 4, y + 5 + r * 6, 2, 3).fill(day < 0.5 ? (lit ? 0xffe3a0 : 0x1a1f38) : 0x56759c);
        }
    }
  }

  /** 旅客套票的遠景：山腳下的鐵道與一列電車（和同縣私鐵合作時才有） */
  private railBack(g: Graphics, inp: StageInput, day: number): void {
    const n = inp.pkgStations ?? 0;
    if (n <= 0) return;
    const y = GROUND - 74; // 山腰的高架線，在小飯店的屋頂上方
    g.rect(-EX, y + 6, W + 2 * EX, 1).fill(mix(0x20243a, 0x6a728e, day));
    for (let x = -EX; x < W + EX; x += 6) g.rect(x, y + 7, 2, 1).fill(mix(0x20243a, 0x4a4e5c, day));
    const len = 12 * Math.min(4, 1 + n);
    const x0 = ((this.t * 26) % (W + len + 60)) - len - 20; // 約 16 秒一班，穿過畫面（被主建築擋住的那段看不到）
    for (let k = 0; k < Math.min(4, 1 + n); k++) {
      const px = x0 + k * 12;
      g.rect(px, y, 11, 6).fill(mix(0x2c3150, 0xe4e6ee, day));
      g.rect(px, y + 4, 11, 1).fill(0xe05fa2);
      for (let i = 0; i < 3; i++) g.rect(px + 1 + i * 3, y + 1, 2, 2).fill(day < 0.5 ? 0xffe3a0 : 0x6f8fb8);
    }
  }

  private sky(g: Graphics, inp: StageInput, day: number): void {
    const top = mix(0x0b1030, 0x6fb4e8, day);
    const bot = mix(0x1a1f45, 0xcfe8f5, day);
    const dusk = day > 0.05 && day < 0.65 ? 0.35 : 0;
    g.rect(-EX, -EY, W + 2 * EX, EY + 1).fill(top);
    const bands = 8;
    for (let i = 0; i < bands; i++) g.rect(-EX, (i * GROUND) / bands, W + 2 * EX, GROUND / bands + 1).fill(mix(mix(top, bot, i / (bands - 1)), 0xf09060, dusk * (i / bands)));
    if (day < 0.5) for (const s of this.stars) g.rect(s.x, s.y, 1, 1).fill({ color: 0xffffff, alpha: (0.5 - day) * 1.6 * (0.6 + 0.4 * Math.sin(this.t * 2 + s.x)) });
    // 太陽／月亮
    const h = inp.minute / 60;
    const prog = ((h - 6) / 14) % 1;
    const sx = 30 + Math.max(0, Math.min(1, prog)) * (W - 60);
    const sy = 50 - Math.sin(Math.max(0, Math.min(1, prog)) * Math.PI) * 34;
    if (h >= 6 && h < 20) g.circle(sx, sy, 7).fill({ color: 0xffe28a, alpha: 0.95 });
    else g.circle(300, 24, 6).fill({ color: 0xe8ecff, alpha: 0.9 }).circle(302, 22, 5).fill({ color: mix(0x0b1030, 0x1a1f45, 0.5), alpha: 1 });
    for (let k = 0; k < 6; k++) {
      const x = ((this.t * (2 + (k % 3)) + k * 131) % (W + 2 * EX)) - EX;
      const y = GROUND - 150 + (k % 3) * 22;
      const c = { color: mix(0x39406a, 0xffffff, day), alpha: 0.75 };
      g.roundRect(x, y, 36, 8, 4).fill(c).roundRect(x + 8, y - 5, 18, 8, 4).fill(c);
    }
    // 遠山（冬天頂上有雪）
    const winter = inp.month === 12 || inp.month <= 2;
    const mt = mix(0x1d2a44, 0x4b7a6a, day);
    for (const o of [-3 * W, -2 * W, -W, 0, W, 2 * W]) {
      if (o + W < -EX || o > W + EX) continue;
      g.poly([0, GROUND - 30, 40, GROUND - 78, 82, GROUND - 40, 130, GROUND - 92, 190, GROUND - 44, 250, GROUND - 84, 310, GROUND - 42, 360, GROUND - 70, 360, GROUND, 0, GROUND].map((n, i) => (i % 2 === 0 ? n + o : n))).fill(mt);
    }
    if (winter) for (const o of [-W, 0, W]) for (const [x, y] of [[40, GROUND - 78], [130, GROUND - 92], [250, GROUND - 84], [360, GROUND - 70]] as const) g.poly([x + o - 9, y + 12, x + o, y, x + o + 9, y + 12]).fill({ color: 0xffffff, alpha: 0.9 });
    if (inp.month === 10 || inp.month === 11) for (const o of [-W, 0, W]) g.poly([0, GROUND - 14, 60, GROUND - 40, 120, GROUND - 18, 200, GROUND - 36, 260, GROUND - 16, 360, GROUND - 34, 360, GROUND, 0, GROUND].map((n, i) => (i % 2 === 0 ? n + o : n))).fill({ color: 0xc8541e, alpha: 0.5 });
    if (inp.month === 3 || inp.month === 4) for (const o of [-W, 0, W]) g.poly([0, GROUND - 14, 60, GROUND - 38, 120, GROUND - 18, 200, GROUND - 34, 260, GROUND - 16, 360, GROUND - 32, 360, GROUND, 0, GROUND].map((n, i) => (i % 2 === 0 ? n + o : n))).fill({ color: 0xf2a6c0, alpha: 0.45 });
  }

  private ground(g: Graphics, inp: StageInput, day: number): void {
    const winter = (inp.month === 12 || inp.month <= 2) && inp.temp <= 4;
    g.rect(-EX, GROUND, W + 2 * EX, H - GROUND + EY).fill(mix(0x10261a, winter ? 0xe8eef5 : 0x4a8a4a, Math.max(0.25, day)));
    g.rect(-EX, GROUND, W + 2 * EX, 2).fill(mix(0x201a14, 0x8b6f4a, Math.max(0.3, day)));
    if (winter) g.rect(-EX, GROUND - 1, W + 2 * EX, 2).fill({ color: 0xffffff, alpha: 0.8 });
    this.town(g, inp, day, winter);
  }

  /** 溫泉街：旅館兩側的小房子、松樹與路燈（畫面比旅館寬時填滿左右，夜裡窗戶亮燈） */
  private town(g: Graphics, inp: StageInput, day: number, winter: boolean): void {
    const wall = mix(0x2a2438, 0xd9c9a6, 0.3 + 0.7 * day);
    const roof = mix(0x151a2c, winter ? 0xdfe6ee : 0x5a4a52, 0.4 + 0.6 * day);
    const pine = mix(0x0c1d14, winter ? 0xcfe0d6 : 0x2e6b3a, 0.35 + 0.65 * day);
    for (const t of this.townItems) {
      if (t.x > -EX - 20 && t.x < W + EX + 20) {
        if (t.kind === "house") {
          g.rect(t.x, GROUND - t.h, t.w, t.h).fill(wall);
          g.poly([t.x - 3, GROUND - t.h, t.x + t.w / 2, GROUND - t.h - 9, t.x + t.w + 3, GROUND - t.h]).fill(roof);
          const lit = day < 0.6 && t.lit;
          g.rect(t.x + 3, GROUND - t.h + 5, 5, 5).fill(lit ? 0xffd66b : mix(0x1a1f38, 0x58627f, day));
          if (t.w > 22) g.rect(t.x + t.w - 8, GROUND - t.h + 5, 5, 5).fill(lit ? 0xffd66b : mix(0x1a1f38, 0x58627f, day));
          if (lit) g.rect(t.x + 2, GROUND - t.h + 4, 7, 7).fill({ color: 0xffd66b, alpha: 0.18 });
        } else if (t.kind === "pine") {
          g.rect(t.x + 2, GROUND - 6, 2, 6).fill(0x4a3220);
          for (let i = 0; i < 3; i++) g.poly([t.x - 4 + i * 1.5, GROUND - 5 - i * 7, t.x + 3, GROUND - 14 - i * 7 - t.h / 8, t.x + 10 - i * 1.5, GROUND - 5 - i * 7]).fill(pine);
        } else {
          g.rect(t.x, GROUND - 18, 1, 18).fill(0x3a3f4f);
          g.rect(t.x - 1, GROUND - 20, 3, 3).fill(day < 0.7 ? 0xffe9a8 : 0x8a8f9e);
          if (day < 0.7) g.circle(t.x + 0.5, GROUND - 18, 9).fill({ color: 0xffe9a8, alpha: 0.14 * (1 - day) });
        }
      }
    }
    void inp;
  }

  private building(g: Graphics, inp: StageInput, day: number): void {
    const L = this.layout;
    const wall = mix(0x232842, 0xe9dec2, 0.35 + 0.65 * day);
    const topY = GROUND - 36 - L.floors * FLOOR_H;
    // 一樓與各樓層外牆
    g.rect(B_X, topY, B_W, GROUND - topY).fill(wall);
    for (let f = 0; f < L.floors; f++) g.rect(B_X, GROUND - 36 - (f + 1) * FLOOR_H, B_W, 1).fill(mix(0x1c2236, 0x8b7355, day));
    // 屋頂（瓦）與招牌
    const roof = mix(0x151a2c, 0x3c4a63, 0.4 + 0.6 * day);
    g.poly([B_X - 6, topY, B_X + 14, topY - 12, B_X + B_W - 14, topY - 12, B_X + B_W + 6, topY]).fill(roof);
    g.rect(B_X - 6, topY, B_W + 12, 2).fill(mix(0x0e1220, 0x2a3348, day));
    g.rect(B_X + B_W / 2 - 9, topY - 11, 18, 9).fill(0xb3261e);
    g.rect(B_X + B_W / 2 - 3, topY - 9, 6, 5).fill(0xffe9a8);
    // 一樓：大廳、廚房、浴場入口
    const gy = GROUND - 36;
    g.rect(LOBBY.x0, gy + 2, LOBBY.x1 - LOBBY.x0, 34).fill(mix(0x2a2438, 0xf2e4c0, 0.5 + 0.5 * day));
    g.rect(LOBBY.x0, GROUND - 3, LOBBY.x1 - LOBBY.x0, 3).fill(0x8b5a2b);
    g.rect(COUNTER_X - 8, GROUND - 14, 24, 11).fill(0x6b4423); // 櫃台
    g.rect(COUNTER_X - 8, GROUND - 15, 24, 2).fill(0xc9a46a);
    g.rect(COUNTER_X + 14, GROUND - 24, 4, 10).fill(0x3d6b3a); // 盆栽
    g.rect(LOBBY.x0 + 4, gy + 6, 3, 28).fill(0x6b4423);
    g.rect(KITCHEN.x0, gy + 2, KITCHEN.x1 - KITCHEN.x0, 34).fill(mix(0x2b2a30, 0xd8d2c0, 0.5 + 0.5 * day));
    g.rect(KITCHEN.x0 + 4, GROUND - 14, 20, 11).fill(0x9aa3b8);
    g.rect(KITCHEN.x0 + 26, topY - 14, 6, 14).fill(0x5a4a40); // 煙囪
    g.rect(BATHDOOR.x0, gy + 2, BATHDOOR.x1 - BATHDOOR.x0, 34).fill(mix(0x20283a, 0xc9d8e0, 0.4 + 0.6 * day));
    const hasMain = inp.baths.main > 0;
    g.rect(BATHDOOR.x0 + 24, gy + 8, 30, 28).fill(hasMain ? 0x254a8a : 0x4a4e5c); // 暖簾
    if (hasMain) {
      g.rect(BATHDOOR.x0 + 24, gy + 8, 30, 3).fill(0xe9efff);
      g.rect(BATHDOOR.x0 + 36, gy + 11, 6, 14).fill({ color: 0xe9efff, alpha: 0.85 });
    }
    if (inp.baths.sauna > 0) g.rect(BATHDOOR.x0 + 62, gy + 14, 20, 22).fill(0x8a5a2b);
    // 樓層間的出簷、欄杆、直柱
    for (let f = 0; f < L.floors; f++) {
      const y = GROUND - 36 - f * FLOOR_H;
      g.rect(B_X - 4, y - 2, B_W + 8, 3).fill(roof);
      g.rect(B_X - 4, y + 1, B_W + 8, 1).fill({ color: 0x000000, alpha: 0.25 });
      for (let x = B_X + 2; x < B_X + B_W - 2; x += 6) g.rect(x, y - 6, 1, 4).fill({ color: 0x6b4423, alpha: 0.8 });
      g.rect(B_X, y - 7, B_W, 1).fill(0x6b4423);
    }
    for (const x of [B_X, B_X + B_W - 3, KITCHEN.x0 - 2, BATHDOOR.x0 - 2]) g.rect(x, topY, 3, GROUND - topY).fill(0x6b4423);
    // 瓦紋與屋簷下的提燈
    for (let x = B_X + 8; x < B_X + B_W - 8; x += 8) g.rect(x, topY - 11, 1, 10).fill({ color: 0x000000, alpha: 0.25 });
    for (let x = B_X + 14, k = 0; x < B_X + B_W - 8; x += 26, k++) {
      const sway = Math.round(Math.sin(this.t * 2 + k));
      g.rect(x + 2 + sway, gy + 2, 1, 3).fill(0x2a2018);
      g.roundRect(x + sway, gy + 5, 6, 8, 2).fill(0xd9483b);
      g.rect(x + sway + 1, gy + 8, 4, 1).fill(0xffe9a8);
      if (day < 0.7) g.circle(x + 3 + sway, gy + 9, 8).fill({ color: 0xff9a5a, alpha: 0.18 * (1 - day) });
    }
    // 門前石板路與矮灌木
    for (let x = B_X; x < B_X + B_W; x += 14) g.roundRect(x, GROUND + 14 + ((x / 14) % 2) * 3, 11, 6, 2).fill(mix(0x2a2d36, 0xbdb6a6, 0.3 + 0.7 * day));
    for (let x = -EX; x < W + EX; x += 23) {
      g.circle(x, GROUND + 27, 6).fill(mix(0x10261a, 0x3f7a34, 0.3 + 0.7 * day));
      g.circle(x + 6, GROUND + 29, 4).fill(mix(0x10261a, 0x5a9a44, 0.3 + 0.7 * day));
    }
    // 暗部（夜）
    if (day < 1) g.rect(B_X - 6, topY - 12, B_W + 12, GROUND - topY + 12).fill({ color: 0x050816, alpha: (1 - day) * 0.38 });
    // 大廳的燈
    if (day < 0.8) g.circle(COUNTER_X + 4, gy + 10, 12).fill({ color: 0xffe9a8, alpha: 0.22 * (1 - day) });
    if (inp.shut) {
      g.rect(B_X - 6, topY - 12, B_W + 12, GROUND - topY + 12).fill({ color: 0x050816, alpha: 0.5 });
      this.tape(g, LOBBY.x0, GROUND - 22, LOBBY.x1 - LOBBY.x0);
      g.rect(COUNTER_X - 12, GROUND - 40, 32, 12).fill(0xb3261e);
    }
  }

  private tape(g: Graphics, x: number, y: number, w: number): void {
    g.rect(x, y, w, 6).fill(0xffc857);
    for (let xx = x; xx < x + w; xx += 8) g.poly([xx, y, xx + 4, y, xx + 8, y + 6, xx + 4, y + 6]).fill(0x1c2236);
  }

  private windows(g: Graphics, inp: StageInput, day: number): void {
    for (const c of this.layout.cells) {
      const st = roomStatus(c, inp);
      const lit = st === "occupied" || st === "leaving";
      const base = st === "closed" ? 0x14172a : mix(0x1a1f38, 0x58627f, day);
      g.rect(c.x, c.y, c.w, c.h).fill(0x141829);
      if (lit) {
        g.rect(c.x + 1, c.y + 1, c.w - 2, c.h - 2).fill(st === "leaving" ? 0xffb06a : 0xffd66b);
        if (day < 0.8) g.rect(c.x - 1, c.y - 1, c.w + 2, c.h + 2).fill({ color: 0xffd66b, alpha: 0.16 * (1 - day) });
        // 窗邊的人影
        if (c.w >= 9) g.rect(c.x + c.w / 2 - 1, c.y + c.h - 6, 2, 5).fill({ color: 0x5a3b1c, alpha: 0.75 });
      } else if (st === "reserved") {
        g.rect(c.x + 1, c.y + 1, c.w - 2, c.h - 2).fill(mix(base, 0x3f6fe0, 0.85));
        g.rect(c.x + c.w / 2 - 1, c.y + 2, 2, 2).fill(0xe9efff);
      } else g.rect(c.x + 1, c.y + 1, c.w - 2, c.h - 2).fill(base);
      g.rect(c.x + 1, c.y + c.h - 1, c.w - 2, 1).fill(ROOM_ACCENT[c.type]);
      // 設備狀態差：窗上有污漬
      if (inp.cond < 55 && (c.slot + c.floor) % 2 === 0) g.rect(c.x + 1, c.y + 1, c.w - 2, 2).fill({ color: 0x6b5a3a, alpha: 0.5 });
      if (inp.shut) g.rect(c.x, c.y, c.w, c.h).fill({ color: 0x050816, alpha: 0.35 });
    }
  }

  private pool(g: Graphics, inp: StageInput, day: number): void {
    const open = inp.baths.open > 0;
    // 庭園與石燈
    g.rect(B_X + B_W + 4, GROUND - 14, 6, 14).fill(0x7c6b55);
    g.rect(B_X + B_W + 2, GROUND - 17, 10, 4).fill(0x8a7a64);
    if (day < 0.7) g.circle(B_X + B_W + 7, GROUND - 12, 8).fill({ color: 0xffd66b, alpha: 0.2 });
    if (!open) {
      g.rect(POOL.x, POOL.y, POOL.w, POOL.h).fill(mix(0x2a2218, 0x7a6a4a, day));
      g.rect(POOL.x, POOL.y, POOL.w, 2).fill(0x5d5140);
      return;
    }
    // 岩組與湯面
    g.rect(POOL.x - 3, POOL.y - 2, POOL.w + 6, POOL.h + 4).fill(0x6e6a64);
    for (let x = POOL.x - 3; x < POOL.x + POOL.w + 3; x += 9) g.rect(x, POOL.y - 4 + ((x / 9) % 2) * 2, 7, 4).fill(0x84807a);
    const water = inp.water < 60 ? 0x7a8a5a : 0x4fb8c8;
    g.rect(POOL.x, POOL.y, POOL.w, POOL.h).fill(mix(0x153a4a, water, 0.45 + 0.55 * Math.max(0.3, day)));
    for (let i = 0; i < 7; i++) g.rect(POOL.x + 4 + i * 11 + Math.sin(this.t * 1.5 + i) * 2, POOL.y + 3 + (i % 2) * 5, 6, 1).fill({ color: 0xffffff, alpha: 0.28 });
    if (inp.baths.foot > 0) g.rect(POOL.x + POOL.w + 4, POOL.y + 7, 8, 7).fill(0x4fb8c8);
    if (inp.closeBath) {
      this.tape(g, POOL.x - 6, POOL.y - 8, POOL.w + 12);
      g.rect(POOL.x, POOL.y, POOL.w, POOL.h).fill({ color: 0x050816, alpha: 0.45 });
    }
  }

  private actors(g: Graphics, inp: StageInput): void {
    const list = [...this.crowd.agents].sort((a, b) => a.y - b.y);
    for (const a of list) {
      const x = Math.round(a.x + (a.shake > 0 ? Math.sin(this.t * 22) * 1.2 : 0));
      const y = Math.round(a.y);
      const sit = a.role === "bather" && a.path.length === 0;
      if (sit) {
        g.rect(x - 1.5, y - 3, 3, 3).fill(0xf3c9a5);
        g.rect(x - 2, y - 1, 4, 1).fill({ color: 0xffffff, alpha: 0.6 });
        continue;
      }
      g.rect(x - 1.5, y - 5, 3, 3).fill(0xf3c9a5);
      g.rect(x - 1.5, y - 2, 3, 4).fill(a.color);
      const step = Math.floor(this.t * 6 + a.id) % 2;
      g.rect(x - 1.5, y + 2, 1, 2 - (step ? 1 : 0)).fill(0x232842);
      g.rect(x + 0.5, y + 2, 1, 2 - (step ? 0 : 1)).fill(0x232842);
      if (a.luggage) g.rect(x + (a.face === 1 ? -4 : 2), y, 3, 3).fill(0x8a5a2b);
      if (a.role === "tray") g.rect(x - 3, y - 4, 6, 1).fill(0xe9d8a6);
    }
    void inp;
  }

  private weather(g: Graphics, inp: StageInput): void {
    for (const p of this.crowd.parts) {
      const fade = Math.min(1, (p.max - p.life) / 1.2);
      if (p.kind === "rain") g.rect(p.x, p.y, 1, 4).fill({ color: p.color, alpha: 0.7 });
      else if (p.kind === "snow") g.rect(p.x, p.y, p.size, p.size).fill({ color: p.color, alpha: 0.9 * fade });
      else if (p.kind === "leaf" || p.kind === "petal") g.rect(p.x, p.y, p.size + 1, p.size).fill({ color: p.color, alpha: 0.9 * fade });
      else if (p.kind === "cloud") g.ellipse(p.x, p.y, p.size, p.size * 0.4).fill({ color: p.color, alpha: 0.6 });
      else g.circle(p.x, p.y, p.size).fill({ color: p.color, alpha: 0.32 * (1 - p.life / p.max) });
    }
    if (inp.weather === "storm") g.rect(-EX, 0, W + 2 * EX, GROUND).fill({ color: 0x0b1030, alpha: 0.25 });
  }

  private eventFx(g: Graphics, inp: StageInput): void {
    if (!inp.event) return;
    const col = EVENT_COLOR[inp.event] ?? 0xf0a030;
    const topY = this.layout.roofY - 10;
    const x = B_X + B_W / 2;
    const pulse = 0.75 + 0.25 * Math.sin(this.t * 5);
    g.rect(x - 9, topY - 22, 18, 17).fill({ color: col, alpha: pulse });
    g.rect(x - 9, topY - 22, 18, 1).fill({ color: 0xffffff, alpha: 0.6 });
    g.poly([x - 3, topY - 5, x + 3, topY - 5, x, topY - 1]).fill({ color: col, alpha: pulse });
    g.rect(x - 1, topY - 19, 2, 8).fill(0xffffff);
    g.rect(x - 1, topY - 9, 2, 2).fill(0xffffff);
    // 食安：廚房冒綠氣；レジオネラ：浴場紫霧
    if (inp.event === "food_poison") g.circle(KITCHEN.x0 + 20, GROUND - 20 + Math.sin(this.t * 3) * 2, 9).fill({ color: 0x8bc34a, alpha: 0.2 });
    if (inp.event === "legionella") g.circle(POOL.x + POOL.w / 2, POOL.y - 4, 22).fill({ color: 0xa468d8, alpha: 0.18 });
  }
}
