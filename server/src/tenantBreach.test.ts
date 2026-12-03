import { describe, expect, it } from "vitest";
import { BREACH_POINTS, TICKS_PER_DAY, tenantStrikes } from "@coidle/shared";
import { terminateLease } from "./sim/leasing";
import { createInitialState, makeShop } from "./sim/state";
import { noteTenantStrike } from "./sim/strikes";

const setup = () => {
  const s = createInitialState(3, 0, 0, { bare: true });
  const shop = makeShop(s, "ramen", "租戶", 0);
  shop.mode = "lease";
  shop.tenant = { brand: "測試", quality: 0.7, fame: 40, rent: 50_000, commission: 0.1, startTick: 0, endTick: 60 * TICKS_PER_DAY, lockEndTick: 15 * TICKS_PER_DAY, satisfaction: 60, lowDays: 0 };
  s.shops = [shop];
  s.funds = 10_000_000;
  return { s, shop };
};

describe("租戶違約無償解約", () => {
  it("未達標：鎖定期內不能解約", () => {
    const { s, shop } = setup();
    for (let i = 0; i < BREACH_POINTS - 1; i++) noteTenantStrike(s, shop, "complaint");
    expect(terminateLease(s, shop.id).ok).toBe(false);
  });

  it("客訴累積達標或惹上糾紛：免違約金解約；超過 7 天的紀錄不算", () => {
    for (const kinds of [Array(BREACH_POINTS).fill("complaint"), ["lawsuit"]] as const) {
      const { s, shop } = setup();
      for (const k of kinds) noteTenantStrike(s, shop, k as "complaint" | "lawsuit");
      expect(tenantStrikes(shop.tenant!, s.tick + 7 * TICKS_PER_DAY).breach).toBe(false);
      expect(terminateLease(s, shop.id).ok).toBe(true);
      expect(s.funds).toBe(10_000_000);
      expect(s.shops).toHaveLength(0);
    }
  });
});
