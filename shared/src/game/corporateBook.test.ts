import { describe, expect, it } from "vitest";
import { CORP_BOOK, conservativePrice, corpBookDailyBlocker, corpBookDailyRoom, corpBookPriceBlocker, corpBookTargetBlocker, corpDividendGross, wouldCycle } from "./corporateBook";

describe("公司買玩家集團：公允價帶", () => {
  it("買單不能高於公允價 +5%，賣單不能低於 −5%；帶內與邊界可以", () => {
    expect(corpBookPriceBlocker("buy", 105, 100)).toBeNull();
    expect(corpBookPriceBlocker("buy", 105.01, 100)).toMatch(/不能高於/);
    expect(corpBookPriceBlocker("sell", 95, 100)).toBeNull();
    expect(corpBookPriceBlocker("sell", 94.99, 100)).toMatch(/不能低於/);
    // 買單低價、賣單高價永遠可以（對公司有利）
    expect(corpBookPriceBlocker("buy", 1, 100)).toBeNull();
    expect(corpBookPriceBlocker("sell", 999, 100)).toBeNull();
    expect(corpBookPriceBlocker("buy", 10, 0)).toMatch(/估值不足/);
  });
});

describe("每日額度", () => {
  it("公司現金的 2% 減去已用（含還掛著的買單），不為負", () => {
    expect(corpBookDailyRoom(1_000_000, 0)).toBe(20_000);
    expect(corpBookDailyRoom(1_000_000, 15_000)).toBe(5_000);
    expect(corpBookDailyRoom(1_000_000, 50_000)).toBe(0);
    expect(corpBookDailyRoom(-5, 0)).toBe(0);
    expect(corpBookDailyBlocker(1_000_000, 0, 20_000)).toBeNull();
    expect(corpBookDailyBlocker(1_000_000, 0, 20_001)).toMatch(/每個遊戲日/);
    expect(CORP_BOOK.dailyPct).toBe(0.02);
  });
});

describe("保守估值", () => {
  it("成交價與公允價取小；沒有成交就用公允價；都沒有是 0", () => {
    expect(conservativePrice(120, 100)).toBe(100);
    expect(conservativePrice(80, 100)).toBe(80);
    expect(conservativePrice(null, 100)).toBe(100);
    expect(conservativePrice(90, 0)).toBe(90);
    expect(conservativePrice(null, 0)).toBe(0);
  });
});

describe("不買自己／關係人／互持", () => {
  it("對象限制的優先順序與訊息", () => {
    expect(corpBookTargetBlocker({ buyer: 1, target: 1, related: true, cyclic: false })).toMatch(/自己集團/);
    expect(corpBookTargetBlocker({ buyer: 1, target: 2, related: true, cyclic: false })).toMatch(/關係企業/);
    expect(corpBookTargetBlocker({ buyer: 1, target: 2, related: false, cyclic: true })).toMatch(/互相持股/);
    expect(corpBookTargetBlocker({ buyer: 1, target: 2, related: false, cyclic: false })).toBeNull();
  });
  it("環偵測：直接互持、繞一圈都擋；單向鏈與菱形不擋", () => {
    const g = (edges: Record<number, number[]>) => (m: number) => edges[m] ?? [];
    // 2 已持有 1：1 買 2 會形成 1↔2
    expect(wouldCycle(g({ 2: [1] }), 1, 2)).toBe(true);
    // 1 想買 2，2 持有 3，3 持有 1：繞一圈
    expect(wouldCycle(g({ 2: [3], 3: [1] }), 1, 2)).toBe(true);
    // 單向鏈 2→3→4，與 1 無關
    expect(wouldCycle(g({ 2: [3], 3: [4] }), 1, 2)).toBe(false);
    // 菱形 2→3,2→4,3→5,4→5：不含 1
    expect(wouldCycle(g({ 2: [3, 4], 3: [5], 4: [5] }), 1, 2)).toBe(false);
    // 圖本身有別處的環（3↔4）不會讓演算法卡住
    expect(wouldCycle(g({ 2: [3], 3: [4], 4: [3] }), 1, 2)).toBe(false);
  });
});

describe("公司股東的股利", () => {
  it("按持股比例無條件捨去，總和不超過宣布金額", () => {
    expect(corpDividendGross(1_000_001, 3333, 10_000)).toBe(333_300);
    expect(corpDividendGross(100, 0, 10_000)).toBe(0);
    const parts = [3333, 3333, 3334].map((s) => corpDividendGross(1_000_001, s, 10_000));
    expect(parts.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(1_000_001);
  });
});
