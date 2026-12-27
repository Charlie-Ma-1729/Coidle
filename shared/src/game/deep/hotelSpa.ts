// 飯店溫泉・第二期資料與規則：泉質、源泉、浴場設施、料理風格與主題、員工職位與研修、法規與合規、事件。
// 純資料與純函式（server 每日模擬與 client 共用）。所有數字暫定，用 hotelsweep.ts 調整。
import { calendarDay } from "../calendar";
import type { SegId, SiteId } from "./hotelData";
import { vScale, ventureCapexMult } from "../economy";

export type SpringKind = "simple" | "bicarb" | "salt" | "sulfur" | "acid" | "iron" | "carbonic" | "radium" | "sulfate" | "alum";
export type SpringMode = "flow" | "mix" | "circ";
export type BathId = "main_bath" | "open_bath" | "private_bath" | "foot_bath" | "sauna" | "rock_bath" | "shower_jet" | "lounge";
export type RoleId = "front" | "house" | "nakai" | "cook" | "yumori" | "repair" | "sales";
export type StyleId = "washoku" | "local" | "seafood" | "wagyu" | "creative";
export type Sourcing = "market" | "local" | "premium";

export interface SpringDef {
  id: SpringKind;
  name: string;
  /** 對各客群的溫泉分數加成（點） */
  fit: Partial<Record<SegId, number>>;
  /** 磨耗倍率（維護費與設備狀態） */
  wear: number;
  /** 加溫成本倍率 */
  heat: number;
  hint: string;
}
export const SPRINGS: Record<SpringKind, SpringDef> = {
  simple: { id: "simple", name: "單純溫泉", fit: {}, wear: 1, heat: 1, hint: "溫和、人人適合；成本最低" },
  bicarb: { id: "bicarb", name: "碳酸氫鹽泉（美肌之湯）", fit: { women: 15, couple: 5 }, wear: 1, heat: 1, hint: "女子旅最愛" },
  salt: { id: "salt", name: "食鹽泉（暖身之湯）", fit: { senior: 10, family: 3 }, wear: 1.08, heat: 0.95, hint: "配管結垢，維護多一點" },
  sulfur: { id: "sulfur", name: "硫磺泉", fit: { couple: 6, inbound: 8, family: -8 }, wear: 1.2, heat: 1, hint: "特色強但氣味有人嫌" },
  acid: { id: "acid", name: "強酸性泉", fit: { senior: 10, inbound: 6 }, wear: 1.4, heat: 1, hint: "療養名氣，配管磨耗最快" },
  iron: { id: "iron", name: "鐵泉（金泉型）", fit: { women: 10, inbound: 10 }, wear: 1.1, heat: 1, hint: "視覺獨特，要常換水" },
  carbonic: { id: "carbonic", name: "碳酸泉（氣泡湯）", fit: { senior: 10, women: 4 }, wear: 1, heat: 1.3, hint: "泉溫低要加溫，燃料多一點" },
  radium: { id: "radium", name: "放射能泉（湯治）", fit: { senior: 15, family: -10 }, wear: 1, heat: 1, hint: "湯治客長住，家族不愛" },
  sulfate: { id: "sulfate", name: "硫酸鹽泉（傷之湯）", fit: { senior: 6, group: 8 }, wear: 1, heat: 1, hint: "運動合宿與團體" },
  alum: { id: "alum", name: "明礬泉", fit: { inbound: 10, couple: 4 }, wear: 1.15, heat: 1, hint: "別府型特色" },
};
export const SPRING_KINDS = Object.keys(SPRINGS) as SpringKind[];
/** 各溫泉地可能出的泉質 */
export const SITE_SPRINGS: Record<SiteId, SpringKind[]> = {
  arima: ["iron", "salt", "carbonic", "radium"],
  kinosaki: ["salt", "simple", "sulfate", "bicarb"],
  shirahama: ["salt", "simple", "sulfate", "bicarb"],
  hakone: ["simple", "sulfate", "sulfur", "salt"],
  kusatsu: ["acid", "sulfur", "sulfate", "simple"],
  beppu: ["alum", "sulfur", "simple", "bicarb"],
  gero: ["bicarb", "simple", "sulfate", "salt"],
  kinugawa: ["simple", "sulfate", "bicarb", "salt"],
  yufuin: ["simple", "bicarb", "salt", "sulfate"],
  noboribetsu: ["sulfur", "salt", "acid", "iron"],
};

/** 一條源泉 */
export interface SpringState {
  kind: SpringKind;
  /** 湧出量（L/分） */
  flow: number;
  mode: SpringMode;
  /** 磨耗 0–100（越高越舊） */
  wear: number;
  /** 掘削（自有）或租賃 */
  own: boolean;
  /** 泉溫（°C）；沒有＝45。低於 42 要加溫，低於 38 且掛かけ流し招牌算標示不實 */
  temp?: number;
}
export const FLOW_UNIT = 25;
export const MAX_SPRINGS = 3;
export const LEASE_COST = vScale(5_000_000) * ventureCapexMult("hotel");
export const DRILL_COST = vScale(9_000_000) * ventureCapexMult("hotel");
export const DRILL_SUCCESS = 0.65;

export interface BathDef {
  id: BathId;
  name: string;
  cost: number;
  /** 需要的湧出量單位（÷25 L/分） */
  units: number;
  /** 容量（人／小時） */
  cap: number;
  /** 對溫泉分數的加成（每種設施算一次） */
  appeal: number;
  /** 每日運轉成本（電力或加溫） */
  run: number;
  /** 沒有源泉也能蓋 */
  noSpring?: boolean;
}
export const BATHS: Record<BathId, BathDef> = {
  main_bath: { id: "main_bath", name: "大浴場（男女各一）", cost: vScale(6_500_000), units: 2, cap: 30, appeal: 18, run: vScale(9_000) },
  open_bath: { id: "open_bath", name: "露天風呂", cost: vScale(5_000_000), units: 1.5, cap: 16, appeal: 14, run: vScale(7_000) },
  private_bath: { id: "private_bath", name: "貸切風呂", cost: vScale(1_800_000), units: 0.5, cap: 4, appeal: 6, run: vScale(2_500) },
  foot_bath: { id: "foot_bath", name: "足湯", cost: vScale(800_000), units: 0.3, cap: 10, appeal: 2, run: vScale(800) },
  sauna: { id: "sauna", name: "サウナ", cost: vScale(2_500_000), units: 0, cap: 8, appeal: 6, run: vScale(9_000), noSpring: true },
  rock_bath: { id: "rock_bath", name: "岩盤浴", cost: vScale(3_000_000), units: 0, cap: 10, appeal: 6, run: vScale(9_000), noSpring: true },
  shower_jet: { id: "shower_jet", name: "打たせ湯", cost: vScale(1_200_000), units: 0.8, cap: 4, appeal: 4, run: vScale(3_000) },
  lounge: { id: "lounge", name: "湯上がり処", cost: vScale(1_500_000), units: 0, cap: 0, appeal: 4, run: vScale(1_200), noSpring: true },
};
for (const x of Object.values(BATHS)) x.cost *= ventureCapexMult("hotel");
export const BATH_IDS = Object.keys(BATHS) as BathId[];

export interface BathOps {
  /** 日歸り入浴開放 */
  dayVisit: boolean;
  dayPrice: number;
  /** 貸切風呂單價（50 分） */
  privatePrice: number;
}
export const DEFAULT_BATH_OPS: BathOps = { dayVisit: false, dayPrice: vScale(1_200), privatePrice: vScale(3_000) };

export interface StyleDef {
  id: StyleId;
  name: string;
  /** 食材成本率倍率 */
  cost: number;
  /** 料理分加成 */
  score: number;
  /** 只在這些溫泉地才有加成 */
  sites?: SiteId[];
}
export const STYLES: Record<StyleId, StyleDef> = {
  washoku: { id: "washoku", name: "和食", cost: 1, score: 0 },
  local: { id: "local", name: "鄉土料理", cost: 0.97, score: 4 },
  seafood: { id: "seafood", name: "海鮮", cost: 1.05, score: 9, sites: ["shirahama", "kinosaki", "beppu", "noboribetsu"] },
  wagyu: { id: "wagyu", name: "和牛", cost: 1.18, score: 10, sites: ["arima", "kinosaki", "hakone", "yufuin", "kusatsu"] },
  creative: { id: "creative", name: "創作料理", cost: 1.1, score: 6 },
};
export const SOURCING: Record<Sourcing, { name: string; cost: number; score: number }> = {
  market: { name: "市場採購", cost: 1, score: 0 },
  local: { name: "在地時令", cost: 1.08, score: 7 },
  premium: { name: "頂級直送", cost: 1.25, score: 10 },
};

export interface DishDef {
  id: string;
  name: string;
  /** 當令月份（沒寫＝全年） */
  months?: number[];
  /** 偏愛的客群 */
  segs: SegId[];
}
export const DISHES: DishDef[] = [
  { id: "breakfast", name: "朝食和定食", segs: ["biz", "family"] },
  { id: "local_dish", name: "郷土料理", segs: ["senior", "inbound"] },
  { id: "seafood_plate", name: "海鮮盛り", months: [6, 7, 8, 9], segs: ["family", "couple"] },
  { id: "shabu", name: "和牛しゃぶ・すき焼", months: [12, 1, 2], segs: ["couple", "women"] },
  { id: "botan", name: "ぼたん鍋", months: [11, 12, 1, 2], segs: ["senior", "group"] },
  { id: "ayu", name: "鮎の塩焼き", months: [6, 7, 8], segs: ["senior", "couple"] },
  { id: "sansai", name: "山菜づくし", months: [3, 4, 5], segs: ["senior", "women"] },
  { id: "matsutake", name: "松茸", months: [9, 10, 11], segs: ["couple", "senior"] },
  { id: "kani", name: "蟹", months: [11, 12, 1, 2, 3], segs: ["couple", "group", "inbound"] },
  { id: "kaiseki_dish", name: "懐石", segs: ["couple", "women", "inbound"] },
  { id: "shojin", name: "精進料理", segs: ["senior", "inbound"] },
  { id: "kids", name: "アレルギー・兒童餐", segs: ["family"] },
];

export interface KitchenState {
  style: StyleId;
  sourcing: Sourcing;
  theme?: string;
}
export const DEFAULT_KITCHEN: KitchenState = { style: "washoku", sourcing: "market" };

/** 這個月的菜單主題契合度（當令 +8、偏愛客群再 +4） */
export function themeBonus(theme: string | undefined, seg: SegId, day: number): number {
  const d = DISHES.find((x) => x.id === theme);
  if (!d) return 0;
  const inSeason = !d.months || d.months.includes(calendarDay(day).m);
  return (inSeason ? (d.months ? 8 : 3) : -4) + (d.segs.includes(seg) ? 4 : 0);
}

export interface RoleDef {
  id: RoleId;
  name: string;
  wage: number;
}
export const ROLES: Record<RoleId, RoleDef> = {
  front: { id: "front", name: "前台", wage: vScale(10_500) },
  house: { id: "house", name: "客室係", wage: vScale(9_000) },
  nakai: { id: "nakai", name: "仲居", wage: vScale(11_500) },
  cook: { id: "cook", name: "調理", wage: vScale(16_000) },
  yumori: { id: "yumori", name: "湯守", wage: vScale(12_500) },
  repair: { id: "repair", name: "営繕", wage: vScale(11_000) },
  sales: { id: "sales", name: "営業・預約", wage: vScale(13_000) },
};
export const ROLE_IDS = Object.keys(ROLES) as RoleId[];
export const LV_WAGE = 0.09;
export const LV_EFF = 0.08;
export const MAX_LV = 5;

export interface CourseDef {
  id: string;
  name: string;
  role: RoleId;
  days: number;
  cost: number;
  hint: string;
}
export const COURSES: CourseDef[] = [
  { id: "manner_front", name: "接客マナー（前台）", role: "front", days: 3, cost: vScale(150_000), hint: "服務分 +" },
  { id: "multilang", name: "多言語", role: "front", days: 5, cost: vScale(200_000), hint: "訪日客滿意度 +" },
  { id: "manner_nakai", name: "着付け・おもてなし", role: "nakai", days: 4, cost: vScale(180_000), hint: "和風服務 +" },
  { id: "sommelier", name: "利き酒／ソムリエ", role: "nakai", days: 5, cost: vScale(250_000), hint: "餐飲分 +" },
  { id: "chef", name: "調理師・料理長修業", role: "cook", days: 14, cost: vScale(600_000), hint: "料理技藝 +（也更容易被挖角）" },
  { id: "yumori", name: "湯守（溫泉利用指導）", role: "yumori", days: 7, cost: vScale(300_000), hint: "水質維持 +" },
  { id: "fire", name: "防火管理者", role: "repair", days: 2, cost: vScale(100_000), hint: "合規 +" },
  { id: "revenue", name: "收益管理", role: "sales", days: 7, cost: vScale(350_000), hint: "需求調價更準" },
];

export interface StaffState {
  n: number;
  lv: number;
  /** 研修中：課程、完成日 */
  train?: { course: string; until: number };
  /** 已修完的課程 */
  done?: string[];
}
export type StaffMap = Partial<Record<RoleId, StaffState>>;

export function defaultStaff(rooms: number, hasBaths: boolean, hasMeals: boolean, hasDinner = false): StaffMap {
  const c = (n: number): StaffState => ({ n: Math.max(0, Math.ceil(n * 2) / 2), lv: 1 });
  return {
    front: c(Math.max(0.5, rooms / 40)),
    house: c(Math.max(0.5, (rooms * 0.7) / 14)),
    nakai: c(hasDinner ? (rooms * 0.5) / 10 : 0),
    cook: c(hasMeals ? Math.max(hasDinner ? 1 : 0.5, (rooms * 0.7 * 2.2) / 45) : 0),
    yumori: c(hasBaths ? 1 : 0),
    repair: c(Math.max(0.5, rooms / 40)),
    sales: c(rooms >= 12 ? 1 : 0),
  };
}

export const lvEff = (lv: number): number => 1 + LV_EFF * (Math.max(1, lv) - 1);
export const wageOf = (role: RoleId, lv: number): number => ROLES[role].wage * (1 + LV_WAGE * (Math.max(1, lv) - 1));

export interface StaffNeed {
  front: number;
  house: number;
  nakai: number;
  cook: number;
  yumori: number;
  repair: number;
  sales: number;
}
/** 今天需要多少人（有效人力單位） */
export function staffNeed(a: { rooms: number; soldRooms: number; dinnerRooms: number; mealGuests: number; fancyGuests: number; wetBaths: number }): StaffNeed {
  return {
    front: Math.max(0.5, a.rooms / 40),
    house: Math.max(0.5, a.soldRooms / 14),
    nakai: a.dinnerRooms / 10,
    cook: a.mealGuests > 0 ? Math.max(a.dinnerRooms > 0 ? 1 : 0.5, (a.mealGuests + 0.5 * a.fancyGuests) / 45) : 0,
    yumori: a.wetBaths > 0 ? Math.max(1, a.wetBaths / 3) : 0,
    repair: Math.max(0.5, a.rooms / 40),
    sales: 0,
  };
}

// ───────── 法規與合規 ─────────
export interface Lic {
  /** 成分分析書到期日（遊戲日） */
  analysis: number;
  /** 最近一次消防點檢日 */
  fire: number;
  compliance: number;
}
export const ANALYSIS_YEARS = 10;
export const ANALYSIS_COST = vScale(600_000);
export const FIRE_COST = vScale(150_000);
export const FIRE_EVERY = 183;

// ───────── 事件（第二期：7 件） ─────────
export interface HotelEventOption {
  id: string;
  label: string;
  hint: string;
  /** 費用＝事業一天成本的倍數（至少以 5 萬計） */
  costDays: number;
  /** 立刻的口碑變動（評分點，正負） */
  rep?: number;
  /** 浴場停用天數／全館停業天數 */
  closeBath?: number;
  shut?: number;
  /** 設備狀態變動 */
  cond?: number;
  water?: number;
  /** 臨時需求變動（pct＝−0.3 即 −30%，持續 days 天）與取消率增加（add＝0.3 即 +30 個百分點） */
  dem?: { pct: number; days: number };
  cancel?: { add: number; days: number };
  /** 達成計數（成就用） */
  count?: string;
  /** 風險：機率 p 時追加的後果 */
  risk?: { p: number; fine?: number; shut?: number; closeBath?: number; rep?: number };
  /** 特殊效果 */
  special?: "declineFix" | "declineEase" | "declineIgnore" | "raise" | "letgo" | "promote" | "delay" | "prep" | "inspect" | "fixLabel" | "confess" | "denyLabel";
}
export interface HotelEventDef {
  id: string;
  icon: string;
  title: string;
  text: string;
  defaultOption: string;
  options: HotelEventOption[];
}
export const HOTEL_EVENTS: HotelEventDef[] = [
  {
    id: "food_poison", icon: "🍱", title: "食安疑慮", text: "有住客在網路上說餐點有問題，保健所可能會來。", defaultOption: "b",
    options: [
      { id: "a", label: "自主休業 2 天、全館消毒並公開說明", hint: "0.8 天成本，停業 2 天，口碑 +", costDays: 0.8, shut: 2, rep: 2 },
      { id: "b", label: "配合保健所調查", hint: "0.4 天成本，口碑小跌", costDays: 0.4, rep: -3 },
      { id: "c", label: "低調處理", hint: "不花錢，50% 被揭發 → 停業 7 天、重罰、口碑大跌", costDays: 0, risk: { p: 0.5, shut: 7, fine: 5, rep: -20 } },
    ],
  },
  {
    id: "onsen_break", icon: "🛁", title: "溫泉設備故障", text: "泉質變濁，抽水幫浦出了問題。", defaultOption: "b",
    options: [
      { id: "a", label: "緊急搶修", hint: "0.6 天成本，設備狀態 +15", costDays: 0.6, cond: 15 },
      { id: "b", label: "暫停浴場 3 天", hint: "不花錢，浴場停 3 天", costDays: 0, closeBath: 3 },
    ],
  },
  {
    id: "legionella", icon: "🦠", title: "浴槽水檢出レジオネラ菌", text: "水質檢測不合格。", defaultOption: "b",
    options: [
      { id: "a", label: "浴場全閉、全面消毒 7 天", hint: "1.2 天成本，水質回復", costDays: 1.2, closeBath: 7, water: 40 },
      { id: "b", label: "加氯並縮短換水", hint: "0.4 天成本，口碑 −", costDays: 0.4, rep: -3, water: 15 },
      { id: "c", label: "照常營業", hint: "不花錢，35% 引發重大事故（停業 14 天、賠償、口碑崩）", costDays: 0, risk: { p: 0.35, shut: 14, fine: 8, rep: -25 } },
    ],
  },
  {
    id: "inspection", icon: "📋", title: "保健所・消防・溫泉稽查", text: "例行稽查來了，結果看合規分。", defaultOption: "a",
    options: [
      { id: "a", label: "依現況應檢", hint: "合規高就過，低就罰款", costDays: 0, special: "inspect" },
      { id: "b", label: "申請延期改善", hint: "0.3 天成本，7 天後再檢", costDays: 0.3, special: "delay" },
      { id: "c", label: "臨時加強整備", hint: "0.5 天成本，合規 +15 後應檢", costDays: 0.5, special: "prep" },
    ],
  },
  {
    id: "label_exposed", icon: "📢", title: "溫泉標示被舉報", text: "有人舉報你掛的かけ流し招牌不實。", defaultOption: "a",
    options: [
      { id: "a", label: "立刻更正並公開道歉", hint: "1.5 天罰款、口碑 −10", costDays: 1.5, rep: -6, special: "fixLabel" },
      { id: "b", label: "否認", hint: "50% 查證成立 → 停業 3 天、重罰、口碑大跌", costDays: 0, risk: { p: 0.5, shut: 3, fine: 6, rep: -18 }, special: "denyLabel" },
      { id: "c", label: "主動自首", hint: "0.8 天罰款、口碑 −3", costDays: 0.8, rep: -2, special: "confess" },
    ],
  },
  {
    id: "chef_poach", icon: "👨‍🍳", title: "料理長被挖角", text: "別家開出更好的條件。", defaultOption: "b",
    options: [
      { id: "a", label: "加薪 15%", hint: "調理工資永久 +15%", costDays: 0, special: "raise" },
      { id: "b", label: "讓他走", hint: "少一位調理、料理分 −10 二十天", costDays: 0, special: "letgo" },
      { id: "c", label: "提拔副廚＋外聘顧問", hint: "0.5 天成本，料理分 −4 十天", costDays: 0.5, special: "promote" },
    ],
  },
  {
    id: "pipe_leak", icon: "🔧", title: "配管老化漏水", text: "客房與浴場的配管開始漏水。", defaultOption: "b",
    options: [
      { id: "a", label: "全面更換", hint: "1.0 天成本，設備狀態 +40", costDays: 1, cond: 40 },
      { id: "b", label: "局部修補", hint: "0.3 天成本，設備 +10，30% 復發", costDays: 0.3, cond: 10, risk: { p: 0.3, closeBath: 2 } },
      { id: "c", label: "放著", hint: "不花錢，浴場停 2 天", costDays: 0, closeBath: 2 },
    ],
  },
];
HOTEL_EVENTS.push(
  {
    id: "neighbor_dispute", icon: "🏘️", title: "鄰近旅館抗議源泉開發", text: "掘削沒出水，附近的旅館卻說你的工程影響了他們的湧出量。", defaultOption: "b",
    options: [
      { id: "a", label: "付補償金了事", hint: "2 天成本", costDays: 2 },
      { id: "b", label: "置之不理", hint: "不花錢，30% 被提告（賠償 4 天成本、口碑 −）", costDays: 0, risk: { p: 0.3, fine: 4, rep: -5 } },
    ],
  },
  {
    id: "spring_decline", icon: "📉", title: "源泉湧出量衰退", text: "自有源泉的出水量變少了。", defaultOption: "c",
    options: [
      { id: "a", label: "補強工事", hint: "1.0 天成本，湧出量 +10%", costDays: 1, special: "declineFix" },
      { id: "b", label: "降低使用（改加水加溫一半）", hint: "不花錢，避免繼續衰退", costDays: 0, special: "declineEase" },
      { id: "c", label: "放著", hint: "不花錢，湧出量 −20%", costDays: 0, special: "declineIgnore" },
    ],
  },
);
import { EVENTS_P3 } from "./hotelEvents3";
HOTEL_EVENTS.push(...EVENTS_P3);
export const EVENT_DEADLINE_DAYS = 2;
