import { describe, expect, it } from "vitest";
import { FOOD, GROUP_MIN_REVENUE, STARTER_QUESTS, STATIONS, foodOf, improveCostOf, type GState, type MallState } from "@coidle/shared";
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
function base(): MallState {
  let s = createInitialState(7, START, 0);
  s.flags["feature:instant_build"] = true; // 這裡不驗工期（見 orders.test.ts）
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  s.level = 9;
  s.funds = 100_000_000_000;
  s.totalRevenue = GROUP_MIN_REVENUE + 1;
  s = apply(s, { type: "foundGroup", name: "測試集團" });
  s = apply(s, { type: "foundVenture", kind: "food" });
  return apply(s, { type: "groupTransfer", from: "mall", to: "food", amount: 30_000_000_000 });
}
const v = (s: MallState): GState => (s.ventures as Record<string, GState>).food!;
/** 直接放一個現成品牌（等同舊的工坊品牌資料） */
const addBrand = (s: MallState, id: string): void => {
  (foodOf(v(s)).brands ??= []).push({ dish: id, cat: "ramen", name: `作品${id}`, icon: "🍜", q: 75, sig: true, ver: 0, rarity: 80, made: 0, imp: {} });
};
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
  it("研發：只能做餐飲業態、不吃工坊；上限 3，研發中心每級 +1；工期到才有品牌", () => {
    let s = base();
    expect(fails(s, actCmd("developBrand", { cat: "nope", name: "甲" }))).toMatch(/餐飲/);
    expect(fails(s, actCmd("developBrand", { cat: "ramen", name: "  " }))).toMatch(/品牌名/);
    const c0 = v(s).cash!;
    s = act(s, "developBrand", { cat: "ramen", name: "甲" });
    expect(c0 - v(s).cash!).toBe(FOOD.devCost);
    expect(foodOf(v(s)).brands).toHaveLength(0);
    expect(fails(s, actCmd("developBrand", { cat: "ramen", name: "乙" }))).toMatch(/研發線/);
    const done = foodOf(v(s)).rnd![0]!.done;
    genericVenturesDaily(s, { day: done } as never);
    expect(foodOf(v(s)).brands![0]).toMatchObject({ name: "甲", cat: "ramen" });
    addBrand(s, "b");
    addBrand(s, "c");
    expect(fails(s, actCmd("developBrand", { cat: "ramen", name: "丁" }))).toMatch(/最多/);
    s = act(s, "build", { asset: "lab" });
    s = act(s, "developBrand", { cat: "ramen", name: "丁" });
    expect(fails(s, actCmd("sell", { asset: "lab" }))).toMatch(/停掉/);
    expect(fails(s, actCmd("build", { asset: "lab", n: 7 }))).toMatch(/最多/);
  });
  it("改良：稀有度補回、越改越貴、保存讓稀有度掉得慢、限定多補 10", () => {
    const go = (topic: string) => {
      let s = base();
      addBrand(s, "a");
      foodOf(v(s)).brands![0]!.rarity = 20;
      const cost0 = improveCostOf(foodOf(v(s)).brands![0]!);
      s = act(s, "improveBrand", { dish: "a", topic });
      expect(fails(s, actCmd("improveBrand", { dish: "a", topic }))).toMatch(/改良中/);
      genericVenturesDaily(s, { day: foodOf(v(s)).rnd![0]!.done } as never);
      const b = foodOf(v(s)).brands![0]!;
      expect(improveCostOf(b)).toBeGreaterThan(cost0);
      return b;
    };
    expect(go("taste").rarity).toBeCloseTo(40, 0);
    expect(go("limited").rarity).toBeCloseTo(50, 0);
    expect(go("shelf").imp!.shelf).toBe(1);
  });
  it("舊的工坊品牌保留，只能補選一次業態", () => {
    let s = base();
    addBrand(s, "a");
    delete foodOf(v(s)).brands![0]!.cat;
    s = act(s, "setBrandCat", { dish: "a", cat: "ramen" });
    expect(fails(s, actCmd("setBrandCat", { dish: "a", cat: "udon" }))).toMatch(/定了/);
  });
  it("外食分店：要有品牌、每站 1 間、上限 12、單價依站分級、關閉退部分", () => {
    let s = base();
    expect(fails(s, actCmd("openOutlet", { station: "tokyo" }))).toMatch(/品牌/);
    addBrand(s, "a");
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
    addBrand(s, "a");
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
    addBrand(s, "a");
    s = act(s, "build", { asset: "plant", n: 1 });
    s = act(s, "build", { asset: "shelf", n: 2 });
    const cash0 = v(s).cash!;
    const profit0 = v(s).profit;
    for (let i = 0; i < 120; i++) genericVenturesDaily(s, { day: 20000 + i } as never);
    expect(v(s).cash! - cash0).toBeCloseTo(v(s).profit - profit0, -1);
    expect(foodOf(v(s)).produced).toBeGreaterThan(0);
  });
});
