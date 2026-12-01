import { describe, expect, it } from "vitest";
import { directDailyEstimate, leaseDailyEstimate, marketRent } from "./lease";

// 招商要有好處：低毛利業態招商比自營賺、高毛利業態自營仍賺得更多；平均上招商收入不低於自營的一半以上。
describe("lease vs direct economics", () => {
  const typical = (id: string) => leaseDailyEstimate(id, marketRent(id), 0.11);
  it("low-margin shops earn more when leased out", () => {
    expect(typical("convenience")).toBeGreaterThan(directDailyEstimate("convenience"));
  });
  it("high-margin shops still earn more when run directly", () => {
    expect(directDailyEstimate("escape_room")).toBeGreaterThan(typical("escape_room"));
  });
  it("leasing is a real alternative on average (>= 60% of direct profit with no capital or labour)", () => {
    const ids = ["convenience", "stationery", "florist", "sweets", "kissaten", "brunch", "italian", "clinic", "teppanyaki"];
    const ratio = ids.reduce((a, id) => a + typical(id) / directDailyEstimate(id), 0) / ids.length;
    expect(ratio).toBeGreaterThan(0.6);
  });
});

import { upgradeCostOf, upgradeBaseOf } from "./data";
import { spanCostFactor } from "./floor";
describe("upgrade price is one number everywhere", () => {
  it("big shops cost more to upgrade, and the shared helper matches the server's formula", () => {
    const small = upgradeCostOf({ category: "ramen", level: 2 });
    const big = upgradeCostOf({ category: "ramen", level: 2, span: 2 });
    expect(small).toBe(upgradeBaseOf("ramen") * 2);
    expect(big).toBe(small * spanCostFactor(2));
    expect(big).toBeGreaterThan(small);
  });
});
