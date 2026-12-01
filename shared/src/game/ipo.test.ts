import { describe, expect, it } from "vitest";
import { IPO, ipoBlocker, type IpoFacts } from "./ipo";

const ok: IpoFacts = { hasGroup: true, totalRevenue: IPO.minRevenue, profitDays: IPO.minProfitDays, outstanding: 1000 };

describe("集團 IPO 資格", () => {
  it("沒開集團就不能發行（不管商場多大）", () => {
    expect(ipoBlocker({ ...ok, hasGroup: false, totalRevenue: IPO.minRevenue * 10 }, 100)).toMatch(/設立集團/);
  });
  it("有集團且達標可以發行", () => {
    expect(ipoBlocker(ok, 100)).toBeNull();
  });
  it("營業額、獲利天數、股數仍要達標", () => {
    expect(ipoBlocker({ ...ok, totalRevenue: IPO.minRevenue - 1 }, 100)).toMatch(/累計營業額/);
    expect(ipoBlocker({ ...ok, profitDays: IPO.minProfitDays - 1 }, 100)).toMatch(/賺錢/);
    expect(ipoBlocker(ok, IPO.minOffered - 1)).toMatch(/至少/);
    expect(ipoBlocker(ok, 301)).toMatch(/最多/);
  });
});
