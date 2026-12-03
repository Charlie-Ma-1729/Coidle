import { describe, expect, it } from "vitest";
import { type GState } from "@coidle/shared";
import type { LogisticsExt } from "../../shared/src/game/deep/logisticsTypes";
import { createInitialState } from "./sim";
import { settleReceivables } from "./sim/deep/logistics";
import { LOGISTICS_DEEP } from "../../shared/src/game/deep/logistics";

describe("物流：內部運量保留", () => {
  it("沒車或不保留＝沒有效果；兩級＝進貨 −1%、損耗 −10%", () => {
    const mk = (internal: number, trucks: number) => ({ assets: { trucks }, deep: { logistics: { internal, fleet: {}, wh: {} } } }) as unknown as GState;
    expect(LOGISTICS_DEEP.fx!(mk(0, 5), 9)).toEqual({});
    expect(LOGISTICS_DEEP.fx!(mk(2, 0), 9)).toEqual({});
    expect(LOGISTICS_DEEP.fx!(mk(2, 5), 9)).toEqual({ purchaseMult: 0.99, spoilMult: 0.9 });
  });
});

describe("物流：應收帳款守恆", () => {
  it("扣回的應收＝到期收回＋倒帳；商場現金不動", () => {
    const s = createInitialState(3, 1000, 0);
    const v = { since: 0, assets: {}, prices: {}, xp: {}, hist: [], profit: 0, cash: 1e12, deep: {} } as unknown as GState;
    const st = { policy: { insure: 0 } } as unknown as LogisticsExt;
    const funds = s.funds;
    for (let d = 0; d < 400; d++) settleReceivables(s, v, st, d, [{ entity: "sup:meat_maru", amount: 1_000_000, days: 7 }]);
    const open = (st.ar ?? []).reduce((n, x) => n + x.amount, 0);
    expect(open).toBeGreaterThan(0);
    expect(1e12 - v.cash!).toBe(open + (st.badDebt ?? 0));
    expect(st.badDebt ?? 0).toBeGreaterThan(0);
    expect(s.funds).toBe(funds);
  });
});
