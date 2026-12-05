import { describe, expect, it } from "vitest";
import { CATEGORY_BY_ID, convertQuote, convertTargets } from "@coidle/shared";
import { applyCommand } from "./sim/commands";
import { completeBuilds } from "./sim/step";
import { createInitialState } from "./sim/state";

describe("改建", () => {
  const setup = () => {
    const s = createInitialState(3, 0, 0);
    s.funds = 1e9;
    s.level = 8;
    const shop = s.shops[0]!;
    shop.level = 3;
    shop.freshness = 30;
    return { s, shop, to: convertTargets(shop)[0]! };
  };

  it("只列同大類、同樓層；費用低於重建", () => {
    const { shop, to } = setup();
    for (const c of convertTargets(shop)) {
      expect(c.group).toBe(CATEGORY_BY_ID[shop.category]!.group);
      expect(c.zone).toBe(CATEGORY_BY_ID[shop.category]!.zone);
    }
    const q = convertQuote(shop, to);
    expect(q.cost).toBeLessThan(q.rebuild);
  });

  it("完工後同一間店換業態：保留編號、位置、等級，新鮮感全滿；出租店不能改", () => {
    const { s, shop, to } = setup();
    const r = applyCommand(s, { type: "convertShop", shopId: shop.id, category: to.id });
    if (!r.ok) throw new Error(r.error);
    const t = r.state;
    expect(t.funds).toBe(1e9 - convertQuote(shop, to).cost);
    t.tick = t.builds[0]!.completeTick;
    completeBuilds(t);
    const after = t.shops.find((x) => x.id === shop.id)!;
    expect(after.category).toBe(to.id);
    expect(after.slot).toBe(shop.slot);
    expect(after.level).toBe(3);
    expect(after.freshness).toBe(100);
    s.shops[0]!.mode = "lease";
    expect(applyCommand(s, { type: "convertShop", shopId: shop.id, category: to.id }).ok).toBe(false);
  });
});
