import { describe, expect, it } from "vitest";
import { CATEGORIES, FACILITY_DEFS, FACILITY_SYNERGY, SYNERGY, SYNERGY_NONE, activeSynergies, shopSynergyNotes, stackFactor, synergyIdsOf, synergyKinds, synergyTrafficMult, trafficCapFor } from "@coidle/shared";
import { createInitialState, makeShop } from "./sim/state";
import { stepTick } from "./sim/step";

describe("附帶效益", () => {
  it("每個業態都有效益，或明確列在沒有效益的清單；每種設施都有定義", () => {
    for (const c of CATEGORIES) expect(synergyIdsOf(c.id).length > 0 || SYNERGY_NONE.includes(c.id), c.id).toBe(true);
    for (const d of FACILITY_DEFS) expect(FACILITY_SYNERGY[d.kind], d.kind).toBeDefined();
  });

  it("同業態不疊加、有合計上限；沒有相關店就沒有加成", () => {
    const s = createInitialState(1, 0, 0, { bare: true });
    expect(activeSynergies(s).size).toBe(0);
    expect(synergyTrafficMult(activeSynergies(s), "commuter", 18, false)).toBe(1);
    s.shops = [makeShop(s, "convenience", "甲", 0), makeShop(s, "convenience", "乙", 1)];
    expect(synergyTrafficMult(activeSynergies(s), "commuter", 12, false)).toBeCloseTo(1.02);
    s.shops.push(makeShop(s, "onigiri", "丙", 2), makeShop(s, "gym", "丁", 3));
    expect(synergyTrafficMult(activeSynergies(s), "commuter", 18, false)).toBeLessThanOrEqual(1 + SYNERGY.trafficCap);
    expect(shopSynergyNotes(s, s.shops[1]!.id).find((n) => n.id === "daily")!.text).toContain("已由「甲」提供");
    expect(shopSynergyNotes(s, s.shops[0]!.id)[0]!.text).not.toContain("已由");
  });

  it("不同業態遞減疊加，效益種類越多元上限越高", () => {
    expect(stackFactor(0)).toBe(0);
    expect(stackFactor(1)).toBe(1);
    expect(stackFactor(2)).toBe(1.5);
    expect(stackFactor(4)).toBe(2);
    expect(stackFactor(9)).toBe(2);
    expect(trafficCapFor(1)).toBe(SYNERGY.trafficCap);
    expect(trafficCapFor(3)).toBe(SYNERGY.trafficCap);
    expect(trafficCapFor(10)).toBeGreaterThan(trafficCapFor(5));
    expect(trafficCapFor(99)).toBeCloseTo(SYNERGY.trafficCap + SYNERGY.varietyMax, 9);
    const s = createInitialState(1, 0, 0, { bare: true });
    s.shops = [makeShop(s, "convenience", "甲", 0)];
    expect(synergyTrafficMult(synergyKinds(s), "commuter", 12, false)).toBeCloseTo(1.02, 9);
    s.shops.push(makeShop(s, "grocery", "乙", 1)); // 第 2 種日常採買業態：+50%
    expect(synergyKinds(s).get("daily")).toBe(2);
    expect(synergyTrafficMult(synergyKinds(s), "commuter", 12, false)).toBeCloseTo(1.03, 9);
    s.shops.push(makeShop(s, "convenience", "丙", 2)); // 同業態第二間：不加
    expect(synergyTrafficMult(synergyKinds(s), "commuter", 12, false)).toBeCloseTo(1.03, 9);
    expect(shopSynergyNotes(s, s.shops[1]!.id).find((n) => n.id === "daily")!.text).toContain("第 2 種業態，加成 50%");
    expect(shopSynergyNotes(s, s.shops[2]!.id).find((n) => n.id === "daily")!.text).toContain("同業態已由「甲」提供");
    // 只開學生用的一種效益：上限就是基本值；多元的商場上限更高
    s.shops = ["claw", "arcade_vr", "bookstore", "stationery"].map((c, i) => makeShop(s, c, c, i));
    expect(synergyTrafficMult(synergyKinds(s), "student", 12, false)).toBeLessThanOrEqual(1 + SYNERGY.trafficCap);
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
