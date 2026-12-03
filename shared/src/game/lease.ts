import { CATEGORY_BY_ID, TICKS_PER_DAY, freshnessUpkeepPerDay } from "./data";
import { spanDraw, spanFactor, type Span } from "./floor";
import type { CategoryGroup, MallState, Tenant } from "./types";

// 出租招商：品牌洽談 → 簽約 → 租戶自己裝修與營運 → 每日收租金與營業額抽成。
// 租戶有滿意度：太貴、沒客人、館內髒亂都會讓他們想走；租約到期時可以續約。

/** 出租功能：商場 Lv.3 開放（或用旗標強制開關） */
export function leaseEnabled(s: Pick<MallState, "flags" | "level">): boolean {
  return s.flags["feature:lease"] === true || s.level >= LEASE_MIN_LEVEL;
}

/** 招商開放等級：Lv.1 就能主動邀約，但 Lv.1–2 品牌不會主動上門、邀約又貴又弱（見 PASSIVE_LEASE_LEVEL） */
export const LEASE_MIN_LEVEL = 1;
/** 商場到這個等級，才有品牌主動上門洽談（之前只能自己付洽談費邀約） */
export const PASSIVE_LEASE_LEVEL = 3;
/** 還沒到被動洽談等級時的劣勢：洽談費 ×1.5、邀來的品牌知名度 ×0.75（原 0.9） */
export const EARLY_INVITE_FEE_MULT = 1.5;
export const EARLY_INVITE_FAME_MULT = 0.75;
export function passiveLeaseEnabled(s: Pick<MallState, "flags" | "level">): boolean {
  return s.flags["feature:lease"] === true || s.level >= PASSIVE_LEASE_LEVEL;
}
export const CANDIDATE_MAX = 4;
/** 一次邀約最多回覆幾家（只能簽其中一家） */
export const INVITE_CHOICES = 3;
export const CANDIDATE_TTL = 6 * TICKS_PER_DAY;
/** 租戶自己裝修的時間（約 4 遊戲小時） */
export const FITOUT_TICKS = 48;
export const LEASE_TERMS = [30, 60, 90] as const;
export const RENEWAL_TTL = 2 * TICKS_PER_DAY;
/** 到期前幾天就能談續約（新租期與新租金從原租期結束後開始） */
export const RENEW_EARLY_DAYS = 10;
/** 提前解約的違約金：剩餘租期租金的 30% */
export const TERMINATE_PENALTY = 0.3;
/** 簽約鎖定期：租期的 1/4（至少 5 天）。鎖定期內玩家不能提前解約；過了鎖定期才能解約，並付違約金 */
export const LEASE_LOCK_FRACTION = 0.25;
export function leaseLockDays(termDays: number): number {
  return Math.max(5, Math.round(termDays * LEASE_LOCK_FRACTION));
}
/** 主動招商（發出邀約）：洽談費＝行情租金 × 幾天；品牌過 1.5 遊戲日才回覆；邀約數量不限（同一業態一次一個） */
export const INVITE_FEE_DAYS = 3;
export const INVITE_DELAY = Math.round(1.5 * TICKS_PER_DAY);
/** 主動邀來的品牌知名度打的折（想要好品牌要靠升級與口碑） */
export const INVITE_FAME_MULT = 0.9;
/** 大店租戶：容量與吸客力都放大，租金與滿意度的營收基準也跟著放大（span 缺＝1 格，倍率 1） */
export function leaseSpanMult(span: Span | undefined, category: string): number {
  return !span || span === 1 ? 1 : spanFactor(span) * spanDraw(span, category);
}
export function inviteFee(category: string, span?: Span, level = PASSIVE_LEASE_LEVEL): number {
  const early = level < PASSIVE_LEASE_LEVEL ? EARLY_INVITE_FEE_MULT : 1;
  return Math.round((marketRent(category) * leaseSpanMult(span, category) * INVITE_FEE_DAYS * early) / 100) * 100;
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
/** 租戶覺得租金＋抽成「不重」的上限（占它營收的比例），超過才開始扣滿意度（2026-12：0.36 → 0.45） */
export const LEASE_BURDEN_OK = 0.45;
/** 租戶平均營收約為基準的幾成（估算用；有 TENANT_BOOST 後實測約 1.3–2.2） */
const TENANT_REV_FACTOR = 1.5;
/**
 * 各業態租戶實測營收 ÷ 基準營收（`server/src/bots/tenantrevsweep.ts`：Lv.3、知名度 55、滿意度 90，取 24 天後 10 天均值）。
 * 差很大（行李寄放 0.5、美甲 3.8），租金與負擔估算要照業態走，不然冷門業態的租戶會被租金壓垮撤櫃。沒量過的業態用 TENANT_REV_FACTOR。
 */
export const TENANT_REV_RATIO: Record<string, number> = {
  ramen: 2.59, takoyaki: 2.45, kushikatsu: 1.81, kissaten: 2.08, grocery: 1.17, udon: 2.18, bubble_tea: 1.25,
  sweets: 2.43, curry: 2.05, gyoza: 1.85, onigiri: 1.51, taiyaki: 1.98, oden: 1.97, soba: 1.70, bakery: 1.85,
  karaage: 2.42, juice_bar: 1.88, fashion: 2.54, drugstore: 2.11, select_shop: 2.21, brunch: 2.31,
  italian: 1.91, fastfood: 1.56, convenience: 1.63, cosmetics: 2.60, shoes: 2.58, accessory: 2.61,
  toy_store: 2.22, florist: 2.72, kids_play: 1.32, arcade_vr: 1.64, karaoke: 1.65, claw: 1.51,
  escape_room: 2.00, live_house: 1.12, craft_studio: 1.71, electronics: 2.11, bookstore: 3.43, stationery: 2.47,
  popup: 3.20, camera: 1.01, anime_goods: 1.63, gamestore: 2.32, vinyl: 2.90, art_gallery: 2.43, gym: 2.03,
  spa: 2.62, clinic: 3.31, salon: 3.77, daycare: 2.26, laundry: 2.97, nail: 3.91, yoga: 1.76, dental: 2.74,
  cram_school: 1.98, photo_studio: 2.74, repair: 2.37, yakiniku: 2.72, sushi: 2.78, izakaya: 2.15, bar: 1.86,
  fine_dining: 1.15, hotpot: 3.40, tonkatsu: 3.07, craft_beer: 1.46, unagi: 2.21, wine_bar: 1.63,
  teppanyaki: 1.90, kaiseki: 1.33, observatory: 1.40, food_truck: 2.69, flea_market: 2.49, beer_garden: 1.81,
  coworking: 1.55, travel_agency: 3.37, luggage: 0.61, print_shop: 1.72,
};
export const tenantRevRatio = (category: string): number => TENANT_REV_RATIO[category] ?? TENANT_REV_FACTOR;
/** 平均抽成（8–14% 隨機的中間值，估算用） */
const AVG_COMMISSION = 0.11;
/**
 * 招商現金收入（租金＋抽成）的目標：自營日利潤估算的幾成。
 * 整體目標＝自營比招商多 10–15%（含下面的品牌帶客紅利），所以現金部分允許落後得比 15% 多。
 * 高毛利業態會被租戶負擔上限（LEASE_BURDEN_OK）卡住，現金比例更低，差距由帶客紅利補。
 */
export const LEASE_CASH_TARGET = 1.3;
/** 行情租金水準（平衡值；招商要讓直營稍微比較賺） */
export const LEASE_RENT_LEVEL = 0.6;

/** 品牌帶客：營運中的招商品牌依知名度替「整座商場」拉客——全部客群的到客量一起上升（自營店、租戶店都受惠）。合計上限 cap */
export const TENANT_PULL = { per: 0.07, cap: 0.35 } as const;
/** 單一租戶的拉客力：知名度越高越強；大店略強；滿意度低（< 50）時打折 */
export function tenantPullOf(fame: number, satisfaction: number, span: Span | undefined = 1): number {
  const sat = Math.max(0, Math.min(1, satisfaction / 50));
  return TENANT_PULL.per * (fame / 100) * sat * (span && span > 1 ? 1.5 : 1);
}
/** 全商場到客量倍率（1～1+cap） */
export function tenantTrafficMult(tenants: { fame: number; satisfaction: number; span?: Span }[]): number {
  let m = 0;
  for (const t of tenants) m += tenantPullOf(t.fame, t.satisfaction, t.span);
  return 1 + Math.min(TENANT_PULL.cap, m);
}

/** 招商店家本身的營收加成：品牌自帶客流（吸客力）與較大的接待量（容量）。只對簽約租戶，不含自己轉出租的店 */
export const TENANT_BOOST = { draw: 1.3, capacity: 1.6 } as const;

/**
 * 行情租金：讓「租金＋平均抽成」約等於自營日利潤估算的 LEASE_CASH_TARGET 倍，
 * 但租戶的總負擔不超過營收的 LEASE_BURDEN_OK（不然租戶沒利潤、會撤櫃）。
 */
export function marketRent(category: string): number {
  const rev = baselineRevenue(category);
  const c = CATEGORY_BY_ID[category];
  if (!c || rev <= 0) return 0;
  const ratio = tenantRevRatio(category);
  const commissionPart = AVG_COMMISSION * rev * ratio;
  const direct = rev * (1 - c.costRatio) - c.wage - freshnessUpkeepPerDay(1);
  const byTarget = LEASE_CASH_TARGET * direct - commissionPart;
  const byBurden = LEASE_BURDEN_OK * rev * ratio - commissionPart;
  // 不設營收比例下限：低毛利業態硬抬租金會讓招商現金超過自營，違反「自營略多」
  const rent = Math.max(1000, Math.min(byTarget, byBurden));
  return Math.max(1000, Math.round((rent * LEASE_RENT_LEVEL) / 100) * 100);
}

/** 自己經營這個業態一間店一天大約賺多少（毛利 − 店員薪資，一級店；不含建置費與進貨週轉金、水電） */
export function directDailyEstimate(category: string, span?: Span): number {
  const c = CATEGORY_BY_ID[category];
  if (!c) return 0;
  return Math.round(baselineRevenue(category) * leaseSpanMult(span, category) * (1 - c.costRatio) - c.wage - freshnessUpkeepPerDay(1));
}

/** 招商這個業態一天大約收多少（租金＋抽成；不用建置、不用人手、不用進貨） */
export function leaseDailyEstimate(category: string, rent: number, commission: number, span?: Span): number {
  return Math.round(rent + commission * baselineRevenue(category) * leaseSpanMult(span, category) * tenantRevRatio(category));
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

// ───────── 租戶違約：負評太多或出事，房東可以無償提前解約 ─────────
/** 看最近幾天的紀錄 */
export const BREACH_WINDOW_DAYS = 7;
/** 視窗內累積幾點就算違約 */
export const BREACH_POINTS = 4;
export type TenantStrikeKind = "complaint" | "review" | "lawsuit";
/** 一件客訴／一則差評 1 點；惹上法律糾紛直接達標 */
export const STRIKE_POINTS: Record<TenantStrikeKind, number> = { complaint: 1, review: 1, lawsuit: BREACH_POINTS };

export function tenantStrikes(t: Pick<Tenant, "strikes">, tick: number) {
  const recent = (t.strikes ?? []).filter((x) => tick - x.tick < BREACH_WINDOW_DAYS * TICKS_PER_DAY);
  const count = (k: TenantStrikeKind) => recent.filter((x) => x.kind === k).length;
  const points = recent.reduce((a, x) => a + STRIKE_POINTS[x.kind], 0);
  return { complaints: count("complaint"), reviews: count("review"), lawsuits: count("lawsuit"), points, breach: points >= BREACH_POINTS };
}
