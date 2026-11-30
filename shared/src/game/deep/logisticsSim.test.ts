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

import { fleetAt, homePenalty, reviewGrade, settleFleet, transferQuote, zoneHops } from "./logisticsQual";
describe("bid qualification and base fleets", () => {
  const regional = (home?: LogisticsExt["home"]) => {
    const { v, st } = mk({ trucks: 6, van: 4 }, 1.15);
    st.permit = 4;
    st.bases = ["kinki", "kanto"];
    for (const r of Object.keys(st.routes)) st.routes[r]!.open = false;
    for (const r of ["r_city", "r_tama", "r_saitama", "r_bay"]) st.routes[r] = { open: true, price: 1.15 };
    if (home) {
      st.home = home;
    }
    return { v, st };
  };
  const earn = (v: GState, st: LogisticsExt, days = 60): number => {
    let sum = 0;
    for (let d = 0; d < days; d++) {
      const r = runLogisticsDay(v, st, { day: DAY0 + d, c: ctx(DAY0 + d), seed: 9, shocks: {}, salt: 1 }).day;
      sum += r.revenue - r.cost;
    }
    return sum;
  };

  it("grades climb one step per 28-day review and need trips, score and a clean record", () => {
    const { v, st } = mk({ trucks: 10, van: 4, reefer: 2 });
    st.rep = 90;
    st.score = 0.99;
    v.cash = 1e9;
    let day = DAY0 - (DAY0 % 28);
    const grades: string[] = [];
    for (let d = 0; d < 28 * 14; d++, day++) {
      runLogisticsDay(v, st, { day, c: ctx(day), seed: 4, shocks: {}, salt: 2 });
      if (day % 28 === 0) grades.push(st.qual!.kinki!.grade);
    }
    expect(grades[0]).toBe("D");
    expect(grades).toContain("C");
    for (let i = 1; i < grades.length; i++) expect("DCBA".indexOf(grades[i]!) - "DCBA".indexOf(grades[i - 1]!)).toBeLessThanOrEqual(1);
    // 一次違規就卡住升級
    const q = { grade: "D" as const, pts: 0, since: 0, trips: 5000 };
    st.lastViol = DAY0 - 10;
    expect(reviewGrade(v, st, q, DAY0).grade).toBe("D");
    st.lastViol = DAY0 - 200;
    expect(reviewGrade(v, st, q, DAY0).grade).toBe("C");
    // A 級遇到重大事故降一階
    st.lastMajor = DAY0 - 5;
    expect(reviewGrade(v, st, { grade: "A", pts: 90, since: 0, trips: 9000 }, DAY0).grade).toBe("B");
  });

  it("a higher grade raises the share on that region's routes", () => {
    const a = regional();
    const b = regional();
    b.st.qual = { kinki: { grade: "D", pts: 0, since: 0 }, kanto: { grade: "A", pts: 90, since: 0, trips: 9000 } };
    // 兩邊跑同樣的日子，kanto 是 A 級的那邊關東路線成交較多
    const run = (x: { v: GState; st: LogisticsExt }) => {
      let placed = 0;
      for (let d = 0; d < 30; d++) {
        runLogisticsDay(x.v, x.st, { day: DAY0 + d, c: ctx(DAY0 + d), seed: 9, shocks: {}, salt: 1 });
        placed += x.st.today!.routes.r_city?.p ?? 0;
      }
      return placed;
    };
    expect(run(b)).toBeGreaterThan(run(a));
  });

  it("vehicles stationed at the regional base serve it better than imports from far away", () => {
    const away = regional({ kinki: { trucks: 6, van: 4 }, kanto: {} });
    const local = regional({ kinki: {}, kanto: { trucks: 6, van: 4 } });
    expect(earn(local.v, local.st)).toBeGreaterThan(earn(away.v, away.st));
    expect(homePenalty("kinki", "kanto")).toBeGreaterThan(0.25);
    expect(homePenalty("kanto", "kanto", "kinki")).toBeLessThan(0);
    expect(homePenalty("kinki", "kinki", "kinki")).toBe(0);
    expect(homePenalty("kinki", undefined)).toBe(0);
  });

  it("without stationing the fleet is shared nationwide as before", () => {
    const { v, st } = regional();
    expect(st.home).toBeUndefined();
    expect(fleetAt(v, st, "kinki", "trucks")).toBe(6);
    expect(fleetAt(v, st, "kanto", "trucks")).toBe(0);
  });

  it("settling gives arrivals to the base and trims home counts when vehicles are sold", () => {
    const { v, st } = regional({ kinki: {}, kanto: { trucks: 2 } });
    st.moving = [{ id: "van", n: 2, to: "kanto", at: DAY0 + 3 }];
    expect(fleetAt(v, st, "kinki", "van")).toBe(2);
    settleFleet(v, st, DAY0 + 1);
    expect(st.moving).toHaveLength(1);
    settleFleet(v, st, DAY0 + 3);
    expect(st.moving).toHaveLength(0);
    expect(fleetAt(v, st, "kanto", "van")).toBe(2);
    v.assets.trucks = 1;
    settleFleet(v, st, DAY0 + 4);
    expect(fleetAt(v, st, "kanto", "trucks")).toBe(1);
    expect(fleetAt(v, st, "kinki", "trucks")).toBe(0);
    const q = transferQuote("kinki", "kanto", "trucks", 2);
    expect(q.cost).toBeGreaterThan(0);
    expect(q.days).toBeGreaterThanOrEqual(2);
    expect(zoneHops("kinki", "hokkaido")).toBeGreaterThan(zoneHops("kinki", "kanto"));
  });
});

describe("tech effects, contracts and outsourcing in the daily sim", () => {
  it("each tech nudges its number in the right direction", () => {
    const base = mk({ trucks: 8, van: 4, reefer: 2, t2: 2 }, 1.15);
    const withTech = (id: string) => {
      const x = mk({ trucks: 8, van: 4, reefer: 2, t2: 2 }, 1.15);
      x.st.tech = [id];
      return x;
    };
    const run = (x: { v: GState; st: LogisticsExt }): number => {
      let sum = 0;
      for (let d = 0; d < 60; d++) {
        const r = runLogisticsDay(x.v, x.st, { day: DAY0 + d, c: ctx(DAY0 + d), seed: 9, shocks: {}, salt: 1 }).day;
        sum += r.revenue - r.cost;
      }
      return sum;
    };
    const b = run(base);
    for (const id of ["eco", "ev", "gps", "forecast", "app", "aidispatch"]) expect(run(withTech(id)), id).toBeGreaterThan(b);
  });

  it("a contract is served first at its fixed price and a shortfall is penalized", () => {
    const { v, st } = mk({ trucks: 4 }, 1.15);
    st.contracts = [{ id: "sup:meat_maru|rk_osaka", entity: "sup:meat_maru", route: "rk_osaka", jobs: 5, price: 1.1, since: DAY0, until: DAY0 + 100 }];
    const out = runLogisticsDay(v, st, { day: DAY0, c: ctx(DAY0), seed: 1, shocks: {}, salt: 1 });
    // 沒有冷藏車 → 保證趟數做不到 → 罰金進成本、信用下降
    expect(out.day.cost).toBeGreaterThan(0);
    expect(st.rep).toBeLessThan(50 + 0.5);
    const { v: v2, st: st2 } = mk({ trucks: 4, reefer: 3 }, 1.15);
    st2.contracts = [...st.contracts];
    const out2 = runLogisticsDay(v2, st2, { day: DAY0, c: ctx(DAY0), seed: 1, shocks: {}, salt: 1 });
    expect(st2.today!.routes.rk_osaka!.p).toBeGreaterThanOrEqual(4.5);
    expect(out2.day.revenue).toBeGreaterThan(0);
  });

  it("expired contracts drop off and a finished research is added", () => {
    const { v, st } = mk({ trucks: 4 });
    st.contracts = [{ id: "a|rk_osaka", entity: "sup:meat_maru", route: "rk_osaka", jobs: 1, price: 1.1, since: DAY0 - 30, until: DAY0 }];
    st.techUntil = { id: "gps", at: DAY0 };
    runLogisticsDay(v, st, { day: DAY0, c: ctx(DAY0), seed: 1, shocks: {}, salt: 1 });
    expect(st.contracts).toHaveLength(0);
    expect(st.tech).toContain("gps");
    expect(st.techUntil).toBeUndefined();
  });

  it("outsourcing earns a margin on overflow only from P6, and hurts reputation", () => {
    const run = (permit: number, outsource: number) => {
      const { v, st } = mk({ trucks: 1 }, 1.15);
      st.permit = permit;
      st.outsource = outsource;
      let rev = 0;
      for (let d = 0; d < 20; d++) rev += runLogisticsDay(v, st, { day: DAY0 + d, c: ctx(DAY0 + d), seed: 3, shocks: {}, salt: 1 }).day.revenue;
      return { rev, rep: st.rep };
    };
    const off = run(6, 0);
    const on = run(6, 1);
    expect(on.rev).toBeGreaterThan(off.rev);
    expect(on.rep).toBeLessThan(off.rep);
    expect(run(3, 1).rev).toBe(run(3, 0).rev);
  });
});
