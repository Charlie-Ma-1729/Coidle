import { describe, expect, it } from "vitest";
import { RENEWAL, ESTATE, GROUP_MIN_REVENUE, STARTER_QUESTS, buildCostOf, dayOfTick, landIndex, lotCostOf, railStationsByPref, summarizeWeatherDay, type GState, type MallState } from "@coidle/shared";
import { applyCommand, createInitialState, type Command } from "./sim";
import { estateSim } from "./sim/deep/estate";
import { genericVenturesDaily } from "./sim/ventureKit";

const START = (Date.UTC(2027, 3, 1) - 9 * 3_600_000) / 300_000;
const apply = (s: MallState, c: Command): MallState => {
  const r = applyCommand(s, c);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const fails = (s: MallState, c: Command): string => {
  const r = applyCommand(s, c);
  return r.ok ? "" : r.error;
};
function base(): MallState {
  let s = createInitialState(7, START, 0);
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  s.level = 9;
  s.funds = 100_000_000_000;
  s.totalRevenue = GROUP_MIN_REVENUE + 1;
  s = apply(s, { type: "foundGroup", name: "測試集團" });
  s = apply(s, { type: "foundVenture", kind: "estate" });
  return apply(s, { type: "groupTransfer", from: "mall", to: "estate", amount: 20_000_000_000 });
}
const v = (s: MallState): GState => (s.ventures as Record<string, GState>).estate!;
const actCmd = (action: string, args: Record<string, unknown> = {}): Command => ({ type: "ventureAct", kind: "estate", action, args });
const act = (s: MallState, action: string, args: Record<string, unknown> = {}): MallState => apply(s, actCmd(action, args));
const clear = summarizeWeatherDay({ clear: 144, cloudy: 0, rain: 0, storm: 0 }, 18);
const storm = summarizeWeatherDay({ clear: 0, cloudy: 0, rain: 0, storm: 144 }, 18);
const dayCtx = (day: number, weather = clear) => ({ day, shops: 20, level: 9, groups: 5000, weather });
const zero = { day: 0, revenue: 0, cost: 0, m: {} };
type Lot = { id: string; district: string; building?: string; build?: { kind: string; start: number; due: number }; since?: number };
const lots = (s: MallState): Lot[] => (v(s).deep!.estate as { lots: Lot[] }).lots;
const today = (s: MallState): number => dayOfTick(s.tick);

const run = (s: MallState, days: number): MallState => {
  const from = today(s);
  for (let d = 1; d <= days; d++) estateSim.daily!(s, v(s), "estate", dayCtx(from + d), zero);
  return s;
};

describe("不動產：預售與都更", () => {
  it("施工中預售收手付金，完工交屋；賣完地塊移除，沒賣完可轉出租", () => {
    let s = act(base(), "buyLot", { district: "town", pref: "miyagi" });
    s = act(s, "build", { lot: "L1", kind: "housing" });
    s = act(s, "presale", { lot: "L1", tier: "high" });
    const cash = v(s).cash!;
    run(s, 100);
    expect(v(s).cash!).toBeGreaterThan(cash);
    run(s, 400);
    const l = (v(s).deep!.estate as { lots: { id: string; stock?: { sold: number } }[] }).lots[0];
    if (l?.stock) {
      s = act(s, "rentOut", { lot: "L1" });
      expect(lots(s)[0]!.building).toBe("housing");
    } else expect(lots(s)).toHaveLength(0);
  });
  it("都更：同意過三分之二才能開工，完工賣保留床", () => {
    let s = act(base(), "startRenewal", { pref: "tokyo", approach: "generous", exit: "sale" });
    expect(fails(s, actCmd("applyRenewal"))).toContain("三分之二");
    run(s, 120);
    s = act(s, "applyRenewal");
    const cash = v(s).cash!;
    run(s, RENEWAL.buildDays + 2);
    expect((v(s).deep!.estate as { renewal?: unknown }).renewal).toBeUndefined();
    expect(v(s).cash!).toBeGreaterThan(cash);
  });
});
