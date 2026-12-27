// 飯店溫泉・第一期資料（見 docs/venture-hotel.md）。純資料與型別，沒有邏輯；所有數字都是暫定值（`// 暫定`），用 server/src/bots/hotelsweep.ts 掃描調整。
// 狀態放在 `GState.deep.hotel`（可選欄位、不遷移）：沒有這份狀態的舊飯店照舊走 spec.day。

import type { Prospect, Well } from "./hotelGeo";
import type { BathId, BathOps, KitchenState, Lic, SpringState, StaffMap } from "./hotelSpa";
import { vScale, ventureCapexMult } from "../economy";
import { GEO_PREFECTURES, type PrefId } from "../geo/prefectures";
import { homeDistIndex, isLegacyHome } from "../site/home";

export type SiteId = "arima" | "kinosaki" | "shirahama" | "hakone" | "kusatsu" | "beppu" | "gero" | "kinugawa" | "yufuin" | "noboribetsu";
export type RoomId = "single" | "twin" | "tatami" | "wayo" | "bathview" | "open_air" | "hanare" | "suite";
export type SegId = "biz" | "couple" | "family" | "senior" | "group" | "women" | "inbound";
export type ChannelId = "direct" | "ota" | "agent" | "corp";
export type MealId = "none" | "bkfst" | "dinner" | "kaiseki" | "grand";
export type RateMode = "fixed" | "season" | "demand";
export type CancelPolicy = "flex" | "std" | "strict";
export type ShiftLevel = "slim" | "std" | "full";

export interface SiteDef {
  id: SiteId;
  name: string;
  /** 府縣（入札資格、第五期之後用） */
  pref: string;
  /** 距總部的距離指數（0–3）：起步區 0–0.5 */
  dist: number;
  home: boolean;
  /** 參考價係數（同地區行情） */
  priceCoef: number;
  /** 建設費係數 */
  buildK: number;
  /** 客房上限（地形限制） */
  roomMax: number;
  /** 客群權重（沒列＝8），正規化後成為客群倍率 */
  mix: Partial<Record<SegId, number>>;
  /** 月份偏好（旺季／淡季，疊在全國旅遊季上） */
  bias: Partial<Record<number, number>>;
  /** 需求規模係數（平衡用：小鎮量大價低、都會近郊價高量少） */
  vol: number;
  blurb: string;
}

export const SITES: Record<SiteId, SiteDef> = {
  arima: { id: "arima", vol: 0.97, name: "有馬", pref: "兵庫縣", dist: 0, home: true, priceCoef: 1.08, buildK: 1.15, roomMax: 48, mix: { women: 25, couple: 25, biz: 10 }, bias: { 11: 1.1, 12: 1.05 }, blurb: "金泉・銀泉的老舖溫泉街，近關西都會，女子旅與情侶多（起步區）" },
  kinosaki: { id: "kinosaki", vol: 1, name: "城崎", pref: "兵庫縣", dist: 0.5, home: true, priceCoef: 1, buildK: 1, roomMax: 44, mix: { couple: 25, women: 25, senior: 20, inbound: 10 }, bias: { 11: 1.35, 12: 1.3, 1: 1.2, 2: 1.1, 7: 0.85, 8: 0.9 }, blurb: "外湯巡遊的溫泉街，冬季蟹料理是主場、夏季偏淡（起步區）" },
  shirahama: { id: "shirahama", vol: 1.04, name: "白濱", pref: "和歌山縣", dist: 0.5, home: true, priceCoef: 0.98, buildK: 0.95, roomMax: 64, mix: { family: 30, couple: 20, group: 15, inbound: 15 }, bias: { 7: 1.3, 8: 1.4, 12: 0.8, 1: 0.75, 2: 0.8 }, blurb: "海水浴場與海景露天風呂，夏旺冬淡、颱風敏感（起步區）" },
  hakone: { id: "hakone", vol: 0.96, name: "箱根", pref: "神奈川縣", dist: 1.5, home: false, priceCoef: 1.1, buildK: 1.2, roomMax: 56, mix: { biz: 15, couple: 22, family: 18, inbound: 20 }, bias: { 11: 1.1, 5: 1.05 }, blurb: "近都會、交通方便，平穩，紅葉與連假旺" },
  kusatsu: { id: "kusatsu", vol: 1, name: "草津", pref: "群馬縣", dist: 2, home: false, priceCoef: 1, buildK: 1, roomMax: 80, mix: { senior: 25, couple: 20, family: 15 }, bias: { 12: 1.2, 1: 1.25, 2: 1.2, 7: 1.1 }, blurb: "強酸性泉與湯畑，冬季旺、夏季涼爽小旺" },
  beppu: { id: "beppu", vol: 1.12, name: "別府", pref: "大分縣", dist: 3, home: false, priceCoef: 0.92, buildK: 0.9, roomMax: 80, mix: { group: 25, family: 25, senior: 15 }, bias: { 3: 1.1, 10: 1.1 }, blurb: "多源泉、修學旅行，團客多、取消風險高" },
  gero: { id: "gero", vol: 1.06, name: "下呂", pref: "岐阜縣", dist: 1.5, home: false, priceCoef: 0.97, buildK: 0.95, roomMax: 80, mix: { women: 30, family: 20, senior: 20, inbound: 3 }, bias: {}, blurb: "美肌泉，週末型需求、訪日客少" },
  kinugawa: { id: "kinugawa", vol: 1.2, name: "鬼怒川", pref: "栃木縣", dist: 2, home: false, priceCoef: 0.88, buildK: 0.85, roomMax: 80, mix: { group: 35, senior: 25, family: 20 }, bias: {}, blurb: "團客型溫泉街，量大價低" },
  yufuin: { id: "yufuin", vol: 1.0, name: "由布院", pref: "大分縣", dist: 3, home: false, priceCoef: 1.12, buildK: 1.1, roomMax: 40, mix: { women: 35, couple: 25, inbound: 15 }, bias: {}, blurb: "田園小街，單價高但房少" },
  noboribetsu: { id: "noboribetsu", vol: 1.08, name: "登別", pref: "北海道", dist: 3, home: false, priceCoef: 1, buildK: 1.05, roomMax: 80, mix: { inbound: 28, family: 22, group: 18 }, bias: { 12: 1.15, 1: 1.2, 2: 1.2, 7: 0.9 }, blurb: "地獄谷與冬雪，訪日客多、交通斷絕風險高" },
};
export const SITE_IDS = Object.keys(SITES) as SiteId[];
export const HOME_SITES: SiteId[] = ["arima", "kinosaki", "shirahama"];

const PREF_ID_OF_ZH = new Map<string, PrefId>(GEO_PREFECTURES.map((p) => [p.zh, p.id as PrefId]));
/** 溫泉地與起步縣的距離指數（0–3）：近畿起步或沒有位置＝舊表（`SITES[id].dist`）；其他地方用縣中心的實際距離 */
export function siteDist(id: SiteId, home?: string): number {
  const d = SITES[id];
  const pid = PREF_ID_OF_ZH.get(d.pref);
  return isLegacyHome(home as PrefId | undefined) || !pid ? d.dist : homeDistIndex(home as PrefId, pid);
}
/** 是不是起步區的溫泉地（近、便宜、熟） */
export const siteIsHome = (id: SiteId, home?: string): boolean => (isLegacyHome(home as PrefId | undefined) ? SITES[id].home : siteDist(id, home) <= 0.5);
/** 起步時預設的溫泉地：離起步縣最近的（近畿＝舊的有馬／城崎／白濱） */
export const homeSiteList = (home?: string): SiteId[] => (isLegacyHome(home as PrefId | undefined) ? HOME_SITES : [...SITE_IDS].sort((a, b) => siteDist(a, home) - siteDist(b, home) || (a < b ? -1 : 1)));

export interface RoomDef {
  id: RoomId;
  name: string;
  /** 房價基準（間夜，不含餐） */
  base: number;
  cost: number;
  /** 品質等級 1–5（客房分數） */
  q: number;
  /** 哪一期才能蓋（P1 只開前四種；其餘要溫泉源泉／旅館格） */
  phase: number;
  hint: string;
}
export const ROOM_TYPES: Record<RoomId, RoomDef> = {
  single: { id: "single", name: "シングル（單人房）", base: vScale(9_500), cost: vScale(1_200_000), q: 2, phase: 1, hint: "商務客的主力" },
  twin: { id: "twin", name: "ツイン（雙床房）", base: vScale(13_500), cost: vScale(1_600_000), q: 2.5, phase: 1, hint: "什麼客人都收，最保險" },
  tatami: { id: "tatami", name: "和室 10 疊", base: vScale(17_000), cost: vScale(2_200_000), q: 3, phase: 1, hint: "家族、銀髮、團體偏愛" },
  wayo: { id: "wayo", name: "和洋室", base: vScale(21_000), cost: vScale(2_800_000), q: 3.5, phase: 1, hint: "情侶與女子旅的首選" },
  bathview: { id: "bathview", name: "展望檜風呂付客室", base: vScale(28_000), cost: vScale(4_000_000), q: 4, phase: 2, hint: "需要源泉（之後的版本）" },
  open_air: { id: "open_air", name: "露天風呂付客室", base: vScale(42_000), cost: vScale(6_000_000), q: 4.5, phase: 2, hint: "需要源泉（之後的版本）" },
  hanare: { id: "hanare", name: "離れ（獨棟）", base: vScale(68_000), cost: vScale(11_000_000), q: 5, phase: 3, hint: "需要旅館格（之後的版本）" },
  suite: { id: "suite", name: "貴賓室", base: vScale(110_000), cost: vScale(18_000_000), q: 5, phase: 3, hint: "需要旅館格（之後的版本）" },
};
const CAPEX = ventureCapexMult("hotel");
for (const x of Object.values(ROOM_TYPES)) x.cost *= CAPEX;
export const ROOM_IDS = Object.keys(ROOM_TYPES) as RoomId[];
/** 這一期開放的房型 */
export const PHASE = 2;
export const BUILDABLE: RoomId[] = ROOM_IDS.filter((r) => ROOM_TYPES[r].phase <= PHASE);
/** 開辦即送的基本館 */
export const STARTER_ROOMS: Partial<Record<RoomId, number>> = { twin: 4, single: 2 };

export interface SegDef {
  id: SegId;
  name: string;
  /** 在 6 間規模的基準需求（間／夜） */
  base: number;
  /** 一個預約的房數（團體多間） */
  party: [number, number];
  /** 連泊夜數 */
  nights: [number, number];
  /** 預約提前期（天，第一期上限 21） */
  lead: [number, number];
  /** 每間房平均住幾人（算餐） */
  guests: number;
  /** 對全國旅遊季的敏感度（商務 0） */
  seasonK: number;
  /** 價格敏感度（priceFactor 的次方） */
  sens: number;
  cancel: number;
  /** 房型偏好權重（沒列＝0） */
  pref: Partial<Record<RoomId, number>>;
  /** 餐方案契合度（對應 MealId 順序） */
  meal: Record<MealId, number>;
  /** 溫泉魅力對需求的影響（每 100 分的溫泉分數） */
  spaK: number;
  /** 滿意度權重 [房間, 服務, 餐飲, 溫泉, 整潔, 性價比] */
  w: [number, number, number, number, number, number];
  /** 通路親和度 */
  aff: Record<ChannelId, number>;
}
export const SEGMENTS: Record<SegId, SegDef> = {
  biz: { id: "biz", spaK: 0, name: "商務出差", base: 12, party: [1, 1], nights: [1, 2], lead: [1, 6], guests: 1, seasonK: 0, sens: 0.8, cancel: 0.12, pref: { single: 0.45, twin: 0.4, wayo: 0.05, tatami: 0.1 }, meal: { none: 1, bkfst: 1.15, dinner: 0.7, kaiseki: 0.45, grand: 0.25 }, w: [0.25, 0.2, 0.1, 0.05, 0.25, 0.15], aff: { direct: 0.9, ota: 1, agent: 0.3, corp: 2 } },
  couple: { id: "couple", spaK: 0.5, name: "情侶・夫婦", base: 1.2, party: [1, 1], nights: [1, 2], lead: [7, 21], guests: 2, seasonK: 1, sens: 1, cancel: 0.08, pref: { wayo: 0.3, twin: 0.2, tatami: 0.1, single: 0.03, bathview: 0.2, open_air: 0.17 }, meal: { none: 0.8, bkfst: 0.9, dinner: 1.15, kaiseki: 1.2, grand: 0.95 }, w: [0.2, 0.15, 0.2, 0.3, 0.1, 0.05], aff: { direct: 1.2, ota: 1.1, agent: 0.6, corp: 0.2 } },
  family: { id: "family", spaK: 0.25, name: "家族", base: 1, party: [1, 2], nights: [1, 2], lead: [14, 21], guests: 3.5, seasonK: 1.2, sens: 1.1, cancel: 0.1, pref: { tatami: 0.45, wayo: 0.27, twin: 0.15, single: 0.03, bathview: 0.1 }, meal: { none: 0.75, bkfst: 0.85, dinner: 1.15, kaiseki: 1, grand: 0.7 }, w: [0.15, 0.15, 0.25, 0.2, 0.1, 0.15], aff: { direct: 1, ota: 1.1, agent: 0.9, corp: 0.2 } },
  senior: { id: "senior", spaK: 0.6, name: "銀髮・湯治", base: 0.8, party: [1, 1], nights: [2, 4], lead: [14, 21], guests: 2, seasonK: 0.5, sens: 1, cancel: 0.06, pref: { tatami: 0.33, wayo: 0.2, twin: 0.12, single: 0.03, bathview: 0.22, open_air: 0.1 }, meal: { none: 0.7, bkfst: 0.8, dinner: 1.15, kaiseki: 1.1, grand: 0.9 }, w: [0.1, 0.2, 0.2, 0.35, 0.1, 0.05], aff: { direct: 0.8, ota: 0.8, agent: 1.6, corp: 0.2 } },
  group: { id: "group", spaK: 0.1, name: "團體（旅行社）", base: 0.7, party: [5, 10], nights: [1, 2], lead: [14, 21], guests: 2.5, seasonK: 0.6, sens: 1.6, cancel: 0.18, pref: { twin: 0.4, tatami: 0.3, single: 0.2, wayo: 0.1 }, meal: { none: 0.7, bkfst: 0.8, dinner: 1.1, kaiseki: 1, grand: 0.6 }, w: [0.1, 0.15, 0.3, 0.2, 0.05, 0.2], aff: { direct: 0.3, ota: 0.5, agent: 3, corp: 0.8 } },
  women: { id: "women", spaK: 0.5, name: "女子旅・獨旅", base: 0.7, party: [1, 2], nights: [1, 2], lead: [10, 21], guests: 2, seasonK: 0.8, sens: 0.7, cancel: 0.07, pref: { twin: 0.2, wayo: 0.3, tatami: 0.1, single: 0.05, bathview: 0.22, open_air: 0.13 }, meal: { none: 0.8, bkfst: 0.9, dinner: 1.1, kaiseki: 1.2, grand: 1.05 }, w: [0.2, 0.15, 0.25, 0.25, 0.1, 0.05], aff: { direct: 1.1, ota: 1.2, agent: 0.7, corp: 0.1 } },
  inbound: { id: "inbound", spaK: 0.4, name: "訪日外國客", base: 0.5, party: [1, 1], nights: [2, 3], lead: [14, 21], guests: 2, seasonK: 0.9, sens: 1, cancel: 0.09, pref: { twin: 0.25, wayo: 0.25, tatami: 0.15, single: 0.03, bathview: 0.17, open_air: 0.15 }, meal: { none: 0.9, bkfst: 1, dinner: 1.1, kaiseki: 1.1, grand: 1 }, w: [0.15, 0.15, 0.2, 0.3, 0.1, 0.1], aff: { direct: 0.5, ota: 1.5, agent: 1.4, corp: 0.1 } },
};
export const SEG_IDS = Object.keys(SEGMENTS) as SegId[];

export interface ChannelDef {
  id: ChannelId;
  name: string;
  /** 抽成（占客房營收） */
  fee: number;
  /** 房價折扣（旅行社與企業契約價較低） */
  disc: number;
  /** 取消率倍率 */
  cancel: number;
  hint: string;
}
export const CHANNELS: Record<ChannelId, ChannelDef> = {
  direct: { id: "direct", name: "官網直客", fee: 0.03, disc: 1, cancel: 0.8, hint: "沒有抽成（只有官網維運 3%），流量要靠口碑累積" },
  ota: { id: "ota", name: "網路旅行社 OTA", fee: 0.12, disc: 1, cancel: 1.35, hint: "流量大，抽成 12%、取消率高" },
  agent: { id: "agent", name: "旅行社團體", fee: 0.08, disc: 0.9, cancel: 1.1, hint: "團客與銀髮，價格 9 折、抽成 8%" },
  corp: { id: "corp", name: "企業合約", fee: 0.05, disc: 0.93, cancel: 0.7, hint: "商務客穩定，價格 93 折、抽成 5%" },
};
export const CHANNEL_IDS = Object.keys(CHANNELS) as ChannelId[];

export interface MealDef {
  id: MealId;
  name: string;
  tier: number;
  /** 每人每晚加價 */
  price: number;
  /** 食材成本率 */
  foodRate: number;
  /** 每人廚房人工 */
  labor: number;
  /** 餐飲分數基準 */
  score: number;
}
export const MEALS: Record<MealId, MealDef> = {
  none: { id: "none", name: "素泊まり（不含餐）", tier: 0, price: vScale(0), foodRate: 0, labor: vScale(0), score: 40 },
  bkfst: { id: "bkfst", name: "附早餐", tier: 1, price: vScale(1_800), foodRate: 0.38, labor: vScale(250), score: 58 },
  dinner: { id: "dinner", name: "一泊二食（標準）", tier: 2, price: vScale(8_500), foodRate: 0.42, labor: vScale(1_600), score: 70 },
  kaiseki: { id: "kaiseki", name: "一泊二食（會席）", tier: 3, price: vScale(14_500), foodRate: 0.44, labor: vScale(3_800), score: 82 },
  grand: { id: "grand", name: "特選會席", tier: 4, price: vScale(24_000), foodRate: 0.46, labor: vScale(6_000), score: 92 },
};
export const MEAL_IDS = Object.keys(MEALS) as MealId[];

export const SHIFTS: Record<ShiftLevel, { name: string; cost: number; cap: number }> = {
  slim: { name: "精簡", cost: 0.72, cap: 0.75 },
  std: { name: "標準", cost: 1, cap: 1 },
  full: { name: "全員", cost: 1.25, cap: 1.2 },
};

/** 全國旅遊季（與 ventureSpecs 的 travelSeason 同值；這裡自己存一份避免 deep → ventureSpecs 的循環 import） */
export const TRAVEL_SEASON: Record<number, number> = { 1: 1.3, 2: 0.9, 4: 1.1, 5: 1.35, 6: 0.7, 8: 1.5, 10: 1.2, 12: 1.5 };

/** 旋鈕（暫定） */
export const TUNE = {
  /** 規模可見度指數：需求 ∝ (房數/6)^EXP */
  SIZE_EXP: 0.72,
  /** 預約金比例與取消費留成 */
  DEPOSIT: 0.3,
  RETAIN: { flex: 0, std: 0.5, strict: 1 } as Record<CancelPolicy, number>,
  CANCEL_POLICY: { flex: 1.25, std: 1, strict: 0.8 } as Record<CancelPolicy, number>,
  CONV_POLICY: { flex: 1.06, std: 1, strict: 0.9 } as Record<CancelPolicy, number>,
  /** 每間房每日固定人事（標準班表） */
  STAFF_ROOM: vScale(2_800),
  /** 每個住客間夜的變動成本（清掃、備品、洗滌） */
  VAR_NIGHT: vScale(2_300),
  /** 有員工名冊時的變動成本（清掃人力已在人事裡） */
  VAR_NIGHT2: vScale(1_300),
  /** 每間房每日水電與雜支（固定／變動） */
  UTIL_ROOM: vScale(380),
  UTIL_NIGHT: vScale(420),
  INSURE_BASE: vScale(800),
  INSURE_ROOM: vScale(350),
  MARKET_BASE: vScale(1_200),
  MARKET_ROOM: vScale(250),
  /** 固定資產稅：建設費 ×0.8 ×1.4%/365 */
  TAX_RATE: 0.8 * 0.014,
  /** 預防維護每房日費；事後維修一次的每房費用 */
  PREVENT_ROOM: vScale(150),
  EMERGENCY_ROOM: vScale(7_000),
  COND_DECAY: 0.8,
  COND_PREVENT: 1.4,
  /** 委任支配人：報酬占營收比、需求與服務打折 */
  MANAGER_FEE: 0.06,
  MANAGER_EFF: 0.97,
  /** 需求模式的系統使用費（每日） */
  RMS_DAY: vScale(5_000),
  /** 翻房退房轉介：付給他館的倍數 */
  WALK_COST: 1.2,
  REMOVE_REFUND: 0.3 / ventureCapexMult("hotel"),
  /** 評價：半衰期 45 天 → 每日衰減 */
  RATING_DECAY: 0.9847,
  RATING_PRIOR_N: 30,
  RATING_START: 3.6,
  REVIEW_RATE: 0.3,
  /** 距離成本：日固定成本 ×(1+0.04×距離)；換溫泉地的進入成本＝開辦費×0.15×距離 */
  DIST_COST: 0.04,
  ENTRY_COST: 0.15,
  VENTURE_COST: vScale(18_000_000),
  /** 管線上限（筆） */
  PIPE_MAX: 300,
  LEAD_MAX: 21,
};

export interface PipeEntry {
  /** 抵達日 */
  a: number;
  s: SegId;
  r: RoomId;
  c: ChannelId;
  /** 泊數 */
  n: number;
  /** 房數 */
  k: number;
  /** 每間每夜的房價 */
  p: number;
  m: MealId;
  /** 預約金（總額，負債，抵達時轉為營收的一部分） */
  d: number;
}

export interface HotelStats {
  /** 累計售出間夜 */
  nights: number;
  revenue: number;
  cancels: number;
  walks: number;
  bookings: number;
  /** 累計客房營收／餐飲營收（損益拆分用） */
  roomRev: number;
  mealRev: number;
}

export interface HotelDay {
  day: number;
  occ: number;
  adr: number;
  revpar: number;
  trevpar: number;
  rooms: number;
  sold: number;
  arrivals: number;
  cancelled: number;
  walked: number;
  roomRev: number;
  mealRev: number;
  feeRev: number;
  /** 成本拆分 */
  costs: Record<string, number>;
  rating: number;
  gop: number;
}

/** 飯店的深度狀態（`GState.deep.hotel`）。全部可選：舊事業沒有也能算 */
export interface MonthRep {
  /** 部門損益（USALI 簡化）：客房、餐飲、溫泉的部門利益與未分配費用 */
  dept?: { rooms: number; meal: number; spa: number; other: number };
  /** 年*12+月（0 起算） */
  m: number;
  days: number;
  rev: number;
  cost: number;
  roomRev: number;
  mealRev: number;
  spaRev: number;
  wellRev: number;
  sold: number;
  avail: number;
  /** 同地區平均的 RevPAR 累計（算 RGI 用） */
  cpar: number;
}

export interface HotelDeep {
  v: 1;
  site: SiteId;
  /** 起步縣（商場所在站的縣；沒有＝近畿，沿用舊距離表）。伺服器每次結算與操作前更新 */
  home?: string;
  rooms: Partial<Record<RoomId, number>>;
  rate: { mode: RateMode; mult: Partial<Record<RoomId, number>> };
  plans: Partial<Record<RoomId, MealId>>;
  /** 通路占比（加總 100） */
  channel: Record<ChannelId, number>;
  policy: { cancel: CancelPolicy; overbook: 0 | 5 | 10 | 15 };
  maintain: "prevent" | "repair";
  shift: ShiftLevel;
  manager: boolean;
  /** 設備狀態（客房）0–100 */
  cond: number;
  rep: { rating: number; n: number };
  pipe: PipeEntry[];
  escrow: number;
  /** 旅客套票（與同縣私鐵合作）：開了才有需求加成，也才要付分潤；舊存檔沒有＝關 */
  pkg?: boolean;
  /** 套票累計付給鐵路的分潤 */
  pkgPaid?: number;
  /** 已完成的旅館科技、建置中的一項 */
  tech?: string[];
  techUntil?: { id: string; at: number };
  /** 還沒回覆的差評則數、今天回覆了幾則 */
  bad?: number;
  replied?: { day: number; n: number };
  /** 買好評之後的風險期限 */
  fakeUntil?: number;
  /** OTA 房費應收款 */
  ar?: { due: number; amount: number }[];
  /** 昨日生效中的集團連動 */
  syn?: import("./hotelLinks").HotelSyn;
  stat: HotelStats;
  today?: HotelDay;
  /** 源泉開發的候補點（key＝溫泉地:0–2）與外售的源泉 */
  prospects?: Record<string, Prospect>;
  wells?: Well[];
  // ── 第二期（全部可選；P1 的狀態第一次每日結算時自動補預設，不遷移）──
  springs?: SpringState[];
  baths?: Partial<Record<BathId, number>>;
  bathOps?: BathOps;
  kitchen?: KitchenState;
  staff?: StaffMap;
  /** 浴槽水質 0–100 */
  water?: number;
  lic?: Lic;
  /** 待處理的事件 */
  ev?: { id: string; deadline: number };
  /** 停業到哪天（不含）、浴場停用到哪天（不含） */
  shut?: number;
  closeBath?: number;
  /** 掛著「かけ流し」招牌 */
  labelFlow?: boolean;
  /** 最近一次的溫泉魅力分數（0–100，影響需求） */
  spaScore?: number;
  mealPen?: { until: number; pts: number };
  cookRaise?: boolean;
  /** 下次例行稽查日 */
  inspectAt?: number;
  /** 例行稽查前的合規加成（臨時整備） */
  prep?: number;
  // ── 第三期（全部可選；舊狀態第一次每日結算時由 ensureP3 補預設，不遷移）──
  /** 旅館格 1–7（S1–S7）；沒有就是 S1 */
  grade?: number;
  /** 升格審查中：到哪格、哪天結案、已付費用、審查開始日 */
  up?: { to: number; at: number; cost: number; from: number };
  /** 開業日（算「無事故天數」用）與最近一次重大事故日 */
  born?: number;
  lastInc?: number;
  /** 進行中的企劃與已完成過的企劃 */
  camp?: { id: string; from: number; until: number }[];
  campDone?: string[];
  /** 各企劃最近一次結束日（同一企劃結束後 30 天內不能再開） */
  campLast?: Record<string, number>;
  /** 臨時需求／取消波：到哪天、需求倍率變動（−0.1＝−10%）、取消率增加 */
  mod?: { until: number; dem: number; cancel: number; label: string };
  /** おもてなしポイント（不是現金） */
  points?: number;
  /** 今天的每日目標：日、抽中的 id、已達成的 id、今天已領點數；prev＝昨天的結果 */
  goals?: { day: number; ids: string[]; done: string[]; got: number; prev?: { ids: string[]; done: string[] } };
  /** 本週累計與上週結果（每 7 天結算一次） */
  wk?: { start: number; occ: number[]; roomRev: number; avail: number; cpar: number; days: number; gop: number; rev: number; cancels: number; arrivals: number; ev: number; run: number; best: number; rate: number; last?: { done: string[]; pts: number } };
  /** 已解鎖成就、各種計數（避難延住、保密接待…） */
  ach?: string[];
  cnt?: Record<string, number>;
  /** 近 12 個月財報與本月累計 */
  months?: MonthRep[];
  acc?: MonthRep;
  /** 常客人數（0–24） */
  regs?: number;
  /** 各季 RGI（最近 4 季）與當季累計 */
  rgiQ?: number[];
  qAcc?: { q: number; rp: number; cp: number; n: number };
  /** 昨日 ADR（每日目標用）、水質連續合格天數、評分連續達標天數、本月出現過的客群 */
  prevAdr?: number;
  waterStreak?: number;
  ratingStreak?: number;
  segMonth?: { m: number; segs: SegId[] };
  /** 本月曾因事件被罰／停業等的標記（無事故用）已並入 lastInc；是否曾被舉報標示不實 */
  exposed?: boolean;
  /** 今日營收拆分（畫面用） */
  today2?: { wellRev?: number; dayVisit: number; priv: number; spaScore: number; water: number; compliance: number; staffCost: number; cover: Record<string, number> };
}

export const DEFAULT_CHANNEL: Record<ChannelId, number> = { direct: 30, ota: 50, agent: 10, corp: 10 };
