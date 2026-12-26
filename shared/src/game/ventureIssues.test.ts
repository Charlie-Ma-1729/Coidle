import { describe, expect, it } from "vitest";
import { ISSUE_CHOICES, VENTURE_ISSUES, issueCost, rollIssue, settleIssues } from "./ventureIssues";
import type { GState } from "./ventureKit";

const make = (over: Partial<GState> = {}): GState => ({ since: 0, assets: { screens: 1 }, prices: {}, xp: {}, hist: [], profit: 0, last: { day: 1, revenue: 1_000_000, cost: 0, m: {} }, ...over });

describe("現場狀況", () => {
  it("有營業才會冒；一次只有一件，隔天結算沒處理就扣", () => {
    const idle = make({ last: { day: 1, revenue: 0, cost: 0, m: {} } });
    for (let d = 0; d < 50; d++) rollIssue("ads", idle, d, 1);
    expect(idle.issues).toBeUndefined();
    const v = make();
    let day = 0;
    while (!v.issues?.length) rollIssue("ads", v, ++day, 1);
    expect(v.issues).toHaveLength(1);
    expect(v.issues![0]!.day).toBe(day + 1);
    expect(settleIssues("ads", v, day, 1_000_000)).toBe(0);
    expect(settleIssues("ads", v, day + 1, 1_000_000)).toBeGreaterThan(0);
    expect(v.issues).toEqual([]);
  });

  it("完全解決比損失便宜", () => {
    for (const list of Object.values(VENTURE_ISSUES))
      for (const q of list) {
        expect(issueCost(make(), q, 1)).toBeLessThan(1_000_000 * q.penalty);
        expect(issueCost(make(), q, 0)).toBeLessThan(issueCost(make(), q, 1));
      }
    expect(ISSUE_CHOICES[1].keep).toBe(0);
  });
});
