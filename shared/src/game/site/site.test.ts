import { describe, expect, it } from "vitest";
import { PERSONAS } from "../data";
import { PREF_IDS } from "../geo/prefectures";
import { BASE_STATIONS as STATIONS, STATIONS as ALL, STATION_BY_ID } from "./stations";
import { EXTRA_STATIONS } from "./stationsExtra";
import { SITE, SITE_MIX, siteDistance, siteDistanceCoef, siteMix, siteMonthlyRent, siteMoveCost, siteOf, siteTraffic, stationZone, stationCapacity } from "./site";
import { ZONE_OF_PREF } from "./zones";

const st = (id: string) => STATION_BY_ID[id]!;

describe("站表", () => {
  it("160 站、id 不重複、分級分佈與容量", () => {
    expect(STATIONS.length).toBe(160);
    expect(new Set(STATIONS.map((s) => s.id)).size).toBe(160);
    expect(new Set(STATIONS.map((s) => s.name)).size).toBe(160);
    const n = (t: string) => STATIONS.filter((s) => s.tier === t).length;
    expect([n("xl"), n("l"), n("m"), n("s")]).toEqual([8, 24, 64, 64]);
    expect(STATIONS.reduce((a, x) => a + stationCapacity(x), 0)).toBe(328);
  });
  it("除沖繩外每個都道府縣至少 1 站，且每站都有氣候區", () => {
    for (const p of PREF_IDS) {
      if (p === "okinawa") expect(STATIONS.some((s) => s.pref === p)).toBe(false); // 原本的 160 站沒有沖繩
      else expect(STATIONS.some((s) => s.pref === p), p).toBe(true);
    }
    for (const s of STATIONS) expect(stationZone(s), s.id).toBeTruthy();
    expect(Object.keys(ZONE_OF_PREF).length).toBe(47);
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
    const mean = STATIONS.reduce((a, s) => a + siteTraffic(s) * (s.tier === "xl" ? 5 : s.tier === "l" ? 4 : s.tier === "m" ? 2 : 1), 0) / STATIONS.reduce((a, x) => a + stationCapacity(x), 0);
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
    expect(siteMonthlyRent(1e6, st("tokyo"), 100)).toBeGreaterThan(siteMonthlyRent(1e6, st("saga"), 100) * 2.5);
    expect(siteMonthlyRent(1e6, st("tokyo"), 100)).toBeLessThan(siteMonthlyRent(1e6, st("saga"), 100) * 5);
    expect(siteMonthlyRent(1e6, st("tokyo"), 100, 2)).toBeGreaterThan(siteMonthlyRent(1e6, st("tokyo"), 100, 0));
    expect(siteMoveCost(1e9)).toBe(1e9 * SITE.move.valuePct);
    expect(siteMoveCost(1e6, 1e6)).toBe(SITE.move.profitDays * 1e6); // 利潤高的商場以利潤計
    expect(siteMoveCost(1e9, 1e6)).toBe(1e9 * SITE.move.valuePct); // 估值高的以估值計
  });
});

import { dayWeather, weatherAt, weatherNow } from "../weather";
import { SITE_ZONE_IDS, zoneOfSite, zoneTouristSeason } from "./zones";

describe("區域天氣（7.5b）", () => {
  const days = Array.from({ length: 720 }, (_, i) => 20000 + i);
  it("沒給區域＝與舊版逐位元相同（全國基準）；各區有自己的天氣系統", () => {
    for (const d of days) {
      expect(dayWeather(d, undefined)).toEqual(dayWeather(d));
      expect(weatherAt(d, 9, undefined)).toEqual(weatherAt(d, 9));
    }
  });
  it("各區天氣不同：北海道較冷、九州較暖、颱風天數九州＞北海道", () => {
    const avg = (z: Parameters<typeof dayWeather>[1]) => days.reduce((a, d) => a + dayWeather(d, z).temp, 0) / days.length;
    expect(avg("hk")).toBeLessThan(avg("kt") - 4);
    expect(avg("ky")).toBeGreaterThan(avg("kt") + 2);
    const storms = (z: Parameters<typeof dayWeather>[1]) => days.filter((d) => dayWeather(d, z).typhoon !== undefined).length;
    expect(storms("ky")).toBeGreaterThan(storms("hk"));
    expect(new Set(SITE_ZONE_IDS.map((z) => days.map((d) => dayWeather(d, z).temp).join())).size).toBe(SITE_ZONE_IDS.length);
  });
  it("weatherNow 依商場所在站；沒有位置與舊版相同", () => {
    const base = { tick: 288 * 20100 + 100, modifiers: [] as never[] };
    expect(weatherNow(base)).toEqual(weatherAt(20100, Math.floor(((base.tick % 288) / 288) * 24)));
    const hk = { ...base, site: { station: "sapporo", since: 0 } };
    expect(weatherNow(hk).temp).toBe(weatherAt(20100, Math.floor(((base.tick % 288) / 288) * 24), "hk").temp);
    expect(zoneOfSite(hk.site)).toBe("hk");
    expect(zoneOfSite(undefined)).toBeUndefined();
  });
  it("觀光季節：高峰月份才有加成，無區域＝1", () => {
    expect(zoneTouristSeason(undefined, 4)).toBe(1);
    expect(zoneTouristSeason("kt", 4)).toBeGreaterThan(1);
    expect(zoneTouristSeason("kt", 9)).toBe(1);
  });
});

describe("擴張地區（docs/map-expansion.md）", () => {
  it("站名與 id 不重複、都有氣候區與座標；超小站客流遠低於小站", () => {
    expect(new Set(ALL.map((s) => s.id)).size).toBe(ALL.length);
    for (const st of EXTRA_STATIONS) {
      expect(stationZone(st), st.id).toBeTruthy();
      expect(st.lat, st.id).toBeGreaterThan(0);
      expect(st.name.length, st.id).toBeGreaterThan(0);
    }
    expect(siteTraffic(ALL.find((s) => s.tier === "xs"))).toBeLessThan(siteTraffic(ALL.find((s) => s.tier === "s")) / 2);
  });
});
