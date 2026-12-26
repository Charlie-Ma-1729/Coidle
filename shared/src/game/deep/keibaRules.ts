// 賽馬事業的經營內容：看台、廄舍與招主、繁殖牧場、美食層（沿用商場的餐飲業態）、停車接駁、活動。全是純資料與純函式。
import { CATEGORIES, CATEGORY_BY_ID, PRICE_TOLERANCE, SHOP_LEVEL_DRAW } from "../data";
import { vScale } from "../economy";
import { isHostDay, type KeibaSite } from "../keiba/venue";
import { rnd01, strHash } from "../keiba/race";
import type { GDay, GState } from "../ventureKit";

export interface KeibaShop {
  slot: number;
  category: string;
  level: 1 | 2 | 3;
  mode: "direct" | "lease";
  price: number;
}
export interface KeibaFoal {
  id: number;
  stallion: string;
  dam: string;
  /** 成長完成的遊戲日 */
  ready: number;
  /** 素質 0–1，出生時決定 */
  quality: number;
}
export interface KeibaBirth {
  id: number;
  stallion: string;
  dam: string;
  quality: number;
}
export interface KeibaState {
  site?: KeibaSite;
  trainers?: string[];
  shops?: KeibaShop[];
  foals?: KeibaFoal[];
  /** 下一匹幼駒的流水號 */
  nextFoal?: number;
  /** 拍賣或寄養後要登記進名冊的馬（伺服器取走後清空） */
  outbox?: KeibaBirth[];
  /** 留在自家廄舍寄養的自產馬 */
  homebred?: number;
  /** 下一個開賽日要辦的活動 */
  promo?: string | null;
  /** 有空的繁殖母馬自動配這匹種公馬，幼駒成長完自動拍賣（離線不用顧） */
  auto?: string | null;
}

export const keibaOf = (v: { deep?: Record<string, unknown> }): KeibaState => (v.deep?.keiba ?? {}) as KeibaState;

// ── 廄舍 ──
export interface Trainer {
  id: string;
  name: string;
  good: string;
  /** 每日薪資（原始值，實際 ×vScale） */
  salary: number;
  /** 吸引馬主寄養的匹數 */
  appeal: number;
  /** 自產馬素質加成 */
  boost: number;
}
export const TRAINERS: Trainer[] = [
  { id: "sakai", name: "坂井 孝", good: "短距離", salary: 2500, appeal: 40, boost: 0.03 },
  { id: "mori", name: "森田 和美", good: "中距離", salary: 4000, appeal: 60, boost: 0.05 },
  { id: "kudo", name: "工藤 誠", good: "長距離", salary: 4000, appeal: 60, boost: 0.05 },
  { id: "oba", name: "大場 玲子", good: "泥地", salary: 3000, appeal: 50, boost: 0.04 },
  { id: "kaneko", name: "金子 修", good: "名伯樂", salary: 9000, appeal: 110, boost: 0.1 },
  { id: "hara", name: "原 美香", good: "新馬調教", salary: 2000, appeal: 30, boost: 0.06 },
];
export const MAX_TRAINERS = 3;
export const HORSES_PER_STABLE = 10;

// ── 繁殖牧場 ──
export interface Stallion {
  id: string;
  name: string;
  /** 配種費（原始值） */
  fee: number;
  /** 幼駒素質基準 */
  base: number;
}
export const STALLIONS: Stallion[] = [
  { id: "aozora", name: "アオゾラキング", fee: 30_000, base: 0.35 },
  { id: "kurogane", name: "クロガネオー", fee: 80_000, base: 0.5 },
  { id: "tenma", name: "テンマノホシ", fee: 200_000, base: 0.65 },
];
export const FOAL_DAYS = 60;
/** 成長完成後放著超過這麼多天就自動拍賣 */
export const AUCTION_AFTER = 30;
const DAMS = ["ハルノウタ", "ユキノハナ", "ミナトビジン", "サトノヒメ", "カゼノオトメ", "ツキノシズク", "ナツゾラ", "ベニサクラ", "シラユリ", "アサヒノユメ", "モミジガリ", "ホシノネ"];
export const damName = (mare: number): string => DAMS[mare % DAMS.length]!;

export const stallionFee = (id: string): number => vScale(STALLIONS.find((s) => s.id === id)?.fee ?? 0);
/** 幼駒素質：種公馬基準 ± 運氣 ＋ 調教師與設施的小幅加成（運氣佔大部分，養不出穩贏的馬） */
export function foalQuality(v: GState, stallion: string, seed: number): number {
  const s = STALLIONS.find((x) => x.id === stallion)!;
  const boost = (keibaOf(v).trainers ?? []).reduce((a, id) => Math.max(a, TRAINERS.find((t) => t.id === id)?.boost ?? 0), 0);
  const facility = ((v.assets.slope ?? 0) + (v.assets.pool ?? 0)) * 0.02;
  return Math.min(1, Math.max(0, s.base + (rnd01(seed, 3) - 0.5) * 0.7 + boost + facility));
}
/** 拍賣價＝配種費 ×（0.6～1.6，看素質）；好種公馬期望值略高於配種費，不是印鈔機 */
export const auctionPrice = (f: Pick<KeibaFoal, "stallion" | "quality">): number => Math.round(stallionFee(f.stallion) * (0.6 + f.quality));

// ── 美食層 ──
export const FOOD_SLOTS = 10;
/** 商場的餐飲業態直接拿來用 */
export const VENUE_FOODS = CATEGORIES.filter((c) => c.group === "food" && !c.facility && !c.minLevel);
export const shopBuildCost = (): number => vScale(150_000);
export const shopUpgradeCost = (level: number): number => vScale(level === 1 ? 100_000 : 150_000);
/** 客單價越高的業態，一天做的毛利略高（開店費一樣，差在客層） */
const catPull = (id: string): number => {
  const c = CATEGORY_BY_ID[id];
  if (!c) return 0;
  return 0.8 + Math.min(0.4, (c.refPrice * (1 - c.costRatio)) / 3000);
};
/** 一間店在開賽日的毛利（原始值）。重複業態互相搶客；定價超過 1.2 倍客人走掉（和商場一樣） */
export function shopProfit(shop: KeibaShop, all: KeibaShop[], crowd: number): number {
  const same = all.filter((s) => s.category === shop.category).length;
  const variety = 1 + 0.02 * Math.min(8, new Set(all.map((s) => s.category)).size - 1);
  const demand = shop.price > PRICE_TOLERANCE ? Math.max(0.3, 1 - (shop.price - PRICE_TOLERANCE) * 3) : 1.1 - (shop.price - 1) * 0.5;
  const traffic = Math.min(1.2, Math.sqrt(crowd / 30_000));
  const direct = 12_000 * catPull(shop.category) * SHOP_LEVEL_DRAW[shop.level]! * shop.price * demand * traffic * variety / Math.sqrt(same);
  // 招商省事但略低於自營
  return shop.mode === "lease" ? direct * 0.88 : direct;
}

// ── 活動 ──
export const KEIBA_PROMOS: { id: string; name: string; cost: number; draw: number; hint: string }[] = [
  { id: "family", name: "親子日", cost: 25_000, draw: 1.12, hint: "入場人數 +12%" },
  { id: "night", name: "夜間祭典", cost: 60_000, draw: 1.25, hint: "入場人數 +25%（要有夜間照明）" },
  { id: "gourmet", name: "美食博覽", cost: 40_000, draw: 1.1, hint: "入場 +10%，美食層毛利 ×1.3" },
];

// ── 每日結算 ──
const clampPrice = (p: number | undefined): number => Math.min(1.5, Math.max(0.7, p ?? 1));
const demandOf = (p: number): number => (p > PRICE_TOLERANCE ? Math.max(0.3, 1 - (p - PRICE_TOLERANCE) * 3) : 1.1 - (p - 1) * 0.5);
/** 開賽日多的府縣，每場分到的觀眾比較少：超過 78 日的部分遞減 */
const crowding = (days: number): number => Math.min(1, (78 / days) ** 0.75);

const SEATS = [
  { asset: "stand", price: "admission", yen: 12_000, people: 2500 },
  { asset: "reserved", price: "reserved", yen: 18_000, people: 900 },
  { asset: "vip", price: "vip", yen: 30_000, people: 250 },
] as const;

export function keibaDay(v: GState, day: number): GDay {
  const d = keibaOf(v);
  const n = (id: string): number => v.assets[id] ?? 0;
  const site = d.site;
  const host = !!site && n("course") > 0 && isHostDay(site.days, day);
  const promo = host ? KEIBA_PROMOS.find((p) => p.id === d.promo) : undefined;
  const draw = (1 + Math.min(0.5, n("stable") * 0.04)) * (n("night") ? 1.15 : 1) * (1 + 0.04 * n("screen")) * (promo?.draw ?? 1);

  // 想來的人數與停得下、載得到的人數
  const want = host ? (1500 + SEATS.reduce((a, s) => a + s.people * n(s.asset) * demandOf(clampPrice(v.prices[s.price])), 0)) * draw : 0;
  const access = 6000 + 2500 * n("parking") + 1500 * n("shuttle");
  const crowd = Math.round(Math.min(want, access));
  const fill = want > 0 ? crowd / want : 0;
  const thin = host ? crowding(site!.days) : 0;

  const tickets = SEATS.reduce((a, s) => {
    const p = clampPrice(v.prices[s.price]);
    return a + s.yen * n(s.asset) * p * demandOf(p);
  }, 0);
  const gate = host ? vScale((180_000 * demandOf(clampPrice(v.prices.admission)) + tickets + 4000 * n("ads")) * draw * fill * thin) : 0;

  const parkPrice = clampPrice(v.prices.parking);
  const park = host ? vScale(Math.min(crowd / 4, n("parking") * 1200) * 2 * parkPrice * demandOf(parkPrice) * thin) : 0;

  const shops = d.shops ?? [];
  const foodBase = shops.reduce((a, s) => a + shopProfit(s, shops, host ? crowd : 2000), 0);
  const food = vScale(foodBase * (host ? thin * (promo?.id === "gourmet" ? 1.3 : 1) : 0.1));

  // 廄舍：馬主寄養
  const trainers = (d.trainers ?? []).map((id) => TRAINERS.find((t) => t.id === id)!).filter(Boolean);
  const fee = clampPrice(v.prices.boarding);
  const wish = (100 + trainers.reduce((a, t) => a + t.appeal, 0) + 40 * n("slope") + 30 * n("pool") + 4 * n("hands")) * demandOf(fee);
  const horses = Math.round(Math.min(n("stable") * HORSES_PER_STABLE, wish + (d.homebred ?? 0)));
  const boarding = vScale(400 * horses * fee);
  // 牧場：替外面的馬主育成
  const farm = vScale(2500 * n("farm"));

  const venue = vScale(2500 * n("course") + 1200 * (n("stand") + n("reserved") + n("vip")) + 600 * n("screen") + 500 * n("night") + 400 * n("parking"));
  const cost =
    venue * (host ? 3 : 0.4) +
    vScale(800 * n("stable") + 500 * n("hands") + 1000 * (n("slope") + n("pool")) + 800 * n("farm") + trainers.reduce((a, t) => a + t.salary, 0) + 600 * n("shuttle"));

  return {
    day,
    revenue: Math.round(gate + park + food + boarding + farm),
    cost: Math.round(cost),
    m: { raceDay: host ? 1 : 0, crowd, horses, foodRev: food, gateRev: gate },
  };
}

/** 自動配種與自動拍賣用的固定種子 */
export const foalSeed = (v: GState, id: number): number => strHash(`foal:${keibaOf(v).site?.name ?? ""}:${id}`);
