// 電力事業的動態場景（Pixi）：近畿的發電場俯視圖。太陽能板依日照亮起、風車依風速轉動、蓄電池充放電、
// 電線上的電流流向電網與用電大戶（顏色＝當小時電價）、日夜與天氣循環。動畫只是示意，帳目以伺服器日報為準。
// 進到事業頁才動態載入（和 FacilityScene 一樣，Pixi 要先載入不用 eval 的實作）。
import "pixi.js/unsafe-eval";
import { Application, Container, Graphics, Text } from "pixi.js";
import { SITE_BY_ID } from "../../../../shared/src/game/deep/energyPool";
import type { EnergyDay, EnergySite } from "../../../../shared/src/game/deep/energyTypes";
import { dayWeather, weatherAt } from "../../../../shared/src/game/weather";
import { BUS_X, MAP_H, MAP_W, batteryDay, daylight, layoutPlots, lerpColor, priceTone, siteDayFracs, skyColors, viewOf, type BatteryHour, type MapView, type PlotRect } from "./EnergyMapModel";

export interface MapInput {
  sites: EnergySite[];
  last?: EnergyDay;
  /** 今天的遊戲日序（沒有日報時用來預覽天氣與出力） */
  today: number;
  /** 目前顯示的時刻（小時，0–24，可含小數） */
  hourF: number;
  /** 日期分數：場景頂端顯示用的日期說明 */
  label?: string;
}

interface SiteCache {
  site: EnergySite;
  rect: PlotRect;
  fracs: ReturnType<typeof siteDayFracs>;
  bat: BatteryHour[];
}

const rnd = (n: number): number => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export class EnergyMapScene {
  private app!: Application;
  private world = new Container();
  private g = new Graphics();
  private labels = new Container();
  private destroyed = false;
  private ro: ResizeObserver | null = null;
  private input: MapInput = { sites: [], today: 0, hourF: 12 };
  private view: MapView = viewOf(undefined, 0);
  private caches: SiteCache[] = [];
  private cacheKey = "";
  private t = 0;
  private spin = new Map<string, number>();
  private labelText = new Map<string, Text>();
  /** 即時模式：畫面時間每秒推進幾個遊戲小時 */
  private constructor(private host: HTMLElement) {}

  static async create(host: HTMLElement): Promise<EnergyMapScene> {
    const s = new EnergyMapScene(host);
    const app = new Application();
    await app.init({ background: 0x070b1f, resizeTo: host, antialias: false, resolution: Math.min(window.devicePixelRatio || 1, 2), autoDensity: true, roundPixels: true });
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
    s.world.addChild(s.g, s.labels);
    app.stage.addChild(s.world);
    s.fit();
    app.ticker.add((tk) => s.tick(Math.min(tk.deltaMS / 1000, 0.1)));
    return s;
  }

  setInput(i: MapInput): void {
    this.input = i;
    const key = `${i.last?.day ?? "-"}:${i.today}:${i.sites.map((s) => `${s.id}${s.units.map((u) => `${u.type}${u.n}`).join("")}${s.battery?.n ?? 0}${s.battery?.mode ?? ""}${s.builds.length}`).join("|")}`;
    if (key !== this.cacheKey) {
      this.cacheKey = key;
      this.view = viewOf(i.last, i.today);
      const rects = layoutPlots(i.sites.length);
      this.caches = i.sites.map((site, idx) => ({ site, rect: rects[idx]!, fracs: siteDayFracs(site, this.view.day), bat: batteryDay(site, this.view.spot) }));
      this.rebuildLabels();
    }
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

  private rebuildLabels(): void {
    this.labels.removeChildren().forEach((c) => c.destroy());
    this.labelText.clear();
    const mk = (id: string, text: string, x: number, y: number, size = 9, color = 0xffffff): void => {
      const t = new Text({ text, style: { fontSize: size, fill: color, fontFamily: "sans-serif" } });
      t.position.set(x, y);
      this.labels.addChild(t);
      this.labelText.set(id, t);
    };
    if (this.caches.length === 0) mk("empty", "還沒有場址：到「報表與設定」申請第一個場址", 20, 150, 11, 0xffe08a);
    for (const c of this.caches) {
      const def = SITE_BY_ID[c.site.pool]!;
      mk(`n:${c.site.id}`, def.name, c.rect.x + 3, c.rect.y + 2, 8);
    }
    mk("grid", "電網", BUS_X + 4, 84, 8, 0xcbd5e1);
    mk("city", "用電大戶", 392, 232, 8, 0xcbd5e1);
  }

  private tick(dt: number): void {
    if (!this.app) return;
    this.t += dt;
    this.fit();
    const g = this.g;
    g.clear();
    const hourF = this.input.hourF;
    const h = Math.min(23, Math.floor(hourF));
    const w = weatherAt(this.view.day, h);
    const dw = dayWeather(this.view.day);
    const typhoon = w.kind === "storm";
    this.drawSky(g, hourF, w.kind);
    this.drawGround(g, hourF);
    this.drawCity(g, hourF);
    const tone = priceTone(this.view.spot[h] ?? 20, this.view.avg);
    const busY = 118;
    let exporting = 0;
    for (const c of this.caches) exporting += this.drawSite(g, c, h, hourF, tone, typhoon, dt);
    this.drawGridTower(g, exporting, tone, busY);
    this.drawWeather(g, w.kind, hourF);
    // 價格與狀態標籤
    const spot = this.view.spot[h] ?? 0;
    const lab = this.labelText.get("grid");
    if (lab) lab.text = `電網 ¥${spot.toFixed(1)}`;
    if (typhoon || dw.typhoon) this.banner(g, typhoon ? "颱風：風機順槳停機" : "颱風接近");
  }

  private banner(g: Graphics, _text: string): void {
    g.rect(0, 0, MAP_W, 3).fill({ color: 0xf87171, alpha: 0.9 });
  }

  // ───────── 背景 ─────────
  private drawSky(g: Graphics, hourF: number, kind: string): void {
    const { top, bottom } = skyColors(hourF, kind);
    const bands = 10;
    for (let i = 0; i < bands; i++) g.rect(0, (i * 100) / bands, MAP_W, 100 / bands + 1).fill(lerpColor(top, bottom, i / (bands - 1)));
    const d = daylight(hourF);
    if (d < 0.5) for (let i = 0; i < 30; i++) g.rect(rnd(i) * MAP_W, rnd(i + 50) * 80, 1, 1).fill({ color: 0xffffff, alpha: (0.5 - d) * (0.6 + 0.4 * Math.sin(this.t * 2 + i)) });
    // 太陽與月亮沿著弧線
    const sunT = (hourF - 6) / 12;
    if (sunT > -0.05 && sunT < 1.05) g.circle(30 + sunT * 300, 62 - Math.sin(Math.PI * Math.min(1, Math.max(0, sunT))) * 46, 9).fill(0xffe9a0);
    const moonH = hourF < 6 ? hourF + 24 : hourF;
    const moonT = (moonH - 18) / 12;
    if (moonT > 0 && moonT < 1) g.circle(30 + moonT * 300, 62 - Math.sin(Math.PI * moonT) * 40, 6).fill(0xe5e7eb);
    // 遠山
    g.poly([0, 100, 40, 78, 80, 96, 130, 70, 190, 98, 250, 76, 310, 100, 338, 100, 338, 104, 0, 104]).fill(lerpColor(0x1a2238, 0x5b7a5a, d * 0.8));
  }

  private drawGround(g: Graphics, hourF: number): void {
    const d = daylight(hourF);
    g.rect(0, 100, MAP_W, MAP_H - 100).fill(lerpColor(0x0d1a12, 0x4f8a4a, d * 0.85));
    g.rect(0, 108, BUS_X + 8, MAP_H - 108).fill({ color: 0x000000, alpha: 0.08 });
  }

  private drawCity(g: Graphics, hourF: number): void {
    const night = 1 - daylight(hourF);
    const blds: [number, number, number][] = [[372, 150, 18], [394, 130, 20], [418, 160, 16], [438, 120, 22], [462, 145, 16]];
    for (const [x, y, w] of blds) {
      g.rect(x, y, w, 118 + 0).fill(lerpColor(0x2a3347, 0x8793a8, daylight(hourF)));
      for (let wy = y + 4; wy < 252; wy += 8) for (let wx = x + 3; wx < x + w - 3; wx += 6) {
        const on = night > 0.3 ? rnd(wx * 7 + wy) < 0.7 : rnd(wx * 3 + wy) < 0.15;
        if (on) g.rect(wx, wy, 3, 4).fill({ color: 0xfde68a, alpha: 0.4 + 0.5 * night });
      }
    }
  }

  private drawGridTower(g: Graphics, exporting: number, tone: number, busY: number): void {
    // 匯流排：從場址區到鐵塔，再到用電大戶
    g.rect(BUS_X - 2, busY, 4, 118).fill(0x64748b);
    g.poly([BUS_X + 18, 150, BUS_X + 12, 250, BUS_X + 24, 250]).stroke({ color: 0x94a3b8, width: 2 });
    g.moveTo(BUS_X + 6, 130).lineTo(BUS_X + 30, 130).stroke({ color: 0x94a3b8, width: 2 });
    g.moveTo(BUS_X + 8, 140).lineTo(BUS_X + 28, 140).stroke({ color: 0x94a3b8, width: 2 });
    // 往用電大戶的電線＋光點
    const y0 = 130;
    g.moveTo(BUS_X + 30, y0).lineTo(372, 150).stroke({ color: 0x64748b, width: 1 });
    const n = Math.max(1, Math.min(6, Math.round(exporting * 6)));
    for (let i = 0; i < n; i++) {
      const p = ((this.t * (0.4 + exporting) + i / n) % 1);
      g.circle(BUS_X + 30 + (372 - BUS_X - 30) * p, y0 + 20 * p, 1.6).fill(tone);
    }
  }

  private drawWeather(g: Graphics, kind: string, hourF: number): void {
    const dark = kind === "storm" ? 0.45 : kind === "rain" ? 0.3 : kind === "cloudy" ? 0.15 : 0;
    const clouds = kind === "clear" ? 2 : kind === "cloudy" ? 5 : 7;
    for (let i = 0; i < clouds; i++) {
      const sp = kind === "storm" ? 40 : 10;
      const x = ((rnd(i) * MAP_W + this.t * sp * (0.5 + rnd(i + 9))) % (MAP_W + 80)) - 40;
      const y = 14 + rnd(i + 3) * 46;
      const col = lerpColor(0xf1f5f9, 0x475569, dark * 1.6);
      g.ellipse(x, y, 22, 7).fill({ color: col, alpha: kind === "clear" ? 0.7 : 0.9 });
      g.ellipse(x + 10, y - 4, 14, 6).fill({ color: col, alpha: kind === "clear" ? 0.7 : 0.9 });
    }
    if (kind === "rain" || kind === "storm") {
      const slant = kind === "storm" ? 6 : 1.5;
      for (let i = 0; i < (kind === "storm" ? 90 : 55); i++) {
        const x = (rnd(i + 200) * (MAP_W + 40) + this.t * 30 * (kind === "storm" ? 3 : 0.3)) % (MAP_W + 40);
        const y = (rnd(i + 400) * MAP_H + this.t * 220) % MAP_H;
        g.moveTo(x, y).lineTo(x - slant, y + 5).stroke({ color: 0xbfdbfe, width: 1, alpha: 0.5 });
      }
    }
    if (dark > 0) g.rect(0, 0, MAP_W, MAP_H).fill({ color: 0x0a0f1a, alpha: dark * 0.5 });
    void hourF;
  }

  // ───────── 場址 ─────────
  /** 畫一個場址，回傳它這小時送出電量占比（0–1，給電網動畫） */
  private drawSite(g: Graphics, c: SiteCache, h: number, hourF: number, tone: number, typhoon: boolean, dt: number): number {
    const { rect: r, site } = c;
    const def = SITE_BY_ID[site.pool]!;
    const d = daylight(hourF);
    g.roundRect(r.x, r.y, r.w, r.h, 4).fill({ color: lerpColor(0x1b2a1f, 0x7aa56a, d * 0.8), alpha: 0.95 }).stroke({ color: 0x0f172a, width: 1, alpha: 0.6 });
    const permitting = this.input.today < site.permit.doneDay;
    const k = r.k;
    let totalOut = 0;
    // 機組：由左到右依類型排列，每種一排
    let cy = r.y + 16 * k;
    const innerW = r.w - 34 * k;
    for (const [type, info] of c.fracs) {
      const frac = info.hours[h] ?? 0;
      totalOut += frac * Math.min(1, info.n / 6);
      const cnt = Math.min(info.n, 24);
      const cell = (type === "wind" ? 17 : 15) * k;
      const perRow = Math.max(1, Math.floor(innerW / cell));
      const rowsN = Math.ceil(cnt / perRow);
      const rowH = (type === "wind" ? 24 : 13) * k;
      const maxRows = r.h > 100 ? 3 : 2;
      for (let i = 0; i < cnt; i++) {
        const row = Math.min(maxRows - 1, Math.floor(i / perRow));
        const x = r.x + 10 * k + (i % perRow) * cell + cell / 2;
        const y = cy + row * rowH;
        if (type === "solar") this.panel(g, x, y + 6 * k, k, frac, d);
        else if (type === "wind") this.turbine(g, `${site.id}:w:${i}`, x, y + 12 * k, k, info.parkedHours[h] ? 0 : 0.5 + frac * 7, info.parkedHours[h] ?? false, dt);
        else if (type === "hydro") this.hydro(g, `${site.id}:h:${i}`, x, y + 6 * k, k, frac, dt);
        else if (type === "geo") this.geo(g, x, y + 8 * k, k);
        else this.bio(g, x, y + 6 * k, k, (this.view.spot[h] ?? 0) > 14);
      }
      cy += Math.min(rowsN, maxRows) * rowH + 3 * k;
    }
    // 蓄電
    const bat = site.battery;
    if (bat) {
      const bh = c.bat[h] ?? { soc: 0.2, mode: "idle" as const };
      const bx = r.x + 6 * k;
      const by = r.y + r.h - 16 * k;
      for (let i = 0; i < Math.min(bat.n, 4); i++) {
        const x = bx + i * 14 * k;
        g.rect(x, by, 11 * k, 9 * k).fill(0x334155).stroke({ color: 0x94a3b8, width: 1 });
        g.rect(x + 1, by + 1 + (1 - bh.soc) * 7 * k, 11 * k - 2, bh.soc * 7 * k).fill(bh.mode === "charge" ? 0x38bdf8 : bh.mode === "discharge" ? 0xfb923c : 0x4ade80);
        if (bh.mode !== "idle") {
          const up = bh.mode === "discharge";
          const ay = by - 4 - ((this.t * 8) % 5) * (up ? -1 : 1);
          g.poly(up ? [x + 3 * k, ay + 3, x + 8 * k, ay + 3, x + 5.5 * k, ay - 2] : [x + 3 * k, ay - 2, x + 8 * k, ay - 2, x + 5.5 * k, ay + 3]).fill(up ? 0xfb923c : 0x38bdf8);
        }
      }
    }
    // 變電所與電線
    const sx = r.x + r.w - 10;
    const sy = r.y + r.h / 2;
    g.rect(sx - 5, sy - 5, 10, 10).fill(0x475569).stroke({ color: 0xcbd5e1, width: 1 });
    const exp = permitting || site.units.length === 0 ? 0 : Math.min(1, totalOut);
    const pts: [number, number][] = [[sx + 5, sy], [BUS_X - 2, sy]];
    g.moveTo(pts[0]![0], pts[0]![1]).lineTo(pts[1]![0], pts[1]![1]).stroke({ color: 0x64748b, width: 1.2 });
    const n = Math.round(exp * 6);
    const len = BUS_X - 2 - (sx + 5);
    for (let i = 0; i < n; i++) {
      const p = (this.t * (0.35 + exp) + i / Math.max(1, n)) % 1;
      g.circle(sx + 5 + len * p, sy, 1.6).fill(tone);
    }
    // 棄電：伺服器日報這小時送出電量小於發電量
    const gen = this.view.gen[h] ?? 0;
    const out = this.view.out[h] ?? 0;
    if (gen > 0 && out < gen * 0.97 && this.caches.length === 1) {
      const flash = 0.5 + 0.5 * Math.sin(this.t * 8);
      g.poly([sx - 2, sy - 16, sx + 3, sy - 8, sx, sy - 8, sx + 4, sy]).fill({ color: 0xfacc15, alpha: flash });
    }
    // 施工與許可
    if (permitting) {
      g.rect(r.x + 4, r.y + 4, r.w - 8, r.h - 8).stroke({ color: 0xfbbf24, width: 1, alpha: 0.9 });
      g.rect(r.x + r.w / 2 - 16, r.y + r.h / 2 - 5, 32, 10).fill({ color: 0x7c2d12, alpha: 0.9 });
    }
    site.builds.forEach((b, i) => {
      const bx = r.x + 8 * k + i * 22 * k;
      const by = r.y + r.h - 34 * k;
      g.rect(bx, by, 18 * k, 12 * k).stroke({ color: 0xfbbf24, width: 1 });
      g.rect(bx, by + 12 * k + 2, 18 * k * (b.paid / b.total), 3).fill(0xfbbf24);
      // 起重機
      g.moveTo(bx + 4, by).lineTo(bx + 4, by - 8 * k).lineTo(bx + 16 * k, by - 8 * k).stroke({ color: 0xfbbf24, width: 1 });
    });
    void def;
    return exp;
  }

  private panel(g: Graphics, x: number, y: number, k: number, frac: number, daylightV: number): void {
    const w = 12 * k;
    const hh = 7 * k;
    const col = lerpColor(0x1e293b, 0x38bdf8, Math.min(1, frac * 1.4 + daylightV * 0.1));
    g.poly([x - w / 2 + 2, y - hh / 2, x + w / 2 + 2, y - hh / 2, x + w / 2 - 2, y + hh / 2, x - w / 2 - 2, y + hh / 2]).fill(col).stroke({ color: 0xe2e8f0, width: 0.6, alpha: 0.8 });
    g.moveTo(x, y - hh / 2).lineTo(x, y + hh / 2).stroke({ color: 0xe2e8f0, width: 0.4, alpha: 0.6 });
    if (frac > 0.5) g.circle(x + w / 4, y - hh / 4, 1).fill({ color: 0xffffff, alpha: 0.5 + 0.4 * Math.sin(this.t * 3 + x) });
  }

  private turbine(g: Graphics, key: string, x: number, y: number, k: number, speed: number, parked: boolean, dt: number): void {
    const a = (this.spin.get(key) ?? rnd(x) * 6.28) + speed * dt * 2;
    this.spin.set(key, a);
    const hubY = y - 14 * k;
    g.moveTo(x, y).lineTo(x, hubY).stroke({ color: 0xe5e7eb, width: 1.4 });
    const ang = parked ? Math.PI / 2 : a;
    for (let i = 0; i < 3; i++) {
      const t = ang + (i * 2 * Math.PI) / 3;
      g.moveTo(x, hubY).lineTo(x + Math.cos(t) * 8 * k, hubY + Math.sin(t) * 8 * k).stroke({ color: 0xf8fafc, width: 1.2 });
    }
    g.circle(x, hubY, 1.5).fill(0xf87171);
  }

  private hydro(g: Graphics, key: string, x: number, y: number, k: number, frac: number, dt: number): void {
    const a = (this.spin.get(key) ?? 0) + (0.8 + frac * 3) * dt;
    this.spin.set(key, a);
    g.rect(x - 7 * k, y + 4 * k, 14 * k, 4 * k).fill({ color: 0x38bdf8, alpha: 0.8 });
    g.rect(x - 5 * k, y - 4 * k, 10 * k, 8 * k).fill(0x7c6f64);
    g.circle(x + 6 * k, y + 3 * k, 5 * k).stroke({ color: 0xcbd5e1, width: 1 });
    for (let i = 0; i < 4; i++) g.moveTo(x + 6 * k, y + 3 * k).lineTo(x + 6 * k + Math.cos(a + (i * Math.PI) / 2) * 5 * k, y + 3 * k + Math.sin(a + (i * Math.PI) / 2) * 5 * k).stroke({ color: 0xcbd5e1, width: 1 });
  }

  private geo(g: Graphics, x: number, y: number, k: number): void {
    g.rect(x - 4 * k, y - 4 * k, 8 * k, 8 * k).fill(0x92400e);
    for (let i = 0; i < 4; i++) {
      const p = (this.t * 0.5 + i / 4) % 1;
      g.circle(x + Math.sin(p * 6 + i) * 2, y - 6 * k - p * 16 * k, 2 + p * 3).fill({ color: 0xf1f5f9, alpha: 0.7 * (1 - p) });
    }
  }

  private bio(g: Graphics, x: number, y: number, k: number, on: boolean): void {
    g.rect(x - 6 * k, y - 2 * k, 12 * k, 8 * k).fill(0x78350f);
    g.rect(x + 2 * k, y - 10 * k, 3 * k, 8 * k).fill(0x52525b);
    if (on) for (let i = 0; i < 4; i++) {
      const p = (this.t * 0.4 + i / 4) % 1;
      g.circle(x + 3.5 * k + p * 6, y - 11 * k - p * 14 * k, 2 + p * 3).fill({ color: 0x9ca3af, alpha: 0.6 * (1 - p) });
    }
  }
}
