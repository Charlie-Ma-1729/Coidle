// 呼値（股價的最小跳動單位），仿東證一般股票的級距簡化。40 檔股市與玩家集團的限價單都用同一張表。
// 各級距的上限本身也是下一級跳動單位的整數倍，跨級距進位不會落在跳動點外。
const TICKS: readonly [upTo: number, tick: number][] = [
  [3_000, 1],
  [5_000, 5],
  [30_000, 10],
  [50_000, 50],
  [300_000, 100],
  [500_000, 500],
  [3_000_000, 1_000],
  [5_000_000, 5_000],
  [30_000_000, 10_000],
  [50_000_000, 50_000],
];

export const tickOf = (price: number): number => TICKS.find(([upTo]) => price <= upTo)?.[1] ?? 100_000;

const snap = (price: number, round: (n: number) => number): number => {
  const t = tickOf(price);
  // 1e-9：容許浮點尾數（例如 3000.0000000001）
  return Math.max(1, round(price / t + (round === Math.floor ? 1e-9 : round === Math.ceil ? -1e-9 : 0)) * t);
};

/** 最接近的呼値 */
export const roundTick = (price: number): number => snap(price, Math.round);
/** 不高於 price 的呼値（最低 1） */
export const floorTick = (price: number): number => snap(price, Math.floor);
/** 不低於 price 的呼値 */
export const ceilTick = (price: number): number => snap(price, Math.ceil);
