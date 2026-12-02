import { describe, expect, it } from "vitest";
import { checkBid, emptyBook, openOn, ventureGradeHook, gradeFor, type Tender } from "../../index";
import type { GState } from "../ventureKit";

const findTender = (kind: string, minGrade: string): { t: Tender; day: number } => {
  for (let day = 0; day < 400; day++) {
    const t = openOn(day, kind).find((x) => x.minGrade === minGrade && x.issuer.pref === "osaka");
    if (t) return { t, day };
  }
  throw new Error("no tender");
};
const withQual = (grade: string) => ({ deep: { logistics: { qual: { kinki: { grade, pts: 0, since: 0 } } } } }) as unknown as Pick<GState, "deep">;

describe("事業自己的入札等級掛鉤", () => {
  it("物流用自己的區域資格，不是通用的履約實績等級", () => {
    const { t, day } = findTender("logistics", "B");
    const book = emptyBook();
    const ctx = { day, avgRevenue: 10_000_000, cash: 1e9, groupAlreadyBid: false };
    const price = t.budget;
    expect(gradeFor(book, "osaka")).toBe("D");
    expect(checkBid(book, t, price, ctx)).toMatch(/入札資格不足/);
    expect(checkBid(book, t, price, { ...ctx, gradeOf: ventureGradeHook("logistics", withQual("B")) })).toBeNull();
    expect(checkBid(book, t, price, { ...ctx, gradeOf: ventureGradeHook("logistics", withQual("C")) })).toMatch(/目前是 C 級/);
  });

  it("沒有掛鉤的事業、沒切深度版的舊物流都走通用等級", () => {
    expect(ventureGradeHook("ads", withQual("A"))).toBeUndefined();
    expect(ventureGradeHook("logistics", { deep: undefined })).toBeUndefined();
    expect(ventureGradeHook("logistics#2", withQual("A"))?.("osaka")).toBe("A");
    // 2026-12 起全國各縣都對應物流的區域：關東沒有據點＝D
    expect(ventureGradeHook("logistics", withQual("A"))?.("tokyo")).toBe("D");
  });
});
