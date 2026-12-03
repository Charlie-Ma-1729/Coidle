import { describe, expect, it } from "vitest";
import { invTaxStep, type InvTaxYear } from "./market";

describe("損益通算（同一年度的投資損益相抵）", () => {
  const run = (gains: number[]) => {
    let y: InvTaxYear = { net: 0, withheld: 0 };
    const taxes: number[] = [];
    for (const g of gains) {
      const r = invTaxStep(y, g);
      taxes.push(r.tax);
      y = r.next;
    }
    return { y, taxes };
  };

  it("先賺後賠：退回已扣的稅", () => {
    const { y, taxes } = run([100_000, -60_000]);
    expect(taxes).toEqual([20_315, -12_189]);
    expect(y).toEqual({ net: 40_000, withheld: 8_126 });
  });

  it("先賠後賺：先抵掉虧損才課稅", () => {
    expect(run([-60_000, 100_000]).taxes).toEqual([0, 8_126]);
  });

  it("退稅不會超過已扣的稅（不憑空生錢）", () => {
    const { y, taxes } = run([10_000, -900_000]);
    expect(taxes[0]! + taxes[1]!).toBe(0);
    expect(y.withheld).toBe(0);
  });
});
