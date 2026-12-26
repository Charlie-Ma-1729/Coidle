import { CATEGORY_BY_ID, TICKS_PER_DAY, freshnessUpkeepPerDay } from "./data";
import type { Span } from "./floor";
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
/**
 * 2 格大店租戶的營收 ÷ 1 格租戶的營收（實測：`server/src/bots/spanrev` 的做法，商場 Lv.3、知名度 55、滿意度 90，
 * 同一組業態 1 格與 2 格各跑 3 個種子取平均，再略往上取整）。
 * 營收的瓶頸是客流不是容量，所以遠小於「容量 ×2 × 吸客力 ×1.5 ＝ 3」；舊版直接乘 3，KTV 大店租金負擔比 73–85%、租戶賺不到錢。
 * 正式商場 16 的 KTV 實際日營收約 ¥170–310 萬，和實測（¥200–250 萬）一致。
 * 沒列的業態用 SPAN2_REV_DEFAULT。改了租戶加成、需求或大店規則後要重量。
 */
export const SPAN2_REV: Record<string, number> = {
  grocery: 1.25, kids_play: 1.65, arcade_vr: 1.3, karaoke: 1.3, claw: 1.25, electronics: 1.15, camera: 1.3, art_gallery: 1.35, gym: 1.4,
};
export const SPAN2_REV_DEFAULT = 1.3;

/** 大店租戶的營收（與租金、滿意度營收基準）是 1 格的幾倍（span 缺＝1 格，倍率 1；4 格目前不開放，照 2 格倍率的平方估） */
export function leaseSpanMult(span: Span | undefined, category: string): number {
  if (!span || span === 1) return 1;
  const r2 = SPAN2_REV[category] ?? SPAN2_REV_DEFAULT;
  return span === 2 ? r2 : r2 * r2;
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
  ramen: 2.81, takoyaki: 2.65, kushikatsu: 1.91, kissaten: 2.35, grocery: 1.29, udon: 2.56, bubble_tea: 1.53,
  sweets: 2.64, curry: 2.22, gyoza: 1.96, onigiri: 1.59, taiyaki: 2.17, oden: 2.32, soba: 1.82, bakery: 1.97,
  karaage: 2.57, juice_bar: 2.03, fashion: 2.69, drugstore: 2.28, select_shop: 2.42, brunch: 2.46,
  italian: 2.26, fastfood: 1.67, convenience: 1.96, cosmetics: 2.70, shoes: 2.69, accessory: 2.63,
  toy_store: 2.28, florist: 2.84, kids_play: 1.41, arcade_vr: 1.73, karaoke: 1.96, claw: 1.57,
  escape_room: 2.13, live_house: 1.15, craft_studio: 1.97, electronics: 2.19, bookstore: 3.47, stationery: 2.51,
  popup: 3.26, camera: 1.02, anime_goods: 1.70, gamestore: 2.42, vinyl: 2.89, art_gallery: 2.56, gym: 2.06,
  spa: 2.71, clinic: 3.42, salon: 3.82, daycare: 2.31, laundry: 2.96, nail: 3.91, yoga: 1.60, dental: 2.78,
  cram_school: 2.11, photo_studio: 2.79, repair: 2.54, yakiniku: 2.83, sushi: 2.90, izakaya: 2.45, bar: 1.97,
  fine_dining: 1.35, hotpot: 3.51, tonkatsu: 3.21, craft_beer: 1.55, unagi: 2.21, wine_bar: 1.75,
  teppanyaki: 2.09, kaiseki: 1.50, observatory: 1.45, food_truck: 2.79, flea_market: 2.57, beer_garden: 1.00,
  yatai: 2.66, rooftop_cafe: 1.90, planetarium: 1.80, petting_zoo: 2.13, garden_market: 1.84, coworking: 1.64,
  travel_agency: 3.75, luggage: 0.54, print_shop: 1.34, language_school: 1.88, quick_massage: 1.83,
  tax_office: 2.37, mobile_shop: 3.63, suit_tailor: 2.86, bank_branch: 2.86, insurance_shop: 2.79, ev_charging: 2.31,
};
export const tenantRevRatio = (category: string): number => TENANT_REV_RATIO[category] ?? TENANT_REV_FACTOR;
/** 平均抽成（8–14% 隨機的中間值，估算用） */
const AVG_COMMISSION = 0.11;
/**
 * 招商現金收入（租金＋抽成）的目標：自營日利潤估算（實測營收）的幾成。
 * 2026-12-04：每個業態自營都要比招商高一點點（約一成）。
 */
export const LEASE_CASH_TARGET = 0.9;
/** 用 11% 抽成算出來的固定租金不到招商收入的 LEASE_LOW_RENT_SHARE（3C、相機、遊戲、超市、便利商店），就降抽成、讓固定租金占 LEASE_MIN_RENT_SHARE；其他業態照原算法 */
export const LEASE_LOW_RENT_SHARE = 0.15;
export const LEASE_MIN_RENT_SHARE = 0.35;

/** 招商收入的目標金額與這個業態的平均抽成 */
function leaseSplit(category: string): { target: number; commission: number; tenantRev: number } {
  const tenantRev = baselineRevenue(category) * tenantRevRatio(category);
  const target = Math.max(0, Math.min(LEASE_CASH_TARGET * directDailyEstimate(category), LEASE_BURDEN_OK * tenantRev));
  const room = tenantRev > 0 ? Math.floor((target * (1 - LEASE_MIN_RENT_SHARE) * 100) / tenantRev) / 100 : 0;
  const low = target - AVG_COMMISSION * tenantRev < LEASE_LOW_RENT_SHARE * target;
  return { target, commission: low ? Math.min(AVG_COMMISSION, Math.max(0.01, room)) : AVG_COMMISSION, tenantRev };
}

/** 這個業態的行情平均抽成（多數是 11%，薄利高單價業態較低） */
export const leaseCommission = (category: string): number => leaseSplit(category).commission;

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
 * 行情租金：讓「租金＋行情抽成」約等於自營日利潤估算的 LEASE_CASH_TARGET 倍，
 * 且租戶的總負擔不超過營收的 LEASE_BURDEN_OK（不然租戶沒利潤、會撤櫃）。
 */
export function marketRent(category: string): number {
  if (!CATEGORY_BY_ID[category] || baselineRevenue(category) <= 0) return 0;
  const { target, commission, tenantRev } = leaseSplit(category);
  return Math.max(1000, Math.round((target - commission * tenantRev) / 100) * 100);
}

/** 事業品牌進駐的行情租金：沿用原本的算法（固定抽 11%、用基準營收估自營）。招商租戶的 marketRent 改低於自營後，進駐店的收支是照這個調的，不能跟著動。 */
export function entryMarketRent(category: string): number {
  const rev = baselineRevenue(category);
  const c = CATEGORY_BY_ID[category];
  if (!c || rev <= 0) return 0;
  const tenantRev = rev * tenantRevRatio(category);
  const commissionPart = AVG_COMMISSION * tenantRev;
  const direct = rev * (1 - c.costRatio) - c.wage - freshnessUpkeepPerDay(1);
  const rent = Math.max(1000, Math.min(1.3 * direct - commissionPart, LEASE_BURDEN_OK * tenantRev - commissionPart));
  return Math.max(1000, Math.round((rent * 0.6) / 100) * 100);
}

/** 各業態自營一級店實測營收 ÷ 基準營收（`server/src/bots/directrevsweep.ts`，條件同 TENANT_REV_RATIO；超市、便利商店調毛利前量的，營收不受成本比例影響）。「比一比」估算與行情租金都用它。沒量過的當 1。 */
export const DIRECT_REV_RATIO: Record<string, number> = {
  ramen: 1.40, takoyaki: 1.22, kushikatsu: 1.09, kissaten: 1.22, grocery: 0.82, udon: 1.30,
  bubble_tea: 0.91, sweets: 1.27, curry: 1.22, gyoza: 1.08, onigiri: 1.03, taiyaki: 1.05,
  oden: 1.20, soba: 1.04, bakery: 1.05, karaage: 1.19, juice_bar: 1.14, fashion: 1.20,
  drugstore: 1.21, select_shop: 1.08, brunch: 1.24, italian: 1.18, fastfood: 0.94, convenience: 0.97,
  cosmetics: 1.36, shoes: 1.17, accessory: 1.29, toy_store: 1.13, florist: 1.41, kids_play: 0.85,
  arcade_vr: 1.05, karaoke: 1.15, claw: 1.08, escape_room: 1.18, live_house: 0.73, craft_studio: 1.01,
  electronics: 1.06, bookstore: 1.57, stationery: 1.23, popup: 1.46, camera: 0.57, anime_goods: 0.98,
  gamestore: 1.19, vinyl: 1.28, art_gallery: 1.31, gym: 1.17, spa: 1.26, clinic: 1.43,
  salon: 1.53, daycare: 1.15, laundry: 1.44, nail: 1.56, yoga: 1.08, dental: 1.27,
  cram_school: 1.10, photo_studio: 1.25, repair: 1.30, yakiniku: 1.39, sushi: 1.43, izakaya: 1.26,
  bar: 1.14, fine_dining: 0.72, hotpot: 1.57, tonkatsu: 1.47, craft_beer: 0.99, unagi: 1.15,
  wine_bar: 1.03, teppanyaki: 1.15, kaiseki: 0.85, observatory: 0.97, food_truck: 1.13, flea_market: 1.19,
  beer_garden: 0.67, yatai: 1.25, rooftop_cafe: 1.08, planetarium: 1.04, petting_zoo: 1.15, garden_market: 1.01,
  coworking: 0.96, travel_agency: 1.52, luggage: 0.38, print_shop: 0.86, language_school: 1.06, quick_massage: 1.05,
  tax_office: 1.17, mobile_shop: 1.53, suit_tailor: 1.21, bank_branch: 1.31, insurance_shop: 1.11, ev_charging: 1.32,
};

/** 自己經營這個業態一間店一天大約賺多少（毛利 − 店員薪資，一級店；不含建置費與進貨週轉金、水電） */
export function directDailyEstimate(category: string, span?: Span): number {
  const c = CATEGORY_BY_ID[category];
  if (!c) return 0;
  return Math.round(baselineRevenue(category) * leaseSpanMult(span, category) * (DIRECT_REV_RATIO[category] ?? 1) * (1 - c.costRatio) - c.wage - freshnessUpkeepPerDay(1));
}

/** 招商這個業態一天大約收多少（租金＋抽成；不用建置、不用人手、不用進貨） */
export function leaseDailyEstimate(category: string, rent: number, commission: number, span?: Span): number {
  return Math.round(rent + commission * baselineRevenue(category) * leaseSpanMult(span, category) * tenantRevRatio(category));
}

/** 品牌開價的上限：估算的招商收入不超過自營估算的幾成（知名度低、亂數高的開價也一樣） */
export const LEASE_OFFER_CAP = 0.97;

/** 品牌開價：抽成先按業態行情縮放，再壓到上限內（先降租金，最低 ¥1,000，還超過再降抽成）。還價（counter）是玩家自己談的，不受此限。 */
export function capLeaseOffer(category: string, rent: number, commission: number, span?: Span): { rent: number; commission: number } {
  commission = Math.max(0.01, Math.round((commission * leaseCommission(category) * 100) / AVG_COMMISSION) / 100);
  const cap = LEASE_OFFER_CAP * directDailyEstimate(category, span);
  const over = leaseDailyEstimate(category, rent, commission, span) - cap;
  if (over <= 0) return { rent, commission };
  const r = Math.max(1000, Math.floor((rent - over) / 100) * 100);
  const tenantRev = leaseDailyEstimate(category, 0, 1, span);
  const c = Math.min(commission, Math.max(0.01, Math.floor(((cap - r) / tenantRev) * 100) / 100));
  return { rent: r, commission: c };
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
