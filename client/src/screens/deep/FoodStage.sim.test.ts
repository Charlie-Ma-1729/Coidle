import { describe, expect, it } from "vitest";
import { MAX_OUTLET, MAX_PLANT, MAX_SHELF, layoutOf, rarityColor, snapshotOf, trafficOf } from "./FoodStage.sim";
import type { GState } from "@coidle/shared";

const v = (assets: Record<string, number>, deep: Record<string, unknown> = {}): GState =>
  ({ since: 0, assets, prices: { brand: 1 }, xp: {}, hist: [], profit: 0, deep: { food: deep } }) as unknown as GState;
const ctx = { day: 20000, minute: 600, weather: "clear" as const };

describe("外食・食品場景輸入", () => {
  it("快照夾在場景可畫的上限內，品牌稀有度依序帶入", () => {
    const s = snapshotOf(v({ plant: 9, shelf: 9, outlet: 12 }, { brands: [{ rarity: 70 }, { rarity: 30 }], outlets: Array.from({ length: 12 }, (_, i) => ({ st: "tokyo" + i, day: 1 })) }), ctx, false);
    expect(s.plants).toBeLessThanOrEqual(9);
    expect(s.brands).toEqual([70, 30]);
    expect(s.hasBrand).toBe(true);
    expect(layoutOf(s).slots.length).toBeLessThanOrEqual(MAX_PLANT + MAX_SHELF);
    expect(s.outlets.length).toBeGreaterThan(0);
    expect(MAX_OUTLET).toBe(6);
  });
  it("沒有品牌＝不開線；稀有度顏色分四級；客流隨設施增加", () => {
    expect(snapshotOf(v({}), ctx, false).hasBrand).toBe(false);
    expect(rarityColor(10)).not.toBe(rarityColor(90));
    const a = trafficOf({ plants: 1, outlets: [], rep: 50, load: 0.5 });
    const b = trafficOf({ plants: 3, outlets: ["m", "m", "m"], rep: 90, load: 1 });
    expect(b.trucks).toBeGreaterThanOrEqual(a.trucks);
    expect(b.people).toBeGreaterThanOrEqual(a.people);
  });
});
