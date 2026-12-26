// WIN5：中央開催日最後五場，猜中每一場的冠軍。彩池制，返還率七成（不做累積獎金）。
import { BET_LIMIT } from "./bets";
import { racesOn, type RaceMeta } from "./schedule";

export const WIN5_LEGS = 5;
export const WIN5_RATE = 0.7;

/** 這一天的 WIN5 指定場；沒有中央開催（或不足五場）就是空的 */
export function win5Races(day: number): RaceMeta[] {
  const central = racesOn(day).filter((r) => r.venue.kind === "central");
  if (central.length < WIN5_LEGS) return [];
  return central.sort((a, b) => a.minute - b.minute || a.id.localeCompare(b.id)).slice(-WIN5_LEGS);
}

export function win5Odds(prob: number, pool: number, on: number): number {
  if (prob <= 0) return 0;
  const staked = BET_LIMIT.systemPool * prob + on;
  return Math.max(1.1, Math.floor((((BET_LIMIT.systemPool + pool) * WIN5_RATE) / staked) * 10) / 10);
}
