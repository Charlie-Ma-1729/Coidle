import { describe, expect, it } from "vitest";
import { GROUP_MIN_REVENUE, RAIL, STARTER_QUESTS, summarizeWeatherDay, type GState, type MallState } from "@coidle/shared";
import { applyCommand, createInitialState, type Command } from "./sim";
import { railSim } from "./sim/deep/rail";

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
  s.funds = 2_000_000_000;
  s.totalRevenue = GROUP_MIN_REVENUE + 1;
  s = apply(s, { type: "foundGroup", name: "測試集團" });
  s = apply(s, { type: "foundVenture", kind: "rail" });
  return apply(s, { type: "groupTransfer", from: "mall", to: "rail", amount: 300_000_000 });
}
const v = (s: MallState): GState => (s.ventures as Record<string, GState>).rail!;
const actCmd = (action: string, args: Record<string, unknown> = {}): Command => ({ type: "ventureAct", kind: "rail", action, args });
const act = (s: MallState, action: string, args: Record<string, unknown> = {}): MallState => apply(s, actCmd(action, args));
const clear = summarizeWeatherDay({ clear: 144, cloudy: 0, rain: 0, storm: 0 }, 18);
const storm = summarizeWeatherDay({ clear: 0, cloudy: 0, rain: 0, storm: 144 }, 18);
const dayCtx = (day: number, weather = clear) => ({ day, shops: 20, level: 9, groups: 5000, weather });
const zero = { day: 0, revenue: 0, cost: 0, m: {} };
type Q = { id: string; due: number; start: number };
const queue = (s: MallState): Q[] => (v(s).deep!.rail as { queue: Q[] }).queue;

describe("私鐵：施工", () => {
  it("發包付工程款（事業現金）、排進佇列，完工日才多一單位", () => {
    let s = base();
    const cash0 = v(s).cash!;
    s = act(s, "build", { asset: "tracks" });
    expect(v(s).cash).toBe(cash0 - 6_000_000);
    expect(v(s).assets.tracks ?? 0).toBe(0);
    const q = queue(s)[0]!;
    expect(q.due - q.start).toBe(RAIL.buildDays.tracks);
    railSim.daily!(s, v(s), "rail", dayCtx(q.due - 1), zero);
    expect(v(s).assets.tracks ?? 0).toBe(0);
    railSim.daily!(s, v(s), "rail", dayCtx(q.due), zero);
    expect(v(s).assets.tracks).toBe(1);
    expect(queue(s)).toHaveLength(0);
  });

  it("颱風日工期順延一天", () => {
    let s = base();
    s = act(s, "build", { asset: "tracks" });
    const p = queue(s)[0]!;
    const due = p.due;
    railSim.daily!(s, v(s), "rail", dayCtx(due - 5, storm), zero);
    expect(p.due).toBe(due + 1);
  });

  it("數量限制：編成與車站要先有區間、同時施工最多 3 件、資金不足被擋", () => {
    let s = base();
    expect(fails(s, actCmd("build", { asset: "trains" }))).toMatch(/區間/);
    s = act(s, "build", { asset: "tracks" });
    s = act(s, "build", { asset: "stations" });
    s = act(s, "build", { asset: "stations" });
    expect(fails(s, actCmd("build", { asset: "stations" }))).toMatch(/同時施工/);
    const poor = structuredClone(s);
    v(poor).cash = 1000;
    (v(poor).deep!.rail as { queue: unknown[] }).queue = [];
    expect(fails(poor, actCmd("build", { asset: "tracks" }))).toMatch(/資金不足/);
    expect(fails(s, actCmd("build", { asset: "bogus" }))).toMatch(/沒有這種工程/);
  });

  it("中止施工退 50%；舊式買賣資產被鎖；班次與契約的參數檢查", () => {
    let s = base();
    s = act(s, "build", { asset: "tracks" });
    const cash = v(s).cash!;
    s = act(s, "cancelBuild", { id: queue(s)[0]!.id });
    expect(v(s).cash).toBe(cash + 3_000_000);
    expect(fails(s, { type: "ventureOps", kind: "rail", assets: { tracks: 1 } })).toMatch(/專屬畫面/);
    s = act(s, "setService", { level: 3 });
    s = act(s, "setContract", { tier: 2 });
    expect(v(s).deep!.rail).toMatchObject({ service: 3, contract: 2 });
    expect(fails(s, actCmd("setService", { level: 9 }))).toMatch(/1、2、3/);
    expect(fails(s, actCmd("setContract", { tier: 5 }))).toMatch(/0、1、2/);
  });
});
