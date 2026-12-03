import { describe, expect, it } from "vitest";
import { createInitialState } from "./sim/state";
import { FACILITY_CROWD, facilityCrowd } from "./sim/facilityCrowd";
import { stepTick } from "./sim/step";

describe("設施的客群", () => {
  it("指數 50、沒有位置＝1；口碑高就多、低就少，有上下限", () => {
    const s = createInitialState(1, 0, 0, { bare: true });
    s.localRep = s.touristHeat = 50;
    s.modifiers = [];
    expect(facilityCrowd(s, "cinema").mult).toBeCloseTo(1);
    expect(Object.values(facilityCrowd(s, "cinema").shares).reduce((a, b) => a + b!, 0)).toBeCloseTo(1);
    s.localRep = s.touristHeat = 100;
    expect(facilityCrowd(s, "cinema").mult).toBe(FACILITY_CROWD.max);
    s.localRep = s.touristHeat = 0;
    expect(facilityCrowd(s, "cinema").mult).toBe(FACILITY_CROWD.min);
  });

  it("日報列出設施營收、人次、客群；招商的日租金算進租金抽成", () => {
    const s = createInitialState(2, 0, 0, { bare: true });
    s.facilities = [
      { kind: "cinema", units: 2 },
      { kind: "bowling", units: 1, ops: { operator: { brand: "乙", quality: 0.7, fame: 50, rent: 5_000, commission: 0.1, startTick: 0, endTick: 99_999, satisfaction: 70, lowDays: 0 } } },
    ];
    for (let i = 0; i < 600 && s.reports.length < 2; i++) {
      stepTick(s);
      s.clock.holds.events = [];
    }
    const r = s.reports[s.reports.length - 1]!;
    const cinema = r.facilities!.find((x) => x.kind === "cinema")!;
    expect(cinema.revenue).toBeGreaterThan(0);
    expect(cinema.cost).toBeGreaterThan(0);
    expect(cinema.visitors).toBeGreaterThan(0);
    expect(Object.keys(cinema.personas!).length).toBeGreaterThan(1);
    const bowling = r.facilities!.find((x) => x.kind === "bowling")!;
    expect(bowling.leased).toBe(true);
    expect(bowling.revenue).toBeGreaterThanOrEqual(5_000);
    expect(r.rentIncome).toBeGreaterThanOrEqual(bowling.revenue - 1);
  });
});
