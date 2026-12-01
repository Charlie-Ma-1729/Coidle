// 玩家商場的公開收購（TOB，階段 6.5 第一版：個人錢包對上市商場）。狀態機與結算金額在 ma.ts／securities.ts，
// 這裡只有時程、價格與資格的純規則與畫面型別；握手、託管與持股搬移在 server/src/world/tob.ts。
import type { TenderKind, TenderState } from "./ma";
import { SQUEEZE_OUT_PCT, VETO_PCT } from "./ma";

export const TOB = {
  /** 宣告到開始收購的公告期（真實時間，約 1 遊戲日） */
  announceMs: 4 * 3_600_000,
  /** 收購期間（真實時間，約 7 遊戲日） */
  openMs: 28 * 3_600_000,
  /** 收購價相對參考價的溢價範圍：敵意至少 10%、友好至少 5%，都不超過 40% */
  premiumMinHostile: 0.1,
  premiumMinFriendly: 0.05,
  premiumMax: 0.4,
  /** 一個收購方同時最多一檔；一座商場同時最多一檔 */
  maxActivePerBidder: 1,
  /** 持股跨過這個比例（超過）就只能走公開收購，不能在二級市場或認購一路買上去 */
  mustTenderPct: VETO_PCT,
  squeezePct: SQUEEZE_OUT_PCT,
};

export const premiumRange = (kind: TenderKind): { min: number; max: number } => ({ min: kind === "friendly" ? TOB.premiumMinFriendly : TOB.premiumMinHostile, max: TOB.premiumMax });

export interface TobFacts {
  kind: TenderKind;
  price: number;
  ref: number;
  maxShares: number;
  minShares: number;
  outstanding: number;
  /** 收購方目前持股 */
  held: number;
}

/** 收購條件檢查；可以回 null，不行回原因 */
export function tobBlocker(f: TobFacts): string | null {
  if (!(f.ref > 0)) return "這座商場還沒有參考價";
  const r = premiumRange(f.kind);
  const lo = Math.ceil(f.ref * (1 + r.min) * 100) / 100;
  const hi = Math.floor(f.ref * (1 + r.max) * 100) / 100;
  if (!(f.price >= lo) || !(f.price <= hi)) return `${f.kind === "friendly" ? "友好" : "敵意"}收購價要在參考價的 ${Math.round(r.min * 100)}–${Math.round(r.max * 100)}% 溢價內（${lo.toLocaleString()}–${hi.toLocaleString()}）`;
  if (!Number.isInteger(f.maxShares) || !Number.isInteger(f.minShares) || f.minShares < 1) return "股數要是整數，最低收購股數至少 1";
  if (f.minShares > f.maxShares) return "最低收購股數不能大於上限";
  if (f.maxShares > f.outstanding - f.held) return `上限超過其他股東持有的股數（${Math.max(0, f.outstanding - f.held).toLocaleString()}）`;
  return null;
}

/** 持股比例會不會超過「一定要走公開收購」的門檻 */
export const crossesTenderLine = (held: number, add: number, outstanding: number): boolean => outstanding > 0 && (held + add) / outstanding > TOB.mustTenderPct;

/** 收購期間：收購方不能在二級市場買賣目標股票（內線禁止期） */
export const TOB_ACTIVE: readonly TenderState[] = ["announced", "open"];

export interface TobView {
  id: number;
  mallId: number;
  mallName: string;
  bidderName: string;
  kind: TenderKind;
  price: number;
  /** 相對收購當時參考價的溢價 */
  premium: number;
  maxShares: number;
  minShares: number;
  status: TenderState;
  opensAt: number;
  closesAt: number;
  /** 目前已應賣的股數 */
  tendered: number;
  /** 友好收購：目標商場管事的人是否已同意 */
  accepted: boolean;
  isBidder: boolean;
  /** 我能不能同意（友好、尚未同意、我是目標商場管事的人） */
  canAccept: boolean;
  mine?: { tendered: number; free: number };
  /** 結束後 */
  bought?: number;
  paid?: number;
}
