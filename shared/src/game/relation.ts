// 集團關係值（見 docs/group-interaction.md「集團關係值」）：兩個對象（商場；成立集團後是集團，也就是創辦的那座商場）
// 之間有一個 0–100 的關係值，沒有往來是中立 50。**純函式、可重算**：由雙方的往來紀錄加總，帶衰減（長期沒往來慢慢回到 50），
// 不存任何新狀態、不給任何金錢（只改變接受率與資格），所以不新增資金路徑，也不用資料庫遷移。

export type RelationKind =
  | "alliance" /* 聯名協議生效 */
  | "joint" /* 聯名活動（一起辦） */
  | "trade" /* 貿易成交（資金／貨物） */
  | "attack" /* 商戰搶客（對對方發動） */
  | "ended"; /* 單方面提前結束聯名 */

export interface RelationEvent {
  kind: RelationKind;
  /** 發生時間（真實毫秒） */
  ts: number;
}

/** 單次加減分（衰減前） */
export const RELATION_WEIGHT: Record<RelationKind, number> = { alliance: 8, joint: 3, trade: 2, attack: -8, ended: -4 };
/** 同一天（真實 24 小時）所有事件加總的上限，避免用大量小額交易刷出高關係 */
export const RELATION_DAY_CAP = { up: 3, down: -8 };
/** 衰減半衰期（真實時間）：10 天沒往來，關係往 50 回一半 */
export const RELATION_HALF_LIFE_MS = 10 * 86_400_000;
const DAY_MS = 86_400_000;

/** 關係值 0–100（沒有往來＝50） */
export function relationValue(events: RelationEvent[], now: number): number {
  const buckets = new Map<number, number>();
  for (const e of events) {
    if (e.ts > now) continue;
    const b = Math.floor(e.ts / DAY_MS);
    buckets.set(b, (buckets.get(b) ?? 0) + RELATION_WEIGHT[e.kind]);
  }
  let sum = 0;
  for (const [b, raw] of buckets) {
    const capped = Math.max(RELATION_DAY_CAP.down, Math.min(RELATION_DAY_CAP.up, raw));
    const age = now - (b * DAY_MS + DAY_MS / 2);
    sum += capped * Math.pow(0.5, Math.max(0, age) / RELATION_HALF_LIFE_MS);
  }
  return Math.max(0, Math.min(100, Math.round((50 + sum) * 10) / 10));
}

export type RelationLabel = "交惡" | "冷淡" | "普通" | "良好" | "友好";
export function relationLabel(v: number): RelationLabel {
  return v >= 70 ? "友好" : v >= 56 ? "良好" : v > 44 ? "普通" : v > 30 ? "冷淡" : "交惡";
}

/** 對方答應邀約的機率修正（加在底下的機率上）：≥70 最多 +10%、≤30 最多 −10%，中間線性 */
export function relationAcceptMod(v: number): number {
  if (v >= 50) return Math.min(0.1, ((v - 50) / 20) * 0.1);
  return -Math.min(0.1, ((50 - v) / 20) * 0.1);
}

/** 合資等需要的資格：關係值 ≥ 60 */
export const RELATION_JV_MIN = 60;

/**
 * 集團層級的顯示值：成立集團當下，商場間的關係「繼承」成集團間關係，打 8 折（偏離 50 的部分 ×0.8），
 * 之後隨集團成立的時間慢慢回到 1.0（60 個遊戲日——約真實 10 天——滿）。
 */
export function groupScale(groupAgeMs: number): number {
  return 0.8 + 0.2 * Math.max(0, Math.min(1, groupAgeMs / (10 * 86_400_000)));
}
export const scaleRelation = (v: number, scale: number): number => Math.round((50 + (v - 50) * scale) * 10) / 10;
