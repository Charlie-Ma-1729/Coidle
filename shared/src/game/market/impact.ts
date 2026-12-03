// 價格衝擊（階段 9.4）：玩家前幾個交易日的淨買賣金額，讓今天的價格偏移最多 ±0.5%，每個交易日減半。
// 只作用於 40 檔；只讀「今天之前」已經落庫的淨量，所以價格仍然是決定性的。
// 上限刻意小於來回手續費（0.5%×2）：就算自己把偏移從 −0.5% 推到 +0.5%，也賺不回手續費。
import type { StockGroup, StockTier } from "./stocks";

export const IMPACT_MAX = 0.005;
export const IMPACT_DECAY = 0.5;
/** 往回看幾個交易日（再早的影響不到 0.1%，不看） */
export const IMPACT_DAYS = 3;
/** 推滿 ±0.5% 需要的淨買賣金額（流動性三級） */
export const IMPACT_DEPTH: Record<StockTier, number> = { prime: 30_000_000, standard: 15_000_000, growth: 8_000_000 };

/** netByAge[0]＝前一個交易日的淨買進金額（賣超是負的），[1]＝再前一天… */
export function priceImpact(g: StockGroup, netByAge: number[]): number {
  let sum = 0;
  for (let k = 0; k < Math.min(IMPACT_DAYS, netByAge.length); k++) sum += ((netByAge[k]! / IMPACT_DEPTH[g.tier]) * IMPACT_MAX) * Math.pow(IMPACT_DECAY, k);
  return Math.max(-IMPACT_MAX, Math.min(IMPACT_MAX, sum));
}
