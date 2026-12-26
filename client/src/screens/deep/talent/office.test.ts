import { describe, expect, it } from "vitest";
import type { GState } from "@coidle/shared";
import { nextStep, planOf, tutorialOf } from "./office";

const fresh = () => ({ assets: {}, prices: {}, xp: {}, hist: [], deep: {} }) as unknown as GState;

describe("藝人事務所主畫面", () => {
  it("六個房間排得進畫面，不重疊", () => {
    for (const portrait of [true, false]) {
      const p = planOf(portrait);
      expect(p.rooms).toHaveLength(6);
      for (const r of p.rooms) {
        expect(r.x + r.w).toBeLessThanOrEqual(p.W);
        expect(r.y + r.h).toBeLessThanOrEqual(p.H);
      }
      expect(new Set(p.rooms.map((r) => `${r.x},${r.y}`)).size).toBe(6);
    }
  });

  it("剛開辦：引導先去櫃台選專攻", () => {
    const v = fresh();
    expect(nextStep(v, 1).open).toEqual({ room: "desk" });
    expect(tutorialOf(v).every((q) => !q.done)).toBe(true);
  });
});
