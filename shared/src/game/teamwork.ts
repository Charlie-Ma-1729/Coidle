// 多人共營優勢：一座商場有多位成員「近期真的有在經營」時，輪流顧店、分工處理，客流多一點點。
// 只算活躍的成員（近 3 遊戲日內下過指令），掛名不算；單人經營＝1（和以前完全相同）。
import type { MallState } from "./types";

/** 這麼久內有動作的成員才算「在顧店」（3 遊戲日） */
export const TEAM_ACTIVE_TICKS = 288 * 3;
/** 每多一位活躍成員的客流加成 */
export const TEAM_DRAW_PER_HAND = 0.03;
/** 最多算到幾位（超過不再增加） */
export const TEAM_MAX_HANDS = 4;

/** 近期活躍的成員數（至少 1；受成員人數 size 限制，退出的成員不算） */
export function activeHands(s: Pick<MallState, "tick" | "meta">): number {
  const t = s.meta?.team;
  if (!t) return 1;
  const live = Object.values(t.members ?? {}).filter((m) => s.tick - m.lastTick <= TEAM_ACTIVE_TICKS).length;
  return Math.max(1, Math.min(live, t.size ?? 1, TEAM_MAX_HANDS));
}

/** 共營客流乘數：1 人＝1，4 人＝1.09 */
export function teamTrafficMult(s: Pick<MallState, "tick" | "meta">): number {
  return 1 + TEAM_DRAW_PER_HAND * (activeHands(s) - 1);
}
