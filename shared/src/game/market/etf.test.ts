import { describe, expect, it } from "vitest";
import { ETFS, ETF_BASE, etfDividendPerUnit, etfOf, etfPrice } from "./etf";
import { STOCK_GROUPS, dividendPerShare, stockGroupOf } from "./stocks";

const atBase = (k: string) => stockGroupOf(k)!.base;

describe("指數基金", () => {
  it("兩檔，成分只有 40 檔虛構股", () => {
    expect(ETFS.map((e) => e.key)).toEqual(["e:all", "e:def"]);
    expect(etfOf("e:all")!.members).toHaveLength(40);
    expect(etfOf("e:def")!.members.every((g) => g.kind === "defensive")).toBe(true);
  });

  it("淨值跟著成分股走，每年扣 0.5%", () => {
    const all = etfOf("e:all")!;
    expect(etfPrice(all, atBase, 0)).toBe(ETF_BASE);
    expect(etfPrice(all, (k) => atBase(k) * 1.1, 0)).toBe(1_100);
    expect(etfPrice(all, atBase, 1)).toBe(995);
  });

  it("配息等於籃子裡持股分到的現金", () => {
    const all = etfOf("e:all")!;
    const total = STOCK_GROUPS.reduce((a, g) => a + etfDividendPerUnit(all, g), 0);
    const basket = STOCK_GROUPS.reduce((a, g) => a + (ETF_BASE / 40 / g.base) * dividendPerShare(g), 0);
    expect(total).toBeCloseTo(basket, 9);
  });
});
