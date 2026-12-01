import { describe, expect, it } from "vitest";
import { STATIONS } from "./stations";
import { stationCapacity } from "./site";
import { siteVentureMult } from "./ventureLink";

describe("事業連動（7.5h）", () => {
  it("沒有位置或沒有連動的事業＝1", () => {
    expect(siteVentureMult("hotel", undefined, 4)).toBe(1);
    expect(siteVentureMult("talent", { station: "tokyo" }, 4)).toBe(1);
  });
  it.each(["hotel", "rail", "ads", "energy"])("%s：容量與月份加權平均＝1，且各站有差異", (kind) => {
    let sum = 0;
    let w = 0;
    const vals: number[] = [];
    for (const st of STATIONS) for (let m = 1; m <= 12; m++) {
      const v = siteVentureMult(kind, { station: st.id }, m);
      sum += v * stationCapacity(st);
      w += stationCapacity(st);
      vals.push(v);
    }
    expect(sum / w).toBeCloseTo(1, 6);
    expect(Math.max(...vals) - Math.min(...vals)).toBeGreaterThan(0.1);
    expect(Math.max(...vals)).toBeLessThan(1.7);
    expect(Math.min(...vals)).toBeGreaterThan(0.5);
  });
});
