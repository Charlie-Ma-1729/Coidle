import { describe, expect, it } from "vitest";
import { emptyAds } from "../../../../shared/src/game/deep/adsData";
import { ANCHORS, MAP_H, MAP_W, hitSlot, skyColor, slotBitOfMinute, slotViews } from "./AdsMap";
import { World, lookAtScreens } from "./AdsMapSim";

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
  });
  it("the world sim is deterministic, bounded and has several kinds of moving things", () => {
    const inp = { heat: 0.9, wet: false, storm: false, night: false, crowdEvent: false, cap: 40, mealtime: true };
    const w1 = new World(3);
    const w2 = new World(3);
    w1.warm(inp, 60);
    w2.warm(inp, 60);
    expect(w1.actors).toEqual(w2.actors);
    const kinds = new Set(w1.actors.map((a) => a.kind));
    expect(kinds.has("ped")).toBe(true);
    expect([...kinds].filter((k) => ["car", "bus", "train", "bird", "cloud", "sit", "puff"].includes(k)).length).toBeGreaterThanOrEqual(3);
    expect(w1.actors.filter((a) => a.kind === "ped").length).toBeLessThanOrEqual(45);
    expect(w1.actors.length).toBeLessThanOrEqual(260);
    for (const a of w1.actors) expect(a.x).toBeGreaterThan(-120);
  });
  it("pedestrians look up at a lit screen they pass", () => {
    const a = mk();
    const views = slotViews(a, { screens: 3 }, 6, 101, 14 * 60);
    const r = views.find((v) => v.content.kind === "contract" && v.rect.y > 112)!.rect;
    const w = new World(1);
    w.actors.push({ id: 1, kind: "ped", lane: "mall", x: r.x + r.w / 2, y: 194, vx: 10, vy: 0, v: 0, eye: 0, ph: 0 });
    expect(lookAtScreens(w.actors, views)).toBe(1);
  });
  it("every board anchor stays inside the scene", () => {
    for (const list of Object.values(ANCHORS)) for (const r of list) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(MAP_W);
      expect(r.y + r.h).toBeLessThanOrEqual(MAP_H);
    }
  });
  it("sky is darker at night than at noon", () => {
    expect(skyColor(0, "clear")).toBeLessThan(skyColor(12 * 60, "clear"));
  });
});
