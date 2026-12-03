import { describe, expect, it } from "vitest";
import { RENEW_EARLY_DAYS, TICKS_PER_DAY } from "@coidle/shared";
import { createInitialState, makeShop } from "./sim/state";
import { leasingDaily, resolveRenewal } from "./sim/leasing";

function setup(sat = 80) {
  const s = createInitialState(3, 0, 0, { bare: true });
  s.level = 3;
  const shop = makeShop(s, "ramen", "甲", 0);
  shop.mode = "lease";
  const end = s.tick + RENEW_EARLY_DAYS * TICKS_PER_DAY;
  shop.tenant = { brand: "甲", quality: 0.7, fame: 50, rent: 10_000, commission: 0.1, startTick: 0, endTick: end, satisfaction: sat, lowDays: 0 };
  s.shops = [shop];
  leasingDaily(s);
  return { s, shop, end, t: shop.tenant };
}
const expire = (s: ReturnType<typeof setup>["s"], end: number) => {
  s.tick = end;
  leasingDaily(s);
};

describe("提前續約", () => {
  it("到期前就能談；新租期接在原租期後，租金到期才換", () => {
    const { s, shop, end, t } = setup();
    const r = s.leasing.renewals[0]!;
    expect(r.deadlineTick).toBe(end);
    expect(resolveRenewal(s, r.uid, "renew").ok).toBe(true);
    expect(t.rent).toBe(10_000);
    expect(t.endTick).toBe(end);
    leasingDaily(s);
    expect(s.leasing.renewals).toHaveLength(0);
    expire(s, end);
    expect(shop.tenant!.rent).toBe(r.rent);
    expect(shop.tenant!.endTick).toBe(end + r.termDays * TICKS_PER_DAY);
    expect(shop.tenant!.next).toBeUndefined();
  });

  it("不續約或加租被拒：做到期滿才搬走", () => {
    for (const [sat, action] of [[80, "release"], [50, "raise"]] as const) {
      const { s, end } = setup(sat);
      resolveRenewal(s, s.leasing.renewals[0]!.uid, action);
      expect(s.shops).toHaveLength(1);
      expire(s, end);
      expect(s.shops).toHaveLength(0);
    }
  });

  it("沒處理：到期時滿意度夠就自動續約", () => {
    const { s, shop, end } = setup();
    expire(s, end);
    expect(shop.tenant!.endTick).toBe(end + 60 * TICKS_PER_DAY);
    expect(s.leasing.renewals).toHaveLength(0);
  });
});
