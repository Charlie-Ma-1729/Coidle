import { describe, expect, it } from "vitest";
import type { GState } from "@coidle/shared";
import { crowdSize, daylight, poseOf, snapshotOf, spotOf } from "./TalentStage.sim";

const DAY = Math.floor(Date.UTC(2027, 3, 10) / 86_400_000);
const A = (id: string, o: object = {}) => ({ id, area: "singer", pop: 40, skill: 50, pot: 70, stamina: 80, morale: 60, loyalty: 60, since: DAY, end: DAY + 300, ...o });
const mk = (artists: unknown[]): GState => ({ since: 0, assets: { rehearsal: 2, studio: 1 }, prices: {}, xp: {}, hist: [], profit: 0, deep: { talent: { area: "singer", artists } } }) as unknown as GState;

describe("藝人場景：快照", () => {
  it("依狀態分到練習室／舞台／錄音室／休息室", () => {
    const v = mk([
      A("singer-001", { job: { id: "live", start: DAY, due: DAY + 2, q: 1 } }),
      A("singer-002", { job: { id: "album", start: DAY, due: DAY + 9, q: 1 } }),
      A("singer-003", { lesson: { kind: "vocal", until: DAY + 3 } }),
      A("singer-004", { plan: "rest" }),
      A("singer-005", { hurt: DAY + 2 }),
      A("singer-006"),
    ]);
    const i = snapshotOf(v, { day: DAY, minute: 600 }, true);
    expect(i.artists.map((a) => a.pose)).toEqual(["live", "record", "lesson", "rest", "hurt", "idle"]);
    expect(i.artists.map((a) => a.zone)).toEqual(["stage", "studio", "practice", "lounge", "lounge", "lounge"]);
    expect(i.artists[4]!.slot).toBe(1);
    expect(i.rooms).toBe(2);
    expect(i.studios).toBe(1);
    expect(i.event).toBe(true);
    expect(i.fans).toBeGreaterThan(0);
  });
  it("沒有藝人＝空場景；人潮隨粉絲數長大、台上沒人時剩三成", () => {
    expect(snapshotOf(mk([]), { day: DAY, minute: 0 }, false).artists).toEqual([]);
    expect(crowdSize(0, true)).toBe(0);
    expect(crowdSize(60_000, true)).toBe(40);
    expect(crowdSize(60_000, false)).toBe(12);
    expect(crowdSize(9e9, true)).toBe(80);
    expect(poseOf(A("singer-009") as never, DAY).pose).toBe("idle");
  });
  it("站位在畫面內、窗光白天亮晚上暗", () => {
    for (const z of ["practice", "stage", "studio", "lounge"] as const)
      for (let k = 0; k < 16; k++) {
        const p = spotOf(z, k);
        expect(p.x).toBeGreaterThan(0);
        expect(p.x).toBeLessThan(360);
        expect(p.y).toBeLessThan(170);
      }
    expect(daylight(12 * 60)).toBe(1);
    expect(daylight(2 * 60)).toBeLessThan(0.1);
  });
  it("團體：成員排在一起、帶團體序號；周邊授權期內場景亮周邊攤", () => {
    const v = mk([A("idol-001", { area: "idol" }), A("singer-001"), A("idol-002", { area: "idol" }), A("idol-003", { area: "idol" })]);
    (v.deep!.talent as { troupes?: unknown }).troupes = [{ id: "grp-idol-01", area: "idol", members: ["idol-001", "idol-002", "idol-003"], since: DAY, chem: 60, bal: 1, merch: { until: DAY + 5 } }];
    const snap = snapshotOf(v, { day: DAY, minute: 600 }, false);
    expect(snap.artists.map((a) => a.troupe)).toEqual([0, 0, 0, -1]);
    expect(snap.troupes).toHaveLength(1);
    expect(snap.troupes[0]!.merch).toBe(true);
    expect(snap.troupes[0]!.size).toBe(3);
    expect(snapshotOf(v, { day: DAY + 9, minute: 600 }, false).troupes[0]!.merch).toBe(false);
  });
});
