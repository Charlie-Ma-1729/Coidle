import { describe, expect, it } from "vitest";
import { dayOfYmd } from "../calendar";
import { PERSONAS } from "../data";
import { SITE_ZONE_IDS } from "./zones";
import { START_HEAT_BY_TYPE, regionEvents, regionLabel, regionTraffic } from "./regionCalendar";

const d = (m: number, dd: number) => dayOfYmd(2027, m, dd);

describe("區域日曆（7.5）", () => {
  it("沒有位置：沒有任何區域活動、倍率全 1", () => {
    for (let day = d(1, 1); day < d(1, 1) + 400; day++) {
      expect(regionEvents(day, undefined)).toEqual([]);
      for (const p of PERSONAS) expect(regionTraffic(day, undefined, p.id)).toBe(1);
    }
  });
  it("櫻花前線由南向北：同一天九州已開、北海道還沒；北海道最晚", () => {
    expect(regionEvents(d(3, 25), "ky").some((e) => e.id === "sakura")).toBe(true);
    expect(regionEvents(d(3, 25), "hk").some((e) => e.id === "sakura")).toBe(false);
    expect(regionEvents(d(5, 5), "hk").some((e) => e.id === "sakura")).toBe(true);
    expect(regionEvents(d(5, 5), "ky").some((e) => e.id === "sakura")).toBe(false);
  });
  it("滑雪季只在雪國；跨年的期間也算", () => {
    expect(regionEvents(d(1, 10), "hs").some((e) => e.id === "ski")).toBe(true);
    expect(regionEvents(d(12, 28), "hs").some((e) => e.id === "ski")).toBe(true);
    expect(regionEvents(d(1, 10), "ky").some((e) => e.id === "ski")).toBe(false);
    expect(regionLabel(d(2, 6), "hk")).toContain("雪祭");
  });
  it("倍率有上限、平均全年影響小（各區各客群全年平均 < +8%）", () => {
    for (const z of SITE_ZONE_IDS) {
      for (const p of PERSONAS) {
        let sum = 0;
        for (let day = d(1, 1); day < d(1, 1) + 365; day++) {
          const m = regionTraffic(day, z, p.id);
          expect(m).toBeLessThanOrEqual(1.35);
          expect(m).toBeGreaterThanOrEqual(1);
          sum += m;
        }
        expect(sum / 365).toBeLessThan(1.08);
      }
    }
  });
  it("觀光熱度起點：觀光站最高、住宅站最低", () => {
    expect(START_HEAT_BY_TYPE.tour).toBeGreaterThan(START_HEAT_BY_TYPE.biz!);
    expect(START_HEAT_BY_TYPE.res).toBeLessThan(START_HEAT_BY_TYPE.biz!);
  });
});

describe("台灣照學校寒暑假", () => {
  it("只有寒假和暑假，沒有日本的節慶", () => {
    const ids = new Set<string>();
    for (let d = 0; d < 365; d++) for (const z of ["tn", "ts"] as const) for (const e of regionEvents(Date.UTC(2027, 0, 1) / 86_400_000 + d, z)) ids.add(e.id);
    expect([...ids].sort()).toEqual(["tw_summer", "tw_winter"]);
  });
});
