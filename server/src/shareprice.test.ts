import { describe, expect, it } from "vitest";
import { CATEGORY_BY_ID } from "@coidle/shared";
import { applyCommand } from "./sim/commands";
import { shareStock } from "./sim/step";
import { createInitialState, makeShop } from "./sim/state";

describe("同業態互相補貨與統一定價", () => {
  it("一間沒貨時從同業態分過來，總量不變", () => {
    const s = createInitialState(7, 0, 0);
    const a = s.shops.find((x) => CATEGORY_BY_ID[x.category]!.group === "food")!;
    const b = makeShop(s, a.category, "二號店", 99);
    s.shops.push(b);
    a.stock = 301;
    b.stock = 0;
    shareStock(s);
    expect(a.stock + b.stock).toBe(301);
    expect(b.stock).toBeGreaterThan(100);
  });

  it("依產業或樓層統一設價，取到 ¥10", () => {
    const s = createInitialState(7, 0, 0);
    const r = applyCommand(s, { type: "setPriceBulk", scope: "group", key: "food", pct: 120 });
    if (!r.ok) throw new Error(r.error);
    for (const x of r.state.shops) {
      const c = CATEGORY_BY_ID[x.category]!;
      if (c.group === "food") expect(x.price).toBe(Math.round((c.refPrice * 120) / 1000) * 10);
      else expect(x.price).toBe(s.shops.find((y) => y.id === x.id)!.price);
    }
    expect(applyCommand(s, { type: "setPriceBulk", scope: "all", pct: 9999 }).ok).toBe(false);
  });
});
