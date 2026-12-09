import { describe, expect, it } from "vitest";
import { NAME_DRAW_MAX, RULE_NAME_CAP, isDefaultShopName, nameDraw, ruleNameScore, shopNameScore } from "./shopName";
import { activeHands, teamTrafficMult, TEAM_ACTIVE_TICKS, TEAM_DRAW_PER_HAND } from "./teamwork";

describe("店名評分", () => {
  it("預設名與連鎖品牌 0 分，自訂名有規則分但不超過上限", () => {
    expect(isDefaultShopName("拉麵", "拉麵")).toBe(true);
    expect(isDefaultShopName("拉麵・2號店", "拉麵")).toBe(true);
    expect(isDefaultShopName("拉麵・老地方", "拉麵")).toBe(false);
    expect(ruleNameScore("拉麵", "拉麵")).toBe(0);
    expect(ruleNameScore("拉麵・3號店", "拉麵")).toBe(0);
    const v = ruleNameScore("燈籠拉麵屋", "拉麵");
    expect(v).toBeGreaterThan(0);
    expect(v).toBeLessThanOrEqual(RULE_NAME_CAP);
    expect(ruleNameScore("123456", "拉麵")).toBeLessThan(0.1);
  });
  it("AI 評分只在名字沒變時有效；出租／租戶不算；加成最多 NAME_DRAW_MAX", () => {
    const shop = { name: "燈籠拉麵屋", mode: "direct" as const, tenant: null, nameScore: { name: "燈籠拉麵屋", score: 0.9, by: "ai" as const } };
    expect(shopNameScore(shop, "拉麵")).toBe(0.9);
    expect(shopNameScore({ ...shop, name: "別的名字" }, "拉麵")).toBeLessThanOrEqual(RULE_NAME_CAP);
    expect(shopNameScore({ ...shop, mode: "lease" as const }, "拉麵")).toBe(0);
    expect(nameDraw(1)).toBeCloseTo(1 + NAME_DRAW_MAX);
    expect(nameDraw(5)).toBeCloseTo(1 + NAME_DRAW_MAX);
    expect(nameDraw(0)).toBe(1);
  });
});

describe("多人共營加成", () => {
  const mk = (tick: number, size: number, lastTicks: number[]) =>
    ({ tick, meta: { team: { size, members: Object.fromEntries(lastTicks.map((t, i) => [String(i), { name: "x", actions: 1, tasks: 0, lastTick: t }])) } } }) as never;
  it("單人＝1；只算近期活躍；不超過成員數與上限", () => {
    expect(teamTrafficMult(mk(1000, 1, [1000]))).toBe(1);
    expect(activeHands(mk(5000, 3, [5000, 5000 - TEAM_ACTIVE_TICKS, 4000]))).toBe(2); // 剛好 3 天內算、超過 1 tick 就不算
    expect(activeHands(mk(5000, 3, [5000, 5000 - TEAM_ACTIVE_TICKS - 1, 4000]))).toBe(1);
    expect(teamTrafficMult(mk(5000, 3, [5000, 4990, 4000]))).toBeCloseTo(1 + TEAM_DRAW_PER_HAND);
    expect(activeHands(mk(5000, 2, [5000, 4999, 4998, 4997]))).toBe(2); // 受成員人數限制
    expect(activeHands(mk(5000, 9, [5000, 4999, 4998, 4997, 4996, 4995]))).toBe(4); // 上限
    expect(activeHands(mk(5000, 3, []))).toBe(1);
  });
});
