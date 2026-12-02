// 階段 7.5：選站前給玩家看的「這站的影響」摘要。純函式，全部沿用 site／zones／supplyRegion／ventureLink 的規則，不另設數字。
import { PERSONAS } from "../data";
import { SITE, siteLandPrice, siteMix, siteMonthlyRent, siteRentScale, siteTraffic } from "./site";
import { stationById, STATION_TYPE_NAME, type Station } from "./stations";
import { SUPPLIER_ZONE, supplyReach } from "./supplyRegion";
import { siteVentureMult } from "./ventureLink";
import { SITE_ZONES, ZONE_OF_PREF } from "./zones";

export type RiskLevel = "低" | "中" | "高";
const lvl = (v: number): RiskLevel => (v >= 0.8 ? "高" : v >= 0.5 ? "中" : "低");

export interface SiteProfile {
  /** 客流總量相對全服平均（1＝平均） */
  traffic: number;
  /** 各等級商場的月租估計（遊戲日 day 的地價；crowd 為同站已有商場數） */
  rent: { level: number; monthly: number }[];
  /** 買下這塊地的價格（不動產事業） */
  landPrice: number;
  /** 客群組成相對全國：>1.15 偏多、<0.85 偏少 */
  mixUp: { name: string; x: number }[];
  mixDown: { name: string; x: number }[];
  /** 氣候與天氣 */
  climate: string[];
  /** 災害風險 */
  quake: RiskLevel;
  tsunami: RiskLevel | "無";
  snow: boolean;
  typhoon: RiskLevel;
  /** 觀光高峰月份 */
  peakMonths: number[];
  /** 進貨：所有供應商平均加價（%）、到貨天數增加（%） */
  supplyPricePct: number;
  supplyLeadPct: number;
  /** 集團事業的所在站係數（全年平均，1＝全服平均） */
  ventures: { kind: string; name: string; x: number }[];
  /** 一句話的特色摘要 */
  headline: string;
}

const VENTURE_NAME: Record<string, string> = { hotel: "旅館", rail: "私鐵", ads: "廣告", estate: "不動產", talent: "藝人", energy: "能源" };

let supplyCache: Map<string, { p: number; l: number }> | undefined;
function supplyAvg(st: Station): { p: number; l: number } {
  supplyCache ??= new Map();
  const hit = supplyCache.get(st.id);
  if (hit) return hit;
  const ids = Object.keys(SUPPLIER_ZONE);
  let p = 0;
  let l = 0;
  for (const id of ids) {
    const r = supplyReach({ station: st.id }, id);
    p += r.price - 1;
    l += r.lead - 1;
  }
  const out = { p: p / ids.length, l: l / ids.length };
  supplyCache.set(st.id, out);
  return out;
}

export function siteProfile(stationId: string, day = 1, crowd = 0): SiteProfile | null {
  const st = stationById(stationId);
  if (!st) return null;
  const zone = ZONE_OF_PREF[st.pref];
  const z = zone ? SITE_ZONES[zone] : undefined;
  const mix = siteMix(st);
  const up: SiteProfile["mixUp"] = [];
  const down: SiteProfile["mixDown"] = [];
  for (const p of PERSONAS) {
    const x = mix[p.id];
    if (x >= 1.15) up.push({ name: p.name, x });
    else if (x <= 0.85) down.push({ name: p.name, x });
  }
  up.sort((a, b) => b.x - a.x);
  down.sort((a, b) => a.x - b.x);
  const climate: string[] = [];
  if (z) {
    const t = z.tempOffset;
    climate.push(t <= -4 ? "氣候偏寒（冷飲、戶外客少）" : t <= -1 ? "氣候偏涼" : t >= 2.5 ? "氣候炎熱（冷飲與避暑需求高）" : t >= 1 ? "氣候偏暖" : "氣候與全國平均相近");
    if (z.snowMonths.length) climate.push(`${z.snowMonths[0]}–${z.snowMonths[z.snowMonths.length - 1]} 月會下雪，可能大雪停駛`);
    if (z.rainy === 0) climate.push("沒有梅雨");
    else if (z.rainy > 1) climate.push("梅雨又早又長");
    else if (z.rainy < 1) climate.push("梅雨較輕");
    if (z.typhoon >= 1.2) climate.push("颱風常客");
    else if (z.typhoon <= 0.4) climate.push("很少遇到颱風");
  }
  const tsun = st.coastal ? lvl(z?.tsunami ?? 0) : "無";
  const sup = supplyAvg(st);
  const ventures = Object.keys(VENTURE_NAME).map((kind) => {
    let s = 0;
    for (let m = 1; m <= 12; m++) s += siteVentureMult(kind, { station: st.id }, m);
    return { kind, name: VENTURE_NAME[kind]!, x: s / 12 };
  });
  const traffic = siteTraffic(st);
  const bits: string[] = [];
  bits.push(`${STATION_TYPE_NAME[st.type]}站`);
  if (up[0]) bits.push(`${up[0].name}多`);
  bits.push(traffic >= 1.15 ? "人潮多" : traffic <= 0.85 ? "人潮少" : "人潮普通");
  return {
    traffic,
    rent: [1, 3, 5].map((level) => ({ level, monthly: siteMonthlyRent(siteRentScale(level), st, day, crowd) })),
    landPrice: siteLandPrice(st, day, crowd),
    mixUp: up,
    mixDown: down,
    climate,
    quake: lvl(z?.quake ?? 0),
    tsunami: tsun,
    snow: !!z?.snowMonths.length,
    typhoon: lvl(Math.min(1, (z?.typhoon ?? 0) / 1.5)),
    peakMonths: z?.peakMonths ?? [],
    supplyPricePct: Math.round(sup.p * 1000) / 10,
    supplyLeadPct: Math.round(sup.l * 100),
    ventures,
    headline: bits.join("・"),
  };
}

/** 選站後要告訴玩家的後果（首次選站／搬遷確認文字共用） */
export const SITE_PICK_NOTES: string[] = [
  `每月 1 日開立上個月的地租帳單（依商場等級、站的規模與同站商場數；集團的不動產事業可買下土地免租）。`,
  `搬遷要付一筆費用（商場估值 ${Math.round(SITE.move.valuePct * 100)}% 或近 ${SITE.move.profitDays} 日利潤取大者），停業 ${SITE.move.closedDays} 遊戲日、口碑減半、觀光熱度歸零，${SITE.move.cooldownDays} 遊戲日內不能再搬。`,
  `位置決定客群組成、氣候與災害風險、供應商距離，以及集團事業（旅館／私鐵／廣告／能源等）的營收係數。`,
];
