import type { BetType } from "./bets";
import type { RatedRunner, Runner } from "./race";
import type { RaceMeta } from "./schedule";

export interface RaceSummary extends RaceMeta {
  /** 發走的伺服器時間（毫秒） */
  postMs: number;
}
export interface KeibaBoard {
  nowMs: number;
  wallet: number;
  races: RaceSummary[];
  bets: KeibaBetView[];
  /** 下一個還能買的 WIN5；沒有就是 null */
  win5: { day: number; closesMs: number; carry: number; legs: { id: string; label: string; runners: number }[] } | null;
}
export interface KeibaBetView {
  id: number;
  raceId: string;
  label: string;
  type: BetType | "win5";
  combo: number[];
  stake: number;
  status: "open" | "won" | "lost";
  payout: number;
}
export interface RaceView {
  nowMs: number;
  wallet: number;
  race: RaceSummary;
  runners: Runner[];
  winOdds: number[];
  placeOdds: number[];
  /** 截止之後才有：轉播與事業場景用它算出整場比賽 */
  replay: { rated: RatedRunner[]; seed: number } | null;
  /** 確定之後才有 */
  result: { order: number[]; times: number[]; payouts: { type: BetType; combo: number[]; odds: number }[] } | null;
  bets: KeibaBetView[];
  /** 本場全服銷售彙總（不含個別玩家） */
  sales: { total: number; byType: { type: BetType; stake: number }[] };
}

/** 投注在發走前幾秒截止 */
export const CUTOFF_SECONDS = 60;
/** 衝線後幾秒確定、派彩 */
export const CONFIRM_SECONDS = 75;
