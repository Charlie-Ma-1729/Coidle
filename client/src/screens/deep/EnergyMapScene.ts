// 電力事業的動態場景（Pixi，像素風）：單一電廠場址的詳細畫面。沿用商場舞台的做法：
// 邏輯像素整數倍放大、makeCanvas 像素貼圖、同一套人物、dayTint／FX 日夜與天氣、發光貼圖。
// 前中後景：遠山與小鎮（用電大戶）→ 院區（機組、變電所、貨櫃）→ 道路與前景植被；
// 會動的：風機葉片、水車與流水、冷卻塔蒸氣、煙囪冒煙、蓄電燈號、電線上的光點、巡檢人員、補給卡車、鳥、雲。
// 進到事業頁才動態載入（Pixi 要先載入不用 eval 的實作）。動畫只是示意，帳目以伺服器日報為準。
import "pixi.js/unsafe-eval";
import { Application, Container, Graphics, Sprite, type Texture } from "pixi.js";
import { lifeBegin, lifeEnd, retireApp } from "../../ui/pixiLife";
import { getGlowTexture, getPersonTexture, mix } from "../../stage/sprites";
import { FX, dayTint, lampWithWeather } from "../../stage/lighting";
import type { EnergyDay, EnergySite } from "../../../../shared/src/game/deep/energyTypes";
import { dayWeather, weatherAt } from "../../../../shared/src/game/weather";
import {
  BLADE_FRAMES,
  WHEEL_FRAMES,
  bioShedTexture,
  birdTexture,
  bladeTexture,
  buildingTexture,
  bushTexture,
  cloudTexture,
  coneTexture,
  containerTexture,
  coolingTowerTexture,
  groundTexture,
  panelRowTexture,
  hutTexture,
  crateTexture,
  poleTexture,
  powerhouseTexture,
  puffTexture,
  pylonTexture,
  rockTexture,
  signTexture,
  substationTexture,
  towerTexture,
  treeTexture,
  truckTexture,
  wellTexture,
  wheelTexture,
} from "./EnergyPixel";
import { HORIZON, MAP_H, MAP_W, ROAD_Y, SUBST, YARD, batteryDay, hitObject, layoutSite, priceTone, type SceneObject, seasonOf, siteDayFracs, viewOf, wirePoints, type BatteryHour, type MapView, type SiteLayout } from "./EnergyMapModel";

export interface MapInput {
  sites: EnergySite[];
  /** 目前顯示第幾個場址 */
  siteIndex: number;
  last?: EnergyDay;
  today: number;
  /** 目前顯示的時刻（小時，0–24，可含小數） */
  hourF: number;
  /** 待處理事件的 id（畫面上演出來） */
  ev?: string;
  /** 目前這個場址停機中 */
  down?: boolean;
  /** ESG A 級以上掛綠旗、VPP 運作時變電所放訊號波、集團內供電時往小鎮送綠色光點 */
  esg?: boolean;
  vpp?: boolean;
  supply?: boolean;
  /** 點到設備時回呼 */
  onPick?: (o: SceneObject) => void;
}

const rnd = (n: number): number => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

interface Puff {
  s: Sprite;
  age: number;
  life: number;
  vx: number;
  vy: number;
}
interface Walker {
  s: Sprite;
  pts: { x: number; y: number }[];
  i: number;
  t: number;
  speed: number;
  wait: number;
}

export class EnergyMapScene {
  private app!: Application;
  private world = new Container();
  private sky = new Graphics();
  private celestial = new Graphics();
  private cloudsL = new Container();
  private groundS: Sprite | null = null;
  private townDark = new Container();
  private townLit = new Container();
  private objects = new Container();
  private wiresG = new Graphics();
  private flowG = new Graphics();
  private weatherG = new Graphics();
  private evG = new Graphics();
  private nightG = new Graphics();
  private glowL = new Container();
  private front = new Container();
  private destroyed = false;
  private ro: ResizeObserver | null = null;
  private input: MapInput = { sites: [], siteIndex: 0, today: 0, hourF: 12 };
  private view: MapView = viewOf(undefined, 0);
  private layout: SiteLayout = layoutSite(undefined, 1);
  private site: EnergySite | undefined;
  private fracs = new Map<string, ReturnType<typeof siteDayFracs>>();
  private bat: BatteryHour[] = [];
  private key = "";
  private t = 0;
  private slow = 0;
  private perf = 0;
  // 動態物件
  private panels: Sprite[] = [];
  private blades: { s: Sprite; a: number; flip: number }[] = [];
  private wheels: Sprite[] = [];
  private streamTiles: Graphics | null = null;
  private emitters: { x: number; y: number; kind: "steam" | "smoke"; on: () => boolean }[] = [];
  private puffs: Puff[] = [];
  private leds: { s: Graphics; i: number }[] = [];
  private beacon: Sprite | null = null;
  private walkers: Walker[] = [];
  private truck: Sprite | null = null;
  private truckX = -40;
  private birds: { s: Sprite; x: number; y: number; vx: number; ph: number }[] = [];
  private clouds: { s: Sprite; x: number; sp: number }[] = [];
  private lampGlows: { s: Sprite; k: number }[] = [];
  private litTowns: Sprite[] = [];

  private constructor(private host: HTMLElement) {}

  static async create(host: HTMLElement): Promise<EnergyMapScene> {
    const s = new EnergyMapScene(host);
    const app = new Application();
    lifeBegin();
    try {
      await app.init({ background: 0x0a0e1d, resizeTo: host, antialias: false, resolution: Math.min(window.devicePixelRatio || 1, 2), autoDensity: true, roundPixels: true });
    } catch (err) {
      lifeEnd(null);
      throw err;
    }
    lifeEnd(app);
    if (s.destroyed) {
      retireApp(app, true, { children: true });
      return s;
    }
    s.app = app;
    host.appendChild(app.canvas);
    app.canvas.style.display = "block";
    app.canvas.style.imageRendering = "pixelated";
    s.ro = new ResizeObserver(() => {
      if (s.destroyed || !s.app) return;
      s.app.resize();
      s.fit();
    });
    s.ro.observe(host);
    s.objects.sortableChildren = true;
    s.world.addChild(s.sky, s.celestial, s.cloudsL);
    s.world.addChild(s.townDark, s.townLit);
    s.world.addChild(s.wiresG, s.objects, s.flowG, s.front, s.weatherG, s.nightG, s.glowL);
    const mask = new Graphics().rect(0, 0, MAP_W, MAP_H).fill(0xffffff);
    s.world.addChild(mask);
    s.world.mask = mask;
    app.stage.addChild(s.world);
    s.world.addChild(s.evG);
    app.canvas.style.cursor = "pointer";
    app.canvas.addEventListener("pointerdown", (ev) => {
      const box = app.canvas.getBoundingClientRect();
      const x = ((ev.clientX - box.left) * (app.screen.width / box.width) - s.world.position.x) / s.world.scale.x;
      const y = ((ev.clientY - box.top) * (app.screen.height / box.height) - s.world.position.y) / s.world.scale.y;
      const o = hitObject(s.layout, x, y);
      if (o) s.input.onPick?.(o);
    });
    s.fit();
    app.ticker.add((tk) => s.tick(Math.min(tk.deltaMS / 1000, 0.1)));
    return s;
  }

  setInput(i: MapInput): void {
    this.input = i;
    const site = i.sites[Math.min(i.siteIndex, i.sites.length - 1)];
    const key = `${site?.id ?? "-"}:${i.last?.day ?? "-"}:${i.today}:${site ? site.units.map((u) => `${u.type}${u.n}`).join("") + (site.battery?.n ?? 0) + (site.battery?.mode ?? "") + String(site.battery?.chargeHours ?? "") + "/" + String(site.battery?.dischargeHours ?? "") + site.builds.length : ""}`;
    if (key === this.key) return;
    this.key = key;
    this.site = site;
    this.view = viewOf(i.last, i.today);
    this.layout = layoutSite(site, site ? hashStr(site.id) : 7);
    this.fracs = new Map();
    if (site) this.fracs.set(site.id, siteDayFracs(site, this.view.day));
    this.bat = site ? batteryDay(site, this.view.spot) : [];
    this.rebuild();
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
    const raw = Math.min(sw / MAP_W, sh / MAP_H);
    const scale = raw >= 1 ? Math.floor(raw * 4) / 4 : raw; // 四分之一級距（最近鄰取樣，仍然銳利）
    this.world.scale.set(scale);
    this.world.position.set(Math.round((sw - MAP_W * scale) / 2), Math.round((sh - MAP_H * scale) / 2));
  }

  // ───────── 建立場景物件 ─────────
  private spr(tex: Texture, x: number, y: number, parent: Container = this.objects, ax = 0.5, ay = 1): Sprite {
    const s = new Sprite(tex);
    s.anchor.set(ax, ay);
    s.position.set(Math.round(x), Math.round(y));
    s.zIndex = y;
    parent.addChild(s);
    return s;
  }

  private rebuild(): void {
    for (const c of [this.townDark, this.townLit, this.objects, this.front, this.glowL, this.cloudsL]) c.removeChildren().forEach((o) => o.destroy());
    this.panels = [];
    this.blades = [];
    this.wheels = [];
    this.emitters = [];
    this.puffs = [];
    this.leds = [];
    this.walkers = [];
    this.birds = [];
    this.clouds = [];
    this.lampGlows = [];
    this.litTowns = [];
    this.truck = null;
    this.beacon = null;
    this.streamTiles = null;
    const L = this.layout;
    const season = seasonOf(this.view.day);
    // 地面（含遠山、草地、院區、道路）
    this.groundS?.destroy();
    this.groundS = new Sprite(groundTexture({ w: MAP_W, h: MAP_H, horizon: HORIZON, yard: YARD, seed: this.site ? hashStr(this.site.id) % 97 : 3, season }));
    this.world.addChildAt(this.groundS, this.world.getChildIndex(this.townDark));
    // 小鎮：日間貼圖＋亮燈貼圖（依 lamp 淡入）
    for (const b of L.town) {
      const d = this.spr(buildingTexture(b.i, false), b.x, b.y, this.townDark);
      d.tint = b.y < 88 ? 0xc3cbe0 : 0xffffff; // 後排稍遠、偏藍
      const lit = this.spr(buildingTexture(b.i, true), b.x, b.y, this.townLit);
      lit.alpha = 0;
      this.litTowns.push(lit);
    }
    // 雲
    for (let i = 0; i < 7; i++) {
      const s = new Sprite(cloudTexture(i));
      s.anchor.set(0, 0.5);
      this.cloudsL.addChild(s);
      this.clouds.push({ s, x: rnd(i + 3) * (MAP_W + 60) - 30, sp: 2 + rnd(i + 9) * 4 });
      s.y = 8 + rnd(i + 5) * 34;
    }
    // 植被（中景）
    for (const p of L.props) {
      if (p.kind === "tree") this.spr(treeTexture(p.v), p.x, p.y);
      else if (p.kind === "bush") this.spr(bushTexture(), p.x, p.y);
      else this.spr(rockTexture(), p.x, p.y);
    }
    // 電塔與電線
    for (const p of L.pylons) this.spr(pylonTexture(), p.x, p.y);
    this.wiresG.clear();
    for (const w of L.wires) {
      const pts = wirePoints(w);
      this.wiresG.moveTo(pts[0]!.x, pts[0]!.y);
      for (const q of pts.slice(1)) this.wiresG.lineTo(q.x, q.y);
      this.wiresG.stroke({ color: 0x2b303b, width: 1, alpha: 0.9 });
    }
    // 變電所與貨櫃
    this.spr(substationTexture(), SUBST.x + 18, SUBST.y + 30);
    this.beacon = this.spr(puffTexture(0xef4444), SUBST.x + 18, SUBST.y + 12);
    this.beacon.alpha = 0;
    this.beacon.scale.set(0.6);
    this.beacon.zIndex = 999;
    L.containers.forEach((c, i) => {
      this.spr(containerTexture(0x3b82c4), c.x + 12, c.y + 13);
      const led = new Graphics();
      led.position.set(c.x + 4, c.y + 8);
      led.zIndex = c.y + 14;
      this.objects.addChild(led);
      this.leds.push({ s: led, i });
    });
    // 機組
    for (const p of L.panels) this.panels.push(this.spr(panelRowTexture(), p.x, p.y));
    for (const p of L.yardProps) this.spr(p.kind === "hut" ? hutTexture() : crateTexture(p.v), p.x, p.y);
    // 地面電纜溝：各列太陽能板接到變電所
    for (const p of L.panels) this.wiresG.moveTo(p.x + 30, p.y - 2).lineTo(SUBST.x - 4, p.y - 2).lineTo(SUBST.x - 4, SUBST.y + 40).stroke({ color: 0x5a554a, width: 1, alpha: 0.8 });
    for (const p of L.turbines) {
      this.spr(towerTexture(), p.x, p.y);
      const b = this.spr(bladeTexture(0), p.x - 1, p.y - 34, this.objects, 0.5, 0.5);
      b.zIndex = p.y + 1;
      this.blades.push({ s: b, a: rnd(p.x) * BLADE_FRAMES, flip: 1 });
    }
    for (const p of L.hydro) {
      this.spr(powerhouseTexture(), p.x, p.y);
      const w = this.spr(wheelTexture(0), p.x + 27, p.y - 2, this.objects, 0.5, 0.5);
      w.zIndex = p.y + 1;
      this.wheels.push(w);
    }
    for (const p of L.geo) {
      this.spr(coolingTowerTexture(), p.x, p.y);
      this.spr(wellTexture(), p.x + 18, p.y + 4);
      this.emitters.push({ x: p.x, y: p.y - 24, kind: "steam", on: () => true });
    }
    for (const p of L.bio) {
      this.spr(bioShedTexture(), p.x, p.y);
      this.emitters.push({ x: p.x + 11, y: p.y - 32, kind: "smoke", on: () => this.bioOn() });
    }
    if (L.hydro.length > 0 && L.stream) {
      const g = new Graphics();
      g.zIndex = L.stream.y;
      this.objects.addChild(g);
      this.streamTiles = g;
    }
    // 預定地（施工中）：錐桶、告示牌、鷹架框
    if (this.site) {
      L.builds.forEach((p, i) => {
        this.spr(signTexture(), p.x, p.y);
        this.spr(coneTexture(), p.x - 14, p.y);
        this.spr(coneTexture(), p.x + 14, p.y);
        const g = new Graphics();
        g.rect(p.x - 20, p.y - 22, 40, 22).stroke({ color: 0xfbbf24, width: 1, alpha: 0.8 });
        g.zIndex = p.y - 1;
        this.objects.addChild(g);
        void i;
      });
    } else {
      // 空場址：預定地標誌與錐桶，招牌
      for (let i = 0; i < 4; i++) this.spr(coneTexture(), YARD.x + 20 + i * 52, YARD.y + 30);
      this.spr(signTexture(), YARD.x + 100, YARD.y + 44);
    }
    // 桿與路燈（院區邊緣），夜間發光
    for (let i = 0; i < 5; i++) {
      const px = YARD.x + 10 + i * 48;
      this.spr(poleTexture(), px, YARD.y + YARD.h + 4);
      const gl = this.spr(getGlowTexture(), px, YARD.y + YARD.h - 14, this.glowL, 0.5, 0.5);
      gl.blendMode = "add";
      gl.tint = 0xffd77a;
      gl.scale.set(0.55);
      gl.alpha = 0;
      this.lampGlows.push({ s: gl, k: 1 });
    }
    // 變電所與小鎮的光暈
    const sg = this.spr(getGlowTexture(), SUBST.x + 18, SUBST.y + 18, this.glowL, 0.5, 0.5);
    sg.blendMode = "add";
    sg.tint = 0xfff0b0;
    sg.scale.set(0.9);
    sg.alpha = 0;
    this.lampGlows.push({ s: sg, k: 0.9 });
    const tg = this.spr(getGlowTexture(), 274, 78, this.glowL, 0.5, 0.5);
    tg.blendMode = "add";
    tg.tint = 0xffc870;
    tg.scale.set(2.4);
    tg.alpha = 0;
    this.lampGlows.push({ s: tg, k: 0.45 });
    // 巡檢人員（沿院區走道）與卡車
    const wp = [
      [{ x: YARD.x + 30, y: YARD.y + YARD.h + 2 }, { x: YARD.x + 150, y: YARD.y + YARD.h + 2 }],
      [{ x: SUBST.x - 6, y: SUBST.y + 36 }, { x: SUBST.x + 14, y: SUBST.y + 62 }, { x: YARD.x + 60, y: YARD.y + YARD.h - 2 }],
      [{ x: YARD.x + 20, y: YARD.y + 14 }, { x: YARD.x + 150, y: YARD.y + 14 }],
    ];
    wp.forEach((pts, i) => {
      const s = new Sprite(getPersonTexture(7 + i * 5, "idle", true));
      s.anchor.set(0.5, 1);
      s.position.set(pts[0]!.x, pts[0]!.y);
      this.objects.addChild(s);
      this.walkers.push({ s, pts, i: 0, t: 0, speed: 9 + i * 2, wait: rnd(i) * 3 });
    });
    this.truck = this.spr(truckTexture(0), -40, ROAD_Y + 9);
    this.truck.zIndex = ROAD_Y + 9;
    this.truckX = -40;
    // 鳥
    for (let i = 0; i < 4; i++) {
      const s = new Sprite(birdTexture(0));
      s.anchor.set(0.5);
      this.front.addChild(s);
      this.birds.push({ s, x: rnd(i + 20) * MAP_W, y: 14 + rnd(i + 30) * 30, vx: 8 + rnd(i) * 8, ph: rnd(i + 40) * 6 });
    }
    // 前景植被（壓住畫面底緣，製造縱深）
    for (const [x, y, k] of [[12, MAP_H - 2, 0], [34, MAP_H, 1], [300, MAP_H - 2, 2], [278, MAP_H, 0]] as const) {
      const s = this.spr(treeTexture(k), x, y, this.front);
      s.scale.set(1.6);
    }
    for (let i = 0; i < 9; i++) this.spr(bushTexture(), 6 + i * 36 + (i % 3) * 5, MAP_H - 1, this.front);
  }

  private bioOn(): boolean {
    const h = Math.min(23, Math.floor(this.input.hourF));
    return (this.view.spot[h] ?? 0) > 14;
  }

  // ───────── 每幀 ─────────
  private tick(dt: number): void {
    if (!this.app) return;
    this.t += dt;
    // 效能分級：連續掉幀就減少粒子與雨絲
    this.slow = this.app.ticker.FPS < 30 ? this.slow + dt : Math.max(0, this.slow - dt);
    this.perf = this.slow > 3 ? 2 : this.slow > 1.5 ? 1 : 0;
    this.fit();
    const hourF = this.input.hourF;
    const minute = hourF * 60;
    const h = Math.min(23, Math.floor(hourF));
    const w = weatherAt(this.view.day, h);
    const dw = dayWeather(this.view.day);
    const storm = w.kind === "storm";
    const tint = dayTint(minute);
    const lamp = lampWithWeather(minute, w.kind);
    const night = Math.min(1, tint.alpha / 0.45);
    this.drawSky(night, tint, w.kind);
    this.drawCelestial(hourF, night, w.kind);
    this.moveClouds(dt, w.kind, night);
    const fr = this.site ? this.fracs.get(this.site.id) : undefined;
    this.animateUnits(dt, h, fr, storm, night);
    this.animateTown(lamp);
    this.animateWalkers(dt, lamp);
    this.animateTruck(dt);
    this.animateBirds(dt, w.kind, night);
    this.animateParticles(dt);
    this.drawFlow(h);
    this.drawWeather(dt, w.kind);
    this.drawEvent();
    // 夜色與光暈
    this.nightG.clear();
    this.nightG.rect(0, 0, MAP_W, MAP_H).fill({ color: tint.color, alpha: Math.min(0.62, tint.alpha + (w.kind === "storm" ? 0.1 : w.kind === "rain" ? 0.05 : 0)) });
    for (const g of this.lampGlows) g.s.alpha = lamp * g.k * (0.85 + 0.15 * Math.sin(this.t * 3 + g.s.x));
    // 警示燈：颱風（含接近）或棄電
    const gen = this.view.gen[h] ?? 0;
    const out = this.view.out[h] ?? 0;
    const warn = storm || dw.typhoon !== undefined || (gen > 0 && out < gen * 0.95);
    if (this.beacon) this.beacon.alpha = warn ? (Math.sin(this.t * 6) > 0 ? 1 : 0.15) : 0;
  }

  private drawSky(night: number, tint: { color: number; alpha: number }, kind: string): void {
    const top = mix(0x4b9be3, 0x0b1230, night);
    let bottom = mix(0xc4e6f8, 0x1d2352, night);
    if (tint.alpha > 0.05 && tint.alpha < 0.32) bottom = mix(bottom, tint.color, 0.55); // 日出日落染色
    const grey = kind === "clear" ? 0 : kind === "cloudy" ? 0.3 : kind === "rain" ? 0.5 : 0.7;
    const g = this.sky;
    g.clear();
    const bands = 14;
    for (let i = 0; i < bands; i++) g.rect(0, (i * (HORIZON + 6)) / bands, MAP_W, (HORIZON + 6) / bands + 1).fill(mix(mix(top, bottom, i / (bands - 1)), 0x59616e, grey * 0.8));
  }

  private drawCelestial(hourF: number, night: number, kind: string): void {
    const g = this.celestial;
    g.clear();
    if (night > 0.35) for (let i = 0; i < 40; i++) g.rect(Math.round(rnd(i) * MAP_W), Math.round(rnd(i + 70) * 50), 1, 1).fill({ color: 0xffffff, alpha: (night - 0.3) * (0.5 + 0.5 * Math.sin(this.t * 2 + i)) });
    const sunT = (hourF - 6) / 12;
    if (sunT > -0.04 && sunT < 1.04 && (kind === "clear" || kind === "cloudy")) {
      const x = 20 + sunT * 280;
      const y = 56 - Math.sin(Math.PI * Math.min(1, Math.max(0, sunT))) * 40;
      g.circle(Math.round(x), Math.round(y), 8).fill({ color: 0xfff1b0, alpha: 0.25 });
      g.circle(Math.round(x), Math.round(y), 5).fill(0xffe9a0);
      g.circle(Math.round(x) - 1, Math.round(y) - 1, 3).fill(0xfff7d0);
    }
    const mh = hourF < 6 ? hourF + 24 : hourF;
    const mt = (mh - 18) / 12;
    if (mt > 0 && mt < 1 && (kind === "clear" || kind === "cloudy")) {
      const x = 20 + mt * 280;
      const y = 52 - Math.sin(Math.PI * mt) * 34;
      g.circle(Math.round(x), Math.round(y), 5).fill(0xe8ecf4);
      g.circle(Math.round(x) + 2, Math.round(y) - 1, 4).fill(mix(0x1d2352, 0x0b1230, 0.5));
    }
  }

  private moveClouds(dt: number, kind: string, night: number): void {
    const n = kind === "clear" ? 2 : kind === "cloudy" ? 5 : 7;
    this.clouds.forEach((c, i) => {
      c.s.visible = i < n;
      c.x = (c.x + dt * c.sp * (kind === "storm" ? 5 : 1) + 80) % (MAP_W + 80) - 80;
      c.s.x = Math.round(c.x);
      c.s.tint = mix(mix(0xffffff, 0xaab4c6, kind === "clear" ? 0 : 0.5), 0x4a5170, night * 0.8 + (kind === "storm" ? 0.3 : 0));
      c.s.alpha = kind === "clear" ? 0.85 : 0.95;
    });
  }

  private animateUnits(dt: number, h: number, fr: ReturnType<typeof siteDayFracs> | undefined, storm: boolean, night: number): void {
    const solar = fr?.get("solar");
    const sf = solar?.hours[h] ?? 0;
    for (const p of this.panels) p.tint = mix(0x6f7a99, 0xffffff, Math.min(1, sf * 1.4 + (1 - night) * 0.15));
    const wind = fr?.get("wind");
    const wf = wind?.hours[h] ?? 0;
    const parked = storm || (wind?.parkedHours[h] ?? false);
    for (const b of this.blades) {
      const speed = parked ? 0 : 0.6 + wf * 9;
      b.a = (b.a + speed * dt) % BLADE_FRAMES;
      b.s.texture = bladeTexture(Math.floor(b.a));
    }
    const hy = fr?.get("hydro");
    const hf = hy?.hours[h] ?? 0.5;
    const wheelA = (this.t * (1.5 + hf * 4)) % WHEEL_FRAMES;
    for (const w of this.wheels) w.texture = wheelTexture(Math.floor(wheelA));
    if (this.streamTiles && this.layout.stream) {
      const s = this.layout.stream;
      const g = this.streamTiles;
      g.clear();
      g.rect(s.x, s.y, s.w, s.h).fill(0x3a7fc0);
      g.rect(s.x, s.y, s.w, 1).fill(0x1f4f86);
      g.rect(s.x, s.y + s.h - 1, s.w, 1).fill(0x5aa0dc);
      for (let i = 0; i < s.w; i += 7) {
        const x = (i + this.t * (14 + hf * 18)) % s.w;
        g.rect(s.x + x, s.y + 2 + ((i / 7) % 3) * 2, 3, 1).fill({ color: 0xcfe9ff, alpha: 0.85 });
      }
    }
    // 蓄電燈號與電量
    const bh = this.bat[h] ?? { soc: 0.2, mode: "idle" as const };
    for (const l of this.leds) {
      const g = l.s;
      g.clear();
      const col = bh.mode === "charge" ? 0x38bdf8 : bh.mode === "discharge" ? 0xfb923c : 0x4ade80;
      g.rect(0, 0, 2, 2).fill(col);
      g.rect(3, 0, 2, 2).fill(Math.sin(this.t * 4 + l.i) > 0 ? col : 0x27313f);
      g.rect(6, 0, 10, 2).fill(0x111827);
      g.rect(6, 0, Math.round(10 * bh.soc), 2).fill(col);
    }
  }

  private animateTown(lamp: number): void {
    this.litTowns.forEach((s, i) => (s.alpha = Math.min(1, lamp * 1.1) * (0.9 + 0.1 * Math.sin(this.t * 2 + i))));
  }

  private animateWalkers(dt: number, lamp: number): void {
    void lamp;
    for (const w of this.walkers) {
      if (w.wait > 0) {
        w.wait -= dt;
        w.s.texture = getPersonTexture(7, "idle", true);
        continue;
      }
      const a = w.pts[w.i]!;
      const b = w.pts[(w.i + 1) % w.pts.length]!;
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      w.t += (dt * w.speed) / len;
      if (w.t >= 1) {
        w.t = 0;
        w.i = (w.i + 1) % w.pts.length;
        w.wait = 2 + rnd(w.i + w.s.x) * 4;
      }
      w.s.x = Math.round(a.x + (b.x - a.x) * w.t);
      w.s.y = Math.round(a.y + (b.y - a.y) * w.t);
      w.s.scale.x = b.x < a.x ? -1 : 1;
      w.s.zIndex = w.s.y;
      w.s.texture = getPersonTexture(7 + w.pts.length * 5, Math.floor(this.t * 5) % 2 ? "stepA" : "stepB", true);
    }
  }

  private animateTruck(dt: number): void {
    if (!this.truck) return;
    this.truckX += dt * 22;
    if (this.truckX > MAP_W + 60) this.truckX = -60 - rnd(Math.floor(this.t)) * 220;
    this.truck.x = Math.round(this.truckX);
    this.truck.texture = truckTexture(Math.floor(this.t * 6));
  }

  private animateBirds(dt: number, kind: string, night: number): void {
    for (const b of this.birds) {
      b.s.visible = kind === "clear" || kind === "cloudy" ? night < 0.6 : false;
      b.x += b.vx * dt;
      if (b.x > MAP_W + 10) b.x = -10;
      b.s.x = Math.round(b.x);
      b.s.y = Math.round(b.y + Math.sin(this.t * 1.5 + b.ph) * 4);
      b.s.texture = birdTexture(Math.floor(this.t * 5 + b.ph) % 2);
    }
  }

  private animateParticles(dt: number): void {
    const cap = this.perf === 0 ? 40 : this.perf === 1 ? 24 : 12;
    for (const e of this.emitters) {
      if (this.puffs.length < cap && e.on() && rnd(this.t * 7 + e.x) < dt * 2.2) {
        const s = new Sprite(puffTexture(e.kind === "steam" ? 0xf1f5f9 : 0x9ca3af));
        s.anchor.set(0.5);
        s.position.set(e.x, e.y);
        s.zIndex = 900;
        this.objects.addChild(s);
        this.puffs.push({ s, age: 0, life: 2.4 + rnd(this.t + e.x) * 1.2, vx: 3 + rnd(e.x) * 5, vy: -(8 + rnd(e.y) * 6) });
      }
    }
    this.puffs = this.puffs.filter((p) => {
      p.age += dt;
      if (p.age > p.life) {
        p.s.destroy();
        return false;
      }
      p.s.x += p.vx * dt;
      p.s.y += p.vy * dt;
      p.s.scale.set(0.6 + (p.age / p.life) * 0.9);
      p.s.alpha = 0.8 * (1 - p.age / p.life);
      return true;
    });
  }

  private drawFlow(h: number): void {
    const g = this.flowG;
    g.clear();
    const gen = this.view.out[h] ?? 0;
    const peak = Math.max(1, ...this.view.out);
    const exp = this.site && this.site.units.length > 0 ? Math.min(1, 0.2 + gen / peak) : 0;
    if (exp <= 0) return;
    const tone = priceTone(this.view.spot[h] ?? 20, this.view.avg);
    // 沿路徑：場內集電（各機組到變電所）與高壓線（變電所到小鎮）
    const path = this.layout.flow.flatMap((p, i, a) => (i === 0 ? [] : wirePoints({ a: a[i - 1]!, b: p, sag: i === 1 ? 5 : 4 }, 10)));
    const total = path.length;
    const n = Math.max(2, Math.round(exp * 10));
    for (let i = 0; i < n; i++) {
      const q = path[Math.floor(((this.t * (0.5 + exp) * 0.35 + i / n) % 1) * (total - 1))]!;
      g.rect(Math.round(q.x) - 1, Math.round(q.y) - 1, 2, 2).fill(tone);
      g.rect(Math.round(q.x) - 2, Math.round(q.y) - 2, 4, 4).fill({ color: tone, alpha: 0.25 });
    }
    // 場內：從每個機組沿地面小線流向變電所
    const sources = [...this.layout.panels.slice(0, 8), ...this.layout.turbines, ...this.layout.hydro, ...this.layout.geo, ...this.layout.bio];
    for (let i = 0; i < sources.length; i += 2) {
      const s = sources[i]!;
      const p = (this.t * 0.4 + i * 0.17) % 1;
      const x = s.x + (SUBST.x + 4 - s.x) * p;
      const y = s.y + 2 + (SUBST.y + 34 - s.y - 2) * p;
      g.rect(Math.round(x), Math.round(y), 1, 1).fill({ color: tone, alpha: 0.9 });
    }
  }

  /** 事件與停機的畫面反應：看得到「出事了」，細節在事件卡 */
  private drawEvent(): void {
    const g = this.evG;
    g.clear();
    const t = this.t;
    const L = this.layout;
    const blink = Math.sin(t * 6) > 0;
    const mark = (x: number, y: number, color: number): void => {
      const yy = Math.round(y + Math.sin(t * 4 + x) * 2);
      g.roundRect(x - 5, yy - 10, 11, 11, 2).fill(color);
      g.rect(x, yy - 8, 1, 4).fill(0xffffff);
      g.rect(x, yy - 3, 1, 2).fill(0xffffff);
    };
    const units = [...L.panels.slice(0, 4), ...L.turbines, ...L.hydro, ...L.geo, ...L.bio];
    switch (this.input.ev) {
      case "heat":
        for (let i = 0; i < 18; i++) {
          const y = YARD.y + YARD.h - ((t * 12 + i * 11) % YARD.h);
          for (let k = 0; k < 8; k++) g.rect(Math.round(YARD.x + ((i * 53) % YARD.w) + Math.sin(k + t * 3) * 2), Math.round(y - k), 1, 1).fill({ color: 0xff9a5a, alpha: 0.5 });
        }
        break;
      case "cold":
        for (let i = 0; i < 70; i++) g.rect(Math.round((rnd(i) * MAP_W + Math.sin(t + i) * 6 + t * 5) % MAP_W), Math.round((rnd(i + 90) * MAP_H + t * 14) % MAP_H), 2, 2).fill({ color: 0xffffff, alpha: 0.85 });
        break;
      case "typhoon":
        for (let i = 0; i < 14; i++) g.rect(Math.round((rnd(i + 7) * MAP_W + t * 140) % MAP_W), Math.round(30 + rnd(i + 17) * 120 + Math.sin(t * 9 + i) * 8), 3, 2).fill(i % 2 ? 0x7c5a3a : 0x4b7a3a);
        for (let i = 0; i < 40; i++) g.rect(Math.round((rnd(i + 200) * MAP_W + t * 220) % MAP_W), Math.round((rnd(i + 300) * MAP_H + t * 160) % MAP_H), 6, 1).fill({ color: 0xcfe3ff, alpha: 0.5 });
        break;
      case "hail":
        for (let i = 0; i < 40; i++) g.circle(Math.round(rnd(i) * MAP_W), Math.round((rnd(i + 50) * MAP_H + t * 190) % MAP_H), 1.5).fill(0xe8f4ff);
        break;
      case "inverter":
        for (let i = 0; i < 10; i++) if (Math.sin(t * 11 + i * 3) > 0.3) g.rect(Math.round(SUBST.x + 6 + rnd(i + Math.floor(t * 8)) * 30), Math.round(SUBST.y + 4 + rnd(i * 3 + Math.floor(t * 8)) * 24), 2, 2).fill(0xfff36b);
        mark(SUBST.x + 18, SUBST.y - 2, 0xe05a5a);
        break;
      case "blackout":
        g.rect(0, 0, MAP_W, MAP_H).fill({ color: 0x000000, alpha: Math.sin(t * 7) > 0.2 ? 0.5 : 0.1 });
        mark(SUBST.x + 18, SUBST.y - 2, 0xe05a5a);
        break;
      case "oppose":
        for (let i = 0; i < 5; i++) {
          const x = 40 + i * 14;
          const y = ROAD_Y - 2 + Math.round(Math.sin(t * 5 + i));
          g.rect(x, y - 6, 3, 6).fill(0x33415f);
          g.rect(x, y - 9, 3, 3).fill(0xf2c9a0);
          g.rect(x + 3, y - 16, 1, 12).fill(0x8a6a4a);
          g.rect(x - 1, y - 20, 9, 6).fill(0xfff3d0);
          g.rect(x + 1, y - 18, 5, 1).fill(0xc0392b);
        }
        break;
      case "curtail":
      case "gridreview":
        mark(SUBST.x + 18, SUBST.y - 2, blink ? 0xf59e0b : 0xb45309);
        for (const w of L.pylons) mark(w.x, w.y - 30, 0xf59e0b);
        break;
      case "fuel":
        for (const p of L.bio) mark(p.x, p.y - 34, 0xe05a5a);
        if (L.bio.length === 0) mark(YARD.x + YARD.w / 2, YARD.y + 10, 0xe05a5a);
        break;
      case "drought":
        for (const p of [...L.hydro, ...L.geo]) mark(p.x + 10, p.y - 28, 0xb45309);
        break;
      case "fitcut":
      case "fipcut":
      case "credit":
      case "green":
      case "subsidy": {
        // 公文／來訪：院區上方一封晃動的信
        const x = YARD.x + YARD.w / 2;
        const y = Math.round(YARD.y + 2 + Math.sin(t * 3) * 3);
        g.rect(x - 11, y - 8, 22, 15).fill(this.input.ev === "green" || this.input.ev === "subsidy" ? 0x86efac : 0xfde68a);
        g.moveTo(x - 11, y - 8).lineTo(x, y + 1).lineTo(x + 11, y - 8).stroke({ color: 0x6b5a2a, width: 1 });
        break;
      }
    }
    if (this.input.esg) {
      const x = YARD.x + 2;
      g.rect(x, YARD.y - 18, 1, 18).fill(0xdfe3ee);
      g.rect(x + 1, YARD.y - 18 + Math.round(Math.sin(t * 3)), 12, 7).fill(0x22c55e);
      g.circle(x + 7, YARD.y - 14, 2).fill(0xffffff);
    }
    if (this.input.vpp) {
      for (let i = 0; i < 3; i++) {
        const k = (t * 0.7 + i / 3) % 1;
        g.circle(SUBST.x + 18, SUBST.y, 4 + k * 22).stroke({ color: 0x7dd3fc, width: 1, alpha: 1 - k });
      }
    }
    if (this.input.supply) {
      for (let i = 0; i < 6; i++) {
        const k = (t * 0.35 + i / 6) % 1;
        g.rect(Math.round(SUBST.x + 36 + (300 - SUBST.x - 36) * k), Math.round(SUBST.y + 24 - 44 * k), 3, 3).fill(0x4ade80);
      }
    }
    if (this.input.down) {
      for (const p of units) mark(p.x, p.y - 20, 0x64748b);
      for (let i = 0; i < 8; i++) g.rect(YARD.x + i * 12, YARD.y + YARD.h - 6, 6, 5).fill(i % 2 ? 0x1f2937 : 0xfbbf24);
    }
  }

  private drawWeather(dt: number, kind: string): void {
    void dt;
    const g = this.weatherG;
    g.clear();
    const cfg = FX[kind as keyof typeof FX] ?? FX.clear;
    const n = Math.round(cfg.drops * (this.perf === 0 ? 1 : this.perf === 1 ? 0.6 : 0.35) * 1.4);
    for (let i = 0; i < n; i++) {
      const sp = cfg.speed * 0.8;
      const x = (rnd(i + 200) * (MAP_W + 60) + this.t * sp * cfg.slant) % (MAP_W + 60) - 30;
      const y = (rnd(i + 400) * MAP_H + this.t * sp) % MAP_H;
      const l = 3 + Math.round(cfg.slant * 4);
      g.rect(Math.round(x), Math.round(y), 1, l).fill({ color: 0xcfe3ff, alpha: 0.55 });
    }
    if (cfg.flash && Math.sin(this.t * 2.1) > 0.97) g.rect(0, 0, MAP_W, MAP_H).fill({ color: 0xffffff, alpha: 0.35 });
  }
}

function hashStr(x: string): number {
  let h = 2166136261;
  for (let i = 0; i < x.length; i++) h = Math.imul(h ^ x.charCodeAt(i), 16777619);
  return h >>> 0;
}
