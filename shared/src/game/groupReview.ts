// 集團層決策工具（P6，見 docs/group-interaction.md）：事業業績考核、改善計畫／撤退、集團品牌。
// 全部是純函式；沒有任何系統發錢：撤退只是把事業的現金與資產回收價值搬回集團庫，改善計畫是花錢（費用離開世界）。

export const REVIEW = {
  /** 每一期的長度（遊戲日）。約一季 */
  periodDays: 90,
  /** 每期目標：期間營運淨利 ≥ 開辦費 × 這個比例 */
  targetPct: 0.12,
  /** 連續未達標幾期就要做「改善計畫或撤退」的決定 */
  planAfter: 2,
  /** 決定期限（遊戲日）；逾期自動採改善計畫並額外扣品牌 */
  planDays: 30,
  /** 改善計畫的顧問費（開辦費的比例，從事業現金付） */
  planFeePct: 0.03,
  /** 集團品牌 */
  brandStart: 50,
  brandPass: 2,
  brandFail: -3,
  brandPlanTimeout: -3,
  brandCaught: -8,
  brandWithdraw: -2,
  /** 品牌 0–100 對標案信用的影響：±3%（50 為 0） */
  creditBonus: 0.03,
} as const;

/** 事業的考核狀態（GState.rv；沒有就從現在開始算第一期） */
export interface ReviewState {
  /** 這一期累計的營運淨利（每日營收−成本；不含買資產等資本支出） */
  acc: number;
  /** 這一期開始的遊戲日 */
  start: number;
  /** 連續未達標期數 */
  fails: number;
  /** 累計達標期數 */
  passes: number;
  /** 待決定的改善計畫（期限＝遊戲日）；有它時，等掌權者選「改善」或「撤退」 */
  plan?: { deadline: number };
  /** 最近一期結果 */
  last?: { day: number; profit: number; target: number; ok: boolean };
}

/** 集團品牌（GroupState.brand；沒有就是起始值） */
export interface BrandState {
  score: number;
}

export const reviewTarget = (openCost: number): number => Math.round(openCost * REVIEW.targetPct);
export const planFee = (openCost: number): number => Math.round(openCost * REVIEW.planFeePct);
export const clampBrand = (n: number): number => Math.max(0, Math.min(100, Math.round(n * 10) / 10));
export const brandOf = (g: { brand?: BrandState } | undefined): number => g?.brand?.score ?? REVIEW.brandStart;

/** 品牌對標案信用的加減成：50 分為 0，100 分 +3%，0 分 −3% */
export function brandCredit(credit: number, score: number | undefined): number {
  if (score === undefined) return credit;
  const f = Math.max(-1, Math.min(1, (score - REVIEW.brandStart) / REVIEW.brandStart));
  return Math.max(0, Math.min(100, Math.round(credit * (1 + REVIEW.creditBonus * f) * 100) / 100));
}

export const brandLabel = (score: number): string => (score >= 75 ? "名聲卓著" : score >= 58 ? "信譽良好" : score >= 42 ? "普通" : score >= 25 ? "信譽受損" : "信譽低落");

/** 這一期的結果（到期才呼叫） */
export function reviewResult(profitDelta: number, openCost: number): { ok: boolean; target: number } {
  const target = reviewTarget(openCost);
  return { ok: profitDelta >= target, target };
}

// ───────── 事業出售（賣給別的玩家集團，零和） ─────────
export const SALE = {
  /** 估值：資產回收價值 ＋ 近 30 天平均日淨利 × 這個天數（現金不算，賣方先取回） */
  profitDays: 90,
  /** 成交價要落在估值的這個範圍內，避免用出售當匯款管道 */
  minMult: 0.6,
  maxMult: 1.4,
  /** 開辦至少幾天才能賣 */
  minAgeDays: 30,
  /** 邀請有效時間 */
  inviteMs: 72 * 3_600_000,
  /** 同一個賣方兩次成交的間隔（真實時間，約 30 遊戲日），防止反覆用溢價搬錢 */
  cooldownMs: 5 * 86_400_000,
  /** 雙方關係值至少多少 */
  minRelation: 55,
} as const;

export const ventureValue = (assetValue: number, avgDailyProfit: number): number => Math.round(assetValue + Math.max(0, avgDailyProfit) * SALE.profitDays);
export const salePriceRange = (value: number): { min: number; max: number } => ({ min: Math.round(value * SALE.minMult), max: Math.round(value * SALE.maxMult) });

/** 給畫面的出售一筆 */
export interface SaleView {
  id: number;
  role: "seller" | "buyer";
  status: "pending" | "done" | "declined" | "cancelled" | "expired";
  kindName: string;
  vkey: string;
  ventureName: string;
  otherName: string;
  price: number;
  createdAt: number;
  expiresAt: number;
}
