import { describe, expect, it } from "vitest";
import { emptyAds } from "../../../../shared/src/game/deep/adsData";
import { ANCHORS, Crowd, hitSlot, skyColor, slotBitOfMinute, slotViews } from "./AdsMap";

describe("AdsMap model", () => {
  const mk = () => {
    const a = emptyAds(100);
    a.stage = 3;
    a.boards = { elevator: 1 };
    a.contracts.push({ id: "C1", advertiser: "g:asagiri_foods", objective: "promo", startDay: 100, endDay: 110, alloc: { screens: 2, elevator: 1 }, billing: "flat", fee: 1, cpm: 1, guaranteed: 0, cap: 1, expected: 1, term: 10, delivered: 0, owed: 0, paid: 0, sat: 60, lowDays: 0, mask: 2 });
    return a;
  };
  it("anchors cover the biggest board count of every placement", () => {
    expect(ANCHORS.screens).toHaveLength(24);
    expect(ANCHORS.entrance.length).toBeGreaterThanOrEqual(2);
    expect(ANCHORS.street.length).toBeGreaterThanOrEqual(3);
  });
  it("shows contracts only in their time slot, in the order the server assigns", () => {
    const a = mk();
    const noon = slotViews(a, { screens: 3 }, 6, 101, 14 * 60);
    const screens = noon.filter((v) => v.type === "screens" && v.owned);
    expect(screens).toHaveLength(3);
    expect(screens[0]!.content.kind).toBe("contract");
    expect(screens[1]!.content.kind).toBe("contract");
    expect(screens[2]!.content.kind).toBe("idle");
    const morning = slotViews(a, { screens: 3 }, 6, 101, 10 * 60).filter((v) => v.type === "screens" && v.owned);
    expect(morning.every((v) => v.content.kind === "idle")).toBe(true);
    const night = slotViews(a, { screens: 3 }, 6, 101, 23 * 60).filter((v) => v.type === "screens" && v.owned);
    expect(night.every((v) => v.content.kind === "off")).toBe(true);
    expect(slotBitOfMinute(14 * 60)).toBe(2);
  });
  it("unowned boards show only when the stage has unlocked them", () => {
    const a = mk();
    const views = slotViews(a, { screens: 1 }, 6, 101, 14 * 60);
    expect(views.some((v) => v.type === "entrance")).toBe(false);
    expect(views.some((v) => v.type === "directory" && v.available)).toBe(true);
  });
  it("hit test finds the board under a point and the crowd is deterministic", () => {
    const a = mk();
    const views = slotViews(a, { screens: 3 }, 6, 101, 14 * 60);
    const r = ANCHORS.screens[0]!;
    expect(hitSlot(views, r.x + 2, r.y + 2)?.type).toBe("screens");
    expect(hitSlot(views, 5, 5)).toBeNull();
    const c1 = new Crowd(3);
    const c2 = new Crowd(3);
    for (let i = 0; i < 100; i++) {
      c1.step(0.1, 0.8, false);
      c2.step(0.1, 0.8, false);
    }
    expect(c1.walkers).toEqual(c2.walkers);
    expect(c1.walkers.length).toBeGreaterThan(0);
  });
  it("sky is darker at night than at noon", () => {
    expect(skyColor(0, "clear")).toBeLessThan(skyColor(12 * 60, "clear"));
  });
});
