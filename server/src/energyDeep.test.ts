import "../../shared/src/game/testDurations";
import { describe, expect, it } from "vitest";
import { GROUP_MIN_REVENUE, STARTER_QUESTS, type GState, type MallState } from "@coidle/shared";
import { advanceTo, applyCommand, createInitialState, type Command } from "./sim";
import { energyOf, setEnergySalt } from "./sim/deep/energy";
import { MONO, STRATEGIES, avg } from "./bots/energysweep";

// 電力深度事業（第一期）整合：開辦 → 動作 → 逐日結算走事業自己的錢包、決定性、舊事業不受影響。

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
const vOf = (s: MallState): GState => (s.ventures as Record<string, GState>).energy!;
const act = (s: MallState, action: string, args: Record<string, unknown>): MallState => apply(s, { type: "ventureAct", kind: "energy", action, args });

const opened = (): MallState => {
  setEnergySalt(12345);
  const g = apply(mk(), { type: "foundGroup", name: "測試集團" });
  return apply(apply(g, { type: "foundVenture", kind: "energy" }), { type: "groupTransfer", from: "mall", to: "energy", amount: 3_000_000_000 });
};

describe("電力深度事業（第一期）", () => {
  it("開辦時建立深度狀態（v.deep.energy），動作登記在 DEEP", () => {
    const s = opened();
    const e = energyOf(vOf(s))!;
    expect(e.v).toBe(1);
    expect(e.sites).toEqual([]);
    expect(fails(s, { type: "ventureAct", kind: "energy", action: "nope" })).toMatch(/沒有這個動作/);
  });

  it("選址、蓋機組：錢走事業自己的現金，不動商場現金", () => {
    const s0 = opened();
    const mall0 = s0.funds;
    const cash0 = vOf(s0).cash!;
    let s = act(s0, "siteApply", { pool: "s_koga" });
    s = act(s, "unitBuild", { site: "s_koga", type: "solar", n: 4 });
    expect(s.funds).toBe(mall0);
    expect(vOf(s).cash!).toBeLessThan(cash0);
    expect(fails(s, { type: "ventureAct", kind: "energy", action: "unitBuild", args: { site: "s_koga", type: "solar", n: 99 } })).toMatch(/數量/);
  });

  it("折舊算費用與稅、但不動事業現金（noncash）；舊資產被鎖", () => {
    let s = opened();
    s = act(s, "siteApply", { pool: "s_kitashio" });
    s = act(s, "unitBuild", { site: "s_kitashio", type: "solar", n: 4 });
    expect(fails(s, { type: "ventureOps", kind: "energy", assets: { solar: 2 } })).toMatch(/專屬畫面/);
    const t = advanceTo(structuredClone(s), s.tick + 30 * DAY);
    const last = vOf(t).last!;
    expect(last.noncash).toBeGreaterThan(0);
    expect(last.cost).toBeGreaterThanOrEqual(last.noncash!);
    const e = energyOf(vOf(t))!;
    // 現金成本 = cost − 折舊
    expect(last.cost - last.noncash!).toBeCloseTo(Math.round(e.last!.cashCost), -1);
  });

  it("逐日結算：工程完成後開始賣電，營收進事業現金，每天有日報與 24 小時明細", () => {
    let s = opened();
    s = act(s, "siteApply", { pool: "s_kitashio" });
    s = act(s, "unitBuild", { site: "s_kitashio", type: "solar", n: 4 });
    const t = advanceTo(structuredClone(s), s.tick + 30 * DAY);
    const e = energyOf(vOf(t))!;
    expect(e.sites[0]!.units.length).toBe(1);
    expect(e.last!.hours.length).toBe(24);
    expect(e.stats.genKWh).toBeGreaterThan(0);
    expect(vOf(t).last!.revenue).toBeGreaterThan(0);
    expect(vOf(t).last!.m.gen).toBeGreaterThan(0);
  });

  it("決定性：同樣的操作與天數，結果逐位元相同；分段推進與一次推進相同", () => {
    let s = opened();
    s = act(s, "siteApply", { pool: "s_kitashio" });
    s = act(s, "unitBuild", { site: "s_kitashio", type: "solar", n: 4 });
    const a = advanceTo(structuredClone(s), s.tick + 40 * DAY);
    const b = advanceTo(advanceTo(structuredClone(s), s.tick + 17 * DAY), s.tick + 40 * DAY);
    expect(JSON.stringify(vOf(a).deep)).toBe(JSON.stringify(vOf(b).deep));
    expect(vOf(a).cash).toBe(vOf(b).cash);
  });

  it("沒有深度狀態的舊電力事業照舊運轉（熱更新）", () => {
    const s = opened();
    const legacy = structuredClone(s);
    delete vOf(legacy).deep;
    expect(() => advanceTo(legacy, legacy.tick + 3 * DAY)).not.toThrow();
    expect(fails(legacy, { type: "ventureAct", kind: "energy", action: "siteApply", args: { pool: "s_koga" } })).toMatch(/舊事業/);
  });

  it("賣電制度：FIT 與市場；賣出機組只退一部分", () => {
    let s = opened();
    s = act(s, "siteApply", { pool: "s_kitashio" });
    s = act(s, "unitBuild", { site: "s_kitashio", type: "solar", n: 2 });
    s = act(s, "setRoute", { site: "s_kitashio", route: "fit" });
    expect(energyOf(vOf(s))!.sites[0]!.route).toBe("fit");
    expect(fails(s, { type: "ventureAct", kind: "energy", action: "setRoute", args: { site: "s_kitashio", route: "bogus" } })).toMatch(/沒有這種/);
    const t = advanceTo(structuredClone(s), s.tick + 20 * DAY);
    const cash = vOf(t).cash!;
    const u = act(t, "unitSell", { site: "s_kitashio", type: "solar", n: 1 });
    expect(vOf(u).cash!).toBeGreaterThan(cash);
  });
});

describe("電力平衡（機器人掃描，第一期不變量 3、6）", () => {
  it("各電源報酬接近（含事業收入係數；日淨利 ÷ 資本支出在 0.10%–0.26% 之間），回收天數 390–900 天", () => {
    for (const c of MONO) {
      const r = avg(c, 2, 540);
      expect(r.roi, c.label).toBeGreaterThan(0.001);
      expect(r.roi, c.label).toBeLessThan(0.0026);
      expect(r.payback, c.label).toBeGreaterThan(390);
      expect(r.payback, c.label).toBeLessThan(900);
    }
  });
  it("放置不是最優：不升級併網、不調度的日淨利 ≤ 認真經營的 70%", () => {
    const by = (prefix: string) => avg(STRATEGIES.find((c) => c.label.startsWith(prefix))!, 2, 540);
    const idle = by("idle: solar");
    const diligent = by("diligent: +battery×2 arb");
    expect(idle.net).toBeLessThanOrEqual(diligent.net * 0.7);
    // 蓄電調度有用，但不是無腦必買：每單位資本的報酬沒有比不裝蓄電高出 20% 以上
    const plain = by("diligent: solar×8 koga tier1 firm");
    expect(diligent.roi).toBeLessThan(plain.roi * 1.2);
    expect(by("idle battery").net).toBeLessThan(diligent.net);
  });
});
