// 設施樓層（地下停車場、影城、保齡球館…）的小畫面：自己一個 Pixi 場景，進到設施樓層才載入。
// 各種設施的平面圖與人車模擬在 facility/ 底下一種一個模組（見 facility/types.ts）；這裡只管場景、縮放、時鐘。
// Pixi 要先載入不用 eval 的實作（見 scene.ts 開頭說明）。
//
// ⚠ Pixi v8 的批次物件池是全域共用的：銷毀任何一個 Application，會把主場景（同時還活著）正在用的批次一起弄壞，
// 主場景下一格就丟例外、整個畫面黑掉。所以這裡的 Application 全站只建一次，離開設施樓層只「停靠」（release：
// 拔出畫布、停 ticker），不銷毀；等主場景銷毀時由 facilitypark.disposeFacilityApp() 一併收掉。
import "pixi.js/unsafe-eval";
import { Application, Container, Graphics } from "pixi.js";
import { makeRng } from "./crowd";
import { createFacilityView } from "./facility/registry";
import type { FacilityClock, FacilityView } from "./facility/types";
import { setFacilityDisposer } from "./facilitypark";
import { specKey, type FacilitySpec } from "./facilityspec";

export type { FacilityClock } from "./facility/types";

/** 全站唯一的設施場景（建好之後所有設施樓層共用，換樓層只換內容） */
let shared: Promise<FacilityScene> | null = null;

export class FacilityScene {
  private app!: Application;
  private world = new Container();
  private bg = new Graphics();
  private dyn = new Graphics();
  private view: FacilityView | null = null;
  private key = "";
  private clock: FacilityClock = { minute: 13 * 60, open: 10, close: 22, weekend: false, flow: 1 };
  private disposed = false;
  private ro: ResizeObserver | null = null;
  private host: HTMLElement | null = null;

  private constructor() {}

  /** 取得共用場景並掛到 host 上（第一次才真的建立 Pixi Application） */
  static async create(host: HTMLElement): Promise<FacilityScene> {
    shared ??= FacilityScene.init();
    const s = await shared;
    s.attach(host);
    return s;
  }

  private static async init(): Promise<FacilityScene> {
    const s = new FacilityScene();
    const app = new Application();
    await app.init({ background: 0x0a0e1d, antialias: false, width: 16, height: 16, resolution: Math.min(window.devicePixelRatio || 1, 2), autoDensity: true, roundPixels: true });
    s.app = app;
    app.canvas.style.display = "block";
    s.world.addChild(s.bg, s.dyn);
    app.stage.addChild(s.world);
    app.ticker.add((t) => s.tick(t.deltaMS / 1000));
    app.ticker.stop();
    setFacilityDisposer(() => s.dispose());
    return s;
  }

  private attach(host: HTMLElement): void {
    if (this.disposed) return;
    this.release();
    this.host = host;
    host.appendChild(this.app.canvas);
    // 容器大小會因版面（面板、視窗縮放）改變；Pixi 的 resizeTo 只聽 window，所以自己監看
    this.app.resizeTo = host;
    this.ro = new ResizeObserver(() => {
      if (this.disposed || !this.host) return;
      this.app.resize();
      this.fit();
    });
    this.ro.observe(host);
    this.app.resize();
    this.app.ticker.start();
  }

  setClock(c: FacilityClock): void {
    this.clock = c;
  }

  setSpec(spec: FacilitySpec): void {
    if (this.disposed || !this.host) return;
    const key = specKey(spec);
    if (key === this.key) return;
    this.key = key;
    this.bg.clear();
    this.view = createFacilityView(spec, makeRng(0x5eed + key.length * 131 + key.charCodeAt(2) * 17), this.clock);
    this.view.drawStatic(this.bg);
    this.fit();
  }

  /** 離開設施樓層：拔出畫布、停 ticker、清掉這層的內容；Application 留著下次再用（不要銷毀，原因見檔頭） */
  release(): void {
    if (this.disposed || !this.host) return;
    this.ro?.disconnect();
    this.ro = null;
    this.app.ticker.stop();
    this.app.canvas.remove();
    this.host = null;
    this.view = null;
    this.key = "";
    this.bg.clear();
    this.dyn.clear();
  }

  /** 真的銷毀（只在主場景銷毀時由 disposeFacilityApp 呼叫） */
  private dispose(): void {
    if (this.disposed) return;
    this.release();
    this.disposed = true;
    shared = null;
    this.app.destroy(true, { children: true });
  }

  /** 整數倍放大（像素圖才不會糊）；放不下時才縮小 */
  private fit(): void {
    if (this.disposed || !this.host || !this.view) return;
    const { w, h } = this.view.size;
    const sw = this.app.screen.width;
    const sh = this.app.screen.height;
    const raw = Math.min(sw / w, sh / h);
    const scale = raw >= 1 ? Math.floor(raw) : raw;
    this.world.scale.set(scale);
    this.world.position.set(Math.round((sw - w * scale) / 2), Math.round((sh - h * scale) / 2));
  }

  private tick(realDt: number): void {
    if (this.disposed || !this.host || !this.view) return;
    this.fit();
    this.view.update(Math.min(realDt, 0.1) * this.clock.flow, this.clock);
    this.dyn.clear();
    this.view.drawDynamic(this.dyn, this.clock);
  }
}
