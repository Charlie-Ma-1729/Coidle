import { describe, expect, it } from "vitest";
import { AFFILIATE_BONUS, AFFILIATE_MAX_COUNTED, affiliateBonus } from "./coop";
import { coopMult } from "./rivals";

describe("關係企業預設合作導流", () => {
  it("沒有關係企業＝沒加成；每座 +2%，最多算 2 座，和聯名加成各自計算", () => {
    const base = { tick: 0, world: { alliances: [] } };
    expect(coopMult(base)).toBe(1);
    expect(affiliateBonus({ world: { affiliates: 1 } })).toBeCloseTo(AFFILIATE_BONUS);
    expect(affiliateBonus({ world: { affiliates: 9 } })).toBeCloseTo(AFFILIATE_BONUS * AFFILIATE_MAX_COUNTED);
    expect(coopMult({ ...base, world: { alliances: [], affiliates: 2 } })).toBeCloseTo(1 + AFFILIATE_BONUS * 2);
    const both = { tick: 0, world: { alliances: [{ id: 1, partner: "x", endTick: 99 }, { id: 2, partner: "y", endTick: 99 }], affiliates: 2 } };
    expect(coopMult(both)).toBeCloseTo(1 + 0.06 + 0.04);
  });
});
