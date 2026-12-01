import { CATEGORY_BY_ID, TICKS_PER_DAY } from "./data";
import { spanDraw, spanFactor, type Span } from "./floor";
import type { CategoryGroup, MallState } from "./types";

// 出租招商：品牌洽談 → 簽約 → 租戶自己裝修與營運 → 每日收租金與營業額抽成。
// 租戶有滿意度：太貴、沒客人、館內髒亂都會讓他們想走；租約到期時可以續約。

/** 出租功能：商場 Lv.3 開放（或用旗標強制開關） */
export function leaseEnabled(s: Pick<MallState, "flags" | "level">): boolean {
  return s.flags["feature:lease"] === true || s.level >= LEASE_MIN_LEVEL;
}

export const LEASE_MIN_LEVEL = 3;
export const CANDIDATE_MAX = 4;
export const CANDIDATE_TTL = 6 * TICKS_PER_DAY;
/** 租戶自己裝修的時間（約 4 遊戲小時） */
export const FITOUT_TICKS = 48;
export const LEASE_TERMS = [30, 60, 90] as const;
export const RENEWAL_TTL = 2 * TICKS_PER_DAY;
/** 提前解約的違約金：剩餘租期租金的 30% */
export const TERMINATE_PENALTY = 0.3;
/** 簽約鎖定期：租期的 1/4（至少 5 天）。鎖定期內玩家不能提前解約；過了鎖定期才能解約，並付違約金 */
export const LEASE_LOCK_FRACTION = 0.25;
export function leaseLockDays(termDays: number): number {
  return Math.max(5, Math.round(termDays * LEASE_LOCK_FRACTION));
}
/** 主動招商（發出邀約）：洽談費＝行情租金 × 幾天；品牌過 1.5 遊戲日才回覆；同時最多幾個邀約 */
export const INVITE_FEE_DAYS = 3;
export const INVITE_DELAY = Math.round(1.5 * TICKS_PER_DAY);
export const INVITE_MAX = 2;
/** 主動邀來的品牌知名度打的折（想要好品牌要靠升級與口碑） */
export const INVITE_FAME_MULT = 0.9;
/** 大店租戶：容量與吸客力都放大，租金與滿意度的營收基準也跟著放大（span 缺＝1 格，倍率 1） */
export function leaseSpanMult(span: Span | undefined, category: string): number {
  return !span || span === 1 ? 1 : spanFactor(span) * spanDraw(span, category);
}
export function inviteFee(category: string, span?: Span): number {
  return Math.round((marketRent(category) * leaseSpanMult(span, category) * INVITE_FEE_DAYS) / 100) * 100;
}

/** 自營店店名長度上限 */
export const SHOP_NAME_MAX = 12;

/** 整理店名：去頭尾空白、壓縮連續空白、拿掉控制字元；不合格回 null */
export function cleanShopName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = raw.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim();
  return t.length >= 1 && [...t].length <= SHOP_NAME_MAX ? t : null;
}
export const LOW_SAT = 30;
export const LOW_SAT_DAYS = 4;

/** 租戶自己升級店面：客人超過容量（流失比例 ≥ overRatio 且 ≥ minLost 組）連續 days 天、滿意度夠、租約還剩 minTermDays 天以上，
 *  租戶自己出錢翻新（不花房東的錢），完工前就把每日租金調高 rentUp。 */
export const TENANT_UPGRADE = { overRatio: 0.12, minLost: 5, days: 3, minTermDays: 10, minSat: 50, rentUp: 0.08 } as const;
export const MAX_LEASE_LOG = 20;
/** 還價：租金加幾成。越高被拒的機率越大 */
export const COUNTER_STEPS = [1.1, 1.2, 1.3] as const;

/** 這個業態一間店一天大約賣多少（招商談租金的基準） */
export function baselineRevenue(category: string): number {
  const c = CATEGORY_BY_ID[category];
  return c ? c.refPrice * c.baseCapacity * 90 : 0;
}

/**
 * 行情租金占基準營收的比例（2026-12：10% → 26%）。
 * 招商是零資本、零人手、零庫存的收入，行情要讓「低毛利業態招商比自營賺、高毛利業態自營賺更多」。
 */
export const LEASE_RENT_RATIO = 0.26;
/** 租戶覺得租金＋抽成「不重」的上限（占它營收的比例），超過才開始扣滿意度 */
export const LEASE_BURDEN_OK = 0.36;
/** 租戶平均營收約為基準的幾成（估算用） */
const TENANT_REV_FACTOR = 0.9;

/** 行情租金：基準營收的 26% */
export function marketRent(category: string): number {
  return Math.round((baselineRevenue(category) * LEASE_RENT_RATIO) / 100) * 100;
}

/** 自己經營這個業態一間店一天大約賺多少（毛利 − 店員薪資，一級店；不含建置費與進貨週轉金、水電） */
export function directDailyEstimate(category: string, span?: Span): number {
  const c = CATEGORY_BY_ID[category];
  if (!c) return 0;
  return Math.round(baselineRevenue(category) * leaseSpanMult(span, category) * (1 - c.costRatio) - c.wage);
}

/** 招商這個業態一天大約收多少（租金＋抽成；不用建置、不用人手、不用進貨） */
export function leaseDailyEstimate(category: string, rent: number, commission: number, span?: Span): number {
  return Math.round(rent + commission * baselineRevenue(category) * leaseSpanMult(span, category) * TENANT_REV_FACTOR);
}

const PREFIX = [
  "七福", "月見", "天空", "光明", "朝日", "金鯱", "福丸", "星野", "碧海", "雲井", "春日", "銀杏", "櫻坂", "紅葉", "霓虹", "浪花", "海風", "晴空", "白山", "松風",
  "青葉", "夕凪", "千代", "若草", "常盤", "寶來", "竹下", "葵", "梅鉢", "鶴屋", "港町", "初音", "明石", "天神", "百合", "花扇", "暖簾", "太陽", "彩雲", "瑠璃",
  "桐生", "楓", "三日月", "朱雀", "舞鶴", "飛鳥", "八千代", "芙蓉", "霞", "凜", "和泉", "蒼", "雪華", "茜", "岬", "燈", "萬福", "琥珀", "翡翠", "雙葉",
];
const CORE: Record<CategoryGroup, string[]> = {
  food: ["食堂", "小路", "亭", "屋", "橫丁", "茶房", "本舖", "酒場", "廚房", "家", "庵", "軒"],
  retail: ["商店", "工房", "選物", "雜貨舖", "屋", "百貨", "堂", "商會", "舖", "市"],
  entertainment: ["樂園", "俱樂部", "劇場", "遊藝館", "會館", "廣場", "基地", "天地"],
  service: ["堂", "館", "工作室", "療室", "舍", "所", "庵", "之間"],
};
export const BRAND_PREFIX = PREFIX;

/** 用種子挑一個虛構品牌名（呼叫端負責避開重複） */
export function brandName(group: CategoryGroup, a: number, b: number): string {
  const cores = CORE[group];
  return `${PREFIX[a % PREFIX.length]}${cores[b % cores.length]}`;
}

export function leaseRemainingRent(rent: number, endTick: number, tick: number): number {
  return Math.max(0, Math.ceil((endTick - tick) / TICKS_PER_DAY)) * rent;
}
