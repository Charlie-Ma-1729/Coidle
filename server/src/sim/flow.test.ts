import { describe, expect, it } from "vitest";
import { createInitialState } from "./state";
import { applyCommand } from "./commands";
import { logFlow, tracked } from "./flow";
import { stepTick } from "./step";

describe("資金流水", () => {
  it("同一天同類沒備註的合併，有備註的各自一筆；金額不到 1 不記", () => {
    const s = createInitialState(1, 0);
    logFlow(s, "稅務", -1000);
    logFlow(s, "稅務", -500);
    logFlow(s, "稅務", 0.2);
    logFlow(s, "開店", -300, { note: "拉麵", by: "小明" });
    expect(s.flows).toHaveLength(2);
    expect(s.flows![0]).toMatchObject({ k: "稅務", a: -1500, n: 2 });
    expect(s.flows![1]).toMatchObject({ k: "開店", note: "拉麵", by: "小明" });
  });

  it("tracked 記下區段內的資金淨變動", () => {
    const s = createInitialState(1, 0);
    tracked(s, "測試", () => {
      s.funds -= 777;
    });
    expect(s.flows?.[0]).toMatchObject({ k: "測試", a: -777 });
  });

  it("暫存有上限", () => {
    const s = createInitialState(1, 0);
    for (let i = 0; i < 900; i++) logFlow(s, `項目${i}`, -10);
    expect(s.flows!.length).toBeLessThanOrEqual(400);
  });

  it("花錢的玩家指令會記下操作者；記錄不影響模擬結果", () => {
    const a = createInitialState(7, 0);
    const b = structuredClone(a);
    const slot = a.slots.find((x) => !x.shopId)!;
    const r = applyCommand(a, { type: "buildShop", slot: slot.id, category: "ramen" } as never, { id: "1", name: "小明" });
    if (r.ok && r.state.funds !== a.funds) {
      expect(r.state.flows?.some((f) => f.by === "小明" && f.a < 0)).toBe(true);
    }
    // 有沒有記流水，下一 tick 的資金／狀態都一樣
    const withFlows = structuredClone(b);
    logFlow(withFlows, "x", -5);
    stepTick(b);
    stepTick(withFlows);
    expect(withFlows.funds).toBe(b.funds);
  });
});
