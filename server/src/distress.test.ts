import { describe, expect, it } from "vitest";
import { DISTRESS, GROUP_MIN_REVENUE, STARTER_QUESTS, distressStage, type GState, type MallState } from "@coidle/shared";
import { applyCommand, createInitialState, type Command } from "./sim";
import { distressDaily } from "./sim/distress";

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
const vent = (s: MallState): GState | undefined => (s.ventures as Record<string, GState>).talent;

describe("事業沒錢", () => {
  it("四階段依序走到清算，缺口由集團庫認列", () => {
    const s = base();
    distressDaily(s, 100); // 上線基準日
    vent(s)!.cash = -1_000_000;
    const treasury = s.group!.treasury ?? 0;
    distressDaily(s, 101);
    expect(distressStage(vent(s)!, 101)).toBe(1);
    expect(distressStage(vent(s)!, 101 + DISTRESS.unpaidAfter)).toBe(2);
    expect(distressStage(vent(s)!, 101 + DISTRESS.closeAfter)).toBe(3);
    distressDaily(s, 101 + DISTRESS.liquidateAfter);
    expect(vent(s)).toBeUndefined();
    expect(s.group!.treasury!).toBeLessThan(treasury + 100_000_000_000);
  });
  it("補上現金就解除；上線時本來就欠錢的多給寬限", () => {
    const s = base();
    vent(s)!.cash = -5;
    distressDaily(s, 100);
    expect(vent(s)!.distress!.since).toBe(100 + DISTRESS.grace);
    vent(s)!.cash = 0;
    distressDaily(s, 101);
    expect(vent(s)!.distress).toBeUndefined();
  });
});
