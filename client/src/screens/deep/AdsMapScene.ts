// 廣告事業的動態街景（Pixi，像素風）：車站前的商圈街景＋商場剖面，沿用商場舞台的像素貼圖、人物、氣泡、天色與天氣規則。
// 進到事業頁才載入（動態 import）。動畫只是示意，帳目以伺服器為準。純模型在 AdsMap.ts／AdsMapSim.ts，貼圖在 AdsArt.ts。
import "pixi.js/unsafe-eval";
import { Application, Container, Graphics, Rectangle, Sprite, Texture } from "pixi.js";
import { TIME_SCALE } from "@coidle/shared";
import type { WeatherKind } from "@coidle/shared";
import { ADVERTISER_BY_ENTITY, PLACEMENT_BY_ID, type AdsDeep } from "../../../../shared/src/game/deep/adsData";
import { mix } from "../../stage/color";
import { lifeBegin, lifeEnd, retireApp } from "../../ui/pixiLife";
import { CROWD_CAP, FPS_CAP, FX, PerfGovernor, lampWithWeather, stageTint, nextFlashDelay } from "../../stage/lighting";
import { PERSON_H, UMBRELLA_H, getBubbleTexture, getGlowTexture, getPersonTexture, getUmbrellaTexture, type IconKey } from "../../stage/sprites";
import { MAP_H, MAP_W, SPLIT_Y, railcarLook, heatAt, hitSlot, slotBitOfMinute, slotNameOfBit, slotViews, type SlotView } from "./AdsMap";
import { World, lookAtScreens, type Actor } from "./AdsMapSim";
import { birdTexture, buildWorld, busTexture, carTexture, cloudTexture, confettiTexture, creativeTexture, lanternTexture, pigeonTexture, puffTexture, signalTexture, standbyTexture, trainTexture } from "./AdsArt";
import { placeWorld, type Cam } from "../../ui/camera";

export interface AdsMapData {
  a: AdsDeep;
  assets: Record<string, number>;
  level: number;
  day: number;
  /** 收到狀態那一刻的遊戲分鐘（0–1439） */
  minute: number;
  weather: WeatherKind;
  weekend: boolean;
  hourly: number[];
  selected?: string;
  /** 承包中的跨集團委託數 */
  deals?: number;
}
export interface AdsHud {
  minute: number;
  slot: string;
  heat: number;
}

const EVENT_BUBBLE: Record<string, { icon: IconKey; area?: "arcade" | "street" | "all" }> = {
  keihyo: { icon: "exclaim" },
  yakki: { icon: "exclaim" },
  alcohol: { icon: "exclaim" },
  finance: { icon: "exclaim" },
  neighbors: { icon: "exclaim", area: "arcade" },
  outdoor: { icon: "exclaim", area: "arcade" },
  rival: { icon: "news" },
  roadblock: { icon: "star", area: "all" },
  viral: { icon: "star" },
  stale: { icon: "face" },
  brandsafety: { icon: "exclaim" },
};

const sprite = (tex: Texture, ax = 0, ay = 0): Sprite => {
  const s = new Sprite(tex);
  s.anchor.set(ax, ay);
  return s;
};
/** 街上的行人離得遠，縮成一半（同一套小人，2:1 取樣）；商場裡的行人用原尺寸 */
const pedScale = (a: Actor): number => (a.lane === "walk" || a.lane === "bridge" ? 0.5 : 1);
const tintOf = (t: { color: number; alpha: number }, k = 1.25): number => mix(0xffffff, t.color, Math.min(0.8, t.alpha * k));

export class AdsMapScene {
  private app!: Application;
  private world = new Container();
  private cam: Cam | null = null;

  setCamera(c: Cam | null): void {
    this.cam = c;
    this.fit();
  }
  private ext!: Sprite;
  private int!: Sprite;
  private lights!: Sprite;
  private actorLayer = new Container();
  private slotLayer = new Container();
  private fxLayer = new Graphics();
  private rainG = new Graphics();
  private flash = new Graphics();
  private glows: Sprite[] = [];
  private pool = new Map<number, Sprite>();
  private slotSprites = new Map<string, Sprite>();
  private data: AdsMapData | null = null;
  private recvAt = performance.now();
  private sim = new World(5);
  private t = 0;
  private views: SlotView[] = [];
  private destroyed = false;
  private ro: ResizeObserver | null = null;
  private onSelect: (v: SlotView | null) => void = () => {};
  private onHud: (h: AdsHud) => void = () => {};
  private hudAt = 0;
  private perf = new PerfGovernor();
  private fpsAcc = 0;
  private fpsN = 0;
  private flashLeft = 0;
  private nextFlash = Infinity;
  private bubbles: Sprite[] = [];
  private lanterns: Sprite[] = [];
  private signal!: Sprite;
  private sides: { m: Sprite; from: Sprite }[] = [];
  private rainDrops = Array.from({ length: 220 }, (_, i) => ({ x: (i * 73) % MAP_W, y: (i * 41) % 112, s: 0.8 + ((i * 17) % 10) / 12 }));

  private constructor(private host: HTMLElement) {}

  static async create(host: HTMLElement): Promise<AdsMapScene> {
    const s = new AdsMapScene(host);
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
    s.build();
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

  private build(): void {
    const { base, lights } = buildWorld();
    const src = base.source;
    this.ext = new Sprite(new Texture({ source: src, frame: new Rectangle(0, 0, MAP_W, SPLIT_Y) }));
    this.int = new Sprite(new Texture({ source: src, frame: new Rectangle(0, SPLIT_Y, MAP_W, MAP_H - SPLIT_Y) }));
    this.int.y = SPLIT_Y;
    // 畫面比街區寬時，兩側接鏡射的街景，不留黑邊
    this.sides = [0, MAP_W * 2].flatMap((x) =>
      [this.ext, this.int].map((from) => {
        const m = new Sprite(from.texture);
        m.position.set(x, from.y);
        m.scale.x = -1;
        return { m, from };
      }),
    );
    this.lights = new Sprite(lights);
    this.lights.blendMode = "add";
    this.actorLayer.sortableChildren = true;
    // 光暈：路燈、霓虹、窗；夜間才亮
    const glowAt: [number, number, number, number][] = [
      [30, 63, 0xfff1c0, 1.3],
      [96, 63, 0xfff1c0, 1.3],
      [188, 63, 0xfff1c0, 1.3],
      [274, 63, 0xfff1c0, 1.3],
      [164, 72, 0xffe3a0, 1.3],
      [300, 66, 0xff8aa0, 1.6],
      [24, 72, 0xbfe0ff, 1.2],
      [88, 98, 0xffd98a, 1.4],
    ];
    for (const [x, y, col, sc] of glowAt) {
      const g = sprite(getGlowTexture(), 0.5, 0.5);
      g.position.set(x, y);
      g.scale.set(sc);
      g.tint = col;
      g.blendMode = "add";
      g.alpha = 0;
      this.glows.push(g);
    }
    for (let i = 0; i < 6; i++) {
      const l = sprite(lanternTexture(), 0.5, 0);
      l.position.set(283 + i * 6.5, 52);
      this.lanterns.push(l);
    }
    this.signal = sprite(signalTexture(0), 0.5, 1);
    this.signal.position.set(206, 96);
    this.world.addChild(...this.sides.map((q) => q.m), this.ext, this.int, this.lights, this.slotLayer, this.actorLayer, ...this.lanterns, this.signal, ...this.glows, this.fxLayer, this.rainG, this.flash);
    this.flash.blendMode = "add";
  }

  setSelectHandler(f: (v: SlotView | null) => void): void {
    this.onSelect = f;
  }
  setHudHandler(f: (h: AdsHud) => void): void {
    this.onHud = f;
  }

  setData(d: AdsMapData): void {
    if (!this.data) {
      this.sim.warm(this.inputFor(d, d.minute, 0), 30);
    }
    this.data = d;
    this.recvAt = performance.now();
  }

  destroy(): void {
    this.destroyed = true;
    this.ro?.disconnect();
    if (this.app) {
      const app = this.app;
      retireApp(app, true, { children: true });
    }
  }

  private fit(): void {
    if (!this.app) return;
    const sw = this.app.screen.width;
    const sh = this.app.screen.height;
    placeWorld(this.world, sw, sh, MAP_W, MAP_H, this.cam);
  }

  private currentMinute(): number {
    if (!this.data) return 12 * 60;
    const adv = Math.min(30, ((performance.now() - this.recvAt) / 1000) * (TIME_SCALE / 60));
    return (this.data.minute + adv) % 1440;
  }

  private inputFor(d: AdsMapData, minute: number, heatBoost: number): Parameters<World["step"]>[1] {
    const h = minute / 60;
    return {
      heat: heatAt(d.hourly, minute, d.weather, heatBoost),
      wet: d.weather === "rain" || d.weather === "storm",
      storm: d.weather === "storm",
      night: h < 5.5 || h > 19,
      crowdEvent: d.a.event?.id === "crowd",
      cap: Math.round(CROWD_CAP[this.perf.level] * 0.45),
      mealtime: (h >= 11.5 && h < 14) || (h >= 17.5 && h < 21),
      railcar: railcarLook(d.a, d.assets, d.day, minute),
    };
  }

  private tick(dtRaw: number): void {
    if (this.destroyed || !this.data) return;
    const dt = Math.min(dtRaw, 0.1);
    this.t += dt;
    this.fit();
    // 效能分級：每秒量一次幀率
    this.fpsAcc += dtRaw;
    this.fpsN++;
    if (this.fpsAcc >= 1) {
      this.perf.sample(this.fpsN / this.fpsAcc);
      this.app.ticker.maxFPS = FPS_CAP[this.perf.level];
      this.fpsAcc = 0;
      this.fpsN = 0;
    }
    const d = this.data;
    const minute = this.currentMinute();
    const inp = this.inputFor(d, minute, 0);
    this.sim.step(dt, inp);
    this.views = slotViews(d.a, d.assets, d.level, d.day, minute);
    lookAtScreens(this.sim.actors, this.views);
    this.light(minute, d);
    this.drawSlots(d, minute);
    this.drawActors(inp);
    this.drawFx(d, inp, dt);
    if (this.t - this.hudAt > 1) {
      this.hudAt = this.t;
      this.onHud({ minute, slot: slotNameOfBit(slotBitOfMinute(minute)), heat: inp.heat });
    }
  }

  // ───────── 光線：整體色調、燈光、夜間光暈 ─────────
  private light(minute: number, d: AdsMapData): void {
    const tint = stageTint(minute, 0, 24, d.weather);
    this.ext.tint = tintOf(tint);
    this.int.tint = tintOf({ color: tint.color, alpha: tint.alpha * 0.35 });
    const lamp = lampWithWeather(minute, d.weather);
    for (const q of this.sides) q.m.tint = q.from.tint;
    this.lights.alpha = 0.15 + 0.85 * lamp;
    this.glows.forEach((g, i) => {
      g.alpha = lamp * (i === 5 ? 0.6 + 0.3 * Math.sin(this.t * 7 + i) : i === 4 || i === 6 ? 0.3 : 0.5);
    });
    const sg = Math.floor(this.t / 6) % 2 === 0;
    this.signal.texture = signalTexture(sg ? 1 : 0);
    this.lanterns.forEach((l, i) => {
      l.rotation = Math.sin(this.t * 1.6 + i) * 0.12 * (d.weather === "storm" ? 2.5 : d.weather === "rain" ? 1.5 : 1);
      l.tint = this.ext.tint;
    });
  }

  // ───────── 看板：現在播的廣告（輪播）、待機、未購買、邊框 ─────────
  private drawSlots(d: AdsMapData, minute: number): void {
    const g = this.fxLayer;
    g.clear();
    const frameN = Math.floor(this.t * 1.2);
    const seen = new Set<string>();
    const ev = d.a.event;
    const pulse = 0.5 + 0.5 * Math.sin(this.t * 6);
    const lamp = lampWithWeather(minute, d.weather);
    for (const v of this.views) {
      const key = `${v.type}:${v.idx}`;
      seen.add(key);
      let sp = this.slotSprites.get(key);
      if (!sp) {
        sp = sprite(Texture.EMPTY);
        sp.position.set(v.rect.x, v.rect.y);
        this.slotLayer.addChild(sp);
        this.slotSprites.set(key, sp);
      }
      const { w, h } = v.rect;
      const c = v.content;
      if (!v.owned) sp.texture = standbyTexture("empty", w, h);
      else if (c.kind === "contract") {
        const ind = ADVERTISER_BY_ENTITY[c.advertiser]?.industry ?? "retail";
        sp.texture = creativeTexture(w, h, c.hue, ind, frameN + v.idx, Math.min(1, c.fatigue / 2));
      } else sp.texture = standbyTexture(c.kind === "remnant" ? "remnant" : c.kind === "idle" ? "idle" : "off", w, h, frameN);
      sp.alpha = v.owned ? 1 : 0.8;
      if (v.owned && c.kind === "contract") {
        // 亮著的螢幕在夜裡往外打光（用該廣告主的色相）
        if (lamp > 0.3) g.rect(v.rect.x - 2, v.rect.y - 2, w + 4, h + 4).fill({ color: mix(0x000000, 0xffffff, 0.5), alpha: 0.05 * lamp });
        if (c.fresh) g.rect(v.rect.x - 2, v.rect.y - 2, w + 4, h + 4).stroke({ color: 0xffffff, width: 1, alpha: 0.4 + 0.6 * pulse });
        if (ev?.contractId === c.contractId) g.rect(v.rect.x - 2, v.rect.y - 2, w + 4, h + 4).stroke({ color: 0xff4a3a, width: 1, alpha: 0.4 + 0.6 * pulse });
      }
      if (v.auction) g.rect(v.rect.x - 2, v.rect.y - 2, w + 4, h + 4).stroke({ color: 0xffd166, width: 1, alpha: 0.9 });
      if (d.selected === key) g.rect(v.rect.x - 3, v.rect.y - 3, w + 6, h + 6).stroke({ color: 0x4fe3ff, width: 1 });
    }
    this.drawGrowth(d, g, lamp, pulse);
    for (const [k, sp] of this.slotSprites) {
      if (!seen.has(k)) {
        sp.destroy();
        this.slotSprites.delete(k);
      }
    }
  }

  // ───────── 第三期：技術與成就的畫面痕跡（感測器綠燈、QR 小標、高亮度外框、研發中的齒輪、天上的成就星） ─────────
  private drawGrowth(d: AdsMapData, g: Graphics, lamp: number, pulse: number): void {
    const tech = d.a.tech ?? [];
    const has = (id: string): boolean => tech.includes(id);
    const blink = Math.floor(this.t * 2) % 2 === 0;
    for (const v of this.views) {
      if (!v.owned) continue;
      const { x, y, w, h } = v.rect;
      if (has("sensor")) g.rect(x + w - 2, y - 2, 2, 2).fill({ color: blink ? 0x5ad17a : 0x1f5a34 });
      if (has("qr") && v.type === "kiosk") g.rect(x, y + h + 1, 3, 3).fill({ color: 0xe8f6ff }).rect(x + 1, y + h + 2, 1, 1).fill({ color: 0x111111 });
      if (has("led_hi") && PLACEMENT_BY_ID[v.type]?.outdoor && v.content.kind === "contract") g.rect(x - 3, y - 3, w + 6, h + 6).stroke({ color: 0xfff1b0, width: 1, alpha: 0.25 + 0.2 * lamp });
      if (has("ar") && (v.type === "atrium" || v.type === "kiosk") && v.content.kind === "contract") g.rect(x - 1, y - 1, w + 2, h + 2).stroke({ color: 0xb78bff, width: 1, alpha: 0.3 + 0.5 * pulse });
    }
    // 人員：街角站著穿各職顏色背心的員工
    const colors = { sales: 0x4f8fe0, creative: 0xe879f9, legal: 0xf59e0b, ops: 0x34d399 } as const;
    let k = 0;
    for (const [role, num] of Object.entries(d.a.staff ?? {})) {
      for (let i = 0; i < (num ?? 0); i++) {
        const px = 8 + k++ * 7;
        const py = 90 + Math.round(Math.sin(this.t * 3 + k) * 0.6);
        g.rect(px, py, 4, 3).fill(0xf2c9a0).rect(px - 1, py + 3, 6, 6).fill(colors[role as keyof typeof colors]);
      }
    }
    // 公益檔：天吊屏旁的綠色十字
    for (let i = 0; i < (d.a.psa ?? 0); i++) {
      const px = 150 + i * 9;
      g.rect(px, 116, 7, 7).fill(0x15803d).rect(px + 3, 117, 1, 5).fill(0xffffff).rect(px + 1, 119, 5, 1).fill(0xffffff);
    }
    // 地區市場：左上角每個地區一支旗，旗下小方塊＝看板面數
    Object.values(d.a.markets ?? {}).forEach((m, i) => {
      const px = 6 + i * 16;
      g.rect(px, 12, 1, 14).fill(0xdfe3ee).rect(px + 1, 12 + Math.round(Math.sin(this.t * 3 + i)), 9, 6).fill(0xe05a5a);
      for (let b = 0; b < m.boards; b++) g.rect(px + 2 + (b % 3) * 4, 21 + Math.floor(b / 3) * 4, 3, 3).fill({ color: 0x7dd3fc, alpha: 0.6 + 0.4 * pulse });
    });
    // 跨集團委託：天上掛一串金色橫幅
    for (let i = 0; i < (d.deals ?? 0); i++) g.rect(100 + i * 22, 4 + Math.round(Math.sin(this.t * 2 + i)), 18, 7).fill(0xffd166).rect(103 + i * 22, 7, 12, 1).fill(0x7c4a03);
    // 聯播網：天上一條連線的訊號點；年度廣告獎：獎盃
    if (d.a.stage >= 6) for (let i = 0; i < 12; i++) g.rect(Math.round((this.t * 30 + i * 27) % 320), 30, 2, 2).fill({ color: 0x7dd3fc, alpha: 0.8 });
    for (let i = 0; i < (d.a.awards?.length ?? 0); i++) {
      const px = 300 - i * 12;
      g.rect(px, 8, 7, 5).fill(0xffd166).rect(px + 2, 13, 3, 3).fill(0xffd166).rect(px + 1, 16, 5, 2).fill(0xb45309);
    }
    // 研發中：街角的小齒輪燈一閃一閃
    if (d.a.research) g.rect(262, 33, 5, 5).fill({ color: 0xffd166, alpha: 0.5 + 0.5 * pulse }).rect(264, 31, 1, 9).fill({ color: 0xffd166, alpha: 0.7 }).rect(260, 35, 9, 1).fill({ color: 0xffd166, alpha: 0.7 });
    // 成就：天上一排金星（每個成就一顆）
    const n = Object.keys(d.a.ach ?? {}).length;
    for (let i = 0; i < n; i++) {
      const sx = 6 + i * 6;
      g.rect(sx, 3, 1, 3).fill({ color: 0xffd166 }).rect(sx - 1, 4, 3, 1).fill({ color: 0xffd166 });
    }
  }

  // ───────── 人、車、鳥、雲：同一套像素小人與氣泡 ─────────
  private spriteFor(a: Actor, inp: { wet: boolean; night: boolean }, tint: number): Sprite | null {
    let s = this.pool.get(a.id);
    if (!s) {
      s = new Sprite(Texture.EMPTY);
      this.pool.set(a.id, s);
      this.actorLayer.addChild(s);
    }
    s.tint = tint;
    s.scale.set(1);
    switch (a.kind) {
      case "ped": {
        const step = Math.floor(a.ph) % 4;
        s.texture = getPersonTexture(a.v, step === 0 ? "stepA" : step === 2 ? "stepB" : "idle");
        s.anchor.set(0.5, 1);
        s.scale.set((a.vx < 0 ? -1 : 1) * pedScale(a), pedScale(a));
        s.position.set(a.x, a.y);
        s.zIndex = a.y;
        break;
      }
      case "sit":
        s.texture = getPersonTexture(a.v, "sit");
        s.anchor.set(0.5, 1);
        s.position.set(a.x, a.y);
        s.zIndex = a.y;
        break;
      case "car":
        s.texture = carTexture(a.v);
        s.anchor.set(0.5, 1);
        s.scale.x = a.vx < 0 ? -1 : 1;
        s.position.set(a.x, a.y);
        s.zIndex = a.y;
        break;
      case "bus": {
        const hue = a.v;
        s.texture = busTexture(hue, "retail");
        s.anchor.set(0.5, 1);
        s.scale.x = a.vx < 0 ? -1 : 1;
        s.position.set(a.x, a.y);
        s.zIndex = a.y;
        break;
      }
      case "train":
        s.texture = trainTexture(a.v, a.wrap?.n ?? 0, a.wrap?.hue ?? -1);
        s.anchor.set(0.5, 1);
        s.scale.x = a.vx < 0 ? -1 : 1;
        s.position.set(a.x, a.y);
        s.zIndex = 5;
        break;
      case "bird":
        s.texture = birdTexture(Math.floor(a.ph));
        s.anchor.set(0.5, 0.5);
        s.position.set(a.x, a.y + Math.sin(a.ph * 0.4) * 1.5);
        s.zIndex = 4;
        break;
      case "cloud":
        s.texture = cloudTexture(a.v);
        s.anchor.set(0.5, 0.5);
        s.position.set(a.x, a.y);
        s.alpha = 0.9;
        s.zIndex = 1;
        break;
      case "pigeon":
        s.texture = pigeonTexture();
        s.anchor.set(0.5, 1);
        s.position.set(a.x, a.y + (Math.floor(a.ph) % 6 === 0 ? -1 : 0));
        s.zIndex = a.y;
        break;
      case "puff":
        s.texture = puffTexture();
        s.anchor.set(0.5, 0.5);
        s.position.set(a.x, a.y);
        s.alpha = Math.max(0, (a.ttl ?? 0) / 2.2) * 0.6;
        s.zIndex = 6;
        s.tint = 0xffffff;
        break;
      case "confetti":
        s.texture = confettiTexture(a.v);
        s.anchor.set(0.5, 0.5);
        s.position.set(a.x + Math.sin(a.ph * 1.5) * 2, a.y);
        s.zIndex = 7;
        s.tint = 0xffffff;
        break;
    }
    return s;
  }

  private drawActors(inp: { wet: boolean; night: boolean }): void {
    const d = this.data!;
    const tint = this.ext.tint as number;
    const alive = new Set<number>();
    for (const a of this.sim.actors) {
      const inside = a.lane === "mall" || a.kind === "sit";
      const s = this.spriteFor(a, inp, inside ? this.int.tint : a.kind === "puff" || a.kind === "confetti" ? 0xffffff : tint);
      if (!s) continue;
      alive.add(a.id);
    }
    for (const [id, s] of this.pool) {
      if (!alive.has(id)) {
        s.destroy();
        this.pool.delete(id);
      }
    }
    // 雨傘與抬頭看螢幕的眼睛：用氣泡與傘貼圖（畫在 fxLayer 以外，另用小精靈）
    this.decor(d, inp);
  }

  private decorSprites: Sprite[] = [];
  private decor(d: AdsMapData, inp: { wet: boolean }): void {
    let n = 0;
    const take = (tex: Texture): Sprite => {
      let s = this.decorSprites[n];
      if (!s) {
        s = new Sprite(tex);
        this.actorLayer.addChild(s);
        this.decorSprites[n] = s;
      }
      s.texture = tex;
      s.visible = true;
      s.alpha = 1;
      s.tint = 0xffffff;
      s.scale.set(1);
      n++;
      return s;
    };
    for (const a of this.sim.actors) {
      if (a.kind !== "ped") continue;
      if (a.umbrella && inp.wet) {
        const u = take(getUmbrellaTexture(a.v));
        u.anchor.set(0.5, 1);
        u.scale.set(pedScale(a));
        u.position.set(a.x, a.y - (PERSON_H - 6) * pedScale(a));
        u.zIndex = a.y + 0.1;
      }
      if (a.eye > 0) {
        const b = take(getBubbleTexture("star"));
        b.anchor.set(0.5, 1);
        b.scale.set(0.5 * (pedScale(a) < 1 ? 0.7 : 1));
        b.position.set(a.x, a.y - (PERSON_H + (a.umbrella && inp.wet ? UMBRELLA_H - 6 : 0)) * pedScale(a) + 2);
        b.alpha = Math.min(1, a.eye);
        b.zIndex = 900;
      }
    }
    // 事件：氣泡浮在相關的螢幕或區域上方、稽查員站在旁邊
    const ev = d.a.event;
    if (ev) {
      const cfg = EVENT_BUBBLE[ev.id];
      const targets: { x: number; y: number }[] = [];
      if (cfg?.area === "arcade") targets.push({ x: 300, y: 48 });
      else if (cfg?.area === "all") targets.push({ x: 164, y: 34 }, { x: 77, y: 38 });
      else {
        const v = this.views.find((w) => w.content.kind === "contract" && w.content.contractId === ev.contractId) ?? this.views.find((w) => w.content.kind === "remnant");
        if (v) targets.push({ x: v.rect.x + v.rect.w / 2, y: v.rect.y - 2 });
      }
      if (cfg && ev.id !== "crowd") {
        for (const tg of targets) {
          const b = take(getBubbleTexture(cfg.icon, "urgent"));
          b.anchor.set(0.5, 1);
          b.scale.set(0.7);
          b.position.set(tg.x, tg.y - 1 - Math.abs(Math.sin(this.t * 4)) * 3);
          b.zIndex = 950;
          if (ev.id === "keihyo" || ev.id === "yakki" || ev.id === "alcohol" || ev.id === "finance") {
            const staff = take(getPersonTexture(7, "idle", true));
            staff.anchor.set(0.5, 1);
            const outside = tg.y < SPLIT_Y;
            staff.position.set(tg.x + 8, outside ? 96 : 192);
            staff.zIndex = 800;
            staff.tint = outside ? (this.ext.tint as number) : (this.int.tint as number);
          }
        }
      }
    }
    for (let i = n; i < this.decorSprites.length; i++) this.decorSprites[i]!.visible = false;
  }

  // ───────── 雨、閃電 ─────────
  private drawFx(d: AdsMapData, inp: { wet: boolean }, dt: number): void {
    const g = this.rainG;
    g.clear();
    const fx = FX[d.weather];
    const n = Math.round(fx.drops * (this.perf.level === 0 ? 1.3 : this.perf.level === 1 ? 0.8 : 0.45));
    if (inp.wet) {
      for (let i = 0; i < n && i < this.rainDrops.length; i++) {
        const r = this.rainDrops[i]!;
        const y = (r.y + this.t * fx.speed * r.s * 0.5) % SPLIT_Y;
        const x = (r.x + y * fx.slant) % MAP_W;
        g.rect(x, y, 1, 3).fill({ color: 0xbcd4ff, alpha: 0.55 });
      }
      // 馬路積水反光
      for (let i = 0; i < 8; i++) g.rect(10 + i * 40 + ((this.t * 6 + i * 13) % 12), 108 + (i % 3), 5, 1).fill({ color: 0xcfe0ff, alpha: 0.25 });
      // 水花
      for (let i = 0; i < 6; i++) g.rect(((this.t * 53 + i * 71) % MAP_W) | 0, 97 + (i % 2), 2, 1).fill({ color: 0xffffff, alpha: 0.45 });
    }
    // 閃電
    this.flash.clear();
    if (fx.flash) {
      if (this.nextFlash === Infinity) this.nextFlash = nextFlashDelay(d.weather, Math.random());
      this.nextFlash -= dt;
      if (this.nextFlash <= 0) {
        this.flashLeft = 0.18;
        this.nextFlash = nextFlashDelay(d.weather, Math.random());
      }
    } else this.nextFlash = Infinity;
    if (this.flashLeft > 0) {
      this.flashLeft -= dt;
      this.flash.rect(0, 0, MAP_W, SPLIT_Y).fill({ color: 0xaab8ff, alpha: Math.max(0, this.flashLeft * 3) });
    }
    // 活動日：彩色氣球（畫面兩側）
    if (d.a.event?.id === "crowd") {
      for (let i = 0; i < 5; i++) {
        const x = 40 + i * 58;
        const y = 78 - Math.abs(Math.sin(this.t * 1.5 + i)) * 6;
        g.rect(x, y, 5, 6).fill({ color: [0xff5a7a, 0xffd166, 0x4fe3ff, 0x7aff9a, 0xb07aff][i]!, alpha: 0.95 });
        g.rect(x + 2, y + 6, 1, 8).fill({ color: 0xffffff, alpha: 0.6 });
      }
    }
  }
}
