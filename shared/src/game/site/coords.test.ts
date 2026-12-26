import { describe, expect, it } from "vitest";
import { BASE_STATIONS as STATIONS } from "./stations";
import { STATION_COORD, mixOverlap, nearestMalls, stationKm, stationLonLat } from "./coords";
import { prefectureAt } from "../geo/shapes";
import { siteMix } from "./site";

describe("車站座標與最近的商場", () => {
  it("160 站都有座標，且落在日本範圍內", () => {
    for (const st of STATIONS) {
      const c = STATION_COORD[st.id];
      expect(c, st.id).toBeTruthy();
      expect(c![0]).toBeGreaterThan(30);
      expect(c![0]).toBeLessThan(46);
      expect(c![1]).toBeGreaterThan(128);
      expect(c![1]).toBeLessThan(146);
    }
  });
  it("距離合理：東京—新宿約 6–8 km、東京—大阪約 400 km、同站 0", () => {
    expect(stationKm("tokyo", "shinjuku")!).toBeGreaterThan(5);
    expect(stationKm("tokyo", "shinjuku")!).toBeLessThan(9);
    expect(stationKm("tokyo", "osaka")!).toBeGreaterThan(380);
    expect(stationKm("tokyo", "osaka")!).toBeLessThan(420);
    expect(stationKm("tokyo", "tokyo")).toBe(0);
    expect(stationKm("tokyo", "nope")).toBeUndefined();
  });
  it("取實際距離最近的幾間：不看縣界、排除自己與沒位置的", () => {
    const all = [
      { key: "m:1", station: "tokyo" },
      { key: "m:2", station: "shinjuku" },
      { key: "m:3", station: "yokohama" },
      { key: "m:4", station: "osaka" },
      { key: "m:5" },
      { key: "m:6", station: "tokyo" },
    ];
    const r = nearestMalls("m:1", "tokyo", all, 3);
    expect(r.map((h) => h.entry.key)).toEqual(["m:6", "m:2", "m:3"]);
    expect(nearestMalls("m:1", undefined, all)).toEqual([]);
  });
  it("客群重疊度：同站型最高、觀光與學園較低", () => {
    const tour = siteMix(STATIONS.find((s) => s.type === "tour"));
    const campus = siteMix(STATIONS.find((s) => s.type === "campus"));
    expect(mixOverlap(tour, tour)).toBeCloseTo(1, 5);
    expect(mixOverlap(tour, campus)).toBeLessThan(0.9);
  });
});

describe("地圖圖釘位置", () => {
  it("圖釘就在車站座標上；同站第 2 座起繞站錯開但不超過 5 公里", () => {
    expect(stationLonLat("tokyo")).toEqual({ lon: STATION_COORD.tokyo![1], lat: STATION_COORD.tokyo![0] });
    expect(stationLonLat("不存在")).toBeUndefined();
    for (let k = 1; k <= 6; k++) {
      const p = stationLonLat("shinjuku", k)!;
      const a = STATION_COORD.shinjuku!;
      expect(Math.hypot((p.lon - a[1]) * 0.82, p.lat - a[0]) * 111).toBeLessThan(5);
      expect(p).not.toEqual(stationLonLat("shinjuku", k - 1));
    }
  });
  it("車站座標落在所屬縣內（臨海填海地、縣界簡化造成的少數站除外）", () => {
    const off = new Set(["kansai-airport", "miyajimaguchi", "karuizawa", "shingu"]);
    for (const s of STATIONS) if (!off.has(s.id)) expect(prefectureAt(STATION_COORD[s.id]![1], STATION_COORD[s.id]![0]), s.id).toBe(s.pref);
  });
});
