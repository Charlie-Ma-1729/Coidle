// 物流調度室的動態場景（Pixi，像素風側視圖）：碼頭四個卸貨口、冷鏈倉庫、辦公室與調度警示燈、停車場、道路；
// 車隊進出倒車卸貨、員工搬貨、叉車、雲與鳥與貓，日夜（窗燈、路燈、車頭燈）、雨雪暴風、事件警示。
// 沿用商場舞台的做法：整數倍放大、ResizeObserver、進到事業頁才載入 Pixi；人物用 getPersonTexture（staff）。
import "pixi.js/unsafe-eval";
import { lifeBegin, lifeEnd, retireApp } from "../../ui/pixiLife";
import { Application, Container, Graphics, Sprite, Texture } from "pixi.js";
import { lampWithWeather, stageTint } from "../../stage/lighting";
import { getBubbleTexture, getGlowTexture, getPersonTexture, mix } from "../../stage/sprites";
import { BAYS, BAY_W, DOOR_TOP, PLATFORM_Y, STAGE_H, STAGE_W, TRUCK_STYLE } from "./LogisticsStage.geo";
import { Depot, type StageInput } from "./LogisticsStage.sim";
import { getBackdrop, getCartonTexture, getForkliftTextures, getPalletTexture, getPuffTexture, getTruckTexture } from "./LogisticsSprites";

const rn = (n: number): number => Math.round(n);

export class LogisticsStage {
  private app!: Application;
  private world = new Container();
  private sky = new Graphics();
  private far = new Container();
  private backdrop = new Sprite();
  private inside = new Container();
  private doors = new Graphics();
  private actors = new Container({ sortableChildren: true });
  private fx = new Graphics();
  private glows = new Container();
  private night = new Graphics();
  private flash = new Graphics();
  private bubble = new Sprite();
  private depot = new Depot();
  private input: StageInput | null = null;
  private minute = 14 * 60;
  private t = 0;
  private destroyed = false;
  private ro: ResizeObserver | null = null;
  private door = BAYS.map(() => 0);
  private drops: { x: number; y: number; v: number }[] = [];
  private flashLeft = 0;
  private nextFlash = 6;
  private palletsKey = "";
  private pool = new Map<string, Sprite[]>();

  private constructor(private host: HTMLElement) {}

  static async create(host: HTMLElement): Promise<LogisticsStage> {
    const s = new LogisticsStage(host);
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
    const bd = getBackdrop();
    s.backdrop.texture = bd.texture;
    s.bubble.texture = getBubbleTexture("exclaim", "urgent");
    s.bubble.anchor.set(0.5, 1);
    s.bubble.visible = false;
    s.world.addChild(s.sky, s.far, s.backdrop, s.inside, s.doors, s.actors, s.fx, s.glows, s.night, s.bubble, s.flash);
    s.glows.blendMode = "add";
    // 夜裡的光暈不要溢出舞台
    const clip = new Graphics().rect(0, 0, STAGE_W, STAGE_H).fill(0xffffff);
    s.world.addChild(clip);
    s.world.mask = clip;
    app.stage.addChild(s.world);
    app.ticker.add((t) => s.tick(t.deltaMS / 1000));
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
    if (this.app) {
      retireApp(this.app, true, { children: true });
    }
  }

  private fit(): void {
    if (!this.app) return;
    const sw = this.app.screen.width;
    const sh = this.app.screen.height;
    const raw = Math.min(sw / STAGE_W, sh / STAGE_H);
    const scale = raw >= 1 ? Math.floor(raw * 4) / 4 : raw;
    this.world.scale.set(scale);
    this.world.position.set(Math.round((sw - STAGE_W * scale) / 2), Math.round((sh - STAGE_H * scale) / 2));
  }

  /** 取得 n 個可重用的 Sprite（每一幀重新排列） */
  private sprites(key: string, n: number, parent: Container, setup?: (s: Sprite) => void): Sprite[] {
    let list = this.pool.get(key);
    if (!list) {
      list = [];
      this.pool.set(key, list);
    }
    while (list.length < n) {
      const s = new Sprite();
      setup?.(s);
      parent.addChild(s);
      list.push(s);
    }
    list.forEach((s, i) => (s.visible = i < n));
    return list;
  }

  private tick(dt: number): void {
    const inp = this.input;
    if (!inp || !this.app) return;
    dt = Math.min(dt, 0.1);
    this.t += dt;
    this.minute = (this.minute + (dt * 6) / 60) % 1440; // 和遊戲同速
    const live: StageInput = { ...inp, minute: this.minute };
    this.fit();
    this.depot.update(dt, live);
    this.draw(live, dt);
  }

  // ───────── 繪製 ─────────

  private draw(inp: StageInput, dt: number): void {
    const lamp = lampWithWeather(inp.minute, inp.weather);
    const day = 1 - Math.min(1, lamp);
    const bd = getBackdrop();
    this.drawSky(inp, day);
    this.drawClouds(inp, day);
    this.drawInside(inp);
    this.drawDoors(dt);
    this.drawActors(inp, lamp);
    this.drawFx(inp, dt, lamp, bd);
    this.drawLights(inp, lamp, bd);
    const tint = stageTint(inp.minute, 0, 24, inp.weather);
    this.night.clear().rect(0, 0, STAGE_W, STAGE_H).fill({ color: tint.color, alpha: Math.min(0.52, tint.alpha) });
  }

  private drawSky(inp: StageInput, day: number): void {
    const g = this.sky;
    g.clear();
    const top = mix(0x0b1030, inp.weather === "clear" ? 0x6fb4e8 : 0x8a9ab0, day);
    const bot = mix(0x1a1f45, inp.weather === "clear" ? 0xcfe8f5 : 0xb8c4d0, day);
    const dusk = lampWithWeather(inp.minute, "clear") > 0.2 && lampWithWeather(inp.minute, "clear") < 0.9 ? 0.3 : 0;
    const bands = 10;
    for (let i = 0; i < bands; i++) g.rect(0, (i * 130) / bands, STAGE_W, 130 / bands + 1).fill(mix(mix(top, bot, i / (bands - 1)), 0xf09060, dusk * (i / bands)));
    const starry = lampWithWeather(inp.minute, "clear");
    if (starry > 0.45 && inp.weather !== "storm") for (let i = 0; i < 40; i++) g.rect((i * 97) % STAGE_W, (i * 53) % 70, 1, 1).fill({ color: 0xffffff, alpha: (starry - 0.4) * (0.5 + 0.5 * Math.sin(this.t * 2 + i)) });
    const h = inp.minute / 60;
    const prog = Math.max(0, Math.min(1, (h - 6) / 13));
    if (h >= 6 && h < 19) g.circle(30 + prog * (STAGE_W - 60), 56 - Math.sin(prog * Math.PI) * 40, 8).fill({ color: 0xffe28a, alpha: inp.weather === "clear" ? 0.95 : 0.4 });
    else g.circle(330, 26, 7).fill({ color: 0xe8ecff, alpha: 0.9 }).circle(333, 24, 6).fill({ color: mix(0x0b1030, 0x1a1f45, 0.5) });
  }

  private drawClouds(inp: StageInput, day: number): void {
    const list = this.sprites("cloud", this.depot.clouds.length, this.far, (s) => (s.texture = Texture.WHITE));
    const col = mix(0x40466a, inp.weather === "storm" ? 0x6a7080 : 0xf4f8ff, inp.weather === "storm" ? 0.5 : day);
    this.depot.clouds.forEach((c, i) => {
      const s = list[i]!;
      s.tint = col;
      s.alpha = inp.weather === "clear" ? 0.8 : 0.95;
      s.position.set(rn(c.x), rn(c.y));
      s.width = c.w;
      s.height = 7;
    });
    // 小鳥（白天才有）
    const birds = this.sprites("bird", day > 0.4 && inp.weather !== "storm" ? this.depot.birds.length : 0, this.far, (s) => (s.texture = Texture.WHITE));
    this.depot.birds.forEach((b, i) => {
      const s = birds[i];
      if (!s || !s.visible) return;
      s.tint = 0x2a2e44;
      s.position.set(rn(b.x), rn(b.y + Math.sin(b.ph) * 2));
      s.width = 3;
      s.height = Math.sin(b.ph * 2) > 0 ? 1 : 2;
    });
  }

  /** 倉庫裡的貨：依使用率擺棧板，門打開才看得到 */
  private drawInside(inp: StageInput): void {
    const dry = inp.warehouses.find((w) => w.id === "wh_dry");
    const fill = dry ? Math.max(0.25, dry.fill) : 0.18;
    const key = `${Math.round(fill * 10)}`;
    if (key === this.palletsKey) return;
    this.palletsKey = key;
    this.inside.removeChildren();
    BAYS.forEach((bx, bi) => {
      for (let row = 0; row < 3; row++) {
        for (let k = 0; k < 2; k++) {
          const hv = (bi * 13 + row * 7 + k * 5) % 10;
          if (hv / 10 > fill) continue;
          const s = new Sprite(getPalletTexture());
          s.position.set(bx - BAY_W / 2 + 4 + k * 17, DOOR_TOP + 12 + row * 15 - 8 + 0);
          this.inside.addChild(s);
        }
      }
    });
  }

  private drawDoors(dt: number): void {
    const g = this.doors;
    g.clear();
    BAYS.forEach((bx, bi) => {
      const busy = this.depot.trucks.some((t) => t.bay === bi && (t.state === "loading" || t.state === "docking"));
      const goal = busy ? 1 : 0;
      this.door[bi] = this.door[bi]! + Math.sign(goal - this.door[bi]!) * Math.min(Math.abs(goal - this.door[bi]!), dt * 1.2);
      const closedH = (PLATFORM_Y - DOOR_TOP) * (1 - this.door[bi]!);
      if (closedH < 1) return;
      const x0 = bx - BAY_W / 2;
      g.rect(x0, DOOR_TOP, BAY_W, closedH).fill(0xaeb6c6);
      for (let y = DOOR_TOP + 3; y < DOOR_TOP + closedH; y += 4) g.rect(x0, y, BAY_W, 1).fill({ color: 0x7e8798, alpha: 0.9 });
      g.rect(x0, DOOR_TOP + closedH - 2, BAY_W, 2).fill(0x5a6074);
      g.rect(bx - 2, DOOR_TOP + closedH - 5, 4, 2).fill(0xf0b429);
    });
  }

  private drawActors(inp: StageInput, lamp: number): void {
    const d = this.depot;
    // 依 y 排序（遠的先畫）
    type Item = { y: number; kind: "truck" | "worker" | "fork" | "cat"; i: number };
    const items: Item[] = [];
    d.trucks.forEach((t, i) => items.push({ y: t.y, kind: "truck", i }));
    d.workers.forEach((w, i) => items.push({ y: w.y, kind: "worker", i }));
    d.forklifts.forEach((f, i) => items.push({ y: f.y, kind: "fork", i }));
    items.push({ y: d.cat.y, kind: "cat", i: 0 });
    items.sort((a, b) => a.y - b.y);
    const trucks = this.sprites("truck", d.trucks.length, this.actors, (s) => s.anchor.set(0.5, 1));
    const workers = this.sprites("worker", d.workers.length, this.actors, (s) => {
      s.anchor.set(0.5, 1);
      s.scale.set(0.8);
    });
    const cartons = this.sprites("carton", d.workers.length, this.actors, (s) => {
      s.texture = getCartonTexture();
      s.anchor.set(0.5, 1);
      s.scale.set(0.8);
    });
    const forks = this.sprites("fork", d.forklifts.length, this.actors, (s) => s.anchor.set(0.5, 1));
    const fpal = this.sprites("fpal", d.forklifts.length, this.actors, (s) => {
      s.texture = getPalletTexture();
      s.anchor.set(0, 1);
      s.scale.set(0.8);
    });
    const shadows = this.sprites("shadow", d.trucks.length + d.workers.length, this.actors, (s) => {
      s.texture = Texture.WHITE;
      s.tint = 0x000000;
      s.alpha = 0.3;
      s.anchor.set(0.5, 0.5);
    });
    const cat = this.sprites("cat", 1, this.actors, (s) => {
      s.texture = Texture.WHITE;
      s.anchor.set(0.5, 1);
    })[0]!;
    let si = 0;
    for (const it of items) {
      if (it.kind === "truck") {
        const t = d.trucks[it.i]!;
        const s = trucks[it.i]!;
        const st = TRUCK_STYLE[t.kind]!;
        s.texture = getTruckTexture(t.kind, t.state === "loading");
        s.scale.x = t.dir;
        s.position.set(rn(t.x), rn(t.y) + (t.state === "leaving" || t.state === "arriving" ? Math.round(Math.sin(this.t * 14 + t.id) * 0.5) : 0));
        s.zIndex = t.y;
        const sh = shadows[si++]!;
        sh.zIndex = t.y - 0.5;
        sh.position.set(rn(t.x), rn(t.y) - 1);
        sh.width = st.w * 0.95;
        sh.height = 4;
      } else if (it.kind === "worker") {
        const w = d.workers[it.i]!;
        const s = workers[it.i]!;
        s.texture = getPersonTexture(w.variant, w.frame === 0 ? "idle" : w.frame === 1 ? "stepA" : "stepB", true);
        s.scale.x = 0.8 * w.dir;
        s.position.set(rn(w.x), rn(w.y));
        const c = cartons[it.i]!;
        c.visible = w.carrying;
        c.position.set(rn(w.x), rn(w.y) - 17);
        s.zIndex = w.bay >= 0 ? 500 : w.y;
        c.zIndex = w.bay >= 0 ? 500.2 : w.y + 0.2;
        const sh = shadows[si++]!;
        sh.zIndex = w.y - 0.5;
        sh.position.set(rn(w.x), rn(w.y));
        sh.width = 8;
        sh.height = 2;
      } else if (it.kind === "fork") {
        const f = d.forklifts[it.i]!;
        const s = forks[it.i]!;
        s.texture = getForkliftTextures()[f.up ? 1 : 0]!;
        s.scale.x = f.dir;
        s.position.set(rn(f.x), rn(f.y));
        const p = fpal[it.i]!;
        p.visible = f.pallet;
        p.position.set(rn(f.x + f.dir * 10 - (f.dir === -1 ? 13 : 0)), rn(f.y) - (f.up ? 12 : 3));
        s.zIndex = f.y;
        p.zIndex = f.y + 0.2;
      } else {
        cat.zIndex = d.cat.y;
        cat.position.set(rn(d.cat.x), rn(d.cat.y));
        cat.tint = 0xd89a4a;
        cat.width = d.cat.wait > 0 ? 6 : 8;
        cat.height = d.cat.wait > 0 ? 5 : 4;
      }
    }
    void lamp;
    void inp;
  }

  private drawFx(inp: StageInput, dt: number, lamp: number, bd: ReturnType<typeof getBackdrop>): void {
    const g = this.fx;
    g.clear();
    // 應收帳款：左下角一疊請款單（筆數越多越高）
    for (let i = 0; i < Math.min(8, Math.ceil(inp.ar / 3)); i++) {
      g.rect(8, 188 - i * 3, 14, 2).fill(0xf4f1e4);
      g.rect(10, 188 - i * 3, 4, 1).fill(0xd94b4b);
    }
    // 內部運量保留：商場專用的粉紅旗（一級一面）
    for (let i = 0; i < inp.internal; i++) {
      const x = 28 + i * 14;
      g.rect(x, 172, 1, 20).fill(0xdfe3ee);
      g.rect(x + 1, 172 + Math.round(Math.sin(this.t * 3 + i)), 10, 7).fill(0xe05fa2);
    }
    // 跨集團委託：每份一面金色旗
    for (let i = 0; i < (inp.deals ?? 0); i++) {
      const x = 80 + i * 16;
      g.rect(x, 172, 1, 20).fill(0xdfe3ee);
      g.rect(x + 1, 172 + Math.round(Math.sin(this.t * 3 + i)), 11, 7).fill(0xffd166);
    }
    // 冷凝器風扇（轉）與冷氣白煙
    for (const f of bd.fans) {
      const a = this.t * 14;
      const cold = inp.warehouses.some((w) => w.id === "cold" || w.id === "wh_frozen");
      for (const k of [0, 1]) {
        const dx = Math.cos(a + k * Math.PI) * 5;
        g.rect(f.x + dx - 1, f.y - 1, 2, 2).fill(cold ? 0xdfe8f5 : 0x5a6074);
      }
    }
    const puffs = this.sprites("puff", this.depot.puffs.length, this.fx, (s) => (s.texture = getPuffTexture()));
    this.depot.puffs.forEach((p, i) => {
      const s = puffs[i]!;
      s.position.set(rn(p.x), rn(p.y));
      s.alpha = p.life * 0.5;
    });
    // 積雪（屋頂與地面）
    const snowy = inp.temp <= 2 && (inp.month >= 12 || inp.month <= 3);
    if (snowy) {
      for (const r of bd.roofs) g.rect(r.x, r.y, r.w, 2).fill({ color: 0xf4f8ff, alpha: 0.95 });
      g.rect(0, 150, STAGE_W, 2).fill({ color: 0xf4f8ff, alpha: 0.6 });
    }
    // 雨雪粒子
    const wet = inp.weather === "rain" || inp.weather === "storm";
    const want = wet ? (inp.weather === "storm" ? 150 : 80) : snowy && inp.weather !== "clear" ? 60 : 0;
    while (this.drops.length < want) this.drops.push({ x: Math.random() * STAGE_W, y: Math.random() * STAGE_H, v: 0.8 + Math.random() * 0.5 });
    this.drops.length = Math.min(this.drops.length, want);
    for (const d of this.drops) {
      if (wet) {
        const sp = inp.weather === "storm" ? 330 : 210;
        d.y += sp * d.v * dt;
        d.x -= sp * 0.3 * d.v * dt;
        g.rect(rn(d.x), rn(d.y), 1, 3).fill({ color: 0xbfd4ee, alpha: 0.65 });
      } else {
        d.y += 30 * d.v * dt;
        d.x += Math.sin(this.t + d.y / 9) * 6 * dt;
        g.rect(rn(d.x), rn(d.y), 1, 1).fill({ color: 0xffffff, alpha: 0.9 });
      }
      if (d.y > STAGE_H) {
        d.y = -4;
        d.x = Math.random() * (STAGE_W + 80);
      }
      if (d.x < -4) d.x = STAGE_W + 4;
    }
    if (wet) {
      // 積水反光
      for (let i = 0; i < 6; i++) g.rect(20 + i * 61, 192, 14, 1).fill({ color: 0xbfd4ee, alpha: 0.25 + 0.15 * Math.sin(this.t * 3 + i) });
    }
    // 暴風閃電
    this.flash.clear();
    if (inp.weather === "storm") {
      this.nextFlash -= dt;
      if (this.nextFlash <= 0) {
        this.flashLeft = 0.18;
        this.nextFlash = 3 + Math.random() * 6;
      }
    }
    if (this.flashLeft > 0) {
      this.flashLeft -= dt;
      this.flash.rect(0, 0, STAGE_W, STAGE_H).fill({ color: 0xe8f0ff, alpha: Math.max(0, this.flashLeft / 0.18) * 0.5 });
    }
    void lamp;
  }

  private drawLights(inp: StageInput, lamp: number, bd: ReturnType<typeof getBackdrop>): void {
    const glow = getGlowTexture();
    const g = this.glows;
    const lights: { x: number; y: number; s: number; c: number; a: number }[] = [];
    if (lamp > 0.05) {
      for (const w of bd.windows) lights.push({ x: w.x + w.w / 2, y: w.y + w.h / 2, s: 0.7, c: 0xffd890, a: lamp * 0.9 });
      for (const l of bd.lamps) lights.push({ x: l.x + 4, y: l.y + 4, s: 1.3, c: 0xffe6a8, a: lamp * 0.85 });
      for (const t of this.depot.trucks) {
        if (t.state === "parked") continue;
        const st = TRUCK_STYLE[t.kind]!;
        lights.push({ x: t.x + t.dir * (st.w / 2 + 6), y: t.y - 9, s: 0.9, c: 0xfff3c0, a: lamp * 0.8 });
      }
      for (const bx of BAYS) lights.push({ x: bx, y: PLATFORM_Y - 18, s: 1.2, c: 0xffe0a0, a: lamp * (this.door[BAYS.indexOf(bx)]! * 0.7 + 0.15) });
    }
    // 事件警示燈：紅橘旋轉光
    if (inp.hasEvent) {
      const on = 0.5 + 0.5 * Math.sin(this.t * 7);
      lights.push({ x: bd.beacon.x + 2, y: bd.beacon.y, s: 1.5, c: 0xff6a3a, a: 0.35 + 0.65 * on });
      this.bubble.visible = true;
      this.bubble.position.set(bd.beacon.x + 2, bd.beacon.y - 6 + Math.round(Math.sin(this.t * 4) * 1.5));
    } else this.bubble.visible = false;
    const list = this.sprites("glow", lights.length, g, (s) => {
      s.texture = glow;
      s.anchor.set(0.5);
    });
    lights.forEach((l, i) => {
      const s = list[i]!;
      s.position.set(rn(l.x), rn(l.y));
      s.scale.set(l.s);
      s.tint = l.c;
      s.alpha = Math.min(1, l.a);
    });
  }
}
