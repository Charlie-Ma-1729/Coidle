// 商場的歇業與出場：休館、營業權讓渡（含 NPC 出價）、撤店退租。商場是租的，賣的是生意不是房子。
import { TICKS_PER_DAY, CATEGORY_BY_ID } from "../data";
import { dailyOverhead, dailyWages } from "../ledger";
import { PROFIT_PREMIUM_CAP, PROFIT_PREMIUM_SHARE, PROFIT_MULTIPLE_DAYS, fixedAssetValue, inventoryValue } from "../valuation";
import { SITE } from "./site";
import { stationById, type StationTier } from "./stations";
import type { MallState } from "../types";

export const EXIT = {
  /** 休館：最少天數、重開準備天數、留用員工領幾成薪、固定開銷剩幾成（地租照開帳單） */
  recessMinDays: 30,
  reopenDays: 3,
  wageKeep: 0.6,
  overheadKeep: 0.2,
  /** 資遣：一次付幾天薪水；重開時重新招募又要幾天薪水 */
  severanceDays: 30,
  rehireDays: 10,
  /** 休館中口碑每天掉多少、最低掉到多少 */
  repDecay: 0.3,
  repFloor: 10,
  /** 開幕滿幾天才能掛牌 */
  saleMinAgeDays: 180,
  bandLo: 0.8,
  bandHi: 1.5,
  listDays: 30,
  /** 看幾天的淨利決定賺不賺錢 */
  profitDays: 90,
  /** 買方另外要備的周轉金（幾天固定開銷） */
  workingDays: 30,
  /** 撤店：設備按原價幾成回收、存貨幾成出清、原狀回復費占原價幾成 */
  resale: 0.25,
  clearance: 0.5,
  restore: 0.15,
};

export const RECESS_LOG = "休館";

export function recessDailyCost(s: MallState): number {
  return Math.round(dailyOverhead(s) * EXIT.overheadKeep + (s.recess?.keepStaff ? dailyWages(s) * EXIT.wageKeep : 0));
}

export const profitAverage = (s: Pick<MallState, "profitHist">): number => {
  const r = (s.profitHist ?? []).slice(-EXIT.profitDays);
  return r.length ? r.reduce((a, x) => a + x, 0) / r.length : 0;
};

/** 營業權價值：設備＋存貨＋獲利帶來的溢價（不含現金與土地） */
export function goodwillValue(s: MallState): number {
  const goods = Math.max(0, fixedAssetValue(s) + inventoryValue(s));
  const premium = Math.min(goods * PROFIT_PREMIUM_CAP, Math.max(0, profitAverage(s) * PROFIT_MULTIPLE_DAYS - goods) * PROFIT_PREMIUM_SHARE);
  return Math.round(goods + premium);
}

export const saleBand = (value: number): [number, number] => [Math.ceil(value * EXIT.bandLo), Math.floor(value * EXIT.bandHi)];

export const workingCapital = (s: MallState): number => Math.round((dailyOverhead(s) + dailyWages(s)) * EXIT.workingDays);

/** NPC 業者對這座商場的興趣：good＝一定出價、small＝一半機率、none＝沒人要 */
export function npcInterest(s: MallState): "good" | "small" | "none" {
  const st = stationById(s.site?.station);
  const tier: StationTier = s.site?.tier ?? st?.tier ?? "m";
  const avg = profitAverage(s);
  if (tier === "xs" || avg <= 0) return "none";
  const solid = avg * PROFIT_MULTIPLE_DAYS >= (fixedAssetValue(s) + inventoryValue(s)) * 0.5;
  return solid && tier !== "s" ? "good" : "small";
}

/** NPC 出價（rolls 是 0–1 的三個決定性亂數）：幾天後出、出多少；沒人要回傳 null */
export function npcBuyBid(s: MallState, rolls: [number, number, number]): { days: number; price: number } | null {
  const k = npcInterest(s);
  if (k === "none" || (k === "small" && rolls[0] < 0.5)) return null;
  const [lo, hi] = k === "good" ? [0.8, 1] : [0.6, 0.8];
  return { days: Math.round(3 + rolls[1] * 11), price: Math.round(goodwillValue(s) * (lo + (hi - lo) * rolls[2])) };
}

export interface ClosureQuote {
  equipment: number;
  stock: number;
  restoration: number;
  severance: number;
  bills: number;
  loans: number;
  cash: number;
  /** 賣回自有地 */
  land: number;
  /** 分給股東的錢（負數＝不夠付，不能撤店） */
  net: number;
}

export const originalCost = (s: Pick<MallState, "shops">): number => s.shops.reduce((a, sh) => a + (CATEGORY_BY_ID[sh.category]?.buildCost ?? 0) * sh.level, 0);

export const severancePay = (s: MallState): number => (s.recess && !s.recess.keepStaff ? 0 : Math.round(dailyWages(s) * EXIT.severanceDays));

export function closureQuote(s: MallState, bills: number, loans: number): ClosureQuote {
  const orig = originalCost(s);
  const q = {
    equipment: Math.round(orig * EXIT.resale),
    stock: Math.round(inventoryValue(s) * EXIT.clearance),
    restoration: Math.round(orig * EXIT.restore),
    severance: severancePay(s),
    bills: Math.round(bills),
    loans: Math.round(loans),
    cash: Math.floor(s.funds),
    land: s.site?.owned ? Math.round((s.site.landPrice ?? 0) * SITE.landSellPct) : 0,
  };
  return { ...q, net: q.land + q.cash + q.equipment + q.stock - q.restoration - q.severance - q.bills - q.loans };
}

export const ageDays = (nowTick: number, bornTick: number): number => Math.floor((nowTick - bornTick) / TICKS_PER_DAY);

export interface ListingView {
  mallId: number;
  name: string;
  station: string;
  price: number;
  value: number;
  working: number;
  avgProfit: number;
  daysLeft: number;
  /** 土地一起賣的價錢（沒有自有地＝0） */
  land: number;
}

export interface OfferView {
  id: number;
  from: string;
  price: number;
}

export interface ExitView {
  recess: { keepStaff: boolean; days: number; canReopen: boolean; reopening: number | null; dailyCost: number } | null;
  value: number;
  band: [number, number];
  ageDays: number;
  /** 不能掛牌或撤店的原因（null＝可以） */
  blocked: string | null;
  needsVote: boolean;
  closure: ClosureQuote;
  listing: { price: number; daysLeft: number; keepLand: boolean; offers: OfferView[] } | null;
  ownLand: boolean;
}
