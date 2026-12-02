import { afterEach, describe, expect, it } from "vitest";
import { FIN, MARKET_HEAT, calendarHeat, financeDay, heatFromMove, isTradingDay, marketHeat, setMarketHeatProvider, type GCtx, type GState } from "@coidle/shared";

// 金融業 8.1c：證券營業所手續費。熱度＝全市場平均絕對漲跌幅；休市日委託 0；固定費照付。規格見 docs/venture-finance.md。
afterEach(() => setMarketHeatProvider(null));

const days = (): { open: number; closed: number } => {
  let open = -1;
  let closed = -1;
  for (let d = 400; d < 460 && (open < 0 || closed < 0); d++) {
    if (isTradingDay(d)) {
      if (open < 0) open = d;
    } else if (closed < 0) closed = d;
  }
  return { open, closed };
};
const st = (brokers: number, branches = 0): GState => ({ assets: { broker: brokers, branch: branches }, prices: { fee: 1 }, xp: {}, deep: { finance: { reserve: FIN.reserveBase } } }) as unknown as GState;
const ctx = (day: number): GCtx => ({ day, shops: 5 }) as unknown as GCtx;

describe("行情熱度", () => {
  it("平均漲跌幅換算熱度、夾在上下限", () => {
    expect(heatFromMove(MARKET_HEAT.baseline)).toBeCloseTo(1, 6);
    expect(heatFromMove(0)).toBe(MARKET_HEAT.lo);
    expect(heatFromMove(1)).toBe(MARKET_HEAT.hi);
  });
  it("備援行情：決定性、休市日 0、交易日平均約 1", () => {
    const { open, closed } = days();
    expect(calendarHeat(closed)).toBe(0);
    expect(calendarHeat(open)).toBe(calendarHeat(open));
    let sum = 0;
    let n = 0;
    for (let d = 400; d < 800; d++) if (isTradingDay(d)) (sum += calendarHeat(d)), n++;
    expect(sum / n).toBeGreaterThan(0.85);
    expect(sum / n).toBeLessThan(1.15);
  });
  it("掛上引擎就用引擎；引擎回傳 null 用備援；休市日永遠 0", () => {
    const { open, closed } = days();
    setMarketHeatProvider(() => 2);
    expect(marketHeat(open)).toBe(2);
    expect(marketHeat(closed)).toBe(0);
    setMarketHeatProvider(() => null);
    expect(marketHeat(open)).toBe(calendarHeat(open));
  });
});

describe("證券營業所每日收支", () => {
  it("休市日沒有委託、沒有手續費，但固定費照付", () => {
    const { closed } = days();
    const out = financeDay(st(2), ctx(closed));
    expect(out.m.orders).toBe(0);
    expect(out.revenue).toBe(0);
    expect(out.cost).toBe(2 * FIN.brokerUpkeep);
  });
  it("行情越熱委託越多、手續費越多；達處理上限就封頂", () => {
    const { open } = days();
    setMarketHeatProvider(() => 0.5);
    const cold = financeDay(st(1), ctx(open));
    setMarketHeatProvider(() => 1.5);
    const hot = financeDay(st(1), ctx(open));
    expect(hot.revenue).toBeGreaterThan(cold.revenue);
    setMarketHeatProvider(() => MARKET_HEAT.hi);
    const big = financeDay(st(1), { day: open, shops: 60 } as unknown as GCtx);
    expect(big.m.orders).toBeLessThanOrEqual(FIN.brokerCap);
  });
  it("決定性：同一天同樣輸入同樣結果；沒有營業所＝沒有證券收入", () => {
    const { open } = days();
    expect(financeDay(st(2), ctx(open))).toEqual(financeDay(st(2), ctx(open)));
    const none = financeDay(st(0), ctx(open));
    expect(none.m.orders).toBe(0);
    expect(none.revenue).toBe(0);
    expect(none.cost).toBe(0);
  });
  it("分行收入不受影響（加營業所只增不減）", () => {
    const { open } = days();
    const a = financeDay(st(0, 2), ctx(open));
    const b = financeDay(st(1, 2), ctx(open));
    expect(b.revenue).toBeGreaterThanOrEqual(a.revenue);
  });
});
