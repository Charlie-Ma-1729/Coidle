import { describe, expect, it } from "vitest";
import { GROUP_MIN_REVENUE, PH, STARTER_QUESTS, dayOfTick, pharmaOf, type GState, type MallState } from "@coidle/shared";
import { applyCommand, createInitialState, type Command } from "./sim";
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
function base(level = 9): MallState {
  let s = createInitialState(7, START, 0);
  s.flags["feature:instant_build"] = true; // 這裡不驗工期（見 orders.test.ts）
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  s.level = level;
  s.funds = 100_000_000_000;
  s.totalRevenue = GROUP_MIN_REVENUE + 1;
  s = apply(s, { type: "foundGroup", name: "測試集團" });
  s = apply(s, { type: "foundVenture", kind: "pharma" });
  return apply(s, { type: "groupTransfer", from: "mall", to: "pharma", amount: 30_000_000_000 });
}
const v = (s: MallState): GState => (s.ventures as Record<string, GState>).pharma!;
const actCmd = (action: string, args: Record<string, unknown> = {}): Command => ({ type: "ventureAct", kind: "pharma", action, args });
const act = (s: MallState, action: string, args: Record<string, unknown> = {}): MallState => apply(s, actCmd(action, args));
const today = (s: MallState): number => dayOfTick(s.tick);

describe("藥妝・醫療：開辦與設施", () => {
  it("開辦後有深度狀態、舊式買賣被鎖（要走專屬畫面）", () => {
    const s = base();
    expect(pharmaOf(v(s)).lic?.state).toBe("none");
    expect(fails(s, { type: "ventureOps", kind: "pharma", assets: { store: 1 } })).toMatch(/專屬畫面/);
  });
  it("開藥妝店：付費、資產加一；超過上限與資金不足被擋", () => {
    let s = base();
    const cash = v(s).cash!;
    s = act(s, "build", { asset: "store", n: 2 });
    expect(v(s).assets.store).toBe(2);
    expect(v(s).cash!).toBeLessThan(cash);
    s = act(s, "build", { asset: "store", n: 10 });
    expect(fails(s, actCmd("build", { asset: "store", n: 10 }))).toMatch(/最多/);
    const poor = structuredClone(base());
    v(poor).cash = 1000;
    expect(fails(poor, actCmd("build", { asset: "store" }))).toMatch(/資金不足/);
    expect(fails(s, actCmd("build", { asset: "moon" }))).toMatch(/沒有這種設施/);
  });
  it("診所要先通過開設申報：申請 → 審查 14 天 → 核發 → 才能開；重複申請被擋", () => {
    let s = base();
    expect(fails(s, actCmd("build", { asset: "clinic" }))).toMatch(/開設申報/);
    s = act(s, "applyClinic");
    expect(pharmaOf(v(s)).lic?.state).toBe("pending");
    expect(fails(s, actCmd("applyClinic"))).toMatch(/審查中/);
    expect(fails(s, actCmd("build", { asset: "clinic" }))).toMatch(/開設申報/);
    const d0 = today(s);
    for (let i = 0; i < PH.licenseDays + 1; i++) genericVenturesDaily(s, { day: d0 + i } as never);
    expect(pharmaOf(v(s)).lic?.state).toBe("ok");
    s = act(s, "build", { asset: "clinic" });
    expect(v(s).assets.clinic).toBe(1);
    expect(fails(s, actCmd("applyClinic"))).toMatch(/通過/);
  });
  it("備貨天數與醫師與會員點數：範圍檢查", () => {
    let s = base();
    s = act(s, "setCover", { cat: "cold", days: 6 });
    expect(pharmaOf(v(s)).cover!.cold).toBe(6);
    expect(fails(s, actCmd("setCover", { cat: "cold", days: 99 }))).toMatch(/備貨天數/);
    expect(fails(s, actCmd("setCover", { cat: "xx", days: 2 }))).toMatch(/品類/);
    expect(fails(s, actCmd("hireDoctor"))).toMatch(/診所/);
    s = act(s, "setLoyalty", { tier: 2 });
    expect(pharmaOf(v(s)).loyalty).toBe(2);
    expect(fails(s, actCmd("setLoyalty", { tier: 5 }))).toMatch(/方案/);
  });
});

describe("藥妝・醫療：每日結算與資金守恆", () => {
  it("有店跑一年：現金變化＝營收−成本（不憑空生錢），日報營收進商場統計", () => {
    let s = base();
    s = act(s, "build", { asset: "store", n: 2 });
    const cash0 = v(s).cash!;
    const rev0 = s.totalRevenue;
    let profit = 0;
    const d0 = today(s);
    for (let i = 0; i < 60; i++) {
      genericVenturesDaily(s, { day: d0 + i } as never);
      profit += v(s).last!.revenue - v(s).last!.cost;
    }
    expect(profit).toBeGreaterThan(0);
    expect(v(s).cash! - cash0).toBeCloseTo(profit, -1);
    expect(s.totalRevenue - rev0).toBeGreaterThan(0);
    expect(pharmaOf(v(s)).sig!.length).toBeGreaterThan(0);
  });
  it("沒有位置：氣候區為空；有位置時記下氣候區（花粉與流感各自發生）", () => {
    const s = base();
    genericVenturesDaily(s, { day: today(s) } as never);
    expect(pharmaOf(v(s)).zone).toBeUndefined();
    s.site = { station: "hakata", since: 0 } as never;
    genericVenturesDaily(s, { day: today(s) + 1 } as never);
    expect(pharmaOf(v(s)).zone).toBe("ky");
  });
});
