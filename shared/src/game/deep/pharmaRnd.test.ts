import "../testDurations";
import { describe, expect, it } from "vitest";
import { vScale } from "../economy";
import { RND, TOPICS, TOPIC_BY_ID, assistOf, deviceFeeMult, healthSupplyMult, lifeMult, newProject, offersOf, phaseCost, phaseDays, phaseP, rndAdvance, rndDay, startPhase, type RndState } from "./pharmaRnd";

const D0 = 20000;
const fresh = (): RndState => ({ seq: 0, projects: [], products: [], failed: 0, sunk: 0 });

/** 把專案推進到上市（成功路徑）：種子換到成功為止，回傳專案種子 */
function launch(topic: string, salt = 1): { r: RndState; day: number } {
  for (let k = 0; k < 400; k++) {
    const r = fresh();
    const t = TOPIC_BY_ID[topic]!;
    const { project } = newProject(r, t, D0, salt + k * 7919, 0);
    let day = D0;
    for (let i = 0; i < 400 && r.projects.length; i++) {
      day += 1;
      rndAdvance(r, day);
      const p = r.projects[0];
      if (p?.state === "gate") startPhase(p, day, false, 0);
    }
    if (r.products.length) return { r, day };
    void project;
  }
  throw new Error("no success seed");
}

describe("研發管線：題目與成本", () => {
  it("題目資料完整：成功率在 0–1、成本與營收為正、藥四關器材一關、名稱不重複", () => {
    const names = new Set<string>();
    for (const t of TOPICS) {
      expect(names.has(t.name)).toBe(false);
      names.add(t.name);
      expect(t.p.length).toBe(t.kind === "device" ? 1 : 4);
      for (const p of t.p) expect(p).toBeGreaterThan(0), expect(p).toBeLessThan(1);
      expect(t.cost).toBeGreaterThan(0);
      expect(t.peak).toBeGreaterThan(0);
    }
  });
  it("階段成本加總＝總成本（乘 vScale）；加碼 +50%；商場診所牙科只折二、三期", () => {
    const t = TOPIC_BY_ID.bp_drug!;
    const sum = [1, 2, 3, 4].reduce((s, ph) => s + phaseCost(t, ph, false, 0), 0);
    expect(Math.abs(sum - vScale(t.cost))).toBeLessThanOrEqual(4);
    expect(phaseCost(t, 3, true, 0)).toBeCloseTo(phaseCost(t, 3, false, 0) * 1.5, -2);
    expect(phaseCost(t, 1, false, 5)).toBe(phaseCost(t, 1, false, 0));
    expect(phaseCost(t, 3, false, 5)).toBeLessThan(phaseCost(t, 3, false, 0));
    expect(assistOf(99)).toBe(RND.assistCap);
  });
  it("加碼：成功率 +10 個百分點（上限 95%）、工期縮短", () => {
    const t = TOPIC_BY_ID.oncology!;
    expect(phaseP(t, 2, true)).toBeCloseTo(t.p[1]! + 0.1);
    expect(phaseP(TOPIC_BY_ID.cold_syrup!, 1, true)).toBeLessThanOrEqual(RND.pCap);
    expect(phaseDays(t, 3, 777, true)).toBeLessThan(phaseDays(t, 3, 777, false));
  });
  it("立項候選：每 30 天一批、至少一個器材與一個穩健題、排除已在做或已上市的", () => {
    const a = offersOf(D0, 5, new Set());
    expect(a).toHaveLength(RND.offerCount);
    expect(a.some((t) => t.tier === "device")).toBe(true);
    expect(a.some((t) => t.tier === "safe")).toBe(true);
    expect(offersOf(D0 + 5, 5, new Set()).map((t) => t.id)).toEqual(offersOf(D0, 5, new Set()).map((t) => t.id));
    expect(offersOf(D0, 5, new Set([a[0]!.id])).some((t) => t.id === a[0]!.id)).toBe(false);
    expect(offersOf(D0, 6, new Set()).map((t) => t.id)).not.toEqual(a.map((t) => t.id));
  });
});

describe("研發管線：推進、失敗與上市", () => {
  it("成敗是決定性的（同種子同結果）；失敗＝專案消失、成本全沉沒", () => {
    let failed = 0;
    for (let k = 0; k < 60; k++) {
      const run = () => {
        const r = fresh();
        newProject(r, TOPIC_BY_ID.oncology!, D0, 100 + k, 0);
        for (let day = D0; day < D0 + 80; day++) rndAdvance(r, day);
        return r;
      };
      const a = run();
      const b = run();
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
      if (a.projects.length === 0) {
        failed++;
        expect(a.failed).toBe(1);
        expect(a.sunk).toBeGreaterThan(0);
      }
    }
    expect(failed).toBeGreaterThan(5);
  });
  it("藥通過一期後停在關卡等決策；逾時沒決策＝自動放棄（沉沒）", () => {
    for (let k = 0; k < 200; k++) {
      const r = fresh();
      newProject(r, TOPIC_BY_ID.cold_syrup!, D0, 9000 + k, 0);
      for (let day = D0; day < D0 + 40; day++) rndAdvance(r, day);
      const p = r.projects[0];
      if (p?.state === "gate") {
        expect(p.phase).toBe(2);
        for (let day = D0 + 40; day < D0 + 40 + RND.gateDays + 2; day++) rndAdvance(r, day);
        expect(r.projects).toHaveLength(0);
        expect(r.failed).toBe(1);
        return;
      }
    }
    throw new Error("no gate reached");
  });
  it("走完全程會上市：藥有專利期限，器材沒有", () => {
    const d = launch("cold_syrup");
    expect(d.r.products).toHaveLength(1);
    expect(d.r.products[0]!.patentEnd).toBeGreaterThan(d.day + RND.patentDays - 1);
    const dev = launch("ecg");
    expect(dev.r.products[0]!.patentEnd).toBeGreaterThan(90000);
  });
});

describe("上市產品：營收、專利、召回", () => {
  it("爬坡 → 專利內滿銷 → 專利後學名藥侵蝕到下限；器材過了壽命掉到 50%", () => {
    const { r } = launch("bp_drug", 3);
    const prod = r.products[0]!;
    const t = TOPIC_BY_ID.bp_drug!;
    expect(lifeMult(prod, t, prod.patentEnd)).toBe(1);
    expect(lifeMult(prod, t, prod.patentEnd + 5)).toBeLessThan(1);
    expect(lifeMult(prod, t, prod.patentEnd + 2000)).toBeCloseTo(RND.genericFloor, 2);
    const early = rndDay({ ...r, products: [{ ...prod, since: 100, cum: 0, seed: 1 }] }, 100, 1, 0, 1, 2).rev;
    const late = rndDay({ ...r, products: [{ ...prod, since: 100 - RND.ramp, cum: 0, seed: 1 }] }, 100, 1, 0, 1, 2).rev;
    expect(late).toBeGreaterThan(early * 10);
    const dev = launch("ecg").r.products[0]!;
    expect(lifeMult(dev, TOPIC_BY_ID.ecg!, dev.since + RND.deviceLife + 5000)).toBeCloseTo(0.5, 1);
  });
  it("流感題在流感高時賣得多、花粉題看花粉；召回：回收費＋賠償不超過累計營收 30%（早期只付回收費）、停售 20 天、口碑扣分", () => {
    const base = { id: "R1", topic: "cold_syrup", since: 0, patentEnd: 9999, cum: 1_000_000, recalls: 0, seed: 5 };
    const hi = rndDay({ seq: 0, projects: [], products: [{ ...base }], failed: 0, sunk: 0 }, 500, 2.4, 0, 1, 2).rev;
    const lo = rndDay({ seq: 0, projects: [], products: [{ ...base }], failed: 0, sunk: 0 }, 500, 0.6, 0, 1, 2).rev;
    expect(hi).toBeGreaterThan(lo);
    let recalled = 0;
    for (let seed = 1; seed < 40000 && recalled < 3; seed++) {
      const st: RndState = { seq: 0, projects: [], products: [{ ...base, seed, cum: 50_000_000 }], failed: 0, sunk: 0 };
      const o = rndDay(st, 500, 1, 0, 1, 0);
      if (o.recallCost > 0) {
        recalled++;
        const fee = TOPIC_BY_ID.cold_syrup!.peak * RND.recallFeeDays * 0.5;
        expect(o.recallCost).toBeLessThanOrEqual(Math.max(fee, 50_000_000 * RND.recallCap) + 1);
        expect(o.repHit).toBe(RND.recallRep);
        expect(st.products[0]!.halt).toBe(500 + RND.recallHalt);
        expect(rndDay(st, 501, 1, 0, 1, 0).rev).toBe(0);
        expect(rndDay(st, 500 + RND.recallHalt + 1, 1, 0, 1, 0).rev).toBeGreaterThan(0);
      }
    }
    expect(recalled).toBe(3);
  });
  it("品管等級降低召回機率（統計）", () => {
    const count = (qc: number) => {
      let n = 0;
      for (let seed = 1; seed < 20000; seed++) {
        const st: RndState = { seq: 0, projects: [], products: [{ id: "R", topic: "cold_syrup", since: 0, patentEnd: 9999, cum: 0, recalls: 0, seed }], failed: 0, sunk: 0 };
        if (rndDay(st, 700, 1, 0, 1, qc).recallCost > 0) n++;
      }
      return n;
    };
    expect(count(2)).toBeLessThan(count(0) * 0.6);
  });
});

describe("與商場的連動", () => {
  const deepWith = (supply: number, products: number) => ({ supply, rnd: { seq: 0, failed: 0, sunk: 0, projects: [], products: Array.from({ length: products }, (_, i) => ({ id: `R${i}`, topic: "ecg", since: 0, patentEnd: 9, cum: 0, recalls: 0, seed: i })) } });
  it("自家供貨：只對健康／美容類店、需要上市產品數、方案 1／2 折 2%／4%", () => {
    expect(healthSupplyMult(deepWith(1, 1) as never, "drugstore")).toBeCloseTo(0.98);
    expect(healthSupplyMult(deepWith(2, 2) as never, "clinic")).toBeCloseTo(0.96);
    expect(healthSupplyMult(deepWith(2, 1) as never, "clinic")).toBe(1);
    expect(healthSupplyMult(deepWith(0, 3) as never, "clinic")).toBe(1);
    expect(healthSupplyMult(deepWith(2, 3) as never, "ramen")).toBe(1);
    expect(healthSupplyMult(undefined, "clinic")).toBe(1);
  });
  it("器材讓自家診所報酬 +6%／件，最多 +18%", () => {
    expect(deviceFeeMult(undefined)).toBe(1);
    expect(deviceFeeMult(deepWith(0, 1).rnd as never)).toBeCloseTo(1.06);
    expect(deviceFeeMult(deepWith(0, 9).rnd as never)).toBeCloseTo(1 + RND.deviceFeeCap);
  });
});
