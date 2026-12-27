import { describe, expect, it } from "vitest";
import { GROUP_FIN, GROUP_MIN_REVENUE, STARTER_QUESTS, groupDebt, groupReport, type MallState } from "@coidle/shared";
import { applyCommand, createInitialState, type Command } from "./sim";
import { groupFinanceDaily } from "./sim/groupFinance";

const START = (Date.UTC(2027, 3, 1) - 9 * 3_600_000) / 300_000;
const apply = (s: MallState, c: Command): MallState => {
  const r = applyCommand(s, c);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
function base(): MallState {
  let s = createInitialState(7, START, 0);
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  s.level = 9;
  s.funds = 100_000_000_000;
  s.totalRevenue = GROUP_MIN_REVENUE + 1;
  s = apply(s, { type: "foundGroup", name: "測試集團" });
  return apply(s, { type: "foundVenture", kind: "talent" });
}

describe("集團借款", () => {
  it("額度內可借、錢進集團庫、每天攤還；超額擋下", () => {
    let s = base();
    const limit = groupReport(s).available;
    expect(limit).toBeGreaterThan(GROUP_FIN.minLoan);
    expect(applyCommand(s, { type: "groupBorrow", kind: "working", amount: limit + 1 }).ok).toBe(false);
    const before = s.group!.treasury ?? 0;
    s = apply(s, { type: "groupBorrow", kind: "working", amount: limit });
    expect(s.group!.treasury).toBe(before + limit);
    groupFinanceDaily(s, 1);
    expect(groupDebt(s.group)).toBeLessThan(limit);
  });
  it("還不出來超過期限就重整、暫停放款", () => {
    let s = base();
    s = apply(s, { type: "groupBorrow", kind: "working", amount: groupReport(s).available });
    s.group!.treasury = 0;
    for (let d = 1; d <= GROUP_FIN.restructureAfter + 1; d++) groupFinanceDaily(s, d);
    expect(s.group!.loans).toEqual([]);
    expect(s.group!.loanBanUntil).toBeGreaterThan(GROUP_FIN.restructureAfter);
    expect(s.group!.treasury).toBeGreaterThanOrEqual(0);
  });
});
