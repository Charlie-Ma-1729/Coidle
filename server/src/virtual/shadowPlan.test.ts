import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { UNDERCURRENT } from "@coidle/shared";
import { applyCommand, createInitialState } from "../sim";
import { shadowPlan } from "./shadowPlan";

beforeAll(() => {
  UNDERCURRENT.enabled = true;
});
afterAll(() => {
  UNDERCURRENT.enabled = false;
});

describe("虛擬玩家的暗潮取向", () => {
  it("高等級時照人格下指令，下完就不重複", () => {
    let s = { ...createInitialState(1, 0), level: 6, funds: 90_000_000 };
    const plan = shadowPlan("chaotic", s);
    expect(plan.length).toBeGreaterThan(2);
    for (const cmd of plan) {
      const r = applyCommand(s, cmd);
      expect(r.ok).toBe(true);
      if (r.ok) s = r.state;
    }
    expect(shadowPlan("chaotic", s)).toEqual([]);
    expect(shadowPlan("lazy", { ...s, shady: undefined, guard: 0 })).toEqual([]);
  });
});
