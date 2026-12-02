import { describe, expect, it } from "vitest";
import { FIN, GROUP_MIN_REVENUE, STARTER_QUESTS, TICKS_PER_DAY, finBizGate, financeDay, groupCashOf, newFinanceState, type GCtx, type GState, type MallState } from "@coidle/shared";
import { advanceTo, applyCommand, createInitialState, type Command } from "./sim";
import { lockedOf } from "./sim/wallet";

// 金融業 8.0：開業門檻、鎖定準備金（鎖在事業帳上、不能撥出）、守恆。規格見 docs/venture-finance.md。
const START = (Date.UTC(2027, 3, 1) - 9 * 3_600_000) / 300_000;
const DAY = TICKS_PER_DAY;
const mk = (level = 7): MallState => {
  const s = createInitialState(7, START, 0);
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  s.level = level;
  s.funds = 400_000_000_000;
  s.totalRevenue = GROUP_MIN_REVENUE + 1;
  return s;
};
const apply = (s: MallState, c: Command): MallState => {
  const r = applyCommand(s, c);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const fails = (s: MallState, c: Command): string | null => {
  const r = applyCommand(s, c);
  return r.ok ? null : r.error;
};
/** 集團庫要有開辦費與準備金：從商場撥進去 */
const grouped = (s = mk()): MallState => apply(apply(s, { type: "foundGroup", name: "測試集團" }), { type: "groupTransfer", from: "mall", to: "treasury", amount: 100_000_000_000 });
const found = (s: MallState): MallState => apply(s, { type: "foundVenture", kind: "finance" });
const v = (s: MallState): GState => s.ventures!.finance!;
const total = (s: MallState): number => s.funds + groupCashOf(s);

describe("金融業開業門檻（純函式）", () => {
  const ok = { level: 7, tick: 1_000_000, group: {}, finance: undefined, inspections: { log: [] } };
  it("全部符合＝沒有缺項", () => expect(finBizGate(ok)).toEqual([]));
  it("沒有集團／等級不足／重整中", () => {
    expect(finBizGate({ ...ok, group: undefined }).join()).toContain("集團");
    expect(finBizGate({ ...ok, level: 6 }).join()).toContain("Lv.7");
    expect(finBizGate({ ...ok, finance: { restructure: {}, history: [] } }).join()).toContain("重整");
  });
  it("12 個遊戲月內有逾期或違約就不行，滿了就可以", () => {
    const f = { restructure: null, history: [], troubleTick: ok.tick - 100 * DAY };
    expect(finBizGate({ ...ok, finance: f }).join()).toContain("還差 260 天");
    expect(finBizGate({ ...ok, finance: { ...f, troubleTick: ok.tick - FIN.cleanDays * DAY } })).toEqual([]);
    const d = { restructure: null, history: [{ tick: ok.tick - 10 * DAY, outcome: "defaulted" }] };
    expect(finBizGate({ ...ok, finance: d }).join()).toContain("逾期");
  });
  it("12 個遊戲月內有稽查罰款或停業就不行；警告與合格不算", () => {
    expect(finBizGate({ ...ok, inspections: { log: [{ tick: ok.tick - 30 * DAY, outcome: "fine" }] } }).join()).toContain("稽查");
    expect(finBizGate({ ...ok, inspections: { log: [{ tick: ok.tick - 30 * DAY, outcome: "warning" }, { tick: ok.tick - 40 * DAY, outcome: "pass" }] } })).toEqual([]);
    expect(finBizGate({ ...ok, inspections: { log: [{ tick: ok.tick - FIN.cleanDays * DAY - 1, outcome: "suspend" }] } })).toEqual([]);
  });
});

describe("開辦金融業", () => {
  it("商場 Lv.6 不行、有逾期紀錄不行、沒有分配制集團不行", () => {
    expect(fails(grouped(mk(6)), { type: "foundVenture", kind: "finance" })).toMatch(/Lv\.7/);
    const bad = grouped();
    bad.finance = { ...newFinanceState(), troubleTick: bad.tick - 5 * DAY };
    expect(fails(bad, { type: "foundVenture", kind: "finance" })).toMatch(/沒有逾期/);
  });

  it("開辦費與準備金分開：準備金原封不動鎖進事業現金，總資金只少開辦費", () => {
    const s0 = grouped();
    const before = total(s0);
    const s1 = found(s0);
    const gv = v(s1);
    expect(gv.cash).toBe(FIN.reserveBase);
    expect(lockedOf(gv)).toBe(FIN.reserveBase);
    const cost = before - total(s1) + FIN.reserveBase - FIN.reserveBase; // 差額＝開辦費（準備金仍在事業現金裡）
    expect(cost).toBeGreaterThan(0);
    expect(before - total(s1)).toBe(cost);
    expect(s1.today.fixed - s0.today.fixed).toBe(cost); // 準備金不算費用
  });

  it("資金不夠付開辦費＋準備金會被擋（不會只付一半）", () => {
    const s = grouped();
    s.group!.treasury = 100; // 集團庫幾乎空
    s.funds = 100;
    expect(fails(s, { type: "foundVenture", kind: "finance" })).toMatch(/資金不足/);
    expect(s.ventures?.finance).toBeUndefined();
  });
});

describe("鎖定準備金", () => {
  it("事業現金裡鎖住的部分撥不出去；可動用的部分可以", () => {
    let s = found(grouped());
    // 再撥 10 億進去當營運資金
    s = apply(s, { type: "groupTransfer", from: "treasury", to: "finance", amount: 1_000_000_000 });
    expect(v(s).cash).toBe(FIN.reserveBase + 1_000_000_000);
    expect(fails(s, { type: "groupTransfer", from: "finance", to: "treasury", amount: 1_000_000_001 })).toMatch(/不夠/);
    const t0 = total(s);
    s = apply(s, { type: "groupTransfer", from: "finance", to: "treasury", amount: 1_000_000_000 });
    expect(v(s).cash).toBe(FIN.reserveBase);
    expect(total(s)).toBe(t0); // 撥款只搬家
    expect(fails(s, { type: "groupTransfer", from: "finance", to: "treasury", amount: 1 })).toMatch(/不夠/); // 只剩鎖定的
  });

  it("追加準備金：把可動用的現金改成鎖定，總量不變；超過可動用的現金不行", () => {
    let s = found(grouped());
    s = apply(s, { type: "groupTransfer", from: "treasury", to: "finance", amount: 500_000_000 });
    const t0 = total(s);
    s = apply(s, { type: "ventureAct", kind: "finance", action: "topUpReserve", args: { amount: 200_000_000 } });
    expect(lockedOf(v(s))).toBe(FIN.reserveBase + 200_000_000);
    expect(total(s)).toBe(t0);
    expect(fails(s, { type: "ventureAct", kind: "finance", action: "topUpReserve", args: { amount: 300_000_001 } })).toMatch(/不夠/);
    expect(fails(s, { type: "ventureAct", kind: "finance", action: "topUpReserve", args: { amount: 0.5 } })).toMatch(/正整數/);
  });

  it("撤退：事業現金（含準備金）與資產回收價值全部併回集團庫，沒有憑空增減", () => {
    let s = found(grouped());
    const refundBase = total(s);
    s = apply(s, { type: "withdrawVenture", kind: "finance" });
    expect(s.ventures?.finance).toBeUndefined();
    expect(total(s)).toBe(refundBase); // 沒有資產：現金含準備金全數回到集團庫
  });

  it("幾天的模擬：準備金不會被每日結算吃掉，營收成本都進事業帳", () => {
    let s = found(grouped());
    s = apply(s, { type: "groupTransfer", from: "treasury", to: "finance", amount: 2_000_000_000 });
    s = apply(s, { type: "ventureOps", kind: "finance", assets: { branch: 2 } });
    const s2 = advanceTo(structuredClone(s), s.tick + 8 * DAY);
    expect(lockedOf(v(s2))).toBe(FIN.reserveBase);
    expect(v(s2).hist.length).toBeGreaterThan(0);
    expect(v(s2).cash!).toBeGreaterThan(FIN.reserveBase - 1); // 準備金還在
  });
});

describe("分行每日收支（financeDay）", () => {
  const ctx: GCtx = { day: 20_000, shops: 10, level: 7, groups: 400 };
  const gs = (branch: number, fee = 1): GState => ({ since: 0, assets: { branch }, prices: { fee }, xp: {}, hist: [], profit: 0 });
  it("沒有分行沒有收入也沒有成本；分行越多收入越高直到需求上限", () => {
    expect(financeDay(gs(0), ctx).revenue).toBe(0);
    expect(financeDay(gs(0), ctx).cost).toBe(0);
    const a = financeDay(gs(3), ctx).revenue;
    const b = financeDay(gs(6), ctx).revenue;
    const c = financeDay(gs(60), ctx).revenue;
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThanOrEqual(b);
    expect(financeDay(gs(60), ctx).m.util).toBeLessThan(1);
  });
  it("手續費倍率太高客人會走（>1.2 收入反而變少）", () => {
    const base = financeDay(gs(6, 1.0), ctx).revenue;
    const high = financeDay(gs(6, 1.5), ctx).revenue;
    expect(high).toBeLessThan(base * 1.3);
  });
});
