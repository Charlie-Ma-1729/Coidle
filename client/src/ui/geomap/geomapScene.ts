/**
 * 共用日本地圖的 Pixi 場景（像素風，與商場舞台同一套美術：邏輯像素＋整數倍放大、最近鄰）。
 * 兩張低解析度的畫布各鋪成一個 Sprite：
 *   terrain：縣界光柵化後逐像素上色（陸地明暗＋抖色、海岸、縣界、淺水、波紋、夜色），視角或資料變了才重畫（波紋每秒 2.5 次）
 *   overlay：鐵道、城市、圓圈、連線、移動物件、船、雲、圖釘（每幀重畫）
 * 文字標籤用 Pixi Text（清楚的字），天氣粒子是 cell 大小的方塊。只在掛載時動態載入，離開就 destroy。
 */
import "pixi.js/unsafe-eval";
import { Application, Container, Graphics, Sprite, Text, Texture } from "pixi.js";
import { lifeBegin, lifeEnd, retireApp } from "../pixiLife";
import {
  FREQ_BORDER, GEO_PREF_BY_ID, GEO_POWER_BY_ID, GEO_REGION_BY_ID, KINKI_PREFECTURES, PREF_IDS, clampZoom, fromMapSpace, groupIdOf, groupName,
  invMercY, makeProjection, mercY, panBy, prefBounds, prefCentroid, prefectureAt, prefsInGroup, viewJapan, viewOfPrefs, zoomAt,
  type GeoGroup, type GeoView, type PrefId, type Projection,
} from "@coidle/shared";
import {
  STATE_COLOR, allocMovers, capCircles, capLinks, capPins, curveAngle, curvePoint, distToCurve, kmToPx, layoutLabels, linkCurve, mixColor,
  moverCount, moverT, nightAmount, duskWarmth, pinHitRadius, project, resolveEnd, resolveFills, toNum, weatherCount,
  type Curve, type LabelBox, type ResolvedFill,
} from "./geomapModel";
import { CITY_LIST, MOVER_ICONS, PIN_ICONS, PixelBuf, RAIL_ROUTES, TerrainRenderer, darken, hash2, iconPalette, lighten } from "./pixelmap";
import type { GeoCircle, GeoHit, GeoLink, GeoMapProps, GeoPin, GeoViewSpec } from "./types";

const FONT = '"Microsoft JhengHei","PingFang TC","Noto Sans TC",system-ui,sans-serif';
const BG = 0x0a1330;

export interface SceneCallbacks {
  onHover(hit: GeoHit | null, x: number, y: number): void;
  onPick(hit: GeoHit): void;
  onView(view: GeoView): void;
  /** 滾輪被擋下（沒按 Ctrl）時通知外層顯示提示 */
  onWheelBlocked?(): void;
}

interface PinFrame {
  pin: GeoPin;
  /** 螢幕像素 */
  x: number;
  y: number;
  /** 圖釘板半徑（邏輯像素） */
  rl: number;
  hit: number;
  color: number;
}
interface LinkFrame {
  link: GeoLink;
  /** 邏輯座標的曲線（畫線用） */
  cv: Curve;
  /** 螢幕座標的曲線（點選用） */
  cvS: Curve;
  t: number;
  color: number;
}
interface CircleFrame {
  c: GeoCircle;
  x: number;
  y: number;
  r: number;
}
interface Drop {
  x: number;
  y: number;
  v: number;
  s: number;
}

const sameHit = (a: GeoHit | null, b: GeoHit | null): boolean => {
  if (!a || !b) return a === b;
  if (a.kind !== b.kind) return false;
  if (a.kind === "sea" || b.kind === "sea") return false;
  if (a.kind === "region" && b.kind === "region") return a.group === b.group && a.id === b.id;
  return (a as { id: string }).id === (b as { id: string }).id;
};

/** 船的來回航線（經緯度）；開機時濾掉端點或中點落在陸地上的 */
const BOAT_ROUTES: [number, number, number, number][] = [
  [139.85, 35.3, 139.95, 34.85], [135.2, 34.5, 135.05, 34.28], [136.75, 34.85, 136.85, 34.55], [133.4, 34.22, 132.7, 34.02],
  [130.65, 31.45, 130.72, 31.05], [141.1, 35.0, 142.2, 34.4], [136.2, 38.2, 137.6, 38.7], [140.5, 41.62, 140.95, 41.4],
  [134.9, 33.9, 135.4, 33.5], [129.7, 33.2, 129.1, 33.5],
];

export class GeoMapScene {
  private app!: Application;
  private root = new Container();
  private terrainSprite = new Sprite();
  private overlaySprite = new Sprite();
  private labelLayer = new Container();
  private weatherG = new Graphics();
  private vignette!: Sprite;

  private cell = 3;
  private lw = 1;
  private lh = 1;
  private terrain!: TerrainRenderer;
  private overlay!: PixelBuf;
  private overlayCanvas!: HTMLCanvasElement;
  private overlayImg!: ImageData;
  private terrainTex: Texture | null = null;
  private overlayTex: Texture | null = null;
  private terrainKey = "";

  private props: GeoMapProps = {};
  private cb!: SceneCallbacks;
  private view: GeoView = viewJapan();
  private anim: { from: GeoView; to: GeoView; t: number; dur: number } | null = null;
  private viewKey = "";
  /** 上一次 props.view 的 key：只有 props 的視角真的改了才移動，按鈕造成的移動不會被拉回去 */
  private propViewKey = "";
  private w = 800;
  private h = 600;
  private time = 0;
  private group: GeoGroup = "prefecture";
  private fillMap = new Map<PrefId, ResolvedFill>();
  private fillsKey = "";
  private landId = 0;
  private landRef: GeoMapProps["land"];
  private frame = { pins: [] as PinFrame[], links: [] as LinkFrame[], circles: [] as CircleFrame[] };
  private pulses = new Map<string, { key: string | number | undefined; t0: number }>();
  private hover: GeoHit | null = null;
  private internalSel: GeoHit | null = null;
  private drops: Drop[] = [];
  private texts = new Map<string, Text>();
  private usedTexts = new Set<string>();
  private pointers = new Map<number, { x: number; y: number }>();
  private down: { x: number; y: number; t: number; moved: boolean } | null = null;
  private pinch: { dist: number } | null = null;
  private destroyed = false;
  private ro: ResizeObserver | null = null;
  private io: IntersectionObserver | null = null;
  private viewReportT = 0;
  private lastMove: { x: number; y: number } | null = null;
  private groupCentroids = new Map<string, { lon: number; lat: number }>();
  private unlisten: (() => void)[] = [];
  private boats: [number, number, number, number][] = [];

  private constructor(private host: HTMLElement) {}

  static async create(host: HTMLElement, cb: SceneCallbacks): Promise<GeoMapScene> {
    const s = new GeoMapScene(host);
    s.cb = cb;
    lifeBegin();
    const app = new Application();
    try {
      await app.init({ background: BG, resizeTo: host, antialias: false, resolution: Math.min(window.devicePixelRatio || 1, 2), autoDensity: true, roundPixels: true });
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
    app.canvas.style.touchAction = "pan-y";
    app.canvas.style.cursor = "grab";
    s.w = Math.max(1, app.screen.width);
    s.h = Math.max(1, app.screen.height);
    s.build();
    s.bindInput(app.canvas);
    s.ro = new ResizeObserver(() => {
      if (s.destroyed || !s.app) return;
      s.app.resize();
      s.w = Math.max(1, s.app.screen.width);
      s.h = Math.max(1, s.app.screen.height);
      s.layoutStatic();
    });
    s.ro.observe(host);
    // 看不到的時候（捲出視窗、分頁切走）就停掉動畫
    s.io = new IntersectionObserver((e) => {
      if (s.destroyed || !s.app) return;
      if (e.some((x) => x.isIntersecting)) s.app.ticker.start();
      else s.app.ticker.stop();
    });
    s.io.observe(host);
    app.ticker.add((t) => s.tick(Math.min(t.deltaMS / 1000, 0.5)));
    return s;
  }

  // ───────── 建立 ─────────
  private build(): void {
    this.vignette = new Sprite(vignetteTexture());
    this.vignette.eventMode = "none";
    this.root.addChild(this.terrainSprite, this.overlaySprite, this.labelLayer, this.weatherG, this.vignette);
    this.app.stage.addChild(this.root);
    // 船：只留下端點與中點都在海上的航線
    this.boats = BOAT_ROUTES.filter(([a, b, c, d]) => [0, 0.25, 0.5, 0.75, 1].every((k) => prefectureAt(a + (c - a) * k, b + (d - b) * k) === null));
    this.layoutStatic();
    this.applyProps(this.props, true);
  }

  /** 視窗大小變了：重算邏輯網格與貼圖 */
  private layoutStatic(): void {
    // 整數倍放大：一般畫面用 2，很大的畫面用 3
    this.cell = Math.min(this.w, this.h) < 900 ? 2 : 3;
    this.lw = Math.max(8, Math.ceil(this.w / this.cell));
    this.lh = Math.max(8, Math.ceil(this.h / this.cell));
    this.terrain = new TerrainRenderer(this.lw, this.lh);
    this.overlayCanvas = document.createElement("canvas");
    this.overlayCanvas.width = this.lw;
    this.overlayCanvas.height = this.lh;
    this.overlayImg = this.overlayCanvas.getContext("2d")!.createImageData(this.lw, this.lh);
    this.overlay = new PixelBuf(this.lw, this.lh, this.overlayImg.data);
    this.terrainTex?.destroy(true);
    this.overlayTex?.destroy(true);
    this.terrainTex = pixelTexture(this.terrain.out);
    this.overlayTex = pixelTexture(this.overlayCanvas);
    this.terrainSprite.texture = this.terrainTex;
    this.overlaySprite.texture = this.overlayTex;
    this.terrainSprite.scale.set(this.cell);
    this.overlaySprite.scale.set(this.cell);
    this.vignette.width = this.w;
    this.vignette.height = this.h;
    this.terrainKey = "";
    if (this.viewKey === "kinki") this.view = this.resolveView("kinki");
  }

  // ───────── 對外 ─────────
  setProps(p: GeoMapProps): void {
    this.props = p;
    if (this.app) this.applyProps(p, false);
  }

  getView(): GeoView {
    return this.view;
  }

  moveTo(spec: GeoViewSpec, animate = true): void {
    this.applyViewSpec(spec, animate, false);
  }

  zoomBy(factor: number): void {
    this.cancelAnim();
    this.view = zoomAt(this.view, this.w, this.h, this.w / 2, this.h / 2, factor);
    this.reportView();
  }

  destroy(): void {
    this.destroyed = true;
    this.ro?.disconnect();
    this.io?.disconnect();
    for (const u of this.unlisten) u();
    if (this.app) {
      this.app.ticker.stop();
      retireApp(this.app, true, { children: true, texture: true }); // 頁面上還有別的 Application 時只封存，見 ui/pixiLife.ts
    }
    this.texts.clear();
  }

  // ───────── 資料 → 狀態 ─────────
  private applyProps(p: GeoMapProps, first: boolean): void {
    this.group = p.groupBy ?? "prefecture";
    const key = viewKeyOf(p.view);
    if (first || key !== this.propViewKey) this.applyViewSpec(p.view, !first && this.propViewKey !== "", false);
    this.propViewKey = key;
    const fills = resolveFills(this.group, p.regions, p.choropleth);
    this.fillMap = new Map(PREF_IDS.map((id) => [id, fills[id]]));
    this.fillsKey = PREF_IDS.map((id) => `${fills[id].color}${fills[id].dim ? "d" : ""}${fills[id].outline ?? ""}`).join(",");
    for (const pin of capPins(p.pins)) {
      const old = this.pulses.get(pin.id);
      if (!old) this.pulses.set(pin.id, { key: pin.pulse, t0: -10 });
      else if (old.key !== pin.pulse) {
        old.key = pin.pulse;
        old.t0 = this.time;
      }
    }
    this.groupCentroids.clear();
  }

  private applyViewSpec(spec: GeoViewSpec | undefined, animate: boolean, silent: boolean): void {
    this.viewKey = viewKeyOf(spec);
    const target = this.resolveView(spec);
    if (!animate || silent) {
      this.view = target;
      this.anim = null;
      return;
    }
    this.anim = { from: this.view, to: target, t: 0, dur: 0.7 };
  }

  private resolveView(spec: GeoViewSpec | undefined): GeoView {
    if (!spec || spec === "japan") return viewJapan();
    if (spec === "kinki") return viewOfPrefs(KINKI_PREFECTURES, this.w, this.h, 0.05);
    if ("prefs" in spec) return viewOfPrefs(spec.prefs, this.w, this.h);
    return { lon: spec.lon, lat: spec.lat, zoom: clampZoom(spec.zoom) };
  }

  private cancelAnim(): void {
    this.anim = null;
  }

  private reportView(): void {
    this.viewReportT = 0.25;
  }

  private selection(): GeoHit | null {
    return this.props.selected === undefined ? this.internalSel : this.props.selected;
  }

  // ───────── 輸入 ─────────
  private bindInput(cv: HTMLCanvasElement): void {
    const pos = (e: PointerEvent | WheelEvent): { x: number; y: number } => {
      const r = cv.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions): void => {
      cv.addEventListener(type, fn as EventListener, opts);
      this.unlisten.push(() => cv.removeEventListener(type, fn as EventListener));
    };
    on("pointerdown", (e) => {
      const p = pos(e);
      cv.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, p);
      this.cancelAnim();
      if (this.pointers.size === 1) this.down = { x: p.x, y: p.y, t: performance.now(), moved: false };
      else {
        if (this.down) this.down.moved = true;
        const [a, b] = [...this.pointers.values()];
        this.pinch = { dist: Math.hypot(a!.x - b!.x, a!.y - b!.y) };
      }
      cv.style.cursor = "grabbing";
    });
    on("pointermove", (e) => {
      const p = pos(e);
      const prev = this.pointers.get(e.pointerId);
      if (!prev) {
        this.lastMove = p;
        return;
      }
      this.pointers.set(e.pointerId, p);
      if (this.pointers.size >= 2 && this.pinch) {
        const [a, b] = [...this.pointers.values()];
        const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        const mx = (a!.x + b!.x) / 2;
        const my = (a!.y + b!.y) / 2;
        if (this.pinch.dist > 0 && dist > 0) this.view = zoomAt(this.view, this.w, this.h, mx, my, dist / this.pinch.dist);
        this.pinch.dist = dist;
        this.reportView();
        return;
      }
      if (this.down) {
        if (Math.hypot(p.x - this.down.x, p.y - this.down.y) > 6) this.down.moved = true;
        if (this.down.moved) {
          this.view = panBy(this.view, this.w, this.h, p.x - prev.x, p.y - prev.y);
          this.reportView();
          this.setHover(null, p);
        }
      }
    });
    const up = (e: PointerEvent): void => {
      const p = pos(e);
      const had = this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinch = null;
      cv.style.cursor = this.hover ? "pointer" : "grab";
      if (!had) return;
      if (e.type === "pointerup" && this.down && !this.down.moved && this.pointers.size === 0 && performance.now() - this.down.t < 700) {
        const hit = this.pick(p.x, p.y);
        if (hit) {
          this.internalSel = hit;
          this.cb.onPick(hit);
        }
      }
      if (this.pointers.size === 0) this.down = null;
    };
    on("pointerup", up);
    on("pointercancel", up);
    on("pointerleave", () => {
      this.lastMove = null;
      this.setHover(null, { x: 0, y: 0 });
    });
    on(
      "wheel",
      (e) => {
        const mode = this.props.wheelZoom ?? "ctrl";
        const ok = mode === "always" || (mode === "ctrl" && (e.ctrlKey || e.metaKey));
        if (!ok) {
          // 不攔截：讓頁面正常捲動，只提示一下怎麼縮放
          if (mode === "ctrl") this.cb.onWheelBlocked?.();
          return;
        }
        e.preventDefault();
        const p = pos(e);
        this.cancelAnim();
        this.view = zoomAt(this.view, this.w, this.h, p.x, p.y, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)));
        this.reportView();
      },
      { passive: false },
    );
    on("dblclick", (e) => {
      const p = pos(e as unknown as PointerEvent);
      this.cancelAnim();
      this.view = zoomAt(this.view, this.w, this.h, p.x, p.y, 1.8);
      this.reportView();
    });
  }

  private setHover(hit: GeoHit | null, p: { x: number; y: number }): void {
    if (!sameHit(hit, this.hover) || (hit && hit.kind === "pin")) {
      const changed = !sameHit(hit, this.hover);
      this.hover = hit && hit.kind === "sea" ? null : hit;
      this.app.canvas.style.cursor = this.hover ? "pointer" : this.pointers.size ? "grabbing" : "grab";
      if (changed) this.props.onHover?.(this.hover);
    }
    this.cb.onHover(this.hover, p.x, p.y);
  }

  /** 螢幕座標選取：圖釘 > 連線 > 圓圈邊緣 > 區塊 > 海 */
  pick(x: number, y: number): GeoHit | null {
    let best: PinFrame | null = null;
    let bd = Infinity;
    for (const pf of this.frame.pins) {
      const d = Math.hypot(pf.x - x, pf.y - y);
      if (d <= pf.hit && d < bd) {
        best = pf;
        bd = d;
      }
    }
    if (best) return { kind: "pin", id: best.pin.id };
    let bl: LinkFrame | null = null;
    bd = Infinity;
    for (const lf of this.frame.links) {
      const d = distToCurve(x, y, lf.cvS);
      if (d < Math.max(10, lf.t * this.cell + 7) && d < bd) {
        bl = lf;
        bd = d;
      }
    }
    if (bl) return { kind: "link", id: bl.link.id };
    for (const cf of this.frame.circles) {
      const d = Math.abs(Math.hypot(cf.x - x, cf.y - y) - cf.r);
      if (d < 8) return { kind: "circle", id: cf.c.id };
    }
    const ll = makeProjection(this.view, this.w, this.h).toLonLat(x, y);
    const pref = this.props.land ? null : prefectureAt(ll.lon, ll.lat);
    if (pref) return { kind: "region", group: this.group, id: groupIdOf(this.group, pref), pref };
    const real = fromMapSpace(ll.lon, ll.lat);
    return { kind: "sea", lon: real.lon, lat: real.lat };
  }

  // ───────── 每幀 ─────────
  private tick(realDt: number): void {
    if (this.destroyed) return;
    const flow = this.props.flow ?? 1;
    const dt = Math.min(realDt, 0.1) * flow;
    this.time += dt;
    if (this.anim) {
      const a = this.anim;
      a.t += realDt / a.dur;
      const k = a.t >= 1 ? 1 : a.t * a.t * (3 - 2 * a.t);
      const lat = invMercY(mercY(a.from.lat) + (mercY(a.to.lat) - mercY(a.from.lat)) * k);
      this.view = { lon: a.from.lon + (a.to.lon - a.from.lon) * k, lat, zoom: Math.exp(Math.log(a.from.zoom) + (Math.log(a.to.zoom) - Math.log(a.from.zoom)) * k) };
      if (a.t >= 1) this.anim = null;
    }
    if (this.viewReportT > 0) {
      this.viewReportT -= realDt;
      if (this.viewReportT <= 0 && this.pointers.size === 0) this.props.onViewChange?.(this.view);
    }
    if (this.lastMove && this.pointers.size === 0) this.setHover(this.pick(this.lastMove.x, this.lastMove.y), this.lastMove);

    // 螢幕座標的投影（標籤、點選、圖釘位置用）；邏輯座標＝螢幕 ÷ cell
    const proj = makeProjection(this.view, this.w, this.h);
    // 未放大時單指垂直拖曳讓頁面捲動；放大後（或 touchPan=always）地圖自己接管手勢
    const ta = this.view.zoom > 1.25 || this.props.touchPan === "always" ? "none" : "pan-y";
    if (this.app.canvas.style.touchAction !== ta) this.app.canvas.style.touchAction = ta;
    const layers = this.props.layers ?? {};
    const night = nightAmount(this.props.minute);
    this.renderTerrain(proj, layers, night);

    this.usedTexts.clear();
    const boxes: LabelBox[] = [];
    const draws: (() => void)[] = [];
    this.overlay.clear();
    const japan = !this.props.land;
    this.drawOkinawaFrame(proj, japan && layers.okinawaFrame !== false);
    if (japan) this.drawRail(proj);
    if (japan) this.drawCities(proj, night);
    this.drawFreq(proj, !!layers.freqLine, boxes, draws);
    this.drawCircles(proj, layers.circles !== false, boxes, draws);
    this.drawLinks(proj, layers.links !== false, boxes, draws);
    if (japan) this.drawBoats(proj);
    this.drawClouds();
    this.drawPins(proj, layers.pins !== false, night, boxes, draws);
    if (japan) this.collectRegionLabels(proj, layers, boxes, draws);
    this.flushLabels(boxes, draws);
    this.overlayCanvas.getContext("2d")!.putImageData(this.overlayImg, 0, 0);
    this.overlayTex?.source.update();
    this.drawWeather(dt);
    for (const [k, t] of this.texts) if (!this.usedTexts.has(k)) t.visible = false;
    if (this.texts.size > 320) {
      for (const [k, t] of this.texts) {
        if (!this.usedTexts.has(k)) {
          t.destroy();
          this.texts.delete(k);
        }
      }
    }
  }

  private highlightSets(): { hover: Set<PrefId>; sel: Set<PrefId> } {
    const prefsOf = (h: GeoHit | null): PrefId[] => (h && h.kind === "region" ? prefsInGroup(h.group, h.id) : []);
    return { hover: new Set(prefsOf(this.hover)), sel: new Set(prefsOf(this.selection())) };
  }

  private renderTerrain(proj: Projection, layers: NonNullable<GeoMapProps["layers"]>, night: number): void {
    const { hover, sel } = this.highlightSets();
    const frame = Math.floor(this.time * 2.5);
    if (this.landRef !== this.props.land) {
      this.landRef = this.props.land;
      this.landId++;
    }
    const key = `${this.landId}|${this.view.lon.toFixed(4)}|${this.view.lat.toFixed(4)}|${this.view.zoom.toFixed(4)}|${this.fillsKey}|${[...hover].join()}|${[...sel].join()}|${night.toFixed(2)}|${frame}|${layers.coast}|${layers.borders}|${this.lw}x${this.lh}`;
    if (key === this.terrainKey) return;
    this.terrainKey = key;
    const outline = new Map<PrefId, number>();
    const dim = new Set<PrefId>();
    const fills = new Map<PrefId, number>();
    for (const id of PREF_IDS) {
      const f = this.fillMap.get(id);
      if (!f) continue;
      fills.set(id, f.color);
      if (f.outline !== undefined) outline.set(id, f.outline);
    }
    this.terrain.render({
      view: this.view, cw: this.w / this.cell, ch: this.h / this.cell, scale: proj.scale / this.cell, fills, dim, hover, selected: sel, outline,
      night, warm: duskWarmth(night), time: this.time, coast: layers.coast !== false, borders: layers.borders !== false, land: this.props.land,
    });
    this.terrainTex?.source.update();
  }

  /** 螢幕座標 → 邏輯像素 */
  private L(p: { x: number; y: number }): { x: number; y: number } {
    return { x: p.x / this.cell, y: p.y / this.cell };
  }

  private drawOkinawaFrame(p: Projection, on: boolean): void {
    if (!on) return;
    const b = prefBounds("okinawa");
    const a = this.L(p.toScreen(b.minLon - 0.5, b.maxLat + 0.45));
    const z = this.L(p.toScreen(b.maxLon + 0.5, b.minLat - 0.45));
    if (z.x < 0 || a.x > this.lw || z.y < 0 || a.y > this.lh) return;
    const ov = this.overlay;
    const x0 = Math.round(a.x);
    const y0 = Math.round(a.y);
    const x1 = Math.round(z.x);
    const y1 = Math.round(z.y);
    for (let y = Math.max(0, y0); y < Math.min(this.lh, y1); y++) for (let x = Math.max(0, x0); x < Math.min(this.lw, x1); x++) if ((x + y) & 1) ov.put(x, y, 0x0a1022, 0.22);
    ov.line(x0, y0, x1, y0, 0x8fb3e8, 1, 0.6, 2);
    ov.line(x0, y1, x1, y1, 0x8fb3e8, 1, 0.6, 2);
    ov.line(x0, y0, x0, y1, 0x8fb3e8, 1, 0.6, 2);
    ov.line(x1, y0, x1, y1, 0x8fb3e8, 1, 0.6, 2);
  }

  private drawRail(p: Projection): void {
    const ov = this.overlay;
    const zoom = this.view.zoom;
    for (const route of RAIL_ROUTES) {
      for (let i = 1; i < route.length; i++) {
        const a = GEO_PREF_BY_ID[route[i - 1]!];
        const b = GEO_PREF_BY_ID[route[i]!];
        const pa = this.L(project(p, a.lon, a.lat));
        const pb = this.L(project(p, b.lon, b.lat));
        if ((pa.x < -5 && pb.x < -5) || (pa.x > this.lw + 5 && pb.x > this.lw + 5) || (pa.y < -5 && pb.y < -5) || (pa.y > this.lh + 5 && pb.y > this.lh + 5)) continue;
        ov.line(pa.x, pa.y, pb.x, pb.y, 0x1a2238, 1, 0.55);
        ov.line(pa.x, pa.y, pb.x, pb.y, zoom > 2.5 ? 0xc9d3ea : 0x9fb0d4, 1, 0.5, 2);
      }
    }
  }

  private drawCities(p: Projection, night: number): void {
    const ov = this.overlay;
    const zoom = this.view.zoom;
    for (const c of CITY_LIST) {
      const q = this.L(project(p, c.lon, c.lat));
      if (q.x < -8 || q.x > this.lw + 8 || q.y < -8 || q.y > this.lh + 8) continue;
      const n = c.size + (zoom > 3 ? 1 : 0) + (zoom > 8 ? 1 : 0);
      if (c.size === 0 && zoom < 1.6) continue;
      const cnt = 2 + n * 2;
      for (let i = 0; i < cnt; i++) {
        const hx = hash2(c.lon * 100 + i, c.lat * 100, 1);
        const hy = hash2(c.lon * 100, c.lat * 100 + i, 2);
        const bw = 1 + (hash2(i, c.lon * 10, 3) < 0.4 ? 1 : 0);
        const bh = 2 + Math.floor(hash2(i, c.lat * 10, 4) * (2 + n));
        const x = Math.round(q.x + (hx - 0.5) * (4 + n * 3));
        const y = Math.round(q.y + (hy - 0.5) * (3 + n * 2));
        const wall = i % 2 ? 0x7d8db0 : 0x9aa9c8;
        ov.rect(x + 1, y - bh + 1, bw, bh, 0x0a1022, 0.4);
        ov.rect(x, y - bh, bw, bh, wall);
        ov.put(x, y - bh, 0xc7d3ec);
        if (night > 0.2 && hash2(i, x, y) < 0.8) ov.put(x, y - bh + 1 + (i % 2), 0xffd96b, Math.min(1, night * 1.2));
      }
    }
  }

  private drawFreq(p: Projection, on: boolean, boxes: LabelBox[], draws: (() => void)[]): void {
    if (!on) return;
    const pts = FREQ_BORDER.map(([lon, lat]) => this.L(p.toScreen(lon, lat)));
    for (let i = 1; i < pts.length; i++) {
      this.overlay.line(pts[i - 1]!.x, pts[i - 1]!.y, pts[i]!.x, pts[i]!.y, 0x3a2a08, 3, 0.5);
      this.overlay.line(pts[i - 1]!.x, pts[i - 1]!.y, pts[i]!.x, pts[i]!.y, 0xffd166, 1, 1, 3);
    }
    const mid = p.toScreen(138.35, 36.0);
    for (const [txt, dx] of [["50Hz  東", 40], ["西  60Hz", -40]] as const) {
      const id = `freq${dx}`;
      const x = mid.x + dx * Math.min(2.2, Math.max(0.8, p.scale / 50));
      boxes.push({ id, x, y: mid.y, w: 56, h: 14, priority: 90, force: true });
      draws.push(() => this.label(id, txt, 11, 0xffd166, x, mid.y, true, 0.95, true));
    }
  }

  private drawCircles(p: Projection, on: boolean, boxes: LabelBox[], draws: (() => void)[]): void {
    this.frame.circles = [];
    if (!on) return;
    const ov = this.overlay;
    const sel = this.selection();
    for (const c of capCircles(this.props.circles)) {
      const s = project(p, c.lon, c.lat);
      const r = kmToPx(c.radiusKm, c.lat, p.scale);
      if (s.x + r < 0 || s.x - r > this.w || s.y + r < 0 || s.y - r > this.h || r < 2) continue;
      this.frame.circles.push({ c, x: s.x, y: s.y, r });
      const col = toNum(c.color, 0x59d6a0);
      const on2 = sel?.kind === "circle" && sel.id === c.id;
      const l = this.L(s);
      const rl = r / this.cell;
      // 棋盤格抖色填色＋虛線外圈
      ov.disc(l.x, l.y, rl, col, (c.alpha ?? 0.12) * (on2 ? 2.4 : 1.8), true);
      ov.circleOutline(l.x, l.y, rl, darken(col, 0.5), 0.6);
      ov.circleOutline(l.x, l.y, rl, lighten(col, 0.2), 0.95, c.dashed === false ? 0 : 3);
      if (c.label) {
        const id = `circle:${c.id}`;
        boxes.push({ id, x: s.x, y: s.y - r - 8, w: c.label.length * 11 + 8, h: 14, priority: 40 });
        draws.push(() => this.label(id, c.label!, 11, col, s.x, s.y - r - 8, true));
      }
    }
  }

  private drawLinks(p: Projection, on: boolean, boxes: LabelBox[], draws: (() => void)[]): void {
    this.frame.links = [];
    if (!on) return;
    const ov = this.overlay;
    const pinMap = new Map(capPins(this.props.pins).map((x) => [x.id, x]));
    const sel = this.selection();
    const frames: LinkFrame[] = [];
    capLinks(this.props.links).forEach((l, i) => {
      const a = resolveEnd(l.from, pinMap);
      const b = resolveEnd(l.to, pinMap);
      if (!a || !b) return;
      const sa = project(p, a.lon, a.lat);
      const sb = project(p, b.lon, b.lat);
      if (Math.max(sa.x, sb.x) < -40 || Math.min(sa.x, sb.x) > this.w + 40 || Math.max(sa.y, sb.y) < -90 || Math.min(sa.y, sb.y) > this.h + 40) return;
      const cvS = linkCurve(sa, sb, l.curve, i);
      const cv = linkCurve(this.L(sa), this.L(sb), l.curve, i);
      const color = l.color !== undefined ? toNum(l.color) : STATE_COLOR[l.state ?? "ok"];
      const f = l.flow ?? 0.3;
      frames.push({ link: l, cv, cvS, t: f < 0.34 ? 1 : f < 0.67 ? 2 : 3, color });
    });
    this.frame.links = frames;
    const counts = allocMovers(frames.map((f) => (f.link.speed === 0 ? 0 : moverCount(f.link.flow, f.cvS.len) * (f.link.both ? 2 : 1))));
    frames.forEach((f, fi) => {
      const l = f.link;
      const isSel = sel?.kind === "link" && sel.id === l.id;
      const idle = l.state === "idle";
      const t = f.t + (isSel ? 1 : 0);
      const n = Math.max(2, Math.ceil(f.cv.len * 1.6));
      const dashed = l.dashed || idle;
      // 路面：深色外框＋顏色線＋中線亮點（像素公路／電纜）
      for (let pass = 0; pass < 3; pass++) {
        const tt = pass === 0 ? t + 2 : pass === 1 ? t : 1;
        const col = pass === 0 ? darken(f.color, 0.72) : pass === 1 ? (idle ? darken(f.color, 0.3) : f.color) : lighten(f.color, 0.55);
        const al = pass === 0 ? 0.55 : pass === 1 ? 0.95 : t >= 2 ? 0.85 : 0;
        if (al === 0) continue;
        const o2 = Math.floor((tt - 1) / 2);
        for (let i = 0; i <= n; i++) {
          if (dashed && Math.floor(i / 4) % 2 === 1) continue;
          const q = curvePoint(f.cv, i / n);
          const x = Math.round(q.x) - o2;
          const y = Math.round(q.y) - o2;
          for (let j = 0; j < tt; j++) for (let k = 0; k < tt; k++) ov.put(x + k, y + j, col, al);
        }
      }
      const total = counts[fi] ?? 0;
      if (total > 0) {
        const speed = l.speed ?? 1;
        const dirs = l.both ? 2 : 1;
        const per = Math.max(1, Math.round(total / dirs));
        const icon = l.mover ?? "dot";
        for (let d = 0; d < dirs; d++) {
          for (let i = 0; i < per; i++) {
            let tt = moverT(i, per, this.time + d * 0.37, speed, f.cvS.len);
            if (d === 1) tt = 1 - tt;
            const q = curvePoint(f.cv, tt);
            const ang = curveAngle(f.cv, tt) + (d === 1 ? Math.PI : 0);
            const left = Math.cos(ang) < 0;
            if (icon === "bolt" || icon === "dot") {
              for (let k = 4; k >= 1; k--) {
                const t2 = Math.max(0, Math.min(1, tt - (d === 1 ? -1 : 1) * k * 0.01 * Math.min(3, (80 / Math.max(30, f.cv.len)) * 3)));
                const q2 = curvePoint(f.cv, t2);
                ov.put(q2.x, q2.y, lighten(f.color, 0.4), 0.7 - k * 0.14);
              }
              ov.rect(Math.round(q.x) - 1, Math.round(q.y) - 1, 2, 2, 0xffffff);
              ov.put(Math.round(q.x) - 2, Math.round(q.y), f.color, 0.8);
              ov.put(Math.round(q.x) + 1, Math.round(q.y) + 1, f.color, 0.8);
            } else {
              const rows = MOVER_ICONS[icon] ?? MOVER_ICONS.box!;
              ov.stamp(rows, q.x, q.y + 1, iconPalette(f.color), left && icon !== "plane");
              if (icon === "ship") ov.put(q.x + (left ? 4 : -4), q.y + 3, 0xdbe9ff, 0.6);
            }
          }
        }
      }
      if (l.label) {
        const q = curvePoint(f.cvS, 0.5);
        const id = `link:${l.id}`;
        boxes.push({ id, x: q.x, y: q.y - 12, w: l.label.length * 11 + 10, h: 14, priority: (l.priority ?? 0) + 5, force: isSel });
        draws.push(() => this.label(id, l.label!, 10.5, 0xdbe6ff, q.x, q.y - 12, true));
      }
    });
  }

  private drawBoats(p: Projection): void {
    const ov = this.overlay;
    this.boats.forEach(([a, b, c, d], i) => {
      const ph = ((((this.time * (0.025 + (i % 3) * 0.008) + i * 0.17) % 2) + 2) % 2);
      const k = ph < 1 ? ph : 2 - ph;
      const q = this.L(project(p, a + (c - a) * k, b + (d - b) * k));
      if (q.x < -6 || q.x > this.lw + 6 || q.y < -6 || q.y > this.lh + 6) return;
      const left = (c - a) * (ph < 1 ? 1 : -1) < 0;
      for (let j = 1; j <= 4; j++) ov.put(q.x + (left ? j + 3 : -j - 3), q.y + 2, 0xdbe9ff, 0.6 - j * 0.12);
      ov.stamp(MOVER_ICONS.ship!, q.x, q.y, iconPalette(i % 2 ? 0xd96b5b : 0x4f7fd1), left);
    });
  }

  private drawClouds(): void {
    const ov = this.overlay;
    const weather = this.props.weather ?? "clear";
    const count = weather === "cloud" ? 9 : weather === "rain" || weather === "snow" ? 7 : 4;
    const alpha = weather === "clear" ? 0.2 : weather === "cloud" ? 0.34 : 0.3;
    const tone = weather === "rain" || weather === "snow" ? 0x9aa8c4 : 0xffffff;
    for (let i = 0; i < count; i++) {
      const sp = 1.6 + hash2(i, 1, 9) * 2.2;
      const x = ((hash2(i, 2, 9) * (this.lw + 90) + this.time * sp) % (this.lw + 90)) - 45;
      const y = hash2(i, 3, 9) * this.lh;
      const sc = 0.8 + hash2(i, 4, 9) * 1.1;
      for (const [dx, dy, r] of [[0, 0, 4], [5, 1, 5], [11, 0, 4], [6, -2, 4]] as const) {
        ov.disc(x + dx * sc + 4, y + dy * sc + 6, r * sc, 0x050a1c, 0.1, true);
        ov.disc(x + dx * sc, y + dy * sc, r * sc, tone, alpha);
      }
    }
  }

  private drawPins(p: Projection, on: boolean, night: number, boxes: LabelBox[], draws: (() => void)[]): void {
    this.frame.pins = [];
    if (!on) return;
    const ov = this.overlay;
    const cell = this.cell;
    const sel = this.selection();
    const hov = this.hover;
    const list: PinFrame[] = [];
    for (const pin of capPins(this.props.pins)) {
      const s = project(p, pin.lon, pin.lat);
      if (s.x < -30 || s.x > this.w + 30 || s.y < -30 || s.y > this.h + 30) continue;
      const rl = Math.max(5, Math.min(9, Math.round(4.5 + (pin.size ?? 1) * 1.6)));
      list.push({ pin, x: s.x, y: s.y, rl, hit: Math.max(pinHitRadius(pin.size), rl * cell + 4), color: toNum(pin.color, 0x7cc4ff) });
    }
    this.frame.pins = list;
    const isSel = (pin: GeoPin): boolean => sel?.kind === "pin" && sel.id === pin.id;
    const ordered = [...list].sort((a, b) => Number(isSel(a.pin)) - Number(isSel(b.pin)) || a.y - b.y);
    for (const f of ordered) {
      const { pin } = f;
      const s = isSel(pin);
      const h = hov?.kind === "pin" && hov.id === pin.id;
      const dim = !!pin.dim;
      const col = dim ? mixColor(f.color, 0x445066, 0.65) : f.color;
      const cx = f.x / cell;
      const cy = f.y / cell;
      const r = f.rl + (h ? 1 : 0);
      const pu = this.pulses.get(pin.id);
      if (pu) {
        const age = this.time - pu.t0;
        if (age >= 0 && age < 1.5) {
          const k = age / 1.5;
          ov.circleOutline(cx, cy, r + k * 15, col, (1 - k) * 0.95);
          ov.circleOutline(cx, cy, r + k * 15 + 1, col, (1 - k) * 0.5);
        }
      }
      if (pin.alert) {
        const hz = pin.alert === "danger" ? 2.4 : 1.2;
        const ph = (Math.sin(this.time * hz * Math.PI * 2) + 1) / 2;
        const ac = pin.alert === "danger" ? 0xf2514a : 0xf5c451;
        ov.disc(cx, cy, r + 2 + ph * 3, ac, 0.2 + ph * 0.2, true);
        ov.circleOutline(cx, cy, r + 2, ac, ph > 0.4 ? 1 : 0.4);
      }
      if (night > 0.3 && !dim) ov.disc(cx, cy, r + 3, col, 0.1 + night * 0.12, true);
      // 圖釘板：影子、深色底、彩色外框、上緣高光、下方小尖角
      ov.disc(cx + 1, cy + 2, r, 0x000000, 0.35);
      ov.disc(cx, cy, r, 0x0b1226);
      ov.circleOutline(cx, cy, r, s ? 0xffd166 : col, dim ? 0.6 : 1);
      ov.circleOutline(cx, cy, r - 1, darken(col, 0.55), 0.7);
      ov.put(cx - 2, cy - r + 1, lighten(col, 0.6), 0.9);
      ov.put(cx - 1, cy - r + 1, lighten(col, 0.6), 0.9);
      ov.put(cx, cy + r + 1, s ? 0xffd166 : col);
      ov.put(cx - 1, cy + r, s ? 0xffd166 : col);
      ov.put(cx + 1, cy + r, s ? 0xffd166 : col);
      if (pin.ring !== undefined && pin.ring > 0) {
        const k = Math.max(0, Math.min(1, pin.ring));
        const steps = Math.round(r * 8);
        for (let i = 0; i < steps * k; i++) {
          const a = -Math.PI / 2 + (i / steps) * Math.PI * 2;
          ov.put(cx + Math.cos(a) * (r + 2), cy + Math.sin(a) * (r + 2), lighten(col, 0.2));
        }
      }
      ov.stamp(PIN_ICONS[pin.icon ?? "dot"] ?? PIN_ICONS.dot!, cx, cy, iconPalette(col, dim));
      if (pin.label) {
        const id = `pin:${pin.id}`;
        const ly = f.y + (r + 2) * cell + 8;
        const w = Math.max(pin.label.length * 12, (pin.sub?.length ?? 0) * 10) + 8;
        const bh = pin.sub ? 27 : 15;
        const off = (r + 2) * cell + 4;
        // 下方放不下就改放上方、右側、左側
        const box: LabelBox = { id, x: f.x, y: ly, w, h: bh, priority: (pin.priority ?? 0) + (s ? 1000 : 0) + (h ? 500 : 0), force: s || h || !!pin.labelAlways, alts: [{ x: f.x, y: f.y - off - (pin.sub ? 17 : 4) }, { x: f.x + off + w / 2, y: f.y - (pin.sub ? 6 : 0) }, { x: f.x - off - w / 2, y: f.y - (pin.sub ? 6 : 0) }] };
        boxes.push(box);
        draws.push(() => {
          this.label(id, pin.label!, 11.5, dim ? 0x8a95ad : 0xeaf1ff, box.x, box.y, true);
          if (pin.sub) this.label(`${id}:sub`, pin.sub, 10, dim ? 0x6e7a94 : lighten(col, 0.25), box.x, box.y + 13, true);
        });
      }
    }
  }

  private groupCentroid(group: GeoGroup, gid: string): { lon: number; lat: number } {
    const key = `${group}:${gid}`;
    let c = this.groupCentroids.get(key);
    if (c) return c;
    const ids = prefsInGroup(group, gid);
    let lon = 0;
    let lat = 0;
    let wsum = 0;
    for (const id of ids) {
      const pc = prefCentroid(id);
      const b = prefBounds(id);
      const wt = Math.max(0.2, (b.maxLon - b.minLon) * (b.maxLat - b.minLat));
      lon += pc.lon * wt;
      lat += pc.lat * wt;
      wsum += wt;
    }
    c = { lon: lon / (wsum || 1), lat: lat / (wsum || 1) };
    // 群組重心可能落在海裡（例如北陸、九州）：改用最接近重心的縣中心
    if (!prefectureAt(c.lon, c.lat) && ids.length) {
      let best = prefCentroid(ids[0]!);
      let bd = Infinity;
      for (const id of ids) {
        const pc = prefCentroid(id);
        const d = Math.hypot(pc.lon - c.lon, pc.lat - c.lat);
        if (d < bd) {
          bd = d;
          best = pc;
        }
      }
      c = best;
    }
    this.groupCentroids.set(key, c);
    return c;
  }

  private collectRegionLabels(p: Projection, layers: NonNullable<GeoMapProps["layers"]>, boxes: LabelBox[], draws: (() => void)[]): void {
    const group = this.group;
    const regions = this.props.regions;
    const ch = this.props.choropleth;
    const zoom = this.view.zoom;
    const rl = layers.regionLabels ?? "auto";
    const pl = layers.prefLabels ?? "auto";
    const showGroup = rl === true || (rl === "auto" && group !== "prefecture");
    const showPref = pl === true || (pl === "auto" && (group === "prefecture" || zoom >= 2.4));
    const sel = this.selection();
    const night = nightAmount(this.props.minute);
    const textColor = night > 0.5 ? 0xc5d4f2 : 0xf0f5ff;
    if (showGroup && group !== "prefecture") {
      const ids = group === "region" ? Object.keys(GEO_REGION_BY_ID) : Object.keys(GEO_POWER_BY_ID);
      for (const gid of ids) {
        const c = this.groupCentroid(group, gid);
        const s = p.toScreen(c.lon, c.lat);
        if (s.x < -50 || s.x > this.w + 50 || s.y < -30 || s.y > this.h + 30) continue;
        const st = regions?.[gid];
        const name = st?.label ?? groupName(group, gid).replace("電力管內", "").replace("（含新潟）", "");
        const sub = st?.sub ?? (ch && gid in ch.values && ch.format ? ch.format(ch.values[gid]!, gid) : undefined);
        const size = Math.max(11, Math.min(17, 11 + Math.log2(Math.max(1, zoom)) * 1.5));
        const id = `g:${group}:${gid}`;
        const isSel = sel?.kind === "region" && sel.group === group && sel.id === gid;
        boxes.push({ id, x: s.x, y: s.y, w: name.length * size + 8, h: sub ? size * 2.2 : size + 4, priority: 200, force: true });
        draws.push(() => {
          this.label(id, name, size, isSel ? 0xffe3a1 : textColor, s.x, s.y - (sub ? size * 0.55 : 0), true, 0.95, true);
          if (sub) this.label(`${id}:sub`, sub, size - 1.5, 0xffffff, s.x, s.y + size * 0.65, true, 0.95, true);
        });
      }
    }
    if (showPref) {
      const bySub = group === "prefecture";
      for (const id of PREF_IDS) {
        const b = prefBounds(id);
        const a = p.toScreen(b.minLon, b.maxLat);
        const z = p.toScreen(b.maxLon, b.minLat);
        const pw = z.x - a.x;
        const ph = z.y - a.y;
        if (z.x < 0 || a.x > this.w || z.y < 0 || a.y > this.h) continue;
        const info = GEO_PREF_BY_ID[id];
        const gid = groupIdOf(group, id);
        const st = bySub ? regions?.[id] : undefined;
        const name = st?.label ?? info.short;
        const need = name.length * 11 + 6;
        if (pw < need * (bySub ? 0.9 : 1.2) || ph < 14) continue;
        const c = prefCentroid(id);
        const s = p.toScreen(c.lon, c.lat);
        const sub = st?.sub ?? (bySub && ch && gid in ch.values && ch.format ? ch.format(ch.values[gid]!, gid) : undefined);
        const size = bySub ? Math.max(10, Math.min(15, 9.5 + Math.log2(Math.max(1, zoom)) * 1.4)) : 10;
        const lid = `p:${id}`;
        const isSel = sel?.kind === "region" && sel.group === group && sel.id === gid;
        boxes.push({ id: lid, x: s.x, y: s.y, w: name.length * size + 6, h: sub ? size * 2.2 : size + 3, priority: bySub ? 120 : -20, force: isSel });
        draws.push(() => {
          this.label(lid, name, size, isSel ? 0xffe3a1 : bySub ? textColor : 0xc4d2ec, s.x, s.y - (sub ? size * 0.55 : 0), true, bySub ? 0.9 : 0.7, true);
          if (sub) this.label(`${lid}:sub`, sub, size - 1, 0xffffff, s.x, s.y + size * 0.65, true, 0.95, true);
        });
      }
    }
  }

  /** boxes 與 draws 是同步一對一 push 的：通過避讓的才畫 */
  private flushLabels(boxes: LabelBox[], draws: (() => void)[]): void {
    const shown = layoutLabels(boxes);
    for (let i = 0; i < boxes.length; i++) if (shown.has(boxes[i]!.id)) draws[i]?.();
  }

  /** 取得（或建立）一段文字，畫在 (x,y)；每幀用過的才顯示 */
  private label(_key: string, text: string, size: number, color: number, x: number, y: number, center = true, alpha = 1, bold = false): void {
    const k = `${text}|${size.toFixed(1)}|${color}|${bold ? 1 : 0}`;
    let t = this.texts.get(k);
    if (!t) {
      t = new Text({ text, style: { fontFamily: FONT, fontSize: size, fontWeight: bold ? "700" : "600", fill: color, stroke: { color: 0x050810, width: Math.max(2.5, size * 0.28), join: "round" }, align: "center" } });
      t.anchor.set(center ? 0.5 : 0, 0.5);
      this.labelLayer.addChild(t);
      this.texts.set(k, t);
    }
    let key2 = k;
    if (this.usedTexts.has(key2)) {
      let n = 1;
      while (this.usedTexts.has(`${k}#${n}`)) n++;
      key2 = `${k}#${n}`;
      let c = this.texts.get(key2);
      if (!c) {
        c = new Text({ text, style: t.style });
        c.anchor.set(center ? 0.5 : 0, 0.5);
        this.labelLayer.addChild(c);
        this.texts.set(key2, c);
      }
      t = c;
    }
    this.usedTexts.add(key2);
    t.visible = true;
    t.alpha = alpha;
    t.position.set(Math.round(x), Math.round(y));
  }

  /** 天氣粒子：cell 大小的方塊（像素雨雪） */
  private drawWeather(dt: number): void {
    const g = this.weatherG;
    g.clear();
    const kind = this.props.weather ?? "clear";
    const c = this.cell;
    const want = kind === "cloud" ? 0 : weatherCount(kind, this.w, this.h, this.props.weatherIntensity ?? 0.6);
    if (want === 0) {
      this.drops.length = 0;
      return;
    }
    while (this.drops.length < want) this.drops.push({ x: Math.random() * this.w, y: Math.random() * this.h, v: 0.6 + Math.random() * 0.8, s: 0.5 + Math.random() });
    if (this.drops.length > want) this.drops.length = want;
    if (kind === "rain") {
      g.rect(0, 0, this.w, this.h).fill({ color: 0x0a1a3a, alpha: 0.14 });
      for (const d of this.drops) {
        d.y += d.v * 620 * dt;
        d.x -= d.v * 120 * dt;
        if (d.y > this.h) {
          d.y = -12;
          d.x = Math.random() * (this.w + 150);
        }
        const x = Math.round(d.x / c) * c;
        const y = Math.round(d.y / c) * c;
        g.rect(x, y, c, c * 2).fill({ color: 0xaed0ff, alpha: 0.55 });
        g.rect(x + c, y + c * 2, c, c).fill({ color: 0xdff0ff, alpha: 0.35 });
      }
    } else if (kind === "snow") {
      g.rect(0, 0, this.w, this.h).fill({ color: 0xcfe0ff, alpha: 0.05 });
      for (const d of this.drops) {
        d.y += d.v * 55 * dt;
        d.x += Math.sin(this.time * 1.4 + d.s * 9) * 18 * dt;
        if (d.y > this.h) {
          d.y = -6;
          d.x = Math.random() * this.w;
        }
        const sz = d.s > 1 ? c * 2 : c;
        g.rect(Math.round(d.x / c) * c, Math.round(d.y / c) * c, sz, sz).fill({ color: 0xffffff, alpha: 0.85 });
      }
    }
  }
}

function pixelTexture(canvas: HTMLCanvasElement): Texture {
  const t = Texture.from(canvas);
  t.source.scaleMode = "nearest";
  return t;
}

function vignetteTexture(): Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(128, 128, 80, 128, 128, 190);
  g.addColorStop(0, "rgba(4,7,16,0)");
  g.addColorStop(1, "rgba(4,7,16,0.5)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return Texture.from(c);
}

function viewKeyOf(v: GeoViewSpec | undefined): string {
  if (!v || v === "japan") return "japan";
  if (v === "kinki") return "kinki";
  if ("prefs" in v) return `p:${v.prefs.join(",")}`;
  return `v:${v.lon.toFixed(3)},${v.lat.toFixed(3)},${v.zoom.toFixed(3)}`;
}
