import { describe, expect, it } from "vitest";
import { JV_DEEP, jvDeepValue } from "./jvValue";
import { vScale } from "./economy";
import type { GState } from "./ventureKit";

const g = (deep: Record<string, unknown>): GState => ({ since: 0, assets: {}, prices: {}, xp: {}, hist: [], profit: 0, deep }) as unknown as GState;

describe("設施以外的價值（合資清算／事業出售）", () => {
  it("沒有深度資料或不認得的種類＝0（舊存檔安全）", () => {
    expect(jvDeepValue("logistics", g({}))).toBe(0);
    expect(jvDeepValue("food", g({}))).toBe(0);
    expect(jvDeepValue("talent", { since: 0, assets: {}, prices: {}, xp: {}, hist: [], profit: 0 } as unknown as GState)).toBe(0);
  });
  it("食品品牌：稀有度越高越值錢；藝人依 askOf；藥妝成品與科技會員線性", () => {
    const brand = (rarity: number) => g({ food: { brands: [{ dish: "a", name: "x", icon: "", q: 70, sig: true, ver: 0, rarity, made: 12_000 }] } });
    expect(jvDeepValue("food", brand(90))).toBeGreaterThan(jvDeepValue("food", brand(30)));
    expect(jvDeepValue("food", g({ food: { brands: [{ dish: "a", name: "x", icon: "", q: 70, sig: true, ver: 0, rarity: 90, made: 0 }] } }))).toBe(0); // 沒有生產紀錄的品牌不值錢（啟用品牌不用錢）
    expect(jvDeepValue("food#2", brand(90))).toBe(jvDeepValue("food", brand(90)));
    expect(jvDeepValue("talent", g({ talent: { artists: [{ pop: 40, pot: 80 }] } }))).toBeGreaterThan(0);
    expect(jvDeepValue("pharma", g({ pharma: { rnd: { products: [{}, {}] } } }))).toBe(2 * vScale(JV_DEEP.drugProduct));
    expect(jvDeepValue("tech", g({ tech: { users: 1000 } }))).toBe(1000 * vScale(JV_DEEP.techUser));
  });
});
