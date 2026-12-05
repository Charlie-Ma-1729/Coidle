import { describe, expect, it } from "vitest";
import { CATEGORY_BY_ID, LEGACY_DAYS, TICKS_PER_DAY, CATEGORIES, convertQuote, convertTargets, inviteFee, licenseOf, upgradeBaseOf, legacyBuildQuote } from "@coidle/shared";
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
    const q = legacyBuildQuote(cat, 1, { level: 3 });
    expect(u.builds[0]!.cost).toBe(q.cost);
    const c = applyCommand(u, { type: "cancelBuild", buildId: u.builds[0]!.id });
    if (!c.ok) throw new Error(c.error);
    expect(c.state.slots[shop.slot]!.legacy?.level).toBe(3);
    u.tick = u.builds[0]!.completeTick;
    completeBuilds(u);
    expect(u.shops.find((x) => x.slot === shop.slot)!.level).toBe(3);
    expect(u.shops.find((x) => x.slot === shop.slot)!.stock).toBe(0); // 不送起始庫存
  });

  it("過期就清掉", () => {
    const { t, shop } = closed();
    t.tick += LEGACY_DAYS * TICKS_PER_DAY;
    completeBuilds(t);
    expect(t.slots[shop.slot]!.legacy).toBeUndefined();
  });

  it("租戶蓋的、租戶升的級只有小幅優惠", () => {
    for (const c of CATEGORIES.filter((x) => !x.facility)) {
      const lic = licenseOf(c.id)?.fee ?? 0;
      const own = c.buildCost + upgradeBaseOf(c.id) * 3 + lic;
      const viaTenant = legacyBuildQuote(c, 1, { level: 3, paid: 1, tenantBuilt: true }).cost;
      // 省下的最多是建造費一成＋升級費兩成
      expect(own - viaTenant).toBeLessThanOrEqual(c.buildCost * 0.1 + upgradeBaseOf(c.id) * 3 * 0.2 + 1000);
    }
  });

  it("先蓋便宜的店再改建，不會比直接蓋便宜", () => {
    const invest = (id: string, level: number) => {
      const c = CATEGORIES.find((x) => x.id === id)!;
      let v = c.buildCost + (licenseOf(id)?.fee ?? 0);
      for (let l = 1; l < level; l++) v += upgradeBaseOf(id) * l;
      return v;
    };
    for (const from of CATEGORIES.filter((x) => !x.facility))
      for (const to of convertTargets({ category: from.id, span: 1 }))
        for (const level of [1, 2, 3]) expect(invest(from.id, level) + convertQuote({ level, span: 1 }, to).cost).toBeGreaterThanOrEqual(invest(to.id, level));
  });
});
