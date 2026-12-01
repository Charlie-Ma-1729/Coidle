import { describe, expect, it } from "vitest";
import { ESTATE, ESTATE_SPEC, buildCostOf, estateDay, isPref, landIndex, leaseRamp, lotCostOf, lotTax, lotsMax, occupancyOf, potentialRent, prefLand, prefName, prefRent, railBonus, railStationsByPref, rentEffect, housingSeason, officeSeason, type EstateLot } from "./estate";
import type { PrefId } from "./geo/prefectures";
import type { GCtx, GState } from "./ventureKit";
import { SPECS } from "./ventureKit";
import { vScale } from "./economy";
import "./ventureSpecs";

const day = (y: number, m: number, d: number): number => Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
const ctx = (d: number): GCtx => ({ day: d, shops: 20, level: 9, groups: 5000 });
const mk = (lots: EstateLot[], over: Partial<GState> = {}, tieUp = 0): GState => ({ since: 0, assets: {}, prices: {}, xp: {}, hist: [], profit: 0, deep: { estate: { lots, tieUp } }, ...over }) as GState;
const built = (district: EstateLot["district"], building: EstateLot["building"], since = 0): EstateLot => ({ id: `L-${district}-${building}`, district, building, since });
const JUL = day(2027, 7, 10);
const APR = day(2027, 4, 10);

describe("不動產：規則", () => {
  it("事業已登錄；等級 7 起 4 塊地、之後每級 +2、最多 12 塊", () => {
    expect(SPECS.estate).toBe(ESTATE_SPEC);
    expect([6, 7, 8, 9, 10, 11, 12, 20].map(lotsMax)).toEqual([2, 4, 6, 8, 10, 12, 12, 12]);
  });
  it("地價指數有界、有起伏、決定性", () => {
    const xs = Array.from({ length: 600 }, (_, i) => landIndex(20_000 + i));
    expect(Math.min(...xs)).toBeGreaterThan(0.84);
    expect(Math.max(...xs)).toBeLessThan(1.16);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.1);
    expect(landIndex(20_123)).toBe(landIndex(20_123));
  });
  it("租金效應：低一點略有幫助，高過 1 快速下滑；新築招租期 0.3 → 1", () => {
    expect(rentEffect(0.9)).toBeGreaterThan(1);
    expect(rentEffect(1)).toBe(1);
    expect(rentEffect(1.2)).toBeLessThan(0.85);
    expect(leaseRamp(0)).toBeCloseTo(0.3);
    expect(leaseRamp(ESTATE.leaseDays)).toBe(1);
    expect(leaseRamp(500)).toBe(1);
  });
  it("季節：3–4 月住宅旺、盛夏商辦淡", () => {
    expect(housingSeason(APR)).toBeGreaterThan(housingSeason(JUL));
    expect(officeSeason(APR)).toBeGreaterThan(officeSeason(day(2027, 8, 10)));
  });
  it("入居率：住宅街住宅最高、郊外商辦很低；有上限；沒建物是 0", () => {
    const old = (l: EstateLot) => occupancyOf(l, APR, 1);
    expect(old(built("town", "housing"))).toBeGreaterThan(0.9);
    expect(old(built("town", "housing"))).toBeLessThanOrEqual(ESTATE.occCap);
    expect(old(built("suburb", "office"))).toBeLessThan(old(built("front", "office")) - 0.1);
    expect(occupancyOf({ id: "x", district: "town" }, APR, 1)).toBe(0);
    // 新築剛完工
    expect(occupancyOf(built("town", "housing", APR), APR, 1)).toBeLessThan(0.3);
  });
  it("租金：駅前＞住宅街＞郊外；超過 1.2 的倍率不再加價", () => {
    const rent = (d: EstateLot["district"]) => potentialRent(built(d, "housing"), 1);
    expect(rent("front")).toBeGreaterThan(rent("town"));
    expect(rent("town")).toBeGreaterThan(rent("suburb"));
    expect(potentialRent(built("town", "housing"), 1.5)).toBe(potentialRent(built("town", "housing"), 1.2));
  });
  it("固定資產稅：地價＋建物造價（含施工中）× 年率 ÷ 360", () => {
    const vac: EstateLot = { id: "a", district: "town" };
    expect(lotTax(vac)).toBeCloseTo((vScale(10_000_000) * ESTATE.taxYear) / 360);
    expect(lotTax({ ...vac, build: { kind: "office", start: 0, due: 9 } })).toBeCloseTo(((vScale(10_000_000) + vScale(35_000_000)) * ESTATE.taxYear) / 360);
  });
});

describe("不動產：每日結算", () => {
  it("沒有地：收支都是 0", () => {
    const r = estateDay(mk([]), ctx(APR));
    expect(r.revenue).toBe(0);
    expect(r.cost).toBe(0);
  });
  it("只有空地：只有稅與管理費，沒有營收", () => {
    const r = estateDay(mk([{ id: "a", district: "front" }]), ctx(APR));
    expect(r.revenue).toBe(0);
    expect(r.cost).toBe(Math.round(ESTATE.fixedCost + lotTax({ id: "a", district: "front" })));
  });
  it("住宅街的住宅：營收＝租金×入居率，成本含稅、維修、折舊（折舊不動現金）", () => {
    const lot = built("town", "housing");
    const r = estateDay(mk([lot]), ctx(APR));
    expect(r.revenue).toBeGreaterThan(vScale(70_000));
    expect(r.revenue).toBeLessThan(vScale(100_000));
    expect(r.noncash).toBe(Math.round(vScale(25_000_000) * ESTATE.depreciation));
    expect(r.cost).toBeGreaterThan(ESTATE.fixedCost);
    expect(r.m.occHouse).toBeGreaterThan(0.9);
    expect(r.m.occOffice).toBe(0);
    expect(r.m.vacancy).toBeGreaterThan(0);
  });
  it("搬家旺季的住宅營收高於盛夏", () => {
    const v = mk([built("town", "housing")]);
    expect(estateDay(v, ctx(APR)).revenue).toBeGreaterThan(estateDay(v, ctx(JUL)).revenue);
  });
  it("租金倍率：略漲比 1.0 賺，漲到上限反而不比 1.0 賺更多", () => {
    const rev = (rent: number) => estateDay(mk([built("town", "housing")], { prices: { rent } }), ctx(day(2027, 5, 10))).revenue;
    expect(rev(1.08)).toBeGreaterThan(rev(1.0));
    expect(rev(1.2)).toBeLessThan(rev(1.08));
    expect(rev(1.5)).toBe(rev(1.2)); // 上限
  });
  it("新築的空置損失：剛完工營收只有成熟的 3 成多", () => {
    const fresh = estateDay(mk([built("town", "housing", APR)]), ctx(APR)).revenue;
    const mature = estateDay(mk([built("town", "housing", APR - 100)]), ctx(APR)).revenue;
    expect(fresh / mature).toBeLessThan(0.4);
    expect(fresh / mature).toBeGreaterThan(0.25);
  });
  it("兩種建物都有：商辦與住宅各自入居率；兩條線都開有管理費", () => {
    const r = estateDay(mk([built("front", "office"), built("town", "housing")]), ctx(APR));
    expect(r.m.occOffice).toBeGreaterThan(0.8);
    expect(r.m.occHouse).toBeGreaterThan(0.9);
  });
  it("年報酬合理：四塊地的組合（含地、固定費）成熟後約 45–75%", () => {
    let rev = 0;
    let cash = 0;
    const set = [built("town", "housing"), built("town", "housing"), built("front", "office"), built("front", "housing")];
    const v = mk(set);
    for (let i = 0; i < 360; i++) {
      const r = estateDay(v, ctx(APR + i));
      rev += r.revenue;
      cash += r.cost - (r.noncash ?? 0);
    }
    const invest = 4 * 0 + vScale(10e6 * 2 + 16e6 * 2 + 25e6 * 3 + 35e6);
    const roi = (rev - cash) / invest;
    expect(roi).toBeGreaterThan(0.45);
    expect(roi).toBeLessThan(0.75);
  });
});

describe("不動產：對商場的影響", () => {
  const fx = (tieUp: number, n: number, occHouse = 0.9) => {
    const lots = Array.from({ length: n }, (_, i) => ({ ...built("town", "housing"), id: `h${i}` }));
    const v = mk(lots, { last: { day: 0, revenue: 1, cost: 1, m: { occHouse } } }, tieUp);
    return ESTATE_SPEC.fx!(v, 9);
  };
  it("沒簽約、沒有住宅、入居率不到一半：沒有加成", () => {
    expect(fx(0, 2)).toEqual({});
    expect(fx(2, 0)).toEqual({});
    expect(fx(2, 2, 0.3)).toEqual({});
  });
  it("標準 +1%、加強 +2%（兩棟住宅起拿滿），一棟打對折，上限 +3%", () => {
    expect(fx(1, 2).localTraffic).toBeCloseTo(1.01);
    expect(fx(2, 2).localTraffic).toBeCloseTo(1.02);
    expect(fx(2, 1).localTraffic).toBeCloseTo(1.01);
    expect(fx(2, 9).localTraffic!).toBeLessThanOrEqual(1 + ESTATE.fxCap);
  });
});

describe("不動產：縣別行情與私鐵連動", () => {
  const at = (pref: PrefId, district: EstateLot["district"] = "town", building: EstateLot["building"] = "housing"): EstateLot => ({ id: `x-${pref}`, district, building, since: 0, pref });
  it("地價依縣：東京最貴、郊縣最便宜；租金跟地價的平方根、造價只小幅跟著漲", () => {
    expect(prefLand("tokyo")).toBeGreaterThan(prefLand("osaka"));
    expect(prefLand("akita")).toBeLessThan(prefLand("miyagi"));
    expect(prefLand(undefined)).toBe(1);
    expect(lotCostOf("front", "tokyo")).toBe(Math.round(vScale(16_000_000) * 1.9));
    expect(prefRent("tokyo")).toBeCloseTo(Math.sqrt(1.9));
    expect(buildCostOf("housing", "tokyo")).toBeLessThan(vScale(25_000_000) * 1.35);
    expect(buildCostOf("housing", "akita")).toBeLessThan(vScale(25_000_000));
    expect(prefName("osaka")).toBe("大阪府");
    expect(isPref("tokyo")).toBe(true);
    expect(isPref("atlantis")).toBe(false);
  });
  it("各縣地價指數的相位錯開，但仍在 0.84–1.16", () => {
    expect(landIndex(20_000, "tokyo")).not.toBe(landIndex(20_000, "osaka"));
    for (const p of ["tokyo", "akita", "okinawa"] as const) for (let i = 0; i < 400; i += 7) expect(landIndex(20_000 + i, p)).toBeGreaterThan(0.84);
    expect(landIndex(20_000)).toBe(landIndex(20_000, undefined));
  });
  it("私鐵加成：駅前每座 +2%（上限 10%）、住宅街 +1%（上限 5%）、郊外 0；要有縣才算", () => {
    expect(railBonus({ district: "front", pref: "osaka" }, { osaka: 3 })).toBeCloseTo(0.06);
    expect(railBonus({ district: "front", pref: "osaka" }, { osaka: 9 })).toBeCloseTo(0.1);
    expect(railBonus({ district: "town", pref: "osaka" }, { osaka: 9 })).toBeCloseTo(0.05);
    expect(railBonus({ district: "suburb", pref: "osaka" }, { osaka: 9 })).toBe(0);
    expect(railBonus({ district: "front", pref: "kyoto" }, { osaka: 9 })).toBe(0);
    expect(railBonus({ district: "front" }, { osaka: 9 })).toBe(0);
  });
  it("租金乘上私鐵加成；每日結算把加成金額記在 railBoost，沒有車站＝0", () => {
    const lot = at("osaka", "front", "office");
    const plain = potentialRent(lot, 1);
    expect(potentialRent(lot, 1, { osaka: 2 })).toBeCloseTo(plain * 1.04);
    const v = mk([lot]);
    const base = estateDay(v, ctx(APR));
    const linked = estateDay(v, { ...ctx(APR), railStations: { osaka: 5 } });
    expect(base.m.railBoost).toBe(0);
    expect(linked.m.railBoost).toBeGreaterThan(0);
    expect(linked.revenue).toBeGreaterThan(base.revenue);
  });
  it("railStationsByPref：只算 rail 事業（含 rail#2）營運中的車站，同縣累計", () => {
    const rail = (line: string, stations: string[]): GState => ({ since: 0, assets: { tracks: 3, stations: stations.length }, prices: {}, xp: {}, hist: [], profit: 0, deep: { rail: { line, segs: 3, nodes: stations } } }) as unknown as GState;
    const by = railStationsByPref({ rail: rail("kotou", ["kotou.0", "kotou.1"]), "rail#2": rail("ikoma", ["ikoma.0"]), estate: mk([]) });
    const total = Object.values(by).reduce((s, n) => s + (n ?? 0), 0);
    expect(total).toBe(3);
    expect(railStationsByPref(undefined)).toEqual({});
  });
  it("同條件下：大城市租金比郊縣高，但報酬率沒有一面倒（見 estatesweep）", () => {
    const rev = (pref: PrefId) => estateDay(mk([at(pref)]), ctx(APR)).revenue;
    expect(rev("tokyo")).toBeGreaterThan(rev("miyagi"));
    expect(rev("miyagi")).toBeGreaterThan(rev("akita"));
  });
});
