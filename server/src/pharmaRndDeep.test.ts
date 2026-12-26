import { describe, expect, it } from "vitest";
import { GROUP_MIN_REVENUE, RND, STARTER_QUESTS, TOPIC_BY_ID, dayOfTick, pharmaOf, phaseCost, rndOf, type GState, type MallState } from "@coidle/shared";
import { applyCommand, createInitialState, type Command } from "./sim";
import { placeOrder } from "./sim/step";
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
  s = apply(s, { type: "foundVenture", kind: "pharma" });
  return apply(s, { type: "groupTransfer", from: "mall", to: "pharma", amount: 30_000_000_000 });
}
const v = (s: MallState): GState => (s.ventures as Record<string, GState>).pharma!;
const actCmd = (action: string, args: Record<string, unknown> = {}): Command => ({ type: "ventureAct", kind: "pharma", action, args });
const act = (s: MallState, action: string, args: Record<string, unknown> = {}): MallState => apply(s, actCmd(action, args));
const today = (s: MallState): number => dayOfTick(s.tick);

describe("藥妝・醫療 7.2b：立項與關卡", () => {
  it("要先蓋研究所；立項只能選候選名單裡的題目；付一期成本；同一題不能重複", () => {
    let s = base();
    const offers = pharmaOf(v(s)).offers!;
    expect(offers.length).toBe(RND.offerCount);
    expect(fails(s, actCmd("startProject", { topic: offers[0] }))).toMatch(/研究所/);
    s = act(s, "build", { asset: "lab" });
    expect(v(s).assets.lab).toBe(1);
    const notOffered = Object.keys(TOPIC_BY_ID).find((id) => !offers.includes(id))!;
    expect(fails(s, actCmd("startProject", { topic: notOffered }))).toMatch(/候選/);
    const cash = v(s).cash!;
    const t = TOPIC_BY_ID[offers[0]!]!;
    s = act(s, "startProject", { topic: t.id });
    expect(cash - v(s).cash!).toBe(phaseCost(t, 1, false, 0));
    expect(rndOf(pharmaOf(v(s))).projects).toHaveLength(1);
    expect(pharmaOf(v(s)).offers).not.toContain(t.id);
    expect(fails(s, actCmd("startProject", { topic: offers[1] }))).toMatch(/忙/);
  });
  it("商場有診所／牙科：二、三期成本打折（治験協力）；關卡可繼續、加碼、放棄；放棄不退費", () => {
    let s = base();
    s = act(s, "build", { asset: "lab" });
    const clinicShop = structuredClone(s.shops[0]!);
    clinicShop.category = "clinic" as never;
    clinicShop.id = "c1";
    s.shops.push(clinicShop);
    genericVenturesDaily(s, { day: today(s) } as never);
    expect(pharmaOf(v(s)).clinical).toBe(1);
    const offers = pharmaOf(v(s)).offers!;
    const id = offers.find((o) => TOPIC_BY_ID[o]!.kind === "drug")!;
    s = act(s, "startProject", { topic: id });
    const p = rndOf(pharmaOf(v(s))).projects[0]!;
    expect(fails(s, actCmd("gate", { id: p.id }))).toMatch(/等你決定/);
    p.state = "gate";
    p.phase = 2;
    const cash = v(s).cash!;
    s = act(s, "gate", { id: p.id, boost: true });
    const t = TOPIC_BY_ID[id]!;
    expect(cash - v(s).cash!).toBe(phaseCost(t, 2, true, 1));
    const p2 = rndOf(pharmaOf(v(s))).projects[0]!;
    expect(p2.state).toBe("run");
    expect(p2.boosted).toBe(true);
    const cash2 = v(s).cash!;
    s = act(s, "abandon", { id: p.id });
    expect(rndOf(pharmaOf(v(s))).projects).toHaveLength(0);
    expect(rndOf(pharmaOf(v(s))).failed).toBe(1);
    expect(v(s).cash).toBe(cash2);
  });
  it("品管與供貨方案：範圍檢查", () => {
    let s = base();
    s = act(s, "setQc", { tier: 2 });
    expect(pharmaOf(v(s)).qc).toBe(2);
    expect(fails(s, actCmd("setQc", { tier: 3 }))).toMatch(/品管/);
    s = act(s, "setSupply", { tier: 1 });
    expect(pharmaOf(v(s)).supply).toBe(1);
    expect(fails(s, actCmd("setSupply", { tier: 9 }))).toMatch(/方案/);
  });
});

describe("藥妝・醫療 7.2b：每日、資金守恆、自家供貨", () => {
  it("有研發在跑跑一年：現金變化＝營收−成本−（研發付款）；研究所日費入帳", () => {
    let s = base();
    s = act(s, "build", { asset: "lab", n: 2 });
    s = act(s, "build", { asset: "store", n: 2 });
    const d = pharmaOf(v(s));
    for (const id of d.offers!.slice(0, 2)) s = act(s, "startProject", { topic: id });
    const cash0 = v(s).cash!;
    const profit0 = v(s).profit;
    const d0 = today(s);
    for (let i = 0; i < 200; i++) {
      genericVenturesDaily(s, { day: d0 + i } as never);
      void 0;
    }
    // 現金變化＝利潤變化（營收、成本、事件費用都記在 profit；每日全部走事業自己的錢包）
    expect(v(s).cash! - cash0).toBeCloseTo(v(s).profit - profit0, -1);
  });
  it("自家供貨：商場藥妝店進貨變便宜，節省的金額記在事業上、事業負擔 70% 並結算清零", () => {
    const mk = () => {
      let s = base();
      s = act(s, "build", { asset: "store", n: 1 });
      const shop = structuredClone(s.shops[0]!);
      shop.category = "drugstore" as never;
      shop.id = "dg";
      s.shops.push(shop);
      s.funds = 10_000_000_000;
      return { s, shop };
    };
    const off = mk();
    const f0 = off.s.funds;
    expect(placeOrder(off.s, off.shop, 100)).toBe(true);
    const normal = f0 - off.s.funds;
    const on = mk();
    const d = pharmaOf(v(on.s));
    d.supply = 2;
    d.rnd = { seq: 0, failed: 0, sunk: 0, projects: [], products: [{ id: "R1", topic: "ecg", since: 0, patentEnd: 99999, cum: 0, recalls: 0, seed: 1 }, { id: "R2", topic: "washer", since: 0, patentEnd: 99999, cum: 0, recalls: 0, seed: 2 }] };
    const f1 = on.s.funds;
    expect(placeOrder(on.s, on.shop, 100)).toBe(true);
    const cheaper = f1 - on.s.funds;
    expect(cheaper).toBeLessThan(normal);
    expect(cheaper).toBeGreaterThan(normal * 0.9);
    const saved = d.supplySaved!;
    expect(saved).toBeCloseTo(normal - cheaper, 0);
    // 隔天結算：事業成本含 70% 負擔，累計清零
    const cash = v(on.s).cash!;
    genericVenturesDaily(on.s, { day: today(on.s) } as never);
    expect(d.supplySaved).toBe(0);
    const day = v(on.s).last!;
    expect(day.cost).toBeGreaterThan(saved * RND.supplyBear - 1);
    void cash;
  });
});
