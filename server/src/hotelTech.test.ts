import { describe, expect, it } from "vitest";
import { HOTEL_TECH, staffTechMult, utilTechMult } from "@coidle/shared";

describe("旅館科技", () => {
  it("12 項、id 不重複；省能與人手效果可疊加", () => {
    expect(HOTEL_TECH).toHaveLength(12);
    expect(new Set(HOTEL_TECH.map((t) => t.id)).size).toBe(12);
    expect(utilTechMult({})).toBe(1);
    expect(utilTechMult({ tech: ["eco", "solar"] })).toBeCloseTo(0.765, 3);
    expect(staffTechMult({ tech: ["pms", "selfin"] }, "front")).toBeCloseTo(0.76, 3);
    expect(staffTechMult({ tech: ["selfin"] }, "house")).toBe(1);
  });
});
