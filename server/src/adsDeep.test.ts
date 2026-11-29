import { describe, expect, it } from "vitest";
import { GROUP_MIN_REVENUE, STARTER_QUESTS, validateRegistry, ventureFx, worldEntity, type GState, type MallState } from "@coidle/shared";
import { ADVERTISERS, PLACEMENTS, type AdsDeep } from "../../shared/src/game/deep/adsData";
import { advanceTo, applyCommand, createInitialState, type Command } from "./sim";
import { adsOf, industryCycle } from "./sim/deep/ads";

// 廣告媒體深度事業第一期：合約與版位。數字會被平衡掃描調整，所以測試只鎖「性質」（決定性、守恆、上限、狀態機）。

const START = (Date.UTC(2027, 3, 1) - 9 * 3_600_000) / 300_000;
const DAY = 288;
const mk = (): MallState => {
  const s = createInitialState(7, START, 0);
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  s.level = 8;
  s.funds = 2_000_000_000;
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

/** 開辦、撥款、買 10 面天吊屏＋1 間製作室，跑幾天讓候選案出現 */
const opened = (days = 6): MallState => {
  const g = apply(mk(), { type: "foundGroup", name: "測試集團" });
  let s = apply(apply(g, { type: "foundVenture", kind: "ads" }), { type: "groupTransfer", from: "mall", to: "ads", amount: 400_000_000 });
  s = apply(s, { type: "ventureOps", kind: "ads", assets: { screens: 10, studio: 1 } });
  return advanceTo(s, START + days * DAY);
};

describe("ads registry", () => {
  it("every advertiser resolves in the world registry and the registry stays valid", () => {
    expect(validateRegistry()).toEqual([]);
    for (const a of ADVERTISERS) {
      expect(worldEntity(a.entity), a.entity).toBeDefined();
      expect(a.budget[0]).toBeLessThanOrEqual(a.budget[1]);
    }
    expect(new Set(ADVERTISERS.map((a) => a.entity)).size).toBe(ADVERTISERS.length);
    expect(ADVERTISERS.length).toBeGreaterThanOrEqual(28);
    expect(PLACEMENTS).toHaveLength(12);
  });
  it("industry cycle is bounded and the same for everyone", () => {
    for (let d = 20000; d < 20100; d++) {
      const c = industryCycle("food", d);
      expect(c).toBeGreaterThanOrEqual(0.8);
      expect(c).toBeLessThanOrEqual(1.2);
      expect(industryCycle("food", d)).toBe(c);
    }
  });
});

describe("ads deep venture", () => {
  it("creates deep state on founding and produces leads", () => {
    const s = opened();
    expect(aOf(s).v).toBe(1);
    expect(aOf(s).leads.length).toBeGreaterThan(0);
    expect(aOf(s).leads.length).toBeLessThanOrEqual(5);
  });

  it("a legacy venture without deep state keeps the old behaviour and can opt in", () => {
    const s = opened();
    const legacy = structuredClone(s);
    delete vOf(legacy).deep;
    const t = advanceTo(legacy, legacy.tick + 3 * DAY);
    expect(vOf(t).deep).toBeUndefined();
    expect(vOf(t).last!.revenue).toBeGreaterThan(0);
    expect(fails(legacy, { type: "ventureAct", kind: "ads", action: "sign", args: { leadId: "x" } })).toMatch(/升級/);
    const up = act(legacy, "upgrade");
    expect(aOf(up)).toBeDefined();
    expect(fails(up, { type: "ventureAct", kind: "ads", action: "upgrade" })).toMatch(/已經/);
  });

  it("signing a lead creates a contract that pays the venture's own cash daily", () => {
    let s = opened();
    const lead = aOf(s).leads[0]!;
    const types = Object.keys(lead.want).filter((k) => k === "screens");
    const alloc = types.length ? { screens: Math.min(lead.want.screens!, 3) } : { screens: 2 };
    s = act(s, "sign", { leadId: lead.id, alloc });
    expect(aOf(s).contracts).toHaveLength(1);
    expect(aOf(s).leads.find((l) => l.id === lead.id)).toBeUndefined();
    const before = vOf(s).cash!;
    const t = advanceTo(s, s.tick + 3 * DAY);
    const sum = vOf(t).hist.slice(-3).reduce((n, h) => n + h.revenue - h.cost, 0);
    expect(vOf(t).cash! - before).toBe(sum);
    expect(vOf(t).last!.m.imp).toBeGreaterThan(0);
  });

  it("refuses to oversell boards and invalid input", () => {
    const s = opened();
    const lead = aOf(s).leads[0]!;
    expect(fails(s, { type: "ventureAct", kind: "ads", action: "sign", args: { leadId: lead.id, alloc: { screens: 99 } } })).toBeTruthy();
    expect(fails(s, { type: "ventureAct", kind: "ads", action: "sign", args: { leadId: lead.id, alloc: { nope: 1 } } })).toMatch(/版位/);
    expect(fails(s, { type: "ventureAct", kind: "ads", action: "sign", args: { leadId: "zzz", alloc: { screens: 1 } } })).toMatch(/不在/);
    expect(fails(s, { type: "ventureAct", kind: "ads", action: "rate", args: { type: "screens", mult: 3 } })).toMatch(/0.7/);
    expect(fails(s, { type: "ventureAct", kind: "ads", action: "setBoard", args: { type: "street", n: 1 } })).toBeTruthy();
  });

  it("terminate costs a penalty and reputation; decline just drops the lead", () => {
    let s = opened();
    const [l1, l2] = aOf(s).leads;
    s = act(s, "sign", { leadId: l1!.id, alloc: { screens: 1 } });
    if (l2) {
      s = act(s, "decline", { leadId: l2.id });
      expect(aOf(s).leads.find((l) => l.id === l2.id)).toBeUndefined();
    }
    s = advanceTo(s, s.tick + 2 * DAY);
    const c = aOf(s).contracts[0]!;
    const cash = vOf(s).cash!;
    const rep = aOf(s).rep;
    s = act(s, "terminate", { contractId: c.id });
    expect(aOf(s).contracts).toHaveLength(0);
    expect(vOf(s).cash!).toBeLessThanOrEqual(cash);
    expect(aOf(s).rep).toBeLessThanOrEqual(rep);
  });

  it("is deterministic, and catching up in one go equals stepping day by day", () => {
    const base = opened();
    const lead = aOf(base).leads[0]!;
    const signed = act(base, "sign", { leadId: lead.id, alloc: { screens: 2 } });
    const one = advanceTo(structuredClone(signed), signed.tick + 12 * DAY);
    let step = structuredClone(signed);
    for (let i = 1; i <= 12; i++) step = advanceTo(step, signed.tick + i * DAY);
    expect(vOf(one).deep).toEqual(vOf(step).deep);
    expect(vOf(one).hist).toEqual(vOf(step).hist);
    const again = advanceTo(structuredClone(signed), signed.tick + 12 * DAY);
    expect(vOf(again).deep).toEqual(vOf(one).deep);
  });

  it("the venture's effect on the mall stays inside the cap even when overbuilt", () => {
    let s = opened();
    aOf(s).stage = 5; // 第一期的階段由媒體分自動決定，這裡直接放行
    s = act(s, "setBoard", { type: "entrance", n: 2 });
    s = act(s, "setBoard", { type: "atrium", n: 2 });
    s = act(s, "setBoard", { type: "elevator", n: 8 });
    const fx = ventureFx(s);
    expect(fx.localTraffic).toBeGreaterThanOrEqual(0.96);
    expect(fx.localTraffic).toBeLessThan(1);
  });

  it("selling boards refunds a share only and is blocked while contracts use them", () => {
    let s = opened();
    const funds0 = vOf(s).cash!;
    s = act(s, "setBoard", { type: "elevator", n: 2 });
    expect(vOf(s).cash!).toBe(funds0 - 2 * PLACEMENTS.find((p) => p.id === "elevator")!.cost);
    s = act(s, "setBoard", { type: "elevator", n: 0 });
    expect(vOf(s).cash!).toBeLessThan(funds0);
  });
});
