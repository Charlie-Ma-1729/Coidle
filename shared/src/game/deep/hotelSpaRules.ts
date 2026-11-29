// 飯店溫泉・第二期規則（純函式）：源泉供應、かけ流し真偽、溫泉魅力分數、合規分。
import { SEGMENTS, type HotelDeep, type SegId } from "./hotelData";
import { ANALYSIS_YEARS, BATHS, BATH_IDS, FIRE_EVERY, FLOW_UNIT, SPRINGS, type Lic } from "./hotelSpa";

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** 可用於かけ流し的湧出量單位（mix 只算一半，circ 不算） */
export function flowSupply(h: Pick<HotelDeep, "springs">): number {
  return (h.springs ?? []).reduce((a, s) => a + (s.flow / FLOW_UNIT) * (s.mode === "flow" ? 1 : s.mode === "mix" ? 0.5 : 0), 0);
}
/** 浴場需要的湧出量單位 */
export function bathNeed(h: Pick<HotelDeep, "baths">): number {
  return BATH_IDS.reduce((a, b) => a + BATHS[b].units * (h.baths?.[b] ?? 0), 0);
}
/** 靠循環撐的比例（0＝全部かけ流し） */
export function circFraction(h: Pick<HotelDeep, "springs" | "baths">): number {
  const need = bathNeed(h);
  return need <= 0 ? 0 : clamp(1 - flowSupply(h) / need, 0, 1);
}
/** 招牌是否誠實：沒掛かけ流し，或真的 100% かけ流し */
export const labelHonest = (h: Pick<HotelDeep, "springs" | "baths" | "labelFlow">): boolean => !h.labelFlow || (circFraction(h) < 0.01 && !(h.springs ?? []).some((s) => (s.temp ?? 45) < 38 && s.mode !== "circ"));
export const bathCapHr = (h: Pick<HotelDeep, "baths">): number => BATH_IDS.reduce((a, b) => a + BATHS[b].cap * (h.baths?.[b] ?? 0), 0);
/** 要用到水的浴場數（湯守需求） */
export const wetBaths = (h: Pick<HotelDeep, "baths">): number => BATH_IDS.reduce((a, b) => a + (BATHS[b].units > 0 ? (h.baths?.[b] ?? 0) : 0), 0);

/**
 * 溫泉魅力分數（0–100）。seg 為 null 時用中性客群（算需求），帶客群時含泉質適配（算滿意度）。
 * load＝尖峰浴場負載（人數 ÷ 容量），超過 1 會扣分；water＝浴槽水質。
 */
export function spaScoreFor(h: HotelDeep, seg: SegId | null, load: number, day: number): number {
  if ((h.closeBath ?? 0) > day) return 20;
  const built = BATH_IDS.filter((b) => (h.baths?.[b] ?? 0) > 0);
  const appeal = Math.min(45, built.reduce((a, b) => a + BATHS[b].appeal, 0));
  const fits = (h.springs ?? []).map((s) => (seg ? SPRINGS[s.kind].fit[seg] ?? 0 : 0));
  const fit = fits.length > 0 ? Math.max(...fits) : 0;
  const hasWet = wetBaths(h) > 0;
  const kake = hasWet ? 12 * (1 - circFraction(h)) : 0;
  const crowd = Math.max(0, load - 1) * 40;
  const water = h.water ?? 90;
  const waterPen = water < 75 ? (75 - water) * 0.6 : 0;
  return clamp(30 + appeal + fit + kake + (h.labelFlow ? 3 : 0) - crowd - waterPen, 0, 100);
}

/** 溫泉魅力對需求的倍率（只看有開放的浴場；沒有就是 1） */
export function spaDemand(h: HotelDeep, seg: SegId): number {
  const score = h.spaScore;
  if (score === undefined) return 1;
  return 1 + (SEGMENTS[seg].spaK * (score - 55)) / 100;
}

/** 合規分（0–100）：水質、成分分析書、消防點檢、標示誠實、衛生（調理人力） */
export function complianceOf(h: HotelDeep, lic: Lic, day: number, cookCover: number): number {
  let c = 100;
  const water = h.water ?? 90;
  if (water < 75) c -= (75 - water) * 0.8;
  if (wetBaths(h) > 0 && day > lic.analysis) c -= 25;
  if (day - lic.fire > FIRE_EVERY) c -= 20;
  if (!labelHonest(h)) c -= 15;
  c -= (1 - clamp(cookCover, 0, 1)) * 20;
  return clamp(c, 0, 100);
}

export const analysisDue = (day: number): number => day + ANALYSIS_YEARS * 365;
