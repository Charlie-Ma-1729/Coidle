import { describe, expect, it } from "vitest";
import { CATEGORY_BY_ID, OPEN_PLAN_FLAG, STARTER_QUESTS, buildCancelQuote, cancelRefundRate, facilityCancelQuote, floorArea, planResize, slotSpan, liveSlots, type MallState } from "@coidle/shared";
import { advanceTo, applyCommand, createInitialState, type Command } from "./sim";

const START = (Date.UTC(2027, 3, 1) - 9 * 3_600_000) / 300_000;
const CAT = "grocery";
const ZONE = CATEGORY_BY_ID[CAT]!.zone;
const mk = (): MallState => {
  const s = createInitialState(7, START, 0);
  s.level = 9;
  s.funds = 500_000_000;
  s.flags[`zone:${ZONE}`] = true;
  s.flags[OPEN_PLAN_FLAG] = true;
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  return s;
};
const apply = (s: MallState, c: Command): MallState => {
  const r = applyCommand(s, c);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const slotFor = (s: MallState) => liveSlots(s, ZONE).find((x) => !x.shopId && planResize(s, x.id, 2).ok)!.id;
/** 把時鐘撥到工程的某個進度（只改 tick，不跑模擬） */
const at = (s: MallState, p: number): MallState => {
  const b = s.builds.at(-1)!;
  return { ...s, tick: Math.round(b.startTick! + (b.completeTick - b.startTick!) * p) };
};

describe("cancel construction", () => {
  it("refunds in full up to 10%, nothing from 80%, linear in between", () => {
    expect(cancelRefundRate(0)).toBe(1);
    expect(cancelRefundRate(0.1)).toBe(1);
    expect(cancelRefundRate(0.45)).toBeCloseTo(0.5);
    expect(cancelRefundRate(0.8)).toBe(0);
    expect(cancelRefundRate(0.99)).toBe(0);
  });

  it("cancels a new big shop at any progress and gives the cells back", () => {
    const s = mk();
    const slot = slotFor(s);
    const built = apply(s, { type: "buildShop", slot, category: CAT, span: 2 });
    const id = built.builds[0]!.id;
    const early = apply(built, { type: "cancelBuild", buildId: id });
    expect(early.funds).toBe(s.funds);
    expect(early.builds).toHaveLength(0);
    expect(slotSpan(early.slots[slot]!)).toBe(1);
    expect(early.slots.filter((x) => x.zone === ZONE && x.span === 0)).toHaveLength(0);
    expect(floorArea(early, ZONE)).toBe(floorArea(s, ZONE));
    const late = at(built, 0.9);
    expect(apply(late, { type: "cancelBuild", buildId: id }).funds).toBe(late.funds);
    const mid = at(built, 0.45);
    expect(apply(mid, { type: "cancelBuild", buildId: id }).funds - mid.funds).toBe(buildCancelQuote(mid, mid.builds[0]!).refund);
  });

  it("cancels an upgrade, keeping the level", () => {
    let s = mk();
    s = advanceTo(apply(s, { type: "buildShop", slot: slotFor(s), category: CAT }), s.tick + 2_000);
    const shop = s.shops.at(-1)!;
    const up = apply(s, { type: "upgradeShop", shopId: shop.id });
    const t = apply(up, { type: "cancelBuild", buildId: up.builds.at(-1)!.id });
    expect(t.funds).toBe(s.funds);
    expect(advanceTo(t, t.tick + 500).shops.find((x) => x.id === shop.id)!.level).toBe(shop.level);
  });

  it("cancels facility construction", () => {
    const s = mk();
    const built = apply(s, { type: "buildFacility", kind: "parking" });
    expect(facilityCancelQuote(built, "parking")!.refund).toBe(s.funds - built.funds);
    const t = apply(built, { type: "cancelBuild", facility: "parking" });
    expect(t.funds).toBe(s.funds);
    expect(t.facilities?.find((f) => f.kind === "parking")?.building).toBeUndefined();
  });

  it("refuses tenant work", () => {
    const built = apply(mk(), { type: "buildShop", slot: slotFor(mk()), category: CAT });
    built.builds[0]!.cost = 0;
    expect(applyCommand(built, { type: "cancelBuild", buildId: built.builds[0]!.id }).ok).toBe(false);
  });
});
