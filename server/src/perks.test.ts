import { describe, expect, it } from "vitest";
import { CATEGORIES, FACILITY_DEFS, FACILITY_SYNERGY, SYNERGY, SYNERGY_NONE, activeSynergies, shopSynergyNotes, synergyIdsOf, synergyTrafficMult } from "@coidle/shared";
import { createInitialState, makeShop } from "./sim/state";
import { stepTick } from "./sim/step";

describe("附帶效益", () => {
  it("每個業態都有效益，或明確列在沒有效益的清單；每種設施都有定義", () => {
    for (const c of CATEGORIES) expect(synergyIdsOf(c.id).length > 0 || SYNERGY_NONE.includes(c.id), c.id).toBe(true);
    for (const d of FACILITY_DEFS) expect(FACILITY_SYNERGY[d.kind], d.kind).toBeDefined();
  });

  it("同效益不疊加、有合計上限；沒有相關店就沒有加成", () => {
    const s = createInitialState(1, 0, 0, { bare: true });
    expect(activeSynergies(s).size).toBe(0);
    expect(synergyTrafficMult(activeSynergies(s), "commuter", 18, false)).toBe(1);
    s.shops = [makeShop(s, "convenience", "甲", 0), makeShop(s, "convenience", "乙", 1)];
    expect(synergyTrafficMult(activeSynergies(s), "commuter", 12, false)).toBeCloseTo(1.02);
    s.shops.push(makeShop(s, "onigiri", "丙", 2), makeShop(s, "gym", "丁", 3));
    expect(synergyTrafficMult(activeSynergies(s), "commuter", 18, false)).toBeLessThanOrEqual(1 + SYNERGY.trafficCap);
    expect(shopSynergyNotes(s, s.shops[1]!.id)[0]!.text).toContain("已由「甲」提供");
    expect(shopSynergyNotes(s, s.shops[0]!.id)[0]!.text).not.toContain("已由");
  });

  it("餐期多出的客人有記數，且同種子結果一致", () => {
    const run = () => {
      const s = createInitialState(7, 0, 0);
      let meal = 0;
      for (let i = 0; i < 288; i++) {
        stepTick(s);
        s.clock.holds.events = [];
        meal = Math.max(meal, s.today.synergy?.meal ?? 0);
      }
      return { meal, funds: s.funds };
    };
    const a = run();
    expect(a.meal).toBeGreaterThan(0);
    expect(run()).toEqual(a);
  });
});
