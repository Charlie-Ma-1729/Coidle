// 伺服器的 CSP 是 script-src 'self'（不允許 eval）。Pixi 預設會用 new Function 產生著色器同步程式，
// 在正式環境會直接壞掉（畫面全黑）；這個模組換成不用 eval 的實作。一定要比 Application 先載入。
import { GUARD_LOOK, RIOTERS, drawArrest, drawFigure, drawFlyingChair, drawMess, drawShout, fromStair, guardRound, pathLength, patrolRoute, policePhase, policeScript, RUN, WALK, walkPath, type FloorGeo, type PoliceScript, type Pose, type Pt } from "./riot";
import { CHAIN_SIGN } from "./adapter";
import "pixi.js/unsafe-eval";
import { Application, Container, Graphics, Sprite, Text } from "pixi.js";
import { lifeBegin, lifeEnd, retireApp } from "../ui/pixiLife";
import { CrowdSim, WARMUP_SECONDS, makeRng, type Agent } from "./crowd";
import { getFloorBackground } from "./background";
import { cleanCrewSize, type Weather , GUARD_COUNT } from "@coidle/shared";
import { CROWD_CAP, FPS_CAP, PerfGovernor, lampWithWeather, stageTint } from "./lighting";
import { WeatherFx } from "./weatherfx";
import { TILE, layoutFloor, type FloorPlan, type RoomRect } from "./floorplan";
import { StageModel, isShopActive, lotSignature, planKey, type ShopFlag, type StageFloor, type StageShop, type StageSecurity } from "./model";
import { FURNITURE } from "./furniture";
import { createFacilityView } from "./facility/registry";
import type { FacilityClock, FacilityView } from "./facility/types";
import { warmFacility } from "./facility/types";
import { specKey, type FacilitySpec } from "./facilityspec";
import {
  ROOM_PX_H,
  ROOM_PX_W,
  getBubbleTexture,
  getEmptyLotTexture,
  getGlowTexture,
  getPersonTexture,
  getUmbrellaTexture,
  UMBRELLA_H,
  getRoomTextures,
  getScaffoldTexture,
  getSelectTexture,
  type IconKey,
} from "./sprites";

export interface SceneEvents {
  /** 點到店面格（slot）；點到空白處為 null。clientX/Y 供 HUD 定位彈出面板 */
  onTap(slot: number | null, clientX: number, clientY: number): void;
  /** WebGL 畫面已遺失（手機回前景時常見）：請上層銷毀這個場景並重建 */
  onLost?(): void;
}

/** 設施樓層：頂部 HUD 與底部設施列各留的高度（和 scene 其他地方的 56 一致） */
const FAC_TOP = 56;
const FAC_BAR = 64;

const FLAG_ICON: Record<ShopFlag, IconKey> = {
  stockout: "box",
  broken: "wrench",
  complaint: "face",
  stale: "exclaim",
  regular: "star",
};
const FLAG_ORDER: ShopFlag[] = ["broken", "stockout", "complaint", "stale", "regular"];
const FLAG_TONE: Partial<Record<ShopFlag, "urgent" | "decision" | "opportunity">> = {
  broken: "urgent",
  stockout: "urgent",
  complaint: "decision",
  stale: "decision",
  regular: "opportunity",
};

interface Clock {
  minute: number;
  open: number;
  close: number;
  /** 休息日（週末或假日）：人潮用假日的時段曲線 */
  weekend: boolean;
}

/** 每層樓各留一份人潮：切走再切回來人還在，只補跑離開的那段時間 */
interface FloorCrowd {
  crowd: CrowdSim;
  plan: FloorPlan;
  key: string;
  leftAt: number;
  /** 沒在看的時候這層也一直在跑（setBackgroundFloors），切過去不用補跑 */
  live?: boolean;
  /** 這層各店面格的店（背景模擬用；正在看的那層用 this.shops） */
  shops?: Map<number, StageShop | null>;
}

/** 攤位街的條紋遮棚、燈籠和橫跨步道的彩旗 */
function stallRoofs(plan: FloorPlan): Graphics {
  const g = new Graphics();
  const colors = [0xd9534f, 0x2f6fb0, 0x2fa36b, 0xe0902a];
  plan.rooms.forEach((room, i) => {
    const x = room.x * TILE;
    const y = room.y * TILE;
    const w = room.w * TILE;
    const c = colors[i % colors.length]!;
    g.rect(x + 2, y - 8, w - 4, 4).fill(0x6a4a30);
    for (let k = 0, px = x + 2; px < x + w - 4; k++, px += 10) {
      const stripe = k % 2 ? 0xf2efe6 : c;
      const wide = Math.min(10, x + w - 2 - px);
      g.rect(px, y - 4, wide, 12).fill(stripe).circle(px + wide / 2, y + 8, wide / 2).fill(stripe);
    }
    for (const px of [x + 6, x + w - 8]) g.ellipse(px, y + 20, 4, 6).fill(0xd9534f).rect(px - 3, y + 14, 6, 2).fill(0x20202c);
  });
  const cor = plan.corridors[0]!;
  const y = cor.y * TILE + 6;
  for (let px = 0; px < plan.width * TILE; px += 14) {
    const sag = Math.round(Math.sin(((px % 112) / 112) * Math.PI) * 5);
    g.rect(px, y + sag, 14, 1).fill(0x4a4a55).poly([px + 2, y + sag + 1, px + 12, y + sag + 1, px + 7, y + sag + 10]).fill(colors[(px / 14) % colors.length]!);
  }
  return g;
}

export class StageScene {
  private app!: Application;
  private world = new Container();
  private labels = new Container();
  /** 藝人新作的海報、簽售桌與隊伍（每 tick 重畫） */
  private mediaGfx = new Graphics();
  private bg = new Sprite();
  private baseLayer = new Container();
  private peopleLayer = new Container();
  /** 町聲：客人頭上冒出的話（畫在螢幕座標，縮放地圖時字不會變小） */
  private chatLayer = new Container();
  private chatLines: { text: string; bad: boolean }[] = [];
  private chats: { id: number; c: Container; left: number; bad: boolean }[] = [];
  /** 每一句上次講出口的時間（場景時間） */
  private chatSaid = new Map<string, number>();
  private chatWait = 1.5;
  private chatNext = 0;
  private frontLayer = new Container();
  private overlayLayer = new Container();
  private markerLayer = new Container();
  private selectSprite = new Sprite();
  private night = new Graphics();
  /** 設施樓層（停車場、影城…）：沒有店面格，直接在這個場景裡換成設施地圖，不另開 Application */
  private facWorld = new Container();
  private facBg = new Graphics();
  private facDyn = new Graphics();
  private facView: FacilityView | null = null;
  private facKey = "";
  private facSign: Text | null = null;
  private facActive = false;
  private lightLayer = new Container();
  private fx = new WeatherFx();
  private weather: Weather = { kind: "clear", temp: 20 };
  private cleaningLevel: 0 | 1 | 2 = 1;
  private security: StageSecurity | undefined;
  /** 奧客與保全（每幀重畫） */
  private securityGfx = new Graphics();
  private civic: StageModel["civic"];
  /** 警察到場短片的起點（動畫時間與現場位置）；保全衝過來的起點 */
  private arrestAt: { at: number; x: number; script: PoliceScript } | null = null;
  private guardRush: number | null = null;
  private riotZone: string | undefined;
  private riotMove: { from: string; at: number } | null = null;
  private umbrellaSprites = new Map<number, Sprite>();
  /** 夜間的燈：base 是全亮時的不透明度，實際值 = base × 燈光亮度 */
  private lights: { s: Sprite | Graphics; base: number }[] = [];
  private spritePool: Sprite[] = [];
  private perf = new PerfGovernor();
  private perfTimer = 0;
  private vel = { x: 0, y: 0 };
  private lastMove = 0;
  private onVisibility: (() => void) | null = null;
  private onPageShow: (() => void) | null = null;
  private onContextLost: ((e: Event) => void) | null = null;
  /** WebGL context 已遺失，等回到前景（或立刻）請上層重建 */
  private lost = false;
  private lostNotified = false;

  private floor: StageFloor | null = null;
  private plan: FloorPlan | null = null;
  private shops = new Map<number, StageShop | null>();
  private crowd: CrowdSim | null = null;
  private crowds = new Map<string, FloorCrowd>();
  /** 還沒建人潮的其他樓層（一幀建一層，避免一次卡住） */
  private bgPending: StageFloor[] = [];
  private bgFloors: StageFloor[] = [];
  private bgAcc = 0;
  private agentSprites = new Map<number, Sprite>();
  private staffSprites: { s: Sprite; baseY: number; phase: number }[] = [];
  private markerSprites: { s: Sprite; baseY: number; phase: number }[] = [];
  /** 破產程序的封條與告示（閃動）、清算期間來回載貨的管財人卡車 */
  private noticeGfx: { g: Container; phase: number }[] = [];
  private truck: { g: Container; x0: number; x1: number; y: number } | null = null;
  private labelTexts: { t: Text; wx: number; wy: number }[] = [];
  private selected: number | null = null;
  private slotsKey = "";
  private roomSig = "";
  private clock: Clock = { minute: 13 * 60, open: 10, close: 22, weekend: false };
  private time = 0;
  /** 人物動畫用的時間：隨商場時間流速走（暫停就停，加速最多 2 倍） */
  private animTime = 0;
  /** 商場時間流速倍率：暫停 0、追趕加速 2／3／6、平常 1 */
  private flow = 1;

  private insetR = 0;
  private insetB = 0;
  private zoom = 2;
  private ox = 0;
  private oy = 0;
  private pointers = new Map<number, { x: number; y: number }>();
  private dragMoved = false;
  private pinchDist = 0;
  private downAt = { x: 0, y: 0 };
  private destroyed = false;
  private disposeDom: (() => void) | null = null;
  private seed = 20270401;

  private constructor(private host: HTMLElement, private ev: SceneEvents) {}

  static async create(host: HTMLElement, ev: SceneEvents): Promise<StageScene> {
    const s = new StageScene(host, ev);
    await s.init();
    return s;
  }

  private async init(): Promise<void> {
    lifeBegin();
    const app = new Application();
    try {
      await app.init({
        background: 0x0a0e1d,
        resizeTo: this.host,
        antialias: false,
        resolution: Math.min(window.devicePixelRatio || 1, 2),
        autoDensity: true,
        roundPixels: true,
      });
    } catch (e) {
      lifeEnd(null);
      throw e;
    }
    lifeEnd(app);
    if (this.destroyed) {
      retireApp(app, true, { children: true });
      return;
    }
    this.app = app;
    this.host.appendChild(app.canvas);
    app.canvas.style.touchAction = "none";
    app.canvas.style.display = "block";

    this.peopleLayer.sortableChildren = true;
    this.world.addChild(this.bg, this.baseLayer, this.peopleLayer, this.frontLayer, this.overlayLayer, this.mediaGfx, this.securityGfx, this.night, this.lightLayer, this.fx.layer, this.selectSprite, this.markerLayer, this.fx.flashLayer);
    this.selectSprite.texture = getSelectTexture();
    this.selectSprite.visible = false;
    this.selectSprite.tint = 0xffe29a;
    this.facWorld.addChild(this.facBg, this.facDyn);
    this.facWorld.visible = false;
    app.stage.addChild(this.world, this.labels, this.chatLayer, this.facWorld);

    app.ticker.add((t) => this.tick(t.deltaMS / 1000));
    // 分頁在背景時停掉 ticker（省電）；回來時 start() 會重設時間基準，不會一次補一大段
    // 手機在背景時系統可能回收 WebGL context，回來就是空白：偵測到就請上層整個重建場景
    this.onContextLost = (e) => {
      e.preventDefault();
      this.lost = true;
      if (!document.hidden) this.notifyLost();
    };
    app.canvas.addEventListener("webglcontextlost", this.onContextLost);
    this.onVisibility = () => {
      if (document.hidden) return app.ticker.stop();
      this.resume();
    };
    this.onPageShow = () => {
      if (!document.hidden) this.resume();
    };
    document.addEventListener("visibilitychange", this.onVisibility);
    window.addEventListener("pageshow", this.onPageShow);
    this.bindInput();
  }

  /** 回到前景：context 掉了就請上層重建，否則校正畫布大小並重啟 ticker */
  private resume(): void {
    if (this.destroyed || !this.app) return;
    if (this.lost || this.contextIsLost()) {
      this.lost = true;
      this.notifyLost();
      return;
    }
    this.app.resize();
    this.app.ticker.start();
  }

  private contextIsLost(): boolean {
    const gl = (this.app.renderer as unknown as { gl?: { isContextLost?: () => boolean } }).gl;
    return !!gl?.isContextLost?.();
  }

  private notifyLost(): void {
    if (this.lostNotified || this.destroyed) return;
    this.lostNotified = true;
    this.ev.onLost?.();
  }

  // ───────── 公開 API ─────────

  setFloor(floor: StageFloor): void {
    if (!this.app) return;
    // 記下離開這層的時間：切回來時只補跑離開的那段，人不會消失
    const prev = this.floor ? this.crowds.get(this.floor.id) : undefined;
    if (prev) prev.leftAt = this.time;
    this.floor = floor;
    const key = planKey(floor);
    this.slotsKey = key;
    this.syncShops();
    const cached = this.crowds.get(floor.id);
    let away = WARMUP_SECONDS;
    if (cached && cached.key === key) {
      this.plan = cached.plan;
      this.crowd = cached.crowd;
      // 背景一直在跑的樓層人本來就在，不用補跑；沒跑的才補離開的那段
      away = cached.live ? 0 : Math.min(WARMUP_SECONDS, Math.max(0, this.time - cached.leftAt));
      cached.live = false;
    } else {
      // 第一次看這層，或店面格增減（擴建）：重排平面圖、重新生成人潮並熱身到穩態
      this.plan = layoutFloor(
        floor.lots.map((l) => l.slot),
        { ground: floor.ground, links: floor.links, stalls: floor.stalls, into: Object.fromEntries(floor.lots.filter((l) => l.into !== undefined).map((l) => [l.slot, l.into!])) },
      );
      this.crowd = new CrowdSim({ plan: this.plan, rng: makeRng(this.seed + floor.id.length * 7919), maxAgents: CROWD_CAP[this.perf.level] });
      this.crowds.set(floor.id, { crowd: this.crowd, plan: this.plan, key, leftAt: this.time });
    }
    this.crowd.setWeather(this.weather);
    this.crowd.setMax(CROWD_CAP[this.perf.level]);
    const { minute, open, close, weekend } = this.clock;
    this.crowd.warmUp(away, this.shops, minute, open, close, weekend);
    this.rebuild();
    this.fit();
    this.setBackgroundFloors(this.bgFloors);
  }

  /**
   * 其他樓層的資料（不含正在看的那層）：這些樓層的人潮在背景一直跑，
   * 切過去時人本來就在，不用等點開才生成。每幀最多建一層（熱身到穩態），之後以 0.2 秒步長跟著時間走。
   */
  setBackgroundFloors(floors: StageFloor[]): void {
    if (!this.app) return;
    this.bgFloors = floors;
    const pending: StageFloor[] = [];
    for (const f of floors) {
      if (f.id === this.floor?.id || f.facility || f.lockedLevel != null || f.lots.length === 0) continue;
      const shops = new Map<number, StageShop | null>();
      for (const l of f.lots) shops.set(l.slot, l.shop);
      const c = this.crowds.get(f.id);
      if (c && c.key === planKey(f)) {
        c.shops = shops; // 資料更新：店的狀態變了人潮跟著變
        if (!c.live && this.floor?.id !== f.id) c.live = true;
        continue;
      }
      pending.push(f);
    }
    this.bgPending = pending;
  }

  /** 建一層背景樓層的人潮並熱身到穩態 */
  private buildBackground(f: StageFloor): void {
    const key = planKey(f);
    const plan = layoutFloor(
      f.lots.map((l) => l.slot),
      { ground: f.ground, links: f.links, into: Object.fromEntries(f.lots.filter((l) => l.into !== undefined).map((l) => [l.slot, l.into!])) },
    );
    const crowd = new CrowdSim({ plan, rng: makeRng(this.seed + f.id.length * 7919), maxAgents: this.bgCap() });
    crowd.setWeather(this.weather);
    const shops = new Map<number, StageShop | null>();
    for (const l of f.lots) shops.set(l.slot, l.shop);
    const { minute, open, close, weekend } = this.clock;
    crowd.warmUp(WARMUP_SECONDS, shops, minute, open, close, weekend);
    this.crowds.set(f.id, { crowd, plan, key, leftAt: this.time, live: true, shops });
  }

  private bgCap(): number {
    return Math.max(12, Math.round(CROWD_CAP[this.perf.level] * 0.6));
  }

  /** 背景樓層的人潮前進（正在看的那層由 tick 本身處理） */
  private tickBackground(dt: number): void {
    const next = this.bgPending.shift();
    if (next && !this.crowds.has(next.id)) this.buildBackground(next);
    else if (next) {
      // 平面圖變了（擴建）：捨棄舊的重建
      this.crowds.delete(next.id);
      this.buildBackground(next);
    }
    this.bgAcc = Math.min(this.bgAcc + dt * this.flow, 1);
    if (this.bgAcc < 0.2) return;
    const { minute, open, close, weekend } = this.clock;
    let steps = 0;
    while (this.bgAcc >= 0.2 && steps < 3) {
      this.bgAcc -= 0.2;
      steps++;
      for (const [id, c] of this.crowds) {
        if (!c.live || !c.shops || id === this.floor?.id) continue;
        c.crowd.update(0.2, c.shops, minute, open, close, weekend);
      }
    }
  }

  /**
   * 資料有變時呼叫（WS 推來新狀態）。盡量少重建：
   * - 店面格增減（擴建）→ 重排平面圖與人潮
   * - 店的狀態／類型／施工進度變了 → 重畫房間
   * - 只有價格、旗標、營收之類 → 只更新店員、氣泡、文字
   */
  updateFloor(floor: StageFloor): void {
    if (!this.app || !this.floor || this.floor.id !== floor.id) return this.setFloor(floor);
    if (planKey(floor) !== this.slotsKey) return this.setFloor(floor);
    this.floor = floor;
    if (lotSignature(floor) !== this.roomSig) return this.rebuild();
    this.syncShops();
    this.buildDynamic();
  }

  /**
   * 切到設施樓層（spec）或回到商業樓層（null）。設施地圖畫在同一個 Application 裡，
   * 換樓層就是換內容；不要為設施另開 Pixi Application（批次物件池全域共用，銷毀會弄壞這個場景）。
   */
  setFacility(spec: FacilitySpec | null): void {
    if (!this.app) return;
    if (!spec) {
      this.setFacilitySign(null);
      if (!this.facActive) return;
      this.facActive = false;
      this.facView = null;
      this.facKey = "";
      this.facBg.clear();
      this.facDyn.clear();
      this.facWorld.visible = false;
      this.world.visible = true;
      this.labels.visible = true;
      this.fit();
      return;
    }
    const key = specKey(spec);
    if (this.facActive && key === this.facKey) return;
    this.facActive = true;
    this.facKey = key;
    this.pointers.clear();
    this.pinchDist = 0;
    this.vel.x = this.vel.y = 0;
    this.world.visible = false;
    this.labels.visible = false;
    this.facWorld.visible = true;
    this.facBg.clear();
    this.facDyn.clear();
    this.facView = createFacilityView(spec, makeRng(0x5eed + key.length * 131 + key.charCodeAt(2) * 17), this.facClock());
    warmFacility(this.facView, { ...this.facClock(), flow: 1 });
    this.facView.drawStatic(this.facBg);
    this.setFacilitySign("sign" in spec ? (spec.sign ?? null) : null);
    this.fitFacility();
  }

  /** 事業品牌營運的設施：樓層上方掛金色招牌（隨設施畫面縮放） */
  private setFacilitySign(name: string | null): void {
    this.facSign?.destroy();
    this.facSign = null;
    if (!name || !this.facView) return;
    const t = new Text({
      text: `◆ ${name}`,
      style: { fontFamily: '"Microsoft JhengHei","PingFang TC","Noto Sans TC",system-ui,sans-serif', fontSize: 6, fontWeight: "bold", fill: CHAIN_SIGN, stroke: { color: 0x12101e, width: 2 } },
      resolution: Math.min(window.devicePixelRatio || 1, 2) * 3,
    });
    t.anchor.set(0.5);
    t.position.set(this.facView.size.w / 2, 5);
    this.facWorld.addChild(t);
    this.facSign = t;
  }

  private facClock(): FacilityClock {
    const { minute, open, close, weekend } = this.clock;
    return { minute, open, close, weekend, flow: this.flow };
  }

  /** 設施地圖整數倍放大（像素圖才不會糊），放不下才縮小；置中在 HUD 與設施列之間 */
  private fitFacility(): void {
    if (!this.facView || !this.app) return;
    const { w, h } = this.facView.size;
    const vw = this.app.screen.width - this.insetR;
    const vh = this.app.screen.height - this.insetB - FAC_TOP - FAC_BAR;
    const raw = Math.max(0.1, Math.min(vw / w, vh / h));
    const scale = raw >= 1 ? Math.floor(raw) : raw;
    this.facWorld.scale.set(scale);
    this.facWorld.position.set(Math.round((vw - w * scale) / 2), FAC_TOP + Math.round((vh - h * scale) / 2));
  }

  private tickFacility(dt: number): void {
    if (!this.facView) return;
    const c = this.facClock();
    this.fitFacility();
    this.facView.update(Math.min(dt, 0.1) * c.flow, c);
    this.facDyn.clear();
    this.facView.drawDynamic(this.facDyn, c);
  }

  setCivic(civic: StageModel["civic"]): void {
    this.civic = civic;
  }

  setSecurity(security: StageSecurity | undefined): void {
    this.security = security;
  }

  setCleaning(level: 0 | 1 | 2): void {
    this.cleaningLevel = level;
  }

  /** 天氣變了（日期換天、事件強制天氣）：更新特效、天色、燈光與人潮疏密 */
  setWeather(w: Weather): void {
    if (w.kind === this.weather.kind && w.temp === this.weather.temp && !!w.snow === !!this.weather.snow) return;
    this.weather = w;
    this.crowd?.setWeather(w);
    for (const c of this.crowds.values()) c.crowd.setWeather(w);
    this.fx.setWeather(w.kind, !!w.snow);
    this.updateNight();
  }

  /** 商場時間流速（暫停 0、追趕中＝追趕速度、平常 1）：人物與天氣動畫跟著暫停／加速 */
  setTimeScale(flow: number): void {
    this.flow = Math.max(0, flow);
  }

  setClock(minute: number, open: number, close: number, weekend = false): void {
    this.clock = { minute, open, close, weekend };
    this.updateNight();
  }

  setSelected(slot: number | null): void {
    this.selected = slot;
    this.updateSelect();
  }

  /** 螢幕座標（相對 host）→ 房間中心的畫面位置，供 HUD 錨定 */
  roomScreenRect(slot: number): { x: number; y: number; w: number; h: number } | null {
    const room = this.plan?.rooms.find((r) => r.slot === slot);
    if (!room) return null;
    return { x: this.ox + room.x * TILE * this.zoom, y: this.oy + room.y * TILE * this.zoom, w: room.w * TILE * this.zoom, h: room.h * TILE * this.zoom };
  }

  /** 除錯用：目前場上的人數與 ticker 是否在跑 */
  debugInfo(): { agents: number; flow: number; staff: number; fps: number; zoom: number } {
    return { agents: this.crowd?.agents.length ?? 0, flow: this.flow, staff: this.staffSprites.length, fps: Math.round(this.app?.ticker.FPS ?? 0), zoom: this.zoom };
  }

  /** 除錯用：窗格隱藏時 ticker 不會跑，手動快轉模擬 N 秒 */
  debugAdvance(seconds: number): void {
    for (let t = 0; t < seconds; t += 0.05) this.tick(0.05, false);
  }

  zoomBy(factor: number): void {
    if (!this.app || this.facActive) return;
    this.zoomAt(this.app.screen.width / 2, this.app.screen.height / 2, factor);
  }

  /** HUD 面板佔掉的區域（右側／底部），場景置中與平移上限都會避開 */
  setInsets(right: number, bottom: number): void {
    this.insetR = right;
    this.insetB = bottom;
    this.clampCamera();
    this.applyCamera();
  }

  /** 把某間店移到可見區域中央（面板打開後呼叫） */
  focusSlot(slot: number): void {
    const room = this.plan?.rooms.find((r) => r.slot === slot);
    if (!room || !this.app) return;
    const cx = (room.x + room.w / 2) * TILE * this.zoom;
    const cy = (room.y + room.h / 2) * TILE * this.zoom;
    const visW = this.app.screen.width - this.insetR;
    const visH = this.app.screen.height - this.insetB;
    this.ox = visW / 2 - cx;
    this.oy = visH / 2 - cy;
    this.clampCamera();
    this.applyCamera();
  }

  fit(): void {
    if (this.facActive) return this.fitFacility();
    if (!this.plan || !this.app) return;
    const vw = this.app.screen.width - this.insetR;
    const vh = this.app.screen.height - this.insetB - 56; // 56：頂部 HUD
    const mw = this.plan.width * TILE;
    const mh = this.plan.height * TILE;
    const z = Math.min(vw / mw, vh / mh);
    this.zoom = z >= 2 ? Math.min(4, Math.floor(z * 4) / 4) : Math.max(1.1, z);
    this.ox = (vw - mw * this.zoom) / 2;
    this.oy = 56 + (vh - mh * this.zoom) / 2;
    this.clampCamera();
    this.applyCamera();
  }

  destroy(): void {
    this.destroyed = true;
    this.disposeDom?.();
    if (this.onVisibility) document.removeEventListener("visibilitychange", this.onVisibility);
    if (this.onPageShow) window.removeEventListener("pageshow", this.onPageShow);
    if (this.app) {
      if (this.onContextLost) this.app.canvas.removeEventListener("webglcontextlost", this.onContextLost);
      retireApp(this.app, true, { children: true }); // 頁面上還有別的 Application 時只封存，見 ui/pixiLife.ts
    }
    this.crowds.clear();
  }

  // ───────── 建場景 ─────────

  private rebuild(): void {
    if (!this.plan || !this.floor) return;
    const plan = this.plan;
    this.bg.texture = getFloorBackground(plan, this.floor.id);
    this.roomSig = lotSignature(this.floor);
    this.staffSprites = [];
    this.baseLayer.removeChildren().forEach((c) => c.destroy());
    this.frontLayer.removeChildren().forEach((c) => c.destroy());
    if (this.plan?.stalls) this.frontLayer.addChild(stallRoofs(this.plan));
    this.overlayLayer.removeChildren().forEach((c) => c.destroy());
    this.peopleLayer.removeChildren().forEach((c) => c.destroy());
    this.clearChats();
    this.agentSprites.clear();
    this.umbrellaSprites.clear();
    this.spritePool = [];
    this.noticeGfx = [];
    this.truck = null;
    this.fx.setWeather(this.weather.kind, !!this.weather.snow);
    this.fx.build(plan, !!this.floor.outdoor, !!this.floor.ground, this.floor.zoneId === "b1");
    this.syncShops();

    for (const room of plan.rooms) {
      const shop = this.shops.get(room.slot) ?? null;
      const ox = room.x * TILE;
      const oy = room.y * TILE;
      const units = room.units ?? 1;
      const rw = ROOM_PX_W * units;
      if (!shop || shop.state === "empty" || shop.state === "building") {
        const e = new Sprite(getEmptyLotTexture(room.row, units));
        e.position.set(ox, oy);
        this.baseLayer.addChild(e);
        if (this.floor.lockedLevel != null || room.dead) {
          const dim = new Graphics();
          dim.rect(ox, oy, rw, ROOM_PX_H).fill({ color: 0x080a18, alpha: room.dead ? 0.8 : 0.55 });
          this.overlayLayer.addChild(dim);
        }
        const old = this.floor.lots.find((l) => l.slot === room.slot)?.legacy;
        if (old && !shop) {
          // 舊裝潢：半透明留下原本的擺設，外框標示（招商解約的用金色粗框）
          const t = getRoomTextures(old.archetype, old.color, room.row, units);
          for (const texture of [t.base, t.front]) {
            const ghost = new Sprite(texture);
            ghost.position.set(ox, oy);
            ghost.alpha = 0.55;
            this.baseLayer.addChild(ghost);
          }
          const frame = new Graphics();
          const color = old.fromLease ? 0xffc83d : 0x9fb4ff;
          frame.rect(ox + 3, oy + 3, rw - 6, ROOM_PX_H - 6).stroke({ color, width: old.fromLease ? 5 : 2 });
          frame.rect(ox + 8, oy + 40, rw - 16, 44).fill({ color: 0x12101e, alpha: 0.8 });
          this.overlayLayer.addChild(frame);
        }
        if (shop?.state === "building") {
          const sc = new Sprite(getScaffoldTexture(units));
          sc.position.set(ox, oy);
          this.overlayLayer.addChild(sc);
          const bar = new Graphics();
          bar.rect(ox + 20, oy + ROOM_PX_H - 12, rw - 40, 5).fill(0x241f33);
          bar.rect(ox + 21, oy + ROOM_PX_H - 11, (rw - 42) * (shop.progress ?? 0), 3).fill(0xffc857);
          this.overlayLayer.addChild(bar);
        }
        continue;
      }
      const tex = getRoomTextures(shop.archetype, shop.color, room.row, units);
      const base = new Sprite(tex.base);
      base.position.set(ox, oy);
      this.baseLayer.addChild(base);
      const front = new Sprite(tex.front);
      front.position.set(ox, oy);
      this.frontLayer.addChild(front);

      if (shop.state === "closed") {
        const dim = new Graphics();
        dim.rect(ox, oy, rw, ROOM_PX_H).fill({ color: 0x080a18, alpha: 0.5 });
        this.overlayLayer.addChild(dim);
      }
    }
    this.buildNotice(plan);
    this.buildDynamic();
    this.updateSelect();
    // 精靈剛被清空：馬上依目前人潮補回，不要等下一幀（切樓層、施工進度更新時才不會閃）
    if (this.crowd) this.syncAgents(this.crowd.agents);
  }

  /** 破產程序的畫面：預告＝紅框閃爍、再生＝藍色框、清算＝黃黑封條＋管財人卡車來回載貨、歇業＝整層壓暗＋鐵門 */
  private buildNotice(plan: FloorPlan): void {
    const notice = this.floor?.notice;
    if (!notice) return;
    for (const room of plan.rooms) {
      if (room.dead) continue;
      const shop = this.shops.get(room.slot) ?? null;
      const ox = room.x * TILE;
      const oy = room.y * TILE;
      const rw = ROOM_PX_W * (room.units ?? 1);
      const hasShop = !!shop && shop.state !== "empty" && shop.state !== "building";
      if (notice === "closed") {
        const dim = new Graphics();
        dim.rect(ox, oy, rw, ROOM_PX_H).fill({ color: 0x05060f, alpha: 0.62 });
        // 鐵捲門：橫向細線
        for (let y = oy + 6; y < oy + ROOM_PX_H - 4; y += 7) dim.rect(ox + 3, y, rw - 6, 2).fill({ color: 0x3a3f58, alpha: 0.55 });
        this.overlayLayer.addChild(dim);
        continue;
      }
      if (!hasShop) {
        if (notice === "bankrupt") {
          const dim = new Graphics();
          dim.rect(ox, oy, rw, ROOM_PX_H).fill({ color: 0x14080c, alpha: 0.4 });
          this.overlayLayer.addChild(dim);
        }
        continue;
      }
      const g = new Container();
      g.position.set(ox + rw / 2, oy + ROOM_PX_H / 2);
      if (notice === "bankrupt") {
        // 黃黑封條斜貼在店面中央
        const band = new Graphics();
        const w = rw * 0.96;
        band.rect(-w / 2, -8, w, 16).fill(0xf2c31b);
        for (let x = -w / 2; x < w / 2; x += 16) band.poly([x, -8, x + 8, -8, x + 2, 8, x - 6, 8].map((v, i) => (i % 2 === 0 ? Math.min(Math.max(v, -w / 2), w / 2) : v))).fill(0x1b1b1b);
        band.rect(-w / 2, -8, w, 16).stroke({ color: 0x1b1b1b, width: 1 });
        g.addChild(band);
        g.rotation = room.slot % 2 === 0 ? -0.16 : 0.16;
        const dim = new Graphics();
        dim.rect(ox, oy, rw, ROOM_PX_H).fill({ color: 0x120608, alpha: 0.3 });
        this.overlayLayer.addChild(dim);
      } else {
        const frame = new Graphics();
        const color = notice === "warn" ? 0xff5a5a : 0x5aa8ff;
        frame.rect(-rw / 2 + 2, -ROOM_PX_H / 2 + 2, rw - 4, ROOM_PX_H - 4).stroke({ color, width: 3 });
        g.addChild(frame);
      }
      this.overlayLayer.addChild(g);
      this.noticeGfx.push({ g, phase: room.slot * 0.9 });
    }
    // 清算：管財人的卡車沿著第一排店面前來回載貨
    if (notice === "bankrupt" && plan.rooms.length > 0) {
      const live = plan.rooms.filter((r) => !r.dead);
      const x0 = Math.min(...live.map((r) => r.x * TILE));
      const x1 = Math.max(...live.map((r) => r.x * TILE + ROOM_PX_W * (r.units ?? 1)));
      const row = live[0]!;
      const y = row.y * TILE + ROOM_PX_H - 4;
      const t = new Container();
      const body = new Graphics();
      body.roundRect(0, -22, 34, 22, 2).fill(0xe8e2cf).stroke({ color: 0x2a2630, width: 1 });
      body.roundRect(34, -16, 14, 16, 2).fill(0x4f8fe3).stroke({ color: 0x2a2630, width: 1 });
      body.circle(10, 1, 4).fill(0x1b1b1b);
      body.circle(40, 1, 4).fill(0x1b1b1b);
      for (let i = 0; i < 3; i++) body.rect(4 + i * 9, -18, 7, 8).fill(0xc9a46a).stroke({ color: 0x6b4a22, width: 1 });
      t.addChild(body);
      t.position.set(x0, y);
      t.zIndex = y + 8;
      this.peopleLayer.addChild(t);
      this.truck = { g: t, x0, x1: x1 - 48, y };
    }
  }

  private syncShops(): void {
    this.shops.clear();
    for (const l of this.floor?.lots ?? []) this.shops.set(l.slot, l.shop);
  }

  /** 店員、氣泡、文字標籤：資料變動時重建 */
  private buildDynamic(): void {
    if (!this.plan) return;
    // 店員
    for (const s of this.staffSprites) s.s.destroy();
    this.staffSprites = [];
    for (const room of this.plan.rooms) {
      const shop = this.shops.get(room.slot);
      if (!isShopActive(shop)) continue;
      const spots = FURNITURE[shop.archetype].staff;
      const n = Math.min(spots.length, shop.level >= 2 ? 2 : 1);
      // 大店：每一格寬各有一組店員
      for (let u = 0; u < (room.units ?? 1); u++)
        for (let i = 0; i < n; i++) {
          const spot = spots[i]!;
          const sp = new Sprite(getPersonTexture(room.slot * 3 + i + u * 7, "idle", true));
          sp.anchor.set(0.5, 1);
          const wy = room.y * TILE + spot.y;
          sp.position.set(room.x * TILE + u * ROOM_PX_W + spot.x, wy);
          sp.zIndex = wy;
          this.peopleLayer.addChild(sp);
          this.staffSprites.push({ s: sp, baseY: wy, phase: room.slot + i + u });
        }
    }
    // 氣泡
    for (const m of this.markerSprites) m.s.destroy();
    this.markerSprites = [];
    this.markerLayer.removeChildren();
    for (const room of this.plan.rooms) {
      const shop = this.shops.get(room.slot);
      const icons: { icon: IconKey; tone?: "urgent" | "decision" | "opportunity" }[] = [];
      if (shop?.state === "building") icons.push({ icon: "hammer" });
      if (shop && shop.state !== "building") {
        for (const f of FLAG_ORDER) if (shop.flags.includes(f)) icons.push({ icon: FLAG_ICON[f], tone: FLAG_TONE[f] });
        if (shop.state === "closed" && !shop.flags.includes("broken")) icons.push({ icon: "exclaim", tone: "urgent" });
      }
      icons.slice(0, 3).forEach((ic, i) => {
        const sp = new Sprite(getBubbleTexture(ic.icon, ic.tone));
        sp.anchor.set(0.5, 1);
        const wy = room.y * TILE + 17;
        sp.position.set(room.x * TILE + room.w * TILE - 22 - i * 16, wy);
        this.markerLayer.addChild(sp);
        this.markerSprites.push({ s: sp, baseY: wy, phase: room.slot * 0.7 + i });
      });
    }
    // 文字
    this.labels.removeChildren().forEach((c) => c.destroy());
    this.labelTexts = [];
    const mk = (text: string, wx: number, wy: number, o: { size?: number; fill?: number; weight?: "bold" | "normal" } = {}) => {
      const t = new Text({
        text,
        style: {
          fontFamily: '"Microsoft JhengHei","PingFang TC","Noto Sans TC",system-ui,sans-serif',
          fontSize: o.size ?? 12,
          fontWeight: o.weight ?? "bold",
          fill: o.fill ?? 0xffffff,
          stroke: { color: 0x12101e, width: 3 },
          align: "center",
        },
        resolution: Math.min(window.devicePixelRatio || 1, 2),
      });
      t.anchor.set(0.5);
      this.labels.addChild(t);
      this.labelTexts.push({ t, wx, wy });
    };
    for (const room of this.plan.rooms) {
      const shop = this.shops.get(room.slot);
      const cx = room.x * TILE + (room.w * TILE) / 2;
      const ry = room.y * TILE;
      if (room.dead) continue;
      if (!shop || shop.state === "empty") {
        const lv = this.floor?.lockedLevel;
        if (this.floor?.notice === "closed") mk("歇業中", cx, ry + 62, { size: 14, fill: 0xff8a8a });
        else if (lv != null) mk(`Lv.${lv} 解鎖`, cx, ry + 64, { size: 12, fill: 0x8a90b8 });
        else if (this.floor?.lots.find((l) => l.slot === room.slot)?.legacy) {
          const old = this.floor.lots.find((l) => l.slot === room.slot)!.legacy!;
          mk(`#${room.slot + 1} ${old.fromLease ? "★招商解約可接手" : "舊裝潢"}`, cx, ry + 49, { size: 12, fill: old.fromLease ? 0xffc83d : 0xc4d0ff });
          mk(`${old.name} Lv.${old.level}`, cx, ry + 63, { size: 12 });
          mk(`剩 ${old.days} 天`, cx, ry + 76, { size: 11, fill: 0xb8b8e8 });
        } else {
          // 編號與招商簽約時選的「店面 #N」一致（全商場連號，從 1 起）
          mk(`#${room.slot + 1}`, cx, ry + 56, { size: 15, fill: 0xffe29a });
          mk("空地・點此開店", cx, ry + 74, { size: 12, fill: 0xb8b8e8 });
        }
      }
      else if (shop.state === "building") {
        mk(shop.name, cx, ry + 11, { size: 12 });
        mk(`施工中 ${Math.round((shop.progress ?? 0) * 100)}%`, cx, ry + 52, { size: 12, fill: 0xffc857 });
      } else {
        mk(shop.name, cx, ry + 11, { size: 12, ...(shop.chain ? { fill: CHAIN_SIGN } : {}) });
        const nt = this.floor?.notice;
        if (nt === "bankrupt") mk("差押え", cx, ry + 38, { size: 13, fill: 0xff6a6a });
        else if (nt === "rehab") mk("再生手続中", cx, ry + 38, { size: 12, fill: 0x7ab8ff });
        else if (nt === "warn") mk("破產預告", cx, ry + 38, { size: 12, fill: 0xff9a9a });
        if (shop.state === "closed") mk("暫停營業", cx, ry + 62, { size: 13, fill: 0xff8a8a });
      }
    }
    this.updateLabels();
    this.buildLights();
    this.updateNight();
  }

  /** 天色（清晨暖橘、黃昏橘紅、夜晚深藍；打烊更暗）與燈光亮度 */
  private updateNight(): void {
    if (!this.plan) return;
    const { minute, open, close } = this.clock;
    const tint = stageTint(minute, open, close, this.weather.kind);
    this.night.clear();
    if (tint.alpha > 0.005) this.night.rect(0, 0, this.plan.width * TILE, this.plan.height * TILE).fill({ color: tint.color, alpha: tint.alpha });
    const lamp = lampWithWeather(minute, this.weather.kind);
    this.fx.setLamp(lamp);
    this.lightLayer.visible = lamp > 0.01;
    for (const l of this.lights) l.s.alpha = l.base * lamp;
  }

  /**
   * 夜間的燈：營業中的店面室內暖光＋門口外溢的光、走道天花燈、噴水池與電扶梯的光。
   * 全部用 add 混合疊在夜色上；白天（燈光亮度 0）整層隱藏，不花繪製成本。
   */
  private buildLights(): void {
    for (const l of this.lights) l.s.destroy();
    this.lights = [];
    this.lightLayer.removeChildren();
    const plan = this.plan;
    if (!plan) return;
    const glow = (wx: number, wy: number, size: number, tint: number, base: number) => {
      const s = new Sprite(getGlowTexture());
      s.anchor.set(0.5);
      s.position.set(wx, wy);
      s.width = size;
      s.height = size * 0.8;
      s.tint = tint;
      s.blendMode = "add";
      this.lightLayer.addChild(s);
      this.lights.push({ s, base });
    };
    for (const room of plan.rooms) {
      if (!isShopActive(this.shops.get(room.slot))) continue;
      const wash = new Graphics();
      wash.rect(room.x * TILE + 2, room.y * TILE + 2, room.w * TILE - 4, ROOM_PX_H - 4).fill(0xffc980);
      wash.blendMode = "add";
      this.lightLayer.addChild(wash);
      this.lights.push({ s: wash, base: 0.13 });
      const doorX = room.door.x * TILE;
      const doorY = room.row === "top" ? (room.y + room.h) * TILE + 6 : room.y * TILE - 2;
      glow(doorX, doorY, 120, 0xffd9a0, 0.55);
    }
    const { x0, x1 } = plan.atrium;
    for (const cor of plan.corridors)
      for (let i = 0; i < plan.width; i += 5) {
        const lx = i * TILE + 24;
        if (lx > x0 * TILE - 8 && lx < x1 * TILE + 8) continue;
        glow(lx, cor.laneY * TILE, 84, 0xfff1b8, 0.4);
      }
    if (!plan.stalls) {
      glow(plan.fountain.x * TILE, plan.fountain.y * TILE, 110, 0x9fe0ff, 0.5);
      const e = plan.escalator;
      glow((e.x + e.w / 2) * TILE, (e.y + e.h / 2) * TILE, 90, 0xffe29a, 0.4);
    }
  }

  private updateSelect(): void {
    const room = this.plan?.rooms.find((r) => r.slot === this.selected);
    if (!room) {
      this.selectSprite.visible = false;
      return;
    }
    this.selectSprite.visible = true;
    this.selectSprite.position.set(room.x * TILE, room.y * TILE);
    this.selectSprite.scale.x = room.units ?? 1; // 大店：選取框拉寬
  }

  // ───────── 每幀 ─────────

  /** 效能吃緊時降級（人潮上限、幀率上限）；穩定後再升回來 */
  private applyPerf(fps: number): void {
    const before = this.perf.level;
    const level = this.perf.sample(fps);
    if (level === before) return;
    this.crowd?.setMax(CROWD_CAP[level]);
    for (const [id, c] of this.crowds) if (id !== this.floor?.id) c.crowd.setMax(this.bgCap());
    this.fx.setPerf(level);
    this.app.ticker.maxFPS = FPS_CAP[level];
  }

  /** 放開手指後的慣性滑動 */
  private coast(dt: number): void {
    if (this.pointers.size > 0) return;
    const speed = Math.hypot(this.vel.x, this.vel.y);
    if (speed < 8) {
      this.vel.x = this.vel.y = 0;
      return;
    }
    this.ox += this.vel.x * dt;
    this.oy += this.vel.y * dt;
    const k = Math.exp(-dt * 5);
    this.vel.x *= k;
    this.vel.y *= k;
    this.clampCamera();
    this.applyCamera();
  }

  /** real：由 ticker 驅動（才量幀率）；debugAdvance 的快轉不算 */
  /** 最近社群上在講這座商場的話 */
  setChatter(lines: { text: string; bad: boolean }[]): void {
    this.chatLines = lines;
    if (lines.length === 0) this.clearChats();
  }

  private clearChats(): void {
    for (const b of this.chats) b.c.destroy({ children: true });
    this.chats = [];
  }

  private tickChats(dt: number): void {
    this.chatWait -= dt;
    if (this.chatWait <= 0 && this.chatLines.length > 0 && this.chats.length < 2) {
      this.chatWait = 2.5;
      const busy = new Set(this.chats.map((b) => b.id));
      const free = (this.crowd?.agents ?? []).filter((a) => a.kind !== "cleaner" && !busy.has(a.id) && this.agentSprites.has(a.id));
      const who = free[(this.chatNext * 7 + 3) % Math.max(1, free.length)];
      // 同一句隔一陣子才再講；抱怨一次最多一個人在說
      const grumbling = this.chats.some((b) => b.bad);
      const ready = this.chatLines.filter((l) => this.time - (this.chatSaid.get(l.text) ?? -99) >= 60 && !(l.bad && grumbling));
      if (who && ready.length) {
        const line = ready[this.chatNext++ % ready.length]!;
        this.chatSaid.set(line.text, this.time);
        const plain = line.text.trim();
        const t = new Text({
          text: plain.length > 14 ? `${plain.slice(0, 13)}…` : plain,
          style: { fontFamily: '"Microsoft JhengHei","PingFang TC","Noto Sans TC",system-ui,sans-serif', fontSize: 12, fontWeight: "bold", fill: line.bad ? 0xffffff : 0x1a1726 },
          resolution: Math.min(window.devicePixelRatio || 1, 2),
        });
        t.anchor.set(0.5, 1);
        t.position.set(0, -10);
        const w = t.width + 12;
        const fill = line.bad ? 0xc93a3a : 0xffffff;
        const bg = new Graphics();
        bg.roundRect(-w / 2, -t.height - 14, w, t.height + 8, 6).fill(fill).stroke({ color: 0x12101e, width: 1.5 });
        bg.poly([-4, -6, 4, -6, 0, 0]).fill(fill);
        const c = new Container();
        c.addChild(bg, t);
        this.chatLayer.addChild(c);
        this.chats.push({ id: who.id, c, left: 4.5, bad: line.bad });
      }
    }
    for (const b of this.chats) {
      b.left -= dt;
      const sp = this.agentSprites.get(b.id);
      if (!sp) b.left = 0;
      else b.c.position.copyFrom(this.world.toGlobal({ x: sp.x, y: sp.y - 28 }));
    }
    this.chats = this.chats.filter((b) => {
      if (b.left > 0) return true;
      b.c.destroy({ children: true });
      return false;
    });
  }

  private tick(dt: number, real = true): void {
    this.chatLayer.visible = !this.facActive;
    if (this.facActive) {
      this.time += dt;
      this.tickFacility(dt);
      return;
    }
    if (!this.plan || !this.crowd) return;
    this.time += dt;
    if (real) {
      this.perfTimer += dt;
      if (this.perfTimer >= 1) {
        this.perfTimer = 0;
        if (!document.hidden) this.applyPerf(this.app.ticker.FPS);
      }
      this.coast(dt);
    }
    const { minute, open, close, weekend } = this.clock;
    // 商場時間暫停（flow=0）人物與天氣定格；追趕加速時人物照倍率走（移動、停留、生成都乘上 flow）。
    // 走路的步伐動畫最多加到 2 倍，不然 6× 會閃爍。
    this.fx.update(this.flow > 0 ? dt : 0);
    this.animTime += dt * Math.min(this.flow, 2);
    this.crowd.ensureCleaners(cleanCrewSize(this.cleaningLevel, this.weather, this.floorHasProblems()));
    this.crowd.setDanger(this.security?.rowdy?.n ? this.riotSpot() : null);
    this.crowd.update(Math.min(dt, 0.1) * this.flow, this.shops, minute, open, close, weekend);
    this.tickBackground(Math.min(dt, 0.1));
    this.syncAgents(this.crowd.agents);
    this.tickChats(Math.min(dt, 0.1));
    this.drawMedia();
    this.drawCivic();
    this.drawSecurity();

    for (const s of this.staffSprites) s.s.y = s.baseY + (Math.sin(this.animTime * 2 + s.phase) > 0.6 ? -1 : 0);
    for (const m of this.markerSprites) m.s.y = m.baseY + Math.round(Math.sin(this.time * 4 + m.phase) * 1.5);
    for (const n of this.noticeGfx) n.g.alpha = 0.7 + 0.3 * Math.sin(this.time * 3 + n.phase);
    if (this.truck) {
      const t = this.truck;
      const span = Math.max(1, t.x1 - t.x0);
      const p = (this.animTime * 22) % (span * 2); // 來回
      const x = p < span ? p : span * 2 - p;
      t.g.x = t.x0 + x;
      t.g.scale.x = p < span ? 1 : -1;
      if (p >= span) t.g.x += 48;
    }
    if (this.selectSprite.visible) this.selectSprite.alpha = 0.55 + 0.35 * Math.sin(this.time * 5);
    if (Math.floor(this.time * 2) !== Math.floor((this.time - dt) * 2)) this.updateNight();
  }

  private drawMedia(): void {
    const g = this.mediaGfx;
    g.clear();
    for (const room of this.plan?.rooms ?? []) {
      const shop = this.shops.get(room.slot);
      if (!shop?.poster || room.dead) continue;
      const left = room.x * TILE;
      const w = room.w * TILE;
      const top = room.y * TILE;
      const gold = shop.poster === "gold";
      const pw = gold ? 14 : 9;
      const ph = gold ? 19 : 12;
      const px = left + w - pw - 4;
      const py = top + 20;
      g.rect(px, py, pw, ph).fill(gold ? 0xff4f8b : 0x4fd8ff);
      g.rect(px, py, pw, ph).stroke({ width: gold ? 2 : 1, color: gold ? 0xffd45a : 0xffffff });
      g.circle(px + pw / 2, py + ph * 0.38, pw * 0.2).fill(0x1a1230);
      g.rect(px + pw * 0.2, py + ph * 0.58, pw * 0.6, ph * 0.34).fill(0x1a1230);
      if (gold && Math.floor(this.time * 3) % 2 === 0) g.rect(px - 3, py - 3, 3, 3).fill(0xffffff);
      if (!shop.queue || shop.state !== "open") continue;
      const by = top + room.h * TILE - 4;
      // 簽售桌（藝人坐在後面）
      g.circle(left + 12, by - 12, 4).fill(0xffd0b0);
      g.rect(left + 5, by - 8, 14, 8).fill(0xffd45a);
      const n = shop.queue === "big" ? 12 : shop.queue === "ticket" ? 5 : 8;
      for (let i = 0; i < n; i++) {
        // 整理券＝整齊短隊；其他會擠、會晃
        const jitter = shop.queue === "ticket" ? 0 : Math.round(Math.sin(this.animTime * 3 + i * 1.7) * 1.5);
        const x = left + 24 + (i % 8) * 7;
        const y = by - 2 + Math.floor(i / 8) * 8 + jitter;
        g.rect(x, y - 7, 5, 7).fill([0x8ad0ff, 0xff9ac0, 0xa8e88a, 0xffc857][i % 4]!);
        g.circle(x + 2.5, y - 10, 2.5).fill(0xffd0b0);
      }
    }
  }

  /** 政府特許櫃台（各樓層的店內）與一樓走道上的公家物件。畫在 mediaGfx 上，緊接著 drawMedia */
  private drawCivic(): void {
    const g = this.mediaGfx;
    for (const room of this.plan?.rooms ?? []) {
      if (!this.shops.get(room.slot)?.license || room.dead) continue;
      const x = room.x * TILE + 3;
      const y = room.y * TILE + 18;
      // 特許牌：金框白底的立牌，配紅印章
      g.rect(x, y, 13, 16).fill(0xfff4d6).stroke({ width: 2, color: 0xd9a21b });
      g.circle(x + 6.5, y + 6, 3.5).fill(0xc0392b);
      g.rect(x + 3, y + 11, 7, 2).fill(0x5a4420);
      if (Math.floor(this.time * 2) % 3 === 0) g.rect(x - 2, y - 2, 3, 3).fill(0xffffff);
    }
    const civic = this.civic;
    const geo = this.floorGeo();
    if (!civic || !geo || !this.floor?.ground || this.floor.lockedLevel != null) return;
    const y = geo.top;
    const t = this.animTime;
    if (civic.naming) {
      // 命名權：走道上方的大型冠名橫幅
      const cx = geo.width / 2;
      g.rect(cx - 46, y - 34, 92, 13).fill(0x1f5fa8).stroke({ width: 1, color: 0xffffff });
      for (let i = 0; i < 6; i++) g.rect(cx - 38 + i * 13, y - 31, 8, 7).fill(0xffffff);
      g.rect(cx - 46, y - 21, 2, 8).fill(0x8a8a96);
      g.rect(cx + 44, y - 21, 2, 8).fill(0x8a8a96);
    }
    if (civic.desk) {
      // 委託窗口：公告欄與櫃台
      const x = 26;
      g.rect(x, y - 30, 22, 16).fill(0x2f6b4f).stroke({ width: 2, color: 0x8a6a3c });
      for (let i = 0; i < 3; i++) g.rect(x + 3 + i * 6, y - 27 + (i % 2) * 3, 4, 6).fill(0xf5f0e0);
      g.rect(x + 26, y - 14, 14, 8).fill(0xb08a5a);
      g.circle(x + 33, y - 19, 3.5).fill(0xffd0b0);
      g.rect(x + 30, y - 16, 6, 4).fill(0x2a4a8a);
    }
    if (civic.works) {
      // 整備工程：黃黑圍籬與閃燈
      const x = geo.width - 74;
      for (let i = 0; i < 6; i++) g.rect(x + i * 9, y - 14, 9, 6).fill(i % 2 ? 0x20202c : 0xf2c230);
      g.rect(x + 2, y - 8, 2, 6).fill(0x8a8a96);
      g.rect(x + 50, y - 8, 2, 6).fill(0x8a8a96);
      g.circle(x + 27, y - 18, 2.5).fill(Math.floor(t * 3) % 2 ? 0xff7a2f : 0x7a3a18);
    }
    if (civic.race) {
      // 附近競馬場開催：入口掛一串彩旗
      for (let i = 0; i < 12; i++) {
        const x = 60 + i * 14;
        const sway = Math.sin(t * 4 + i) * 1.5;
        g.poly([x, y - 40, x + 9, y - 40, x + 4.5 + sway, y - 31]).fill([0xd9534f, 0xf0c040, 0x52b788, 0x4f8fe3][i % 4]!);
      }
    }
  }

  private floorGeo(): FloorGeo | null {
    const plan = this.plan;
    const top = plan?.corridors[0];
    if (!plan || !top) return null;
    const e = plan.escalator;
    return {
      stair: { x: (e.x + e.w / 2) * TILE, y: (e.y + e.h / 2) * TILE },
      top: top.laneY * TILE,
      bottom: plan.corridors[plan.corridors.length - 1]!.laneY * TILE,
      width: plan.width * TILE,
    };
  }

  /** 主走道上，那群人現在闖到的位置 */
  private riotX(width: number, wild: boolean): number {
    const span = Math.max(1, width - 200);
    const p = (this.animTime * (wild ? 34 : 16) + span / 2) % (span * 2);
    return 100 + (p < span ? p : span * 2 - p);
  }

  /** 鬧事的人在這一層的話回傳他們的位置與是否正在上下樓；不在這層回 null */
  private riotSpot(): { x: number; y: number; via?: { path: Pt[]; k: number } } | null {
    const r = this.security?.rowdy;
    const geo = this.floorGeo();
    if (!r || !geo || !this.floor) return null;
    const zone = r.zone ?? this.security?.ground;
    if (r.n > 0 && zone !== this.riotZone) {
      // 換樓層了：舊樓層的人走向手扶梯、新樓層的人從手扶梯走出來
      this.riotMove = this.riotZone ? { from: this.riotZone, at: this.animTime } : null;
      this.riotZone = zone;
    }
    const x = this.riotX(geo.width, r.wild);
    const k = this.riotMove ? ((this.animTime - this.riotMove.at) * WALK) / pathLength(fromStair(geo, x)) : 1;
    if (r.n > 0 && k < 1 && this.riotMove!.from === this.floor.zoneId) return { x, y: geo.top, via: { path: fromStair(geo, x).reverse(), k } };
    if (zone !== this.floor.zoneId) return null;
    return { x, y: geo.top, ...(r.n > 0 && k < 1 ? { via: { path: fromStair(geo, x), k } } : {}) };
  }

  /** 走道上的人與事：保全上下樓巡邏；鬧事的人跨樓層闖；警察一律從地面層大門進出；記者等在地面層 */
  private drawSecurity(): void {
    const g = this.securityGfx;
    g.clear();
    const sec = this.security;
    const plan = this.plan;
    const geo = this.floorGeo();
    if (!sec || !plan || !geo || !this.floor || this.floor.lockedLevel != null) return;
    const spot = this.riotSpot();
    const ground = !!this.floor.ground;
    const laneY = geo.top;
    const width = geo.width;
    const t = this.animTime;
    // 其他路人（記者、調查官、道上的人…）用同一套人物畫法
    const person = (x: number, y: number, body: number, hat?: number) =>
      drawFigure(g, x, y, { shirt: body, pants: 0x20202c, hair: hat ?? 0x2a2018, head: hat === undefined ? "hair" : "cap" }, "stand", t);
    const police = sec.rowdy?.police;
    const zone = sec.rowdy?.zone ?? sec.ground;
    const upstairs = zone !== sec.ground;
    if (police && !this.arrestAt) {
      const x = this.riotX(width, false);
      this.arrestAt = { at: t, x, script: policeScript(upstairs, geo, x) };
    }
    if (!police) this.arrestAt = null;
    const arrest = police && this.arrestAt && policePhase(t - this.arrestAt.at, this.arrestAt.script) ? this.arrestAt : null;
    const scene = zone === this.floor.zoneId;
    const rowdy = spot ? sec.rowdy : undefined;
    const riot = !!rowdy && rowdy.n > 0;
    if (riot && spot!.via) {
      // 走手扶梯中：排成一列
      const total = pathLength(spot!.via.path);
      for (let i = 0; i < rowdy!.n; i++) {
        const at = walkPath(spot!.via.path, spot!.via.k * (total + rowdy!.n * 14) - i * 14);
        drawFigure(g, at.x, at.y, RIOTERS[i % RIOTERS.length]!, "walk", t + i, at.face);
      }
    } else if (riot) {
      // 鬧事的人各有造型與動作：叫囂、踹東西、丟椅子
      for (let i = 0; i < rowdy!.n; i++) {
        const phase = t * (rowdy!.wild ? 2.6 : 1.2) + i * 2.1;
        const x = spot!.x - 42 + i * 18 + Math.round(Math.sin(phase) * (rowdy!.wild ? 14 : 7));
        const y = laneY + (i % 2 === 0 ? 0 : 9);
        const face: 1 | -1 = Math.cos(phase) >= 0 ? 1 : -1;
        const beat = Math.floor(t * 0.7 + i * 1.3) % 3;
        const pose: Pose = rowdy!.wild ? (["yell", "throw", "kick"] as const)[beat]! : beat === 0 ? "yell" : "walk";
        if (rowdy!.wild && i % 2 === 0) drawMess(g, x - 6, y + 4);
        drawFigure(g, x, y, RIOTERS[i % RIOTERS.length]!, pose, t + i, face);
        if (pose === "yell" && (i + Math.floor(t)) % 2 === 0) drawShout(g, x, y, t + i);
        if (pose === "throw") drawFlyingChair(g, x, y, t + i * 0.37, face);
      }
    }
    // 客人掉頭閃開時頭上冒驚嘆號
    if (riot) {
      for (const a of this.crowd?.agents ?? []) {
        if (!a.fleeing) continue;
        g.rect(a.x - 1.5, a.y - 36, 3, 8).fill(0xffd45a);
        g.rect(a.x - 1.5, a.y - 26, 3, 3).fill(0xffd45a);
      }
    }
    if (arrest) {
      drawArrest(g, { elapsed: t - arrest.at, t, x: arrest.x, script: arrest.script, arrested: police === "arrested", upstairs, count: 4, ground, scene, geo });
    }
    // 保全：全館就那幾位。有人鬧事就全部趕到現場，從手扶梯衝過來張開手擋在前面
    const guards = () => {
      const count = GUARD_COUNT[sec.guard] ?? 0;
      if (count <= 0) return;
      const alarm = !!sec.rowdy && sec.rowdy.n > 0;
      if (alarm) this.guardRush ??= t;
      else this.guardRush = null;
      if (alarm) {
        if (!riot || spot!.via) return;
        for (let i = 0; i < count; i++) {
          // 左右兩側各站一排
          const post = i % 2 ? spot!.x - 42 + rowdy!.n * 18 + 8 + (i >> 1) * 14 : spot!.x - 66 - (i >> 1) * 14;
          const path = fromStair(geo, post);
          const k = Math.min(1, ((t - this.guardRush! - i * 0.6) * RUN) / pathLength(path));
          if (k <= 0) continue;
          const at = walkPath(path, k * pathLength(path));
          drawFigure(g, at.x + (k >= 1 ? Math.sin(t * 6 + i) * 4 : 0), at.y + (k >= 1 ? (i % 3) * 4 : 0), GUARD_LOOK, k < 1 ? "walk" : "block", t + i, k < 1 ? at.face : i % 2 ? -1 : 1);
        }
        return;
      }
      if (arrest && scene) return;
      const floors = sec.floors ?? [];
      const route = patrolRoute(geo);
      for (let i = 0; i < count; i++) {
        const round = guardRound(i, count, floors.length, t);
        if (floors[round.floor] !== this.floor!.zoneId) continue;
        const at = walkPath(route, round.k * pathLength(route));
        drawFigure(g, at.x, at.y, GUARD_LOOK, "walk", t + i, at.face);
      }
    };
    if (!ground) return guards();
    // 記者堵在右側大門口：舉著相機，閃光燈一閃一閃；週刊跟進時人更多
    if (sec.press) {
      const n = sec.press.weekly ? 5 : 3;
      for (let i = 0; i < n; i++) {
        const x = width - 30 - i * 20;
        const y = laneY + (i % 2 === 0 ? -2 : 8);
        person(x, y, 0x8a6a3a);
        g.rect(x - 9, y - 15, 7, 5).fill(0x22222c);
        g.circle(x - 9, y - 12.5, 1.8).fill(0x8ad0ff);
        if (Math.sin(t * 7 + i * 2.6) > 0.85) g.star(x - 11, y - 16, 4, 9, 3).fill(0xffffff);
      }
    }
    // 水軍：左側大門上方不斷冒出評價泡泡
    if (sec.reviews) {
      for (let i = 0; i < 4; i++) {
        const rise = (t * 0.45 + i * 0.25) % 1;
        const x = 26 + i * 23;
        const y = laneY - 18 - rise * 46;
        const a = Math.min(1, (1 - rise) * 1.8);
        g.roundRect(x - 12, y - 9, 24, 17, 4).fill({ color: sec.reviews.good ? 0xfff2b8 : 0xffd0d0, alpha: a });
        g.star(x, y - 0.5, 5, 6.5, 3).fill({ color: sec.reviews.good ? 0xe0a000 : 0x9a3a3a, alpha: a });
      }
    }
    // 來路不明的貨：下排走道左側停著黑色廂型車，有人搬箱子
    const low = plan.corridors[plan.corridors.length - 1]!.laneY * TILE;
    if (sec.blackTruck) {
      g.roundRect(20, low - 26, 46, 24, 3).fill(0x14141c).stroke({ width: 1, color: 0x565a70 });
      g.roundRect(66, low - 18, 16, 16, 3).fill(0x22222c);
      g.rect(68, low - 15, 8, 6).fill(0x3a4a6a);
      g.circle(32, low, 5).fill(0x050508);
      g.circle(70, low, 5).fill(0x050508);
      const k = (t * 0.5) % 1;
      person(90 + k * 70, low, 0x2b2b33, 0x111111);
      g.rect(94 + k * 70, low - 12, 9, 8).fill(0xc9a46a).stroke({ width: 1, color: 0x6b4a22 });
    }
    // 調查官：成隊抱著紙箱往大門走
    if (sec.raid) {
      for (let i = 0; i < 4; i++) {
        const x = width - 20 - ((t * 24 + i * 34) % (width / 2));
        person(x, low + (i % 2) * 6, 0x23273a);
        g.rect(x - 11, low + (i % 2) * 6 - 12, 10, 9).fill(0xe8d9a8).stroke({ width: 1, color: 0x6b4a22 });
      }
    }
    // 自治會：上排走道掛一串燈籠
    if (sec.guild) {
      for (let x = 24; x < width - 16; x += 46) {
        const sway = Math.round(Math.sin(t * 1.5 + x) * 1.5);
        g.moveTo(x + sway, laneY - 34).lineTo(x + sway, laneY - 29).stroke({ width: 1, color: 0x222222 });
        g.ellipse(x + sway, laneY - 23, 5, 7).fill(0xe8453a).stroke({ width: 1, color: 0x5a140f });
        g.rect(x + sway - 4, laneY - 24, 8, 2).fill(0xffd45a);
      }
    }
    // 道上的人：下排走道右側站著兩個戴墨鏡的
    if (sec.gang) {
      for (let i = 0; i < 2; i++) {
        const x = width - 42 - i * 18;
        const y = low + Math.round(Math.sin(t * 0.8 + i) * 1);
        person(x, y, 0x111116, 0x0a0a0c);
        g.rect(x - 4, y - 18, 8, 2).fill(0x000000);
      }
    }
    // 官員：上排走道右側停一輛黑頭車
    if (sec.official) {
      g.roundRect(width - 76, laneY - 20, 56, 18, 6).fill(0x0c0c12).stroke({ width: 1, color: 0x8a90b8 });
      g.roundRect(width - 64, laneY - 28, 30, 11, 4).fill(0x16161f);
      g.rect(width - 60, laneY - 26, 10, 7).fill(0x2f3f66);
      g.rect(width - 47, laneY - 26, 10, 7).fill(0x2f3f66);
      g.circle(width - 64, laneY - 1, 5).fill(0x000000);
      g.circle(width - 30, laneY - 1, 5).fill(0x000000);
    }
    guards();
  }

  private floorHasProblems(): boolean {
    for (const sh of this.shops.values()) if (sh && sh.flags.includes("complaint")) return true;
    return false;
  }

  private syncAgents(agents: Agent[]): void {
    const alive = new Set<number>();
    for (const a of agents) {
      alive.add(a.id);
      let sp = this.agentSprites.get(a.id);
      if (!sp) {
        // 離場的人的精靈放回池子重用，避免一直建立／銷毀物件
        sp = this.spritePool.pop();
        if (!sp) {
          sp = new Sprite();
          sp.anchor.set(0.5, 1);
          this.peopleLayer.addChild(sp);
        }
        sp.visible = true;
        this.agentSprites.set(a.id, sp);
      }
      const frame = a.phase === "dwell" && a.sitting ? "sit" : a.moving ? (Math.floor(this.animTime * 6 + a.id) % 2 === 0 ? "stepA" : "stepB") : "idle";
      sp.texture = getPersonTexture(a.variant, frame, a.kind === "cleaner");
      sp.position.set(Math.round(a.x), Math.round(a.y));
      sp.scale.x = a.face;
      sp.zIndex = a.y + (a.phase === "dwell" && a.sitting ? 3 : 0);

      // 下雨天從街門進來的人撐著傘，走進館內就收起來
      let um = this.umbrellaSprites.get(a.id);
      if (a.umbrella) {
        if (!um) {
          um = new Sprite(getUmbrellaTexture(a.variant));
          um.anchor.set(0.5, 1);
          this.peopleLayer.addChild(um);
          this.umbrellaSprites.set(a.id, um);
        }
        um.position.set(Math.round(a.x) + (a.face === 1 ? 1 : -1), Math.round(a.y) - (UMBRELLA_H));
        um.zIndex = a.y + 1;
      } else if (um) {
        um.destroy();
        this.umbrellaSprites.delete(a.id);
      }
    }
    for (const [id, sp] of this.agentSprites) {
      if (!alive.has(id)) {
        this.umbrellaSprites.get(id)?.destroy();
        this.umbrellaSprites.delete(id);
        sp.visible = false;
        this.spritePool.push(sp);
        this.agentSprites.delete(id);
      }
    }
  }

  // ───────── 攝影機與輸入 ─────────

  private applyCamera(): void {
    if (this.facActive) return this.fitFacility();
    this.world.scale.set(this.zoom);
    this.world.position.set(Math.round(this.ox), Math.round(this.oy));
    this.updateLabels();
  }

  private updateLabels(): void {
    for (const l of this.labelTexts) {
      l.t.position.set(Math.round(this.ox + l.wx * this.zoom), Math.round(this.oy + l.wy * this.zoom));
      l.t.visible = this.zoom >= 1;
    }
  }

  private clampCamera(): void {
    if (this.facActive || !this.plan || !this.app) return;
    const vw = this.app.screen.width - this.insetR;
    const vh = this.app.screen.height - this.insetB;
    const mw = this.plan.width * TILE * this.zoom;
    const mh = this.plan.height * TILE * this.zoom;
    const pad = 48;
    // 上方留給 HUD 的條
    const top = 56;
    this.ox = mw <= vw ? (vw - mw) / 2 : Math.min(pad, Math.max(vw - mw - pad, this.ox));
    this.oy = mh <= vh - top ? top + (vh - top - mh) / 2 : Math.min(pad + top, Math.max(vh - mh - pad, this.oy));
  }

  private zoomAt(sx: number, sy: number, factor: number): void {
    const nz = Math.max(1, Math.min(6, this.zoom * factor));
    const k = nz / this.zoom;
    this.ox = sx - (sx - this.ox) * k;
    this.oy = sy - (sy - this.oy) * k;
    this.zoom = nz;
    this.clampCamera();
    this.applyCamera();
  }

  private bindInput(): void {
    const el = this.app.canvas;
    const rectOf = () => el.getBoundingClientRect();
    const local = (e: PointerEvent | WheelEvent) => {
      const b = rectOf();
      return { x: e.clientX - b.left, y: e.clientY - b.top };
    };

    const down = (e: PointerEvent) => {
      if (this.facActive) return;
      el.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, local(e));
      this.vel.x = this.vel.y = 0;
      this.lastMove = performance.now();
      if (this.pointers.size === 1) {
        this.dragMoved = false;
        this.downAt = local(e);
      } else if (this.pointers.size === 2) {
        const [p1, p2] = [...this.pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
        this.pinchDist = Math.hypot(p1.x - p2.x, p1.y - p2.y);
        this.dragMoved = true;
      }
    };
    const move = (e: PointerEvent) => {
      const prev = this.pointers.get(e.pointerId);
      if (!prev) return;
      const cur = local(e);
      this.pointers.set(e.pointerId, cur);
      if (this.pointers.size === 1) {
        if (!this.dragMoved && Math.hypot(cur.x - this.downAt.x, cur.y - this.downAt.y) > 6) this.dragMoved = true;
        if (this.dragMoved) {
          const now = performance.now();
          const dtMs = Math.max(1, now - this.lastMove);
          // 以最近幾次移動的速度平滑估計，放手時當作慣性的初速
          this.vel.x = this.vel.x * 0.5 + ((cur.x - prev.x) / dtMs) * 1000 * 0.5;
          this.vel.y = this.vel.y * 0.5 + ((cur.y - prev.y) / dtMs) * 1000 * 0.5;
          this.lastMove = now;
          this.ox += cur.x - prev.x;
          this.oy += cur.y - prev.y;
          this.clampCamera();
          this.applyCamera();
        }
      } else if (this.pointers.size === 2) {
        const [p1, p2] = [...this.pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
        const d = Math.hypot(p1.x - p2.x, p1.y - p2.y);
        if (this.pinchDist > 0) this.zoomAt((p1.x + p2.x) / 2, (p1.y + p2.y) / 2, d / this.pinchDist);
        this.pinchDist = d;
      }
    };
    const up = (e: PointerEvent) => {
      const wasSingle = this.pointers.size === 1;
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinchDist = 0;
      // 停頓超過 80ms 才放手，就不要慣性；初速也設上限，避免一甩就飛出去
      if (!wasSingle || performance.now() - this.lastMove > 80) this.vel.x = this.vel.y = 0;
      else {
        const sp = Math.hypot(this.vel.x, this.vel.y);
        if (sp > 2200) {
          this.vel.x *= 2200 / sp;
          this.vel.y *= 2200 / sp;
        }
      }
      if (wasSingle && !this.dragMoved) {
        const p = local(e);
        const wx = (p.x - this.ox) / this.zoom;
        const wy = (p.y - this.oy) / this.zoom;
        const hit = this.plan?.rooms.find((r: RoomRect) => wx >= r.x * TILE && wx < (r.x + r.w) * TILE && wy >= r.y * TILE && wy < (r.y + r.h) * TILE);
        this.ev.onTap(hit && !hit.dead ? hit.slot : null, e.clientX, e.clientY);
      }
    };
    const cancel = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      this.pinchDist = 0;
      this.vel.x = this.vel.y = 0;
    };
    // 手機長按會跳出選單，會打斷拖曳
    const noMenu = (e: Event) => e.preventDefault();
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      if (this.facActive) return;
      const p = local(e);
      this.zoomAt(p.x, p.y, e.deltaY < 0 ? 1.12 : 1 / 1.12);
    };
    const resize = () => {
      this.clampCamera();
      this.applyCamera();
    };

    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", cancel);
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("contextmenu", noMenu);
    window.addEventListener("resize", resize);
    this.disposeDom = () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", cancel);
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("contextmenu", noMenu);
      window.removeEventListener("resize", resize);
    };
  }
}
