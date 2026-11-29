import { describe, expect, it } from "vitest";
import type { GCtx, GState } from "../ventureKit";
import { runLogisticsDay } from "./logisticsSim";
import { DEFAULT_CREW, type LogisticsExt } from "./logisticsTypes";

const DAY0 = Math.floor(Date.UTC(2027, 3, 1) / 86_400_000);
const ctx = (day: number, extra: Partial<GCtx> = {}): GCtx => ({ day, shops: 20, level: 6, groups: 5000, ...extra });
const mk = (fleet: Record<string, number>, price = 1.15): { v: GState; st: LogisticsExt } => {
  const trucks = fleet.trucks ?? 0;
  const rest = { ...fleet };
  delete rest.trucks;
  return {
    v: { since: 0, assets: { trucks }, prices: {}, xp: {}, hist: [], profit: 0 },
    st: {
      v: 1,
      region: "kinki",
      bases: ["kinki"],
      permit: 3,
      fleet: rest,
      wh: {},
      rent: {},
      routes: Object.fromEntries(["rk_osaka", "rk_bay", "rk_hanshin", "rk_kyoto", "rk_nara", "rk_wakayama"].map((r) => [r, { open: true, price }])),
      crew: { ...DEFAULT_CREW },
      policy: { maint: "repair", insure: 0 },
      rep: 50,
      score: 0.95,
      trips: 0,
    },
  };
};
const net = (fleet: Record<string, number>, price: number, days = 120): number => {
  const { v, st } = mk(fleet, price);
  let sum = 0;
  for (let d = 0; d < days; d++) {
    const r = runLogisticsDay(v, st, { day: DAY0 + d, c: ctx(DAY0 + d), seed: 9, shocks: {}, salt: 1 }).day;
    sum += r.revenue - r.cost;
  }
  return sum;
};

describe("logistics daily simulation", () => {
  it("is deterministic and a replay gives the same state", () => {
    const run = () => {
      const { v, st } = mk({ trucks: 6, reefer: 2, van: 2 });
      const out: number[] = [];
      for (let d = 0; d < 40; d++) out.push(runLogisticsDay(v, st, { day: DAY0 + d, c: ctx(DAY0 + d), seed: 3, shocks: {}, salt: 5 }).day.revenue);
      return { out, st };
    };
    const a = run();
    const b = run();
    expect(a.out).toEqual(b.out);
    expect(a.st).toEqual(b.st);
  });

  it("with no vehicles and no warehouses nothing is earned and nothing is paid", () => {
    const { v, st } = mk({});
    const r = runLogisticsDay(v, st, { day: DAY0, c: ctx(DAY0), seed: 1, shocks: {}, salt: 1 }).day;
    expect(r.revenue).toBe(0);
    expect(r.cost).toBe(0);
  });

  it("idle vehicles still cost money", () => {
    const { v, st } = mk({ reefer: 3 }, 1.15);
    st.routes = {};
    const r = runLogisticsDay(v, st, { day: DAY0, c: ctx(DAY0), seed: 1, shocks: {}, salt: 1 }).day;
    expect(r.revenue).toBe(0);
    expect(r.cost).toBeGreaterThan(3 * 12_500);
  });

  it("price 1.2 beats 1.0, and 1.5 is worse than both", () => {
    const f = { trucks: 8, reefer: 2, van: 4 };
    const a = net(f, 1.0);
    const b = net(f, 1.2);
    const c = net(f, 1.5);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeLessThan(a);
  });

  it("a supply strike at a shipper shrinks the demand", () => {
    const f = { trucks: 8, reefer: 4 };
    const normal = mk(f);
    const struck = mk(f);
    const a = runLogisticsDay(normal.v, normal.st, { day: DAY0, c: ctx(DAY0), seed: 1, shocks: {}, salt: 1 }).day;
    const shocks = { "family:seafood": 0.3, sea_asaichi: 0.3, meat_maru: 0.3, prod_market: 0.3, prod_north: 0.3, yoneda: 0.3 };
    const b = runLogisticsDay(struck.v, struck.st, { day: DAY0, c: ctx(DAY0), seed: 1, shocks, salt: 1 }).day;
    expect(b.m.demand).toBeLessThan(a.m.demand!);
  });

  it("heavy overtime builds fatigue", () => {
    const { v, st } = mk({ trucks: 8, reefer: 2, van: 4 });
    st.crew.overtime = 0.3;
    for (let d = 0; d < 60; d++) runLogisticsDay(v, st, { day: DAY0 + d, c: ctx(DAY0 + d), seed: 2, shocks: {}, salt: 1 });
    expect(st.crew.fatigue).toBeGreaterThan(60);
  });

  it("storms slow the roads and cut what the fleet can carry", () => {
    const f = { trucks: 8 };
    const calm = mk(f);
    const storm = mk(f);
    const wx = { kind: "storm" as const, temp: 18, hours: { clear: 0, cloudy: 0, rain: 2, storm: 10 } };
    const a = runLogisticsDay(calm.v, calm.st, { day: DAY0, c: ctx(DAY0), seed: 1, shocks: {}, salt: 1 }).day;
    const b = runLogisticsDay(storm.v, storm.st, { day: DAY0, c: ctx(DAY0, { weather: wx }), seed: 1, shocks: {}, salt: 1 }).day;
    expect(b.m.placed).toBeLessThan(a.m.placed!);
  });
});
