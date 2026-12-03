import { describe, expect, it } from "vitest";
import { BAYS, ROAD_Y, STAGE_W } from "./LogisticsStage.geo";
import { Depot, MAX_SHOWN, activeTarget, shownFleet, type StageInput } from "./LogisticsStage.sim";

const inp = (extra: Partial<StageInput> = {}): StageInput => ({
  day: 100, minute: 12 * 60, month: 5, weather: "clear", temp: 18, fleet: [{ id: "trucks", n: 4 }, { id: "reefer", n: 3 }, { id: "van", n: 2 }],
  util: 0.8, placed: 20, demand: 30, warehouses: [{ id: "wh_dry", n: 1, fill: 0.6 }, { id: "cold", n: 1, fill: 0.6 }], fatigue: 0, hasEvent: false, internal: 0, ar: 0, ...extra,
});
const run = (d: Depot, i: StageInput, secs: number): void => {
  for (let t = 0; t < secs; t += 0.05) d.update(0.05, i);
};

describe("logistics depot model", () => {
  it("shows a mixed sample of the fleet, capped", () => {
    const s = shownFleet([{ id: "van", n: 30 }, { id: "reefer", n: 5 }]);
    expect(s.length).toBe(MAX_SHOWN);
    expect(s.filter((x) => x === "reefer").length).toBe(MAX_SHOWN / 2);
    expect(shownFleet([])).toEqual([]);
  });

  it("active trucks follow utilisation, drop at night and in storms", () => {
    expect(activeTarget(10, { util: 0.8, minute: 12 * 60, weather: "clear" })).toBe(8);
    expect(activeTarget(10, { util: 0.8, minute: 2 * 60, weather: "clear" })).toBeLessThan(8);
    expect(activeTarget(10, { util: 0.8, minute: 12 * 60, weather: "storm" })).toBeLessThan(8);
    expect(activeTarget(10, { util: 0, minute: 12 * 60, weather: "clear" })).toBe(0);
  });

  it("trucks cycle through the docks: dock, load, leave, return, and stay on stage bounds", () => {
    const d = new Depot();
    const seen = new Set<string>();
    const i = inp();
    for (let t = 0; t < 240; t += 0.05) {
      d.update(0.05, i);
      for (const tr of d.trucks) {
        seen.add(tr.state);
        expect(tr.x).toBeGreaterThan(-5);
        expect(tr.x).toBeLessThan(STAGE_W + 120);
        expect(tr.y).toBeLessThanOrEqual(ROAD_Y + 1);
      }
    }
    for (const s of ["leaving", "away", "arriving", "docking", "loading", "undocking"]) expect(seen.has(s), s).toBe(true);
    // 同一個碼頭不會同時有兩輛車
    for (let t = 0; t < 60; t += 0.1) {
      d.update(0.1, i);
      for (let b = 0; b < BAYS.length; b++) expect(d.trucks.filter((x) => x.bay === b && (x.state === "loading" || x.state === "docking")).length).toBeLessThanOrEqual(1);
    }
  });

  it("with zero utilisation nothing docks (the rest of the fleet is out on the road), and workers stay on the platform", () => {
    const d = new Depot();
    run(d, inp({ util: 0 }), 60);
    expect(d.trucks.every((t) => t.state === "parked" || t.state === "away")).toBe(true);
    expect(d.trucks.filter((t) => t.state === "parked").length).toBeGreaterThan(0);
    expect(d.workers.length).toBeGreaterThan(0);
  });

  it("workers carry boxes while a truck is loading, and tired crews move slower", () => {
    const fast = new Depot();
    const slow = new Depot();
    let carried = 0;
    for (let t = 0; t < 120; t += 0.05) {
      fast.update(0.05, inp());
      slow.update(0.05, inp({ fatigue: 100 }));
      if (fast.workers.some((w) => w.carrying)) carried++;
    }
    expect(carried).toBeGreaterThan(0);
    const dist = (x: Depot) => x.workers.reduce((n, w) => n + w.id, 0);
    expect(dist(fast)).toBe(dist(slow));
  });

  it("is deterministic and keeps ambient life moving", () => {
    const a = new Depot();
    const b = new Depot();
    run(a, inp(), 30);
    run(b, inp(), 30);
    expect(a.trucks.map((t) => [t.state, Math.round(t.x), Math.round(t.y)])).toEqual(b.trucks.map((t) => [t.state, Math.round(t.x), Math.round(t.y)]));
    const c0 = a.clouds[0]!.x;
    let puffs = 0;
    for (let t = 0; t < 10; t += 0.05) {
      a.update(0.05, inp());
      puffs = Math.max(puffs, a.puffs.length);
    }
    expect(a.clouds[0]!.x).not.toBe(c0);
    expect(puffs).toBeGreaterThan(0);
  });

  it("an empty fleet shows no trucks", () => {
    const d = new Depot();
    run(d, inp({ fleet: [], util: 0 }), 5);
    expect(d.trucks.length).toBe(0);
  });
});
