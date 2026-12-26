import { describe, expect, it } from "vitest";
import { lotteryCases, LOTTERY_PER_QUARTER, CASE_BY_ID } from "@coidle/shared";
import { govDaily } from "../sim/gov";
import { createInitialState } from "../sim/state";

const fresh = () => createInitialState(1, 0, 0);

describe("政府案件與特許的義務", () => {
  it("命名權期間內滯納就收回並停權", () => {
    const s = fresh();
    s.govCases = [{ id: "nm0_0", from: 10, until: 300 }];
    s.taxRec = { since: 0, late: 20 };
    govDaily(s, 21);
    expect(s.govCases).toHaveLength(0);
    expect(s.govBan?.naming).toBeGreaterThan(21);
  });
  it("特許超過三成天數沒有店在賣就收回", () => {
    const s = fresh();
    s.licenses = [{ good: "x", shopId: null, from: 1, until: 91 }];
    for (let d = 1; d <= 27; d++) govDaily(s, d);
    expect(s.licenses).toHaveLength(1);
    govDaily(s, 28);
    expect(s.licenses).toHaveLength(0);
  });
  it("抽籤案只出在新銳組、最多三件", () => {
    const ids = Object.keys(CASE_BY_ID);
    const picked = [...lotteryCases(5, ids)];
    expect(picked).toHaveLength(LOTTERY_PER_QUARTER);
    expect(picked.every((id) => CASE_BY_ID[id]!.tier === "new")).toBe(true);
  });
});
