import { describe, expect, it } from "vitest";
import type { GState } from "@coidle/shared";
import { createInitialState } from "./sim/state";
import { ventureAct } from "./sim/ventureKit";

describe("現場狀況指令", () => {
  it("花錢處理後移除狀況，錢從事業現金扣", () => {
    const s = createInitialState(1, 0);
    const v = { since: 0, assets: {}, prices: {}, xp: {}, hist: [], profit: 0, cash: 10_000_000, last: { day: 1, revenue: 5_000_000, cost: 0, m: {} }, issues: [{ id: "queue", day: 9 }] } as unknown as GState;
    s.ventures = { finance: v } as unknown as typeof s.ventures;
    const act = (id: string) => ventureAct(s, { kind: "finance", action: "issue", args: { id, option: 1 } }, 8);
    expect(act("fraud")).toBe("這件事已經過去了");
    expect(act("queue")).toBeNull();
    expect(v.issues).toEqual([]);
    expect(v.cash).toBeLessThan(10_000_000);
    expect(v.handled).toEqual({ day: 9, rate: -0.03 });
  });
});
