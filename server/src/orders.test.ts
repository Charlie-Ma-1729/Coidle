import "../../shared/src/game/testDurations";
import { describe, expect, it } from "vitest";
import { ordersOf, ventureAssetValue, type GState, type MallState } from "@coidle/shared";
import { applyCommand, createInitialState, type Command } from "./sim";
import { deliverOrders } from "./sim/orders";
import { dayOfTick } from "@coidle/shared";

const START = 0;
const run = (s: MallState, c: Command): MallState => {
  const r = applyCommand(s, c, { actorId: 1, actorName: "t" } as never);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const venture = (s: MallState): GState => (s.ventures as Record<string, GState>).logistics!;

/** 有物流事業的商場（直接放進狀態，不經開辦審查） */
function withLogistics(): MallState {
  const s = createInitialState(7, START, 0);
  s.level = 8;
  s.funds = 1e10;
  s.ventures = { logistics: { since: 0, assets: { trucks: 2, cold: 0 }, prices: {}, xp: {}, profit: 0, hist: [] } as unknown as GState };
  return s;
}

describe("工期：下單後過幾天才到貨", () => {
  it("錢當下付，車隔天到、倉庫三天到；訂單算進估值；重複下單不能超過上限", () => {
    let s = withLogistics();
    const funds = s.funds;
    s = run(s, { type: "ventureOps", kind: "logistics", assets: { trucks: 5 } } as Command);
    expect(s.funds).toBeLessThan(funds);
    expect(venture(s).assets.trucks).toBe(2);
    expect(ordersOf(venture(s))).toMatchObject([{ slot: "a:trucks", n: 3 }]);
    expect(ventureAssetValue("logistics", venture(s))).toBeGreaterThan(ventureAssetValue("logistics", { ...venture(s), orders: [] }));
    s = run(s, { type: "ventureOps", kind: "logistics", assets: { cold: 1 } } as Command);
    const today = dayOfTick(s.tick);
    deliverOrders(s, today + 1);
    expect(venture(s).assets).toMatchObject({ trucks: 5, cold: 0 });
    deliverOrders(s, today + 3);
    expect(venture(s).assets.cold).toBe(1);
    expect(ordersOf(venture(s))).toEqual([]);
  });

  it("還沒到貨就改少：取消訂單、退回回收款", () => {
    let s = withLogistics();
    s = run(s, { type: "ventureOps", kind: "logistics", assets: { trucks: 5 } } as Command);
    const funds = s.funds;
    s = run(s, { type: "ventureOps", kind: "logistics", assets: { trucks: 3 } } as Command);
    expect(s.funds).toBeGreaterThan(funds);
    expect(venture(s).assets.trucks).toBe(2);
    expect(ordersOf(venture(s))).toMatchObject([{ n: 1 }]);
  });
});
