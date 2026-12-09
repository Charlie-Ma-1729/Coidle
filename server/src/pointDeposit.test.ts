import { describe, expect, it } from "vitest";
import { TICKS_PER_DAY, calendarDay, depositRequired, newMemberState, mallBookValue, POINT_REPORT_LIMIT } from "@coidle/shared";
import { createInitialState } from "./sim";
import { membersDaily } from "./sim/members";

// 點數供託金：基準日（3/31、9/30）餘額 ≥ 1,000 萬供託一半，自動鎖定與退回
const START = 0;
/** 找到某年某月日對應的遊戲日序 */
function dayOf(m: number, d: number): number {
  for (let day = 0; day < 800; day++) {
    const c = calendarDay(day);
    if (c.m === m && c.d === d) return day;
  }
  throw new Error("no day");
}
function at(day: number, points: number, funds: number) {
  const s = createInitialState(1, START);
  s.tick = day * TICKS_PER_DAY;
  s.funds = funds;
  s.members = { ...newMemberState(), points };
  return s;
}

describe("點數供託金", () => {
  it("應供託額＝整個餘額的一半，門檻以下為 0", () => {
    expect(depositRequired(POINT_REPORT_LIMIT - 1)).toBe(0);
    expect(depositRequired(10_000_000)).toBe(5_000_000);
    expect(depositRequired(20_000_000)).toBe(10_000_000);
  });

  it("基準日鎖住一半（資金守恆、估值不減），非基準日不重算", () => {
    const base = dayOf(3, 31);
    const s = at(base, 30_000_000, 100_000_000);
    const before = mallBookValue(s);
    membersDaily(s);
    const dep = s.members!.deposit!;
    expect(dep).toBeGreaterThan(14_000_000); // 兌換、失效後的餘額約 2,800 萬 → 一半約 1,400 萬
    expect(s.members!.depositReq).toBe(dep);
    expect(s.funds + dep).toBeLessThanOrEqual(100_000_000); // 只可能因兌換減少，不會憑空多出
    expect(mallBookValue(s)).toBeGreaterThan(before * 0.8);
    // 隔天（非基準日）：應供託額不變
    s.tick += TICKS_PER_DAY;
    s.members!.points = 1_000_000;
    membersDaily(s);
    expect(s.members!.depositReq).toBe(dep);
    expect(s.members!.deposit).toBe(dep);
  });

  it("資金不夠先鎖得到的，之後補；下個基準日餘額降下來就退回", () => {
    const march = dayOf(3, 31);
    const sept = dayOf(9, 30);
    const s = at(march, 40_000_000, 3_000_000);
    membersDaily(s);
    expect(s.members!.deposit!).toBeLessThanOrEqual(3_000_000);
    expect(s.funds).toBeGreaterThanOrEqual(0);
    s.funds += 50_000_000;
    s.tick += TICKS_PER_DAY;
    membersDaily(s);
    expect(s.members!.deposit).toBe(s.members!.depositReq);
    // 9/30 基準日：餘額只剩 100 萬 → 應供託 0 → 全額退回
    s.tick = sept * TICKS_PER_DAY;
    s.members!.points = 1_000_000;
    const fundsBefore = s.funds;
    membersDaily(s);
    expect(s.members!.depositReq).toBe(0);
    expect(s.members!.deposit ?? 0).toBe(0);
    expect(s.funds).toBeGreaterThan(fundsBefore);
  });
});
