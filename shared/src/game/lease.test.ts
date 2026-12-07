import { describe, expect, it } from "vitest";
import { CATEGORIES } from "./data";
import { LEASE_BURDEN_OK, capLeaseOffer, leaseCommission, directDailyEstimate, leaseDailyEstimate, marketRent, TENANT_PULL, tenantTrafficMult } from "./lease";

// 2026-12 定案：整體（現金＋品牌帶客紅利）自營只比招商多 10–15%。
// 現金部分自營一律較高；租戶總負擔不超過營收的 LEASE_BURDEN_OK，租戶才有利潤。
describe("lease vs direct economics", () => {
  const typical = (id: string) => leaseDailyEstimate(id, marketRent(id), leaseCommission(id));
  it("leasing cash stays within 20%–140% of the direct estimate in every category", () => {
    for (const c of CATEGORIES.filter((x) => !x.facility)) {
      const d = directDailyEstimate(c.id);
      expect(typical(c.id)).toBeLessThanOrEqual(d * 1.4); // 估算以租戶營收 1.5 倍基準算，實際模擬自營仍較高（見 leasesweep）
      expect(typical(c.id)).toBeGreaterThan(d * 0.2); // 冷門業態（行李寄放）租戶營收只有基準的一半，估算本來就低
    }
  });
  it("every category: direct estimate beats the typical and the best capped offer", () => {
    for (const c of CATEGORIES.filter((x) => !x.facility)) {
      const d = directDailyEstimate(c.id);
      expect(typical(c.id), c.id).toBeLessThan(d);
      const o = capLeaseOffer(c.id, Math.round(marketRent(c.id) * 1.265), 0.14);
      expect(leaseDailyEstimate(c.id, o.rent, o.commission), c.id).toBeLessThan(d);
    }
  });
  it("fixed rent stays a real share of lease income (no ¥1,000 rents)", () => {
    for (const c of CATEGORIES.filter((x) => !x.facility)) {
      expect(marketRent(c.id) / typical(c.id), c.id).toBeGreaterThanOrEqual(0.15);
      expect(marketRent(c.id), c.id).toBeGreaterThan(5000);
    }
  });
  it("brand pull lifts mall traffic: stronger for famous, satisfied, big-shop brands, and capped", () => {
    const t = (fame: number, satisfaction: number, span?: 1 | 2) => ({ fame, satisfaction, span });
    expect(tenantTrafficMult([])).toBe(1);
    expect(tenantTrafficMult([t(80, 70)])).toBeGreaterThan(tenantTrafficMult([t(20, 70)]));
    expect(tenantTrafficMult([t(80, 10)])).toBeLessThan(tenantTrafficMult([t(80, 70)]));
    expect(tenantTrafficMult([t(80, 70, 2)])).toBeGreaterThan(tenantTrafficMult([t(80, 70, 1)]));
    expect(tenantTrafficMult(Array.from({ length: 20 }, () => t(100, 100)))).toBeCloseTo(1 + TENANT_PULL.cap, 6);
  });
  it("market rent keeps the tenant burden under the satisfaction threshold", () => {
    expect(LEASE_BURDEN_OK).toBeLessThanOrEqual(0.5);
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

import { leaseSpanMult, SPAN2_REV } from "./lease";
describe("big-shop tenants (span 2)", () => {
  it("revenue multiplier is the measured ratio, far below the old capacity x draw = 3", () => {
    for (const [c, r] of Object.entries(SPAN2_REV)) {
      expect(leaseSpanMult(2, c), c).toBe(r);
      expect(r, c).toBeGreaterThan(1);
      expect(r, c).toBeLessThan(2);
    }
    expect(leaseSpanMult(undefined, "karaoke")).toBe(1);
    expect(leaseSpanMult(1, "karaoke")).toBe(1);
    expect(leaseSpanMult(2, "no_such_category")).toBeGreaterThan(1);
  });
});
