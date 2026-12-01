import { afterFee, allianceStrength, SITE_DIST, SITE_FEATURE, TRADE_FEE, type MallState } from "@coidle/shared";
import { afterEach, describe, expect, it } from "vitest";
import { allianceBoost, competeCoef, distanceOfKeys, freightCoef, stationOfKey } from "./siteDist";

// 階段 7.5e：商戰／聯名／貿易距離係數
const sites: Record<number, string> = { 1: "tokyo", 2: "tokyo", 3: "shinjuku", 4: "utsunomiya", 5: "hakata" };
const repo = { siteOf: (id: number) => (sites[id] ? { station: sites[id]!, since: 0 } : null) };

afterEach(() => void (SITE_FEATURE.enabled = false));

describe("距離係數（7.5e）", () => {
  it("功能關閉：全部中性，行為和 7.5 之前一樣", () => {
    SITE_FEATURE.enabled = false;
    expect(stationOfKey(repo, "m:1")).toBeUndefined();
    expect(competeCoef(repo, "m:1", "m:5")).toBe(1);
    expect(allianceBoost(repo, "m:1", "m:3")).toBe(1);
    expect(freightCoef(repo, "m:1", "m:5")).toBe(1);
  });

  it("功能開啟：同站最強、越遠越弱；搶客遞減", () => {
    SITE_FEATURE.enabled = true;
    expect(distanceOfKeys(repo, "m:1", "m:2")).toBe("same");
    expect(distanceOfKeys(repo, "m:1", "m:3")).toBe("metro");
    expect(distanceOfKeys(repo, "m:1", "m:4")).toBe("zone");
    expect(distanceOfKeys(repo, "m:1", "m:5")).toBe("far");
    const c = ["m:2", "m:3", "m:4", "m:5"].map((k) => competeCoef(repo, "m:1", k));
    expect(c).toEqual([SITE_DIST.compete.same, SITE_DIST.compete.metro, SITE_DIST.compete.zone, SITE_DIST.compete.far]);
    expect(c[0]).toBeGreaterThan(c[1]!);
    expect(c[1]).toBeGreaterThan(c[2]!);
    expect(c[2]).toBeGreaterThan(c[3]!);
  });

  it("任何一邊沒有位置就中性（不會被當成最遠）", () => {
    SITE_FEATURE.enabled = true;
    expect(competeCoef(repo, "m:1", "m:99")).toBe(1);
    expect(freightCoef(repo, "m:99", "m:1")).toBe(1);
    expect(allianceBoost(repo, "m:99", "m:1")).toBe(1);
  });

  it("聯名加成：同都市圈 +10%、同區 +5%、遠距離與同站 0", () => {
    SITE_FEATURE.enabled = true;
    expect(allianceBoost(repo, "m:1", "m:3")).toBeCloseTo(1.1);
    expect(allianceBoost(repo, "m:1", "m:4")).toBeCloseTo(1.05);
    expect(allianceBoost(repo, "m:1", "m:5")).toBe(1);
    expect(allianceBoost(repo, "m:1", "m:2")).toBe(1);
  });

  it("貿易運費：越遠手續費越高，同站仍有手續費", () => {
    SITE_FEATURE.enabled = true;
    const r = ["m:2", "m:3", "m:4", "m:5"].map((k) => afterFee(1_000_000, freightCoef(repo, "m:1", k)));
    expect(r[0]).toBeLessThan(1_000_000);
    expect(r[0]).toBeGreaterThan(r[1]!);
    expect(r[1]).toBeGreaterThan(r[2]!);
    expect(r[2]).toBeGreaterThan(r[3]!);
    expect(afterFee(1_000_000)).toBe(1_000_000 * (1 - TRADE_FEE));
  });

  it("NPC 用固定站（功能開啟時）", () => {
    SITE_FEATURE.enabled = true;
    expect(stationOfKey(repo, "n:not-a-real-npc")).toBeUndefined();
  });

  it("allianceStrength：boost 加權、沒有 boost 與舊存檔一樣算 1、過期不算", () => {
    const s = { tick: 100, world: { alliances: [{ id: 1, partner: "a", endTick: 200 }, { id: 2, partner: "b", endTick: 200, boost: 1.1 }, { id: 3, partner: "c", endTick: 50 }] } } as unknown as Pick<MallState, "tick" | "world">;
    expect(allianceStrength(s)).toBeCloseTo(2.1);
  });
});
