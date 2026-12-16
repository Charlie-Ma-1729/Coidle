// 長期未上線的股東（docs/group-inactive-holders.md 第一期：提醒＋股利託管）。純函式，時間一律真實毫秒。
export const DORMANT_WARN_DAYS = 7;
export const DORMANT_DAYS = 10;
/** 託管的股利超過這麼久沒領，整筆回到原公司（視同沒發） */
export const ESCROW_EXPIRE_DAYS = 180;
const DAY_MS = 86_400_000;

export type DormancyLevel = "active" | "warned" | "dormant";

/** 距上次上線幾天（無條件捨去）；lastSeenAt 為 0（舊帳號沒有紀錄）視為 0 天，避免一上線就把所有舊帳號當休眠 */
export function daysOffline(lastSeenAt: number, now: number): number {
  if (!(lastSeenAt > 0)) return 0;
  return Math.max(0, Math.floor((now - lastSeenAt) / DAY_MS));
}

export function dormancyOf(lastSeenAt: number, now: number): DormancyLevel {
  const d = daysOffline(lastSeenAt, now);
  return d >= DORMANT_DAYS ? "dormant" : d >= DORMANT_WARN_DAYS ? "warned" : "active";
}

export const escrowExpired = (createdAt: number, now: number): boolean => now - createdAt >= ESCROW_EXPIRE_DAYS * DAY_MS;

/** 一筆託管中的股利（稅前；領取時才扣稅，逾期回流公司時整筆退回） */
export interface EscrowEntry {
  id: number;
  /** 商場 `m:<id>` 或集團 `g:<id>` */
  scope: string;
  name: string;
  gross: number;
  createdAt: number;
  expiresAt: number;
}
