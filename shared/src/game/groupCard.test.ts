import { describe, expect, it } from "vitest";
import { TICKS_PER_DAY } from "./data";
import { GROUP_CARD, effMembers, memberTier, newMemberState, poolCap, poolNow, poolOf, splitClearing } from "./members";

describe("集團共用會員：純函式", () => {
  it("友店加成：跨店比例、小店上限、暖身期", () => {
    expect(poolOf(0, [1000])).toBe(GROUP_CARD.poolCapMin); // 400 被上限 150 擋下
    expect(poolOf(1000, [1000])).toBe(400);
    expect(poolOf(100, [])).toBe(0);
    expect(poolCap(2000)).toBe(4000);
    const link = { pool: 700, since: 0 };
    expect(poolNow(link, 0, TICKS_PER_DAY)).toBe(0);
    expect(poolNow(link, GROUP_CARD.rampDays * TICKS_PER_DAY, TICKS_PER_DAY)).toBe(700);
    expect(poolNow(link, (GROUP_CARD.rampDays * TICKS_PER_DAY) / 2, TICKS_PER_DAY)).toBe(350);
    expect(poolNow(undefined, 99, TICKS_PER_DAY)).toBe(0);
  });

  it("有效會員：沒連結＝自己；有連結＝集團回饋率、人數加友店加成，等級看合計", () => {
    const m = { ...newMemberState(), rate: 5, count: 200 };
    expect(effMembers(m, 0)).toEqual({ rate: 5, count: 200 });
    m.link = { groupId: 1, rate: 2, pool: 400, since: 0 };
    expect(effMembers(m, GROUP_CARD.rampDays * TICKS_PER_DAY)).toEqual({ rate: 2, count: 600 });
    expect(memberTier(effMembers(m, GROUP_CARD.rampDays * TICKS_PER_DAY)!.count).id).toBe("silver");
    expect(effMembers(undefined, 0)).toBeUndefined();
  });

  it("清算分攤：整數、總和不變、權重全 0 平分、沒有對象就是 0", () => {
    for (const [amt, w] of [[1000, [3, 1, 1]], [7, [1, 1, 1]], [1, [0, 0]], [999_999_999, [123, 456, 789, 0]]] as const) {
      const out = splitClearing(amt, [...w]);
      expect(out.reduce((a, b) => a + b, 0)).toBe(amt);
      expect(out.every((x) => Number.isInteger(x) && x >= 0)).toBe(true);
    }
    expect(splitClearing(100, [3, 1])).toEqual([75, 25]);
    expect(splitClearing(100, [])).toEqual([]);
    expect(splitClearing(0, [1, 2])).toEqual([0, 0]);
  });
});
