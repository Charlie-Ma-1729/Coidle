import { describe, expect, it } from "vitest";
import { createInitialState } from "./state";
import { stepTick } from "./step";

describe("日報損益明細", () => {
  it("拆項加總對得上總額，並附上賺賠原因", () => {
    const s = createInitialState(7, 0, 0);
    for (let i = 0; i < 600 && s.reports.length < 2; i++) {
      stepTick(s);
      s.clock.holds.events = [];
    }
    const r = s.reports[s.reports.length - 1]!;
    expect(r.pl).toBeTruthy();
    const pl = r.pl!;
    const total = (xs: { amount: number }[]) => xs.reduce((a, x) => a + x.amount, 0);
    expect(Math.abs(total(pl.fixedParts) - r.fixed)).toBeLessThanOrEqual(pl.fixedParts.length);
    expect(Math.abs(total(pl.repairParts) - r.repairs)).toBeLessThanOrEqual(pl.repairParts.length + 1);
    expect(r.why!.length).toBeGreaterThan(0);
    for (const sh of r.shops) expect(sh.net).toBeDefined();
  });
});
