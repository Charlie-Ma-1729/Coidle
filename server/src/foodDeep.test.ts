import { describe, expect, it } from "vitest";
import { GROUP_MIN_REVENUE, STARTER_QUESTS, STATIONS, foodOf, type Dish, type GState, type MallState } from "@coidle/shared";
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
const dish = (id: string, over: Partial<Dish> = {}): Dish =>
  ({ id, name: `作品${id}`, icon: "🍜", group: "food", recipeId: null, signature: true, quality: 75, appeal: {}, tags: [], desc: "", madeTick: 0, madeAt: "", picks: {}, novelty: 100, listedCount: 0, version: 0, ...over }) as Dish;
function base(): MallState {
  let s = createInitialState(7, START, 0);
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  s.level = 9;
  s.funds = 100_000_000_000;
  s.totalRevenue = GROUP_MIN_REVENUE + 1;
  s.workshop.dishes.push(dish("a"), dish("b"), dish("c"), dish("d"), dish("x", { group: "retail" }));
  s = apply(s, { type: "foundGroup", name: "測試集團" });
  s = apply(s, { type: "foundVenture", kind: "food" });
  return apply(s, { type: "groupTransfer", from: "mall", to: "food", amount: 30_000_000_000 });
}
const v = (s: MallState): GState => (s.ventures as Record<string, GState>).food!;
const actCmd = (action: string, args: Record<string, unknown> = {}): Command => ({ type: "ventureAct", kind: "food", action, args });
const act = (s: MallState, action: string, args: Record<string, unknown> = {}): MallState => apply(s, actCmd(action, args));

describe("外食・食品：設施、品牌與分店", () => {
  it("開辦後有深度狀態、舊式買賣被鎖；蓋工廠與櫃位付費、上限與資金檢查", () => {
    let s = base();
    expect(foodOf(v(s)).brands).toEqual([]);
    expect(fails(s, { type: "ventureOps", kind: "food", assets: { plant: 1 } })).toMatch(/專屬畫面/);
    const cash = v(s).cash!;
    s = act(s, "build", { asset: "plant", n: 2 });
    s = act(s, "build", { asset: "shelf" });
    expect(v(s).assets).toMatchObject({ plant: 2, shelf: 1 });
    expect(v(s).cash!).toBeLessThan(cash);
    expect(fails(s, actCmd("build", { asset: "plant", n: 20 }))).toMatch(/最多/);
    expect(fails(s, actCmd("build", { asset: "outlet" }))).toMatch(/開分店/);
    const c2 = v(s).cash!;
    s = act(s, "sell", { asset: "shelf" });
    expect(v(s).cash!).toBeGreaterThan(c2);
  });
  it("品牌：只能從食譜本的餐飲作品；最多 3 個；不能重複；停掉後釋出名額", () => {
    let s = base();
    expect(fails(s, actCmd("launchBrand", { dish: "nope" }))).toMatch(/找不到/);
    expect(fails(s, actCmd("launchBrand", { dish: "x" }))).toMatch(/餐飲/);
    s = act(s, "launchBrand", { dish: "a" });
    expect(fails(s, actCmd("launchBrand", { dish: "a" }))).toMatch(/已經是/);
    s = act(s, "launchBrand", { dish: "b" });
    s = act(s, "launchBrand", { dish: "c" });
    expect(fails(s, actCmd("launchBrand", { dish: "d" }))).toMatch(/最多/);
    s = act(s, "retireBrand", { dish: "b" });
    s = act(s, "launchBrand", { dish: "d" });
    expect(foodOf(v(s)).brands!.map((b) => b.dish)).toEqual(["a", "c", "d"]);
  });
  it("稀有度恢復：要工坊再精進（作品 version 增加）才補得回；補一次只算一次", () => {
    let s = base();
    s = act(s, "launchBrand", { dish: "a" });
    s = act(s, "build", { asset: "plant", n: 3 });
    s = act(s, "build", { asset: "shelf", n: 3 });
    for (let i = 0; i < 40; i++) genericVenturesDaily(s, { day: 20000 + i } as never);
    const low = foodOf(v(s)).brands![0]!.rarity;
    expect(fails(s, actCmd("restoreBrand", { dish: "a" }))).toMatch(/精進/);
    s.workshop.dishes.find((d) => d.id === "a")!.version = 1;
    s = act(s, "restoreBrand", { dish: "a" });
    expect(foodOf(v(s)).brands![0]!.rarity).toBeGreaterThan(low + 15);
    expect(fails(s, actCmd("restoreBrand", { dish: "a" }))).toMatch(/精進/);
  });
  it("工坊改良題目：保存改良讓稀有度掉得慢；限定改良在補稀有度時多補 10 點", () => {
    const run = (imp: { shelf?: number; limited?: number }) => {
      let s = base();
      s = act(s, "launchBrand", { dish: "a" });
      s.workshop.dishes.find((d) => d.id === "a")!.imp = imp;
      foodOf(v(s)).brands![0]!.imp = { shelf: imp.shelf ?? 0 };
      s = act(s, "build", { asset: "plant", n: 3 });
      s = act(s, "build", { asset: "shelf", n: 3 });
      for (let i = 0; i < 40; i++) genericVenturesDaily(s, { day: 20000 + i } as never);
      const low = foodOf(v(s)).brands![0]!.rarity;
      s.workshop.dishes.find((d) => d.id === "a")!.version = 1;
      s = act(s, "restoreBrand", { dish: "a" });
      return { low, after: foodOf(v(s)).brands![0]!.rarity };
    };
    const plain = run({});
    const shelf = run({ shelf: 2 });
    const ltd = run({ limited: 1 });
    expect(shelf.low).toBeGreaterThan(plain.low);
    expect(ltd.after - ltd.low).toBeCloseTo(plain.after - plain.low + 10, 0);
  });
  it("外食分店：要有品牌、每站 1 間、上限 12、單價依站分級、關閉退部分", () => {
    let s = base();
    expect(fails(s, actCmd("openOutlet", { station: "tokyo" }))).toMatch(/品牌/);
    s = act(s, "launchBrand", { dish: "a" });
    expect(fails(s, actCmd("openOutlet", { station: "nowhere" }))).toMatch(/車站/);
    const c0 = v(s).cash!;
    s = act(s, "openOutlet", { station: "tokyo" });
    const xlCost = c0 - v(s).cash!;
    expect(fails(s, actCmd("openOutlet", { station: "tokyo" }))).toMatch(/每站/);
    const small = STATIONS.find((st) => st.tier === "s")!;
    const c1 = v(s).cash!;
    s = act(s, "openOutlet", { station: small.id });
    expect(c1 - v(s).cash!).toBeLessThan(xlCost);
    expect(v(s).assets.outlet).toBe(2);
    const others = STATIONS.filter((st) => st.id !== "tokyo" && st.id !== small.id).slice(0, 10);
    for (const st of others) s = act(s, "openOutlet", { station: st.id });
    expect(foodOf(v(s)).outlets).toHaveLength(12);
    const free = STATIONS.find((st) => !foodOf(v(s)).outlets!.some((o) => o.st === st.id))!;
    expect(fails(s, actCmd("openOutlet", { station: free.id }))).toMatch(/最多/);
    const c2 = v(s).cash!;
    s = act(s, "closeOutlet", { station: "tokyo" });
    expect(v(s).cash!).toBeGreaterThan(c2);
    expect(foodOf(v(s)).outlets).toHaveLength(11);
  });
  it("方案動作範圍檢查", () => {
    let s = base();
    s = act(s, "setRun", { tier: 2 });
    s = act(s, "setQa", { tier: 2 });
    s = act(s, "setMkt", { tier: 1 });
    expect(foodOf(v(s))).toMatchObject({ run: 2, qa: 2, mkt: 1 });
    expect(fails(s, actCmd("setRun", { tier: 3 }))).toMatch(/0–2/);
    expect(fails(s, actCmd("setQa", { tier: 1.5 }))).toMatch(/品管/);
  });
});

describe("外食・食品：外部通路合約", () => {
  it("簽約條件（知名度、稀有度、冷鏈）、簽約金、上限、解約賠款；錢只走事業錢包", () => {
    let s = base();
    expect(fails(s, actCmd("signContract", { chain: "cvs" }))).toMatch(/品牌/);
    s = act(s, "launchBrand", { dish: "a" });
    expect(fails(s, actCmd("signContract", { chain: "cvs" }))).toMatch(/工廠/);
    s = act(s, "build", { asset: "plant", n: 2 });
    expect(fails(s, actCmd("signContract", { chain: "cvs" }))).toMatch(/知名度/);
    foodOf(v(s)).aw = 90;
    expect(fails(s, actCmd("signContract", { chain: "ec" }))).toMatch(/冷鏈/);
    expect(fails(s, actCmd("signContract", { chain: "nope" }))).toMatch(/沒有這種通路/);
    const c0 = v(s).cash!;
    s = act(s, "signContract", { chain: "cvs" });
    expect(c0 - v(s).cash!).toBeGreaterThan(0);
    expect(fails(s, actCmd("signContract", { chain: "cvs" }))).toMatch(/已經簽約/);
    foodOf(v(s)).brands![0]!.rarity = 90;
    s = act(s, "signContract", { chain: "export" });
    foodOf(v(s)).aw = 90;
    expect(foodOf(v(s)).contracts).toHaveLength(2);
    expect(fails(s, actCmd("signContract", { chain: "ec" }))).toMatch(/最多|冷鏈/);
    const c1 = v(s).cash!;
    s = act(s, "cancelContract", { chain: "cvs" });
    expect(v(s).cash!).toBeLessThan(c1);
    expect(foodOf(v(s)).contracts).toHaveLength(1);
  });
});

describe("外食・食品：每日", () => {
  it("跑 120 天：現金變化＝利潤變化（收支只走事業自己的錢包）；有產量", () => {
    let s = base();
    s = act(s, "launchBrand", { dish: "a" });
    s = act(s, "build", { asset: "plant", n: 1 });
    s = act(s, "build", { asset: "shelf", n: 2 });
    const cash0 = v(s).cash!;
    const profit0 = v(s).profit;
    for (let i = 0; i < 120; i++) genericVenturesDaily(s, { day: 20000 + i } as never);
    expect(v(s).cash! - cash0).toBeCloseTo(v(s).profit - profit0, -1);
    expect(foodOf(v(s)).produced).toBeGreaterThan(0);
  });
});
