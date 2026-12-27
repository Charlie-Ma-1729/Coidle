import "../../../../shared/src/game/testDurations";
import { describe, expect, it } from "vitest";
import { initEnergyDeep, siteApply, unitBuild, energyDaily, type EnergyEnv } from "../../../../shared/src/game/deep/energyCore";
import { hitObject, HORIZON, MAP_H, MAP_W, ROAD_Y, YARD, batteryDay, layoutSite, priceTone, seasonOf, siteDayFracs, wirePoints } from "./EnergyMapModel";

const START = Math.floor(Date.UTC(2027, 3, 1) / 86_400_000);
const mkSite = (pool = "s_koga", type: "solar" | "wind" = "solar", n = 8) => {
  let cash = 1e10;
  const env: EnergyEnv = { seed: 1, salt: 5, cash: () => cash, pay: (x) => void (cash -= x), credit: (x) => void (cash += x) };
  const e = initEnergyDeep();
  e.rank = 3;
  siteApply(e, env, { pool }, START);
  unitBuild(e, env, { site: pool, type, n }, START);
  unitBuild(e, env, { site: pool, type: "battery", n: 2 }, START);
  for (let d = START; d < START + 70; d++) energyDaily(e, env, d);
  return e.sites[0]!;
};

describe("電力場景的純計算", () => {
  it("版面：機組都在畫面內、太陽能板落在院區，植被不壓院區與道路", () => {
    const L = layoutSite(mkSite(), 3);
    expect(L.panels.length).toBe(8);
    for (const p of L.panels) {
      expect(p.x).toBeGreaterThan(YARD.x);
      expect(p.x).toBeLessThan(YARD.x + YARD.w);
      expect(p.y).toBeGreaterThan(YARD.y);
      expect(p.y).toBeLessThan(YARD.y + YARD.h);
    }
    expect(L.containers.length).toBe(2);
    expect(L.pylons.length).toBeGreaterThanOrEqual(3);
    expect(L.town.length).toBeGreaterThan(4);
    for (const q of L.props) {
      expect(q.x).toBeGreaterThanOrEqual(0);
      expect(q.x).toBeLessThanOrEqual(MAP_W);
      expect(q.y).toBeGreaterThan(HORIZON);
      expect(q.y).toBeLessThan(ROAD_Y);
      expect(q.x > YARD.x - 6 && q.x < YARD.x + YARD.w + 6 && q.y > YARD.y - 6 && q.y < YARD.y + YARD.h + 6).toBe(false);
    }
    expect(L.props.length).toBeGreaterThan(20); // 不留大片空白
  });
  it("風機立在院區內；空場址也有電塔與小鎮", () => {
    const L = layoutSite(mkSite("s_kirigamine", "wind", 5), 1);
    expect(L.turbines.length).toBe(5);
    for (const t of L.turbines) expect(t.y).toBeGreaterThan(YARD.y);
    const empty = layoutSite(undefined, 1);
    expect(empty.panels.length).toBe(0);
    expect(empty.pylons.length).toBe(3);
    expect(MAP_H).toBeGreaterThan(0);
  });
  it("太陽能出力：夜間 0、白天 > 0，比例在 0–1", () => {
    const f = siteDayFracs(mkSite(), START + 40).get("solar")!;
    expect(f.hours[1]).toBe(0);
    expect(Math.max(...f.hours)).toBeGreaterThan(0);
    for (const x of f.hours) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(1);
    }
  });
  it("蓄電套利：最便宜的時段充、最貴的時段放", () => {
    const s = mkSite();
    s.battery!.mode = "arb";
    const spot = Array.from({ length: 24 }, (_, h) => (h === 3 ? 5 : h === 19 ? 40 : 20));
    const b = batteryDay(s, spot);
    expect(b[3]!.mode).toBe("charge");
    expect(b[19]!.mode).toBe("discharge");
    s.battery!.mode = "idle";
    expect(batteryDay(s, spot).every((x) => x.mode === "idle")).toBe(true);
  });
  it("季節、價格色、電線下垂", () => {
    expect(seasonOf(START + 100)).toBe(2);
    expect(priceTone(10, 20)).not.toBe(priceTone(30, 20));
    const pts = wirePoints({ a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, sag: 4 });
    expect(Math.max(...pts.map((p) => p.y))).toBeGreaterThan(3);
    expect(pts[0]!.y).toBe(0);
  });
});


describe("場景點擊與自訂時段", () => {
  it("點到貨櫃回 battery、點空地回 null", () => {
    const L = layoutSite(undefined, 1);
    L.containers.push({ x: 100, y: 100 });
    expect(hitObject(L, 110, 105)).toBe("battery");
    expect(hitObject(L, 5, 5)).toBeNull();
  });
  it("有自訂時段就照自訂的充放", () => {
    const site = { battery: { n: 1, soh: 1, mode: "arb", chargeHours: [2], dischargeHours: [20] } } as never;
    const day = batteryDay(site, new Array(24).fill(10));
    expect(day.flatMap((h, i) => (h.mode === "idle" ? [] : [`${i}${h.mode}`]))).toEqual(["2charge", "20discharge"]);
  });
});

