import { afterEach, describe, expect, it } from "vitest";
import { TALENT_MEDIA, debutHeat, debutRoyalty, listHeat, listRoyalty, mediaBoost, mediaKindsOfJob, talentDay, talentOf, type GState } from "@coidle/shared";

// 藝人作品首發與上架（docs/talent-media.md）。

afterEach(() => {
  TALENT_MEDIA.enabled = true;
});

const venture = (): GState => ({ since: 0, assets: {}, prices: {}, xp: {}, hist: [], log: [], profit: 0, revenue: 0, cost: 0, cash: 10_000_000, deep: { talent: { area: "singer", artists: [{ id: "singer-001", area: "singer", pop: 60, skill: 60, pot: 80, stamina: 100, morale: 80, loyalty: 80, since: 0, end: 999, job: { id: "album", start: 0, due: 11, q: 1 } }] } } }) as unknown as GState;
const ctx = (day: number) => ({ day, shops: 5, level: 8, groups: 100 });

describe("作品規則", () => {
  it("熱度遞減、上架 15 天、分成有上限", () => {
    expect(debutHeat("record", 0)).toBe(1);
    expect(debutHeat("record", 9)).toBeCloseTo(0.6);
    expect(listHeat(14)).toBeCloseTo(0.2);
    expect(listHeat(15)).toBe(0);
    expect(mediaBoost("record", 1, true)).toBe(1.125);
    const w = { pay: 1_000_000, pop: 50 };
    expect(debutRoyalty(w, "record", 0, 0)).toBe(0);
    expect(listRoyalty(w, 12, 0)).toBeLessThan(listRoyalty(w, 1000, 0));
    expect(listRoyalty(w, 1000, 0)).toBeLessThan((w.pay * TALENT_MEDIA.listShare) / TALENT_MEDIA.listDays);
    expect(mediaKindsOfJob("album")).toEqual(["record", "song"]);
  });
  it("完成案子得到作品，過期作廢；關閉時不產生", () => {
    TALENT_MEDIA.enabled = false;
    const off = venture();
    talentDay(off, ctx(10), 1);
    expect(talentOf(off).works).toBeUndefined();
    TALENT_MEDIA.enabled = true;
    const v = venture();
    talentDay(v, ctx(10), 1);
    expect(talentOf(v).works).toMatchObject([{ id: 1, job: "album", artist: "singer-001", made: 10 }]);
    expect(talentOf(v).works![0]!.pay).toBeGreaterThan(0);
    talentDay(v, ctx(10 + TALENT_MEDIA.keepDays), 1);
    expect(talentOf(v).works).toEqual([]);
  });
});
