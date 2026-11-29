// 廣告事業的動態街景（Pixi）：近畿商圈的街頭、商場外牆與商場剖面，每一面看板真的在播廣告。
// 進到事業頁才載入（動態 import）。動畫只是示意，帳目以伺服器為準。純模型在 AdsMap.ts。
import "pixi.js/unsafe-eval";
import { Application, Container, Graphics, Text } from "pixi.js";
import { TIME_SCALE } from "@coidle/shared";
import type { AdsDeep } from "../../../../shared/src/game/deep/adsData";
import { AD_EVENT_BY_ID } from "../../../../shared/src/game/deep/adsData";
import { ANCHORS, Crowd, MAP_H, MAP_W, SPLIT_Y, heatAt, hitSlot, isNight, lookAtScreens, skyColor, slotBitOfMinute, slotNameOfBit, slotViews, type SlotView } from "./AdsMap";

export interface AdsMapData {
  a: AdsDeep;
  assets: Record<string, number>;
  level: number;
  day: number;
  /** 收到狀態那一刻的遊戲分鐘（0–1439） */
  minute: number;
  weather: string;
  weekend: boolean;
  hourly: number[];
  selected?: string;
}

const hsl = (h: number, s: number, l: number): number => {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number): number => {
    const k = (n + h / 30) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return (Math.round(f(0) * 255) << 16) | (Math.round(f(8) * 255) << 8) | Math.round(f(4) * 255);
};

const LABELS: [string, number, number][] = [
  ["街頭巨幕", 22, 14],
  ["入口 LED 牆", 196, 46],
  ["老街拱廊", 470, 50],
  ["停車場入口", 452, 140],
  ["天吊屏", 20, 238],
  ["中庭巨幕", 240, 264],
  ["電扶梯", 20, 291],
  ["導覽牌", 20, 313],
  ["美食街", 20, 342],
  ["互動機", 330, 310],
  ["洗手間", 340, 340],
  ["電梯", 574, 250],
];

export class AdsMapScene {
  private app!: Application;
  private world = new Container();
  private g = new Graphics();
  private clockText!: Text;
  private eventText!: Text;
  private data: AdsMapData | null = null;
  private recvAt = performance.now();
  private crowd = new Crowd(11);
  private t = 0;
  private views: SlotView[] = [];
  private destroyed = false;
  private ro: ResizeObserver | null = null;
  private onSelect: (v: SlotView | null) => void = () => {};
  private stars = Array.from({ length: 40 }, (_, i) => ({ x: (i * 97) % MAP_W, y: (i * 53) % 150, b: 0.4 + ((i * 31) % 10) / 20 }));
  private rain = Array.from({ length: 90 }, (_, i) => ({ x: (i * 71) % MAP_W, y: (i * 37) % SPLIT_Y, s: 160 + ((i * 13) % 80) }));

  private constructor(private host: HTMLElement) {}

  static async create(host: HTMLElement): Promise<AdsMapScene> {
    const s = new AdsMapScene(host);
    const app = new Application();
    await app.init({ background: 0x0a0e1d, resizeTo: host, antialias: false, resolution: Math.min(window.devicePixelRatio || 1, 2), autoDensity: true, roundPixels: true });
    if (s.destroyed) {
      app.destroy(true, { children: true });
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
    s.clockText = new Text({ text: "", style: { fontSize: 11, fill: 0xffffff, fontFamily: "sans-serif" } });
    s.clockText.position.set(MAP_W - 150, 6);
    s.eventText = new Text({ text: "", style: { fontSize: 11, fill: 0xffd166, fontFamily: "sans-serif", fontWeight: "bold" } });
    s.eventText.position.set(200, 6);
    s.world.addChild(s.g);
    for (const [txt, x, y] of LABELS) {
      const l = new Text({ text: txt, style: { fontSize: 8, fill: 0xcfd6ff, fontFamily: "sans-serif" } });
      l.alpha = 0.7;
      l.position.set(x, y);
      s.world.addChild(l);
    }
    s.world.addChild(s.clockText, s.eventText);
    app.stage.addChild(s.world);
    app.stage.eventMode = "static";
    app.stage.hitArea = app.screen;
    app.stage.on("pointertap", (e) => {
      const p = s.world.toLocal(e.global);
      s.onSelect(hitSlot(s.views, p.x, p.y));
    });
    app.ticker.add((tk) => s.tick(tk.deltaMS / 1000));
    s.fit();
    return s;
  }

  setSelectHandler(f: (v: SlotView | null) => void): void {
    this.onSelect = f;
  }

  setData(d: AdsMapData): void {
    if (!this.data) for (let i = 0; i < 100; i++) this.crowd.step(0.25, heatAt(d.hourly, d.minute, d.weather), d.weather === "rain");
    this.data = d;
    this.recvAt = performance.now();
  }

  destroy(): void {
    this.destroyed = true;
    this.ro?.disconnect();
    if (this.app) {
      this.app.ticker.stop();
      this.app.destroy(true, { children: true });
    }
  }

  private fit(): void {
    if (!this.app) return;
    const sw = this.app.screen.width;
    const sh = this.app.screen.height;
    const scale = Math.min(sw / MAP_W, sh / MAP_H);
    this.world.scale.set(scale);
    this.world.position.set(Math.round((sw - MAP_W * scale) / 2), Math.round((sh - MAP_H * scale) / 2));
  }

  private currentMinute(): number {
    if (!this.data) return 12 * 60;
    // 遊戲時間 1 真實秒 = TIME_SCALE 遊戲秒；兩次狀態之間讓時鐘自己往前走一點（最多 30 遊戲分鐘）
    const adv = Math.min(30, ((performance.now() - this.recvAt) / 1000) * (TIME_SCALE / 60));
    return (this.data.minute + adv) % 1440;
  }

  private tick(dt: number): void {
    if (this.destroyed || !this.data) return;
    dt = Math.min(dt, 0.1);
    this.t += dt;
    this.fit();
    const d = this.data;
    const minute = this.currentMinute();
    this.views = slotViews(d.a, d.assets, d.level, d.day, minute);
    const crowdEvent = d.a.event?.id === "crowd";
    const heat = heatAt(d.hourly, minute, d.weather, crowdEvent ? 0.35 : 0);
    this.crowd.step(dt, heat, d.weather === "rain" || d.weather === "storm");
    lookAtScreens(this.crowd.walkers, this.views);
    this.draw(minute, heat);
  }

  private draw(minute: number, heat: number): void {
    const g = this.g;
    const d = this.data!;
    const t = this.t;
    const night = isNight(minute);
    g.clear();
    // 天空與天體
    g.rect(0, 0, MAP_W, SPLIT_Y).fill(skyColor(minute, d.weather));
    if (night) for (const s of this.stars) g.rect(s.x, s.y, 1, 1).fill({ color: 0xffffff, alpha: s.b * (0.6 + 0.4 * Math.sin(t * 2 + s.x)) });
    const h = minute / 60;
    if (h >= 5.5 && h <= 19) g.circle(40 + ((h - 5.5) / 13.5) * 560, 120 - Math.sin(((h - 5.5) / 13.5) * Math.PI) * 90, 8).fill({ color: 0xfff1b0, alpha: d.weather === "clear" ? 0.9 : 0.35 });
    else g.circle(500, 40, 6).fill({ color: 0xe8efff, alpha: 0.7 });
    // 天際線與建築
    const dark = night ? 0x141a30 : 0x3a4566;
    for (const [x, y, w] of [[0, 150, 22], [112, 110, 34], [150, 140, 30], [440, 120, 18], [624, 100, 16]] as const) g.rect(x, y, w, SPLIT_Y - y).fill(dark);
    g.rect(14, 18, 96, 188).fill(night ? 0x1c2340 : 0x4a5578); // 街頭巨幕大樓
    g.rect(180, 40, 262, 166).fill(night ? 0x252c4a : 0x59638a); // 商場外牆
    g.rect(190, 106, 242, 78).fill({ color: night ? 0xffd88a : 0xaed4ff, alpha: night ? 0.55 : 0.4 }); // 玻璃帷幕
    g.rect(292, 160, 40, 46).fill(0x1a1d2e); // 入口
    g.rect(446, 138, 186, 68).fill(night ? 0x1d2238 : 0x555f80); // 停車場
    g.rect(462, 44, 172, 92).fill(night ? 0x3a2220 : 0x7a4a3a); // 老街
    for (let i = 0; i < 8; i++) g.circle(472 + i * 20, 52 + (i % 2) * 3, 4).fill({ color: 0xff4a3a, alpha: night ? 1 : 0.7 });
    // 地面：人行道、馬路
    g.rect(0, 206, MAP_W, 16).fill(night ? 0x3b3f55 : 0x8e92a6);
    g.rect(0, 222, MAP_W, 14).fill(0x2a2b36);
    for (let x = 0; x < MAP_W; x += 28) g.rect(x + ((t * 8) % 28), 229, 12, 1).fill({ color: 0xffffff, alpha: 0.35 });
    // 商場剖面（室內）
    g.rect(0, SPLIT_Y, MAP_W, MAP_H - SPLIT_Y).fill(0x1b2038);
    g.rect(0, SPLIT_Y, MAP_W, 4).fill(0x4b5278);
    g.rect(0, 378, MAP_W, 22).fill(0x37334f);
    for (let x = 0; x < MAP_W; x += 40) g.rect(x, 300, 1, 70).fill({ color: 0xffffff, alpha: 0.04 });
    // 螢幕
    for (const v of this.views) this.drawSlot(g, v, t, d);
    // 人與車
    for (const w of this.crowd.walkers) {
      if (w.lane === 2) {
        const dir = Math.sign(w.vx);
        g.rect(w.x - 9, w.y - 5, 18, 6).fill(hsl(w.hue, 0.5, 0.45));
        g.rect(w.x - 5 + dir, w.y - 8, 9, 4).fill({ color: 0xcfe8ff, alpha: 0.8 });
        g.circle(w.x - 5, w.y + 1, 2).fill(0x111111);
        g.circle(w.x + 5, w.y + 1, 2).fill(0x111111);
        g.rect(w.x + dir * 10, w.y - 3, 3, 2).fill({ color: 0xfff1a0, alpha: night ? 1 : 0.4 });
      } else {
        const bob = Math.sin(t * 8 + w.id) * 0.8;
        g.rect(w.x - 2, w.y - 8 + bob, 4, 6).fill(hsl(w.hue, 0.6, 0.5));
        g.circle(w.x, w.y - 10 + bob, 2.2).fill(0xf2d3b3);
        if (w.eye > 0) g.circle(w.x, w.y - 17, 2).fill({ color: 0xffffff, alpha: Math.min(1, w.eye) });
      }
    }
    // 天氣
    if (d.weather === "rain" || d.weather === "storm") {
      const n = d.weather === "storm" ? 90 : 55;
      for (let i = 0; i < n; i++) {
        const r = this.rain[i]!;
        const y = (r.y + t * r.s) % SPLIT_Y;
        g.rect(r.x, y, 1, 6).fill({ color: 0xaecbff, alpha: 0.5 });
      }
      if (d.weather === "storm" && Math.sin(t * 1.7) > 0.985) g.rect(0, 0, MAP_W, SPLIT_Y).fill({ color: 0xffffff, alpha: 0.35 });
    }
    // 事件的視覺反應
    const ev = d.a.event;
    if (ev) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 5);
      if (ev.id === "neighbors" || ev.id === "outdoor") {
        for (const k of ["arcade", "street"] as const) for (const r of ANCHORS[k]) g.rect(r.x - 3, r.y - 3, r.w + 6, r.h + 6).stroke({ color: 0xff4a3a, width: 2, alpha: pulse });
      }
      if (ev.id === "crowd") for (let i = 0; i < 14; i++) g.circle(((t * 40 + i * 47) % MAP_W), 40 + ((i * 29 + t * 30) % 160), 1.5).fill({ color: hsl((i * 53) % 360, 0.9, 0.6), alpha: 0.8 });
      this.eventText.text = `⚠ ${AD_EVENT_BY_ID[ev.id]?.title ?? ev.id}`;
      this.eventText.alpha = 0.6 + 0.4 * pulse;
    } else this.eventText.text = "";
    // 熱度條（右上）
    const bx = MAP_W - 150;
    g.rect(bx, 20, 140, 14).fill({ color: 0x000000, alpha: 0.4 });
    d.hourly.forEach((v, i) => {
      const m = Math.max(1, ...d.hourly);
      const hh = (v / m) * 12;
      g.rect(bx + 2 + i * 5.7, 33 - hh, 4, hh).fill({ color: i === Math.floor(minute / 60) ? 0xffd166 : 0x6aa8ff, alpha: 0.85 });
    });
    g.rect(bx, 36, 140 * heat, 2).fill(0xff7a59);
    this.clockText.text = `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(Math.floor(minute % 60)).padStart(2, "0")}・${slotNameOfBit(slotBitOfMinute(minute))}・人流 ${Math.round(heat * 100)}%`;
  }

  private drawSlot(g: Graphics, v: SlotView, t: number, d: AdsMapData): void {
    const { x, y, w, h } = v.rect;
    const key = `${v.type}:${v.idx}`;
    if (!v.owned) {
      g.rect(x, y, w, h).stroke({ color: 0x8892c8, width: 1, alpha: 0.35 });
      g.rect(x + w / 2 - 2, y + h / 2 - 0.5, 4, 1).fill({ color: 0x8892c8, alpha: 0.5 });
      g.rect(x + w / 2 - 0.5, y + h / 2 - 2, 1, 4).fill({ color: 0x8892c8, alpha: 0.5 });
      return;
    }
    const c = v.content;
    g.rect(x - 1, y - 1, w + 2, h + 2).fill(0x07080d);
    if (c.kind === "contract") {
      const dim = 1 - Math.min(0.55, c.fatigue / 3);
      g.rect(x - 2, y - 2, w + 4, h + 4).fill({ color: hsl(c.hue, 0.8, 0.5), alpha: 0.16 * dim });
      g.rect(x, y, w, h).fill(hsl(c.hue, 0.65 * dim + 0.1, 0.22 + 0.12 * dim));
      // 輪播：亮帶掃過、兩三條「文字」
      const sweep = ((t * 30 + v.idx * 9) % (w + 20)) - 10;
      g.rect(x + Math.max(0, sweep), y, Math.max(0, Math.min(6, w - sweep)), h).fill({ color: 0xffffff, alpha: 0.18 * dim });
      const bars = h > 30 ? 3 : 2;
      for (let i = 0; i < bars; i++) g.rect(x + 3, y + 3 + (i * (h - 6)) / bars, (w - 6) * (0.4 + 0.5 * ((Math.sin(t * 0.8 + v.idx + i * 2) + 1) / 2)), Math.max(1, (h - 6) / bars - 2)).fill({ color: hsl(c.hue, 0.7, 0.8), alpha: 0.85 * dim });
      if (c.fresh) g.rect(x - 3, y - 3, w + 6, h + 6).stroke({ color: 0xffffff, width: 1, alpha: 0.5 + 0.5 * Math.sin(t * 6) });
      if (d.a.event?.contractId === c.contractId) g.rect(x - 3, y - 3, w + 6, h + 6).stroke({ color: 0xff4a3a, width: 2, alpha: 0.5 + 0.5 * Math.sin(t * 5) });
    } else if (c.kind === "remnant") {
      g.rect(x, y, w, h).fill(0x2a3550);
      g.rect(x, y + ((t * 12 + v.idx * 3) % h), w, 1).fill({ color: 0x8fb0ff, alpha: 0.6 });
    } else if (c.kind === "idle") {
      g.rect(x, y, w, h).fill(0x1c2030);
      if (Math.sin(t * 2 + v.idx) > 0) g.rect(x + w - 4, y + h - 4, 2, 2).fill(0x5a6aa0);
    } else {
      g.rect(x, y, w, h).fill(0x0d0f18);
    }
    if (v.auction) g.rect(x - 3, y - 3, w + 6, h + 6).stroke({ color: 0xffd166, width: 1.5, alpha: 0.9 });
    if (d.selected === key) g.rect(x - 4, y - 4, w + 8, h + 8).stroke({ color: 0x4fe3ff, width: 1.5 });
  }
}
