// 特許商品競拍（docs/government-tenders.md 第二、三節 A）。純函式與資料；伺服器流程在 server/src/world/gov.ts。
import { h32 } from "../tender";

export const GOV_FEATURE = { enabled: true };

/** 一季＝91 遊戲日；季初第 1 天公告，第 1–12 天出價，第 13 天開標，第 15 天生效，效期一季（單位：季內第幾天，從 1 起算） */
export const AUCTION = {
  quarterDays: 91,
  lastBidDay: 12,
  openDay: 13,
  effectiveDay: 15,
  /** 每座商場最多持有幾種特許商品 */
  perMallMax: 4,
  /** 底價＝入圍者預估期間多賺毛利中位數的這個比例 */
  reserveRate: 0.3,
  /** 沒人出價流標，下季底價打折 */
  unsoldDiscount: 0.8,
  /** 某組的玩家投標人少於這個數才由 NPC 補位 */
  npcFillBelow: 3,
  /** 沒有銷售紀錄時，估收益用的每日組數 */
  defaultDailyGroups: 40,
} as const;

export const govQuarterOf = (day: number): number => Math.floor(day / AUCTION.quarterDays);
export const govDayInQuarter = (day: number): number => day - govQuarterOf(day) * AUCTION.quarterDays + 1;
export const govQuarterStart = (quarter: number): number => quarter * AUCTION.quarterDays;

export type LicenseKind = "regular" | "premium" | "buzz";
export const LICENSE_EFFECT: Record<LicenseKind, { label: string; attach: number; price: number; margin: number; draw: number }> = {
  regular: { label: "常客", attach: 0.35, price: 0.5, margin: 0.3, draw: 0.06 },
  premium: { label: "高價", attach: 0.15, price: 2.0, margin: 0.5, draw: 0.06 },
  buzz: { label: "話題", attach: 0.2, price: 1.8, margin: 0.35, draw: 0.15 },
};

export type LicenseSupply = "many" | "mid" | "few";
const SUPPLY_RATE: Record<LicenseSupply, number> = { many: 0.75, mid: 0.5, few: 0.25 };

export interface LicenseGood {
  id: string;
  name: string;
  category: string;
  basis: string;
  supply: LicenseSupply;
  kind: LicenseKind;
  /** 只在這些月份開標（沒寫＝每季） */
  months?: number[];
}

export const LICENSE_GOODS: LicenseGood[] = [
  { id: "tobacco", name: "香菸", category: "convenience", basis: "製造たばこ小売販売業許可", supply: "many", kind: "regular" },
  { id: "toto", name: "運動彩券", category: "convenience", basis: "スポーツくじ販售點", supply: "many", kind: "regular" },
  { id: "trashbag", name: "指定垃圾袋", category: "grocery", basis: "自治體指定取扱店", supply: "many", kind: "regular" },
  { id: "stamps", name: "郵票・收入印紙", category: "print_shop", basis: "切手類販売所、印紙売りさばき所", supply: "many", kind: "regular" },
  { id: "pharma", name: "要指導醫藥品", category: "drugstore", basis: "藥劑師販售的要指導・第1類醫藥品", supply: "mid", kind: "regular" },
  { id: "cigar", name: "雪茄", category: "bar", basis: "菸品小売販売許可", supply: "few", kind: "premium" },
  { id: "sake", name: "特約限定清酒", category: "izakaya", basis: "向特約酒販店進貨的限定流通酒", supply: "mid", kind: "premium" },
  { id: "fugu", name: "河豚料理", category: "kaiseki", basis: "都道府縣認定的ふぐ処理者", supply: "mid", kind: "premium" },
  { id: "rawbeef", name: "生食牛肉", category: "yakiniku", basis: "生食用食肉規格基準與保健所申報", supply: "mid", kind: "premium" },
  { id: "wagyu", name: "指定登錄店和牛", category: "teppanyaki", basis: "品牌和牛指定店登錄", supply: "few", kind: "premium" },
  { id: "tuna", name: "初競り本鮪", category: "sushi", basis: "豐洲市場新年初競り", supply: "few", kind: "buzz", months: [1, 2, 3] },
  { id: "crab", name: "初競り松葉蟹", category: "hotpot", basis: "解禁初競り", supply: "few", kind: "buzz", months: [10, 11, 12] },
  { id: "phone", name: "旗艦新手機", category: "mobile_shop", basis: "電信代理店首發預購", supply: "mid", kind: "buzz" },
  { id: "console", name: "次世代主機", category: "gamestore", basis: "首發抽選販售", supply: "mid", kind: "buzz" },
  { id: "sneaker", name: "限定球鞋", category: "shoes", basis: "指定店舖抽選販售", supply: "few", kind: "buzz" },
  { id: "cards", name: "公認店限定卡牌", category: "toy_store", basis: "卡牌遊戲公認店", supply: "mid", kind: "buzz" },
  { id: "kuji", name: "角色抽獎賞", category: "anime_goods", basis: "授權抽獎商品取扱店", supply: "mid", kind: "buzz" },
  { id: "vinylltd", name: "限定盤黑膠", category: "vinyl", basis: "唱片行限定盤", supply: "mid", kind: "buzz" },
  { id: "arthouse", name: "單館上映作品", category: "cinema", basis: "單館上映", supply: "few", kind: "buzz" },
];
export const LICENSE_BY_ID: Record<string, LicenseGood> = Object.fromEntries(LICENSE_GOODS.map((g) => [g.id, g]));

export type BidTier = "large" | "medium" | "new";
export const BID_TIERS: readonly BidTier[] = ["large", "medium", "new"];
export const BID_TIER_LABEL: Record<BidTier, string> = { large: "大型", medium: "中型", new: "新銳" };

/** 依最近四季納稅排名分組：前 20% 大型、接下來 40% 中型、其餘（含沒繳過稅的）新銳 */
export function bidTiers(paid: ReadonlyMap<string, number>): Map<string, BidTier> {
  const sorted = [...paid].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const large = Math.round(sorted.length * 0.2);
  const medium = Math.round(sorted.length * 0.4);
  return new Map(sorted.map(([key, tax], i) => [key, tax <= 0 ? "new" : i < large ? "large" : i < large + medium ? "medium" : "new"] as const));
}

/** 這一季某商品三組各有幾個名額：按有該業態的商場數取比例（至少 1），平均分、除不盡給新銳；不足 3 個時三組輪流 */
export function tierSlots(good: LicenseGood, mallsWithCategory: number, quarter: number): Record<BidTier, number> {
  const total = Math.max(1, Math.round(mallsWithCategory * SUPPLY_RATE[good.supply]));
  const slots: Record<BidTier, number> = { large: 0, medium: 0, new: 0 };
  if (total < 3) {
    for (let i = 0; i < total; i++) slots[BID_TIERS[(quarter + i) % 3]!]++;
    return slots;
  }
  slots.large = slots.medium = Math.floor(total / 3);
  slots.new = total - slots.large - slots.medium;
  return slots;
}

/** 一座店拿到特許後，一季預估多賺的毛利 */
export function licenseProfit(good: LicenseGood, refPrice: number, dailyGroups: number): number {
  const e = LICENSE_EFFECT[good.kind];
  return Math.round(dailyGroups * e.attach * refPrice * e.price * e.margin * AUCTION.quarterDays);
}

export function reservePrice(profits: number[], unsoldBefore: boolean): number {
  if (profits.length === 0) return 0;
  const s = [...profits].sort((a, b) => a - b);
  const mid = s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
  const r = mid * AUCTION.reserveRate * (unsoldBefore ? AUCTION.unsoldDiscount : 1);
  return Math.max(1000, Math.round(r / 1000) * 1000);
}

export interface SealedBid {
  bidder: string;
  amount: number;
}

/** 密封出價開標：由高到低取滿名額，得標者都付最低得標價；同價用決定性亂數抽籤 */
export function openBids(bids: SealedBid[], slots: number, reserve: number, seed: number): { winners: string[]; price: number } {
  const valid = bids.filter((b) => b.amount >= reserve);
  const lot = (s: string) => h32(seed, [...s].reduce((a, c) => h32(a, c.charCodeAt(0)), 7));
  valid.sort((a, b) => b.amount - a.amount || lot(a.bidder) - lot(b.bidder));
  const won = valid.slice(0, Math.max(0, slots));
  return { winners: won.map((b) => b.bidder), price: won.length ? won[won.length - 1]!.amount : 0 };
}

/** NPC 補位的出價（底價＝預估收益 × 30%，NPC 出預估收益的 40–80%） */
export function npcBid(reserve: number, seed: number): number {
  const rate = 0.4 + (h32(seed, 77) % 401) / 1000;
  return Math.round((reserve / AUCTION.reserveRate) * rate);
}

/** 商場持有的特許商品（寫在商場狀態裡） */
export interface HeldLicense {
  good: string;
  /** 哪一家店賣；null＝還沒指定（沒指定就沒有效果） */
  shopId: string | null;
  from: number;
  until: number;
  /** 這一期累計多賺的毛利 */
  earned?: number;
  /** 沒有店在賣的天數 */
  idle?: number;
}

/** 某家店今天有效的特許 */
export function activeLicenses(list: HeldLicense[] | undefined, shopId: string, day: number): { held: HeldLicense; good: LicenseGood }[] {
  if (!list?.length || !GOV_FEATURE.enabled) return [];
  return list.flatMap((held) => {
    const good = LICENSE_BY_ID[held.good];
    return good && held.shopId === shopId && day >= held.from && day <= held.until ? [{ held, good }] : [];
  });
}
