import { describe, expect, it } from "vitest";
import { REGULARS } from "../regulars";
import { regularLivesNear, regularLocalRate } from "./regularSite";
import { stationById } from "./stations";

const st = (id: string) => stationById(id)!;

describe("熟客與站點", () => {
  it("沒有位置或已經遇見過：一律會來（舊商場照舊）", () => {
    for (const r of REGULARS) {
      expect(regularLivesNear(r, undefined)).toBe(true);
      expect(regularLivesNear(r, st("shinjuku"), true)).toBe(true);
    }
  });

  it("同一站、同一位熟客的結果固定", () => {
    for (const r of REGULARS) expect(regularLivesNear(r, st("kanazawa"))).toBe(regularLivesNear(r, st("kanazawa")));
  });

  it("不同車站的名冊不一樣，但每站都還有一批熟客", () => {
    const ids = ["shinjuku", "kanazawa", "tsuchiura", "kansai-airport", "ikebukuro", "himeji"];
    const rosters = ids.map((id) => REGULARS.filter((r) => regularLivesNear(r, st(id))).map((r) => r.id).join(","));
    expect(new Set(rosters).size).toBeGreaterThan(3);
    for (const id of ids) {
      const n = REGULARS.filter((r) => regularLivesNear(r, st(id))).length;
      expect(n).toBeGreaterThanOrEqual(Math.floor(REGULARS.length * 0.25));
      expect(n).toBeLessThan(REGULARS.length);
    }
  });

  it("站型偏什麼客群，那一類的熟客就住得多", () => {
    const rate = (persona: "tourist" | "student" | "commuter", id: string) => regularLocalRate(persona, st(id));
    expect(rate("tourist", "kansai-airport")).toBeGreaterThan(rate("tourist", "tsuchiura"));
    expect(rate("commuter", "shinjuku")).toBeGreaterThanOrEqual(rate("commuter", "kansai-airport"));
  });
});
