import { describe, expect, it } from "vitest";
import { CATEGORY_BY_ID, PRICE_TOLERANCE, TECH_BY_ID } from "@coidle/shared";
import { applyCommand } from "./sim/commands";
import { createInitialState } from "./sim/state";
import { techDaily } from "./sim/tech";

describe("AI 動態定價", () => {
  it("Lv.7 解鎖；訂在不嫌貴上限；手動改價後不再蓋掉", () => {
    expect(TECH_BY_ID.t_pricing!.minLevel).toBe(7);
    const s = createInitialState(7, 0, 0);
    const shop = s.shops[0]!;
    const ref = CATEGORY_BY_ID[shop.category]!.refPrice;
    techDaily(s);
    expect(shop.price).toBe(ref); // 沒研發不動
    s.tech.done.push("t_pricing");
    techDaily(s);
    expect(shop.price).toBe(Math.floor(ref * PRICE_TOLERANCE));
    const r = applyCommand(s, { type: "setPrice", shopId: shop.id, price: ref });
    if (!r.ok) throw new Error(r.error);
    techDaily(r.state);
    expect(r.state.shops[0]!.price).toBe(ref);
  });
});
