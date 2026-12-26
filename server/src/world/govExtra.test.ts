import { describe, expect, it } from "vitest";
import { BUILD_PROJECTS, CASE_BY_ID, CERTS, buildState, certsOf, quarterCases } from "@coidle/shared";
import { createInitialState } from "../sim/state";

describe("認定與公共建設", () => {
  it("條件達成就有認定", () => {
    const s = createInitialState(1, 0);
    s.cleanliness = 90;
    s.equipment = 90;
    s.cleaningLevel = 2;
    s.maintenanceLevel = 2;
    expect(certsOf(s, 0)).toEqual(expect.arrayContaining(["health", "fire"]));
    s.cleanliness = 10;
    s.cleaningLevel = 0;
    expect(certsOf(s, 0)).not.toContain("health");
    expect(certsOf(s, 0).every((id) => CERTS.some((c) => c.id === id))).toBe(true);
  });
  it("寬裕的季累積到門檻就完工", () => {
    expect(buildState(0)).toEqual({ done: [], building: null });
    expect(buildState(1).building).toBe(BUILD_PROJECTS[0].name);
    expect(buildState(5).done).toHaveLength(2);
  });
  it("競馬事業有自己的特許案，集團冠名限本部", () => {
    const ids = quarterCases(3, 7, new Set(["keiba"]));
    expect(ids.some((id) => id.startsWith("ve_keiba_"))).toBe(true);
    expect(CASE_BY_ID.spg1!.hqOnly).toBe(true);
  });
});
