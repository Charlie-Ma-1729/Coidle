// 商場 REIT（階段 6.4 第一版：售後租回）。商場把一部分店面資產賣給投資人（單位＝1 口），之後每個遊戲日付租金給持有人。
// 資金路徑（第八條，見 docs/equity.md 原則 4）：認購＝錢包 → 商場現金（手續費離開遊戲）；每日租金＝商場現金 → 在途（MallState.reit.unpaid）
// → 持有人錢包（扣 20% 所得稅離開遊戲）；贖回＝商場現金 → 持有人錢包（原價）。在途租金也算「錢還在遊戲裡」，守恆測試要把它算進去。
import { REIT_UNIT_PRICE } from "./reitConst";
import { fixedAssetValue } from "./valuation";
import type { Shop } from "./types";

export const REIT = {
  /** 一口的面額 */
  unitPrice: REIT_UNIT_PRICE,
  /** 每遊戲日租金＝已出售資產 × 這個比例（約 29% 年化，但一遊戲年＝365 遊戲日≈60 真實日） */
  dailyYield: 0.0008,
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

export const reitDailyRent = (r: Pick<ReitState, "units"> | undefined): number => Math.floor(reitSoldValue(r) * REIT.dailyYield);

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
}
