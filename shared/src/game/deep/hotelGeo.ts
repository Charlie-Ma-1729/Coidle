// 飯店溫泉・選址與源泉開發（地圖玩法）的資料與規則（純函式）。規則說明在 docs/venture-hotel.md「選址與源泉開發」。
import { SITES, SITE_IDS, TUNE, siteDist, type SiteId } from "./hotelData";
import { SITE_SPRINGS, type SpringKind } from "./hotelSpa";
import { vScale } from "../economy";

/** 溫泉地的地圖座標與縣代碼（GeoMap 的 PrefId） */
export const SITE_GEO: Record<SiteId, { lon: number; lat: number; pref: string }> = {
  arima: { lon: 135.25, lat: 34.8, pref: "hyogo" },
  kinosaki: { lon: 134.81, lat: 35.62, pref: "hyogo" },
  shirahama: { lon: 135.34, lat: 33.68, pref: "wakayama" },
  hakone: { lon: 139.02, lat: 35.23, pref: "kanagawa" },
  kusatsu: { lon: 138.6, lat: 36.62, pref: "gunma" },
  beppu: { lon: 131.49, lat: 33.28, pref: "oita" },
  gero: { lon: 137.25, lat: 35.8, pref: "gifu" },
  kinugawa: { lon: 139.71, lat: 36.82, pref: "tochigi" },
  yufuin: { lon: 131.36, lat: 33.27, pref: "oita" },
  noboribetsu: { lon: 141.15, lat: 42.5, pref: "hokkaido" },
};

export type ProspectStage = "surveying" | "surveyed" | "permitting" | "permitted" | "denied" | "drilling" | "done" | "failed";
export interface Prospect {
  stage: ProspectStage;
  /** 目前階段的完成日（surveying／permitting／drilling） */
  until?: number;
  /** 探勘過 */
  surveyed?: boolean;
  /** 駁回後多久才能再申請 */
  retryAt?: number;
  use?: "own" | "sell";
  /** 掘削成功後的結果 */
  result?: { kind: SpringKind; flow: number; temp: number };
}
/** 外售的源泉 */
export interface Well {
  site: SiteId;
  kind: SpringKind;
  flow: number;
  temp: number;
}

export const PROSPECTS_PER_SITE = 3;
export const MAX_WELLS = 3;
export const SURVEY_COST = vScale(1_500_000);
export const SURVEY_DAYS = 7;
export const PERMIT_COST = vScale(2_000_000);
export const PERMIT_DAYS = 14;
export const PERMIT_RETRY_DAYS = 30;
export const DRILL_DAYS = 21;
export const DRILL_BASE = vScale(6_000_000);
export const DRILL_PER_M = vScale(6_000);
export const WELL_RATE = 60;

export const prospectKey = (site: SiteId, i: number): string => `${site}:${i}`;
export function parseProspectKey(key: string): { site: SiteId; i: number } | null {
  const [site, n] = key.split(":");
  const i = Number(n);
  if (!site || !(site in SITES) || !Number.isInteger(i) || i < 0 || i >= PROSPECTS_PER_SITE) return null;
  return { site: site as SiteId, i };
}

const hash = (a: number, b: number): number => {
  let x = (a ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (b >>> 0), 0x85ebca6b) >>> 0;
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
};
const siteNo = (site: SiteId): number => SITE_IDS.indexOf(site) + 1;
export const unit = (a: number, b: number): number => hash(a, b) / 4294967296;

/** 候補點的真實地質（玩家看不到，探勘後才看到近似值）；與世界種子無關，全服同一張地質圖 */
export interface Geology {
  temp: number;
  flow: number;
  kind: SpringKind;
  depth: number;
  /** 地圖上的位置（溫泉地附近的偏移） */
  lon: number;
  lat: number;
}
const HOT: Partial<Record<SiteId, number>> = { kusatsu: 12, beppu: 10, noboribetsu: 8, hakone: 6 };
const RICH: Partial<Record<SiteId, number>> = { beppu: 40, kusatsu: 25, noboribetsu: 15 };
export function geologyOf(site: SiteId, i: number): Geology {
  const n = siteNo(site) * 17 + i;
  const g = SITE_GEO[site];
  const kinds = SITE_SPRINGS[site];
  const ang = unit(n, 1) * Math.PI * 2;
  const r = 0.08 + unit(n, 2) * 0.16;
  return {
    temp: Math.round(38 + unit(n, 3) * 40 + (HOT[site] ?? 0)),
    flow: Math.round(80 + unit(n, 4) * 170 + (RICH[site] ?? 0)),
    kind: kinds[hash(n, 5) % kinds.length]!,
    depth: Math.round(500 + unit(n, 6) * 1000),
    lon: g.lon + Math.cos(ang) * r,
    lat: g.lat + Math.sin(ang) * r * 0.8,
  };
}

export const surveyCost = (site: SiteId, home?: string): number => Math.round(SURVEY_COST * (1 + 0.15 * siteDist(site, home)));
export const drillCost = (site: SiteId, i: number): number => Math.round((DRILL_BASE + geologyOf(site, i).depth * DRILL_PER_M) * SITES[site].buildK);

/** 探勘後看得到的近似值（溫度 ±8、湧出量 ±30%，用固定雜湊，重看同一個結果） */
export function surveyView(site: SiteId, i: number): { kind: SpringKind; temp: [number, number]; flow: [number, number]; depth: number } {
  const g = geologyOf(site, i);
  const n = siteNo(site) * 17 + i;
  const dT = Math.round((unit(n, 7) - 0.5) * 8);
  const dF = (unit(n, 8) - 0.5) * 0.3;
  return { kind: g.kind, temp: [g.temp + dT - 8, g.temp + dT + 8], flow: [Math.round(g.flow * (1 + dF) * 0.7), Math.round(g.flow * (1 + dF) * 1.3)], depth: g.depth };
}

export function permitChance(neighbors: number, compliance: number): number {
  return Math.min(0.95, Math.max(0.2, 0.85 - 0.08 * neighbors + (compliance >= 80 ? 0.05 : 0)));
}
const DRILL_BONUS: Partial<Record<SiteId, number>> = { beppu: 0.1, kusatsu: 0.05 };
export function drillChance(site: SiteId, surveyed: boolean, neighbors: number): number {
  return Math.min(0.9, Math.max(0.15, 0.5 + (surveyed ? 0.25 : 0) + (DRILL_BONUS[site] ?? 0) - 0.08 * neighbors));
}

/** 掘削成功後的實際湧出：溫度 ±（探勘 3／未探勘 15）、湧出量 ×0.7–1.3 */
export function drillResult(site: SiteId, i: number, surveyed: boolean, roll: number, roll2: number): { kind: SpringKind; flow: number; temp: number } {
  const g = geologyOf(site, i);
  const spread = surveyed ? 3 : 15;
  return { kind: g.kind, temp: Math.round(g.temp + (roll - 0.5) * 2 * spread), flow: Math.round(g.flow * (0.7 + 0.6 * roll2)) };
}

/** 外售的源泉每日收入 */
export const wellIncome = (w: Well): number => Math.round(w.flow * WELL_RATE * Math.min(1.2, Math.max(0.6, 0.6 + (w.temp - 35) / 50)));

export const SITE_ENTRY_COST = (site: SiteId, home?: string): number => Math.round(TUNE.VENTURE_COST * TUNE.ENTRY_COST * siteDist(site, home));

/** 各溫泉地的同地區競爭旅館（登記簿 id；公開行情與選址卡片用） */
export const SITE_RIVALS: Record<SiteId, string[]> = {
  arima: ["co:hiiragitei", "co:rokko_miharashi", "co:ginsen_shiori", "co:momiji_arima"],
  kinosaki: ["co:yanagiyu", "co:kawabatatei", "co:tajima_kani"],
  shirahama: ["co:shiosai", "co:shirasuna", "co:misaki_tomoshibi"],
  hakone: ["co:takimi", "co:kiri_no_hi", "co:sugi_no_sato", "co:momiji_hakone"],
  kusatsu: ["co:shirane_yumori", "co:yukige", "co:momiji_kusatsu"],
  beppu: ["co:onizan", "co:yukemuri", "co:momiji_beppu"],
  gero: ["co:seiryu_so", "co:yuragi"],
  kinugawa: ["co:tsuru_no_yu", "co:danran"],
  yufuin: ["co:komorebi", "co:komichi_iroha"],
  noboribetsu: ["co:yunosawa", "co:kumazasa"],
};
