// 回歸：撤退／清算的設施價值不能高於當初實際花的錢（曾經可以便宜買地、蓋樓再撤退套利）
import { describe, expect, it } from "vitest";
import { ESTATE, PREF_IDS, SPECS, buildCostOf, lotCostOf, ventureAssetValue, type GState } from "@coidle/shared";

const estate = (lots: unknown[]): GState => ({ since: 0, assets: { lots: lots.length, housing: 1 }, prices: {}, xp: {}, hist: [], profit: 0, deep: { estate: { lots } } }) as unknown as GState;

describe("設施清算價值", () => {
  it("不動產：每個縣、每種地段與建物都低於取得成本", () => {
    for (const pref of PREF_IDS)
      for (const district of ["front", "town", "suburb"] as const)
        for (const building of ["housing", "office"] as const) {
          const paid = lotCostOf(district, pref) + buildCostOf(building, pref);
          expect(ventureAssetValue("estate", estate([{ id: "L1", district, pref, building }]))).toBeLessThan(paid);
          expect(ventureAssetValue("estate", estate([{ id: "L1", district, pref }]))).toBeLessThan(lotCostOf(district, pref));
        }
  });

  it("不動產規格單價沒有被重複放大", () => {
    const cost = (id: string) => SPECS.estate!.assets.find((a) => a.id === id)!.cost;
    expect(cost("housing")).toBe(ESTATE.buildings.housing.cost);
    expect(cost("offices")).toBe(ESTATE.buildings.office.cost);
  });
});
