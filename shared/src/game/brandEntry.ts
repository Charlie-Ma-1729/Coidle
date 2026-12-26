// 外食自有品牌進駐商場（第 2 步：申請與雙方議價）。純規則。
// 集團只要持有那座商場 ≥1 股就能申請；商場經營者要同意；租金與抽成以招商公式為行情，雙方都只能在行情 ±30% 內出價；不限輪次、只限時間，任一方隨時可以拒絕（商場「不接受」／事業「取消進駐」）。
import { CATEGORY_BY_ID, freshnessUpkeepPerDay } from "./data";
import { FACILITY_BY_KIND } from "./facilities";
import { FACILITY_RENT_RATIO } from "./facilityOps";
import { LEASE_TERMS, TENANT_BOOST, entryMarketRent } from "./lease";

/** 總開關：關閉時不能申請、不顯示議價桌 */
export const BRAND_ENTRY = {
  enabled: true,
  /** 各事業分開開放（畫面與數字看過一個開一個） */
  kinds: { food: true, pharma: true, tech: true, staffing: true, hotel: true, talent: true, logistics: true, rail: true, finance: true, energy: true } as Record<string, boolean>,
};

export const ENTRY = {
  /** 出價相對行情的上下限 */
  band: 0.3,
  commission: 0.11,
  /** 進駐店的營運費（配送、水電、廣告、總部管理），占營業額；另付開店裝潢費＝該業態蓋店費 */
  opex: 0.22,
  /** 毛利結構和餐飲差很多的業態另訂營運費率（entrysweep 調的） */
  opexBy: { drugstore: 0.12, cosmetics: 0.15, clinic: 0.31, cram_school: 0.31, print_shop: 0.11, mobile_shop: 0.105, electronics: 0.073, convenience: 0.095, travel_agency: 0.385, bank_branch: 0.34, insurance_shop: 0.365, ev_charging: 0.18, language_school: 0.31, quick_massage: 0.2, planetarium: 0.22 } as Record<string, number>,
  /** 設施營運商：抽成行情；開辦費＝已蓋單位建設費的比例 */
  facilityCommission: 0.065,
  facilityFitout: 0.2,
  /** 設施的營運費率（固定成本另外算了）、品牌營運的客單價加成 */
  facilityOpex: 0.1,
  facilityPremium: 1.25,
  /** 整場議價的期限（從提出申請起算，還價不重算）、沒談成後同品牌同商場的冷卻（真實時間，毫秒；6 與 6 遊戲日） */
  ttlMs: 24 * 3_600_000,
  cooldownMs: 24 * 3_600_000,
} as const;

export interface EntryTerms {
  rent: number;
  commission: number;
  termDays: number;
}
export type EntrySide = "brand" | "mall";
/** agreed＝已簽約（店在裝修或營業中）；ended＝店收掉了 */
export type EntryStatus = "open" | "agreed" | "left" | "expired" | "ended";
/** 租約剩幾天內可以重新議價續約 */
export const ENTRY_RENEW_DAYS = 10;
/** 品牌方沒錢又虧損幾天就撤櫃 */
export const ENTRY_LOSS_DAYS = 5;

export interface BrandTarget {
  mallId: number;
  name: string;
  /** 設施業態：能談就給基準日營收與開辦費，不能談給原因 */
  facility?: Record<string, { base?: number; fitout?: number; blocked?: string }>;
}

export interface BrandEntryView {
  id: number;
  status: EntryStatus;
  /** 現在輪到哪一方回應 */
  turn: EntrySide;
  /** 看這份資料的人在哪一邊（同一座商場兩邊都是自己時＝輪到的那一邊） */
  side: EntrySide;
  ownerName: string;
  vkey: string;
  /** 品牌方看得到：昨天的營業結果 */
  store?: { units?: number; revenue?: number; net?: number };
  /** 品牌所屬集團；沒有集團的玩家就沒有 */
  groupName?: string;
  mallId: number;
  mallName: string;
  brand: string;
  brandName: string;
  cat: string;
  catName: string;
  fame: number;
  quality: number;
  /** 行情 */
  quote: { rent: number; commission: number };
  offer: EntryTerms;
  expiresAt: number;
  /** 已簽約：租約快到期、可以重新議價 */
  renewable?: boolean;
}

export const entryQuality = (q: number): number => Math.round(Math.min(0.95, Math.max(0.5, 0.5 + (0.45 * q) / 100)) * 100) / 100;

/** 行情：招商公式去掉亂數（知名度越高越會殺價） */
export function entryQuote(cat: string, fame: number): { rent: number; commission: number } {
  const f = Math.min(100, Math.max(0, fame));
  return { rent: Math.max(1000, Math.round((entryMarketRent(cat) * (1.15 - 0.35 * (f / 100))) / 100) * 100), commission: ENTRY.commission };
}

export function entryBand(quote: { rent: number; commission: number }): { rent: [number, number]; commission: [number, number] } {
  const lo = 1 - ENTRY.band;
  const hi = 1 + ENTRY.band;
  const c = (x: number) => Math.round(x * 1000) / 1000;
  return {
    rent: [Math.ceil((quote.rent * lo) / 100) * 100, Math.floor((quote.rent * hi) / 100) * 100],
    commission: [c(quote.commission * lo), c(quote.commission * hi)],
  };
}

/** 出價檢查；不合格回錯誤訊息 */
export function checkTerms(quote: { rent: number; commission: number }, t: EntryTerms): string | null {
  const band = entryBand(quote);
  if (!Number.isInteger(t.rent) || t.rent < band.rent[0] || t.rent > band.rent[1]) return `每日租金要在 ¥${band.rent[0].toLocaleString("en-US")}～¥${band.rent[1].toLocaleString("en-US")}（行情 ±30%）`;
  if (!Number.isFinite(t.commission) || t.commission < band.commission[0] || t.commission > band.commission[1]) return `抽成要在 ${(band.commission[0] * 100).toFixed(1)}%～${(band.commission[1] * 100).toFixed(1)}%`;
  if (!(LEASE_TERMS as readonly number[]).includes(t.termDays)) return `租期只能是 ${LEASE_TERMS.join("／")} 天`;
  return null;
}

/** 開店裝潢費（品牌方付，不退） */
export const entryFitout = (cat: string): number => CATEGORY_BY_ID[cat]?.buildCost ?? 0;
/** 進駐店一天的成本：食材＋店員（容量加大，薪資也加）＋鮮度維護＋營運費 */
export const entryDayCost = (cat: string, units: number, revenue: number): number => {
  const c = CATEGORY_BY_ID[cat];
  if (!c) return 0;
  return Math.round(units * c.refPrice * c.costRatio + c.wage * TENANT_BOOST.capacity + freshnessUpkeepPerDay(1) + revenue * (ENTRY.opexBy[cat] ?? ENTRY.opex));
};

/** 這個業態是商場設施（進駐＝當營運商），不是店面 */
export const isFacilityEntry = (cat: string): boolean => !!FACILITY_BY_KIND[cat]?.econ;

/** 設施營運商的行情：和一般營運商同一套公式（base＝那座商場這座設施的基準日營收），去掉亂數 */
export function entryFacilityQuote(base: number, fame: number): { rent: number; commission: number } {
  const f = Math.min(100, Math.max(0, fame));
  return { rent: Math.max(1000, Math.round((base * FACILITY_RENT_RATIO * (1.1 - 0.3 * (f / 100))) / 100) * 100), commission: ENTRY.facilityCommission };
}

export const entryFacilityFitout = (cat: string, units: number): number => Math.round((FACILITY_BY_KIND[cat]?.units.slice(0, units).reduce((a, u) => a + u.cost, 0) ?? 0) * ENTRY.facilityFitout);

/** 營運一天的成本：單位固定成本＋變動成本＋營運費 */
export const entryFacilityCost = (cat: string, units: number, revenue: number): number => {
  const e = FACILITY_BY_KIND[cat]?.econ;
  return e ? Math.round(units * e.upkeepPerUnitDay + revenue * (e.varCost + ENTRY.facilityOpex)) : 0;
};

export const entryCatName = (cat: string): string => CATEGORY_BY_ID[cat]?.name ?? cat;

/** 自己商場可以直接招進來的自有品牌 */
export interface OwnBrand {
  owner: number;
  vkey: string;
  brand: string;
  cat: string;
  name: string;
  fame: number;
  q: number;
  used: number;
  max: number | null;
  /** 已經在這座商場（或正在談） */
  here: boolean;
  fitout: number;
  quote: { rent: number; commission: number };
}
