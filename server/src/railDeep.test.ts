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
type Q = { id: string; due: number; start: number; route?: string; node?: string; asset?: string };
const queue = (s: MallState): Q[] => (v(s).deep!.rail as { queue: Q[] }).queue;

type Deep = { segs?: Record<string, number>; nodes?: string[]; queue: Q[] };
const deep = (s: MallState): Deep => v(s).deep!.rail as Deep;

describe("私鐵：路網", () => {
  it("分支要先把主線蓋到接點；完工後該線區間數與車站節點才更新", () => {
    let s = base();
    expect(fails(s, actCmd("build", { asset: "tracks", route: "b" }))).toMatch(/湖東線/);
    expect(fails(s, actCmd("build", { asset: "tracks", route: "z" }))).toMatch(/沒有這條路線/);
    s = act(s, "build", { asset: "tracks", route: "a" });
    s = act(s, "build", { asset: "stations", node: "a1" }); // 施工中的區間算數，可以先設站
    expect(fails(s, actCmd("build", { asset: "stations", node: "a1" }))).toMatch(/已經有車站|同時施工/);
    expect(fails(s, actCmd("build", { asset: "stations", node: "b1" }))).toMatch(/還沒有軌道/);
    const due = Math.max(...queue(s).map((x) => x.due));
    railSim.daily!(s, v(s), "rail", dayCtx(due), zero);
    expect(deep(s).segs).toMatchObject({ a: 1 });
    expect(deep(s).nodes).toEqual(["a1"]);
    s = act(s, "build", { asset: "tracks", route: "b" }); // 昭和橋通車了
    expect(queue(s)[0]!.route).toBe("b");
    railSim.daily!(s, v(s), "rail", dayCtx(queue(s)[0]!.due), zero);
    expect(deep(s).segs).toMatchObject({ a: 1, b: 1 });
    expect(v(s).assets.tracks).toBe(2);
  });
  it("沒指定節點就自動挑第一個接得到的空節點", () => {
    let s = base();
    s = act(s, "build", { asset: "stations" });
    expect(queue(s)[0]).toMatchObject({ asset: "stations", node: "a0" });
  });
  it("舊存檔（沒有 segs／nodes）第一次動路網時照現有資產推出來，不丟車站", () => {
    let s = base();
    v(s).assets = { tracks: 3, stations: 4, trains: 4 };
    v(s).deep = { rail: { service: 2, contract: 0, queue: [] } };
    s = act(s, "build", { asset: "tracks", route: "a" });
    expect(deep(s).segs).toMatchObject({ a: 3 });
    expect(deep(s).nodes).toEqual(["a0", "a1", "a2", "a3"]);
    railSim.daily!(s, v(s), "rail", dayCtx(queue(s)[0]!.due), zero);
    expect(deep(s).segs).toMatchObject({ a: 4 });
    expect(v(s).assets.tracks).toBe(4);
  });
});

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
