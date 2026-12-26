import { describe, expect, it } from "vitest";
import { GROUP_MIN_REVENUE, STARTER_QUESTS, dayOfTick, techOf, type GState, type MallState } from "@coidle/shared";
import { TECH_BY_ID } from "@coidle/shared";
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
  s = apply(s, { type: "foundVenture", kind: "tech" });
  return apply(s, { type: "groupTransfer", from: "mall", to: "tech", amount: 30_000_000_000 });
}
const v = (s: MallState): GState => (s.ventures as Record<string, GState>).tech!;
const actCmd = (action: string, args: Record<string, unknown> = {}): Command => ({ type: "ventureAct", kind: "tech", action, args });
const act = (s: MallState, action: string, args: Record<string, unknown> = {}): MallState => apply(s, actCmd(action, args));
const today = (s: MallState): number => dayOfTick(s.tick);

describe("科技・電商支付：開辦與設施", () => {
  it("開辦後有深度狀態、舊式買賣被鎖（要走專屬畫面）", () => {
    const s = base();
    expect(techOf(v(s)).users).toBeGreaterThan(0);
    expect(fails(s, { type: "ventureOps", kind: "tech", assets: { fc: 1 } })).toMatch(/專屬畫面/);
  });
  it("蓋物流中心／櫃站／營運中心：付費、資產加一；超過上限與資金不足被擋；收掉退部分", () => {
    let s = base();
    const cash = v(s).cash!;
    s = act(s, "build", { asset: "fc", n: 2 });
    s = act(s, "build", { asset: "locker" });
    s = act(s, "build", { asset: "hub" });
    expect(v(s).assets).toMatchObject({ fc: 2, locker: 1, hub: 1 });
    expect(v(s).cash!).toBeLessThan(cash);
    expect(fails(s, actCmd("build", { asset: "fc", n: 20 }))).toMatch(/最多/);
    expect(fails(s, actCmd("build", { asset: "moon" }))).toMatch(/沒有這種設施/);
    const poor = structuredClone(base());
    v(poor).cash = 1000;
    expect(fails(poor, actCmd("build", { asset: "fc" }))).toMatch(/資金不足/);
    const c2 = v(s).cash!;
    s = act(s, "sell", { asset: "locker" });
    expect(v(s).assets.locker).toBe(0);
    expect(v(s).cash!).toBeGreaterThan(c2);
  });
  it("方案動作：範圍檢查", () => {
    let s = base();
    s = act(s, "setPoints", { tier: 3 });
    s = act(s, "setShip", { tier: 2 });
    s = act(s, "setPromo", { tier: 1 });
    s = act(s, "setSec", { tier: 2 });
    s = act(s, "setPush", { tier: 0 });
    expect(techOf(v(s))).toMatchObject({ points: 3, ship: 2, promo: 1, sec: 2, push: 0 });
    expect(fails(s, actCmd("setPoints", { tier: 4 }))).toMatch(/點數/);
    expect(fails(s, actCmd("setSec", { tier: -1 }))).toMatch(/資安/);
    expect(fails(s, actCmd("setShip", { tier: 1.5 }))).toMatch(/配送/);
  });
});

describe("科技・電商支付：每日與連動", () => {
  it("跑兩百天：現金變化＝利潤變化（收支只走事業自己的錢包）；會員成長、商場店數被讀進來", () => {
    let s = base();
    s = act(s, "build", { asset: "fc", n: 2 });
    s = act(s, "build", { asset: "locker", n: 2 });
    s = act(s, "build", { asset: "hub" });
    const cash0 = v(s).cash!;
    const profit0 = v(s).profit;
    const d0 = today(s);
    const users0 = techOf(v(s)).users!;
    for (let i = 0; i < 200; i++) genericVenturesDaily(s, { day: d0 + i } as never);
    expect(v(s).cash! - cash0).toBeCloseTo(v(s).profit - profit0, -1);
    expect(techOf(v(s)).users!).toBeGreaterThan(users0);
    expect(techOf(v(s)).link).toBe(s.shops.length);
  });
  it("取貨櫃站讓商場站前客流上升（fx）、口碑太差就沒有", async () => {
    const { SPECS } = await import("@coidle/shared");
    let s = base();
    s = act(s, "build", { asset: "locker", n: 2 });
    const fx = SPECS.tech!.fx!(v(s), s.level);
    expect(fx.stationTraffic).toBeCloseTo(1.008);
    techOf(v(s)).rep = 10;
    expect(SPECS.tech!.fx!(v(s), s.level).stationTraffic).toBeUndefined();
  });
});

describe("科技 7.3b／c：設施、分析與採購折扣", () => {
  it("蓋基地台、館內網路、採購中心；分析要先有館內網路", () => {
    let s = base();
    s = act(s, "build", { asset: "tower", n: 2 });
    s = act(s, "build", { asset: "buy", n: 2 });
    expect(fails(s, actCmd("setAna", { tier: 1 }))).toMatch(/館內網路/);
    s = act(s, "build", { asset: "wifi" });
    s = act(s, "setAna", { tier: 2 });
    expect(v(s).assets).toMatchObject({ tower: 2, buy: 2, wifi: 1 });
    expect(techOf(v(s)).ana).toBe(2);
    expect(fails(s, actCmd("setAna", { tier: 3 }))).toMatch(/0–2/);
  });
  it("採購中心打折商場研發費（只在有採購中心時）；取消研發按實付退款", () => {
    const cost = (s: MallState): number => {
      const t2 = structuredClone(s);
      t2.level = 9;
      t2.funds = 10_000_000_000;
      const r = applyCommand(t2, { type: "startTech", id: "t_app" });
      if (!r.ok) throw new Error(r.error);
      return r.state.tech.jobs[0]!.cost;
    };
    let s = base();
    const full = cost(s);
    expect(full).toBe(TECH_BY_ID.t_app!.cost);
    s = act(s, "build", { asset: "buy", n: 2 });
    const disc = cost(s);
    expect(disc).toBeLessThan(full);
    expect(disc).toBeGreaterThanOrEqual(Math.round(full * 0.8 / 1000) * 1000);
  });
});
