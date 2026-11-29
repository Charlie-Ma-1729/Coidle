import { describe, expect, it } from "vitest";
import type { GState } from "@coidle/shared";
import { newLogistics } from "../../../../server/src/sim/deep/logistics";
import { GARAGE, MAX_VEHICLES, ROUTE_PATHS, pathLength, planVehicles, pointOn, snapshotOf, vehiclePos } from "./LogisticsStage.sim";

const mk = (): { v: GState; st: ReturnType<typeof newLogistics> } => {
  const st = newLogistics();
  st.fleet = { van: 3, reefer: 2 };
  st.routes.rk_hanshin = { open: true, price: 1.15 };
  st.today = { day: 1, demand: 20, placed: 10, share: 0.5, util: 0.6, onTime: 0.95, fuel: 1, freightRev: 0, storageRev: 0, baselineSlots: 0, routes: { rk_osaka: { d: 8, p: 6, r: 1 }, rk_hanshin: { d: 6, p: 4, r: 1 } } };
  return { v: { since: 0, assets: { trucks: 4 }, prices: {}, xp: {}, hist: [], profit: 0, deep: { logistics: st } }, st };
};

describe("logistics stage sim", () => {
  it("every route path starts at the garage and has a non-zero length", () => {
    for (const [id, p] of Object.entries(ROUTE_PATHS)) {
      expect(p[0], id).toEqual(GARAGE);
      expect(pathLength(p)).toBeGreaterThan(10);
    }
  });

  it("dispatches util × fleet vehicles onto routes that actually have deals, deterministically", () => {
    const { v, st } = mk();
    const snap = snapshotOf(v, st);
    expect(snap.total).toBe(9);
    const a = planVehicles(snap, 100);
    const b = planVehicles(snap, 100);
    expect(a).toEqual(b);
    const out = a.filter((x) => x.route);
    expect(out.length).toBe(Math.round(9 * 0.6));
    for (const x of out) expect(["rk_osaka", "rk_hanshin"]).toContain(x.route);
  });

  it("caps drawn vehicles and keeps idle ones in the garage", () => {
    const { v, st } = mk();
    st.fleet = { van: 100 };
    const plan = planVehicles(snapshotOf(v, st), 1);
    expect(plan.length).toBe(MAX_VEHICLES);
    st.today = undefined;
    const idle = planVehicles(snapshotOf(v, st), 1);
    expect(idle.every((x) => !x.route)).toBe(true);
    expect(vehiclePos(idle[0]!, 0, 5)[0]).toBeLessThan(GARAGE[0]);
  });

  it("vehicles move along the path and return", () => {
    const p = ROUTE_PATHS.rk_kyoto!;
    expect(pointOn(p, 0)).toEqual(p[0]);
    expect(pointOn(p, 1)).toEqual(p[p.length - 1]);
    expect(pointOn(p, 2)).toEqual(p[0]);
  });
});
