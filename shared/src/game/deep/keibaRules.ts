// 賽馬事業的經營內容：看台、廄舍與招主、繁殖牧場、美食層（沿用商場的餐飲業態）、停車接駁、活動。全是純資料與純函式。
import { foodOf } from "./foodRules";
import { CATEGORIES, CATEGORY_BY_ID, PRICE_REJECT_RATE, PRICE_TOLERANCE, SHOP_LEVEL_DRAW } from "../data";
import { vScale } from "../economy";
import { isHostDay, type KeibaSite } from "../keiba/venue";
import { rnd01, strHash } from "../keiba/race";
import type { GDay, GState } from "../ventureKit";

export interface KeibaShop {
  slot: number;
  category: string;
  level: 1 | 2 | 3;
  /** 一律招商（舊存檔的自營攤位讀取時改過來） */
  mode: "lease";
  /** 進駐的自有品牌（沒有＝一般租戶） */
  brand?: { key: string; id: string; name: string; q: number };
  /** 售價（日圓） */
  price: number;
  /** 庫存份數 */
  stock: number;
  /** 自動進貨：賣多少補多少；關掉就只賣庫存 */
  restock: boolean;
  /** 上一個開賽日的結果 */
  last?: StallDay;
}
export interface StallDay {
  sold: number;
  revenue: number;
  profit: number;
  /** 缺貨沒做到的份數 */
  missed: number;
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
  /** 聘用中的練馬師 */
  hired?: Trainer[];
  /** 還沒處理的開賽日狀況 */
  issues?: KeibaIssue[];
  /** 上一個開賽日因為狀況沒處理少賺（負的是多賺） */
  issueLoss?: number;
  /** 已經付錢處理、結算時才算的比例 */
  handled?: { day: number; rate: number };
  /** 目前來應徵的人 */
  cands?: Trainer[];
  /** 招募過幾次（候選人的種子） */
  recruits?: number;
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

/** 改版前開的攤位沒有庫存欄位、定價是倍率：就地補上預設值（讀取和寫入端都要經過這裡） */
export function fixStalls(d: KeibaState): KeibaState {
  for (const x of d.shops ?? []) {
    // 售價由租戶決定＝參考價
    // 自營時期的營業紀錄（招商的收入不會是負的）不拿來顯示
    if (x.mode !== "lease" || (x.last?.profit ?? 0) < 0) delete x.last;
    x.mode = "lease";
    x.price = CATEGORY_BY_ID[x.category]?.refPrice ?? x.price;
    x.stock = 0;
    x.restock = true;
  }
  return d;
}
export const keibaOf = (v: { deep?: Record<string, unknown> }): KeibaState => fixStalls((v.deep?.keiba ?? {}) as KeibaState);

// ── 開賽日狀況 ──
export type IssueKind = "queue" | "jam" | "screen" | "rain" | "lame" | "litter";
export interface KeibaIssue {
  id: number;
  kind: IssueKind;
  /** 哪個開賽日的狀況：那天結算前沒處理就扣收入 */
  day: number;
  /** 大排長龍的是哪一櫃 */
  slot?: number;
}
export interface IssueDef {
  area: "stalls" | "parking" | "stand" | "stable" | "track";
  icon: string;
  title: string;
  /** 沒處理時當天收入少幾成 */
  penalty: number;
  /** keep＝處理後還剩多少損失；0 是完全解決，負的是反而多賺 */
  options: { id: string; icon: string; label: string; cost: number; keep: number }[];
}
export const ISSUES: Record<IssueKind, IssueDef> = {
  queue: { area: "stalls", icon: "🧍", title: "攤位大排長龍", penalty: 0.03, options: [{ id: "help", icon: "🙋", label: "派人支援", cost: 2_000, keep: 0 }, { id: "rush", icon: "🛺", label: "加開臨時攤車", cost: 6_000, keep: -0.5 }] },
  jam: { area: "parking", icon: "🚗", title: "停車場塞車", penalty: 0.05, options: [{ id: "guide", icon: "🚩", label: "派引導員", cost: 3_000, keep: 0.3 }, { id: "bus", icon: "🚌", label: "加開臨時接駁車", cost: 9_000, keep: 0 }] },
  screen: { area: "stand", icon: "📺", title: "大螢幕故障", penalty: 0.04, options: [{ id: "patch", icon: "🔧", label: "先應急修理", cost: 2_000, keep: 0.5 }, { id: "full", icon: "🧑‍🔧", label: "叫原廠整修", cost: 8_000, keep: 0 }] },
  rain: { area: "stand", icon: "🌧️", title: "下雨了", penalty: 0.05, options: [{ id: "coat", icon: "🧥", label: "發放雨衣", cost: 4_000, keep: 0.4 }, { id: "tent", icon: "⛱️", label: "搭遮雨棚", cost: 12_000, keep: 0 }] },
  lame: { area: "stable", icon: "🩹", title: "寄養馬腳不舒服", penalty: 0.03, options: [{ id: "rest", icon: "🛌", label: "讓牠休養", cost: 1_000, keep: 0.5 }, { id: "vet", icon: "🩺", label: "請獸醫", cost: 5_000, keep: 0 }] },
  litter: { area: "track", icon: "🗑️", title: "場邊垃圾滿出來", penalty: 0.02, options: [{ id: "clean", icon: "🧹", label: "加派清掃", cost: 2_000, keep: 0 }, { id: "bins", icon: "♻️", label: "增設分類站", cost: 5_000, keep: -0.5 }] },
};
/** 一個開賽日出 2–3 件狀況（和場子現況有關的才會出） */
export function rollIssues(v: GState, day: number): KeibaIssue[] {
  const d = keibaOf(v);
  const seed = strHash(`issue:${d.site?.name}:${day}`);
  const stalls = d.shops ?? [];
  const pool: IssueKind[] = ["jam", "rain", "litter"];
  if (stalls.length) pool.push("queue");
  if ((v.assets.screen ?? 0) > 0) pool.push("screen");
  if ((v.assets.stable ?? 0) > 0) pool.push("lame");
  const n = 2 + (rnd01(seed, 1) < 0.35 ? 1 : 0);
  const out: KeibaIssue[] = [];
  for (let i = 0; i < n && pool.length; i++) {
    const kind = pool.splice(Math.floor(rnd01(seed, 2 + i) * pool.length), 1)[0]!;
    out.push({ id: day * 10 + i, kind, day, ...(kind === "queue" ? { slot: stalls[Math.floor(rnd01(seed, 9) * stalls.length)]!.slot } : {}) });
  }
  return out;
}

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
const FAMILY = ["坂井", "森田", "工藤", "大場", "金子", "原", "宮本", "石原", "片山", "藤井", "秋山", "西川", "菅野", "久保", "荒木", "松尾", "今村", "吉川"];
const GIVEN = ["孝", "和美", "誠", "玲子", "修", "美香", "隆", "由紀", "健一", "直美", "勝", "千尋", "学", "恵"];
const GOOD = ["短距離", "中距離", "長距離", "泥地", "草地", "新馬訓練"];
/** 招募時來應徵的三個人：實力和薪水成正比，偶爾出現名練馬師 */
export function trainerCands(seed: number): Trainer[] {
  return [0, 1, 2].map((i) => {
    const h = seed + i * 7919;
    const at = <T,>(k: number, l: T[]): T => l[Math.floor(rnd01(h, k) * l.length)]!;
    const skill = rnd01(h, 3) ** 1.6;
    return {
      id: `t${seed}-${i}`,
      name: `${at(1, FAMILY)} ${at(2, GIVEN)}`,
      good: at(4, GOOD),
      salary: Math.round((1500 + 8000 * skill) / 100) * 100,
      appeal: Math.round(25 + 95 * skill),
      boost: Math.round((0.02 + 0.09 * skill) * 100) / 100,
    };
  });
}
export const RECRUIT_COST = (): number => vScale(8_000);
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
  const boost = (keibaOf(v).hired ?? []).reduce((a, t) => Math.max(a, t.boost), 0);
  const facility = ((v.assets.slope ?? 0) + (v.assets.pool ?? 0)) * 0.02;
  return Math.min(1, Math.max(0, s.base + (rnd01(seed, 3) - 0.5) * 0.7 + boost + facility));
}
/** 拍賣價＝配種費 ×（0.6～1.6，看素質）；好種公馬期望值略高於配種費，不是印鈔機 */
export const auctionPrice = (f: Pick<KeibaFoal, "stallion" | "quality">): number => Math.round(stallionFee(f.stallion) * (0.6 + f.quality));

// ── 美食攤位（照商場的規則：業態、定價、庫存、進貨、三級、自營／招商） ──
export const FOOD_SLOTS = 10;
export const VENUE_FOODS = CATEGORIES.filter((c) => c.group === "food" && !c.facility && !c.minLevel);
export const shopBuildCost = (): number => vScale(150_000);
export const shopUpgradeCost = (level: number): number => vScale(level === 1 ? 100_000 : 150_000);
export const stallUnitCost = (category: string): number => {
  const c = CATEGORY_BY_ID[category]!;
  return Math.max(1, Math.ceil(c.refPrice * c.costRatio));
};
export const stallCap = (level: number): number => 400 + 300 * (level - 1);
/** 開賽日每個攤位的固定人事 */
export const stallWage = (s: Pick<KeibaShop, "category" | "level">): number => CATEGORY_BY_ID[s.category]!.wage * s.level;
/** 超過參考價約 1.2 倍客人逐步放棄（和商場同一條曲線，敏感度取中間值） */
export const stallAcceptance = (s: Pick<KeibaShop, "category" | "price">): number => {
  const ratio = s.price / CATEGORY_BY_ID[s.category]!.refPrice;
  return ratio <= PRICE_TOLERANCE ? 1 : Math.exp(-1.4 * PRICE_REJECT_RATE * (ratio - PRICE_TOLERANCE));
};
/** 想買的份數：看入場人數、同業態有幾攤、等級和定價 */
export function stallDemand(shop: KeibaShop, all: KeibaShop[], crowd: number, boost = 1): number {
  const same = all.filter((s) => s.category === shop.category).length;
  const variety = 1 + 0.02 * Math.min(8, new Set(all.map((s) => s.category)).size - 1);
  const cat = CATEGORY_BY_ID[shop.category]!;
  // 貴的東西買的人少一點（以 900 圓為中心）
  const pull = Math.min(1.5, Math.max(0.5, (900 / cat.refPrice) ** 0.5));
  const cheap = Math.min(1.25, Math.max(0.8, 1 + (cat.refPrice - shop.price) / cat.refPrice / 2));
  return Math.round((crowd * 0.011 * pull * SHOP_LEVEL_DRAW[shop.level]! * stallAcceptance(shop) * cheap * variety * boost) / Math.sqrt(same));
}
/** 招商抽成：另加固定租金（＝該業態一天的人事） */
export const STALL_CUT = 0.3;
/** 自有品牌進駐：租金之外再賺品牌自己的那一份 */
export const BRAND_BONUS = 1.25;
/** 一個開賽日的結果（不改狀態） */
export function stallDay(shop: KeibaShop, all: KeibaShop[], crowd: number, boost = 1): StallDay {
  // 自有品牌的品質帶客人：品質 50 為基準，100 時多 25%
  const draw = shop.brand ? 1 + (shop.brand.q - 50) / 200 : 1;
  const want = stallDemand(shop, all, crowd, boost * draw);
  const sold = Math.min(want, CATEGORY_BY_ID[shop.category]!.baseCapacity * 72 * shop.level);
  const sales = sold * shop.price;
  const take = Math.round((sales * STALL_CUT + stallWage(shop)) * (shop.brand ? BRAND_BONUS : 1));
  return { sold, revenue: take, profit: take, missed: 0 };
}

/** 這個業態能進駐攤位的自有品牌（外食事業研發的） */
export function ownBrands(s: { ventures?: unknown }, category: string): NonNullable<KeibaShop["brand"]>[] {
  return Object.entries((s.ventures ?? {}) as Record<string, GState>)
    .filter(([key]) => key.split("#")[0] === "food")
    .flatMap(([key, v]) => (foodOf(v).brands ?? []).filter((b) => b.cat === category).map((b) => ({ key, id: b.dish, name: b.name, q: b.q })));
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

  // 攤位只在開賽日營業
  const shops = d.shops ?? [];
  const stalls = host ? shops.map((x) => stallDay(x, shops, crowd, promo?.id === "gourmet" ? 1.3 : 1)) : [];
  const food = stalls.reduce((a, x) => a + x.revenue, 0);
  const foodCost = stalls.reduce((a, x) => a + x.revenue - x.profit, 0);

  // 廄舍：馬主寄養
  const trainers = d.hired ?? [];
  const fee = clampPrice(v.prices.boarding);
  const wish = (100 + trainers.reduce((a, t) => a + t.appeal, 0) + 40 * n("slope") + 30 * n("pool") + 4 * n("hands")) * demandOf(fee);
  const horses = Math.round(Math.min(n("stable") * HORSES_PER_STABLE, wish + (d.homebred ?? 0)));
  const boarding = vScale(400 * horses * fee);
  // 牧場：替外面的馬主育成
  const farm = vScale(2500 * n("farm"));

  const venue = vScale(2500 * n("course") + 1200 * (n("stand") + n("reserved") + n("vip")) + 600 * n("screen") + 500 * n("night") + 400 * n("parking"));
  // 只有開賽日才需要的成本集中在開賽日：場館平日只留看守維護、接駁車不出車。馬房人事和訓練設施每天照常
  const care = vScale(800 * n("stable") + 500 * n("hands") + 1000 * (n("slope") + n("pool")) + 800 * n("farm") + trainers.reduce((a, t) => a + t.salary, 0));
  const cost = venue * (host ? 4.3 : 0.05) + care + (host ? vScale(4000 * n("shuttle")) : 0) + foodCost;

  return {
    day,
    revenue: Math.round(gate + park + food + boarding + farm),
    cost: Math.round(cost),
    m: { raceDay: host ? 1 : 0, crowd, horses, foodRev: food, gateRev: gate },
  };
}

/** 自動配種與自動拍賣用的固定種子 */
export const foalSeed = (v: GState, id: number): number => strHash(`foal:${keibaOf(v).site?.name ?? ""}:${id}`);
