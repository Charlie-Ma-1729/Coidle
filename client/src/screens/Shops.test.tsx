import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createInitialState } from "../../../server/src/sim/state";

// DOM 在 beforeAll 才載入（理由見 ui.test.tsx）
let m: typeof import("./Shops");

beforeAll(async () => {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator");
  GlobalRegistrator.register({ url: "http://localhost:5173" });
  m = await import("./Shops");
}, 180_000);
afterAll(async () => {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator");
  await GlobalRegistrator.unregister();
});

describe("店鋪總管理", () => {
  it("缺貨與庫存偏低會列在需要處理", () => {
    const s = createInitialState(1, 100) as never as Parameters<typeof m.shopAlerts>[0];
    const x = s.shops.find((y) => y.stock > 0)!;
    x.stock = 0;
    expect(m.isLow(x)).toBe(true);
    expect(m.shopAlerts(s, x).map((a) => a.text)).toContain("缺貨");
    x.stock = 500;
    x.freshness = 100;
    expect(m.shopAlerts(s, x)).toEqual([]);
  });
});
