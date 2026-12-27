import { afterEach, describe, expect, it } from "vitest";
import { DEEP, GROUP_MIN_REVENUE, STARTER_QUESTS, registerDeep, ventureFx, ventureRevMult, type DeepModule, type GState, type MallState } from "@coidle/shared";
import { advanceTo, applyCommand, createInitialState, type Command } from "./sim";
import { DEEP_SIM, type DeepSim } from "./sim/deep";

// 深度事業地基：每個事業掛一個模組（actions／fx 在 shared，init／daily／act 在 server），共用同一個 ventureAct 指令。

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
const vOf = (s: MallState, key: string): GState => (s.ventures as Record<string, GState>)[key]!;
const opened = (kind: string): MallState => {
  const g = apply(mk(), { type: "foundGroup", name: "測試集團" });
  return apply(apply(g, { type: "foundVenture", kind }), { type: "groupTransfer", from: "mall", to: kind, amount: 300_000_000 });
};

const saved = { mod: DEEP.hotel!, sim: DEEP_SIM.hotel };
afterEach(() => {
  registerDeep(saved.mod);
  if (saved.sim) DEEP_SIM.hotel = saved.sim;
  else delete DEEP_SIM.hotel;
});

const install = (mod: Partial<DeepModule>, sim: DeepSim): void => {
  registerDeep({ kind: "hotel", actions: {}, ...mod });
  DEEP_SIM.hotel = sim;
};

describe("deep venture foundation", () => {
  it("has a module and a server slot for each stage-4 venture", () => {
    for (const k of ["logistics", "ads", "hotel", "energy"]) {
      expect(DEEP[k]?.kind).toBe(k);
      expect(DEEP_SIM[k]).toBeDefined();
    }
    const s = opened("hotel");
    expect(fails(s, { type: "ventureAct", kind: "hotel", action: "anything" })).toMatch(/沒有這個動作/);
    expect(fails(s, { type: "ventureAct", kind: "nope", action: "x" })).toMatch(/還沒有開辦/);
  });

  it("routes registered actions to the venture's own handler, with the instance key and cleaned args", () => {
    const calls: { key: string; action: string; args: Record<string, unknown> }[] = [];
    install({ actions: { ping: { label: "測試動作" } } }, {
      act: (_s, v, key, action, args) => {
        calls.push({ key, action, args });
        v.deep = { ...(v.deep ?? {}), hotel: { pings: ((v.deep?.hotel as { pings?: number } | undefined)?.pings ?? 0) + 1 } };
        return action === "ping" && args.bad ? "壞參數" : null;
      },
    });
    const s = opened("hotel");
    const t = apply(s, { type: "ventureAct", kind: "hotel", action: "ping", args: { n: 3 } });
    expect(calls).toEqual([{ key: "hotel", action: "ping", args: { n: 3 } }]);
    expect((vOf(t, "hotel").deep!.hotel as { pings: number }).pings).toBe(1);
    expect(fails(s, { type: "ventureAct", kind: "hotel", action: "ping", args: { bad: true } })).toBe("壞參數");
    apply(s, { type: "ventureAct", kind: "hotel", action: "ping", args: [] as never });
    expect(calls.at(-1)!.args).toEqual({});
    expect(fails(s, { type: "ventureAct", kind: "hotel", action: "constructor" })).toMatch(/指令格式不正確/);
  });

  it("a registered action without a server handler is refused cleanly", () => {
    install({ actions: { ping: { label: "x" } } }, {});
    expect(fails(opened("hotel"), { type: "ventureAct", kind: "hotel", action: "ping" })).toMatch(/還不能/);
  });

  it("init runs when the venture is opened; old ventures without deep state still work", () => {
    install({}, { init: (_s, v) => { v.deep = { hotel: { born: true } }; } });
    const s = opened("hotel");
    expect(vOf(s, "hotel").deep).toEqual({ hotel: { born: true } });
    const legacy = structuredClone(s);
    delete vOf(legacy, "hotel").deep;
    expect(() => advanceTo(legacy, legacy.tick + 2 * DAY)).not.toThrow();
  });

  it("daily can reshape the day's numbers and is deterministic", () => {
    install({}, { daily: (_s, _v, _k, _c, base) => base }); // 基準：只用規格公式
    const plain = advanceTo(structuredClone(opened("hotel")), START + 2 * DAY);
    install({}, { daily: (_s, _v, _k, _c, base) => ({ ...base, revenue: base.revenue + 1_000_000, m: { ...base.m, deep: 1 } }) });
    const a = advanceTo(structuredClone(opened("hotel")), START + 2 * DAY);
    const b = advanceTo(structuredClone(opened("hotel")), START + 2 * DAY);
    expect(vOf(a, "hotel").last!.m.deep).toBe(1);
    expect(vOf(a, "hotel").last!.revenue).toBeCloseTo(vOf(plain, "hotel").last!.revenue + 1_000_000 * ventureRevMult("hotel"), -1); // 事業收入係數會一起乘
    expect(vOf(a, "hotel").hist).toEqual(vOf(b, "hotel").hist);
  });

  it("deep fx stacks on the spec's fx and is still capped", () => {
    install({ fx: () => ({ touristTraffic: 5, utilityMult: 0.1 }) }, {});
    const s = opened("hotel");
    const fx = ventureFx(s);
    expect(fx.touristTraffic).toBeLessThanOrEqual(1.04);
    expect(fx.utilityMult).toBeGreaterThanOrEqual(0.8);
  });
});
