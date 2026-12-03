import { describe, expect, it } from "vitest";
import { IMPACT_DEPTH, IMPACT_MAX, priceImpact } from "./impact";
import { PriceEngineV2 } from "./engine";
import { STOCK_GROUPS } from "./stocks";
import { DEFAULT_SERVER_CLOCK } from "../time";
import { WORLD_EPOCH_MS } from "../world";
import { MARKET_FEE_RATE } from "../market";
import { tickOf } from "../tickSize";

const g = STOCK_GROUPS[0]!;

describe("價格衝擊", () => {
  it("淨買超推高、賣超壓低、每天減半、上限 ±0.5%", () => {
    const depth = IMPACT_DEPTH[g.tier];
    expect(priceImpact(g, [])).toBe(0);
    expect(priceImpact(g, [depth / 2])).toBeCloseTo(0.0025, 9);
    expect(priceImpact(g, [0, depth / 2])).toBeCloseTo(0.00125, 9);
    expect(priceImpact(g, [depth * 100])).toBe(IMPACT_MAX);
    expect(priceImpact(g, [-depth * 100])).toBe(-IMPACT_MAX);
    expect(priceImpact(g, [0, 0, 0, depth])).toBe(0);
  });

  it("不管多少帳號一起操作，最大價差都賺不回來回手續費", () => {
    const buy = 1 - IMPACT_MAX;
    const sell = 1 + IMPACT_MAX;
    expect(sell * (1 - MARKET_FEE_RATE) - buy * (1 + MARKET_FEE_RATE)).toBeLessThanOrEqual(0);
  });

  it("引擎：偏移只疊在報價上（約 ±0.5%），拿掉衝擊後之後的價格回到原樣", () => {
    const opts = { startRealMs: WORLD_EPOCH_MS };
    const base = new PriceEngineV2(99, DEFAULT_SERVER_CLOCK, opts);
    const D = base.startDay;
    let hitDay = -1;
    const hit = new PriceEngineV2(99, DEFAULT_SERVER_CLOCK, {
      ...opts,
      impact: (key, day) => {
        if (key !== g.key || day <= D + 5) return 0;
        if (hitDay < 0) hitDay = day;
        return day === hitDay ? IMPACT_MAX : 0;
      },
    });
    for (let i = 0; i < 20; i++) {
      const a = base.candle(g.key, i)!;
      const b = hit.candle(g.key, i)!;
      const diff = Math.abs(b.close - a.close);
      expect(diff).toBeLessThanOrEqual(a.close * IMPACT_MAX + 2 * tickOf(a.close));
    }
    expect(hitDay).toBeGreaterThan(D);
    expect(hit.candle(g.key, 19)).toEqual(base.candle(g.key, 19));
  });
});
