// 股市「行情熱絡度」：給金融業的證券手續費（階段 8.1c）用。
// 定義：某個交易日全部標的「收盤對前收的漲跌幅絕對值」平均，除以基準（MARKET_HEAT.baseline）後夾在 lo–hi；休市日＝0。
// 實際數字由伺服器的股市引擎算出（引擎是決定性的，同一個種子同一天結果固定），用 setMarketHeatProvider 掛進來；
// 沒掛（單元測試、機器人模擬、引擎尚未起算的歷史日）就用依日期決定的假行情 calendarHeat，平均約 1。
import { isTradingDay } from "./exchange";

export const MARKET_HEAT = {
  /** 全市場「平均單日絕對漲跌幅」的基準：等於這個數字時熱度 ＝ 1 */
  baseline: 0.012,
  lo: 0.4,
  hi: 2.5,
};

type Provider = (day: number) => number | null;
let provider: Provider | null = null;
/** 伺服器啟動時掛上真實股市引擎；傳 null 取消 */
export function setMarketHeatProvider(p: Provider | null): void {
  provider = p;
}

/** 平均絕對漲跌幅 → 熱度 */
export const heatFromMove = (avgAbsMove: number): number => Math.min(MARKET_HEAT.hi, Math.max(MARKET_HEAT.lo, avgAbsMove / MARKET_HEAT.baseline));

const hash01 = (n: number): number => {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
};

/** 沒有引擎時的替代：依日期決定、帶一點連續性（每 3 個交易日同一個大方向）的假行情，平均約 1 */
export function calendarHeat(day: number): number {
  if (!isTradingDay(day)) return 0;
  const regime = hash01(Math.floor(day / 3) + 7) - 0.5; // −0.5…0.5
  const noise = hash01(day) - 0.5;
  return Math.min(MARKET_HEAT.hi, Math.max(MARKET_HEAT.lo, 1 + 0.9 * regime + 0.5 * noise));
}

/** 這個遊戲日的行情熱度：休市日 0；有引擎用引擎，沒有就用 calendarHeat */
export function marketHeat(day: number): number {
  if (!isTradingDay(day)) return 0;
  const v = provider?.(day);
  return v === null || v === undefined ? calendarHeat(day) : v;
}
