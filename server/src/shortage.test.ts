import { describe, expect, it } from "vitest";
import { SHORTAGE, TICKS_PER_DAY, shopWagePerDay } from "@coidle/shared";
import { creditDaysFor, rehire, rehireCost, shortageDaily } from "./sim/shortage";
import { createInitialState, shopCapacity } from "./sim/state";

const day = (s: ReturnType<typeof createInitialState>, n: number) => {
  for (let i = 0; i < n; i++) {
    s.tick += TICKS_PER_DAY;
    shortageDaily(s);
  }
};

describe("現金為負的連鎖反應", () => {
  it("3 天遲發、7 天供應商收緊、14 天缺工，轉正後可招募復工", () => {
    const s = createInitialState(1, 0, 0);
    s.funds = -1000;
    const rep = s.localRep;
    day(s, 3);
    expect(s.cashTrouble?.talk?.stage).toBe(1);
    day(s, 4);
    expect(creditDaysFor(s, 2)).toBe(1);
    expect(s.localRep).toBe(rep - SHORTAGE.rep);
    day(s, 7);
    const shop = s.shops.find((x) => x.understaffed)!;
    expect(shop).toBeDefined();
    const full = { ...shop, understaffed: false };
    expect(shopWagePerDay(s, shop)).toBeLessThan(shopWagePerDay(s, full));
    expect(shopCapacity(shop, s)).toBeLessThan(shopCapacity(full, s));
    expect(rehire(s, shop.id).ok).toBe(false); // 沒錢
    s.funds = rehireCost(s, shop) + 1;
    day(s, 1);
    expect(s.localRep).toBe(rep);
    expect(s.cashTrouble?.talk?.stage).toBe(4);
    expect(rehire(s, shop.id).ok).toBe(true);
    day(s, 1);
    expect(shop.understaffed).toBeUndefined();
  });

  it("缺工最多一半的直營店", () => {
    const s = createInitialState(1, 0, 0);
    s.funds = -1;
    day(s, 80);
    const direct = s.shops.filter((x) => x.mode === "direct");
    expect(direct.filter((x) => x.understaffed).length).toBe(Math.ceil(direct.length / 2));
  });
});
