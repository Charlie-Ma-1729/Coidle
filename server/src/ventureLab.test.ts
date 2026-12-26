import { describe, expect, it } from "vitest";
import type { GState } from "@coidle/shared";
import { createInitialState } from "./sim";
import { ventureLab } from "./sim/ventureLab";

const START = (Date.UTC(2027, 3, 1) - 9 * 3_600_000) / 300_000;

describe("事業實驗室（Overseer 測試商場用）", () => {
  it("開集團與四個事業、模擬到現在：時間不變，報表有歷史，結果決定性", () => {
    const s0 = createInitialState(7, START + 30 * 288, 0);
    const a = ventureLab(s0, 10);
    const b = ventureLab(s0, 10);
    expect(a.state.tick).toBe(s0.tick);
    expect(a.state.group).toBeTruthy();
    const vs = a.state.ventures as Record<string, GState>;
    expect(Object.keys(vs).sort()).toEqual(["ads", "energy", "estate", "finance", "food", "hotel", "logistics", "pharma", "rail", "staffing", "talent", "tech"]);
    for (const k of Object.keys(vs)) {
      expect(vs[k]!.hist.length).toBeGreaterThanOrEqual(5);
      expect(vs[k]!.cash).toBeDefined();
    }
    expect(JSON.stringify(a.state.ventures)).toBe(JSON.stringify(b.state.ventures));
  });
});
