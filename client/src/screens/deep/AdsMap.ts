// 廣告事業的動態街景：純模型（版位位置、現在播什麼、行人與車流、天色）。沒有 Pixi，可以單元測試。
// 畫面在 AdsMapScene.ts（Pixi）；這裡的輸出只是「看起來」，帳目以伺服器為準。
import {
  ALL_SLOTS,
  PLACEMENTS,
  boardCount,
  placementMax,
  type AdContract,
  type AdsDeep,
  type AdsPlacementId,
} from "../../../../shared/src/game/deep/adsData";
import { makeRng, type Rng } from "../../stage/crowd";

export const MAP_W = 640;
export const MAP_H = 400;
/** 室外與室內的分界（上面是街景，下面是商場剖面） */
export const SPLIT_Y = 236;
export const LANE_OUT = 214;
export const LANE_CAR = 226;
export const LANE_IN = 388;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const row = (n: number, x0: number, y: number, dx: number, w: number, h: number): Rect[] => Array.from({ length: n }, (_, i) => ({ x: x0 + i * dx, y, w, h }));

/** 每種版位在圖上的位置（依序是第 1、2、3… 面）；數量夠放商場等級上限 */
export const ANCHORS: Record<AdsPlacementId, Rect[]> = {
  street: row(3, 22, 30, 0, 82, 42).map((r, i) => ({ ...r, y: 28 + i * 52 })),
  entrance: row(2, 196, 62, 124, 112, 40),
  parking: row(6, 452, 156, 28, 24, 16),
  arcade: row(4, 470, 66, 40, 34, 56),
  screens: Array.from({ length: 24 }, (_, i) => ({ x: 20 + (i % 12) * 24, y: 250 + Math.floor(i / 12) * 18, w: 20, h: 13 })),
  atrium: row(2, 240, 280, 140, 130, 58),
  escalator: row(6, 20, 300, 26, 22, 12),
  elevator: Array.from({ length: 8 }, (_, i) => ({ x: 574 + (i % 2) * 30, y: 262 + Math.floor(i / 2) * 22, w: 24, h: 18 })),
  foodcourt: row(10, 20, 352, 30, 24, 12),
  directory: row(6, 20, 322, 28, 14, 18),
  restroom: row(6, 340, 352, 22, 18, 12),
  kiosk: row(6, 330, 322, 24, 16, 22),
};

/** 早 9–13、午 13–17、晚 17–21；其他時間螢幕待機 */
export function slotBitOfMinute(minute: number): number {
  const h = minute / 60;
  if (h >= 9 && h < 13) return 1;
  if (h >= 13 && h < 17) return 2;
  if (h >= 17 && h < 21) return 4;
  return 0;
}
export const slotNameOfBit = (b: number): string => (b === 1 ? "早檔" : b === 2 ? "午檔" : b === 4 ? "晚檔" : "待機");

export function advertiserHue(entity: string): number {
  let h = 2166136261;
  for (let i = 0; i < entity.length; i++) h = Math.imul(h ^ entity.charCodeAt(i), 16777619) >>> 0;
  return h % 360;
}

export type SlotContent =
  | { kind: "contract"; contractId: string; advertiser: string; hue: number; fatigue: number; fresh: boolean; sat: number }
  | { kind: "remnant" }
  | { kind: "idle" }
  | { kind: "off" };

export interface SlotView {
  type: AdsPlacementId;
  idx: number;
  rect: Rect;
  /** 已買 */
  owned: boolean;
  /** 還沒買、但這個階段已解鎖，可以買 */
  available: boolean;
  content: SlotContent;
  /** 上架了黃金檔競標 */
  auction: boolean;
}

/** 現在（minute 這一刻）每一面看板在播什麼：依合約的時段遮罩與順序，依 id 排序分配（和伺服器的結算同一套順序） */
export function slotViews(a: AdsDeep, assets: Record<string, number>, level: number, day: number, minute: number): SlotView[] {
  const bit = slotBitOfMinute(minute);
  const active = a.contracts.filter((c) => c.startDay <= day && day < c.endDay).sort((p, q) => (p.id < q.id ? -1 : 1));
  const out: SlotView[] = [];
  for (const p of PLACEMENTS) {
    const own = boardCount(a, assets, p.id);
    const max = Math.min(ANCHORS[p.id].length, Math.max(own, placementMax(p.id, level)));
    // 這個時段每面看板的內容：依合約順序一份份往後排
    const contentAt: (AdContract | undefined)[] = [];
    if (bit !== 0) {
      for (const c of active) {
        if (((c.mask ?? ALL_SLOTS) & bit) === 0) continue;
        for (let k = 0; k < (c.alloc[p.id] ?? 0); k++) contentAt.push(c);
      }
    }
    for (let i = 0; i < max; i++) {
      const rect = ANCHORS[p.id][i]!;
      const owned = i < own;
      const available = !owned && a.stage >= p.stage;
      if (!owned && !available) continue;
      let content: SlotContent = { kind: "off" };
      if (owned && bit !== 0) {
        const c = contentAt[i];
        if (c) content = { kind: "contract", contractId: c.id, advertiser: c.advertiser, hue: advertiserHue(c.advertiser), fatigue: c.cr?.fatigue ?? 0, fresh: day - c.startDay <= 1, sat: c.sat };
        else content = a.policy?.remnant?.on ? { kind: "remnant" } : { kind: "idle" };
      }
      out.push({ type: p.id, idx: i, rect, owned, available, content, auction: owned && (a.auction ?? []).some((l) => l.type === p.id && l.day >= day) && i === 0 });
    }
  }
  return out;
}

// ───────── 天色與人流 ─────────
/** 天空顏色（RGB 整數）：夜、晨、日、昏之間內插 */
export function skyColor(minute: number, weather: string): number {
  const h = minute / 60;
  const stops: [number, [number, number, number]][] = [
    [0, [10, 14, 29]],
    [5, [22, 30, 60]],
    [6.5, [255, 160, 110]],
    [9, [120, 190, 255]],
    [16, [120, 190, 255]],
    [18, [255, 140, 90]],
    [19.5, [40, 36, 80]],
    [24, [10, 14, 29]],
  ];
  let c: [number, number, number] = stops[0]![1];
  for (let i = 0; i < stops.length - 1; i++) {
    const [h0, c0] = stops[i]!;
    const [h1, c1] = stops[i + 1]!;
    if (h >= h0 && h <= h1) {
      const t = (h - h0) / (h1 - h0);
      c = [c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, c0[2] + (c1[2] - c0[2]) * t];
      break;
    }
  }
  const grey = weather === "storm" ? 0.55 : weather === "rain" ? 0.7 : weather === "cloudy" ? 0.88 : 1;
  const m = (v: number): number => Math.round(Math.min(255, v * grey * (weather === "clear" ? 1 : 0.95)));
  return (m(c[0]) << 16) | (m(c[1]) << 8) | m(c[2]);
}
export const isNight = (minute: number): boolean => minute / 60 < 6 || minute / 60 >= 18.5;

/** 人流熱度 0–1：用一天的客流曲線（hourly 是 24 小時的客流量），天氣會把人趕走 */
export function heatAt(hourly: number[], minute: number, weather: string, boost = 0): number {
  const max = Math.max(1, ...hourly);
  const h = Math.floor(minute / 60) % 24;
  const f = (minute % 60) / 60;
  const v = ((hourly[h] ?? 0) * (1 - f) + (hourly[(h + 1) % 24] ?? 0) * f) / max;
  const wx = weather === "storm" ? 0.3 : weather === "rain" ? 0.7 : 1;
  return Math.min(1, v * wx + boost);
}

export interface Walker {
  id: number;
  x: number;
  y: number;
  vx: number;
  hue: number;
  /** 0 室外 1 室內 2 車 */
  lane: 0 | 1 | 2;
  /** 看到螢幕時冒「👁」的剩餘秒數 */
  eye: number;
}

export class Crowd {
  walkers: Walker[] = [];
  private rng: Rng;
  private nextId = 1;
  private acc = [0, 0, 0];
  constructor(seed = 7) {
    this.rng = makeRng(seed);
  }
  /** 往前推 dt 秒；heat 0–1 決定生成率 */
  step(dt: number, heat: number, wet: boolean): void {
    const rate = [0.2 + 5 * heat, 0.2 + 6 * heat, 0.05 + 0.5 * heat];
    for (let lane = 0 as 0 | 1 | 2; lane <= 2; lane = (lane + 1) as 0 | 1 | 2) {
      this.acc[lane]! += dt * rate[lane]!;
      while (this.acc[lane]! >= 1) {
        this.acc[lane]! -= 1;
        const dir = this.rng() < 0.5 ? 1 : -1;
        const sp = lane === 2 ? 60 + this.rng() * 40 : (wet && lane === 0 ? 38 : 22) + this.rng() * 12;
        this.walkers.push({ id: this.nextId++, x: dir > 0 ? -8 : MAP_W + 8, y: lane === 0 ? LANE_OUT : lane === 1 ? LANE_IN : LANE_CAR, vx: dir * sp, hue: Math.floor(this.rng() * 360), lane, eye: 0 });
      }
    }
    for (const w of this.walkers) {
      w.x += w.vx * dt;
      w.eye = Math.max(0, w.eye - dt);
    }
    this.walkers = this.walkers.filter((w) => w.x > -12 && w.x < MAP_W + 12);
    if (this.walkers.length > 160) this.walkers.splice(0, this.walkers.length - 160);
  }
}

/** 行人走過亮著的螢幕下方就抬頭看（視覺上冒個眼睛）；回傳被看到的螢幕數 */
export function lookAtScreens(walkers: Walker[], views: SlotView[]): number {
  let looks = 0;
  for (const w of walkers) {
    if (w.lane === 2 || w.eye > 0) continue;
    for (const v of views) {
      if (v.content.kind !== "contract") continue;
      const outside = v.rect.y < SPLIT_Y;
      if ((w.lane === 0) !== outside) continue;
      const cx = v.rect.x + v.rect.w / 2;
      if (Math.abs(w.x - cx) < 3) {
        w.eye = 1.2;
        looks++;
        break;
      }
    }
  }
  return looks;
}

/** 點到哪一面（含一點容許）；沒點到回 null */
export function hitSlot(views: SlotView[], x: number, y: number): SlotView | null {
  for (let i = views.length - 1; i >= 0; i--) {
    const v = views[i]!;
    if (x >= v.rect.x - 2 && x <= v.rect.x + v.rect.w + 2 && y >= v.rect.y - 2 && y <= v.rect.y + v.rect.h + 2) return v;
  }
  return null;
}
