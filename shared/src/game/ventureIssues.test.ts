import { describe, expect, it } from "vitest";
import { ISSUE_CHOICES, VENTURE_ISSUES, choicesOf, issueCost, rollIssue, settleIssues } from "./ventureIssues";
import type { GState } from "./ventureKit";

const make = (over: Partial<GState> = {}): GState => ({ since: 0, assets: { screens: 1 }, prices: {}, xp: {}, hist: [], profit: 0, last: { day: 1, revenue: 1_000_000, cost: 0, m: {} }, ...over });

describe("現場狀況", () => {
  it("有營業才會冒；一波 2–3 件不重複，隔天結算沒處理就扣", () => {
    const idle = make({ last: { day: 1, revenue: 0, cost: 0, m: {} } });
    for (let d = 0; d < 50; d++) rollIssue("ads", idle, d, 1);
    expect(idle.issues).toBeUndefined();
    const v = make();
    let day = 0;
    while (!v.issues?.length) rollIssue("ads", v, ++day, 1);
    expect(v.issues.length).toBeGreaterThanOrEqual(2);
    expect(v.issues.length).toBeLessThanOrEqual(3);
    expect(new Set(v.issues.map((x) => x.id)).size).toBe(v.issues.length);
    expect(v.issues![0]!.day).toBe(day + 1);
    expect(settleIssues("ads", v, day, 1_000_000)).toBe(0);
    expect(settleIssues("ads", v, day + 1, 1_000_000)).toBeGreaterThan(0);
    expect(v.issues).toEqual([]);
  });

  it("每個事業至少 5 種、有賺頭的狀況，砸錢處理扣掉費用比平常還賺", () => {
    for (const list of Object.values(VENTURE_ISSUES)) {
      expect(list.length).toBeGreaterThanOrEqual(5);
      expect(list.some((q) => q.bonus)).toBe(true);
      expect(new Set(list.map((q) => q.id)).size).toBe(list.length);
      for (const q of list.filter((x) => x.bonus)) {
        const loss = 1_000_000 * q.penalty;
        const net = (i: number) => loss * (1 - choicesOf(q)[i]!.keep) - issueCost(make(), q, i);
        expect(net(1)).toBeGreaterThan(net(0));
        expect(net(1)).toBeGreaterThan(loss); // 比沒事的日子還多
      }
    }
  });

  it("多賺的辦法處理完，當天營收比平常高", () => {
    const v = make({ handled: { day: 2, rate: -0.02 } });
    expect(settleIssues("ads", v, 2, 1_000_000)).toBe(-20_000);
  });

  it("完全解決比損失便宜", () => {
    for (const list of Object.values(VENTURE_ISSUES))
      for (const q of list.filter((x) => !x.bonus)) {
        expect(issueCost(make(), q, 1)).toBeLessThan(1_000_000 * q.penalty);
        expect(issueCost(make(), q, 0)).toBeLessThan(issueCost(make(), q, 1));
      }
    expect(ISSUE_CHOICES[1].keep).toBe(0);
  });
});
