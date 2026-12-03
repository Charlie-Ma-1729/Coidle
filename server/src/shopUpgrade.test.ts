import { CATEGORY_BY_ID, SHOP_LEVEL_DRAW, UPGRADE_TICKS, shopWagePerDay, storageCap } from "@coidle/shared";
import { describe, expect, it } from "vitest";
import { advanceTo, applyCommand, createInitialState } from "./sim";

const START = (Date.UTC(2027, 3, 1) - 9 * 3_600_000) / 300_000;

describe("店面升級", () => {
  it("每升一級：新客變多、薪資漲幅小", () => {
    const s = createInitialState(1, START, 0);
    const shop = s.shops[0]!;
    const wage = CATEGORY_BY_ID[shop.category]!.wage;
    const at = (level: number) => shopWagePerDay(s, { ...shop, level });
    expect(SHOP_LEVEL_DRAW[2]!).toBeGreaterThan(SHOP_LEVEL_DRAW[1]!);
    expect(SHOP_LEVEL_DRAW[3]!).toBeGreaterThan(SHOP_LEVEL_DRAW[2]!);
    expect(at(2) - at(1)).toBeLessThan(wage * 0.25 * (at(1) / wage));
  });

  it("完工時補貨下限、目標、每日預算跟著容量放大", () => {
    let s = createInitialState(1, START, 0);
    s.funds = 1_000_000_000;
    const shop = s.shops[0]!;
    const before = { ...shop.restock };
    const r = applyCommand(s, { type: "upgradeShop", shopId: shop.id });
    if (!r.ok) throw new Error(r.error);
    s = advanceTo(r.state, r.state.tick + UPGRADE_TICKS + 1);
    const after = s.shops.find((x) => x.id === shop.id)!;
    expect(after.level).toBe(2);
    expect(after.restock.min).toBeGreaterThan(before.min);
    expect(after.restock.target).toBeGreaterThan(before.target);
    expect(after.restock.target).toBeLessThanOrEqual(storageCap(after));
    expect(after.restock.dailyBudget).toBeGreaterThan(before.dailyBudget);
  });
});
