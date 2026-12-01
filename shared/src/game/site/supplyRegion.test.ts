import { afterEach, describe, expect, it } from "vitest";
import { SUPPLIERS } from "../supply";
import { activeSupplyShocks, zoneShocksStartingOnDay } from "../supplyShock";
import { logisticsCover } from "../deep/logisticsCover";
import { TICKS_PER_DAY } from "../data";
import { SITE_FEATURE } from "./assign";
import { SUPPLIER_ZONE, supplyReach } from "./supplyRegion";
import type { MallState } from "../types";

afterEach(() => void (SITE_FEATURE.enabled = false));

describe("供應商產地與距離（7.5f）", () => {
  it("每家供應商都有產地；沒位置＝中性", () => {
    for (const s of SUPPLIERS) expect(SUPPLIER_ZONE[s.id], s.id).toBeDefined();
    expect(supplyReach(undefined, "meat_maru")).toEqual({ price: 1, lead: 1 });
  });
  it("同區不加成、越遠越貴越慢", () => {
    const near = supplyReach({ station: "osaka" }, "meat_maru"); // 同為關西
    const mid = supplyReach({ station: "tokyo" }, "meat_maru");
    const far = supplyReach({ station: "sapporo" }, "meat_maru");
    expect(near).toEqual({ price: 1, lead: 1 });
    expect(mid.price).toBeGreaterThan(1);
    expect(far.price).toBeGreaterThan(mid.price);
    expect(far.lead).toBeGreaterThan(mid.lead);
  });
  it("區域衝擊：旗標關閉＝不排程（全國衝擊行為不變）；開啟後只打單一區、同區供應商", () => {
    SITE_FEATURE.enabled = false;
    for (let d = 0; d < 400; d++) expect(zoneShocksStartingOnDay(d)).toEqual([]);
    SITE_FEATURE.enabled = true;
    let found = 0;
    for (let d = 0; d < 600; d++) {
      const l = zoneShocksStartingOnDay(d);
      if (!l.length) continue;
      found++;
      expect(new Set(l.map((x) => x.zone)).size).toBe(1);
      for (const x of l) expect(SUPPLIER_ZONE[x.supplierId]).toBe(x.zone);
    }
    expect(found).toBeGreaterThan(10);
    expect(found).toBeLessThan(80);
    // activeSupplyShocks 含區域衝擊
    const d = [...Array(600).keys()].find((i) => zoneShocksStartingOnDay(i).length)!;
    const t = zoneShocksStartingOnDay(d)[0]!;
    expect(activeSupplyShocks(t.startTick + 1).has(t.supplierId)).toBe(true);
    void TICKS_PER_DAY;
  });
});

describe("物流配送圈折扣（7.5f）", () => {
  const mk = (station: string | undefined, region: string, trucks: number): Pick<MallState, "ventures" | "site"> =>
    ({ site: station ? { station, since: 0 } : undefined, ventures: { logistics: { assets: { trucks }, deep: { logistics: { v: 1, region, bases: [] } } } } }) as never;
  it("沒位置或沒物流＝中性", () => {
    expect(logisticsCover(mk(undefined, "kinki", 30)).price).toBe(1);
    expect(logisticsCover({ ventures: undefined, site: { station: "osaka", since: 0 } }).cover).toBe(0);
  });
  it("營運重心所在區全覆蓋；遠區沒有；有上限", () => {
    const home = logisticsCover(mk("osaka", "kinki", 40));
    const far = logisticsCover(mk("sapporo", "kinki", 40));
    expect(home.cover).toBeGreaterThan(0.5);
    expect(home.cover).toBeLessThanOrEqual(0.6);
    expect(home.price).toBeGreaterThanOrEqual(0.92);
    expect(home.lead).toBeGreaterThanOrEqual(0.85);
    expect(home.fill).toBeLessThanOrEqual(0.12);
    expect(far.cover).toBe(0);
    expect(logisticsCover(mk("osaka", "kinki", 2)).cover).toBeLessThan(home.cover);
  });
});
