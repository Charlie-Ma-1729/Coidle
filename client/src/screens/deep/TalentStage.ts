// 藝人經紀的動態場景（Pixi）：三個區——練習室（鏡牆、窗光、上課的人對著鏡子練）、舞台（聚光燈、LED 牆、粉絲人潮揮螢光棒）、
// 錄音室（玻璃隔間、ON AIR 紅燈、VU 表跳動），底下是休息室（沙發、休養的人冒 z、倒下的人有紅十字）。
// 每位藝人頭上有體力條與士氣小圖示；粉絲數換算成人潮大小。沿用不動產場景的做法（整數倍放大、ResizeObserver、retireApp）。
import { drawEntryMall } from "./entryMall";
import "pixi.js/unsafe-eval";
import { Application, Container, Graphics, Text } from "pixi.js";
import { makeRng } from "../../stage/crowd";
import { lifeBegin, lifeEnd, retireApp } from "../../ui/pixiLife";
import { H, W, crowdSize, daylight, spotOf, type ArtistView, type StageInput, STREET_H, POSTER_H, sceneHeight } from "./TalentStage.sim";
import { placeWorld, type Cam } from "../../ui/camera";

const mix = (a: number, b: number, t: number): number => {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return (Math.round(ar + (br - ar) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t);
};
const SHIRT = [0xe0577b, 0x4f9dde, 0xe0b44a, 0x6fbf73, 0xb99be0, 0xef8a3d];
const HAIR = [0x2a1d1a, 0x5a3a22, 0xc9a24a, 0x7a3b8f, 0x1d3a5a, 0xb53f4a];
const STICK = [0xff4f8b, 0x4fd8ff, 0xffe14f, 0x8bff4f, 0xc08bff, 0xffffff];
const NEON = [0xff4f8b, 0x4fd8ff, 0xffe14f];
const TROUPE_COL = [0xff6fa8, 0x4fc3ff, 0xffd84f, 0x8bff6f];
const DESK = [0xe0577b, 0x4f9dde, 0xe0b44a, 0x6fbf73, 0xb99be0];

export class TalentStage {
  private app!: Application;
  private world = new Container();
  private cam: Cam | null = null;

  setCamera(c: Cam | null): void {
    this.cam = c;
    this.fit();
  }
  private g = new Graphics();
  /** 海報牆下的文字（首發中／上架座數） */
  private labels: Text[] = [];
  private input: StageInput | null = null;
  private minute = 12 * 60;
  private t = 0;
  private destroyed = false;
  private ro: ResizeObserver | null = null;
  private notes: { x: number; y: number; v: number; life: number }[] = [];
  private noteTimer = 0;
  private fans: { ph: number; col: number; sk: number }[] = [];
  private rng = makeRng(7741);

  private constructor(private host: HTMLElement) {
    const r = makeRng(4417);
    for (let i = 0; i < 80; i++) this.fans.push({ ph: r() * 6.28, col: Math.floor(r() * STICK.length), sk: Math.floor(r() * 3) });
  }

  static async create(host: HTMLElement): Promise<TalentStage> {
    const s = new TalentStage(host);
    const app = new Application();
    lifeBegin();
    try {
      await app.init({ background: 0x120d22, resizeTo: host, antialias: false, resolution: Math.min(window.devicePixelRatio || 1, 2), autoDensity: true, roundPixels: true });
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
    this.fit();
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
    const h = sceneHeight(this.input?.entry, this.input?.posters?.length);
    placeWorld(this.world, sw, sh, W, h, this.cam);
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
    const t = this.t;
    const light = daylight(this.minute);
    const onStage = inp.artists.filter((a) => a.pose === "live");
    const recording = inp.artists.filter((a) => a.pose === "record");
    g.rect(0, 0, W, H).fill(0x151030);
    // 頂部霓虹燈帶
    for (let i = 0; i < 45; i++) {
      const on = (i + Math.floor(t * 6)) % 5 < 2;
      g.rect(4 + i * 8, 4, 4, 2).fill(on ? NEON[i % 3]! : 0x3a2f5c);
    }

    // ───── 練習室
    g.rect(4, 14, 108, 106).fill(0x2a2347);
    g.rect(8, 18, 70, 66).fill(mix(0x34305a, 0x6f77a6, 0.45)); // 鏡牆
    g.rect(8, 18, 70, 66).stroke({ width: 1, color: 0x8f93c4, alpha: 0.7 });
    for (let k = 0; k < 4; k++) g.rect(14 + k * 18 + ((t * 14) % 18) * 0.2, 18, 2, 66).fill(0xffffff, 0.06); // 鏡面反光
    g.rect(84, 20, 24, 26).fill(mix(0x0c1030, 0x8fd0f2, light)); // 窗
    g.rect(84, 20, 24, 26).stroke({ width: 1, color: 0x8f93c4 });
    g.rect(95, 20, 1, 26).fill(0x8f93c4);
    g.rect(8, 82, 100, 2).fill(0x8a6a4a); // 把杆
    g.rect(4, 98, 108, 22).fill(0x5b4330); // 木地板
    for (let x = 4; x < 112; x += 12) g.rect(x, 98, 1, 22).fill(0x3d2c1f, 0.7);
    for (let i = 0; i < Math.max(1, inp.rooms); i++) g.rect(10 + i * 11, 22, 8, 3).fill(0xe0b44a, 0.85); // 練習室數量的小燈牌

    // ───── 舞台
    g.rect(118, 14, 132, 82).fill(0x0f0a24);
    for (let k = 0; k < 22; k++) {
      // LED 牆：跳動的等化器
      const lvl = onStage.length ? 0.3 + 0.7 * Math.abs(Math.sin(t * 4 + k * 0.9)) : 0.08 + 0.08 * Math.abs(Math.sin(t * 1.3 + k));
      const h = Math.round(lvl * 40);
      g.rect(124 + k * 5.6, 58 - h, 4, h).fill(mix(0x4fd8ff, 0xff4f8b, k / 22), 0.9);
    }
    g.rect(118, 10, 132, 3).fill(0x4a4470); // 燈架
    const beams = onStage.length
      ? onStage.map((a) => ({ x: spotOf("stage", a.slot).x, hot: true }))
      : [
          { x: 150 + 50 * (0.5 + 0.5 * Math.sin(t * 1.4)), hot: false },
          { x: 220 - 50 * (0.5 + 0.5 * Math.sin(t * 1.1)), hot: false },
        ];
    for (const b of beams) {
      g.poly([b.x - 3, 13, b.x + 3, 13, b.x + 16, 88, b.x - 16, 88]).fill({ color: 0xfff4c8, alpha: b.hot ? 0.2 : 0.07 });
      g.rect(b.x - 3, 11, 6, 3).fill(b.hot ? 0xfff4c8 : 0x8a84b0);
    }
    g.rect(118, 78, 132, 14).fill(0x3b2f68); // 舞台地板
    g.rect(118, 78, 132, 2).fill({ color: 0xff4f8b, alpha: 0.8 });
    g.rect(118, 92, 132, 2).fill(0x1a1238);

    // 領域特色佈景：舞台劇紅布幕、模特兒伸展台與閃光燈、主持人新聞桌、搞笑藝人的笑聲泡泡
    const has = (area: string): boolean => onStage.some((a) => a.area === area);
    if (has("stage")) {
      for (const [cx, dir] of [[118, 1], [250, -1]] as const) {
        for (let k = 0; k < 6; k++) g.rect(cx + dir * k * 2 - (dir < 0 ? 2 : 0), 14, 2, 64 - k * 3).fill(k % 2 ? 0x8a1f35 : 0xb12a47);
      }
      g.rect(118, 12, 132, 3).fill(0xb12a47);
    }
    if (has("model")) {
      g.rect(172, 78, 28, 14).fill(0xf2eef8); // 伸展台
      g.rect(172, 78, 28, 1).fill(0xff4f8b);
      const fl = Math.floor(t * 9) % 7;
      for (let k = 0; k < 3; k++) if ((fl + k) % 7 === 0) g.rect(130 + ((k * 37 + fl * 13) % 112), 104 + (k % 2) * 8, 3, 3).fill(0xffffff);
    }
    if (has("host")) {
      g.rect(168, 76, 36, 9).fill(0x2c4a7a); // 新聞桌
      g.rect(168, 76, 36, 1).fill(0x9fd0ff);
      g.rect(180, 79, 12, 3).fill({ color: 0xffffff, alpha: 0.8 + 0.2 * Math.sin(t * 4) });
    }
    if (has("comedian")) {
      const ph = (t * 1.3) % 3;
      if (ph < 1.6) {
        g.rect(196, 36 - ph * 2, 18, 8).fill(0xfff4c8);
        for (let k = 0; k < 3; k++) g.rect(199 + k * 5, 39 - ph * 2 + (Math.floor(t * 8 + k) % 2), 3, 2).fill(0xe0577b);
      }
    }

    // 人潮
    const n = crowdSize(inp.fans, onStage.length > 0);
    for (let i = 0; i < n; i++) {
      const f = this.fans[i % this.fans.length]!;
      const row = Math.floor(i / 16);
      const x = 124 + (i % 16) * 7.6 + (row % 2) * 3.6;
      const y = 106 + row * 9 + (onStage.length ? Math.sin(t * 5 + f.ph) * 1.4 : 0);
      g.rect(x - 2, y, 4, 4).fill(0x241c3d);
      g.rect(x - 1, y - 3, 3, 3).fill([0xf0d5b5, 0xe3bf98, 0xcda27a][f.sk]!);
      if (onStage.length) {
        const sway = Math.sin(t * 3 + f.ph) * 2;
        const on = Math.sin(t * 7 + f.ph * 3) > -0.5;
        g.rect(x + sway, y - 8, 1, 5).fill({ color: STICK[f.col]!, alpha: on ? 0.95 : 0.35 });
      }
    }
    if (n === 0) for (let i = 0; i < 6; i++) g.rect(130 + i * 18, 112, 4, 4).fill({ color: 0x241c3d, alpha: 0.6 }); // 空場：椅子的影子

    // ───── 錄音室
    g.rect(256, 14, 100, 106).fill(0x1f1a3a);
    g.rect(258, 36, 96, 62).fill(0x2c2a52); // 玻璃隔間
    g.rect(258, 36, 96, 62).stroke({ width: 1, color: 0x7fd6ff, alpha: 0.6 });
    g.rect(262, 40, 3, 56).fill({ color: 0xffffff, alpha: 0.08 });
    g.rect(258, 98, 96, 18).fill(0x2a2447); // 控制台
    g.rect(262, 102, 88, 10).fill(0x141028);
    const vuOn = recording.length > 0;
    for (let k = 0; k < 12; k++) {
      const lvl = vuOn ? 0.2 + 0.8 * Math.abs(Math.sin(t * 6 + k * 1.3)) : 0.05;
      const h = Math.max(1, Math.round(lvl * 8));
      g.rect(266 + k * 7, 110 - h, 4, h).fill(lvl > 0.8 ? 0xe05a47 : lvl > 0.55 ? 0xe0b44a : 0x6fbf73);
    }
    const lamp = vuOn ? 0.55 + 0.45 * Math.abs(Math.sin(t * 3)) : 0.15;
    g.rect(290, 18, 40, 12).fill(0x2a0d14);
    g.rect(292, 20, 36, 8).fill({ color: 0xff3b3b, alpha: lamp });
    if (vuOn) g.rect(286, 16, 48, 16).fill({ color: 0xff3b3b, alpha: 0.12 });
    for (let i = 0; i < Math.max(0, inp.studios); i++) g.rect(262 + i * 7, 22, 5, 3).fill({ color: 0x7fd6ff, alpha: 0.8 });
    // 麥克風架
    g.rect(300, 56, 1, 34).fill(0x9a95c0);
    g.rect(297, 54, 7, 5).fill(0xcfd3ee);
    if (inp.studios <= 0) {
      // 沒有錄音室：鐵捲門拉下
      g.rect(256, 14, 100, 106).fill(0x2b2b36);
      for (let y = 18; y < 118; y += 7) g.rect(258, y, 96, 2).fill(0x41414f);
      g.rect(298, 108, 16, 4).fill(0x8a8a9a);
    }

    // ───── 休息室與櫃台
    g.rect(4, 124, 108, 42).fill(0x23203f);
    g.rect(6, 148, 90, 12).fill(0x6a3c7a); // 沙發
    g.rect(6, 142, 90, 7).fill(0x7d4a8f);
    g.rect(98, 134, 10, 26).fill(0x3a6a52); // 盆栽
    g.rect(100, 128, 6, 8).fill(0x5bb581);
    g.rect(252, 124, 104, 42).fill(0x1c1836);
    g.rect(262, 138, 84, 8).fill(0x4a4470);
    g.rect(262, 146, 84, 12).fill(0x2f2956);
    for (let i = 0; i < 5; i++) g.rect(268 + i * 16, 140, 10, 5).fill({ color: DESK[i]!, alpha: 0.8 }); // 排班板

    // 音符
    this.noteTimer -= dt;
    if (onStage.length && this.noteTimer <= 0) {
      this.noteTimer = 0.35;
      const a = onStage[Math.floor(this.rng() * onStage.length)]!;
      const p = spotOf("stage", a.slot);
      this.notes.push({ x: p.x + (this.rng() - 0.5) * 8, y: p.y - 14, v: 14 + this.rng() * 10, life: 1 });
    }
    this.notes = this.notes.filter((o) => {
      o.y -= o.v * dt;
      o.x += Math.sin(t * 4 + o.y) * 0.3;
      o.life -= dt * 0.6;
      if (o.life <= 0) return false;
      g.rect(o.x, o.y, 1, 4).fill({ color: 0xffe14f, alpha: o.life });
      g.rect(o.x - 1, o.y + 3, 2, 2).fill({ color: 0xffe14f, alpha: o.life });
      return true;
    });

    // 外部邀約：右上角的信件（待回覆的邀約數，閃動）、電視台攝影機來拍（舞台左側，紅色 REC 燈）
    for (let i = 0; i < Math.min(5, inp.offers); i++) {
      const bx = 330 - i * 9;
      const on = (Math.floor(t * 2) + i) % 4 !== 0;
      g.rect(bx, 7, 7, 5).fill(on ? 0xfff4c8 : 0xcfc08a);
      g.poly([bx, 7, bx + 7, 7, bx + 3.5, 10]).fill({ color: 0xe05a47, alpha: 0.85 });
    }
    if (inp.artists.some((a) => a.ext && a.pose !== "hurt")) {
      g.rect(121, 76, 9, 6).fill(0x2b2745); // 攝影機機身
      g.rect(130, 77, 3, 4).fill(0x6b7090); // 鏡頭
      g.rect(124, 82, 1, 8).fill(0x6b7090); // 腳架
      g.rect(121, 90, 7, 1).fill(0x6b7090);
      g.rect(122, 74, 3, 2).fill(Math.floor(t * 2) % 2 === 0 ? 0xff3b3b : 0x6a1d1d); // REC 燈
    }

    // 場地演出：商場活動場地的聚光燈打在演出者身上（光錐＋閃動的燈點）
    for (const a of inp.artists) {
      if (a.special !== "venue" || a.pose === "hurt") continue;
      const p = spotOf(a.zone, a.slot);
      g.poly([p.x - 2, 4, p.x + 3, 4, p.x + 16, p.y + 14, p.x - 15, p.y + 14]).fill({ color: 0xfff2a8, alpha: 0.13 + 0.05 * Math.sin(t * 5) });
      g.rect(p.x - 3, 2, 7, 3).fill(0x2b2745);
      g.rect(p.x - 1, 4, 3, 1).fill(Math.floor(t * 4) % 2 === 0 ? 0xffe14f : 0xb59a2a);
    }
    // 自製電影：拍攝中＝場記板（左上，開合拍板）；上映中＝海報看板（發光邊框）
    if (inp.film === "shooting") {
      const clap = Math.floor(t * 1.5) % 2 === 0;
      g.rect(12, 20, 22, 14).fill(0x1d1b2e);
      g.rect(12, 20, 22, 2).fill(0xffffff);
      for (let i = 0; i < 4; i++) g.rect(13 + i * 6, 20, 3, 2).fill(0x1d1b2e);
      g.rect(12, clap ? 16 : 18, 22, 3).fill(0x2b2745);
      for (let i = 0; i < 4; i++) g.rect(14 + i * 6, clap ? 16 : 18, 3, 3).fill(0xffffff);
      g.rect(15, 25, 14, 1).fill(0x8a90b8);
      g.rect(15, 28, 9, 1).fill(0x8a90b8);
    } else if (inp.film === "showing") {
      const glow = 0.5 + 0.5 * Math.sin(t * 3);
      g.rect(10, 8, 26, 34).fill({ color: 0xffe14f, alpha: 0.25 + 0.25 * glow });
      g.rect(12, 10, 22, 30).fill(0x1d1b2e);
      g.rect(14, 12, 18, 16).fill(0x6a4dbf);
      g.poly([14, 28, 23, 18, 32, 28]).fill(0xe05a47);
      g.circle(27, 17, 3).fill(0xffe14f);
      g.rect(15, 31, 16, 2).fill(0xffffff);
      g.rect(15, 35, 10, 2).fill(0x8a90b8);
    }

    // 周邊攤與夾娃娃機（有團體在授權周邊時才出現）
    const merch = inp.troupes.filter((x) => x.merch);
    if (merch.length) this.drawMerch(g, t, merch.length);

    // 藝人
    for (const a of inp.artists) this.drawArtist(g, a, t);
    this.drawLinks(g, inp, t);

    if (inp.entry?.length) this.drawStreet(g, inp, t, light);
    if (inp.posters?.length) this.drawPosters(g, inp.posters, sceneHeight(inp.entry), t);
    for (let i = inp.posters?.length ?? 0; i < this.labels.length; i++) this.labels[i]!.visible = false;

    // 事件閃燈
    if (inp.event) {
      const on = Math.floor(t * 3) % 2 === 0;
      g.rect(0, 0, W, 2).fill(on ? 0xff4f4f : 0x6a1d1d);
      g.rect(0, H - 2, W, 2).fill(on ? 0xff4f4f : 0x6a1d1d);
    }
    // 空事務所：舞台上預留的人影
    if (inp.artists.length === 0) for (let i = 0; i < 3; i++) g.rect(150 + i * 28, 70 + Math.sin(t * 2 + i) * 2, 4, 6).fill({ color: 0xffffff, alpha: 0.08 });
  }

  private drawArtist(g: Graphics, a: ArtistView, t: number): void {
    const p = spotOf(a.zone, a.slot);
    let x = p.x;
    let y = p.y;
    const shirt = a.troupe >= 0 ? TROUPE_COL[a.troupe % TROUPE_COL.length]! : SHIRT[a.tint]!;
    const sync = a.troupe >= 0 ? a.troupe * 3 : a.slot;
    const hair = HAIR[(a.tint + 2) % HAIR.length]!;
    if (a.pose === "idle") x += Math.sin(t * 0.8 + a.slot) * 5;
    if (a.pose === "live") y -= Math.abs(Math.sin(t * 7 + sync)) * 2;
    if (a.pose === "lesson") x += Math.sin(t * 3 + a.slot) * 2;
    if (a.pose === "rest" || a.pose === "hurt") {
      // 躺在沙發上
      const sy = 146;
      g.rect(x - 5, sy, 10, 3).fill(shirt);
      g.rect(x - 8, sy - 1, 4, 4).fill(0xf0d5b5);
      g.rect(x - 8, sy - 2, 4, 1).fill(hair);
      if (a.pose === "rest") {
        const zz = (t * 0.8 + a.slot * 0.3) % 1;
        const al = 1 - zz;
        g.rect(x + 2 + zz * 4, sy - 6 - zz * 8, 3, 1).fill({ color: 0xcfd3ee, alpha: al });
        g.rect(x + 3 + zz * 4, sy - 5 - zz * 8, 1, 1).fill({ color: 0xcfd3ee, alpha: al });
        g.rect(x + 2 + zz * 4, sy - 4 - zz * 8, 3, 1).fill({ color: 0xcfd3ee, alpha: al });
      } else {
        g.rect(x - 1, sy - 9, 3, 1).fill(0xff4f4f);
        g.rect(x, sy - 10, 1, 3).fill(0xff4f4f);
      }
      this.bars(g, x - 6, sy - 14, a);
      this.mail(g, x, sy - 22, a, t);
      return;
    }
    // 研修生／預かり：初心者マーク（黃綠雙色）
    if (a.rookie) {
      g.poly([x + 4, y - 4, x + 7, y - 6, x + 7, y, x + 4, y + 2]).fill(0x49b86b);
      g.poly([x + 7, y - 6, x + 10, y - 4, x + 10, y + 2, x + 7, y]).fill(0xf2d64b);
    }
    // 站姿
    g.rect(x - 2, y - 6, 4, 5).fill(shirt);
    g.rect(x - 2, y - 1, 1, 3).fill(0x2b2745);
    g.rect(x + 1, y - 1, 1, 3).fill(0x2b2745);
    g.rect(x - 1, y - 9, 3, 3).fill(0xf0d5b5);
    g.rect(x - 1, y - 10, 3, 1).fill(hair);
    if (a.pose === "live") {
      const up = Math.sin(t * 7 + sync) > 0;
      g.rect(x - 4, y - (up ? 11 : 6), 1, 4).fill(0xf0d5b5);
      g.rect(x + 3, y - 7, 1, 3).fill(0xf0d5b5);
      if (a.area === "singer") g.rect(x + 3, y - 9, 1, 2).fill(0xcfd3ee); // 麥克風
      else if (a.area === "band") {
        g.rect(x - 4, y - 5, 6, 2).fill(0x8a5a2a); // 吉他琴身
        g.rect(x + 1, y - 7, 5, 1).fill(0xcfd3ee); // 琴頸
      } else if (a.area === "comedian") g.rect(x + 3, y - 9, 1, 2).fill(0xe0b44a);
      else if (a.area === "model") g.rect(x - 4, y - 5, 2, 1).fill(0xf0d5b5);
      else if (a.area === "stage") g.rect(x - 3, y - 6, 1, 6).fill(0x8a1f35);
      else if (a.area === "host") g.rect(x + 3, y - 9, 2, 3).fill(0xcfd3ee);
      else if (a.area === "idol") g.rect(x + 3, y - 12, 1, 4).fill(TROUPE_COL[(a.troupe + 4) % TROUPE_COL.length]!); // 螢光棒
    } else if (a.pose === "lesson") {
      const s = Math.sin(t * 6) > 0;
      g.rect(x - 4, y - 6 + (s ? -2 : 1), 1, 3).fill(0xf0d5b5);
      g.rect(x + 3, y - 6 + (s ? 1 : -2), 1, 3).fill(0xf0d5b5);
    } else if (a.pose === "record") {
      g.rect(x - 2, y - 10, 5, 1).fill(0x2b2745); // 耳機
      g.rect(x - 2, y - 9, 1, 2).fill(0x2b2745);
      g.rect(x + 2, y - 9, 1, 2).fill(0x2b2745);
      if (Math.sin(t * 9 + a.slot) > 0) g.rect(x, y - 7, 1, 1).fill(0x8a3a3a); // 嘴
    }
    this.bars(g, x - 4, y - 15, a);
    this.mail(g, x, y - 22, a, t);
  }

  /** 同團成員之間的默契線：越亮默契越高，高默契時中間飄愛心 */
  /** 事務所外的街景：進駐的商場、排隊入場的粉絲、載藝人過去的保母車 */
  private drawStreet(g: Graphics, inp: StageInput, t: number, light: number): void {
    const ground = H + STREET_H - 12;
    g.rect(0, H, W, STREET_H).fill(mix(0x0b1030, 0x8fc3e8, light));
    g.rect(0, H, W, 2).fill(0x4a4470);
    g.rect(0, ground, W, 12).fill(0x3a3f4c);
    for (let x = 0; x < W; x += 22) g.rect(x, ground + 6, 10, 1).fill(0xd8d8e0);
    drawEntryMall(g, inp.entry, { x: 20, bottom: ground, night: light < 0.5, t });
    for (let i = 0; i < 10; i++) {
      const x = 70 + i * 9 + (Math.sin(t * 2 + i) > 0.7 ? -1 : 0);
      g.rect(x, ground - 7, 3, 3).fill(0xf0d5b5);
      g.rect(x, ground - 4, 3, 4).fill(STICK[i % STICK.length]!);
    }
    const vx = W + 20 - ((t * 36) % (W + 80));
    g.rect(vx, ground - 2, 34, 11).fill(0xe8e8f0);
    for (let i = 0; i < 3; i++) g.rect(vx + 6 + i * 8, ground, 6, 4).fill(0x2c4a7a);
    g.circle(vx + 7, ground + 9, 3).fill(0x111318);
    g.circle(vx + 27, ground + 9, 3).fill(0x111318);
  }

  /** 海報牆：首發中＝金框打聚光燈；上架期下面一排燈＝全國上架的商場數 */
  private drawPosters(g: Graphics, posters: NonNullable<StageInput["posters"]>, top: number, t: number): void {
    g.rect(0, top, W, POSTER_H).fill(0x241c3d);
    g.rect(0, top, W, 1).fill(0x4a3f78);
    posters.slice(0, 6).forEach((p, i) => {
      const x = 10 + i * 58;
      const y = top + 4;
      if (p.live) g.poly([x + 16, top, x + 2, y + 32, x + 30, y + 32]).fill({ color: 0xfff2b0, alpha: 0.12 + 0.06 * Math.sin(t * 3) });
      g.rect(x, y, 32, 32).fill(NEON[i % 3]!);
      g.rect(x, y, 32, 32).stroke({ width: p.live ? 2 : 1, color: p.live ? 0xffd45a : 0x9a93c4 });
      g.circle(x + 16, y + 12, 6).fill(0x1a1230); // 人像剪影
      g.rect(x + 8, y + 19, 16, 11).fill(0x1a1230);
      g.rect(x + 4, y + 27, 24, 2).fill(0xffffff, 0.8);
      this.posterLabel(i, p.live ? "首發中" : `上架 ${p.malls} 座`, x + 16, y + 40, p.live ? 0xffd45a : 0x7ef0a8);
      // 一盞燈＝一座上架中的商場（最多畫 16 盞，實際座數看上面的字）
      const lit = Math.min(16, p.malls);
      for (let k = 0; k < lit; k++) {
        const lx = x - 7 + (k % 8) * 6;
        const ly = y + 49 + Math.floor(k / 8) * 7;
        const on = (k + Math.floor(t * 5)) % 6 === 0;
        g.circle(lx + 2.5, ly + 2.5, 4).fill({ color: 0x7ef0a8, alpha: on ? 0.35 : 0.15 });
        g.circle(lx + 2.5, ly + 2.5, 2.5).fill(on ? 0xffffff : 0x7ef0a8);
      }
    });
  }

  private posterLabel(i: number, text: string, x: number, y: number, fill: number): void {
    let l = this.labels[i];
    if (!l) {
      l = new Text({ text, style: { fontFamily: '"Microsoft JhengHei","PingFang TC","Noto Sans TC",sans-serif', fontSize: 8, fontWeight: "bold", fill }, resolution: 4 });
      l.anchor.set(0.5);
      this.labels[i] = l;
      this.world.addChild(l);
    }
    if (l.text !== text) l.text = text;
    l.style.fill = fill;
    l.position.set(x, y);
    l.visible = true;
  }

  private drawLinks(g: Graphics, inp: StageInput, t: number): void {
    inp.troupes.forEach((tr, ti) => {
      const ms = inp.artists.filter((a) => a.troupe === ti && a.pose !== "rest" && a.pose !== "hurt");
      for (let i = 1; i < ms.length; i++) {
        const a = ms[i - 1]!;
        const b = ms[i]!;
        if (a.zone !== b.zone) continue;
        const pa = spotOf(a.zone, a.slot);
        const pb = spotOf(b.zone, b.slot);
        if (Math.abs(pa.y - pb.y) > 8) continue;
        const col = TROUPE_COL[ti % TROUPE_COL.length]!;
        g.rect(Math.min(pa.x, pb.x) + 3, pa.y - 3, Math.abs(pb.x - pa.x) - 6, 1).fill({ color: col, alpha: 0.2 + 0.6 * (tr.chem / 100) });
        if (tr.chem >= 60) {
          const hx = (pa.x + pb.x) / 2;
          const hy = pa.y - 14 - Math.abs(Math.sin(t * 3 + i)) * 2;
          g.rect(hx - 1, hy, 1, 1).fill(0xff6f9f);
          g.rect(hx + 1, hy, 1, 1).fill(0xff6f9f);
          g.rect(hx - 1, hy + 1, 3, 1).fill(0xff6f9f);
          g.rect(hx, hy + 2, 1, 1).fill(0xff6f9f);
        }
      }
    });
  }

  /** 周邊聯名：櫃台上擺滿周邊商品、旁邊一台亮著的夾娃娃機，夾子左右移動 */
  private drawMerch(g: Graphics, t: number, n: number): void {
    for (let i = 0; i < 6; i++) {
      const col = TROUPE_COL[i % Math.max(1, Math.min(n, TROUPE_COL.length))]!;
      g.rect(266 + i * 9, 130, 7, 8).fill(col); // 周邊盒
      g.rect(268 + i * 9, 132, 3, 2).fill({ color: 0xffffff, alpha: 0.7 });
    }
    const blink = Math.floor(t * 3) % 2 === 0;
    g.rect(264, 124, 56, 4).fill(blink ? 0xff6fa8 : 0xb04070); // 招牌燈
    // 夾娃娃機
    g.rect(324, 122, 26, 40).fill(0xe0577b);
    g.rect(327, 126, 20, 20).fill(0x1c2a52);
    g.rect(327, 126, 20, 20).stroke({ width: 1, color: 0x9fe6ff, alpha: 0.8 });
    for (let k = 0; k < 5; k++) g.rect(329 + k * 3.6, 140, 3, 5).fill(TROUPE_COL[k % TROUPE_COL.length]!); // 娃娃
    const cx = 332 + (0.5 + 0.5 * Math.sin(t * 1.4)) * 10;
    const dip = Math.max(0, Math.sin(t * 1.4 - 1)) * 7;
    g.rect(cx, 127, 1, 4 + dip).fill(0xcfd3ee);
    g.rect(cx - 2, 131 + dip, 5, 1).fill(0xcfd3ee);
    g.rect(327, 150, 20, 4).fill(0x2a2447);
    g.rect(329, 156, 4, 2).fill(blink ? 0xffe14f : 0x6a5a2a);
  }

  /** 挖角邀約：頭上飄一封閃爍的信 */
  private mail(g: Graphics, x: number, y: number, a: ArtistView, t: number): void {
    if (!a.poach) return;
    const by = y - Math.abs(Math.sin(t * 4)) * 2;
    g.rect(x - 4, by, 8, 6).fill(0xfff4c8);
    g.rect(x - 4, by, 8, 1).fill(0xe0b44a);
    g.poly([x - 4, by, x + 4, by, x, by + 3]).fill({ color: 0xe05a47, alpha: 0.8 });
  }

  /** 體力條（綠／黃／紅）＋士氣小圖示（愛心／烏雲） */
  private bars(g: Graphics, x: number, y: number, a: ArtistView): void {
    g.rect(x, y, 8, 2).fill({ color: 0x0b0820, alpha: 0.8 });
    g.rect(x, y, Math.max(1, Math.round(8 * a.stamina)), 2).fill(a.stamina > 0.55 ? 0x6fbf73 : a.stamina > 0.25 ? 0xe0b44a : 0xe05a47);
    if (a.morale >= 0.65) {
      g.rect(x + 9, y - 1, 1, 1).fill(0xff6f9f);
      g.rect(x + 11, y - 1, 1, 1).fill(0xff6f9f);
      g.rect(x + 9, y, 3, 1).fill(0xff6f9f);
      g.rect(x + 10, y + 1, 1, 1).fill(0xff6f9f);
    } else if (a.morale < 0.35) {
      g.rect(x + 9, y - 1, 4, 2).fill(0x7a7f95);
      g.rect(x + 10, y + 1, 1, 2).fill(0x6aa0d8);
    }
  }
}
