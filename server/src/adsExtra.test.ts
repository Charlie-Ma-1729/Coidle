import { describe, expect, it } from "vitest";
import { AUDIENCE_BY_ID, BUNDLE_BY_ID, audienceSat, bundleFits, regionFill, AD_REGION_BY_ID } from "../../shared/src/game/deep/adsExtra";
import { AD_STAGES, AD_EVENT_BY_ID } from "../../shared/src/game/deep/adsData";
import { MAX_STAGE, STAGE_FEE } from "../../shared/src/game/deep/adsGrowth";

describe("廣告事業後期內容", () => {
  it("套餐要版位齊全且時段符合", () => {
    const b = BUNDLE_BY_ID.date!;
    expect(bundleFits(b, { atrium: 1, entrance: 1 }, 4)).toBe(true);
    expect(bundleFits(b, { atrium: 1, entrance: 1 }, 7)).toBe(false);
    expect(bundleFits(b, { atrium: 1 }, 4)).toBe(false);
  });
  it("受眾：廣告主不要的扣分，要的看當天占比", () => {
    const fam = AUDIENCE_BY_ID.family!;
    expect(audienceSat(fam, ["couple"], { family: 10 }, 1)).toBe(-6);
    expect(audienceSat(fam, ["family"], { family: 10, local: 10 }, 1)).toBeGreaterThan(0);
  });
  it("階段到 M7、都有升階費；新事件有預設選項；遠地區新進者填充率較低", () => {
    expect(MAX_STAGE).toBe(7);
    expect(AD_STAGES.at(-1)!.n).toBe(7);
    for (let n = 2; n <= 7; n++) expect(STAGE_FEE[n]).toBeGreaterThan(0);
    for (const id of ["disaster", "hack"]) expect(AD_EVENT_BY_ID[id]!.options.map((o) => o.id)).toContain(AD_EVENT_BY_ID[id]!.defaultOption);
    expect(regionFill(AD_REGION_BY_ID.hokkaido!, 0)).toBeLessThan(regionFill(AD_REGION_BY_ID.chubu!, 0));
  });
});
