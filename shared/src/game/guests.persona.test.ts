import { describe, expect, it } from "vitest";
import { PERSONA_IDS, CATEGORY_BY_ID, fitsPersona, reviewTextsFor } from "../index";

describe("評語內容和署名不打架", () => {
  it("自稱觀光客的句子不會掛在上班族名下", () => {
    const t = "身為外地來的觀光客，原本有點擔心，但店員很友善，讓我的旅行留下很好的回憶。";
    expect(fitsPersona(t, "tourist")).toBe(true);
    expect(fitsPersona(t, "commuter")).toBe(false);
    expect(fitsPersona("帶外地來的朋友去，他們都說很有當地感。", "local")).toBe(true);
    expect(fitsPersona("下班順路買菜很方便。", "student")).toBe(false);
  });

  it("每一句評語都找得到說得出口的客人", () => {
    for (const c of Object.values(CATEGORY_BY_ID)) {
      for (const tier of ["high", "mid", "low"] as const) {
        const all = reviewTextsFor(c.group, tier, c.id);
        for (const x of all) expect(PERSONA_IDS.some((p) => fitsPersona(x, p)), `${c.id} ${x}`).toBe(true);
      }
    }
  });
});
