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

export const MAP_W = 320;
export const MAP_H = 200;
/** 室外（街景）與室內（商場剖面）的分界 */
export const SPLIT_Y = 112;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const row = (n: number, x0: number, y: number, dx: number, w: number, h: number): Rect[] => Array.from({ length: n }, (_, i) => ({ x: x0 + i * dx, y, w, h }));

/** 每種版位在圖上的位置（邏輯像素，整數倍放大）；依序是第 1、2、3… 面，數量夠放商場等級上限 */
export const ANCHORS: Record<AdsPlacementId, Rect[]> = {
  street: row(3, 62, 40, 0, 30, 12).map((r, i) => ({ ...r, y: 40 + i * 15 })),
  entrance: row(2, 108, 38, 56, 52, 16),
  parking: Array.from({ length: 6 }, (_, i) => ({ x: 240 + (i % 3) * 11, y: 66 + Math.floor(i / 3) * 8, w: 9, h: 5 })),
  arcade: row(4, 282, 54, 9, 7, 22),
  screens: Array.from({ length: 24 }, (_, i) => ({ x: 8 + (i % 12) * 14, y: 118 + Math.floor(i / 12) * 9, w: 11, h: 6 })),
  atrium: row(2, 178, 120, 52, 48, 26),
  escalator: Array.from({ length: 6 }, (_, i) => ({ x: 10 + i * 14, y: 172 - Math.round(i * 3.6), w: 11, h: 5 })),
  elevator: Array.from({ length: 8 }, (_, i) => ({ x: 286 + (i % 2) * 16, y: 120 + Math.floor(i / 2) * 11, w: 12, h: 9 })),
  foodcourt: row(10, 8, 182, 24, 14, 4),
  directory: row(6, 112, 160, 10, 7, 12),
  restroom: row(6, 116, 148, 13, 10, 6),
  kiosk: row(6, 178, 164, 11, 8, 12),
  /** 車廂看板貼在高架電車的車身（會動），不是固定位置：這裡沒有固定座標，畫面看 railcarLook() */
  railcar: [],
};

/** 電車車廂看板的外觀：有幾節車身被包裝成廣告電車（最多 4 節）、廣告主色相（沒有檔期＝-1，顯示空白版位） */
export function railcarLook(a: AdsDeep, assets: Record<string, number>, day: number, minute: number): { n: number; hue: number } {
  const own = Math.min(4, boardCount(a, assets, "railcar"));
  if (own <= 0 || (a.rail ?? 0) <= 0) return { n: 0, hue: -1 };
  const bit = slotBitOfMinute(minute);
  const c = bit === 0 ? undefined : a.contracts.filter((x) => x.startDay <= day && day < x.endDay && (x.alloc.railcar ?? 0) > 0 && ((x.mask ?? ALL_SLOTS) & bit) !== 0).sort((p, q) => (p.id < q.id ? -1 : 1))[0];
  return { n: own, hue: c ? advertiserHue(c.advertiser) : -1 };
}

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

/** 點到哪一面（含一點容許）；沒點到回 null */
export function hitSlot(views: SlotView[], x: number, y: number): SlotView | null {
  for (let i = views.length - 1; i >= 0; i--) {
    const v = views[i]!;
    if (x >= v.rect.x - 2 && x <= v.rect.x + v.rect.w + 2 && y >= v.rect.y - 2 && y <= v.rect.y + v.rect.h + 2) return v;
  }
  return null;
}
