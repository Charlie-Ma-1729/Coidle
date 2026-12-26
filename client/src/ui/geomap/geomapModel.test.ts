import { describe, expect, it } from "vitest";
import { GEO_PREF_BY_ID, makeProjection, viewJapan } from "@coidle/shared";
import {
  SCALES, allocMovers, choroplethDomain, colorScale, curveAngle, curvePoint, distToCurve, kmToPx, layoutLabels, linkCurve, linkWidth, moverCount, moverT,
  nightAmount, project, resolveEnd, resolveFills, toNum, weatherCount,
} from "./geomapModel";
import { GEOMAP_CAPS, type GeoPin } from "./types";

describe("色階與資料層", () => {
  it("toNum 接受數字、#rrggbb、#rgb", () => {
    expect(toNum(0x123456)).toBe(0x123456);
    expect(toNum("#ff0000")).toBe(0xff0000);
    expect(toNum("#0f0")).toBe(0x00ff00);
    expect(toNum("壞掉", 7)).toBe(7);
  });
  it("shortage 色階：過剩偏藍、缺電偏紅，端點等於停靠點", () => {
    const lo = colorScale("shortage", 0);
    const hi = colorScale("shortage", 1);
    expect(lo).toBe(SCALES.shortage[0]!.color);
    expect(hi).toBe(SCALES.shortage.at(-1)!.color);
    expect(lo & 255).toBeGreaterThan((lo >> 16) & 255);
    expect((hi >> 16) & 255).toBeGreaterThan(hi & 255);
    expect(colorScale("heat", NaN)).toBe(SCALES.heat[0]!.color);
  });
  it("resolveFills：資料層上色、明確 fill 優先、整個分組同色", () => {
    const f = resolveFills("power", { tokyo: { fill: 0x00ff00 } }, { values: { kansai: 1, tohoku: 0 }, scale: "shortage", domain: [0, 1] });
    expect(f.osaka.color).toBe(colorScale("shortage", 1));
    expect(f.hyogo.color).toBe(f.osaka.color);
    expect(f.tokyo.color).toBe(0x00ff00);
    expect(f.chiba.color).toBe(0x00ff00);
    expect(f.aomori.color).toBe(colorScale("shortage", 0));
  });
  it("choroplethDomain 預設取最小最大", () => {
    expect(choroplethDomain({ values: { a: 3, b: 9 } })).toEqual({ lo: 3, hi: 9 });
    expect(choroplethDomain({ values: {} })).toEqual({ lo: 0, hi: 1 });
  });
});

describe("連線與移動物件", () => {
  const cv = linkCurve({ x: 0, y: 100 }, { x: 200, y: 100 });
  it("曲線端點正確、中點朝上彎", () => {
    expect(curvePoint(cv, 0)).toEqual({ x: 0, y: 100 });
    expect(curvePoint(cv, 1)).toEqual({ x: 200, y: 100 });
    expect(curvePoint(cv, 0.5).y).toBeLessThan(100);
    expect(cv.len).toBeGreaterThanOrEqual(200);
    expect(Math.abs(curveAngle(cv, 0.5))).toBeLessThan(0.01);
  });
  it("到曲線的距離", () => {
    const m = curvePoint(cv, 0.5);
    expect(distToCurve(m.x, m.y, cv)).toBeLessThan(1);
    expect(distToCurve(m.x, m.y + 50, cv)).toBeGreaterThan(40);
  });
  it("流量越大線越粗、物件越多，並有上限", () => {
    expect(linkWidth(1)).toBeGreaterThan(linkWidth(0.1));
    expect(moverCount(1, 500)).toBeLessThanOrEqual(8);
    expect(moverCount(1, 500)).toBeGreaterThan(moverCount(0.1, 500));
    expect(moverCount(0, 500)).toBe(0);
  });
  it("moverT 在 0–1 循環，同線上的物件均勻錯開", () => {
    for (let i = 0; i < 4; i++) {
      const t = moverT(i, 4, 3.7, 1, 300);
      expect(t).toBeGreaterThanOrEqual(0);
      expect(t).toBeLessThan(1);
    }
    expect(Math.abs(moverT(1, 4, 0, 1, 300) - moverT(0, 4, 0, 1, 300) - 0.25)).toBeLessThan(1e-9);
  });
  it("allocMovers 超過上限就按比例縮", () => {
    const out = allocMovers(Array(200).fill(8));
    expect(out.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(GEOMAP_CAPS.movers);
    expect(allocMovers([1, 2, 3])).toEqual([1, 2, 3]);
  });
  it("resolveEnd：圖釘 id 或座標", () => {
    const pins = new Map<string, GeoPin>([["a", { id: "a", lon: 1, lat: 2 }]]);
    expect(resolveEnd("a", pins)).toEqual({ lon: 1, lat: 2 });
    expect(resolveEnd("zzz", pins)).toBeNull();
    expect(resolveEnd({ lon: 3, lat: 4 }, pins)).toEqual({ lon: 3, lat: 4 });
  });
});

describe("投影輔助、標籤、日夜", () => {
  it("project 會把沖繩放進插圖（落在九州東南的海上，不在真實位置）", () => {
    const p = makeProjection(viewJapan(), 800, 600);
    const real = p.toScreen(127.68, 26.21);
    const inset = project(p, 127.68, 26.21);
    expect(inset.x).toBeGreaterThan(real.x);
    expect(inset.y).toBeLessThan(real.y);
    const osaka = GEO_PREF_BY_ID.osaka;
    expect(project(p, osaka.lon, osaka.lat)).toEqual(p.toScreen(osaka.lon, osaka.lat));
  });
  it("kmToPx 隨縮放變大", () => {
    expect(kmToPx(100, 35, 100)).toBeGreaterThan(0);
    expect(kmToPx(100, 35, 200)).toBeCloseTo(kmToPx(100, 35, 100) * 2, 6);
  });
  it("layoutLabels：優先序高的留下、互相重疊的後者隱藏、強制的一定顯示", () => {
    const shown = layoutLabels([
      { id: "a", x: 100, y: 100, w: 60, h: 14, priority: 5 },
      { id: "b", x: 110, y: 104, w: 60, h: 14, priority: 9 },
      { id: "c", x: 300, y: 100, w: 60, h: 14, priority: 1 },
      { id: "d", x: 100, y: 100, w: 60, h: 14, priority: 0, force: true },
    ]);
    expect(shown.has("d")).toBe(true);
    expect(shown.has("c")).toBe(true);
    expect(shown.has("a")).toBe(false);
    expect(shown.has("b")).toBe(false);
  });
  it("nightAmount：白天 0、深夜 1、黃昏之間漸變", () => {
    expect(nightAmount(undefined)).toBe(0);
    expect(nightAmount(12 * 60)).toBe(0);
    expect(nightAmount(23 * 60)).toBe(1);
    expect(nightAmount(3 * 60)).toBe(1);
    const dusk = nightAmount(18 * 60);
    expect(dusk).toBeGreaterThan(0);
    expect(dusk).toBeLessThan(1);
  });
  it("weatherCount：晴天 0、雨雪有上限", () => {
    expect(weatherCount("clear", 800, 600)).toBe(0);
    expect(weatherCount("rain", 800, 600, 1)).toBeGreaterThan(weatherCount("rain", 800, 600, 0.1));
    expect(weatherCount("rain", 8000, 6000, 1)).toBeLessThanOrEqual(320);
  });
});

describe("站名看得清楚", () => {
  it("放到最大時，任兩站至少相距 30px", () => {
    const scale = fitScale(japanBounds(), 630, 400, 0.04) * MAX_ZOOM;
    const pts = STATIONS.flatMap((s) => {
      const at = stationLonLat(s.id);
      return at ? [{ name: s.name, x: at.lon * scale, y: mercY(at.lat) * scale }] : [];
    });
    const near: string[] = [];
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) if (Math.hypot(pts[i]!.x - pts[j]!.x, pts[i]!.y - pts[j]!.y) < 30) near.push(`${pts[i]!.name}/${pts[j]!.name}`);
    expect(near).toEqual([]);
  });
  it("原位置被佔就改放別處", () => {
    const boxes = [{ id: "a", x: 0, y: 0, w: 40, h: 15, priority: 1 }, { id: "b", x: 0, y: 0, w: 40, h: 15, priority: 0, alts: [{ x: 0, y: -20 }] }];
    expect(layoutLabels(boxes).has("b")).toBe(true);
    expect(boxes[1]!.y).toBe(-20);
  });
});
import { MAX_ZOOM, STATIONS, fitScale, japanBounds, mercY, stationLonLat } from "@coidle/shared";
