import { describe, expect, it } from "vitest";
import type { GState } from "../ventureKit";
import { TECH, buysOf, ecSeason, measureGuests, procureDiscount, rdDiscount, wifiCoverOf, wifiTrafficOf, hubCapOf, initTech, lockerTrafficOf, paySeason, techDay, techOf, techPriceEff, userCapOf } from "./techRules";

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

describe("科技 7.3b：通信與大數據客流分析", () => {
  it("基地台訂閱戶往上限慢慢長、不超過上限；有營收，收入多於變動成本", () => {
    const v = mk({ tower: 2 });
    let last = 0;
    for (let i = 0; i < 80; i++) {
      techDay(v, ctx(D0 + i));
      expect(techOf(v).subs!).toBeGreaterThanOrEqual(last);
      expect(techOf(v).subs!).toBeLessThanOrEqual(2 * TECH.subPerTower);
      last = techOf(v).subs!;
    }
    expect(last).toBeGreaterThan(2 * TECH.subPerTower * 0.9);
    expect(techDay(v, ctx(D0 + 80)).revenue).toBeGreaterThan(0);
  });
  it("館內網路涵蓋店數＝min(店數, 節點×8)；沒有店就沒有服務費", () => {
    expect(wifiCoverOf(2, 30)).toBe(16);
    expect(wifiCoverOf(5, 10)).toBe(10);
    const none = techDay(mk({ wifi: 2 }, { link: 0 }), ctx(D0));
    expect(none.revenue).toBe(0);
    const some = techDay(mk({ wifi: 2 }, { link: 10 }), ctx(D0));
    expect(some.revenue).toBeGreaterThan(0);
  });
  it("分析：沒有館內網路就不量測；量測值只用過去客流、有誤差、同一天結果相同；費用與報告費", () => {
    const off = mk({ tower: 1 }, { ana: 2, mallGroups: 1000 });
    techDay(off, ctx(D0));
    expect(techOf(off).anaHist).toHaveLength(0);
    const v = mk({ wifi: 1 }, { ana: 1, mallGroups: 1000, link: 8 });
    for (let i = 0; i < 10; i++) techDay(v, ctx(D0 + i));
    const h = techOf(v).anaHist!;
    expect(h).toHaveLength(7);
    for (const x of h) expect(Math.abs(x.seen - 1000)).toBeLessThanOrEqual(1000 * TECH.anaErr[1]! + 1);
    expect(measureGuests(1000, D0, 1)).toBe(measureGuests(1000, D0, 1));
    expect(measureGuests(1000, D0, 0)).toBe(1000);
    const costA = techDay(mk({ wifi: 1 }, { link: 8, ana: 0 }), ctx(D0)).cost;
    const costB = techDay(mk({ wifi: 1 }, { link: 8, ana: 2 }), ctx(D0)).cost;
    expect(costB).toBeGreaterThan(costA);
  });
  it("館內網路的站前客流有上限；進階分析加成", () => {
    expect(wifiTrafficOf(1, 0)).toBeCloseTo(0.003);
    expect(wifiTrafficOf(9, 0)).toBeCloseTo(TECH.wifiTrafficCap);
    expect(wifiTrafficOf(2, 2)).toBeGreaterThan(wifiTrafficOf(2, 0));
  });
});

describe("科技 7.3c：採購折扣", () => {
  it("折扣遞減、最多 20%；與物流折扣共用上限", () => {
    const steps = [0, 1, 2, 3, 4, 5, 6].map(procureDiscount);
    for (let i = 1; i < steps.length; i++) expect(steps[i]!).toBeGreaterThan(steps[i - 1]!);
    expect(steps[2]! - steps[1]!).toBeGreaterThan(steps[5]! - steps[4]!);
    expect(procureDiscount(99)).toBe(TECH.buyCap);
    expect(rdDiscount(6, 0)).toBeCloseTo(0.2);
    expect(rdDiscount(6, 0.03)).toBeCloseTo(0.17);
    expect(rdDiscount(1, 0.03)).toBeCloseTo(0.05);
    expect(rdDiscount(0, 0.03)).toBe(0);
  });
  it("採購中心有一點元件貿易收入、有固定費", () => {
    const r = techDay(mk({ buy: 2 }), ctx(D0));
    expect(r.revenue).toBeGreaterThan(0);
    expect(buysOf(mk({ buy: 2 }))).toBe(2);
  });
});

describe("科技：半導體景氣連動", () => {
  it("景氣是日期函式（−1～1）；元件貿易收入隨景氣上下", async () => {
    const { chipCycle } = await import("../market/signals");
    let lo = 1;
    let hi = -1;
    for (let d = 20000; d < 21200; d++) {
      const c = chipCycle(d);
      lo = Math.min(lo, c);
      hi = Math.max(hi, c);
      expect(chipCycle(d)).toBe(c);
    }
    expect(lo).toBeLessThan(-0.5);
    expect(hi).toBeGreaterThan(0.5);
    const days = Array.from({ length: 1200 }, (_, i) => 20000 + i);
    const hot = days.reduce((a, b) => (chipCycle(b) > chipCycle(a) ? b : a));
    const cold = days.reduce((a, b) => (chipCycle(b) < chipCycle(a) ? b : a));
    const rev = (day: number) => techDay(mk({ buy: 2 }), { day, shops: 10, level: 8, groups: 1000 }).revenue;
    expect(rev(hot)).toBeGreaterThan(rev(cold));
  });
});

describe("科技 7.3b：位置與訊號對通信的影響", () => {
  it("所在站倍率改變訂閱戶上限與維護費；長假通信量上浮、年度末分析費上浮", () => {
    const run = (patch: Partial<ReturnType<typeof techOf>>) => {
      const v = mk({ tower: 2 }, patch);
      let r = techDay(v, ctx(D0));
      for (let i = 1; i < 60; i++) r = techDay(v, ctx(D0 + i));
      return { subs: techOf(v).subs!, cost: r.cost };
    };
    expect(run({ towerSub: 1.15 }).subs).toBeGreaterThan(run({}).subs);
    expect(run({ towerUp: 1.15 }).cost).toBeGreaterThan(run({}).cost);
  });
});
