// 商場 REIT（階段 6.4 第一版：售後租回）。商場把一部分店面資產賣給投資人（單位＝1 口），之後每個遊戲日付租金給持有人。
// 資金路徑（第八條，見 docs/equity.md 原則 4）：認購＝錢包 → 商場現金（手續費離開遊戲）；每日租金＝商場現金 → 在途（MallState.reit.unpaid）
// → 持有人錢包（扣 20% 所得稅離開遊戲）；贖回＝商場現金 → 持有人錢包（原價）。在途租金也算「錢還在遊戲裡」，守恆測試要把它算進去。
import { REIT_UNIT_PRICE } from "./reitConst";
import { fixedAssetValue } from "./valuation";
import type { Shop } from "./types";

export const REIT = {
  /** 一口的面額 */
  unitPrice: REIT_UNIT_PRICE,
  /** 每遊戲日租金＝已出售資產 × 這個比例；發行方在公平區間內自訂（定價審查） */
  dailyYield: 0.0008,
  /** 定價審查：租金率的公平區間（太低＝賣價灌水、太高＝掏空商場） */
  yieldMin: 0.0006,
  yieldMax: 0.001,
  /** 租約年限（遊戲日）；到期要贖回，否則進入逾期：租金 ×1.5 */
  termDays: 720,
  holdoverMult: 1.5,
  /** 租金欠繳的違約金：每個遊戲日按欠繳餘額計 */
  lateRate: 0.02,
  /** 連續欠租超過這麼多遊戲日＝違約：不能再開放認購，持有人可以請求強制贖回（商場有現金時） */
  defaultDays: 7,
  /** 二級市場成交手續費（買賣各一次，離開遊戲） */
  tradeFee: 0.005,
  /** 租金所得稅（離開遊戲） */
  taxRate: 0.2,
  /** 最多把店面資產帳面價值的這個比例賣掉 */
  maxShareOfAssets: 0.3,
  /** 單一投資人最多持有已發行口數的這個比例 */
  holderCapPct: 0.4,
};

export interface ReitState {
  /** 已售出（目前有人持有）的口數 */
  units: number;
  /** 開放認購中的口數 */
  offered: number;
  /** 已從商場扣掉、還沒發給持有人的租金（在途；守恆測試要算） */
  unpaid: number;
  /** 每遊戲日租金率（發行時定，之後固定；舊資料沒有就用 REIT.dailyYield） */
  yield?: number;
  /** 租約到期的商場 tick（第一口賣出時起算） */
  leaseEnd?: number;
  /** 欠繳的租金（含違約金），商場有現金時優先補付 */
  arrears?: number;
  /** 連續欠租的遊戲日數 */
  streak?: number;
  /** 累計已付租金 */
  paidTotal?: number;
  /** 付不出全額租金的天數 */
  missed?: number;
}

export const reitSoldValue = (r: Pick<ReitState, "units"> | undefined): number => (r?.units ?? 0) * REIT.unitPrice;

/** 還能再開放認購的最多口數（以未扣除 REIT 的店面資產為準） */
export function reitMaxOffer(shops: Shop[], equipment: number | undefined, r: ReitState | undefined): number {
  const gross = fixedAssetValue({ shops, equipment: equipment ?? 0 });
  const room = gross * REIT.maxShareOfAssets - (reitSoldValue(r) + (r?.offered ?? 0) * REIT.unitPrice);
  return Math.max(0, Math.floor(room / REIT.unitPrice));
}

export const reitYieldOf = (r: Pick<ReitState, "yield"> | undefined): number => r?.yield ?? REIT.dailyYield;

export const reitDailyRent = (r: Pick<ReitState, "units" | "yield" | "leaseEnd"> | undefined, tick?: number): number => {
  const base = reitSoldValue(r) * reitYieldOf(r);
  const over = tick !== undefined && r?.leaseEnd !== undefined && tick >= r.leaseEnd;
  return Math.floor(base * (over ? REIT.holdoverMult : 1));
};

/** 定價審查：租金率要在公平區間內 */
export function reitYieldBlocker(y: number): string | null {
  if (!(y >= REIT.yieldMin - 1e-12) || !(y <= REIT.yieldMax + 1e-12)) return `租金率要在每遊戲日 ${(REIT.yieldMin * 100).toFixed(2)}%–${(REIT.yieldMax * 100).toFixed(2)}% 的公平區間內（定價審查）`;
  return null;
}

export const reitInDefault = (r: Pick<ReitState, "streak"> | undefined): boolean => (r?.streak ?? 0) > REIT.defaultDays;

export const reitHolderCap = (totalUnits: number): number => Math.max(1, Math.floor(totalUnits * REIT.holderCapPct));

/** 租金按口數比例發放；回傳每人毛額、稅、實拿，以及總共發出的毛額（零頭留在在途） */
export function reitPayout(unpaid: number, holders: { userId: number; units: number }[]): { rows: { userId: number; gross: number; tax: number; net: number }[]; paid: number } {
  const total = holders.reduce((a, h) => a + h.units, 0);
  if (total <= 0 || unpaid <= 0) return { rows: [], paid: 0 };
  const rows = holders
    .map((h) => {
      const gross = Math.floor((unpaid * h.units) / total);
      const tax = Math.floor(gross * REIT.taxRate);
      return { userId: h.userId, gross, tax, net: gross - tax };
    })
    .filter((r) => r.gross > 0);
  return { rows, paid: rows.reduce((a, r) => a + r.gross, 0) };
}

export interface ReitView {
  mallId: number;
  mallName: string;
  unitPrice: number;
  units: number;
  offered: number;
  dailyRent: number;
  /** 這座商場的店面還能再開放多少口 */
  maxOffer?: number;
  holderCap: number;
  mine?: { units: number };
  /** 殖利率提示：每口每遊戲日租金（稅前） */
  rentPerUnit: number;
  paidTotal: number;
  yield: number;
  arrears: number;
  /** 租約還剩幾個遊戲日（負＝逾期；沒有人持有就沒有） */
  leaseDaysLeft?: number;
  inDefault: boolean;
  /** 我是不是關聯人（持股 ≥20%，不能認購） */
  related?: boolean;
  /** 二級市場掛賣 */
  asks: ReitAskView[];
}

export interface ReitAskView {
  id: number;
  mallId: number;
  mallName: string;
  sellerName: string;
  units: number;
  price: number;
  mine: boolean;
}
