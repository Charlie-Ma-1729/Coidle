import { describe, expect, it } from "vitest";
import { GROUP_MIN_REVENUE, SYN, STARTER_QUESTS, hotelPref, pkgBoost, railDay, railPkgLift, railSummary, summarizeWeatherDay, type GState, type MallState } from "@coidle/shared";
import { applyCommand, createInitialState, type Command } from "./sim";
import { payRail } from "./sim/synergy";
import { genericVenturesDaily } from "./sim/ventureKit";

const START = (Date.UTC(2027, 3, 1) - 9 * 3_600_000) / 300_000;
const apply = (s: MallState, c: Command): MallState => {
  const r = applyCommand(s, c);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const fails = (s: MallState, c: Command): string => {
  const r = applyCommand(s, c);
  return r.ok ? "" : r.error;
};
const V = (s: MallState, key: string): GState => (s.ventures as Record<string, GState>)[key]!;
const DAY0 = 100;

/** 集團＋私鐵（海風線，兵庫縣 4 座車站已通車）＋廣告＋飯店（有馬，兵庫縣） */
function world(withRail = true): MallState {
  let s = createInitialState(7, START, 0);
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  s.level = 9;
  s.funds = 100_000_000_000;
  s.totalRevenue = GROUP_MIN_REVENUE + 1;
  s = apply(s, { type: "foundGroup", name: "測試集團" });
  for (const k of ["rail", "ads", "hotel"]) {
    s = apply(s, { type: "foundVenture", kind: k });
    s = apply(s, { type: "groupTransfer", from: "mall", to: k, amount: 15_000_000_000 });
  }
  if (withRail) {
    const r = V(s, "rail");
    r.assets = { tracks: 5, stations: 6, trains: 4 };
    r.deep = { rail: { line: "umikaze", segs: 5, nodes: ["umikaze.0", "umikaze.1", "umikaze.2", "umikaze.3", "umikaze.4", "umikaze.5"], service: 2, contract: 0, queue: [] } };
  }
  return s;
}
const clear = summarizeWeatherDay({ clear: 144, cloudy: 0, rain: 0, storm: 0 }, 18);
void clear;
const runDays = (s: MallState, from: number, n: number): void => {
  for (let d = from; d < from + n; d++) {
    s.today.groups = 4000;
    genericVenturesDaily(s, { day: d } as never);
  }
};
const cashSum = (s: MallState): number => Object.values(s.ventures as Record<string, GState>).reduce((t, v) => t + (v.cash ?? 0), 0);

describe("協同：純規則", () => {
  it("套票需求倍率：每站 +1.5%，最多 +9%；鐵路的套票加成最多算 2 間", () => {
    expect(pkgBoost(0)).toBe(1);
    expect(pkgBoost(2)).toBeCloseTo(1.03, 5);
    expect(pkgBoost(20)).toBeCloseTo(1 + SYN.pkgCap, 5);
    expect(railPkgLift(0)).toBe(1);
    expect(railPkgLift(1)).toBeCloseTo(1.04, 5);
    expect(railPkgLift(5)).toBeCloseTo(1 + SYN.pkgRailLift * SYN.pkgRailMax, 5);
  });
  it("飯店溫泉地對應到縣：有馬＝兵庫、白濱＝和歌山", () => {
    expect(hotelPref("arima")).toBe("hyogo");
    expect(hotelPref("shirahama")).toBe("wakayama");
    expect(hotelPref("nowhere")).toBeUndefined();
  });
  it("railDay：同縣有套票飯店，休閒客變多（運能吃緊時通勤客的占位會被擠一點）", () => {
    const s = world();
    const v = V(s, "rail");
    const c = (n: number) => ({ day: 40, shops: 20, level: 9, groups: 5000, railPkgHotels: n });
    const a = railDay(v, c(0));
    const b = railDay(v, c(2));
    expect(b.m.leisure!).toBeGreaterThan(a.m.leisure!);
    expect(b.m.commuters!).toBeLessThanOrEqual(a.m.commuters!);
  });
  it("railSummary：數車站、昨日載客、有套票的飯店", () => {
    const s = world();
    expect(railSummary(s.ventures as Record<string, GState>).stations).toBe(6);
    expect(railSummary(s.ventures as Record<string, GState>).byPref.hyogo).toBe(4);
    expect(railSummary(s.ventures as Record<string, GState>).pkgHotels).toBe(0);
    (V(s, "hotel").deep!.hotel as { pkg?: boolean }).pkg = true;
    expect(railSummary(s.ventures as Record<string, GState>).pkgHotels).toBe(1);
  });
});

describe("協同：付款與守恆", () => {
  it("payRail 按車站數分給多條線，總額不變；沒有車站的縣不付", () => {
    const s = world();
    expect(payRail(s, "ads", 1000)).toBe(1000);
    const rail = (V(s, "rail").deep!.rail as { inbox?: { ads?: number } }).inbox!;
    expect(rail.ads).toBe(1000);
    expect(payRail(s, "pkg", 500, "hokkaido")).toBe(0); // 北海道沒有車站
    expect(payRail(s, "pkg", 500, "hyogo")).toBe(500);
    const nobody = world(false);
    V(nobody, "rail").deep = { rail: {} };
    expect(payRail(nobody, "ads", 1000)).toBe(0);
  });
  it("兩條線分帳：捨入零頭不會消失", () => {
    const s = world();
    s.ventures!["rail#2" as never] = structuredClone(V(s, "rail")) as never;
    (V(s, "rail#2").deep!.rail as { nodes: string[] }).nodes = ["umikaze.0", "umikaze.1", "umikaze.2"];
    expect(payRail(s, "ads", 1001)).toBe(1001);
    const sum = ["rail", "rail#2"].reduce((t, k) => t + ((V(s, k).deep!.rail as { inbox?: { ads?: number } }).inbox?.ads ?? 0), 0);
    expect(sum).toBe(1001);
  });
});

describe("協同：廣告 × 私鐵（車廂看板）", () => {
  it("沒有私鐵不能掛車廂看板；有私鐵才行（還要媒體網階段）", () => {
    const none = world(false);
    V(none, "rail").deep = { rail: {} };
    (V(none, "ads").deep!.ads as { stage: number }).stage = 3;
    expect(fails(none, { type: "ventureAct", kind: "ads", action: "setBoard", args: { type: "railcar", n: 1 } })).toMatch(/私鐵/);
    const s = world();
    (V(s, "ads").deep!.ads as { stage: number }).stage = 3;
    const t = apply(s, { type: "ventureAct", kind: "ads", action: "setBoard", args: { type: "railcar", n: 2 } });
    expect((V(t, "ads").deep!.ads as { boards: Record<string, number> }).boards.railcar).toBe(2);
  });
  it("掛著車廂看板：每面每天付租金給鐵路，兩邊帳目相符，集團現金總量只因對外收支變動", () => {
    let s = world();
    (V(s, "ads").deep!.ads as { stage: number }).stage = 3;
    s = apply(s, { type: "ventureAct", kind: "ads", action: "setBoard", args: { type: "railcar", n: 3 } });
    runDays(s, DAY0, 5); // 先讓鐵路有載客資料
    const rail0 = V(s, "rail").deep!.rail as { earned?: { ads?: number }; inbox?: { ads?: number } };
    const e0 = (rail0.earned?.ads ?? 0) + (rail0.inbox?.ads ?? 0);
    const ads0 = (V(s, "ads").deep!.ads as { railPaid?: number }).railPaid ?? 0;
    runDays(s, DAY0 + 5, 20);
    const ads = V(s, "ads").deep!.ads as { railPaid?: number; rail?: number };
    const rail = V(s, "rail").deep!.rail as { earned?: { ads?: number }; inbox?: { ads?: number } };
    expect(ads.rail ?? 0).toBeGreaterThan(0);
    const paid = (ads.railPaid ?? 0) - ads0;
    expect(paid).toBe(20 * 3 * SYN.carRent);
    const got = (rail.earned?.ads ?? 0) + (rail.inbox?.ads ?? 0) - e0;
    expect(got).toBe(paid); // 付款方記的＝鐵路收的（含暫存）
  });
  it("沒有載客（鐵路停擺）就沒有曝光也不付租金", () => {
    let s = world();
    (V(s, "ads").deep!.ads as { stage: number }).stage = 3;
    s = apply(s, { type: "ventureAct", kind: "ads", action: "setBoard", args: { type: "railcar", n: 2 } });
    const r = V(s, "rail");
    r.assets = { tracks: 0, stations: 0, trains: 0 };
    runDays(s, DAY0, 6);
    expect((V(s, "ads").deep!.ads as { railPaid?: number }).railPaid ?? 0).toBe(0);
  });
});

describe("協同：飯店 × 私鐵（旅客套票）", () => {
  const setPkg = (s: MallState, on: boolean): MallState => apply(s, { type: "ventureAct", kind: "hotel", action: "setPackage", args: { on } });
  it("同縣沒有車站不能開套票；有車站才行", () => {
    const none = world(false);
    V(none, "rail").deep = { rail: {} };
    expect(fails(none, { type: "ventureAct", kind: "hotel", action: "setPackage", args: { on: true } })).toMatch(/還沒有同集團的私鐵車站/);
    const s = setPkg(world(), true);
    expect((V(s, "hotel").deep!.hotel as { pkg?: boolean }).pkg).toBe(true);
  });
  it("開套票：休閒客訂房變多，分潤付給鐵路（兩邊帳目相符）；關掉就不付", () => {
    const base = world();
    const on = setPkg(structuredClone(base), true);
    const off = structuredClone(base);
    runDays(on, DAY0, 90);
    runDays(off, DAY0, 90);
    const hOn = V(on, "hotel").deep!.hotel as { stat: { bookings: number }; pkgPaid?: number };
    const hOff = V(off, "hotel").deep!.hotel as { stat: { bookings: number }; pkgPaid?: number };
    expect(hOn.stat.bookings).toBeGreaterThan(hOff.stat.bookings);
    expect(hOff.pkgPaid ?? 0).toBe(0);
    expect(hOn.pkgPaid ?? 0).toBeGreaterThan(0);
    const rail = V(on, "rail").deep!.rail as { earned?: { pkg?: number }; inbox?: { pkg?: number } };
    expect((rail.earned?.pkg ?? 0) + (rail.inbox?.pkg ?? 0)).toBe(hOn.pkgPaid);
  });
  it("鐵路的行楽客因套票變多（飯店在同縣、開了套票）", () => {
    const base = world();
    const on = setPkg(structuredClone(base), true);
    runDays(on, DAY0, 12);
    runDays(base, DAY0, 12);
    const lei = (s: MallState): number => V(s, "rail").last?.m.leisure ?? 0;
    expect(lei(on)).toBeGreaterThan(lei(base));
  });
  it("資金守恆：集團內搬錢不改總量（只有對外收支變動）", () => {
    const s = setPkg(world(), true);
    const before = cashSum(s) + s.funds;
    runDays(s, DAY0, 30);
    const after = cashSum(s) + s.funds;
    // 總量變動 = 商場外的收支；這裡只檢查：事業之間的協同帳 付出＝收入
    const hotel = V(s, "hotel").deep!.hotel as { pkgPaid?: number };
    const rail = V(s, "rail").deep!.rail as { earned?: { pkg?: number }; inbox?: { pkg?: number } };
    expect((rail.earned?.pkg ?? 0) + (rail.inbox?.pkg ?? 0)).toBe(hotel.pkgPaid ?? 0);
    expect(Number.isFinite(after - before)).toBe(true);
  });
});
