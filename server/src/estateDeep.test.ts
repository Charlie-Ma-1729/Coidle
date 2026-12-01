import { describe, expect, it } from "vitest";
import { ESTATE, GROUP_MIN_REVENUE, STARTER_QUESTS, buildCostOf, dayOfTick, landIndex, lotCostOf, railStationsByPref, summarizeWeatherDay, type GState, type MallState } from "@coidle/shared";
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

describe("不動產：開辦與買地", () => {
  it("開辦要等級 7；開辦後可以買三種地區的地，付地價、資產數加一", () => {
    let s = base();
    const cash = v(s).cash!;
    s = act(s, "buyLot", { district: "town", pref: "miyagi" });
    expect(v(s).cash).toBe(cash - ESTATE.districts.town.lotCost);
    expect(v(s).assets.lots).toBe(1);
    s = act(s, "buyLot", { district: "front", pref: "miyagi" });
    s = act(s, "buyLot", { district: "suburb", pref: "miyagi" });
    expect(lots(s).map((l) => l.district)).toEqual(["town", "front", "suburb"]);
    expect(new Set(lots(s).map((l) => l.id)).size).toBe(3);
    expect(fails(s, actCmd("buyLot", { district: "moon", pref: "miyagi" }))).toMatch(/沒有這個地區/);
  });
  it("持有上限：等級 9 最多 8 塊；資金不足被擋", () => {
    let s = base();
    for (let i = 0; i < 8; i++) s = act(s, "buyLot", { district: "suburb", pref: "miyagi" });
    expect(fails(s, actCmd("buyLot", { district: "suburb", pref: "miyagi" }))).toMatch(/最多持有 8 塊/);
    const poor = structuredClone(base());
    v(poor).cash = 1000;
    expect(fails(poor, actCmd("buyLot", { district: "town", pref: "miyagi" }))).toMatch(/資金不足/);
  });
  it("舊式買賣資產被鎖（要走專屬畫面）", () => {
    expect(fails(base(), { type: "ventureOps", kind: "estate", assets: { lots: 1 } })).toMatch(/專屬畫面/);
  });
});

describe("不動產：施工", () => {
  it("發包付工程款、排工期；完工日建物上線、資產數加一、招租期從完工日算", () => {
    let s = base();
    s = act(s, "buyLot", { district: "town", pref: "miyagi" });
    const id = lots(s)[0]!.id;
    const cash = v(s).cash!;
    s = act(s, "build", { lot: id, kind: "housing" });
    expect(v(s).cash).toBe(cash - ESTATE.buildings.housing.cost);
    const due = lots(s)[0]!.build!.due;
    expect(due - lots(s)[0]!.build!.start).toBe(ESTATE.buildings.housing.days);
    estateSim.daily!(s, v(s), "estate", dayCtx(due - 1), zero);
    expect(lots(s)[0]!.building).toBeUndefined();
    estateSim.daily!(s, v(s), "estate", dayCtx(due), zero);
    expect(lots(s)[0]).toMatchObject({ building: "housing", since: due });
    expect(lots(s)[0]!.build).toBeUndefined();
    expect(v(s).assets.housing).toBe(1);
  });
  it("限制：一塊地一件、同時施工最多 3 件、已有建物不能再蓋、沒有這種建物", () => {
    let s = base();
    for (let i = 0; i < 4; i++) s = act(s, "buyLot", { district: "suburb", pref: "miyagi" });
    const ids = lots(s).map((l) => l.id);
    s = act(s, "build", { lot: ids[0], kind: "office" });
    expect(fails(s, actCmd("build", { lot: ids[0], kind: "housing" }))).toMatch(/正在施工/);
    s = act(s, "build", { lot: ids[1], kind: "housing" });
    s = act(s, "build", { lot: ids[2], kind: "housing" });
    expect(fails(s, actCmd("build", { lot: ids[3], kind: "housing" }))).toMatch(/同時施工最多 3/);
    expect(fails(s, actCmd("build", { lot: "zzz", kind: "housing" }))).toMatch(/沒有這塊地/);
    expect(fails(s, actCmd("build", { lot: ids[3], kind: "castle" }))).toMatch(/沒有這種建物/);
  });
  it("颱風日工期順延一天", () => {
    let s = base();
    s = act(s, "buyLot", { district: "town", pref: "miyagi" });
    s = act(s, "build", { lot: lots(s)[0]!.id, kind: "office" });
    const p = lots(s)[0]!.build!;
    const due = p.due;
    estateSim.daily!(s, v(s), "estate", dayCtx(due - 5, storm), zero);
    expect(p.due).toBe(due + 1);
  });
  it("中止施工退 50%；拆除建物退 20% 並把資產數減回去", () => {
    let s = base();
    s = act(s, "buyLot", { district: "town", pref: "miyagi" });
    const id = lots(s)[0]!.id;
    s = act(s, "build", { lot: id, kind: "housing" });
    let cash = v(s).cash!;
    s = act(s, "cancelBuild", { lot: id });
    expect(v(s).cash).toBe(cash + Math.round(ESTATE.buildings.housing.cost * ESTATE.cancelRefund));
    expect(lots(s)[0]!.build).toBeUndefined();
    expect(fails(s, actCmd("cancelBuild", { lot: id }))).toMatch(/沒有施工中/);
    s = act(s, "build", { lot: id, kind: "housing" });
    estateSim.daily!(s, v(s), "estate", dayCtx(lots(s)[0]!.build!.due), zero);
    cash = v(s).cash!;
    s = act(s, "demolish", { lot: id });
    expect(v(s).cash).toBe(cash + Math.round(ESTATE.buildings.housing.cost * ESTATE.demolishRefund));
    expect(v(s).assets.housing).toBe(0);
    expect(lots(s)[0]!.building).toBeUndefined();
    expect(fails(s, actCmd("demolish", { lot: id }))).toMatch(/沒有完工的建物/);
  });
});

describe("不動產：賣地與契約", () => {
  it("只能賣空地；價格＝地價×0.9×地價指數，賣地一定比買進價低或持平不會憑空賺", () => {
    let s = base();
    s = act(s, "buyLot", { district: "town", pref: "miyagi" });
    const id = lots(s)[0]!.id;
    s = act(s, "build", { lot: id, kind: "housing" });
    expect(fails(s, actCmd("sellLot", { lot: id }))).toMatch(/只能賣空地/);
    s = act(s, "cancelBuild", { lot: id });
    const cash = v(s).cash!;
    s = act(s, "sellLot", { lot: id });
    const got = v(s).cash! - cash;
    expect(got).toBe(Math.round(ESTATE.districts.town.lotCost * ESTATE.landSale * landIndex(today(s), "miyagi")));
    expect(got).toBeLessThan(ESTATE.districts.town.lotCost * 1.1);
    expect(lots(s)).toHaveLength(0);
    expect(v(s).assets.lots).toBe(0);
  });
  it("商場連動契約的參數檢查；沒有的動作被擋", () => {
    let s = base();
    s = act(s, "setTieUp", { tier: 2 });
    expect(v(s).deep!.estate).toMatchObject({ tieUp: 2 });
    expect(fails(s, actCmd("setTieUp", { tier: 7 }))).toMatch(/0、1、2/);
    expect(fails(s, actCmd("fly"))).toMatch(/沒有登記|沒有這個動作/);
  });
});

describe("不動產：縣別與私鐵連動", () => {
  it("買地要選縣；價格依縣（東京約 ×1.9）；建物造價依縣", () => {
    let s = base();
    expect(fails(s, actCmd("buyLot", { district: "town" }))).toMatch(/都道府縣/);
    expect(fails(s, actCmd("buyLot", { district: "town", pref: "atlantis" }))).toMatch(/都道府縣/);
    const cash = v(s).cash!;
    s = act(s, "buyLot", { district: "front", pref: "tokyo" });
    expect(v(s).cash).toBe(cash - lotCostOf("front", "tokyo"));
    expect(lots(s)[0]).toMatchObject({ pref: "tokyo", district: "front" });
    const c2 = v(s).cash!;
    s = act(s, "build", { lot: lots(s)[0]!.id, kind: "office" });
    expect(v(s).cash).toBe(c2 - buildCostOf("office", "tokyo"));
    s = act(s, "cancelBuild", { lot: lots(s)[0]!.id });
    expect(v(s).cash).toBe(c2 - Math.round(buildCostOf("office", "tokyo") * 0.5));
  });
  it("賣地用該縣的地價指數", () => {
    let s = base();
    s = act(s, "buyLot", { district: "town", pref: "osaka" });
    const cash = v(s).cash!;
    s = act(s, "sellLot", { lot: lots(s)[0]!.id });
    expect(v(s).cash! - cash).toBe(Math.round(lotCostOf("town", "osaka") * ESTATE.landSale * landIndex(dayOfTick(s.tick), "osaka")));
  });
  it("同集團的私鐵在同縣有車站：每日結算把租金加成記進 railBoost", () => {
    let s = base();
    s = act(s, "buyLot", { district: "front", pref: "osaka" });
    s = act(s, "build", { lot: lots(s)[0]!.id, kind: "office" });
    lots(s)[0]!.building = "office";
    delete (lots(s)[0] as { build?: unknown }).build;
    (lots(s)[0] as { since?: number }).since = dayOfTick(s.tick) - 200;
    const day = dayOfTick(s.tick);
    const m = () => v(s).last?.m.railBoost ?? -1;
    genericVenturesDaily(s, { day } as never);
    expect(m()).toBe(0);
    s = apply(s, { type: "foundVenture", kind: "rail" });
    const r = (s.ventures as Record<string, GState>).rail!;
    r.assets = { tracks: 2, stations: 3, trains: 1 };
    r.deep = { rail: { line: "kotou", segs: 2, nodes: ["kotou.0", "kotou.1", "kotou.2"] } };
    expect(railStationsByPref(s.ventures as Record<string, GState>).osaka ?? 0).toBeGreaterThan(0);
    genericVenturesDaily(s, { day: day + 1 } as never);
    expect(m()).toBeGreaterThan(0);
  });
});
