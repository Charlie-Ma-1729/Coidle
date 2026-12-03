// 廣告事業的人員、套餐、受眾、公益檔與年度廣告獎（純資料與小公式；不得 import ventureKit／*Sim）。
import { vScale } from "../economy";
import type { AdsPlacementId } from "./adsData";

export type AdRole = "sales" | "creative" | "legal" | "ops";
export const AD_ROLES: { id: AdRole; icon: string; name: string; desc: string }[] = [
  { id: "sales", icon: "🤝", name: "業務", desc: "每人讓候選案更常上門" },
  { id: "creative", icon: "🎨", name: "創意", desc: "素材品質 +、疲勞累積 −10%" },
  { id: "legal", icon: "⚖️", name: "法務", desc: "違規出事機率 −20%" },
  { id: "ops", icon: "🔧", name: "維運", desc: "版位運轉成本 −8%、看板被駭較少" },
];
/** 每人每日薪資 */
export const AD_SALARY = vScale(6_000);
/** M4 前每職最多 1 人，之後 3 人 */
export const staffMax = (stage: number): number => (stage >= 4 ? 3 : 1);

export interface AdBundle {
  id: string;
  name: string;
  icon: string;
  kinds: AdsPlacementId[];
  /** 限定時段（遮罩）；沒填＝不限 */
  mask?: number;
}
export const BUNDLES: AdBundle[] = [
  { id: "launch", name: "新品上市包", icon: "🚀", kinds: ["entrance", "atrium", "elevator"] },
  { id: "oldtown", name: "老街復古包", icon: "🏮", kinds: ["arcade", "foodcourt", "directory"] },
  { id: "family", name: "親子週末包", icon: "👨‍👩‍👧", kinds: ["parking", "escalator", "foodcourt", "kiosk"] },
  { id: "lunch", name: "上班族午休包", icon: "🥪", kinds: ["escalator", "elevator", "foodcourt"], mask: 2 },
  { id: "tourist", name: "觀光客導覽包", icon: "🗺️", kinds: ["kiosk", "directory", "arcade"] },
  { id: "date", name: "夜間約會包", icon: "🌙", kinds: ["atrium", "entrance"], mask: 4 },
  { id: "roadblock", name: "全館霸屏包", icon: "🧱", kinds: ["screens", "escalator", "elevator", "foodcourt", "directory"], mask: 4 },
  { id: "qr", name: "QR 導客包", icon: "📱", kinds: ["kiosk", "foodcourt"] },
];
export const BUNDLE_BY_ID: Record<string, AdBundle> = Object.fromEntries(BUNDLES.map((b) => [b.id, b]));
/** 套餐成立：檔費與上限 ×1.08、滿意度 +4 */
export const BUNDLE_PRICE = 1.08;
export const BUNDLE_SAT = 4;
export const bundleFits = (b: AdBundle, alloc: Partial<Record<string, number>>, mask: number): boolean => b.kinds.every((k) => (alloc[k] ?? 0) > 0) && (b.mask === undefined || mask === b.mask);

export interface AdAudience {
  id: string;
  name: string;
  personas: string[];
}
export const AUDIENCES: AdAudience[] = [
  { id: "tourist", name: "觀光客", personas: ["tourist"] },
  { id: "local", name: "在地客", personas: ["local"] },
  { id: "commuter", name: "通勤族", personas: ["commuter"] },
  { id: "family", name: "家庭", personas: ["family"] },
  { id: "student", name: "學生", personas: ["student"] },
  { id: "couple", name: "情侶", personas: ["couple"] },
  { id: "weekend", name: "親子週末", personas: ["family", "local"] },
  { id: "night", name: "夜間約會", personas: ["couple"] },
  { id: "lunch", name: "通勤午休", personas: ["commuter", "student"] },
  { id: "inbound", name: "訪日觀光客", personas: ["tourist", "couple"] },
];
export const AUDIENCE_BY_ID: Record<string, AdAudience> = Object.fromEntries(AUDIENCES.map((a) => [a.id, a]));
/** 受眾定向對滿意度的加減：廣告主不要這群人 −6；要的話看當天這群人的占比（0.5–1.5 夾限） */
export function audienceSat(aud: AdAudience, wanted: string[], groups: Record<string, number>, boost: number): number {
  if (!aud.personas.some((p) => wanted.includes(p))) return -6;
  const total = Object.values(groups).reduce((t, n) => t + n, 0);
  if (total <= 0) return 0;
  const share = aud.personas.reduce((t, p) => t + (groups[p] ?? 0), 0) / total;
  const fit = Math.min(1.5, Math.max(0.5, share / (aud.personas.length / 6)));
  return (fit - 1) * 16 * boost;
}

export const PSA_MAX = 5;
/** 公益檔每面每天：口碑 +、媒體分 + */
export const PSA_REP = 0.04;
export const PSA_SCORE = 1;

export const AWARD = { everyDays: 365, stage: 3, rep: 60, csat: 70, giveRep: 5, giveScore: 100 };

// ───────── 地區市場（近畿以外；簡化：各地區是自己的拱廊／街頭看板網，不接合約） ─────────
export interface AdRegion {
  id: string;
  name: string;
  /** 距離指數（大阪＝0）、路人流與 CPM 相對近畿 */
  d: number;
  flow: number;
  cpm: number;
}
export const AD_REGIONS: AdRegion[] = [
  { id: "chubu", name: "中部", d: 1, flow: 0.9, cpm: 1.0 },
  { id: "chugoku_shikoku", name: "中國・四國", d: 1.5, flow: 0.5, cpm: 0.85 },
  { id: "kanto", name: "關東", d: 2, flow: 2.0, cpm: 1.3 },
  { id: "kyushu", name: "九州", d: 2.5, flow: 0.7, cpm: 0.9 },
  { id: "tohoku", name: "東北", d: 3, flow: 0.5, cpm: 0.8 },
  { id: "hokkaido", name: "北海道", d: 3.5, flow: 0.45, cpm: 0.8 },
];
export const AD_REGION_BY_ID: Record<string, AdRegion> = Object.fromEntries(AD_REGIONS.map((r) => [r.id, r]));
export const REGION_STAGE = 5;
export const REGION_MAX_BOARDS = 6;
export const regionEntry = (r: AdRegion): number => vScale(Math.round(1_500_000 * (1 + 1.2 * r.d)));
export const regionRent = (r: AdRegion): number => vScale(Math.round(12_000 * r.flow * (1 + 0.2 * r.d)));
export const regionRemote = (r: AdRegion): number => vScale(Math.round(3_000 * r.d));
/** 填充率：知名度越高越滿；低於 30 時距離越遠越吃虧 */
export const regionFill = (r: AdRegion, fame: number): number => (0.35 + (0.55 * fame) / 100) * (fame < 30 ? 1 - 0.1 * r.d : 1);
export const REGION_FAME_PER_DAY = 0.6;
/** 地區市場收入係數：沒有它關東 52 天就回本；乘上後關東約 150 天、中部約 550 天、偏遠地區幾乎打平 */
export const REGION_REV = 0.4;
