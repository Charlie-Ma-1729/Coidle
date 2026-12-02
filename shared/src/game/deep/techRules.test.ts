import { describe, expect, it } from "vitest";
import type { GState } from "../ventureKit";
import { TECH, ecSeason, hubCapOf, initTech, lockerTrafficOf, paySeason, techDay, techOf, techPriceEff, userCapOf } from "./techRules";

const D0 = Math.floor(Date.UTC(2027, 3, 1) / 86_400_000);
const mk = (assets: Record<string, number>, patch: Partial<ReturnType<typeof techOf>> = {}, price = 1): GState => {
  const v = { since: 0, assets, prices: { ec: price }, xp: {}, hist: [], profit: 0, deep: { tech: {} } } as unknown as GState;
  v.focus = "ec";
  initTech(v);
  Object.assign(techOf(v), patch);
  return v;
};
const ctx = (day: number) => ({ day, shops: 10, level: 8, groups: 1000 });
const total = (v: GState, days: number) => {
  let net = 0;
  for (let i = 0; i < days; i++) {
    const r = techDay(v, ctx(D0 + i));
    net += r.revenue - r.cost;
  }
  return net;
};

describe("科技：電商", () => {
  it("沒有任何設施：營收 0、成本 0；有物流中心才有訂單", () => {
    const r = techDay(mk({}), ctx(D0));
    expect(r.revenue).toBe(0);
    expect(r.cost).toBe(0);
    const r2 = techDay(mk({ fc: 1 }), ctx(D0));
    expect(r2.m.orders).toBeGreaterThan(0);
    expect(r2.revenue).toBeGreaterThan(0);
  });
  it("訂單不超過出貨量；超過的部分變成「出不去」並讓口碑往下", () => {
    const v = mk({ fc: 1 }, { users: 100_000, rep: 80 });
    const r = techDay(v, ctx(D0));
    expect(r.m.orders).toBeLessThanOrEqual(TECH.fcCap);
    expect(r.m.late).toBeGreaterThan(0.5);
    expect(techOf(v).rep!).toBeLessThan(80);
  });
  it("會員上限＝物流中心 × userPerFc；沒有物流中心會員只流失", () => {
    expect(userCapOf(3)).toBe(3 * TECH.userPerFc);
    const v = mk({ fc: 1 }, { users: 1000 });
    for (let i = 0; i < 400; i++) techDay(v, ctx(D0 + i));
    expect(techOf(v).users!).toBeLessThanOrEqual(userCapOf(1));
    const none = mk({ hub: 1 }, { users: 5000 });
    techDay(none, ctx(D0));
    expect(techOf(none).users!).toBeLessThan(5000);
  });
  it("價格：高於 ×1 掉單比低於 ×1 多單敏感；季節 11–12 月最旺", () => {
    expect(techPriceEff(1.1)).toBeCloseTo(0.82);
    expect(techPriceEff(0.9)).toBeCloseTo(1.05);
    expect(techPriceEff(2)).toBe(0);
    const nov = Math.floor(Date.UTC(2027, 10, 15) / 86_400_000);
    const feb = Math.floor(Date.UTC(2027, 1, 16) / 86_400_000);
    expect(ecSeason(nov)).toBeGreaterThan(ecSeason(feb));
    expect(paySeason(nov)).toBeLessThan(ecSeason(nov));
  });
  it("店內取貨：有櫃站、商場有店時每單成本比較低；商場沒有店櫃站只剩一半", () => {
    const base = { users: 15_000 };
    const a = techDay(mk({ fc: 1 }, { ...base, link: 10 }), ctx(D0));
    const b = techDay(mk({ fc: 1, locker: 3 }, { ...base, link: 10 }), ctx(D0));
    const c = techDay(mk({ fc: 1, locker: 3 }, { ...base, link: 0 }), ctx(D0));
    expect(b.m.pickup).toBeGreaterThan(0);
    expect(c.m.pickup!).toBeLessThan(b.m.pickup!);
    expect(a.m.pickup).toBe(0);
    // 取貨省下的成本大於櫃站的日費
    expect(b.revenue - b.cost).toBeGreaterThan(a.revenue - a.cost - 3 * TECH.lockerDay);
  });
  it("取貨櫃站的站前客流：每座 +0.4%，最多 +1.2%", () => {
    expect(lockerTrafficOf(1)).toBeCloseTo(0.004);
    expect(lockerTrafficOf(9)).toBeCloseTo(TECH.lockerTrafficCap);
  });
});

describe("科技：支付與點數", () => {
  it("要有營運中心才有支付額；商場的店算免費加盟；容量上限", () => {
    expect(techDay(mk({ fc: 1 }, { link: 10 }), ctx(D0)).m.payVol).toBe(0);
    const r = techDay(mk({ hub: 1 }, { link: 10 }), ctx(D0));
    expect(r.m.merchants).toBe(10);
    expect(r.m.payVol).toBeGreaterThan(0);
    expect(hubCapOf(2)).toBe(2 * TECH.hubMerchants);
  });
  it("資安降低被盜刷損失", () => {
    const a = techDay(mk({ hub: 2 }, { link: 20, sec: 0 }), ctx(D0)).m.fraudYen!;
    const b = techDay(mk({ hub: 2 }, { link: 20, sec: 2 }), ctx(D0)).m.fraudYen!;
    expect(b).toBeLessThan(a * 0.5);
  });
  it("點數：發出去累積成負債、每天兌換掉一部分；關掉之後負債逐步消化", () => {
    const v = mk({ fc: 1, hub: 1 }, { points: 2, users: 12_000, link: 10 });
    for (let i = 0; i < 40; i++) techDay(v, ctx(D0 + i));
    const liab = techOf(v).ptsLiab!;
    expect(liab).toBeGreaterThan(0);
    techOf(v).points = 0;
    for (let i = 0; i < 40; i++) techDay(v, ctx(D0 + 40 + i));
    expect(techOf(v).ptsLiab!).toBeLessThan(liab * 0.3);
  });
  it("點數 2 級比不發點數賺（留客），3 級不比 2 級好（毛利薄）", () => {
    const net = (points: 0 | 1 | 2 | 3) => total(mk({ fc: 3, locker: 3, hub: 2 }, { points, link: 10 }), 720);
    expect(net(2)).toBeGreaterThan(net(0));
    expect(net(3)).toBeLessThan(net(2));
  });
});

describe("科技：規模與決定性", () => {
  it("日利潤隨規模單調上升（滿配不比半配差）", () => {
    const plans: Record<string, number>[] = [{ fc: 1, locker: 1, hub: 1 }, { fc: 2, locker: 2, hub: 1 }, { fc: 3, locker: 3, hub: 2 }, { fc: 6, locker: 6, hub: 4 }];
    let prev = -Infinity;
    for (const a of plans) {
      const n = total(mk(a, { link: 10 }), 720);
      expect(n).toBeGreaterThan(prev);
      prev = n;
    }
  });
  it("同輸入同結果", () => {
    const a = total(mk({ fc: 2, hub: 1 }, { link: 8 }), 100);
    const b = total(mk({ fc: 2, hub: 1 }, { link: 8 }), 100);
    expect(a).toBe(b);
  });
});
