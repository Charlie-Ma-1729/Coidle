// 不動產動態場景的純邏輯（可測）：把事業狀態轉成場景輸入、排地塊位置、算窗燈與地價走勢。
// 場景本體（Pixi）在 EstateStage.ts；這裡不碰 Pixi。
import { ESTATE, calendarDay, landIndex, lotsOf, occupancyOf, tieUpOf, type EstateBuilding, type EstateDistrict, type GState } from "@coidle/shared";

export const W = 360;
export const H = 170;
export const GROUND_Y = 120;
export const X0 = 14;
/** 每塊地的寬 */
export const SLOT_W = 28;
/** 場景最多畫 12 塊地（遊戲上限 12） */
export const SLOTS = 12;

export type WeatherKind = "clear" | "cloudy" | "rain" | "storm";

export interface LotView {
  id: string;
  district: EstateDistrict;
  /** 完工建物；null＝空地 */
  kind: EstateBuilding | null;
  /** 施工中的種類與進度 0–1 */
  building: { kind: EstateBuilding; progress: number } | null;
  /** 入居率 0–1（沒建物＝0） */
  occ: number;
  /** 新築招租期（還在爬坡）＝true */
  leasing: boolean;
}

export interface StageInput {
  day: number;
  minute: number;
  weather: WeatherKind;
  lots: LotView[];
  /** 今天的地價指數與過去 60 天的走勢 */
  land: number;
  trend: number[];
  tieUp: 0 | 1 | 2;
  /** 3–4 月搬家旺季 */
  spring: boolean;
  /** 有待處理的事件 */
  event: boolean;
}

const RANK: Record<EstateDistrict, number> = { front: 0, town: 1, suburb: 2 };

export function snapshotOf(v: GState, ctx: { day: number; minute: number; weather: WeatherKind }, eventPending: boolean): StageInput {
  const rent = Math.min(v.prices.rent ?? 1, ESTATE.rentCap);
  const lots = [...lotsOf(v)]
    .sort((a, b) => RANK[a.district] - RANK[b.district])
    .slice(0, SLOTS)
    .map((l): LotView => {
      const occ = l.building ? occupancyOf(l, ctx.day, rent) : 0;
      return {
        id: l.id,
        district: l.district,
        kind: l.building ?? null,
        building: l.build ? { kind: l.build.kind, progress: Math.max(0, Math.min(1, (ctx.day - l.build.start) / Math.max(1, l.build.due - l.build.start))) } : null,
        occ,
        leasing: !!l.building && ctx.day - (l.since ?? 0) < ESTATE.leaseDays,
      };
    });
  const m = calendarDay(ctx.day).m;
  const prefs = lotsOf(v).map((l) => l.pref);
  const idxAt = (day: number): number => (prefs.length ? prefs.reduce((s, p) => s + landIndex(day, p), 0) / prefs.length : landIndex(day));
  return {
    day: ctx.day,
    minute: ctx.minute,
    weather: ctx.weather,
    lots,
    land: idxAt(ctx.day),
    trend: Array.from({ length: 60 }, (_, i) => idxAt(ctx.day - 59 + i)),
    tieUp: tieUpOf(v),
    spring: m === 3 || m === 4,
    event: eventPending,
  };
}

/** 第 i 個地塊的左緣 x */
export const slotX = (i: number): number => X0 + i * SLOT_W;

/** 地區分界：回傳每個地區的 [起, 迄) 地塊索引（沒有地的地區不回傳） */
export function districtSpans(lots: { district: EstateDistrict }[]): { district: EstateDistrict; from: number; to: number }[] {
  const out: { district: EstateDistrict; from: number; to: number }[] = [];
  lots.forEach((l, i) => {
    const last = out[out.length - 1];
    if (last && last.district === l.district) last.to = i + 1;
    else out.push({ district: l.district, from: i, to: i + 1 });
  });
  return out;
}

/** 建物畫多高（像素）：住宅 7 層、商辦 14 層，每層 4 像素 */
export const floorsOf = (kind: EstateBuilding): number => (kind === "housing" ? 7 : 14);
export const FLOOR_H = 4;

/** 第 k 扇窗（0–1 的穩定亂數）：用來決定「這扇窗屬不屬於入居的那一批」，入居率越高亮的越多 */
export const windowRank = (lotIndex: number, k: number): number => ((lotIndex * 7919 + k * 104729) % 1000) / 1000;

/** 這扇窗亮不亮：入住的戶才會亮；白天亮度低、夜晚全亮；商辦下班後（19 點後）漸漸熄燈 */
export function windowLit(occ: number, rank: number, minute: number, kind: EstateBuilding): boolean {
  if (rank >= occ) return false;
  const h = minute / 60;
  if (kind === "office") return h >= 8 && h < 21 ? true : h < 8 && h >= 6 ? rank < 0.4 : false;
  return h >= 17 || h < 7 ? true : rank < 0.3; // 住宅：晚上才亮；白天只有少數在家
}

/** 白天亮度 0–1 */
export function daylight(minute: number): number {
  const h = minute / 60;
  if (h < 5 || h >= 19) return 0;
  if (h < 7) return (h - 5) / 2;
  if (h >= 17) return (19 - h) / 2;
  return 1;
}

/** 行人與車的數量（依地塊數與入居的建物數，最多 14／6） */
export function trafficOf(lots: LotView[]): { people: number; cars: number } {
  const built = lots.filter((l) => l.kind).length;
  const occ = lots.reduce((s, l) => s + l.occ, 0);
  return { people: Math.min(14, Math.round(2 + occ * 3 + built)), cars: Math.min(6, Math.round(occ + 1)) };
}
