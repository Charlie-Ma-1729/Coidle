import { describe, expect, it } from "vitest";
import { REGULARS } from "../regulars";
import { SITE_ZONE_IDS } from "./zones";
import { REGIONAL_REGULAR_ZONES, localRegular, regionalRegularRows, regularOf } from "./regularRegion";

const BASE_ZONE = "kt"; // 關東・甲信沿用原文
describe("常客地區化", () => {
  it("除關東外的七區都有改寫", () => {
    expect(new Set(REGIONAL_REGULAR_ZONES)).toEqual(new Set(SITE_ZONE_IDS.filter((z) => z !== BASE_ZONE && !["ok", "kf", "tn", "ts", "ny"].includes(z))));
  });

  it("每區每位內建常客都有改寫，名字和原名、和同區其他人都不同", () => {
    for (const z of REGIONAL_REGULAR_ZONES) {
      const rows = regionalRegularRows(z);
      const names = new Set<string>();
      for (const r of REGULARS.filter((x) => !x.id.startsWith("ai_"))) {
        const row = rows[r.id];
        expect(row, `${z}:${r.id}`).toBeDefined();
        expect(row![0], `${z}:${r.id} 名字沒換`).not.toBe(r.name);
        expect(names.has(row![0]), `${z} 名字重複 ${row![0]}`).toBe(false);
        names.add(row![0]);
        row!.forEach((t, i) => expect(t.length).toBeGreaterThan(i === 0 ? 0 : 1));
      }
    }
  });

  it("換名換故事時，id、客群、類型、最愛、特質、獎勵與故事進度門檻都不變", () => {
    for (const z of REGIONAL_REGULAR_ZONES) {
      for (const r of REGULARS.filter((x) => !x.id.startsWith("ai_"))) {
        const l = localRegular(r, z);
        expect(l.id).toBe(r.id);
        expect(l.persona).toBe(r.persona);
        expect(l.kind).toBe(r.kind);
        expect(l.fav).toBe(r.fav);
        expect(l.alt).toBe(r.alt);
        expect(l.traits).toEqual(r.traits);
        expect(l.stories.map((s) => [s.at, s.reward])).toEqual(r.stories.map((s) => [s.at, s.reward]));
      }
    }
  });

  it("沒有位置或在關東＝原文；AI 常客沒有改寫＝原文", () => {
    const a = REGULARS[0]!;
    expect(localRegular(a, undefined)).toBe(a);
    expect(localRegular(a, "kt")).toBe(a);
    expect(regularOf({}, a.id)).toBe(a);
    const ai = { ...a, id: "ai_x" };
    expect(localRegular(ai, "hk")).toBe(ai);
  });

  it("同一區同一位回傳同一個物件（快取）", () => {
    const a = REGULARS[0]!;
    expect(localRegular(a, "ky")).toBe(localRegular(a, "ky"));
    expect(localRegular(a, "ky").name).not.toBe(localRegular(a, "hk").name);
  });
});
