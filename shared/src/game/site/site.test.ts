import { describe, expect, it } from "vitest";
import { PERSONAS } from "../data";
import { PREF_IDS } from "../geo/prefectures";
import { STATIONS, STATION_BY_ID } from "./stations";
import { SITE, SITE_MIX, STATION_CAPACITY_TOTAL, siteDistance, siteDistanceCoef, siteMix, siteMonthlyRent, siteMoveCost, siteOf, siteTraffic, stationZone } from "./site";
import { ZONE_OF_PREF } from "./zones";

const st = (id: string) => STATION_BY_ID[id]!;

describe("站表", () => {
  it("160 站、id 不重複、分級分佈與容量", () => {
    expect(STATIONS.length).toBe(160);
    expect(new Set(STATIONS.map((s) => s.id)).size).toBe(160);
    expect(new Set(STATIONS.map((s) => s.name)).size).toBe(160);
    const n = (t: string) => STATIONS.filter((s) => s.tier === t).length;
    expect([n("xl"), n("l"), n("m"), n("s")]).toEqual([8, 24, 64, 64]);
    expect(STATION_CAPACITY_TOTAL).toBe(328);
  });
  it("除沖繩外每個都道府縣至少 1 站，且每站都有氣候區", () => {
    for (const p of PREF_IDS) {
      if (p === "okinawa") expect(STATIONS.some((s) => s.pref === p)).toBe(false);
      else expect(STATIONS.some((s) => s.pref === p), p).toBe(true);
    }
    for (const s of STATIONS) expect(stationZone(s), s.id).toBeTruthy();
    expect(Object.keys(ZONE_OF_PREF).length).toBe(46);
  });
  it("站型都有客群權重", () => {
    for (const s of STATIONS) expect(SITE_MIX[s.type]).toBeTruthy();
  });
});

describe("位置係數", () => {
  it("沒有位置＝全中性", () => {
    expect(siteOf(undefined)).toBeUndefined();
    expect(siteTraffic(undefined)).toBe(1);
    for (const v of Object.values(siteMix(undefined))) expect(v).toBe(1);
    expect(siteMonthlyRent(1e6, undefined, 10)).toBe(0);
  });
  it("客流以容量加權平均＝1，大站高於小站", () => {
    const mean = STATIONS.reduce((a, s) => a + siteTraffic(s) * (s.tier === "xl" ? 5 : s.tier === "l" ? 4 : s.tier === "m" ? 2 : 1), 0) / STATION_CAPACITY_TOTAL;
    expect(mean).toBeCloseTo(1, 6);
    expect(siteTraffic(st("tokyo"))).toBeGreaterThan(siteTraffic(st("saga")));
  });
  it("客群組成只改比例、不改總量", () => {
    const total = PERSONAS.reduce((a, p) => a + p.dailyBase, 0);
    for (const s of [st("tokyo"), st("kyoto"), st("kansai-airport"), st("shin-imamiya"), st("kichijoji")]) {
      const m = siteMix(s);
      expect(PERSONAS.reduce((a, p) => a + p.dailyBase * m[p.id], 0)).toBeCloseTo(total, 6);
    }
    expect(siteMix(st("kyoto")).tourist).toBeGreaterThan(siteMix(st("omiya")).tourist);
    expect(siteMix(st("kichijoji")).student).toBeGreaterThan(1);
  });
  it("距離四級與係數", () => {
    expect(siteDistance(st("tokyo"), st("tokyo"))).toBe("same");
    expect(siteDistance(st("tokyo"), st("shinjuku"))).toBe("metro");
    expect(siteDistance(st("tokyo"), st("utsunomiya"))).toBe("zone");
    expect(siteDistance(st("tokyo"), st("hakata"))).toBe("far");
    expect(siteDistance(st("nagano"), st("kanazawa"))).toBe("zone");
    expect(siteDistanceCoef("compete", st("tokyo"), st("hakata"))).toBeLessThan(siteDistanceCoef("compete", st("tokyo"), st("shinjuku")));
  });
  it("月租：大站＞小站、擁擠加成、搬遷費", () => {
    expect(siteMonthlyRent(1e6, st("tokyo"), 100)).toBeGreaterThan(siteMonthlyRent(1e6, st("saga"), 100) * 3);
    expect(siteMonthlyRent(1e6, st("tokyo"), 100, 2)).toBeGreaterThan(siteMonthlyRent(1e6, st("tokyo"), 100, 0));
    expect(siteMoveCost(1e9)).toBe(1e9 * SITE.move.valuePct);
  });
});
