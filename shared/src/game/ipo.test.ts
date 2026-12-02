import { describe, expect, it } from "vitest";
import { IPO, ipoBlocker, ipoDilutionFactor, ipoIssuerFee, type IpoFacts } from "./ipo";

const ok: IpoFacts = { hasGroup: true, totalRevenue: IPO.minRevenue, groupDays: IPO.minGroupDays, ventureCount: IPO.minVentures, profitDays: IPO.minProfitDays, outstanding: 1000 };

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
  it("集團要設立滿 30 遊戲日、旗下至少 2 個事業（含商場）", () => {
    expect(ipoBlocker({ ...ok, groupDays: IPO.minGroupDays - 1 }, 100)).toMatch(/設立滿/);
    expect(ipoBlocker({ ...ok, ventureCount: IPO.minVentures - 1 }, 100)).toMatch(/事業/);
  });
  it("發行費是募得金額的 5%，沒募到錢就是 0", () => {
    expect(ipoIssuerFee(1_000_000)).toBe(50_000);
    expect(ipoIssuerFee(0)).toBe(0);
  });
  it("稀釋倍數：流通 1000 股、釋出 300 股 → 現有股東剩 1000/1300", () => {
    expect(ipoDilutionFactor(1000, 300)).toBeCloseTo(1000 / 1300, 6);
  });
});
