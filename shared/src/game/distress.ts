// 事業沒錢的四階段（規則與門檻，伺服器與畫面共用）。
export const DISTRESS = {
  /** 欠錢幾天後欠薪、停業、清算 */
  unpaidAfter: 20,
  closeAfter: 50,
  liquidateAfter: 80,
  /** 上線時已經欠錢的事業多給幾天 */
  grace: 60,
  unpaidRevenue: 0.7,
  /** 清算時資產回收再打幾折 */
  fireSale: 0.5,
} as const;
export const DISTRESS_NAME = ["正常", "資金吃緊", "欠薪", "停業", "清算"] as const;
type Distressed = { cash?: number; distress?: { since: number } };
export function distressStage(v: Distressed, day: number): 0 | 1 | 2 | 3 | 4 {
  if (!v.distress || (v.cash ?? 0) >= 0) return 0;
  const d = day - v.distress.since;
  return d >= DISTRESS.liquidateAfter ? 4 : d >= DISTRESS.closeAfter ? 3 : d >= DISTRESS.unpaidAfter ? 2 : 1;
}
export const distressRevenue = (v: Distressed, day: number): number => {
  const st = distressStage(v, day);
  return st >= 3 ? 0 : st === 2 ? DISTRESS.unpaidRevenue : 1;
};
