import { describe, expect, it } from "vitest";
import { JOINT, JOINT_TYPES, checkJointBid, emptyBook, jointAnnouncedOn, jointById, jointOpenOn, jointScoreParts, parseShares, type JointMember, type JointTender } from "../../index";

const firstTender = (): JointTender => {
  for (let d = 0; d < 400; d++) {
    const t = jointAnnouncedOn(d)[0];
    if (t) return t;
  }
  throw new Error("none");
};
const mem = (key: string, kind: string, over: Partial<JointMember> = {}): JointMember => ({ key, kind, book: emptyBook(), histDays: 30, avgRevenue: 18_000_000, cash: 6e9, gradeOf: () => "A", ...over });

describe("共同企業體標案", () => {
  it("公告是決定性的、每天最多 1 件近畿案＋1 件地方案、發案方與種類合理", () => {
    expect(jointAnnouncedOn(100)).toEqual(jointAnnouncedOn(100));
    let n = 0;
    for (let d = 0; d < 300; d++) {
      const xs = jointAnnouncedOn(d);
      expect(xs.length).toBeLessThanOrEqual(2);
      expect(xs.filter((t) => !t.id.endsWith("-r0")).length).toBeLessThanOrEqual(1);
      for (const t of xs) {
        n++;
        expect(t.kind).toBe("joint");
        expect(t.kinds.length).toBeGreaterThanOrEqual(2);
        expect(t.rivals.length).toBeGreaterThanOrEqual(3);
        expect(jointById(t.id)).toEqual(t);
        expect(t.weights.price + t.weights.quality + t.weights.credit).toBeCloseTo(1, 1);
      }
    }
    expect(n).toBeGreaterThan(30);
    expect(n).toBeLessThan(160);
    expect([...Array(300).keys()].some((d) => jointAnnouncedOn(d).some((t) => t.id.endsWith("-r0")))).toBe(true);
    expect(JOINT_TYPES.every((x) => x.kinds.length >= 3)).toBe(true);
    expect(jointOpenOn(50).every((t) => t.closes >= 50)).toBe(true);
  });

  it("出資比例檢查", () => {
    expect(parseShares({ a: 50, b: 50 })).toEqual({ shares: { a: 0.5, b: 0.5 } });
    expect(parseShares({ a: 60, b: 30 })).toHaveProperty("error");
    expect(parseShares({ a: 90, b: 10 })).toHaveProperty("error"); // 少於 20%
    expect(parseShares({ a: 100 })).toHaveProperty("error");
    expect(parseShares({ a: 25, b: 25, c: 25, d: 25 })).toHaveProperty("error");
    expect(parseShares({ a: 33.5, b: 66.5 })).toHaveProperty("error");
  });

  it("投標檢查：種類、資格、單一事業的 30% 上限、保證金", () => {
    const t = firstTender();
    const [k1, k2] = t.kinds as [string, string];
    const day = t.announced;
    const price = t.budget;
    const members = [mem("m1", k1), mem("m2", k2)];
    const shares = { m1: 0.5, m2: 0.5 };
    // 單一事業 150 萬×30%＝45 萬，分攤之後各 ≤ 45 萬才過
    expect(checkJointBid(undefined, t, price, shares, members, day)).toBeNull();
    expect(checkJointBid(undefined, t, price, shares, [mem("m1", k1), mem("m2", k1)], day)).toMatch(/兩種以上/);
    expect(checkJointBid(undefined, t, price, shares, [mem("m1", k1), mem("m2", "staffing")], day)).toMatch(/只收/);
    expect(checkJointBid(undefined, t, price, shares, [mem("m1", k1, { gradeOf: () => "D" }), mem("m2", k2)], day)).toMatch(/入札資格不足/);
    expect(checkJointBid(undefined, t, price, shares, [mem("m1", k1, { avgRevenue: 1_200_000 }), mem("m2", k2)], day)).toMatch(/30%/);
    expect(checkJointBid(undefined, t, price, shares, [mem("m1", k1, { cash: 10 }), mem("m2", k2)], day)).toMatch(/保證金/);
    expect(checkJointBid(undefined, t, Math.round(t.budget * 0.5), shares, members, day)).toMatch(/低價調查/);
    expect(checkJointBid({ bids: { [t.id]: {} as never } }, t, price, shares, members, day)).toMatch(/已經投過/);
    expect(checkJointBid(undefined, t, price, shares, members, t.closes + 1)).toMatch(/截止/);
  });

  it("品質與信用依出資加權，異業合作 +3", () => {
    const t = firstTender();
    const [k1, k2] = t.kinds as [string, string];
    const a = jointScoreParts([mem("m1", k1), mem("m2", k2)], { m1: 0.5, m2: 0.5 });
    const same = jointScoreParts([mem("m1", k1), mem("m2", k1)], { m1: 0.5, m2: 0.5 });
    expect(a.quality - same.quality).toBeCloseTo(JOINT.mixedQualityBonus, 1);
    expect(a.credit).toBe(same.credit);
  });
});
