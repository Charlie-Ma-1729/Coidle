// 電力深度事業：全日本電網（電力管內十區的供需、連系線與 50／60Hz 周波數變換、距離分級與進入成本）。
// 純函式、決定性、**不需要世界鹽**（各管內的供需是公開資訊，client 與 server 算出同一個結果）。設計見 docs/venture-energy.md §J。
// 注意：和 energyPrice／energyCore 一樣，這個檔案依賴 ventureSpecs（間接），不能被 deep/index.ts 的靜態 import 鏈碰到。
import { vScale } from "../economy";
import { calendarDay } from "../calendar";
import { GEO_PREF_BY_ID, GEO_POWER_BY_ID, POWER_AREA_IDS, type PowerAreaId, type PrefId } from "../geo/prefectures";
import { dayWeather } from "../weather";
import { homeTier, isLegacyHome } from "../site/home";
import { SITE_BY_ID, type SiteDef } from "./energyPool";
import { extremeOf, u01 } from "./energyPrice";

// ───────── 場址的所在地與距離分級 ─────────
/** 既有場址的所在縣（docs/venture-energy.md §J）；新增的擴張場址直接寫在 SiteDef.pref */
const SITE_PREF: Record<string, PrefId> = {
  s_koga: "wakayama", s_himawari: "wakayama", s_shiomi: "wakayama", s_offshore: "wakayama",
  s_kitashio: "osaka", s_konan: "osaka", s_asahi: "osaka",
  s_aonami: "hyogo", s_kirigamine: "hyogo",
  s_satoyama: "kyoto", s_yunohana: "kyoto", s_kazami: "kyoto", s_yukidoke: "kyoto",
  s_aomizu: "nara", s_sugi: "nara",
  s_jigoku: "miyagi",
};
/** 場址的地圖位置（經度、緯度）：場址名稱虛構，但位置落在符合地形的真實地區（海岸、山地、河谷、港灣、地熱帶…）。沒登錄的場址退回縣廳附近 */
const SITE_GEO: Record<string, [lon: number, lat: number]> = {
  s_koga: [135.2, 34.18], s_himawari: [135.36, 34.27], s_shiomi: [135.08, 33.89], s_offshore: [134.95, 33.72],
  s_kitashio: [135.43, 34.65], s_konan: [135.45, 34.57], s_asahi: [135.5, 34.7],
  s_aonami: [134.92, 34.88], s_kirigamine: [134.78, 35.32],
  s_satoyama: [135.55, 35.05], s_yunohana: [135.4, 35.3], s_kazami: [135.78, 35.3], s_yukidoke: [135.6, 35.2],
  s_aomizu: [135.85, 34.45], s_sugi: [135.85, 34.35],
  s_jigoku: [140.73, 38.8],
  s_tomakomai: [141.7, 42.65], s_aomori: [140.44, 40.81], s_niigata: [138.88, 37.08], s_shizuoka: [137.78, 34.7],
  s_oita: [131.2, 33.12], s_miyazaki: [131.62, 32.42],
  s_chiba_roof: [140.15, 35.62], s_chiba_field: [140.2, 35.3], s_ibaraki: [140.65, 35.95], s_aichi_roof: [136.93, 35.05],
  s_fukuoka_field: [130.52, 33.48], s_hiroshima_field: [132.7, 34.3],
};
export const siteGeoOf = (def: SiteDef): { lon: number; lat: number } => {
  const g = SITE_GEO[def.id];
  if (g) return { lon: g[0], lat: g[1] };
  const p = GEO_PREF_BY_ID[prefOfSite(def)];
  return { lon: p.lon, lat: p.lat };
};
export const prefOfSite = (def: SiteDef): PrefId => ((def.pref as PrefId | undefined) ?? SITE_PREF[def.id] ?? "osaka");
export const areaOfPref = (p: PrefId): PowerAreaId => GEO_PREF_BY_ID[p].power;
export const areaOfSite = (def: SiteDef): PowerAreaId => areaOfPref(prefOfSite(def));

export const KANSAI_FIVE: readonly PrefId[] = ["osaka", "hyogo", "kyoto", "nara", "wakayama"];
/** 距離分級（以大阪府總部為原點）：0 近畿五府縣、1 中部中國四國北陸與近畿其他、2 關東九州東北南部、3 東北北部北海道沖繩 */
export function distTier(p: PrefId, home?: string): 0 | 1 | 2 | 3 {
  // 起步區在近畿以外（商場位置，2026-12）：用縣中心的實際距離分級
  if (home && !isLegacyHome(home as PrefId)) return homeTier(home as PrefId, p);
  if ((KANSAI_FIVE as readonly string[]).includes(p)) return 0;
  const a = areaOfPref(p);
  if (["shizuoka", "nagano", "yamanashi", "niigata"].includes(p)) return 1; // 中部（縣的地理位置，不是電力管內）
  if (a === "hokkaido" || a === "okinawa" || p === "aomori" || p === "akita" || p === "iwate") return 3;
  if (a === "tokyo" || a === "kyushu" || a === "tohoku") return 2;
  return 1;
}
export interface TierRule {
  /** 土地、許可、併網工事的進入成本倍率 */
  cost: number;
  /** 許可工期加成（天） */
  days: number;
  /** 日常運維加成 */
  opex: number;
  /** 需要的認證階級 */
  rank: number;
}
export const TIER_RULES: TierRule[] = [
  { cost: 1, days: 0, opex: 0, rank: 0 },
  { cost: 1.25, days: 6, opex: 0.04, rank: 2 },
  { cost: 1.5, days: 12, opex: 0.08, rank: 3 },
  { cost: 1.8, days: 20, opex: 0.12, rank: 4 },
];
/** 第一次在某個縣（近畿五府縣以外）開場址要付的進入費 */
export const ENTRY_FEE = vScale(1_500_000);
export const entryFeeOf = (p: PrefId, home?: string): number => {
  const t = distTier(p, home);
  return t === 0 ? 0 : Math.round(TIER_RULES[t]!.cost * ENTRY_FEE);
};

// ───────── 電力管內的供需 ─────────
/** 各管內的平常需求（相對值）與結構性供給餘裕（正＝電源過剩）、對酷暑與寒流的敏感度 */
const AREA: Record<PowerAreaId, { d0: number; surplus: number; heat: number; solar: number }> = {
  hokkaido: { d0: 5, surplus: 0.05, heat: 0.2, solar: 0.05 },
  tohoku: { d0: 14, surplus: 0.02, heat: 0.5, solar: 0.08 },
  tokyo: { d0: 50, surplus: -0.11, heat: 1.0, solar: 0.06 },
  chubu: { d0: 25, surplus: -0.01, heat: 0.9, solar: 0.07 },
  hokuriku: { d0: 5, surplus: 0.04, heat: 0.7, solar: 0.05 },
  kansai: { d0: 28, surplus: -0.03, heat: 0.95, solar: 0.07 },
  chugoku: { d0: 10, surplus: 0.01, heat: 0.8, solar: 0.09 },
  shikoku: { d0: 5, surplus: 0.02, heat: 0.8, solar: 0.09 },
  kyushu: { d0: 15, surplus: 0.1, heat: 0.9, solar: 0.14 },
  okinawa: { d0: 1.5, surplus: -0.06, heat: 0.6, solar: 0.05 },
};
export { POWER_AREA_IDS };
export type { PowerAreaId };

export type GridAlertKind = "typhoon" | "trip" | "peak";
export interface GridAlert {
  area: PowerAreaId;
  kind: GridAlertKind;
  text: string;
}
export interface AreaState {
  id: PowerAreaId;
  hz: 50 | 60;
  demand: number;
  supply: number;
  /** (需求−供給)÷供給，約 −0.3～+0.3；正＝缺電 */
  gap: number;
  /** 區域電價修正（±8%，全區域需求加權平均 = 1） */
  priceK: number;
}
export interface GridDay {
  day: number;
  areas: Record<PowerAreaId, AreaState>;
  alerts: GridAlert[];
}

const COASTAL: PowerAreaId[] = ["kyushu", "shikoku", "kansai", "chubu", "tokyo", "chugoku"];
const PRICE_SWING = 0.5;
const PRICE_CAP = 0.08;

/** 一天的全日本供需：天氣（酷暑寒流、晴天太陽能）、假日、颱風、機組跳機都會改變各管內的缺口 */
export function gridDay(day: number): GridDay {
  const ext = extremeOf(day);
  const dw = dayWeather(day);
  const off = calendarDay(day).offDay ? 1 : 0;
  const clear = dw.kind === "clear" ? 1 : dw.kind === "cloudy" ? 0.5 : 0.15;
  const alerts: GridAlert[] = [];
  const ty = dw.typhoon !== undefined ? COASTAL[Math.floor(u01(day, 0x7a, 1) * COASTAL.length)]! : undefined;
  if (ty) alerts.push({ area: ty, kind: "typhoon", text: `颱風接近${GEO_POWER_BY_ID[ty]!.zh}，火力與送電設備受損，供給下降` });
  const areas = {} as Record<PowerAreaId, AreaState>;
  for (const id of POWER_AREA_IDS) {
    const a = AREA[id];
    const noise = (u01(day, id.length * 977 + id.charCodeAt(0), 0xa1) - 0.5) * 0.06;
    const demand = a.d0 * (1 + 0.32 * ext * a.heat - 0.08 * off + noise);
    let supply = a.d0 * (1 + a.surplus) * (1 + a.solar * clear * 1.2 - a.solar * 0.5);
    if (ty === id) supply *= 0.88;
    if (u01(day, id.charCodeAt(1) * 131 + id.length, 0xb2) < 0.03) {
      supply *= 0.82;
      alerts.push({ area: id, kind: "trip", text: `${GEO_POWER_BY_ID[id]!.zh}大型機組跳機，供給下降兩成` });
    }
    if (ext * a.heat > 0.55) alerts.push({ area: id, kind: "peak", text: `${GEO_POWER_BY_ID[id]!.zh}冷暖氣需求尖峰` });
    const gap = Math.max(-0.3, Math.min(0.3, (demand - supply) / supply));
    areas[id] = { id, hz: GEO_POWER_BY_ID[id]!.hz, demand, supply, gap, priceK: 1 + Math.max(-PRICE_CAP, Math.min(PRICE_CAP, PRICE_SWING * gap)) };
  }
  // 需求加權平均 = 1（區域電價修正不改全服的日均基準）
  let w = 0;
  let sum = 0;
  for (const id of POWER_AREA_IDS) {
    w += areas[id].demand;
    sum += areas[id].demand * areas[id].priceK;
  }
  const norm = sum / w;
  for (const id of POWER_AREA_IDS) areas[id].priceK = Math.max(1 - PRICE_CAP, Math.min(1 + PRICE_CAP, areas[id].priceK / norm));
  return { day, areas, alerts };
}

// ───────── 連系線 ─────────
export interface Interconnect {
  id: string;
  a: PowerAreaId;
  b: PowerAreaId;
  /** 容量（度／小時，各事業共用的上限） */
  cap: number;
  /** 周波數變換站（50↔60Hz）：容量小、損耗大 */
  fc?: boolean;
}
export const LINKS: Interconnect[] = [
  { id: "hokkaido-tohoku", a: "hokkaido", b: "tohoku", cap: 3000 },
  { id: "tohoku-tokyo", a: "tohoku", b: "tokyo", cap: 6000 },
  { id: "tokyo-chubu", a: "tokyo", b: "chubu", cap: 1200, fc: true },
  { id: "chubu-hokuriku", a: "chubu", b: "hokuriku", cap: 4000 },
  { id: "chubu-kansai", a: "chubu", b: "kansai", cap: 6000 },
  { id: "hokuriku-kansai", a: "hokuriku", b: "kansai", cap: 4000 },
  { id: "kansai-chugoku", a: "kansai", b: "chugoku", cap: 5000 },
  { id: "kansai-shikoku", a: "kansai", b: "shikoku", cap: 3000 },
  { id: "chugoku-shikoku", a: "chugoku", b: "shikoku", cap: 2500 },
  { id: "chugoku-kyushu", a: "chugoku", b: "kyushu", cap: 3000 },
];
export const WHEEL_FEE = 0.2;
export const FC_FEE = 0.5;
/** 同一事業冷卻：改送電對象的間隔（天），避免每天挑最貴的區域 */
export const DEST_COOLDOWN = 30;

/** 從 a 到 b 的最短連系線路徑（沒有路回傳 null；同區回傳空陣列） */
export function pathBetween(a: PowerAreaId, b: PowerAreaId): Interconnect[] | null {
  if (a === b) return [];
  const prev = new Map<PowerAreaId, { from: PowerAreaId; link: Interconnect }>();
  const seen = new Set<PowerAreaId>([a]);
  const q: PowerAreaId[] = [a];
  while (q.length > 0) {
    const cur = q.shift()!;
    for (const l of LINKS) {
      const nxt = l.a === cur ? l.b : l.b === cur ? l.a : null;
      if (!nxt || seen.has(nxt)) continue;
      seen.add(nxt);
      prev.set(nxt, { from: cur, link: l });
      if (nxt === b) {
        const out: Interconnect[] = [];
        let c: PowerAreaId = b;
        while (c !== a) {
          const p = prev.get(c)!;
          out.unshift(p.link);
          c = p.from;
        }
        return out;
      }
      q.push(nxt);
    }
  }
  return null;
}

/** 輸送費用（每度）：每段 ¥0.2，跨周波數變換站再加 ¥0.5 */
export const wheelingFee = (path: Interconnect[]): number => path.reduce((p, l) => p + WHEEL_FEE + (l.fc ? FC_FEE : 0), 0);

/**
 * 送電到另一個管內的當日調整：回傳送達比例（受連系線剩餘容量限制）、對收入的調整額與費用。
 * used 是這一天已被占用的連系線容量（呼叫端共用同一張表，依場址順序先到先得）。
 */
export function deliverAdjust(origin: PowerAreaId, dest: PowerAreaId, g: GridDay, peakOut: number, marketRev: number, marketKwh: number, used: Map<string, number>): { frac: number; delta: number; fee: number } {
  const path = pathBetween(origin, dest);
  if (!path || path.length === 0 || peakOut <= 0 || marketKwh <= 0) return { frac: 0, delta: 0, fee: 0 };
  let frac = 1;
  for (const l of path) frac = Math.min(frac, Math.max(0, l.cap - (used.get(l.id) ?? 0)) / peakOut);
  if (frac <= 0) return { frac: 0, delta: 0, fee: 0 };
  for (const l of path) used.set(l.id, (used.get(l.id) ?? 0) + peakOut * frac);
  const ko = g.areas[origin].priceK;
  const kd = g.areas[dest].priceK;
  const fee = wheelingFee(path) * marketKwh * frac;
  return { frac, delta: marketRev * frac * (kd / ko - 1) - fee, fee };
}

export { SITE_BY_ID };
