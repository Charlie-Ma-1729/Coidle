import { describe, expect, it } from "vitest";
import { GROUP_MIN_REVENUE, STARTER_QUESTS, dayOfTick, depositFor, jointOpenOn, memberPrice, type GState, type JointTender, type MallState } from "@coidle/shared";
import { advanceTo, applyCommand, createInitialState, type Command } from "./sim";

// 共同企業體標案（T2a）：集團選 2 個事業投標 → 各付保證金 → 開標 → 得標各簽一份合約／落標全額退還；撤標沒收 20%。

const START = (Date.UTC(2027, 3, 1) - 9 * 3_600_000) / 300_000;
const DAY = 288;
const apply = (s: MallState, c: Command): MallState => {
  const r = applyCommand(s, c);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const fails = (s: MallState, c: Command): string | null => {
  const r = applyCommand(s, c);
  return r.ok ? null : r.error;
};
const vOf = (s: MallState, key: string): GState => (s.ventures as Record<string, GState>)[key]!;

/** 開集團、開物流與飯店各撥 3 億，跑 10 天；再把兩邊調成「資格 A、近 7 日營收 300 萬」（共同企業體的前置條件） */
function ready(): MallState {
  let s = createInitialState(7, START, 0);
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  s.level = 8;
  s.funds = 100_000_000_000;
  s.totalRevenue = GROUP_MIN_REVENUE + 1;
  s = apply(s, { type: "foundGroup", name: "測試集團" });
  for (const [kind, assets] of [["logistics", { trucks: 8, cold: 1 }], ["hotel", { rooms: 32, onsen: 1 }]] as const) {
    s = apply(s, { type: "foundVenture", kind });
    s = apply(s, { type: "groupTransfer", from: "mall", to: kind, amount: 3_600_000_000 });
    s = apply(s, { type: "ventureOps", kind, assets: { ...assets } });
  }
  return advanceTo(structuredClone(s), s.tick + 10 * DAY);
}
function boost(s: MallState): MallState {
  const c = structuredClone(s);
  for (const key of ["logistics", "hotel"]) {
    const v = vOf(c, key);
    v.tn ??= { bids: {}, contracts: [], done: {}, breach: 0, recent: [] };
    for (const p of ["osaka", "hyogo", "kyoto", "nara", "wakayama"]) v.tn.done[p] = 20;
    for (const h of v.hist.slice(-7)) h.revenue = 36_000_000;
    const lg = v.deep?.logistics as { qual?: Record<string, unknown> } | undefined;
    if (lg) lg.qual = { ...(lg.qual ?? {}), kinki: { grade: "A", pts: 99, since: 0 } };
  }
  return c;
}
/** 往後找一份「物流＋飯店」都能參加的共同案 */
function pickJoint(s: MallState): { s: MallState; t: JointTender } {
  for (let i = 0; i < 80; i++) {
    const t = jointOpenOn(dayOfTick(s.tick)).find((x) => x.kinds.includes("logistics") && x.kinds.includes("hotel") && !s.group?.tj?.bids[x.id]);
    if (t) return { s: boost(s), t };
    s = advanceTo(structuredClone(s), s.tick + DAY);
  }
  throw new Error("找不到共同案");
}
const bid = (t: JointTender, price = Math.round(t.budget * 0.9), shares: Record<string, number> = { logistics: 50, hotel: 50 }): Command => ({ type: "tenderBid", kind: "joint", tenderId: t.id, price, shares });

describe("共同企業體標案", () => {
  it("沒有集團、成員不存在、比例不對、種類不符都被擋", () => {
    const base = createInitialState(7, START, 0);
    expect(fails(base, { type: "tenderBid", kind: "joint", tenderId: "J1-0", price: 1, shares: {} })).toMatch(/集團/);
    const { s, t } = pickJoint(ready());
    expect(fails(s, bid(t, undefined, { logistics: 50, ads: 50 }))).toMatch(/還沒有開辦/);
    expect(fails(s, bid(t, undefined, { logistics: 70, hotel: 20 }))).toMatch(/100%/);
    expect(fails(s, bid(t, undefined, { logistics: 100 }))).toMatch(/2–3/);
    expect(fails(s, { type: "tenderBid", kind: "joint", tenderId: "J9999-0", price: 1, shares: { logistics: 50, hotel: 50 } })).toMatch(/找不到/);
  });

  it("投標：兩邊各依出資比例付保證金、記在集團帳；同一份不能重投", () => {
    const { s: s0, t } = pickJoint(ready());
    const price = Math.round(t.budget * 0.9);
    const cashL = vOf(s0, "logistics").cash!;
    const cashH = vOf(s0, "hotel").cash!;
    const s = apply(s0, bid(t, price, { logistics: 60, hotel: 40 }));
    const b = s.group!.tj!.bids[t.id]!;
    expect(b.price).toBe(price);
    expect(b.shares).toEqual({ logistics: 0.6, hotel: 0.4 });
    expect(b.deposits.logistics).toBe(depositFor(memberPrice(price, 0.6), t.period));
    expect(b.deposits.hotel).toBe(depositFor(memberPrice(price, 0.4), t.period));
    expect(vOf(s, "logistics").cash).toBe(cashL - b.deposits.logistics!);
    expect(vOf(s, "hotel").cash).toBe(cashH - b.deposits.hotel!);
    expect(fails(s, bid(t, price))).toMatch(/已經投過/);
  });

  it("撤標沒收 20% 保證金", () => {
    const { s: s0, t } = pickJoint(ready());
    const cashL = vOf(s0, "logistics").cash!;
    const s1 = apply(s0, bid(t));
    const dep = s1.group!.tj!.bids[t.id]!.deposits.logistics!;
    const s2 = apply(s1, { type: "tenderWithdraw", kind: "joint", tenderId: t.id });
    expect(s2.group!.tj!.bids[t.id]).toBeUndefined();
    expect(vOf(s2, "logistics").cash).toBe(cashL - Math.round(dep * 0.2));
  });

  it("開標：得標＝兩邊各簽一份合約（金額加總＝全案報價）；落標＝全額退還。兩種結果都要守恆", () => {
    let won = 0;
    let lost = 0;
    for (const ratio of [0.72, 0.9, 0.98]) {
      const { s: s0, t } = pickJoint(ready());
      const price = Math.round(t.budget * ratio);
      const s1 = apply(s0, bid(t, price));
      const dep = s1.group!.tj!.bids[t.id]!.deposits;
      const cash1 = { logistics: vOf(s1, "logistics").cash!, hotel: vOf(s1, "hotel").cash! };
      // 只前進到開標當天結算完（合約隔天才開始履約，不會混進當天收支）
      let s = s1;
      while (dayOfTick(s.tick) <= t.closes) s = advanceTo(structuredClone(s), s.tick + DAY);
      expect(s.group!.tj!.bids[t.id]).toBeUndefined();
      const cl = vOf(s, "logistics").tn!.contracts.find((c) => c.tenderId === t.id);
      const ch = vOf(s, "hotel").tn!.contracts.find((c) => c.tenderId === t.id);
      if (cl && ch) {
        won++;
        expect(cl.price + ch.price).toBeGreaterThanOrEqual(price - 1);
        expect(cl.price + ch.price).toBeLessThanOrEqual(price + 1);
        expect(cl.deposit).toBe(dep.logistics);
        expect(ch.deposit).toBe(dep.hotel);
        expect(cl.end - cl.start + 1).toBe(t.period);
      } else {
        lost++;
        expect(cl).toBeUndefined();
        expect(ch).toBeUndefined();
        // 保證金已退回（事業現金回到投標前的水準，只差當天的營運收支，不會少掉保證金）
        expect(vOf(s, "logistics").cash!).toBeGreaterThan(cash1.logistics + dep.logistics! - 50_000_000);
        expect(vOf(s, "logistics").tn!.recent.some((r) => r.tenderId === t.id && !r.won)).toBe(true);
      }
    }
    expect(won + lost).toBe(3);
  });

  it("決定性：同樣的狀態同樣的指令，結果完全相同", () => {
    const { s: s0, t } = pickJoint(ready());
    const run = () => {
      let s = apply(structuredClone(s0), bid(t));
      while (dayOfTick(s.tick) <= t.closes + 3) s = advanceTo(structuredClone(s), s.tick + DAY);
      return JSON.stringify([vOf(s, "logistics").tn, vOf(s, "hotel").tn, s.group!.tj]);
    };
    expect(run()).toBe(run());
  });
});
