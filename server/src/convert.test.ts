import { describe, expect, it } from "vitest";
import { CATEGORY_BY_ID, convertQuote, convertTargets, enlargeQuote } from "@coidle/shared";
import { applyCommand } from "./sim/commands";
import { completeBuilds } from "./sim/step";
import { createInitialState, makeShop } from "./sim/state";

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

describe("原地擴成大店", () => {
  const setup = () => {
    const s = createInitialState(3, 0, 0);
    s.funds = 1e9;
    s.level = 8;
    s.flags["feature:open_plan"] = true;
    const slot = s.slots.find((x) => !x.shopId && x.zone === "b1")!;
    s.shops.push(makeShop(s, "grocery", "超市", slot.id));
    const shop = s.shops[s.shops.length - 1]!;
    slot.zone = CATEGORY_BY_ID.grocery!.zone;
    slot.shopId = shop.id;
    s.slots.push({ id: s.slots.length, zone: slot.zone, shopId: null });
    shop.level = 2;
    return { s, shop };
  };

  it("只付差額、保留等級；取消會把格子還回去", () => {
    const { s, shop } = setup();
    const r = applyCommand(s, { type: "enlargeShop", shopId: shop.id });
    if (!r.ok) throw new Error(r.error);
    const t = r.state;
    expect(1e9 - t.funds).toBe(enlargeQuote(shop).cost);
    const c = applyCommand(t, { type: "cancelBuild", buildId: t.builds[0]!.id } as never);
    if (!c.ok) throw new Error(c.error);
    expect(c.state.slots.filter((x) => x.span === 0)).toHaveLength(0);
    t.tick = t.builds[0]!.completeTick;
    completeBuilds(t);
    const after = t.shops.find((x) => x.id === shop.id)!;
    expect(after.span).toBe(2);
    expect(after.level).toBe(2);
    expect(t.slots.filter((x) => x.span === 0)).toHaveLength(1);
  });
});
