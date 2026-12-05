import { describe, expect, it } from "vitest";
import { TAKEOVER_INVITE_RATE, inviteFee } from "@coidle/shared";
import { applyCommand } from "./sim/commands";
import { completeBuilds } from "./sim/step";
import { leasingTick } from "./sim/leasing";
import { createInitialState } from "./sim/state";

describe("直營店改招商", () => {
  it("洽談費打折、同業態三選一、接手原位置並沿用等級", () => {
    const s = createInitialState(5, 0, 0);
    s.funds = 1e9;
    s.level = 8;
    const shop = s.shops[0]!;
    shop.level = 3;
    const r = applyCommand(s, { type: "inviteTenant", category: shop.category, shopId: shop.id });
    if (!r.ok) throw new Error(r.error);
    const t = r.state;
    expect(1e9 - t.funds).toBe(Math.round((inviteFee(shop.category, 1, 8) * TAKEOVER_INVITE_RATE) / 1000) * 1000);
    t.tick = t.leasing.invites![0]!.readyTick;
    t.leasing.nextAt = t.tick + 1000;
    leasingTick(t);
    const c = t.leasing.candidates[0]!;
    expect(c.takeover).toBe(shop.id);
    expect(t.leasing.candidates.every((x) => x.category === shop.category)).toBe(true);
    const signed = applyCommand(t, { type: "signTenant", candidateId: c.id });
    if (!signed.ok) throw new Error(signed.error);
    const u = signed.state;
    expect(u.shops.some((x) => x.id === shop.id)).toBe(false);
    u.tick = u.builds[0]!.completeTick;
    completeBuilds(u);
    const next = u.shops.find((x) => x.slot === shop.slot)!;
    expect(next.mode).toBe("lease");
    expect(next.level).toBe(3);
    expect(next.category).toBe(shop.category);
  });
});
