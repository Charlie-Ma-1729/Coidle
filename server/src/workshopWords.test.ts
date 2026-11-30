import { describe, expect, it } from "vitest";
import { WORKSHOP_INFO, workshopWords } from "@coidle/shared";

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
