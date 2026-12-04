import { describe, expect, it } from "vitest";
import { MID_EVENTS, WORKSHOP_INFO, midEventView, workshopWords } from "@coidle/shared";

// 研發的用語要跟著業態走：包包店不會「試吃」、也沒有「菜單」。

const FOOD_ONLY = ["試吃", "菜單", "食譜", "廚", "味道", "吃"];

describe("workshop vocabulary per business group", () => {
  it("only food uses cooking words", () => {
    for (const g of ["retail", "entertainment", "service"] as const) {
      const w = WORKSHOP_INFO[g];
      const text = [w.tasting, w.menu, w.book, w.skill, w.legend, w.consume, w.taste, w.regularJoy].join("｜");
      for (const bad of FOOD_ONLY) expect(text, `${g} 不該出現「${bad}」`).not.toContain(bad);
    }
    expect(WORKSHOP_INFO.food.tasting).toBe("試吃");
    expect(WORKSHOP_INFO.retail.tasting).toBe("試用");
  });

  it("uses the group's words when every shop is the same kind, neutral words when mixed", () => {
    expect(workshopWords(["retail", "retail"]).menu).toBe(WORKSHOP_INFO.retail.menu);
    const mixed = workshopWords(["food", "retail"]);
    expect(mixed.tasting).not.toBe("試吃");
    expect(mixed.menu).not.toBe("菜單");
    expect(workshopWords([]).book).toBe(mixed.book);
  });
});

describe("研發中途事件的用語", () => {
  it("非餐飲店不出現廚藝、火候、試味道", () => {
    for (const g of ["retail", "entertainment", "service"] as const) {
      for (const e of MID_EVENTS) {
        const v = midEventView(e.id, g)!;
        const text = [v.title, v.text, ...v.options.flatMap((o) => [o.label, o.hint])].join("｜");
        for (const bad of ["廚", "火候", "味", "吃", "新鮮"]) expect(text, `${g}/${e.id}`).not.toContain(bad);
        expect(v.options.map((o) => o.id)).toEqual(e.options.map((o) => o.id));
      }
    }
    expect(midEventView("equipment", "food")!.options[0]!.hint).toContain("廚藝經驗");
    expect(midEventView("equipment", "retail")!.options[0]!.hint).toContain("選品經驗");
  });
});
