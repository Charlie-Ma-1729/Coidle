import { describe, expect, it } from "vitest";
import { UPKEEP, upkeepNeed, upkeepStaff, upkeepTarget, TICKS_PER_DAY } from "@coidle/shared";
import { createInitialState, makeShop } from "./sim/state";
import { stepTick } from "./sim/step";

function mall(units: number) {
  const s = createInitialState(5, 0, 0, { bare: true });
  s.shops = [makeShop(s, "ramen", "甲", 0)];
  s.reports = [{ units } as never];
  return s;
}

describe("清潔與維護人手", () => {
  it("銷量越高需要越多人；自動補足一定到得了高分；固定人數不夠就低", () => {
    const s = mall(20_000);
    expect(upkeepNeed(s, "cleaning")).toBe(20);
    expect(upkeepNeed(s, "cleaning", "storm")).toBe(32);
    s.cleaningLevel = 2;
    expect(upkeepStaff(s, "cleaning")).toBe(21);
    expect(upkeepTarget(s, "cleaning")).toBeGreaterThanOrEqual(95);
    s.cleaningLevel = 1;
    expect(upkeepTarget(s, "cleaning")).toBeLessThan(80);
    s.crew = { cleaners: 10 };
    expect(upkeepTarget(s, "cleaning")).toBe(20);
    s.tech.done.push("t_robot");
    expect(upkeepNeed(s, "cleaning")).toBeCloseTo(20 / 1.5);
  });

  it("分數慢慢移動，一天不超過上限", () => {
    const s = mall(20_000);
    s.cleaningLevel = 0;
    s.cleanliness = 90;
    for (let i = 0; i < TICKS_PER_DAY / 2; i++) {
      stepTick(s);
      s.clock.holds.events = [];
    }
    expect(s.cleanliness).toBeLessThan(90);
    expect(s.cleanliness).toBeGreaterThan(90 - UPKEEP.fallPerDay);
  });
});
