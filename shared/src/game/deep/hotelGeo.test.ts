import { describe, expect, it } from "vitest";
import { GEO_PREF_BY_ID } from "../geo/prefectures";
import { validateRegistry, worldEntity } from "../world/entities";
import { SITES, SITE_IDS } from "./hotelData";
import { SITE_SPRINGS } from "./hotelSpa";
import { PROSPECTS_PER_SITE, SITE_GEO, SITE_RIVALS, drillChance, drillResult, geologyOf, parseProspectKey, permitChance, surveyView, wellIncome } from "./hotelGeo";

describe("hotel site map data", () => {
  it("every site sits in a real prefecture, and rivals come from the world registry (which still validates)", () => {
    expect(validateRegistry()).toEqual([]);
    for (const id of SITE_IDS) {
      expect(GEO_PREF_BY_ID[SITE_GEO[id].pref as keyof typeof GEO_PREF_BY_ID]).toBeDefined();
      expect(SITE_RIVALS[id].length).toBeGreaterThanOrEqual(2);
      for (const r of SITE_RIVALS[id]) {
        const e = worldEntity(r);
        expect(e?.roles).toContain("rivalHotel");
      }
    }
  });

  it("geology is a fixed, plausible function of (site, point); the survey view brackets the truth loosely", () => {
    for (const id of SITE_IDS) {
      for (let i = 0; i < PROSPECTS_PER_SITE; i++) {
        const g = geologyOf(id, i);
        expect(geologyOf(id, i)).toEqual(g);
        expect(g.temp).toBeGreaterThanOrEqual(38);
        expect(g.flow).toBeGreaterThanOrEqual(80);
        expect(SITE_SPRINGS[id]).toContain(g.kind);
        const v = surveyView(id, i);
        expect(v.kind).toBe(g.kind);
        expect(g.temp).toBeGreaterThanOrEqual(v.temp[0]);
        expect(g.temp).toBeLessThanOrEqual(v.temp[1]);
        expect(Math.abs(g.lon - SITE_GEO[id].lon)).toBeLessThan(0.3);
      }
    }
    expect(parseProspectKey("arima:2")).toEqual({ site: "arima", i: 2 });
    expect(parseProspectKey("arima:3")).toBeNull();
    expect(parseProspectKey("nowhere:0")).toBeNull();
    expect(SITES.arima.home).toBe(true);
  });

  it("chances are bounded, surveying helps, neighbours hurt; drilling results stay near geology", () => {
    expect(drillChance("arima", true, 0)).toBeGreaterThan(drillChance("arima", false, 0));
    expect(drillChance("arima", true, 3)).toBeLessThan(drillChance("arima", true, 0));
    expect(drillChance("beppu", false, 0)).toBeGreaterThan(drillChance("arima", false, 0));
    expect(permitChance(0, 90)).toBeLessThanOrEqual(0.95);
    expect(permitChance(9, 10)).toBeGreaterThanOrEqual(0.2);
    const g = geologyOf("kusatsu", 1);
    const r = drillResult("kusatsu", 1, true, 0.5, 0.5);
    expect(Math.abs(r.temp - g.temp)).toBeLessThanOrEqual(3);
    expect(r.flow).toBeGreaterThan(g.flow * 0.69);
    expect(wellIncome({ site: "kusatsu", kind: "acid", flow: 150, temp: 70 })).toBeGreaterThan(wellIncome({ site: "kusatsu", kind: "acid", flow: 150, temp: 30 }));
  });
});
