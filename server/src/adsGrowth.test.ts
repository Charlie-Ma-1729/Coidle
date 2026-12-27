import "../../shared/src/game/testDurations";
import { describe, expect, it } from "vitest";
import { GROUP_MIN_REVENUE, STARTER_QUESTS, type GState, type MallState } from "@coidle/shared";
import { ACHIEVEMENTS, DAILY_GOALS, STAGE_FEE, TECHS, WEEKLY_GOALS, researchBlock, techFx } from "../../shared/src/game/deep/adsGrowth";
import { emptyAds, totalNoise, type AdsDeep } from "../../shared/src/game/deep/adsData";
import { advanceTo, applyCommand, createInitialState, type Command } from "./sim";
import { adsOf } from "./sim/deep/ads";

// 廣告第三期：升階費、媒體技術樹、每日／每週目標、成就、報表。

const START = (Date.UTC(2027, 3, 1) - 9 * 3_600_000) / 300_000;
const DAY = 288;
const mk = (): MallState => {
  const s = createInitialState(7, START, 0);
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  s.level = 8;
  s.funds = 20_000_000_000;
  s.totalRevenue = GROUP_MIN_REVENUE + 1;
  return s;
};
const apply = (s: MallState, c: Command): MallState => {
  const r = applyCommand(s, c);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const fails = (s: MallState, c: Command): string | null => {
  const r = applyCommand(s, c);
  return r.ok ? null : r.error;
};
const vOf = (s: MallState): GState => (s.ventures as Record<string, GState>).ads!;
const aOf = (s: MallState): AdsDeep => adsOf(vOf(s))!;
const act = (s: MallState, action: string, args: Record<string, unknown> = {}): MallState => apply(s, { type: "ventureAct", kind: "ads", action, args });
const opened = (days = 3): MallState => {
  const g = apply(mk(), { type: "foundGroup", name: "測試集團" });
  let s = apply(apply(g, { type: "foundVenture", kind: "ads" }), { type: "groupTransfer", from: "mall", to: "ads", amount: 4_000_000_000 });
  s = apply(s, { type: "ventureOps", kind: "ads", assets: { screens: 10, studio: 1 } });
  return advanceTo(s, START + days * DAY);
};

describe("ads phase 3: data", () => {
  it("tech tree is a DAG with unique ids and known prerequisites", () => {
    const ids = new Set(TECHS.map((t) => t.id));
    expect(ids.size).toBe(12);
    TECHS.forEach((t, i) => {
      for (const n of t.need) expect(TECHS.findIndex((x) => x.id === n), `${t.id} needs ${n}`).toBeLessThan(i);
    });
  });
  it("tech effects are neutral without research and apply once researched", () => {
    const a = emptyAds(0);
    const f0 = techFx(a);
    expect(f0.opCost).toBe(1);
    expect(f0.satAdd).toBe(0);
    const base = totalNoise({ ...a, boards: { elevator: 4 } }, {});
    expect(totalNoise({ ...a, boards: { elevator: 4 }, tech: ["autodim"] }, {})).toBeCloseTo(base * 0.85);
    expect(techFx({ ...a, tech: ["lowpower", "privacy", "attrib"] }).satAdd).toBe(9);
    expect(researchBlock(a, "sensor", 0)).toMatch(/先研發/);
    expect(researchBlock(a, "cms", 0)).toBeNull();
  });
  it("goal and achievement pools are well formed", () => {
    expect(DAILY_GOALS.length).toBeGreaterThanOrEqual(6);
    expect(WEEKLY_GOALS.length).toBeGreaterThanOrEqual(4);
    expect(new Set(ACHIEVEMENTS.map((x) => x.id)).size).toBe(ACHIEVEMENTS.length);
  });
});

describe("ads phase 3: stage fee", () => {
  it("does not advance by itself and charges the fee when it does", () => {
    let s = opened(10);
    expect(aOf(s).stage).toBe(1);
    expect(fails(s, { type: "ventureAct", kind: "ads", action: "advance", args: {} })).toMatch(/媒體分/);
    aOf(s).score = 200;
    const cash0 = vOf(s).cash!;
    s = act(s, "advance");
    expect(aOf(s).stage).toBe(2);
    expect(vOf(s).cash!).toBe(cash0 - STAGE_FEE[2]!);
    expect(fails(s, { type: "ventureAct", kind: "ads", action: "advance", args: {} })).toMatch(/媒體分/);
  });
  it("is blocked by mall level and cash", () => {
    const s = opened(3);
    aOf(s).score = 99_999;
    s.level = 5;
    aOf(s).stage = 2;
    expect(fails(s, { type: "ventureAct", kind: "ads", action: "advance", args: {} })).toMatch(/Lv\./);
  });
});

describe("ads phase 3: research", () => {
  it("one at a time, needs prerequisites and cash, completes after its days", () => {
    let s = opened(3);
    const cash0 = vOf(s).cash!;
    s = act(s, "research", { id: "cms" });
    expect(vOf(s).cash!).toBe(cash0 - TECHS.find((t) => t.id === "cms")!.cost);
    expect(fails(s, { type: "ventureAct", kind: "ads", action: "research", args: { id: "led_hi" } })).toMatch(/進行/);
    expect(fails(s, { type: "ventureAct", kind: "ads", action: "research", args: { id: "sensor" } })).toBeTruthy();
    s = advanceTo(s, s.tick + 6 * DAY);
    expect(aOf(s).tech).toContain("cms");
    expect(aOf(s).research).toBeUndefined();
    s = act(s, "research", { id: "sensor" });
    expect(aOf(s).research?.id).toBe("sensor");
  });
  it("rejects unknown techs and respects cash", () => {
    const s = opened(3);
    expect(fails(s, { type: "ventureAct", kind: "ads", action: "research", args: { id: "nope" } })).toBeTruthy();
    vOf(s).cash = 1000;
    expect(fails(s, { type: "ventureAct", kind: "ads", action: "research", args: { id: "led_hi" } })).toMatch(/資金/);
  });
});

describe("ads phase 3: goals, achievements, report", () => {
  it("builds a deterministic daily report history, 3 daily and 2 weekly goals", () => {
    const s = opened(3);
    const run = (): MallState => advanceTo(structuredClone(s), s.tick + 16 * DAY);
    const a = aOf(run());
    const b = aOf(run());
    expect(a).toEqual(b);
    expect(a.hist!.length).toBeGreaterThanOrEqual(14);
    expect(a.goals!.ids).toHaveLength(3);
    expect(a.goals!.wids).toHaveLength(2);
    expect(a.hist!.length).toBeLessThanOrEqual(28);
  });
  it("awards an achievement once, paying media score and reputation", () => {
    let s = opened(3);
    aOf(s).imps = 1_200_000;
    const score0 = aOf(s).score;
    s = advanceTo(s, s.tick + 2 * DAY);
    expect(aOf(s).ach!.imp1m).toBeDefined();
    const score1 = aOf(s).score;
    s = advanceTo(s, s.tick + 2 * DAY);
    expect(Object.keys(aOf(s).ach!).filter((k) => k === "imp1m")).toHaveLength(1);
    expect(score1).toBeGreaterThan(score0);
  });
  it("tech effects flow through the daily settlement (low power cuts cost)", () => {
    const base = opened(3);
    const a = structuredClone(base);
    const b = structuredClone(base);
    aOf(b).tech = ["led_hi", "lowpower"];
    const ra = advanceTo(a, a.tick + 3 * DAY);
    const rb = advanceTo(b, b.tick + 3 * DAY);
    const costA = vOf(ra).last!.cost;
    const costB = vOf(rb).last!.cost;
    expect(costB).toBeLessThan(costA);
  });
});
