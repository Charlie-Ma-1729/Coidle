import { describe, expect, it } from "vitest";
import { CATEGORY_BY_ID, LEGACY_DAYS, TICKS_PER_DAY, legacyBuildQuote } from "@coidle/shared";
import { applyCommand } from "./sim/commands";
import { completeBuilds } from "./sim/step";
import { createInitialState } from "./sim/state";

describe("舊裝潢", () => {
  const closed = () => {
    const s = createInitialState(7, 0, 0);
    s.funds = 1e9;
    const shop = s.shops[0]!;
    shop.level = 3;
    const r = applyCommand(s, { type: "closeShop", shopId: shop.id });
    if (!r.ok) throw new Error(r.error);
    return { t: r.state, shop };
  };

  it("同業態重開：便宜、沿用等級；取消會把舊裝潢放回去", () => {
    const { t, shop } = closed();
    const cat = CATEGORY_BY_ID[shop.category]!;
    const r = applyCommand(t, { type: "buildShop", slot: shop.slot, category: shop.category });
    if (!r.ok) throw new Error(r.error);
    const u = r.state;
    const q = legacyBuildQuote(cat, 1, 3);
    expect(u.builds[0]!.cost).toBe(q.cost);
    const c = applyCommand(u, { type: "cancelBuild", buildId: u.builds[0]!.id });
    if (!c.ok) throw new Error(c.error);
    expect(c.state.slots[shop.slot]!.legacy?.level).toBe(3);
    u.tick = u.builds[0]!.completeTick;
    completeBuilds(u);
    expect(u.shops.find((x) => x.slot === shop.slot)!.level).toBe(3);
  });

  it("過期就清掉", () => {
    const { t, shop } = closed();
    t.tick += LEGACY_DAYS * TICKS_PER_DAY;
    completeBuilds(t);
    expect(t.slots[shop.slot]!.legacy).toBeUndefined();
  });
});
