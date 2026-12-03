import { describe, expect, it } from "vitest";
import { INVITE_CHOICES, TICKS_PER_DAY } from "@coidle/shared";
import { inviteTenant, leasingDaily, signTenant } from "./sim/leasing";
import { createInitialState } from "./sim/state";

describe("招商邀約回覆多家", () => {
  it("一次邀約回 3 家不同品牌，簽一家其他家離開，只收一次洽談費", () => {
    const s = createInitialState(5, 0, 0);
    s.flags["feature:lease"] = true;
    s.funds = 100_000_000;
    expect(inviteTenant(s, "ramen").ok).toBe(true);
    const funds = s.funds;
    s.tick += 3 * TICKS_PER_DAY;
    s.leasing.nextAt = s.tick + TICKS_PER_DAY * 100;
    leasingDaily(s);
    const got = s.leasing.candidates.filter((c) => c.category === "ramen");
    expect(got).toHaveLength(INVITE_CHOICES);
    expect(new Set(got.map((c) => c.brand)).size).toBe(INVITE_CHOICES);
    expect(new Set(got.map((c) => c.group)).size).toBe(1);
    expect(s.funds).toBe(funds);
    expect(signTenant(s, got[1]!.id).ok).toBe(true);
    expect(s.leasing.candidates.filter((c) => c.category === "ramen")).toHaveLength(0);
  });
});
