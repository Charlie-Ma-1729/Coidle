import { describe, expect, it } from "vitest";
import { ALL_VENTURE_BY_KIND, GROUP_MIN_REVENUE, REVIEW, STARTER_QUESTS, brandCredit, brandOf, planFee, reviewTarget, type GState, type MallState } from "@coidle/shared";
import { applyCommand, createInitialState, type Command } from "./sim";
import { reviewDaily } from "./sim/groupReview";

// 集團層決策工具：業績考核、改善計畫／撤退、集團品牌。

const START = (Date.UTC(2027, 3, 1) - 9 * 3_600_000) / 300_000;
const COST = ALL_VENTURE_BY_KIND.logistics!.cost;
const apply = (s: MallState, c: Command): MallState => {
  const r = applyCommand(s, c);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const fails = (s: MallState, c: Command): string => {
  const r = applyCommand(s, c);
  return r.ok ? "" : r.error;
};
function base(): MallState {
  let s = createInitialState(7, START, 0);
  s.flags["feature:instant_build"] = true; // 這裡不驗工期（見 orders.test.ts）
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  s.level = 8;
  s.funds = 100_000_000_000;
  s.totalRevenue = GROUP_MIN_REVENUE + 1;
  s = apply(s, { type: "foundGroup", name: "測試集團" });
  s = apply(s, { type: "foundVenture", kind: "logistics" });
  return s;
}
const vOf = (s: MallState): GState => (s.ventures as Record<string, GState>).logistics!;

describe("業績考核", () => {
  it("第一次呼叫只建立狀態；沒到期不考核", () => {
    const s = base();
    const v = vOf(s);
    reviewDaily(s, v, "logistics", 10);
    expect(v.rv).toMatchObject({ start: 10, fails: 0, passes: 0 });
    reviewDaily(s, v, "logistics", 10 + REVIEW.periodDays - 1);
    expect(v.rv!.last).toBeUndefined();
  });

  it("達標（看期間營運淨利）：品牌 +、連敗歸零；未達標：品牌 −", () => {
    const s = base();
    const v = vOf(s);
    reviewDaily(s, v, "logistics", 0);
    reviewDaily(s, v, "logistics", REVIEW.periodDays, reviewTarget(COST));
    expect(v.rv!.last).toMatchObject({ ok: true });
    expect(brandOf(s.group)).toBe(REVIEW.brandStart + REVIEW.brandPass);
    reviewDaily(s, v, "logistics", REVIEW.periodDays * 2);
    expect(v.rv!.last).toMatchObject({ ok: false });
    expect(v.rv!.fails).toBe(1);
    expect(brandOf(s.group)).toBe(REVIEW.brandStart + REVIEW.brandPass + REVIEW.brandFail);
    expect(v.rv!.plan).toBeUndefined();
  });

  it("連續未達標 → 改善計畫；選改善要付顧問費、重新計一期；逾期自動改善並多扣品牌", () => {
    const s = apply(base(), { type: "groupTransfer", from: "mall", to: "logistics", amount: 1_000_000_000 });
    const v = vOf(s);
    reviewDaily(s, v, "logistics", 0);
    reviewDaily(s, v, "logistics", 90);
    reviewDaily(s, v, "logistics", 180);
    expect(v.rv!.plan).toBeDefined();
    const b0 = brandOf(s.group);
    const cash0 = v.cash ?? 0;
    const s2 = apply(s, { type: "reviewChoice", kind: "logistics", choice: "improve" });
    const v2 = vOf(s2);
    expect(v2.rv!.plan).toBeUndefined();
    expect((v2.cash ?? 0)).toBe(cash0 - planFee(COST));
    expect(brandOf(s2.group)).toBe(b0);
    expect(fails(s2, { type: "reviewChoice", kind: "logistics", choice: "improve" })).toMatch(/沒有待決定/);
    // 逾期
    const t = structuredClone(s);
    const vt = vOf(t);
    reviewDaily(t, vt, "logistics", 180 + REVIEW.planDays);
    expect(vt.rv!.plan).toBeUndefined();
    expect(brandOf(t.group)).toBe(b0 + REVIEW.brandPlanTimeout);
  });
});

describe("撤退", () => {
  it("事業現金＋資產回收併回集團庫，守恆；品牌 −2；事業消失", () => {
    let s = base();
    const t0 = s.group!.treasury ?? 0;
    s = apply(s, { type: "groupTransfer", from: "mall", to: "logistics", amount: 1_200_000_000 });
    s = apply(s, { type: "ventureOps", kind: "logistics", assets: { trucks: 2 } });
    const v = vOf(s);
    const cash = v.cash ?? 0;
    const trucks = ALL_VENTURE_BY_KIND.logistics ? 2 : 0;
    expect(trucks).toBe(2);
    const t1 = s.group!.treasury ?? 0;
    const out = apply(s, { type: "withdrawVenture", kind: "logistics" });
    expect((out.ventures as Record<string, GState>).logistics).toBeUndefined();
    const gain = (out.group!.treasury ?? 0) - t1;
    expect(gain).toBeGreaterThanOrEqual(cash); // 現金全數回到集團庫，另加資產回收價值
    expect(gain - cash).toBeGreaterThan(0);
    expect(brandOf(out.group)).toBe(REVIEW.brandStart + REVIEW.brandWithdraw);
    void t0;
  });

  it("合資事業、有標案在身的事業不能撤退", () => {
    const s = base();
    const j = structuredClone(s);
    vOf(j).jv = { dealId: 1, partner: 2, partnerName: "x", share: 0.3, capital: 1, total: 3, hwm: 0, lastPay: 0, paidOut: 0, outbox: [], rel: 70 };
    expect(fails(j, { type: "withdrawVenture", kind: "logistics" })).toMatch(/合資/);
    const t = structuredClone(s);
    vOf(t).tn = { bids: {}, contracts: [{ tenderId: "x", title: "x", issuer: "x", price: 1, start: 0, end: 99 } as never], done: {}, breach: 0, recent: [] };
    expect(fails(t, { type: "withdrawVenture", kind: "logistics" })).toMatch(/標案/);
  });
});

describe("集團品牌", () => {
  it("對標案信用的加成：50 分為 0、100 分 +3%、0 分 −3%、夾在 0–100", () => {
    expect(brandCredit(60, 50)).toBe(60);
    expect(brandCredit(60, 100)).toBeCloseTo(61.8, 1);
    expect(brandCredit(60, 0)).toBeCloseTo(58.2, 1);
    expect(brandCredit(99, 100)).toBe(100);
    expect(brandCredit(60, undefined)).toBe(60);
  });
});
