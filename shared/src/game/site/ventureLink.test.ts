import { describe, expect, it } from "vitest";
import { BASE_STATIONS as STATIONS } from "./stations";
import { stationCapacity } from "./site";
import { hotelNearMult, siteVentureMult, tenderLocalBonus } from "./ventureLink";

describe("事業連動（7.5h）", () => {
  it("沒有位置或沒有連動的事業＝1", () => {
    expect(siteVentureMult("hotel", undefined, 4)).toBe(1);
    expect(siteVentureMult("staffing", { station: "tokyo" }, 4)).toBe(1);
  });
  it.each(["hotel", "rail", "ads", "energy", "estate", "talent"])("%s：容量與月份加權平均＝1，且各站有差異", (kind) => {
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

describe("事業連動補完（7.5）", () => {
  it("不動產、藝人場地、廣告：沒位置＝1；有位置容量加權平均約 1", () => {
    for (const k of ["estate", "talent", "ads"]) {
      expect(siteVentureMult(k, undefined, 1)).toBe(1);
      let sum = 0;
      let w = 0;
      for (const st of STATIONS) {
        const cap = stationCapacity(st);
        for (let m = 1; m <= 12; m++) {
          sum += siteVentureMult(k, { station: st.id }, m) * cap;
          w += cap;
        }
      }
      expect(sum / w).toBeCloseTo(1, 5);
    }
  });
  it("旅館選址：同縣 +6%、同區 +3%、其他或沒位置 1", () => {
    expect(hotelNearMult({ station: "shinjuku" }, "東京都")).toBe(1.06);
    expect(hotelNearMult({ station: "shinjuku" }, "神奈川縣")).toBe(1.03);
    expect(hotelNearMult({ station: "shinjuku" }, "兵庫縣")).toBe(1);
    expect(hotelNearMult(undefined, "兵庫縣")).toBe(1);
  });
  it("標案在地加成：同縣 +8、同區 +4、沒位置 0", () => {
    expect(tenderLocalBonus({ station: "tokyo" }, "tokyo")).toBe(8);
    expect(tenderLocalBonus({ station: "tokyo" }, "kanagawa")).toBe(4);
    expect(tenderLocalBonus({ station: "tokyo" }, "osaka")).toBe(0);
    expect(tenderLocalBonus(undefined, "osaka")).toBe(0);
  });
});
