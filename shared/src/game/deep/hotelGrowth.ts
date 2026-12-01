// 飯店第三期：旅館格 S1–S7、季節企劃、おもてなしポイント的目標與成就（資料與純規則）。說明在 docs/venture-hotel.md 第三期。
import { calendarDay } from "../calendar";
import type { HotelDeep, SegId } from "./hotelData";
import { circFraction, labelHonest } from "./hotelSpaRules";
import { vScale } from "../economy";

// ───────── 旅館格 ─────────
export interface GradeDef {
  n: number;
  id: string;
  name: string;
  star: number;
  cap: number;
  cost: number;
  level: number;
  /** 硬條件 */
  nights: number;
  rating: number;
  spring?: boolean;
  analysis?: boolean;
  compliance?: number;
  cookLv?: number;
  safeDays?: number;
  flowCert?: boolean;
  rgi?: number;
  camps?: number;
  unlock: string;
}
export const GRADES: GradeDef[] = [
  { n: 1, id: "S1", name: "民宿", star: 1, cap: 12, cost: vScale(0), level: 5, nights: 0, rating: 0, unlock: "單人／雙床房、素泊まり／早餐、直客與 OTA" },
  { n: 2, id: "S2", name: "ビジネスホテル", star: 2, cap: 24, cost: vScale(3_000_000), level: 5, nights: 100, rating: 3.3, unlock: "客房上限 24、企劃槽 1" },
  { n: 3, id: "S3", name: "温泉付ホテル", star: 3, cap: 40, cost: vScale(10_000_000), level: 5, nights: 600, rating: 3.6, spring: true, unlock: "客房上限 40、大浴場與日歸り入浴、展望檜風呂客室" },
  { n: 4, id: "S4", name: "温泉旅館", star: 3.5, cap: 56, cost: vScale(18_000_000), level: 6, nights: 2500, rating: 3.9, analysis: true, compliance: 70, unlock: "客房上限 56、露天風呂付客室、企劃槽 2" },
  { n: 5, id: "S5", name: "老舗旅館", star: 4, cap: 72, cost: vScale(30_000_000), level: 7, nights: 8000, rating: 4.2, compliance: 80, cookLv: 3, unlock: "客房上限 72、企劃槽 3、常客上限 24" },
  { n: 6, id: "S6", name: "名湯の宿", star: 4.5, cap: 90, cost: vScale(50_000_000), level: 8, nights: 20000, rating: 4.5, safeDays: 180, flowCert: true, unlock: "客房上限 90、雜誌報導與高端訪日團" },
  { n: 7, id: "S7", name: "名旅館", star: 5, cap: 110, cost: vScale(80_000_000), level: 9, nights: 45000, rating: 4.7, rgi: 110, camps: 4, unlock: "客房上限 110、國際評鑑與品牌光環" },
];
export const REVIEW_DAYS = 7;
export const gradeOf = (h: Pick<HotelDeep, "grade">): number => Math.min(7, Math.max(1, h.grade ?? 1));
export const gradeCap = (h: Pick<HotelDeep, "grade">): number => GRADES[gradeOf(h) - 1]!.cap;
/** 每升一格，客人期待 +3（滿意度基準下修，不持續投資反而掉口碑） */
export const gradeExpect = (h: Pick<HotelDeep, "grade">): number => 3 * (gradeOf(h) - 1);
/** 星級的招牌效果：每格需求 +4% */
export const gradeDemand = (h: Pick<HotelDeep, "grade">): number => 1 + 0.04 * (gradeOf(h) - 1);
export const campSlots = (h: Pick<HotelDeep, "grade">): number => (gradeOf(h) >= 5 ? 3 : gradeOf(h) >= 4 ? 2 : 1);
export const regsCap = (h: Pick<HotelDeep, "grade">): number => (gradeOf(h) >= 5 ? 24 : 4 + 4 * gradeOf(h));

export interface Need {
  label: string;
  ok: boolean;
  have: string;
}
export interface GradeCheck {
  to: number;
  def: GradeDef;
  needs: Need[];
  ok: boolean;
}
export function gradeCheck(h: HotelDeep, day: number, level: number): GradeCheck | null {
  const g = gradeOf(h);
  if (g >= 7) return null;
  const def = GRADES[g]!;
  const needs: Need[] = [];
  const add = (label: string, ok: boolean, have: string): void => void needs.push({ label, ok, have });
  add(`商場 Lv.${def.level}`, level >= def.level, `Lv.${level}`);
  if (def.nights) add(`累計 ${def.nights.toLocaleString("en-US")} 間夜`, h.stat.nights >= def.nights, h.stat.nights.toLocaleString("en-US"));
  if (def.rating) add(`評分 ≥ ${def.rating}`, h.rep.rating >= def.rating, h.rep.rating.toFixed(2));
  if (def.spring) add("有一個源泉", (h.springs?.length ?? 0) > 0, `${h.springs?.length ?? 0} 個`);
  if (def.analysis) add("成分分析書有效", (h.lic?.analysis ?? 0) > day, h.lic ? `到第 ${h.lic.analysis} 天` : "—");
  if (def.compliance) add(`合規 ≥ ${def.compliance}`, (h.lic?.compliance ?? 0) >= def.compliance, String(Math.round(h.lic?.compliance ?? 0)));
  if (def.cookLv) add(`料理長 Lv.${def.cookLv}`, (h.staff?.cook?.lv ?? 0) >= def.cookLv, `Lv.${h.staff?.cook?.lv ?? 0}`);
  if (def.safeDays) {
    const safe = day - (h.lastInc ?? h.born ?? day);
    add(`${def.safeDays} 天無重大事故`, safe >= def.safeDays, `${safe} 天`);
  }
  if (def.flowCert) {
    const ok = !!h.labelFlow && labelHonest(h) && (h.springs?.length ?? 0) > 0 && circFraction(h) < 0.01;
    add("かけ流し認定（掛招牌、實際全不循環）", ok, ok ? "符合" : "未符合");
  }
  if (def.rgi) {
    const q = (h.rgiQ ?? []).slice(-2);
    add(`連 2 季 RGI ≥ ${def.rgi}`, q.length >= 2 && q.every((x) => x >= def.rgi!), q.length ? q.map((x) => Math.round(x)).join("、") : "—");
  }
  if (def.camps) add(`完成 ${def.camps} 種企劃`, (h.campDone?.length ?? 0) >= def.camps, `${h.campDone?.length ?? 0} 種`);
  return { to: def.n, def, needs, ok: needs.every((x) => x.ok) };
}

// ───────── 季節企劃 ─────────
export interface CampaignDef {
  id: string;
  name: string;
  icon: string;
  blurb: string;
  /** 只能在這些月份開始（沒有＝任何時候） */
  months?: number[];
  /** 季節別（四季巡禮成就） */
  season?: "spring" | "summer" | "autumn" | "winter";
  days: number;
  /** 每間客房的費用 */
  perRoom: number;
  boost: Partial<Record<SegId, number>>;
}
export const CAMPAIGNS: CampaignDef[] = [
  { id: "sakura", name: "春の桜と湯", icon: "🌸", blurb: "賞櫻住宿套餐。", months: [3, 4], season: "spring", days: 14, perRoom: vScale(6_000), boost: { couple: 1.48, women: 1.48, senior: 1.32, family: 1.16 } },
  { id: "hanabi", name: "夏の夜風呂・花火", icon: "🎆", blurb: "夏季夜間露天風呂與花火觀賞。", months: [7, 8], season: "summer", days: 14, perRoom: vScale(6_000), boost: { family: 1.48, couple: 1.4, inbound: 1.24 } },
  { id: "koyo", name: "紅葉めぐり", icon: "🍁", blurb: "賞楓與會席料理。", months: [10, 11], season: "autumn", days: 14, perRoom: vScale(6_000), boost: { couple: 1.4, senior: 1.48, group: 1.32, inbound: 1.24 } },
  { id: "yukimi", name: "雪見風呂", icon: "⛄", blurb: "雪景露天風呂與暖鍋。", months: [12, 1, 2], season: "winter", days: 14, perRoom: vScale(6_000), boost: { couple: 1.48, women: 1.4, inbound: 1.48 } },
  { id: "meguri", name: "外湯めぐり周遊", icon: "🎫", blurb: "與周邊溫泉設施的周遊券。", days: 14, perRoom: vScale(6_000), boost: { group: 1.4, senior: 1.32, inbound: 1.24 } },
  { id: "joshi", name: "女子旅プラン", icon: "💐", blurb: "甜點、美肌湯與浴衣選擇。", days: 14, perRoom: vScale(6_000), boost: { women: 1.64, couple: 1.16 } },
  { id: "workation", name: "ワーケーション長期住宿", icon: "💻", blurb: "平日長住＋會議室使用。", days: 14, perRoom: vScale(6_000), boost: { biz: 1.72 } },
  { id: "bridal", name: "記念日・結婚紀念", icon: "💍", blurb: "紀念日蛋糕與貸切風呂。", days: 14, perRoom: vScale(6_000), boost: { couple: 1.48, senior: 1.16 } },
];
export const CAMP_BY_ID: Record<string, CampaignDef> = Object.fromEntries(CAMPAIGNS.map((c) => [c.id, c]));
export const CAMP_COOLDOWN = 30;
export const campReady = (h: Pick<HotelDeep, "campLast">, id: string, day: number): boolean => (h.campLast?.[id] ?? -999) + CAMP_COOLDOWN <= day;
export const campCost = (def: CampaignDef, rooms: number): number => Math.round(def.perRoom * rooms);
/** 進行中企劃對某客群、某抵達日的需求倍率 */
export function campMult(h: Pick<HotelDeep, "camp">, seg: SegId, day: number): number {
  let m = 1;
  for (const c of h.camp ?? []) if (day >= c.from && day < c.until) m *= CAMP_BY_ID[c.id]?.boost[seg] ?? 1;
  return m;
}
/** 常客的需求倍率（每位 +0.6%，上限 +12%） */
export const regsMult = (h: Pick<HotelDeep, "regs">): number => 1 + Math.min(0.12, 0.006 * (h.regs ?? 0));
/** 臨時需求變動與取消率變動 */
export const modDemand = (h: Pick<HotelDeep, "mod">, day: number): number => (h.mod && day < h.mod.until ? 1 + h.mod.dem : 1);
export const modCancel = (h: Pick<HotelDeep, "mod">, day: number): number => (h.mod && day < h.mod.until ? h.mod.cancel : 0);

// ───────── 每日／每週目標與成就 ─────────
export interface GoalDef {
  id: string;
  name: string;
  hint: string;
  pts: number;
}
export const GOALS_DAILY: GoalDef[] = [
  { id: "occ80", name: "住房率 ≥ 80%", hint: "當日住房率", pts: 2 },
  { id: "adrUp", name: "ADR 比昨天高 3%", hint: "客房平均單價", pts: 2 },
  { id: "meal60", name: "附餐率 ≥ 60%", hint: "在住房間中含餐的比例", pts: 2 },
  { id: "noBad", name: "沒有重大客訴", hint: "今天沒有任何一筆評價低於 2 星", pts: 1 },
  { id: "water", name: "浴槽水質 ≥ 85", hint: "浴槽水質", pts: 2 },
  { id: "revpar", name: "RevPAR 達階段目標", hint: "目標 = ¥6,000 + ¥1,800 × 旅館格", pts: 2 },
  { id: "lowCancel", name: "取消率 ≤ 5%", hint: "抵達預約中的取消比例", pts: 1 },
  { id: "fancy", name: "高級餐方案 ≥ 30%", hint: "在住房間中有二食以上的比例", pts: 2 },
  { id: "direct40", name: "直客比 ≥ 40%", hint: "在住房間中直客通路的比例", pts: 1 },
  { id: "cover", name: "人力覆蓋全部 ≥ 85%", hint: "所有職位的人力覆蓋", pts: 1 },
  { id: "gop", name: "GOP 為正", hint: "當日營收減成本", pts: 1 },
  { id: "dayvisit", name: "日歸り客 ≥ 15 人", hint: "當日日歸り入浴人數", pts: 1 },
];
export const GOALS_WEEKLY: GoalDef[] = [
  { id: "rgi105", name: "週 RGI ≥ 105", hint: "RevPAR 對同地區競爭旅館", pts: 6 },
  { id: "rate42", name: "週平均評分 ≥ 4.2", hint: "評分", pts: 4 },
  { id: "weekend", name: "週末連 2 天住房率 ≥ 90%", hint: "假日住房率", pts: 4 },
  { id: "cancel8", name: "週取消率 < 8%", hint: "取消／抵達", pts: 4 },
  { id: "gop20", name: "週 GOP 率 ≥ 20%", hint: "GOP／營收", pts: 4 },
  { id: "noEvent", name: "整週沒有事件", hint: "沒有新事件發生", pts: 4 },
];
export const DAILY_PICK = 3;
export const DAILY_CAP = 6;
export const POINTS_REP = 15;
export const POINTS_TRAIN = 10;

export interface AchDef {
  id: string;
  name: string;
  icon: string;
  hint: string;
}
export const ACHIEVEMENTS: AchDef[] = [
  { id: "first", name: "初夜", icon: "🌙", hint: "迎來第一位住客" },
  { id: "full", name: "滿室", icon: "🈵", hint: "首次住房率 100%" },
  { id: "k1", name: "千夜", icon: "🛏️", hint: "累計 1,000 間夜" },
  { id: "k10", name: "萬夜", icon: "🏯", hint: "累計 10,000 間夜" },
  { id: "yumori", name: "湯守", icon: "♨️", hint: "連 30 天浴槽水質 ≥ 85" },
  { id: "meito", name: "名湯", icon: "🏔️", hint: "旅館格達 S6" },
  { id: "star5", name: "星五", icon: "🌟", hint: "旅館格達 S7" },
  { id: "seasons", name: "四季巡禮", icon: "🍃", hint: "春夏秋冬四季企劃各做過一次" },
  { id: "regs10", name: "摯友", icon: "🤝", hint: "常客達 10 位" },
  { id: "safe365", name: "無事故一年", icon: "🛡️", hint: "365 天沒有重大事故" },
  { id: "rainy", name: "梅雨黑字", icon: "☔", hint: "6 月整月 GOP 為正" },
  { id: "shelter", name: "避難所", icon: "⛑️", hint: "颱風時避難延住 3 次" },
  { id: "allseg", name: "八方美人", icon: "🎎", hint: "一個月內服務過全部 7 種客群" },
  { id: "honest", name: "偽りなし", icon: "✅", hint: "掛著かけ流し招牌 180 天以上且從未被舉報" },
  { id: "celeb3", name: "名士の宿", icon: "🕶️", hint: "保密接待名人 3 次" },
];
export const ACH_BY_ID: Record<string, AchDef> = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, a]));

/** 每天從 12 項抽 3 項：只用（日, 鹽）雜湊 */
export function dailyGoalIds(day: number, salt: number): string[] {
  const ids = GOALS_DAILY.map((g) => g.id);
  const out: string[] = [];
  let x = (Math.imul(day + 1, 0x9e3779b1) ^ salt) >>> 0;
  while (out.length < DAILY_PICK) {
    x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) >>> 0;
    x = Math.imul(x ^ (x >>> 12), 0x297a2d39) >>> 0;
    x = (x ^ (x >>> 15)) >>> 0;
    out.push(ids.splice(x % ids.length, 1)[0]!);
  }
  return out;
}
export const monthIndex = (day: number): number => {
  const c = calendarDay(day);
  return c.y * 12 + (c.m - 1);
};
