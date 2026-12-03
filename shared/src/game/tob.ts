// 玩家商場的公開收購（TOB，階段 6.5 第一版：個人錢包對上市商場）。狀態機與結算金額在 ma.ts／securities.ts，
// 這裡只有時程、價格與資格的純規則與畫面型別；握手、託管與持股搬移在 server/src/world/tob.ts。
import type { TenderKind, TenderState } from "./ma";
import { SQUEEZE_OUT_PCT, VETO_PCT } from "./ma";
import type { DirectoryEntry } from "./world";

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
  /** 延長收購期間：每次 3 遊戲日、最多 2 次（收購方才能延長） */
  extendMs: 12 * 3_600_000,
  maxExtensions: 2,
  /** 毒藥丸：收購方以外的股東每 4 股無償配 1 股 */
  pillRatio: 0.25,
  /** 發動費用＝目標市值（參考價 × 流通股）的這個比例，由目標商場現金支付、離開遊戲 */
  pillCostRate: 0.005,
  /** 同一座商場兩次毒藥丸至少間隔 2 遊戲日 */
  pillCooldownMs: 8 * 3_600_000,
  /** 反壟斷審查期（2 遊戲日） */
  reviewMs: 8 * 3_600_000,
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

/**
 * 併購後的合計市占：只看名錄公開欄位（主力業態、近 30 天營收），分母含全部商場。
 * 只算收購方原本就有商場的業態（沒有同業就不算併購集中）；多個業態取最高。
 */
export function mergedShare(entries: readonly Pick<DirectoryEntry, "key" | "topCategory" | "revenue30">[], bidderKeys: readonly string[], targetKeys: readonly string[]): number {
  const bidder = entries.filter((e) => bidderKeys.includes(e.key) && !targetKeys.includes(e.key));
  const target = entries.filter((e) => targetKeys.includes(e.key));
  let best = 0;
  for (const cat of new Set(target.map((e) => e.topCategory))) {
    if (!cat || !bidder.some((e) => e.topCategory === cat)) continue;
    const sum = (list: typeof entries) => list.reduce((a, e) => a + (e.topCategory === cat ? Math.max(0, e.revenue30) : 0), 0);
    const all = sum(entries);
    if (all > 0) best = Math.max(best, (sum(bidder) + sum(target)) / all);
  }
  return best;
}

/** 收購價上限（參考價 × 最高溢價） */
export const tobMaxPrice = (ref: number): number => Math.floor(ref * (1 + TOB.premiumMax) * 100) / 100;

/** 毒藥丸配給一位股東的股數 */
export const pillBonus = (held: number): number => Math.floor(held * TOB.pillRatio);

/** 持股比例會不會超過「一定要走公開收購」的門檻 */
export const crossesTenderLine = (held: number, add: number, outstanding: number): boolean => outstanding > 0 && (held + add) / outstanding > TOB.mustTenderPct;

/** 收購期間：收購方不能在二級市場買賣目標股票（內線禁止期） */
export const TOB_ACTIVE: readonly TenderState[] = ["announced", "antitrust_review", "open"];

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
  /** 已延長幾次；毒藥丸是否發動過 */
  extensions: number;
  pilled: boolean;
  /** 合計市占（%）：超過審查門檻時才帶 */
  marketShare?: number;
  /** 我是收購方時：還能不能延長、能加價到多少（不能再加就沒有） */
  canExtend?: boolean;
  raiseMax?: number;
  /** 我是目標商場管事的人時：發動毒藥丸要花的錢 */
  pillCost?: number;
  /** 結束後 */
  bought?: number;
  paid?: number;
}
