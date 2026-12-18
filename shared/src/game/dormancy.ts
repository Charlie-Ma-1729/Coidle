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

/**
 * 掌權者離線太久時，現有股東的注資不用核准，直接照估值成交（價格公式不變）。
 * afterDays：掌權者離線幾天以上；dailyPct：每位股東 24 小時內最多注入估值的百分之幾。
 * 注資申請（要核准的）有效期拉長到 requestTtlDays，掌權者隔天回來還看得到。
 */
export const CAPITAL_DIRECT = { afterDays: 3, dailyPct: 5, requestTtlDays: 7 } as const;
export const CAPITAL_REQUEST_TTL_MS = CAPITAL_DIRECT.requestTtlDays * DAY_MS;
export const capitalDirectOpen = (controllerLastSeenAt: number, now: number): boolean => daysOffline(controllerLastSeenAt, now) >= CAPITAL_DIRECT.afterDays;
/** 今天還能直接注入多少（valuation＝公司估值，usedToday＝這位股東 24 小時內已直接注入的金額） */
export const capitalDirectRoom = (valuation: number, usedToday: number): number => Math.max(0, Math.floor((valuation * CAPITAL_DIRECT.dailyPct) / 100) - usedToday);

export const escrowExpired = (createdAt: number, now: number): boolean => now - createdAt >= ESCROW_EXPIRE_DAYS * DAY_MS;

/** 休眠股的優先承接（第二期 E）：賣方（休眠者）要持有 ≥ 5%；每位承接者每天 ≤ 賣方持股的 10%；整個休眠期累計 ≤ 50% */
export const TAKEOVER = { minPct: 5, dailyPct: 10, totalPct: 50, buyerActiveDays: 3, buyerOpsDays: 7 } as const;

/**
 * 這位休眠者還能被承接多少股。hold＝現在持有，taken＝他最後一次上線之後已被承接的股數，takenByBuyerToday＝這位承接者 24 小時內已買的；
 * 「原始持股」＝ hold + taken（休眠期開始時的持股）。
 */
export function takeoverRoom(hold: number, taken: number, takenByBuyerToday: number, totalShares: number): { room: number; original: number; eligible: boolean } {
  const original = hold + taken;
  const eligible = totalShares > 0 && original * 100 >= totalShares * TAKEOVER.minPct;
  if (!eligible) return { room: 0, original, eligible };
  const byTotal = Math.floor((original * TAKEOVER.totalPct) / 100) - taken;
  const byDaily = Math.floor((original * TAKEOVER.dailyPct) / 100) - takenByBuyerToday;
  return { room: Math.max(0, Math.min(byTotal, byDaily, hold)), original, eligible };
}

/** 集團掌權者休眠時的代行者（第二期 B）：活躍股東中持股最多者；本人持股 ≥ 5%、活躍股東合計 ≥ 20%（流通股） */
export const PROXY = { minPct: 5, activePct: 20 } as const;
export function proxyOf(controllerId: number | null, holders: { userId: number; shares: number; lastSeenAt: number }[], total: number, now: number): number | null {
  if (controllerId === null || total <= 0) return null;
  const ctrl = holders.find((h) => h.userId === controllerId);
  if (!ctrl || dormancyOf(ctrl.lastSeenAt, now) !== "dormant") return null;
  const active = holders.filter((h) => h.userId !== controllerId && h.shares > 0 && dormancyOf(h.lastSeenAt, now) !== "dormant");
  if (active.reduce((a, h) => a + h.shares, 0) * 100 < total * PROXY.activePct) return null;
  const top = [...active].sort((a, b) => b.shares - a.shares || a.userId - b.userId)[0];
  return top && top.shares * 100 >= total * PROXY.minPct ? top.userId : null;
}

/** 一筆託管中的股利（稅前；領取時才扣稅，逾期回流公司時整筆退回） */
export interface EscrowEntry {
  id: number;
  /** 商場 `m:<id>` 或集團 `g:<id>` */
  scope: string;
  name: string;
  gross: number;
  /** dividend＝休眠期間的股利（領取扣稅、逾期回公司）；sale＝被承接的股份價款（已稅後、永不逾期） */
  kind: "dividend" | "sale";
  createdAt: number;
  expiresAt: number;
}
