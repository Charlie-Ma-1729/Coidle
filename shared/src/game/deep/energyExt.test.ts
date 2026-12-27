import { ventureCapexMult } from "../economy";
import "../testDurations";
import { describe, expect, it } from "vitest";
import { vScale } from "../economy";
import { capBid, energyDaily, eventPick, gridApply, hedgeClose, hedgeOpen, initEnergyDeep, localDeal, maintDo, researchStart, setDispatch, siteApply, unitBuild, type EnergyEnv } from "./energyCore";
import { ACHIEVEMENTS, DAILY_GOALS, EVENTS, TECHS, capClear, dispatchableKw, localOf, wearOf } from "./energyExt";
import type { EnergyDeep } from "./energyTypes";

const START = Math.floor(Date.UTC(2027, 3, 1) / 86_400_000);
const mk = (salt = 9, seed = 1) => {
  let cash = 1e10;
  const env: EnergyEnv = { seed, salt, cash: () => cash, pay: (n) => void (cash -= n), credit: (n) => void (cash += n) };
  return { env, cashNow: () => cash };
};
const plant = (rank: number, noEvents = true): { e: EnergyDeep; env: EnergyEnv; cashNow: () => number } => {
  const m = mk();
  const e = { ...initEnergyDeep(), rank, noEvents };
  expect(siteApply(e, m.env, { pool: "s_koga" }, START)).toBeNull();
  expect(unitBuild(e, m.env, { site: "s_koga", type: "solar", n: 6 }, START)).toBeNull();
  for (let d = START; d < START + 20; d++) energyDaily(e, m.env, d);
  return { e, ...m };
};
const run = (x: { e: EnergyDeep; env: EnergyEnv }, from: number, days: number): number => {
  for (let d = from; d < from + days; d++) energyDaily(x.e, x.env, d);
  return from + days;
};

describe("電力：研發", () => {
  it("要有前置與資格；一次一項；完成後出力提高、研發點折抵", () => {
    const x = plant(3);
    const t = START + 20;
    expect(researchStart(x.e, x.env, { id: "r_bifacial" }, t)).toMatch(/先完成/);
    expect(researchStart(x.e, x.env, { id: "r_reinject" }, t)).toMatch(/rank 5/);
    expect(researchStart(x.e, x.env, { id: "r_pv_eff" }, t)).toBeNull();
    expect(researchStart(x.e, x.env, { id: "r_scada" }, t)).toMatch(/只能研發一項/);
    const end = run(x, t, TECHS.find((q) => q.id === "r_pv_eff")!.days + 2);
    expect(x.e.tech!.done).toContain("r_pv_eff");
    expect(x.e.tech!.cur).toBeUndefined();
    x.e.tech!.rp = 10.5;
    const c0 = x.cashNow();
    expect(researchStart(x.e, x.env, { id: "r_scada" }, end)).toBeNull();
    expect(c0 - x.cashNow()).toBeLessThan(vScale(7_000_000));
    expect(x.e.tech!.rp).toBeLessThan(10);
  });
  it("研發加成有上限（太陽能 ≤ +18%）", () => {
    const x = plant(3);
    const t = START + 20;
    const a = (() => {
      x.e.tech = { done: ["r_pv_eff", "r_bifacial"], rp: 0 };
      return energyDaily(x.e, x.env, t).genTotal;
    })();
    x.e.sites[0]!.wear = 0;
    x.e.tech = { done: [], rp: 0 };
    const b = energyDaily(x.e, x.env, t).genTotal;
    expect(a / b).toBeGreaterThan(1.05);
    expect(a / b).toBeLessThanOrEqual(1.18 + 1e-6);
  });
});

describe("電力：維護與磨耗", () => {
  it("不維護磨耗越來越高；小修花錢、停機一天、磨耗減半；停機當天沒有發電", () => {
    const x = plant(3);
    const w0 = wearOf(x.e.sites[0]!);
    run(x, START + 20, 200);
    expect(wearOf(x.e.sites[0]!)).toBeGreaterThan(w0 + 0.4);
    const t2 = START + 220;
    const c0 = x.cashNow();
    expect(maintDo(x.e, x.env, { site: "s_koga", depth: "small" }, t2)).toBeNull();
    expect(c0 - x.cashNow()).toBeGreaterThan(0);
    expect(x.e.sites[0]!.down).toBe(t2 + 1);
    expect(wearOf(x.e.sites[0]!)).toBeLessThan(0.6);
    expect(maintDo(x.e, x.env, { site: "s_koga", depth: "small" }, t2)).toMatch(/停機/);
    expect(energyDaily(x.e, x.env, t2).genTotal).toBe(0);
    expect(maintDo(x.e, x.env, { site: "s_koga", depth: "drone" }, t2 + 2)).toMatch(/無人機/);
  });
  it("大修需要 rank 2、磨耗歸零", () => {
    const x = plant(1);
    run(x, START + 20, 150);
    expect(maintDo(x.e, x.env, { site: "s_koga", depth: "major" }, START + 170)).toMatch(/rank 2/);
    x.e.rank = 2;
    expect(maintDo(x.e, x.env, { site: "s_koga", depth: "major" }, START + 170)).toBeNull();
    expect(wearOf(x.e.sites[0]!)).toBe(0);
  });
});

describe("電力：地方關係", () => {
  it("回饋金一次且永久日成本；說明會 30 天冷卻", () => {
    const x = plant(2);
    const t = START + 20;
    const l0 = localOf(x.e.sites[0]!);
    expect(localDeal(x.e, x.env, { site: "s_koga", offer: "hearing" }, t)).toBeNull();
    expect(localOf(x.e.sites[0]!)).toBe(Math.min(100, l0 + 15));
    expect(localDeal(x.e, x.env, { site: "s_koga", offer: "hearing" }, t + 5)).toMatch(/只能做一次/);
    expect(localDeal(x.e, x.env, { site: "s_koga", offer: "fund" }, t)).toBeNull();
    expect(localDeal(x.e, x.env, { site: "s_koga", offer: "fund" }, t)).toMatch(/已經有/);
    const d1 = energyDaily(x.e, x.env, t);
    x.e.sites[0]!.fund = false;
    const d2 = energyDaily(x.e, x.env, t);
    expect(d1.cashCost - d2.cashCost).toBeGreaterThan(1500);
  });
});

describe("電力：避險", () => {
  it("需要 rank 4、名目量受限、保證金到期返還、損益有 30 天上限", () => {
    const x = plant(3);
    const t = START + 20;
    expect(hedgeOpen(x.e, x.env, { kind: "swap", notional: 1000, tenor: 7 }, t)).toMatch(/rank 4/);
    x.e.rank = 4;
    expect(hedgeOpen(x.e, x.env, { kind: "swap", notional: 1e9, tenor: 7 }, t)).toMatch(/超過/);
    expect(hedgeOpen(x.e, x.env, { kind: "weather", notional: 1000, tenor: 7 }, t)).toMatch(/預測系統/);
    const c0 = x.cashNow();
    expect(hedgeOpen(x.e, x.env, { kind: "swap", notional: 3000, tenor: 7 }, t)).toBeNull();
    expect(c0 - x.cashNow()).toBeGreaterThan(0);
    run(x, t, 10);
    expect(x.e.hedges).toEqual([]);
    const lim = (x.e.rev7!.reduce((p, c) => p + c, 0) / x.e.rev7!.length) * 30 * 0.1;
    expect(Math.abs(x.e.hcum!.pnl)).toBeLessThanOrEqual(lim + 1);
    expect(hedgeOpen(x.e, x.env, { kind: "collar", notional: 2000, tenor: 14 }, t + 10)).toBeNull();
    const c1 = x.cashNow();
    expect(hedgeClose(x.e, x.env, { id: x.e.hedges![0]!.id }, t + 11)).toBeNull();
    expect(x.cashNow()).toBeGreaterThan(c1);
  });
});

describe("電力：容量拍賣", () => {
  it("每季前 10 天可報價、不超過可調度容量；中標領每日給付", () => {
    const m = mk();
    const e = { ...initEnergyDeep(), rank: 3, noEvents: true };
    siteApply(e, m.env, { pool: "s_koga" }, START);
    unitBuild(e, m.env, { site: "s_koga", type: "solar", n: 4 }, START);
    unitBuild(e, m.env, { site: "s_koga", type: "battery", n: 4 }, START);
    for (let d = START; d < START + 20; d++) energyDaily(e, m.env, d);
    expect(dispatchableKw(e)).toBe(0);
    setDispatch(e, { site: "s_koga", mode: "arb", curtailBelow: 40 });
    const kw = dispatchableKw(e);
    expect(kw).toBeGreaterThan(500);
    expect(capBid(e, m.env, { kw: kw + 1000, price: 5 }, START + 3)).toMatch(/可調度容量/);
    expect(capBid(e, m.env, { kw: 500, price: 5 }, START + 30)).toMatch(/前 10 天/);
    expect(capBid(e, m.env, { kw: 500, price: 5 }, START + 3)).toBeNull();
    expect(e.cap!.won).toBe(true);
    expect(capBid(e, m.env, { kw: 500, price: 5 }, START + 4)).toMatch(/報過價/);
    const d = energyDaily(e, m.env, START + 20);
    expect(d.ext!.capacity).toBeGreaterThan(0);
    expect(capClear(0, 9)).toBeGreaterThanOrEqual(5);
  });
  it("報價高於清算價沒中", () => {
    const m = mk();
    const e = { ...initEnergyDeep(), rank: 3, noEvents: true };
    const T = START + 80; // 第二季
    siteApply(e, m.env, { pool: "s_koga" }, T);
    unitBuild(e, m.env, { site: "s_koga", type: "battery", n: 4 }, T);
    for (let d = T; d < T + 14; d++) energyDaily(e, m.env, d);
    setDispatch(e, { site: "s_koga", mode: "arb" });
    expect(capBid(e, m.env, { kw: 800, price: 39 }, START + 93)).toBeNull();
    expect(e.cap!.won).toBe(false);
  });
});

describe("電力：事件與補助", () => {
  it("16 個事件各有 ≥ 2 個選項與預設", () => {
    expect(EVENTS.length).toBe(16);
    for (const ev of EVENTS) {
      expect(ev.opts.length, ev.id).toBeGreaterThanOrEqual(2);
      expect(ev.opts.some((o) => o.id === ev.def), ev.id).toBe(true);
    }
  });
  it("決定性：同樣狀態同樣種子 → 同樣事件；沒處理的自動走預設並記入日誌", () => {
    const go = (): EnergyDeep => {
      const x = plant(3, false);
      run(x, START + 20, 160);
      return x.e;
    };
    const a = go();
    const b = go();
    expect(a.evLog).toEqual(b.evLog);
    expect((a.evLog ?? []).length).toBeGreaterThan(3);
    expect(JSON.stringify(a.ev)).toBe(JSON.stringify(b.ev));
  });
  it("手動選選項：無效選項被拒、有效後事件清空並記入日誌", () => {
    const x = plant(3, false);
    let d = START + 20;
    while (!x.e.ev && d < START + 400) {
      energyDaily(x.e, x.env, d);
      d++;
    }
    expect(x.e.ev).toBeDefined();
    expect(eventPick(x.e, x.env, { opt: "zzz" }, d)).toMatch(/沒有這個選項/);
    const id = x.e.ev!.id;
    const ev = EVENTS.find((q) => q.id === id)!;
    expect(eventPick(x.e, x.env, { opt: ev.def }, d)).toBeNull();
    expect(x.e.ev).toBeUndefined();
    expect(x.e.evLog!.at(-1)!.id).toBe(id);
    expect(eventPick(x.e, x.env, { opt: "a" }, d)).toMatch(/沒有待處理/);
  });
  it("補助：抽中之後蓋機組有折扣、額度被消耗", () => {
    const x = plant(3);
    x.e.sub = { pct: 0.2, left: 12_000_000, until: START + 100 };
    const c0 = x.cashNow();
    expect(unitBuild(x.e, x.env, { site: "s_koga", type: "solar", n: 2 }, START + 21)).toBeNull();
    expect(c0 - x.cashNow()).toBeLessThan(vScale(2 * 4_000_000 * 0.3) * ventureCapexMult("energy"));
    expect(x.e.sub!.left).toBeLessThan(12_000_000);
  });
});

describe("電力：目標、成就、月報", () => {
  it("每日目標抽 3 個、每週 2 個、完成給研發點", () => {
    const x = plant(3);
    run(x, START + 20, 30);
    expect(x.e.goals!.ids.length).toBe(3);
    expect(DAILY_GOALS.length).toBe(10);
    expect(x.e.tech?.rp ?? 0).toBeGreaterThan(0);
    expect(x.e.weekly!.ids.length).toBe(2);
  });
  it("成就 12 個；第一度電成就；月報每 30 天一份", () => {
    expect(ACHIEVEMENTS.length).toBe(12);
    const x = plant(3);
    run(x, START + 20, 70);
    expect(x.e.ach!.first).toBeDefined();
    expect((x.e.reports ?? []).length).toBeGreaterThanOrEqual(2);
    const r = x.e.reports![0]!;
    expect(r.gen).toBeGreaterThan(0);
    expect(r.sites[0]!.id).toBe("s_koga");
    expect(r.lcoe).toBeGreaterThan(0);
  });
  it("gridApply 沿用", () => {
    const x = plant(3);
    expect(gridApply(x.e, x.env, { site: "s_koga", tier: 1, firm: false }, START + 21)).toBeNull();
  });
});
