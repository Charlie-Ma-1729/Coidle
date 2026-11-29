import { describe, expect, it } from "vitest";
import { initEnergyDeep, siteApply, unitBuild, energyDaily, type EnergyEnv } from "../../../../shared/src/game/deep/energyCore";
import { BUS_X, batteryDay, daylight, layoutPlots, priceTone, siteDayFracs, skyColors } from "./EnergyMapModel";

const START = Math.floor(Date.UTC(2027, 3, 1) / 86_400_000);
const mkSite = () => {
  let cash = 1e10;
  const env: EnergyEnv = { seed: 1, salt: 5, cash: () => cash, pay: (n) => void (cash -= n), credit: (n) => void (cash += n) };
  const e = initEnergyDeep();
  e.rank = 3;
  siteApply(e, env, { pool: "s_koga" }, START);
  unitBuild(e, env, { site: "s_koga", type: "solar", n: 4 }, START);
  unitBuild(e, env, { site: "s_koga", type: "battery", n: 2 }, START);
  for (let d = START; d < START + 20; d++) energyDaily(e, env, d);
  return e.sites[0]!;
};

describe("電力場景的純計算", () => {
  it("版面：場址都在匯流排左側、不重疊", () => {
    for (let n = 0; n <= 8; n++) {
      const r = layoutPlots(n);
      expect(r.length).toBe(Math.max(1, n));
      for (const a of r) expect(a.x + a.w).toBeLessThan(BUS_X);
      for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
        const a = r[i]!, b = r[j]!;
        expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
      }
    }
  });
  it("太陽能出力：夜間 0、白天 > 0，比例在 0–1", () => {
    const f = siteDayFracs(mkSite(), START + 40).get("solar")!;
    expect(f.hours[1]).toBe(0);
    expect(Math.max(...f.hours)).toBeGreaterThan(0);
    for (const x of f.hours) expect(x).toBeGreaterThanOrEqual(0), expect(x).toBeLessThanOrEqual(1);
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
  it("日夜與價格顏色", () => {
    expect(daylight(12)).toBeGreaterThan(daylight(3));
    expect(skyColors(12, "clear").top).not.toBe(skyColors(12, "storm").top);
    expect(priceTone(10, 20)).not.toBe(priceTone(30, 20));
  });
});
