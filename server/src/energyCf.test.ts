import { describe, expect, it } from "vitest";
import { energyDaily, initEnergyDeep, siteApply, unitBuild, type EnergyEnv } from "../../shared/src/game/deep/energyCore";
import { WEEKLY_GOALS } from "../../shared/src/game/deep/energyExt";

describe("能源容量因數", () => {
  it("分母是滿載容量：太陽能一年下來每天都不超過 100%、平均約一成到兩成", () => {
    const e = initEnergyDeep();
    e.noEvents = true;
    let cash = 1e12;
    const env: EnergyEnv = { seed: 7, salt: 3, cash: () => cash, pay: (n) => void (cash -= n), credit: (n) => void (cash += n) };
    const start = Math.floor(Date.UTC(2027, 3, 1) / 86_400_000);
    expect(siteApply(e, env, { pool: "s_koga" }, start)).toBeNull();
    for (let d = start; d < start + 60; d++) energyDaily(e, env, d);
    expect(unitBuild(e, env, { site: e.sites[0]!.id, type: "solar", n: 4 }, start + 60)).toBeNull();
    const cfs: number[] = [];
    for (let d = start + 61; d < start + 440; d++) {
      const r = energyDaily(e, env, d);
      if (r.genTotal > 0) cfs.push(r.cf);
    }
    const mean = cfs.reduce((a, b) => a + b, 0) / cfs.length;
    expect(Math.max(...cfs)).toBeLessThan(0.5);
    expect(mean).toBeGreaterThan(0.08);
    expect(mean).toBeLessThan(0.2);
  });
  it("週目標用整週的發電對整週的容量（不再多除 7）", () => {
    const goal = WEEKLY_GOALS.find((g) => g.id === 0)!;
    expect(goal.ok({} as never, { gen: 16 * 24, rated: 100, rev: 0, cost: 0, hedgeAbs: 0, maint: 0, fault: 0, ppa: 0 })).toBe(true);
  });
});
