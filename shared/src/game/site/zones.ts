// 氣候區（階段 7.5）：8 區，沖繩無 JR 不在內。數值是起始值，7.5b 接天氣／日曆時再用，7.5k 用 sitesweep 調。
import type { PrefId } from "../geo/prefectures";
import { stationById } from "./stations";

export type SiteZoneId = "hk" | "th" | "kt" | "hs" | "tk" | "ks" | "cs" | "ky" | "ok" | "kf" | "tn" | "ts" | "ny";
export const SITE_ZONE_IDS: SiteZoneId[] = ["hk", "th", "kt", "hs", "tk", "ks", "cs", "ky", "ok", "kf", "tn", "ts", "ny"];

/** 原本的 8 區：全服抽籤（天災、供應衝擊）只在這些區裡抽，擴張地區另外抽，舊排程不受影響 */
export const BASE_ZONE_IDS: SiteZoneId[] = SITE_ZONE_IDS.slice(0, 8);
export const EXTRA_ZONE_IDS: SiteZoneId[] = SITE_ZONE_IDS.slice(8);

export interface SiteZoneDef {
  id: SiteZoneId;
  name: string;
  /** 氣溫偏移（°C，相對全國基準） */
  tempOffset: number;
  /** 降雪月份（1–12）；空＝幾乎不下雪 */
  snowMonths: number[];
  /** 梅雨：0 無、1 標準、1.3 早而長 */
  rainy: number;
  /** 颱風強度倍率 */
  typhoon: number;
  /** 觀光高峰月份 */
  peakMonths: number[];
  /** 地震風險、海嘯風險（0–1，7.5g 用；全國每區平均頻率仍極低） */
  quake: number;
  tsunami: number;
}

export const SITE_ZONES: Record<SiteZoneId, SiteZoneDef> = {
  hk: { id: "hk", name: "北海道", tempOffset: -6, snowMonths: [11, 12, 1, 2, 3], rainy: 0, typhoon: 0.1, peakMonths: [2, 7, 8], quake: 0.5, tsunami: 0.3 },
  th: { id: "th", name: "東北", tempOffset: -3, snowMonths: [12, 1, 2, 3], rainy: 0.6, typhoon: 0.4, peakMonths: [8, 10], quake: 0.9, tsunami: 0.9 },
  kt: { id: "kt", name: "關東・甲信", tempOffset: 0, snowMonths: [], rainy: 1, typhoon: 1, peakMonths: [3, 4, 12], quake: 0.9, tsunami: 0.5 },
  hs: { id: "hs", name: "北陸・信越", tempOffset: -2, snowMonths: [12, 1, 2, 3], rainy: 1, typhoon: 0.5, peakMonths: [1, 2, 3, 4, 11, 12], quake: 0.5, tsunami: 0.3 },
  tk: { id: "tk", name: "東海", tempOffset: 1, snowMonths: [], rainy: 1, typhoon: 1.2, peakMonths: [4, 11], quake: 0.9, tsunami: 0.9 },
  ks: { id: "ks", name: "關西", tempOffset: 1.5, snowMonths: [], rainy: 1, typhoon: 1, peakMonths: [4, 7, 11], quake: 0.5, tsunami: 0.5 },
  cs: { id: "cs", name: "中國・四國", tempOffset: 1, snowMonths: [], rainy: 1, typhoon: 1.3, peakMonths: [4, 8], quake: 0.5, tsunami: 0.5 },
  ky: { id: "ky", name: "九州", tempOffset: 3, snowMonths: [], rainy: 1.3, typhoon: 1.5, peakMonths: [3, 4, 8], quake: 0.5, tsunami: 0.5 },
  ok: { id: "ok", name: "沖繩", tempOffset: 7, snowMonths: [], rainy: 1.3, typhoon: 2, peakMonths: [3, 7, 8], quake: 0.4, tsunami: 0.6 },
  kf: { id: "kf", name: "樺太", tempOffset: -11, snowMonths: [10, 11, 12, 1, 2, 3, 4], rainy: 0, typhoon: 0, peakMonths: [7, 8], quake: 0.6, tsunami: 0.4 },
  tn: { id: "tn", name: "台灣北部", tempOffset: 7, snowMonths: [], rainy: 1.3, typhoon: 1.7, peakMonths: [2, 10, 11], quake: 0.8, tsunami: 0.3 },
  ts: { id: "ts", name: "台灣南部", tempOffset: 9, snowMonths: [], rainy: 1, typhoon: 1.8, peakMonths: [1, 2, 12], quake: 0.7, tsunami: 0.4 },
  ny: { id: "ny", name: "南洋", tempOffset: 12, snowMonths: [], rainy: 1.3, typhoon: 1.2, peakMonths: [1, 2, 3, 12], quake: 0.2, tsunami: 0.5 },
};

const OF: Partial<Record<SiteZoneId, PrefId[]>> = {
  hk: ["hokkaido"],
  th: ["aomori", "iwate", "miyagi", "akita", "yamagata", "fukushima"],
  kt: ["ibaraki", "tochigi", "gunma", "saitama", "chiba", "tokyo", "kanagawa", "yamanashi"],
  hs: ["niigata", "toyama", "ishikawa", "fukui", "nagano"],
  tk: ["gifu", "shizuoka", "aichi", "mie"],
  ks: ["shiga", "kyoto", "osaka", "hyogo", "nara", "wakayama"],
  cs: ["tottori", "shimane", "okayama", "hiroshima", "yamaguchi", "tokushima", "kagawa", "ehime", "kochi"],
  ky: ["fukuoka", "saga", "nagasaki", "kumamoto", "oita", "miyazaki", "kagoshima"],
  ok: ["okinawa"],
};
export const ZONE_OF_PREF: Partial<Record<PrefId, SiteZoneId>> = Object.fromEntries(SITE_ZONE_IDS.flatMap((z) => (OF[z] ?? []).map((p) => [p, z])));

/** 商場所在的氣候區（沒有位置＝undefined，天氣與日曆走全國基準） */
export const zoneOfSite = (site?: { station: string }): SiteZoneId | undefined => {
  const st = stationById(site?.station);
  return st ? zoneOfStation(st) : undefined;
};

/** 車站所在的氣候區：擴張地區的站自己標，其餘照縣 */
export const zoneOfStation = (st: { zone?: SiteZoneId; pref: string }): SiteZoneId | undefined => st.zone ?? ZONE_OF_PREF[st.pref as PrefId];

/** 觀光季節：該區高峰月份的觀光客客流倍率（⚠ 起始值 ×1.15）；無區域＝1 */
export const ZONE_PEAK_TOURIST = 1.15;
export const zoneTouristSeason = (zone: SiteZoneId | undefined, month: number): number => (zone && SITE_ZONES[zone].peakMonths.includes(month) ? ZONE_PEAK_TOURIST : 1);
