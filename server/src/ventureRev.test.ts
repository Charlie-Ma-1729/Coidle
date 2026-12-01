import { describe, expect, it } from "vitest";
import { GROUP_MIN_REVENUE, STARTER_QUESTS, VENTURE_REV, ventureRevMult, type EstateLot, type GState, type MallState } from "@coidle/shared";
import { applyCommand, createInitialState, type Command } from "./sim";
import { genericVenturesDaily } from "./sim/ventureKit";

const START = (Date.UTC(2027, 3, 1) - 9 * 3_600_000) / 300_000;
const apply = (s: MallState, c: Command): MallState => {
  const r = applyCommand(s, c);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const V = (s: MallState, key: string): GState => (s.ventures as Record<string, GState>)[key]!;

function world(): MallState {
  let s = createInitialState(7, START, 0);
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  s.level = 9;
  s.funds = 100_000_000_000;
  s.totalRevenue = GROUP_MIN_REVENUE + 1;
  s = apply(s, { type: "foundGroup", name: "測試集團" });
  for (const k of ["rail", "hotel", "estate", "logistics", "energy"]) {
    s = apply(s, { type: "foundVenture", kind: k });
    s = apply(s, { type: "groupTransfer", from: "mall", to: k, amount: 10_000_000_000 });
  }
  const r = V(s, "rail");
  r.assets = { tracks: 5, stations: 6, trains: 4 };
  r.deep = { rail: { line: "umikaze", segs: 5, nodes: ["umikaze.0", "umikaze.1", "umikaze.2", "umikaze.3", "umikaze.4", "umikaze.5"], service: 2, contract: 0, queue: [] } };
  const lots: EstateLot[] = [{ id: "a", pref: "osaka", district: "town", building: "housing", since: 0 }];
  V(s, "estate").deep = { estate: { lots, tieUp: 0, seq: 2 } };
  return s;
}

describe("事業收入係數：結算只乘一次", () => {
  it("同一份狀態、係數 ×1 與 ×2 各結算一天：營收剛好差 2 倍（沒有雙重乘或漏乘）", () => {
    const base = world();
    const day = 100;
    const rev = (mult: number): Record<string, number> => {
      const s = structuredClone(base);
      const saved = { ...VENTURE_REV };
      for (const k of Object.keys(VENTURE_REV)) VENTURE_REV[k] = mult;
      try {
        s.today.groups = 4000;
        genericVenturesDaily(s, { day } as never);
      } finally {
        Object.assign(VENTURE_REV, saved);
      }
      return Object.fromEntries(["rail", "hotel", "estate", "logistics", "energy"].map((k) => [k, V(s, k).last?.revenue ?? 0]));
    };
    const one = rev(1);
    const two = rev(2);
    expect(one.rail).toBeGreaterThan(0);
    expect(one.estate).toBeGreaterThan(0);
    for (const k of Object.keys(one)) expect(Math.abs(two[k]! - 2 * one[k]!), k).toBeLessThanOrEqual(1);
  });
  it("預設係數：各事業有明確值，沒登記的事業（人力派遣等）＝1", () => {
    for (const k of ["logistics", "hotel", "energy", "ads", "rail", "estate"]) expect(ventureRevMult(k)).toBeGreaterThan(0);
    expect(ventureRevMult("staffing")).toBe(1);
  });
});
