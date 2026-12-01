import { describe, expect, it } from "vitest";
import { GROUP_MIN_REVENUE, RAIL, RAIL_LINE_BY_ID, STARTER_QUESTS, summarizeWeatherDay, vScale, type GState, type MallState } from "@coidle/shared";
import { applyCommand, createInitialState, type Command } from "./sim";
import { grantLicense, licenseBlocker, railSim } from "./sim/deep/rail";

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
function fresh(): MallState {
  let s = createInitialState(7, START, 0);
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  s.level = 9;
  s.funds = 100_000_000_000;
  s.totalRevenue = GROUP_MIN_REVENUE + 1;
  s = apply(s, { type: "foundGroup", name: "測試集團" });
  s = apply(s, { type: "foundVenture", kind: "rail" });
  return apply(s, { type: "groupTransfer", from: "mall", to: "rail", amount: 3_600_000_000 });
}
/** 已經取得湖東線許可的鐵道事業 */
function base(): MallState {
  const s = fresh();
  grantLicense(s, v(s), "kotou");
  return s;
}
const v = (s: MallState): GState => (s.ventures as Record<string, GState>).rail!;
const actCmd = (action: string, args: Record<string, unknown> = {}): Command => ({ type: "ventureAct", kind: "rail", action, args });
const act = (s: MallState, action: string, args: Record<string, unknown> = {}): MallState => apply(s, actCmd(action, args));
const clear = summarizeWeatherDay({ clear: 144, cloudy: 0, rain: 0, storm: 0 }, 18);
const storm = summarizeWeatherDay({ clear: 0, cloudy: 0, rain: 0, storm: 144 }, 18);
const dayCtx = (day: number, weather = clear) => ({ day, shops: 20, level: 9, groups: 5000, weather });
const zero = { day: 0, revenue: 0, cost: 0, m: {} };
type Q = { id: string; due: number; start: number; node?: string; asset?: string };
const queue = (s: MallState): Q[] => (v(s).deep!.rail as { queue: Q[] }).queue;

type Deep = { line?: string; segs?: number; nodes?: string[]; queue: Q[] };
const deep = (s: MallState): Deep => v(s).deep!.rail as Deep;

describe("私鐵：路線與路網", () => {
  it("沒有營業許可就不能蓋；領許可付許可費、一個事業一條線、上市私鐵的線領不到", () => {
    let s = fresh();
    expect(fails(s, actCmd("build", { asset: "tracks" }))).toMatch(/營業許可/);
    expect(fails(s, actCmd("build", { asset: "stations" }))).toMatch(/營業許可/);
    expect(licenseBlocker(s, v(s), "hokurei_main")).toMatch(/北嶺鉄道グループ/);
    expect(licenseBlocker(s, v(s), "nope")).toMatch(/沒有這條路線/);
    const cash0 = v(s).cash!;
    grantLicense(s, v(s), "kotou");
    expect(v(s).cash).toBe(cash0 - RAIL_LINE_BY_ID.kotou!.license);
    expect(deep(s).line).toBe("kotou");
    expect(licenseBlocker(s, v(s), "ikoma")).toMatch(/已經有路線/);
  });
  it("區間沿線一段段往下蓋；完工後區間數與車站節點才更新；到終點就擋", () => {
    const s = base();
    expect(fails(s, actCmd("build", { asset: "stations", node: "kotou.1" }))).toMatch(/還沒有軌道/);
    expect(fails(s, actCmd("build", { asset: "stations", node: "ikoma.0" }))).toMatch(/還沒有軌道/);
    let t = act(s, "build", { asset: "tracks" });
    t = act(t, "build", { asset: "stations", node: "kotou.1" }); // 施工中的區間算數，可以先設站
    expect(fails(t, actCmd("build", { asset: "stations", node: "kotou.1" }))).toMatch(/已經有車站|同時施工/);
    const due = Math.max(...queue(t).map((x) => x.due));
    railSim.daily!(t, v(t), "rail", dayCtx(due), zero);
    expect(deep(t).segs).toBe(1);
    expect(deep(t).nodes).toEqual(["kotou.1"]);
    expect(v(t).assets.tracks).toBe(1);
    // 蓋到終點
    const full = base();
    deep(full).segs = RAIL_LINE_BY_ID.kotou!.nodes.length - 1;
    expect(fails(full, actCmd("build", { asset: "tracks" }))).toMatch(/終點/);
  });
  it("沒指定節點就自動挑第一個接得到的空節點", () => {
    const s = act(base(), "build", { asset: "stations" });
    expect(queue(s)[0]).toMatchObject({ asset: "stations", node: "kotou.0" });
  });
  it("舊存檔（沒有路線）：資產照常，領許可後既有區間與車站接到這條線的起點", () => {
    const s = fresh();
    v(s).assets = { tracks: 3, stations: 4, trains: 4 };
    v(s).deep = { rail: { service: 2, contract: 0, queue: [] } };
    grantLicense(s, v(s), "umikaze");
    expect(deep(s).line).toBe("umikaze");
    expect(deep(s).segs).toBe(3);
    expect(deep(s).nodes).toEqual(["umikaze.0", "umikaze.1", "umikaze.2", "umikaze.3"].slice(0, 4));
    expect(v(s).assets.tracks).toBe(3);
  });
  it("現有資產比這條線還大就領不到", () => {
    const s = fresh();
    v(s).assets = { tracks: 7, stations: 3, trains: 4 };
    expect(licenseBlocker(s, v(s), "ikoma")).toMatch(/區間比這條線還長/);
    expect(licenseBlocker(s, v(s), "kotou")).toBeNull();
  });
});

describe("私鐵：施工", () => {
  it("發包付工程款（事業現金）、排進佇列，完工日才多一單位", () => {
    let s = base();
    const cash0 = v(s).cash!;
    s = act(s, "build", { asset: "tracks" });
    expect(v(s).cash).toBe(cash0 - vScale(6_000_000));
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
    expect(v(s).cash).toBe(cash + vScale(3_000_000));
    expect(fails(s, { type: "ventureOps", kind: "rail", assets: { tracks: 1 } })).toMatch(/專屬畫面/);
    s = act(s, "setService", { level: 3 });
    s = act(s, "setContract", { tier: 2 });
    expect(v(s).deep!.rail).toMatchObject({ service: 3, contract: 2 });
    expect(fails(s, actCmd("setService", { level: 9 }))).toMatch(/1、2、3/);
    expect(fails(s, actCmd("setContract", { tier: 5 }))).toMatch(/0、1、2/);
  });
});
