import { describe, expect, it } from "vitest";
import { KANSAI_PREFECTURES, PREFECTURE_NAME } from "../world/entities";
import {
  FREQ_BORDER, GEO_POWER_AREAS, GEO_PREFECTURES, GEO_PREF_BY_ID, GEO_REGIONS, KINKI_PREFECTURES, MAX_ZOOM, MIN_ZOOM, PREF_IDS,
  fromMapSpace, groupIdOf, japanBounds, makeProjection, panBy, pointInRing, prefBounds, prefCentroid, prefRings, prefectureAt,
  toMapSpace, viewJapan, viewKinki, viewOfPrefs, zoomAt, type GeoGroup,
} from "./index";

describe("47 都道府縣", () => {
  it("共 47 縣、id 不重複、碼 1–47", () => {
    expect(PREF_IDS.length).toBe(47);
    expect(new Set(GEO_PREFECTURES.map((p) => p.id)).size).toBe(47);
    expect(GEO_PREFECTURES.map((p) => p.code).sort((a, b) => a - b)).toEqual(Array.from({ length: 47 }, (_, i) => i + 1));
  });
  it("沿用 entities.ts 的近畿 id 與名稱", () => {
    for (const k of KANSAI_PREFECTURES) {
      expect(GEO_PREF_BY_ID[k], k).toBeTruthy();
      expect(GEO_PREF_BY_ID[k].zh).toBe(PREFECTURE_NAME[k]);
    }
    expect(KINKI_PREFECTURES.length).toBe(7);
    for (const k of KANSAI_PREFECTURES) expect(KINKI_PREFECTURES).toContain(k);
  });
  it("縣廳座標都在日本一帶，而且落在自己的縣界裡（沖繩用插圖座標）", () => {
    for (const p of GEO_PREFECTURES) {
      expect(p.lon).toBeGreaterThan(122);
      expect(p.lon).toBeLessThan(146);
      expect(p.lat).toBeGreaterThan(24);
      expect(p.lat).toBeLessThan(46);
      const m = toMapSpace(p.lon, p.lat);
      const hit = prefectureAt(m.lon, m.lat);
      expect(hit, `${p.id} 縣廳不在自己的縣界內`).toBe(p.id);
    }
  });
  it("每縣都有多邊形，而且總資料量夠小", () => {
    const rings = prefRings();
    for (const id of PREF_IDS) {
      expect(rings[id].length, id).toBeGreaterThan(0);
      for (const r of rings[id]) expect(r.length).toBeGreaterThanOrEqual(8);
    }
  });
});

describe("分區", () => {
  for (const [group, list] of [["region", GEO_REGIONS], ["power", GEO_POWER_AREAS]] as const) {
    it(`${group}：涵蓋全部縣、不重疊`, () => {
      const seen = new Map<string, string>();
      for (const g of list) {
        expect(g.prefs.length, g.id).toBeGreaterThan(0);
        for (const p of g.prefs) {
          expect(seen.has(p), `${p} 重複於 ${seen.get(p)} 與 ${g.id}`).toBe(false);
          seen.set(p, g.id);
        }
      }
      expect(seen.size).toBe(47);
      for (const id of PREF_IDS) expect(groupIdOf(group as GeoGroup, id)).toBe(seen.get(id));
    });
  }
  it("八大地方與十個電力管內", () => {
    expect(GEO_REGIONS.length).toBe(8);
    expect(GEO_POWER_AREAS.length).toBe(10);
  });
  it("電力：東電以東 50Hz、中部以西 60Hz", () => {
    const hz = (id: string) => GEO_POWER_AREAS.find((a) => a.id === id)!.hz;
    for (const id of ["hokkaido", "tohoku", "tokyo"]) expect(hz(id)).toBe(50);
    for (const id of ["chubu", "hokuriku", "kansai", "chugoku", "shikoku", "kyushu", "okinawa"]) expect(hz(id)).toBe(60);
    expect(GEO_PREF_BY_ID.niigata.power).toBe("tohoku");
    expect(GEO_PREF_BY_ID.yamanashi.power).toBe("tokyo");
    expect(GEO_PREF_BY_ID.osaka.power).toBe("kansai");
    expect(FREQ_BORDER.length).toBeGreaterThan(3);
  });
});

describe("點在多邊形內", () => {
  it("大阪、東京、札幌的縣廳落在自己的縣", () => {
    expect(prefectureAt(135.52, 34.686)).toBe("osaka");
    expect(prefectureAt(139.692, 35.69)).toBe("tokyo");
    expect(prefectureAt(141.347, 43.064)).toBe("hokkaido");
    expect(prefectureAt(135.756, 35.021)).toBe("kyoto");
  });
  it("海上與太平洋是 null；沖繩要用插圖座標", () => {
    expect(prefectureAt(150, 30)).toBeNull();
    expect(prefectureAt(134.2, 33.0)).toBeNull();
    const m = toMapSpace(127.681, 26.212);
    expect(m.lon).toBeCloseTo(135.18, 1);
    expect(prefectureAt(m.lon, m.lat)).toBe("okinawa");
    expect(prefectureAt(127.681, 26.212)).toBeNull();
  });
  it("pointInRing 基本款", () => {
    const sq = Float64Array.from([0, 0, 4, 0, 4, 4, 0, 4]);
    expect(pointInRing(2, 2, sq)).toBe(true);
    expect(pointInRing(5, 2, sq)).toBe(false);
  });
  it("重心在自己的範圍框內", () => {
    for (const id of PREF_IDS) {
      const c = prefCentroid(id);
      const b = prefBounds(id);
      expect(c.lon).toBeGreaterThanOrEqual(b.minLon);
      expect(c.lon).toBeLessThanOrEqual(b.maxLon);
      expect(c.lat).toBeGreaterThanOrEqual(b.minLat);
      expect(c.lat).toBeLessThanOrEqual(b.maxLat);
    }
  });
});

describe("投影與視角", () => {
  it("來回轉換一致", () => {
    const p = makeProjection(viewJapan(), 800, 600);
    const s = p.toScreen(135.5, 34.7);
    const b = p.toLonLat(s.x, s.y);
    expect(b.lon).toBeCloseTo(135.5, 6);
    expect(b.lat).toBeCloseTo(34.7, 6);
  });
  it("全日本視角放得下整個日本，北在上、東在右", () => {
    const w = 800;
    const h = 600;
    const p = makeProjection(viewJapan(), w, h);
    const b = japanBounds();
    const tl = p.toScreen(b.minLon, b.maxLat);
    const br = p.toScreen(b.maxLon, b.minLat);
    expect(tl.x).toBeGreaterThanOrEqual(0);
    expect(tl.y).toBeGreaterThanOrEqual(0);
    expect(br.x).toBeLessThanOrEqual(w);
    expect(br.y).toBeLessThanOrEqual(h);
    const sap = p.toScreen(141.3, 43.06);
    const nah = p.toScreen(135.5, 34.7);
    expect(sap.y).toBeLessThan(nah.y);
    expect(sap.x).toBeGreaterThan(nah.x);
  });
  it("近畿特寫比全日本放大很多，大阪在中間附近", () => {
    const p = makeProjection(viewKinki(), 1000, 700);
    const o = p.toScreen(135.52, 34.686);
    expect(Math.abs(o.x - 500)).toBeLessThan(150);
    expect(Math.abs(o.y - 350)).toBeLessThan(150);
    expect(viewKinki().zoom).toBeGreaterThan(4);
  });
  it("viewOfPrefs 會把指定縣框進畫面", () => {
    const v = viewOfPrefs(KINKI_PREFECTURES, 900, 600);
    const p = makeProjection(v, 900, 600);
    for (const id of KINKI_PREFECTURES) {
      const b = prefBounds(id);
      const a = p.toScreen(b.minLon, b.maxLat);
      const z = p.toScreen(b.maxLon, b.minLat);
      expect(a.x).toBeGreaterThanOrEqual(-1);
      expect(a.y).toBeGreaterThanOrEqual(-1);
      expect(z.x).toBeLessThanOrEqual(901);
      expect(z.y).toBeLessThanOrEqual(601);
    }
  });
  it("縮放以游標為中心：游標下的地理位置不動，縮放有上下限", () => {
    const v = viewJapan();
    const p0 = makeProjection(v, 800, 600);
    const g = p0.toLonLat(600, 200);
    const v2 = zoomAt(v, 800, 600, 600, 200, 2);
    const s = makeProjection(v2, 800, 600).toScreen(g.lon, g.lat);
    expect(s.x).toBeCloseTo(600, 3);
    expect(s.y).toBeCloseTo(200, 3);
    expect(v2.zoom).toBeCloseTo(2, 6);
    expect(zoomAt(v, 800, 600, 400, 300, 1e6).zoom).toBe(MAX_ZOOM);
    expect(zoomAt(v, 800, 600, 400, 300, 1e-6).zoom).toBe(MIN_ZOOM);
  });
  it("拖曳往右 → 地圖中心往西", () => {
    const v = viewJapan();
    const v2 = panBy(v, 800, 600, 100, 0);
    expect(v2.lon).toBeLessThan(v.lon);
  });
  it("沖繩插圖座標可以還原", () => {
    const m = toMapSpace(127.7, 26.5);
    const r = fromMapSpace(m.lon, m.lat);
    expect(r.lon).toBeCloseTo(127.7, 6);
    expect(r.lat).toBeCloseTo(26.5, 6);
    expect(fromMapSpace(135.5, 34.7)).toEqual({ lon: 135.5, lat: 34.7 });
  });
});
