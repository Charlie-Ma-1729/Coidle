/**
 * 共用日本地圖的 Pixi 場景。只在掛載時才由 GeoMapView 動態載入，離開就 destroy。
 * 結構：海面（漸層貼圖）→ 經緯網格 → world（縣填色、海岸光暈、縣界、高亮；用容器的縮放與位移做平移縮放）
 *      → 夜色 → 圓圈／連線／移動物件／圖釘（螢幕座標，每幀重畫）→ 標籤 → 天氣 → 暗角。
 * 動畫只是示意，數值以伺服器為準。
 */
import "pixi.js/unsafe-eval";
import { Application, Container, Graphics, Sprite, Text, Texture } from "pixi.js";
import {
  FREQ_BORDER, GEO_PREF_BY_ID, GEO_POWER_BY_ID, GEO_REGION_BY_ID, KINKI_PREFECTURES, PREF_IDS, clampZoom, fromMapSpace, groupIdOf, groupName,
  invMercY, makeProjection, mercY, panBy, prefBounds, prefCentroid, prefRings, prefectureAt, prefsInGroup, viewJapan, viewOfPrefs, zoomAt,
  type GeoGroup, type GeoView, type PrefId, type Projection,
} from "@coidle/shared";
import { drawIcon } from "./icons";
import {
  STATE_COLOR, allocMovers, capCircles, capLinks, capPins, curveAngle, curvePoint, distToCurve, kmToPx, layoutLabels, linkCurve, linkWidth, mixColor,
  moverCount, moverT, nightAmount, duskWarmth, pinHitRadius, pinRadius, project, resolveEnd, resolveFills, toNum, weatherCount,
  type Curve, type LabelBox, type ResolvedFill,
} from "./geomapModel";
import type { GeoCircle, GeoHit, GeoLink, GeoMapProps, GeoPin, GeoViewSpec } from "./types";

const FONT = '"Microsoft JhengHei","PingFang TC","Noto Sans TC",system-ui,sans-serif';
const SEA_TOP = 0x0d1832;
const SEA_BOTTOM = 0x080c1c;
const LAND_EDGE = 0x8fb3e8;

export interface SceneCallbacks {
  onHover(hit: GeoHit | null, x: number, y: number): void;
  onPick(hit: GeoHit): void;
  onView(view: GeoView): void;
}

/** world 座標：x＝經度、y＝−麥卡托 y。第一次用才建。 */
let worldRings: Record<PrefId, number[][]> | null = null;
function getWorldRings(): Record<PrefId, number[][]> {
  if (worldRings) return worldRings;
  const src = prefRings();
  const out = {} as Record<PrefId, number[][]>;
  for (const id of PREF_IDS) {
    out[id] = src[id].map((r) => {
      const a: number[] = new Array(r.length);
      for (let i = 0; i < r.length; i += 2) {
        a[i] = r[i]!;
        a[i + 1] = -mercY(r[i + 1]!);
      }
      return a;
    });
  }
  worldRings = out;
  return out;
}

function gradientTexture(top: number, bottom: number): Texture {
  const c = document.createElement("canvas");
  c.width = 4;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, `#${top.toString(16).padStart(6, "0")}`);
  g.addColorStop(1, `#${bottom.toString(16).padStart(6, "0")}`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 256);
  return Texture.from(c);
}
function vignetteTexture(): Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(128, 128, 70, 128, 128, 182);
  g.addColorStop(0, "rgba(4,7,16,0)");
  g.addColorStop(1, "rgba(4,7,16,0.62)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return Texture.from(c);
}

interface PinFrame {
  pin: GeoPin;
  x: number;
  y: number;
  r: number;
  hit: number;
  color: number;
}
interface LinkFrame {
  link: GeoLink;
  cv: Curve;
  width: number;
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

export class GeoMapScene {
  private app!: Application;
  private root = new Container();
  private sea!: Sprite;
  private graticule = new Graphics();
  private world = new Container();
  private halo = new Graphics();
  private fills = new Map<PrefId, Graphics>();
  private fillColors = new Map<PrefId, string>();
  private borders = new Graphics();
  private hiG = new Graphics();
  private frameG = new Graphics();
  private freqG = new Graphics();
  private nightG = new Graphics();
  private circlesG = new Graphics();
  private linksG = new Graphics();
  private moversG = new Graphics();
  private pinsG = new Graphics();
  private labelBg = new Graphics();
  private labelLayer = new Container();
  private weatherG = new Graphics();
  private vignette!: Sprite;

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
  private haloScale = 0;
  private hiKey = "";
  private fillsKey = "";
  private group: GeoGroup = "prefecture";
  private fillMap = new Map<PrefId, ResolvedFill>();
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

  private constructor(private host: HTMLElement) {}

  static async create(host: HTMLElement, cb: SceneCallbacks): Promise<GeoMapScene> {
    const s = new GeoMapScene(host);
    s.cb = cb;
    const app = new Application();
    await app.init({ background: SEA_BOTTOM, resizeTo: host, antialias: true, resolution: Math.min(window.devicePixelRatio || 1, 2), autoDensity: true });
    if (s.destroyed) {
      app.destroy(true, { children: true });
      return s;
    }
    s.app = app;
    host.appendChild(app.canvas);
    app.canvas.style.display = "block";
    app.canvas.style.touchAction = "none";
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
    const app = this.app;
    this.sea = new Sprite(gradientTexture(SEA_TOP, SEA_BOTTOM));
    this.vignette = new Sprite(vignetteTexture());
    this.vignette.eventMode = "none";
    this.world.addChild(this.halo);
    const rings = getWorldRings();
    for (const id of PREF_IDS) {
      const g = new Graphics();
      this.fills.set(id, g);
      this.world.addChild(g);
    }
    void rings;
    this.world.addChild(this.borders, this.hiG);
    this.root.addChild(this.sea, this.graticule, this.world, this.frameG, this.freqG, this.nightG, this.circlesG, this.linksG, this.moversG, this.pinsG, this.labelBg, this.labelLayer, this.weatherG, this.vignette);
    app.stage.addChild(this.root);
    this.drawBorders();
    this.layoutStatic();
    this.applyProps(this.props, true);
  }

  private layoutStatic(): void {
    this.sea.width = this.w;
    this.sea.height = this.h;
    this.vignette.width = this.w;
    this.vignette.height = this.h;
    this.haloScale = 0;
    if (this.viewKey === "kinki" || this.viewKey.startsWith("p:")) this.view = this.resolveView(this.viewKey === "kinki" ? "kinki" : this.props.view);
  }

  private drawBorders(): void {
    const rings = getWorldRings();
    const g = this.borders;
    g.clear();
    for (const id of PREF_IDS) for (const r of rings[id]) g.poly(r, true);
    g.stroke({ width: 1, color: LAND_EDGE, alpha: 0.3, pixelLine: true });
  }

  private drawHalo(scale: number): void {
    const rings = getWorldRings();
    const g = this.halo;
    g.clear();
    for (const [w, a] of [[14, 0.05], [7, 0.1], [3, 0.2]] as const) {
      for (const id of PREF_IDS) for (const r of rings[id]) g.poly(r, true);
      g.stroke({ width: w / scale, color: 0x3d78c4, alpha: a, join: "round" });
    }
    this.haloScale = scale;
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
      this.app.destroy(true, { children: true, texture: true });
    }
    this.texts.clear();
  }

  // ───────── 資料 → 狀態 ─────────
  private applyProps(p: GeoMapProps, first: boolean): void {
    this.group = p.groupBy ?? "prefecture";
    // 視角：值變了才移動
    const key = viewKeyOf(p.view);
    if (first || key !== this.propViewKey) this.applyViewSpec(p.view, !first && this.propViewKey !== "", false);
    this.propViewKey = key;
    // 填色：只重畫有變的縣
    const fills = resolveFills(this.group, p.regions, p.choropleth);
    this.fillMap = new Map(PREF_IDS.map((id) => [id, fills[id]]));
    const rings = getWorldRings();
    for (const id of PREF_IDS) {
      const f = fills[id];
      const k = `${f.color}|${f.alpha}`;
      if (this.fillColors.get(id) === k) continue;
      this.fillColors.set(id, k);
      const g = this.fills.get(id)!;
      g.clear();
      for (const r of rings[id]) g.poly(r, true);
      g.fill({ color: f.color, alpha: f.alpha });
    }
    // 脈衝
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
        // 滑鼠懸停（沒按著）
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
      const d = distToCurve(x, y, lf.cv);
      if (d < Math.max(9, lf.width / 2 + 6) && d < bd) {
        bl = lf;
        bd = d;
      }
    }
    if (bl) return { kind: "link", id: bl.link.id };
    for (const cf of this.frame.circles) {
      const d = Math.abs(Math.hypot(cf.x - x, cf.y - y) - cf.r);
      if (d < 8) return { kind: "circle", id: cf.c.id };
    }
    const proj = makeProjection(this.view, this.w, this.h);
    const ll = proj.toLonLat(x, y);
    const pref = prefectureAt(ll.lon, ll.lat);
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
    if (this.lastMove && this.pointers.size === 0) {
      this.setHover(this.pick(this.lastMove.x, this.lastMove.y), this.lastMove);
    }

    const proj = makeProjection(this.view, this.w, this.h);
    // world 變換
    this.world.scale.set(proj.scale);
    this.world.position.set(this.w / 2 - this.view.lon * proj.scale, this.h / 2 + mercY(this.view.lat) * proj.scale);
    if (!this.haloScale || Math.abs(Math.log(proj.scale / this.haloScale)) > 0.12) this.drawHalo(proj.scale);
    const layers = this.props.layers ?? {};
    this.halo.visible = layers.coast !== false;
    this.borders.visible = layers.borders !== false;
    this.drawHighlights(proj);
    this.drawGraticule(proj, layers.graticule !== false);
    this.drawOkinawaFrame(proj, layers.okinawaFrame !== false);

    const night = nightAmount(this.props.minute);
    this.drawNight(night);
    this.usedTexts.clear();
    this.labelBg.clear();
    const boxes: LabelBox[] = [];
    const draws: (() => void)[] = [];

    this.drawFreq(proj, !!layers.freqLine, boxes, draws);
    this.drawCircles(proj, layers.circles !== false, boxes, draws);
    this.drawLinks(proj, layers.links !== false, boxes, draws);
    this.drawPins(proj, layers.pins !== false, night, boxes, draws);
    this.collectRegionLabels(proj, layers, boxes, draws);
    this.flushLabels(boxes, draws);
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

  private drawHighlights(proj: Projection): void {
    const sel = this.selection();
    const hov = this.hover;
    const outlines: [PrefId, number][] = [];
    for (const id of PREF_IDS) {
      const o = this.fillMap.get(id)?.outline;
      if (o !== undefined) outlines.push([id, o]);
    }
    const prefsOf = (h: GeoHit | null): PrefId[] => (h && h.kind === "region" ? prefsInGroup(h.group, h.id) : []);
    const key = `${proj.scale.toFixed(1)}|${prefsOf(sel).join()}|${prefsOf(hov).join()}|${outlines.map((o) => o.join(":")).join()}`;
    if (key === this.hiKey) return;
    this.hiKey = key;
    const rings = getWorldRings();
    const g = this.hiG;
    g.clear();
    const draw = (ids: PrefId[], color: number, w: number, fillA: number): void => {
      if (!ids.length) return;
      for (const id of ids) for (const r of rings[id]) g.poly(r, true);
      if (fillA > 0) g.fill({ color, alpha: fillA });
      for (const id of ids) for (const r of rings[id]) g.poly(r, true);
      g.stroke({ width: w / proj.scale, color, alpha: 0.95, join: "round" });
    };
    for (const [id, c] of outlines) draw([id], c, 2, 0);
    draw(prefsOf(hov), 0xffffff, 1.6, 0.08);
    draw(prefsOf(sel), 0xffd166, 2.6, 0.12);
  }

  private drawGraticule(p: Projection, on: boolean): void {
    const g = this.graticule;
    g.clear();
    if (!on) return;
    const px = p.scale;
    const step = px > 220 ? 0.5 : px > 100 ? 1 : px > 45 ? 2 : 4;
    const tl = p.toLonLat(0, 0);
    const br = p.toLonLat(this.w, this.h);
    const lon0 = Math.floor(tl.lon / step) * step;
    for (let lon = lon0; lon <= br.lon + step; lon += step) {
      const x = p.toScreen(lon, tl.lat).x;
      g.moveTo(x, 0).lineTo(x, this.h);
    }
    const lat0 = Math.floor(br.lat / step) * step;
    for (let lat = lat0; lat <= tl.lat + step; lat += step) {
      const y = p.toScreen(tl.lon, lat).y;
      g.moveTo(0, y).lineTo(this.w, y);
    }
    g.stroke({ width: 1, color: 0x6f93d6, alpha: 0.06, pixelLine: true });
  }

  private drawOkinawaFrame(p: Projection, on: boolean): void {
    const g = this.frameG;
    g.clear();
    if (!on) return;
    const b = prefBounds("okinawa");
    const a = p.toScreen(b.minLon - 0.5, b.maxLat + 0.45);
    const z = p.toScreen(b.maxLon + 0.5, b.minLat - 0.45);
    if (z.x < 0 || a.x > this.w || z.y < 0 || a.y > this.h) return;
    g.roundRect(a.x, a.y, z.x - a.x, z.y - a.y, 6).stroke({ width: 1, color: 0x8fb3e8, alpha: 0.28, pixelLine: true });
    g.roundRect(a.x, a.y, z.x - a.x, z.y - a.y, 6).fill({ color: 0x0a1330, alpha: 0.28 });
  }

  private drawNight(night: number): void {
    const g = this.nightG;
    g.clear();
    if (night <= 0.01) return;
    g.rect(0, 0, this.w, this.h).fill({ color: 0x050a1e, alpha: night * 0.5 });
    const warm = duskWarmth(night);
    if (warm > 0.02) g.rect(0, 0, this.w, this.h).fill({ color: 0xff9a4d, alpha: warm * 0.07 });
  }

  private drawFreq(p: Projection, on: boolean, boxes: LabelBox[], draws: (() => void)[]): void {
    const g = this.freqG;
    g.clear();
    if (!on) return;
    const pts = FREQ_BORDER.map(([lon, lat]) => p.toScreen(lon, lat));
    // 虛線
    let acc = 0;
    let drawing = true;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      let d = 0;
      while (d < len) {
        const seg = Math.min(drawing ? 7 : 5 - 0, len - d, (drawing ? 7 : 5) - acc);
        if (drawing) g.moveTo(a.x + ((b.x - a.x) * d) / len, a.y + ((b.y - a.y) * d) / len).lineTo(a.x + ((b.x - a.x) * (d + seg)) / len, a.y + ((b.y - a.y) * (d + seg)) / len);
        d += seg;
        acc += seg;
        if (acc >= (drawing ? 7 : 5) - 1e-6) {
          acc = 0;
          drawing = !drawing;
        }
      }
    }
    g.stroke({ width: 1.8, color: 0xffd166, alpha: 0.9 });
    const mid = p.toScreen(138.35, 36.0);
    const nightA = 0.9;
    for (const [txt, dx] of [["50Hz  東", 40], ["西  60Hz", -40]] as const) {
      boxes.push({ id: `freq${dx}`, x: mid.x + dx * Math.min(2.2, Math.max(0.8, p.scale / 50)), y: mid.y, w: 56, h: 14, priority: 90, force: true });
      const id = `freq${dx}`;
      draws.push(() => this.label(id, txt, 11, 0xffd166, mid.x + dx * Math.min(2.2, Math.max(0.8, p.scale / 50)), mid.y, true, nightA));
    }
  }

  private drawCircles(p: Projection, on: boolean, boxes: LabelBox[], draws: (() => void)[]): void {
    const g = this.circlesG;
    g.clear();
    this.frame.circles = [];
    if (!on) return;
    for (const c of capCircles(this.props.circles)) {
      const s = project(p, c.lon, c.lat);
      const r = kmToPx(c.radiusKm, c.lat, p.scale);
      if (s.x + r < 0 || s.x - r > this.w || s.y + r < 0 || s.y - r > this.h || r < 2) continue;
      this.frame.circles.push({ c, x: s.x, y: s.y, r });
      const col = toNum(c.color, 0x59d6a0);
      const sel = this.selection();
      const on2 = sel?.kind === "circle" && sel.id === c.id;
      g.circle(s.x, s.y, r).fill({ color: col, alpha: (c.alpha ?? 0.12) * (on2 ? 1.6 : 1) });
      if (c.dashed) {
        const n = Math.max(12, Math.min(90, Math.round(r / 5)));
        for (let i = 0; i < n; i += 2) {
          const a0 = (i / n) * Math.PI * 2;
          const a1 = ((i + 1) / n) * Math.PI * 2;
          g.moveTo(s.x + Math.cos(a0) * r, s.y + Math.sin(a0) * r).arc(s.x, s.y, r, a0, a1);
        }
        g.stroke({ width: 1.6, color: col, alpha: 0.75 });
      } else g.circle(s.x, s.y, r).stroke({ width: on2 ? 2.4 : 1.4, color: col, alpha: 0.75 });
      if (c.label) {
        const id = `circle:${c.id}`;
        boxes.push({ id, x: s.x, y: s.y - r - 8, w: c.label.length * 11 + 8, h: 14, priority: 40 });
        draws.push(() => this.label(id, c.label!, 11, col, s.x, s.y - r - 8, true));
      }
    }
  }

  private drawLinks(p: Projection, on: boolean, boxes: LabelBox[], draws: (() => void)[]): void {
    const lg = this.linksG;
    const mg = this.moversG;
    lg.clear();
    mg.clear();
    this.frame.links = [];
    if (!on) return;
    const pinMap = new Map(capPins(this.props.pins).map((x) => [x.id, x]));
    const links = capLinks(this.props.links);
    const sel = this.selection();
    const hov = this.hover;
    const frames: LinkFrame[] = [];
    links.forEach((l, i) => {
      const a = resolveEnd(l.from, pinMap);
      const b = resolveEnd(l.to, pinMap);
      if (!a || !b) return;
      const sa = project(p, a.lon, a.lat);
      const sb = project(p, b.lon, b.lat);
      const cv = linkCurve(sa, sb, l.curve, i);
      const minx = Math.min(sa.x, sb.x) - 40;
      const maxx = Math.max(sa.x, sb.x) + 40;
      const miny = Math.min(sa.y, sb.y) - 80;
      const maxy = Math.max(sa.y, sb.y) + 40;
      if (maxx < 0 || minx > this.w || maxy < 0 || miny > this.h) return;
      const color = l.color !== undefined ? toNum(l.color) : STATE_COLOR[l.state ?? "ok"];
      frames.push({ link: l, cv, width: linkWidth(l.flow), color });
    });
    this.frame.links = frames;
    const counts = allocMovers(frames.map((f) => (f.link.speed === 0 ? 0 : moverCount(f.link.flow, f.cv.len) * (f.link.both ? 2 : 1))));
    frames.forEach((f, fi) => {
      const l = f.link;
      const isSel = sel?.kind === "link" && sel.id === l.id;
      const isHov = hov?.kind === "link" && hov.id === l.id;
      const w = f.width + (isSel ? 1.5 : isHov ? 0.8 : 0);
      const idle = l.state === "idle";
      const path = (): void => {
        lg.moveTo(f.cv.a.x, f.cv.a.y).quadraticCurveTo(f.cv.c.x, f.cv.c.y, f.cv.b.x, f.cv.b.y);
      };
      path();
      lg.stroke({ width: w + 5, color: f.color, alpha: idle ? 0.05 : 0.14 + (isSel ? 0.12 : 0), cap: "round" });
      if (l.dashed || idle) {
        const n = Math.max(6, Math.round(f.cv.len / 11));
        for (let i = 0; i < n; i++) {
          const t0 = i / n;
          const t1 = Math.min(1, t0 + 0.55 / n);
          const q0 = curvePoint(f.cv, t0);
          const q1 = curvePoint(f.cv, t1);
          lg.moveTo(q0.x, q0.y).lineTo(q1.x, q1.y);
        }
        lg.stroke({ width: Math.max(1.2, w * 0.7), color: f.color, alpha: idle ? 0.35 : 0.7, cap: "round" });
      } else {
        path();
        lg.stroke({ width: w + 0.6, color: f.color, alpha: 0.9, cap: "round" });
        path();
        lg.stroke({ width: Math.max(1, w * 0.35), color: mixColor(f.color, 0xffffff, 0.55), alpha: 0.5, cap: "round" });
      }
      // 移動物件
      const total = counts[fi] ?? 0;
      if (total > 0) {
        const speed = l.speed ?? 1;
        const dirs = l.both ? 2 : 1;
        const per = Math.max(1, Math.round(total / dirs));
        const icon = l.mover ?? "dot";
        const size = Math.max(5, Math.min(9, 4.5 + w * 0.65));
        for (let d = 0; d < dirs; d++) {
          for (let i = 0; i < per; i++) {
            let t = moverT(i, per, this.time + d * 0.37, speed, f.cv.len);
            if (d === 1) t = 1 - t;
            const q = curvePoint(f.cv, t);
            const ang = curveAngle(f.cv, t) + (d === 1 ? Math.PI : 0);
            if (icon === "bolt" || icon === "dot") {
              // 發光小點＋拖尾
              for (let k = 3; k >= 0; k--) {
                const tt = Math.max(0, Math.min(1, t - (d === 1 ? -1 : 1) * k * 0.012 * (60 / Math.max(60, f.cv.len)) * 3));
                const qq = curvePoint(f.cv, tt);
                mg.circle(qq.x, qq.y, size * (0.35 + 0.15 * (4 - k)) * (icon === "bolt" ? 1.2 : 1)).fill({ color: mixColor(f.color, 0xffffff, 0.5), alpha: 0.18 + (4 - k) * 0.16 });
              }
              mg.circle(q.x, q.y, size * 0.5).fill({ color: 0xffffff, alpha: 0.95 });
            } else {
              const flip = Math.cos(ang) < 0;
              mg.circle(q.x, q.y, size * 1.45).fill({ color: 0x0b1226, alpha: 0.85 });
              mg.circle(q.x, q.y, size * 1.45).stroke({ width: 1.2, color: f.color, alpha: 0.9 });
              drawIcon(mg, icon, q.x, q.y, size * 0.95, 0xffffff, { flip: icon === "truck" || icon === "box" ? flip : false, rot: icon === "plane" || icon === "ship" ? ang : 0 });
            }
          }
        }
      }
      if (l.label) {
        const q = curvePoint(f.cv, 0.5);
        const id = `link:${l.id}`;
        boxes.push({ id, x: q.x, y: q.y - 9, w: l.label.length * 11 + 10, h: 14, priority: (l.priority ?? 0) + 5, force: isSel });
        draws.push(() => this.label(id, l.label!, 10.5, 0xdbe6ff, q.x, q.y - 9, true));
      }
    });
  }

  private drawPins(p: Projection, on: boolean, night: number, boxes: LabelBox[], draws: (() => void)[]): void {
    const g = this.pinsG;
    g.clear();
    this.frame.pins = [];
    if (!on) return;
    const sel = this.selection();
    const hov = this.hover;
    const list: PinFrame[] = [];
    for (const pin of capPins(this.props.pins)) {
      const s = project(p, pin.lon, pin.lat);
      if (s.x < -30 || s.x > this.w + 30 || s.y < -30 || s.y > this.h + 30) continue;
      list.push({ pin, x: s.x, y: s.y, r: pinRadius(pin.size), hit: pinHitRadius(pin.size), color: toNum(pin.color, 0x7cc4ff) });
    }
    this.frame.pins = list;
    const isSel = (pin: GeoPin): boolean => sel?.kind === "pin" && sel.id === pin.id;
    const ordered = [...list].sort((a, b) => Number(isSel(a.pin)) - Number(isSel(b.pin)) || a.y - b.y);
    for (const f of ordered) {
      const { pin } = f;
      const s = isSel(pin);
      const h = hov?.kind === "pin" && hov.id === pin.id;
      const dim = !!pin.dim;
      const r = f.r * (h ? 1.12 : 1);
      const col = dim ? mixColor(f.color, 0x445066, 0.65) : f.color;
      // 脈衝
      const pu = this.pulses.get(pin.id);
      if (pu) {
        const age = this.time - pu.t0;
        if (age >= 0 && age < 1.5) {
          const k = age / 1.5;
          g.circle(f.x, f.y, r + k * 46).stroke({ width: 2.2 * (1 - k) + 0.5, color: col, alpha: (1 - k) * 0.85 });
          g.circle(f.x, f.y, r + k * 26).fill({ color: col, alpha: (1 - k) * 0.12 });
        }
      }
      // 警示閃爍
      if (pin.alert) {
        const hz = pin.alert === "danger" ? 2.4 : 1.2;
        const ph = (Math.sin(this.time * hz * Math.PI * 2) + 1) / 2;
        const ac = pin.alert === "danger" ? 0xf2514a : 0xf5c451;
        g.circle(f.x, f.y, r + 5 + ph * 7).fill({ color: ac, alpha: 0.12 + ph * 0.22 });
        g.circle(f.x, f.y, r + 3).stroke({ width: 1.6, color: ac, alpha: 0.5 + ph * 0.5 });
      }
      // 夜裡亮一點的光暈
      g.circle(f.x, f.y, r + 6).fill({ color: col, alpha: (dim ? 0.04 : 0.1) + night * (dim ? 0.02 : 0.12) });
      // 本體
      g.circle(f.x + 0.8, f.y + 1.6, r).fill({ color: 0x000000, alpha: 0.35 });
      g.circle(f.x, f.y, r).fill({ color: 0x0b1226, alpha: 0.95 });
      g.circle(f.x, f.y, r).stroke({ width: s ? 2.6 : 1.8, color: s ? 0xffd166 : col, alpha: dim ? 0.55 : 1 });
      if (pin.ring !== undefined) {
        const k = Math.max(0, Math.min(1, pin.ring));
        if (k > 0) g.moveTo(f.x + Math.cos(-Math.PI / 2) * (r + 3.5), f.y + Math.sin(-Math.PI / 2) * (r + 3.5)).arc(f.x, f.y, r + 3.5, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2).stroke({ width: 2.2, color: col, alpha: 0.9, cap: "round" });
      }
      drawIcon(g, pin.icon ?? "dot", f.x, f.y, r * 0.62, dim ? mixColor(col, 0x8a95ad, 0.4) : col);
      if (pin.label) {
        const id = `pin:${pin.id}`;
        const text = pin.sub ? `${pin.label}` : pin.label;
        const ly = f.y + r + 9;
        boxes.push({ id, x: f.x, y: ly, w: text.length * 11 + 10, h: pin.sub ? 26 : 15, priority: (pin.priority ?? 0) + (s ? 1000 : 0) + (h ? 500 : 0) + pin.size! * 0, force: s || h || !!pin.labelAlways });
        draws.push(() => {
          this.label(id, text, 11.5, dim ? 0x8a95ad : 0xeaf1ff, f.x, ly, true);
          if (pin.sub) this.label(`${id}:sub`, pin.sub, 10, dim ? 0x6e7a94 : col, f.x, ly + 13, true);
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
    const textColor = night > 0.5 ? 0xc5d4f2 : 0xe6eefc;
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
        // 縣太小就不標；自動模式下，小縣要放大才看得到
        if (pw < need * (bySub ? 0.9 : 1.2) || ph < 14) continue;
        const c = prefCentroid(id);
        const s = p.toScreen(c.lon, c.lat);
        const sub = st?.sub ?? (bySub && ch && gid in ch.values && ch.format ? ch.format(ch.values[gid]!, gid) : undefined);
        const size = bySub ? Math.max(10, Math.min(15, 9.5 + Math.log2(Math.max(1, zoom)) * 1.4)) : 10;
        const lid = `p:${id}`;
        const isSel = sel?.kind === "region" && sel.group === group && sel.id === gid;
        boxes.push({ id: lid, x: s.x, y: s.y, w: name.length * size + 6, h: sub ? size * 2.2 : size + 3, priority: bySub ? 120 : -20, force: isSel });
        draws.push(() => {
          this.label(lid, name, size, isSel ? 0xffe3a1 : bySub ? textColor : 0xaebfdc, s.x, s.y - (sub ? size * 0.55 : 0), true, bySub ? 0.9 : 0.62, true);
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
  private label(key: string, text: string, size: number, color: number, x: number, y: number, center = true, alpha = 1, bold = false): void {
    const k = `${text}|${size.toFixed(1)}|${color}|${bold ? 1 : 0}`;
    let t = this.texts.get(k);
    if (!t) {
      t = new Text({ text, style: { fontFamily: FONT, fontSize: size, fontWeight: bold ? "700" : "600", fill: color, stroke: { color: 0x050810, width: Math.max(2.5, size * 0.28), join: "round" }, align: "center" } });
      t.anchor.set(center ? 0.5 : 0, 0.5);
      this.labelLayer.addChild(t);
      this.texts.set(k, t);
    }
    // 同一種文字同一幀出現多次（例如兩個圖釘都叫「倉庫」）就複製一份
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
    void key;
  }

  private drawWeather(dt: number): void {
    const g = this.weatherG;
    g.clear();
    const kind = this.props.weather ?? "clear";
    const want = weatherCount(kind, this.w, this.h, this.props.weatherIntensity ?? 0.6);
    if (kind === "clear" || want === 0) {
      this.drops.length = 0;
      return;
    }
    while (this.drops.length < want) this.drops.push({ x: Math.random() * this.w, y: Math.random() * this.h, v: 0.6 + Math.random() * 0.8, s: 0.5 + Math.random() });
    if (this.drops.length > want) this.drops.length = want;
    if (kind === "rain") {
      g.rect(0, 0, this.w, this.h).fill({ color: 0x0a1a3a, alpha: 0.16 });
      for (const d of this.drops) {
        d.y += d.v * 620 * dt;
        d.x -= d.v * 150 * dt;
        if (d.y > this.h) {
          d.y = -12;
          d.x = Math.random() * (this.w + 150);
        }
        g.moveTo(d.x, d.y).lineTo(d.x - 3, d.y + 10 * d.v);
      }
      g.stroke({ width: 1, color: 0xaed0ff, alpha: 0.4 });
    } else if (kind === "snow") {
      g.rect(0, 0, this.w, this.h).fill({ color: 0xcfe0ff, alpha: 0.05 });
      for (const d of this.drops) {
        d.y += d.v * 55 * dt;
        d.x += Math.sin(this.time * 1.4 + d.s * 9) * 18 * dt;
        if (d.y > this.h) {
          d.y = -6;
          d.x = Math.random() * this.w;
        }
        g.circle(d.x, d.y, 0.9 + d.s * 1.2).fill({ color: 0xffffff, alpha: 0.75 });
      }
    } else {
      // 雲：慢慢飄的大橢圓
      for (const d of this.drops) {
        d.x += d.v * 9 * dt;
        if (d.x > this.w + 160) d.x = -160;
        g.ellipse(d.x, (d.y / this.h) * this.h * 0.98, 70 + d.s * 70, 22 + d.s * 22).fill({ color: 0x9fb4d8, alpha: 0.07 });
      }
    }
  }
}

function viewKeyOf(v: GeoViewSpec | undefined): string {
  if (!v || v === "japan") return "japan";
  if (v === "kinki") return "kinki";
  if ("prefs" in v) return `p:${v.prefs.join(",")}`;
  return `v:${v.lon.toFixed(3)},${v.lat.toFixed(3)},${v.zoom.toFixed(3)}`;
}
