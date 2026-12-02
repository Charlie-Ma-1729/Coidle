import { describe, expect, it } from "vitest";
import { FOOD_NEWS, foodNews } from "./foodCopy";
import { worldEntity } from "../world/entities";

describe("外食・食品街頭消息", () => {
  it("每個主題都有 4 句，企業名都解析得到登記簿（沒有殘留的 co:／g: 代號）", () => {
    for (const [k, pool] of Object.entries(FOOD_NEWS)) {
      expect(pool.length, k).toBe(4);
      for (const t of pool) expect(t, k).not.toMatch(/\b(co|g):/);
    }
    expect(worldEntity("co:kuriya_central")?.name).toBe("厨房センター栗屋");
  });
  it("同一天固定；跑一整年每個主題至少出現過（稀有度偏低時才有 rare）", () => {
    const seen = new Set<string>();
    for (let d = 20000; d < 20400; d++) {
      const a = foodNews(d, { lowRarity: true });
      expect(foodNews(d, { lowRarity: true })).toEqual(a);
      seen.add(a.topic);
    }
    for (const k of ["gift", "heat", "holiday", "payday", "calm"]) expect(seen.has(k), k).toBe(true);
  });
});
