import { describe, expect, it } from "vitest";
import { TICKS_PER_DAY } from "@coidle/shared";
import { advanceFully } from "./advance";
import { cloneState, serializeState } from "./clone";
import { createInitialState } from "./state";

describe("狀態複製與序列化", () => {
  const base = advanceFully(createInitialState(7, 0), TICKS_PER_DAY * 3);

  it("序列化結果和 JSON.stringify 相同（含快取命中的第二次）", () => {
    expect(base.reports.length).toBeGreaterThan(0);
    expect(serializeState(base)).toBe(JSON.stringify(base));
    expect(serializeState(base)).toBe(JSON.stringify(base));
  });

  it("複製後新增日報、改其他欄位都不影響原本；舊日報共用同一個物件", () => {
    const copy = cloneState(base);
    expect(copy).toEqual(base);
    expect(copy.reports).not.toBe(base.reports);
    expect(copy.reports[0]).toBe(base.reports[0]);
    const n = base.reports.length;
    copy.reports.push(copy.reports[0]!);
    copy.funds += 1;
    expect(base.reports.length).toBe(n);
    expect(copy.funds).toBe(base.funds + 1);
  });

  it("往後推進不會改到既有的日報", () => {
    const frozen = JSON.stringify(base.reports);
    advanceFully(base, base.tick + TICKS_PER_DAY * 3);
    expect(JSON.stringify(base.reports)).toBe(frozen);
  });
});
