import { describe, expect, it } from "vitest";
import { MAX_RANK, RANK_UP, certRetire, initEnergyDeep, setSupply } from "../../shared/src/game/deep/energyCore";
import { esgGrade, vppActive } from "../../shared/src/game/deep/energyExt";
import { ENERGY_DEEP } from "../../shared/src/game/deep/energy";

describe("能源後期", () => {
  it("rank 6 需要先進電源滿 120 天與 ESG A", () => {
    expect(MAX_RANK).toBe(6);
    const e = initEnergyDeep();
    e.rank = 5;
    e.rankAt = [0, 0, 0, 0, 0, 100];
    e.stats.genKWh = 1000;
    expect(RANK_UP[5]!.ok(e, 300)).toBe(false);
    e.rank = 6;
    e.certs = { held: 100, sold: 0 };
    expect(certRetire(e)).toBeNull();
    expect(esgGrade(e)).toBe("A");
    expect(RANK_UP[5]!.ok(e, 219)).toBe(false);
    expect(RANK_UP[5]!.ok(e, 220)).toBe(true);
  });
  it("集團內供電只在 rank 6 開得起來，開了商場水電費 −5%", () => {
    const e = initEnergyDeep();
    expect(setSupply(e, { on: true })).toMatch(/rank 6/);
    e.rank = 6;
    expect(setSupply(e, { on: true })).toBeNull();
    e.sites = [{ units: [{}] }] as never;
    expect(ENERGY_DEEP.fx!({ deep: { energy: e } } as never, 8).utilityMult).toBe(0.95);
    expect(vppActive(e)).toBe(false);
  });
});
