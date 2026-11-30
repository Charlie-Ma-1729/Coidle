import { describe, expect, it } from "vitest";
import { JV, jvLiquidation, jvPayout } from "./jv";

describe("合資分配與清算", () => {
  it("分配＋清算的總和 ＝ 夥伴比例 × (期初權益＋利潤)，利潤不會被分兩次", () => {
    const share = 0.3;
    const e0 = 100_000_000;
    let cash = e0;
    let profit = 0;
    const jv = { share, hwm: 0, lastPay: 0 };
    let paid = 0;
    for (let day = 1; day <= 360; day++) {
      cash += 100_000;
      profit += 100_000;
      const r = jvPayout({ profit, cash }, jv, day);
      if (r) {
        cash -= r.gross;
        paid += r.gross;
        jv.hwm = r.hwm;
        jv.lastPay = r.lastPay;
      }
    }
    const liq = jvLiquidation(cash, 0, share, paid);
    expect(Math.abs(paid + liq - share * (e0 + profit))).toBeLessThan(5);
  });

  it("現金為負或已分配比權益還多時，應得是 0 不倒扣", () => {
    expect(jvLiquidation(-5_000_000, 0, 0.3, 0)).toBe(0);
    expect(jvLiquidation(1_000_000, 0, 0.3, 50_000_000)).toBe(0);
  });

  it("沒到分配日不分；到了沒新利潤只更新日期；現金不夠時高水位只前進已分的部分", () => {
    const jv = { share: 0.5, hwm: 0, lastPay: 0 };
    expect(jvPayout({ profit: 1000, cash: 1000 }, jv, JV.payoutDays - 1)).toBeNull();
    expect(jvPayout({ profit: 0, cash: 1000 }, jv, JV.payoutDays)).toEqual({ gross: 0, hwm: 0, lastPay: JV.payoutDays });
    const r = jvPayout({ profit: 1000, cash: 100 }, jv, JV.payoutDays)!;
    expect(r.gross).toBe(100);
    expect(r.hwm).toBe(200);
  });
});
