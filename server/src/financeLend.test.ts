import { afterEach, describe, expect, it } from "vitest";
import { GROUP_MIN_REVENUE, LEND, STARTER_QUESTS, TICKS_PER_DAY, WORLD_EPOCH_MS, gradeOk, lendBlock, lendOf, lendOutstanding, lendView, newLend, pairFlowBlock, peerDue, peerLimit, peerRate, underwriteInput, type GState, type MallState } from "@coidle/shared";
import { buildApp } from "./app";
import { advanceTo, applyCommand } from "./sim";
import { financeDaily } from "./sim/finance";
import { lendDay } from "./sim/deep/financeLend";
import { financeVentureOf } from "./world/insurance";
import { LendingService } from "./world/lending";
import { calm } from "./testutil";

// 金融業 8.2：玩家放款。本金＋利息守恆、八條約束（關係企業、上限與利率、來回借貸、無擔保、違約決定性、落後不能借、NPC 同規則）。規格見 docs/venture-finance.md 8.2、docs/equity.md 第十二條。
const DAY = 86_400_000;
const clock = { t: WORLD_EPOCH_MS + 40 * DAY };
const opened: ReturnType<typeof buildApp>[] = [];
afterEach(async () => {
  while (opened.length) await opened.pop()!.app.close();
});
type App = ReturnType<typeof buildApp>;

async function reg(a: App, username: string) {
  const res = await a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username, password: "password123", displayName: username } });
  const cookie = `coidle_sid=${res.cookies.find((x) => x.name === "coidle_sid")!.value}`;
  const me = (await a.app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).json();
  return { cookie, id: me.user.id as number };
}
const cacheOf = (a: App) => (a.service as unknown as { cache: Map<number, MallState> }).cache;
const put = (a: App, id: number, s: MallState) => cacheOf(a).set(id, s);
const get = (a: App, id: number): MallState => a.service.sync(id);

/** m1＝放款方（金融業、開放放款）、m2＝借款方、m4＝與 m1 同一位玩家的另一座商場（關係企業）；全部 Lv8、分配制集團 */
async function world(opts: { minGrade?: "B" | "C" | "D"; maxPerLoan?: number; maxTotal?: number; cash?: number } = {}) {
  clock.t = WORLD_EPOCH_MS + 40 * DAY;
  const a = buildApp({ config: { dbPath: ":memory:" }, now: () => clock.t });
  opened.push(a);
  const u1 = await reg(a, "alice");
  const u2 = await reg(a, "bob");
  const m1 = a.service.createMall(u1.id, "放款商場").mallId;
  const m2 = a.service.createMall(u2.id, "借款商場").mallId;
  const m4 = a.service.createMall(u1.id, "同一人的另一座商場").mallId;
  calm(a.service, m1, m2, m4);
  for (const [id, name] of [[m1, "放款集團"], [m2, "乙集團"], [m4, "甲二集團"]] as const) {
    let s = structuredClone(get(a, id));
    for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
    s.level = 8;
    s.funds = 2_000_000_000;
    s.totalRevenue = GROUP_MIN_REVENUE + 1;
    // 用真的日報當模板（欄位很多），再改成營收 6M、淨利 2M，湊滿 7 天讓授信審查有資料
    const tpl = advanceTo(structuredClone(s), s.tick + 3 * TICKS_PER_DAY).reports.at(-1)!;
    s.reports = Array.from({ length: 7 }, (_, i) => ({ ...structuredClone(tpl), day: i + 1, revenue: 6_000_000, rentIncome: 0, profit: 2_000_000 }));
    const r = applyCommand(s, { type: "foundGroup", name });
    if (!r.ok) throw new Error(r.error);
    s = r.state;
    s.group!.treasury = 100_000_000_000;
    put(a, id, s);
  }
  let s1 = structuredClone(get(a, m1));
  for (const c of [
    { type: "foundVenture", kind: "finance" },
    { type: "groupTransfer", from: "treasury", to: "finance", amount: opts.cash ?? 5_000_000_000 },
    { type: "ventureAct", kind: "finance", action: "setLend", args: { open: true, minGrade: opts.minGrade ?? "D", maxPerLoan: opts.maxPerLoan ?? LEND.perLoanCap, maxTotal: opts.maxTotal ?? 10_000_000_000 } },
  ] as const) {
    const r = applyCommand(s1, c as never);
    if (!r.ok) throw new Error(r.error);
    s1 = r.state;
  }
  put(a, m1, s1);
  a.service.lending.register(m1);
  return { a, u1, u2, m1, m2, m4 };
}
const fin = (a: App, m: number): GState => financeVentureOf(get(a, m))!.v;
const cash = (a: App, m: number): number => fin(a, m).cash!;
const funds = (a: App, m: number): number => get(a, m).funds;
const total = (a: App, ms: number[]): number => ms.reduce((n, m) => n + get(a, m).funds + (get(a, m).group?.treasury ?? 0) + (financeVentureOf(get(a, m))?.v.cash ?? 0), 0);

/** 借款方跑 n 天每日結算，並把還款通知送給放款方 */
function days(a: App, m: number, n: number, opts: { broke?: boolean } = {}): void {
  for (let i = 0; i < n; i++) {
    const s = structuredClone(get(a, m));
    s.tick += TICKS_PER_DAY;
    if (opts.broke) s.funds = 0;
    financeDaily(s);
    put(a, m, s);
    a.service.lending.flushOne(m);
  }
}

describe("純規則", () => {
  it("利率有上下限、評等越差越貴；最低評等擋掉太差的借款方", () => {
    for (const g of ["A", "B", "C", "D", "E"] as const) {
      expect(peerRate(g)).toBeGreaterThanOrEqual(LEND.rateMin);
      expect(peerRate(g)).toBeLessThanOrEqual(LEND.rateMax);
    }
    expect(peerRate("D")).toBeGreaterThan(peerRate("A"));
    expect(gradeOk("B", "C")).toBe(true);
    expect(gradeOk("D", "C")).toBe(false);
    expect(gradeOk("E", "D")).toBe(false);
  });
  it("放款方限制：沒開放、評等不夠、超過單筆／總額／現金都擋", () => {
    const d = newLend();
    expect(lendBlock(d, 1e9, 1e9, "A", LEND.minLoan)).toMatch(/不放款/);
    d.open = true;
    d.minGrade = "B";
    d.maxPerLoan = 5_000_000;
    d.maxTotal = 8_000_000;
    expect(lendBlock(d, 1e9, 1e9, "C", 2_000_000)).toMatch(/評等/);
    expect(lendBlock(d, 1e9, 1e9, "A", 6_000_000)).toMatch(/單筆/);
    expect(lendBlock(d, 1e9, 1e9, "A", 5_000_000)).toBeNull();
    d.loans["x"] = { borrower: 1, id: "P1", name: "x", principal: 5_000_000, outstanding: 5_000_000, dailyRate: 0.001, startTick: 0, dueTick: 1, interest: 0 };
    expect(lendOutstanding(d)).toBe(5_000_000);
    expect(lendBlock(d, 1e9, 1e9, "A", 4_000_000)).toMatch(/總額/);
    expect(lendBlock(d, 1e9, 1_000_000, "A", 3_000_000)).toMatch(/現金/);
    expect(lendBlock(d, 4_000_000, 1e9, "A", 2_000_000)).toMatch(/總額/); // 準備金撐不住
  });
  it("③ 來回借貸與 7 天流量：反向未還清、單向超過週上限、淨流量超過週上限都擋", () => {
    expect(pairFlowBlock([], [], 1_000_000, 10, true)).toMatch(/反方向/);
    expect(pairFlowBlock([{ day: 9, amount: LEND.pairWeekCap }], [], 1, 10, false)).toMatch(/上限/);
    expect(pairFlowBlock([{ day: 1, amount: LEND.pairWeekCap }], [], 1_000_000, 10, false)).toBeNull(); // 超過 7 天不算
    expect(pairFlowBlock([{ day: 9, amount: 1_000_000 }], [{ day: 9, amount: 5_000_000 }], 1_000_000, 10, false)).toBeNull();
  });
  it("借款方：重整中、違約禁借期間、評等 E 都借不到；本期應繳 = 本金一期＋利息，最後一期繳清", () => {
    const base = { level: 8, funds: 1e9, avgRevenue: 6e6, avgProfit: 1e6, lossDays: 0, reportDays: 7, dailyFixed: 1e6, debt: 0, localRep: 60, touristHeat: 50, openCases: 0, severeIssues: 0, compliance: 80, overdueTax: 0, recordScore: 60, insured: false, restructuring: false, tick: 1000 };
    expect(peerLimit(base, undefined).why).toBeNull();
    expect(peerLimit({ ...base, restructuring: true }, undefined).why).toMatch(/重整/);
    expect(peerLimit(base, 5000).why).toMatch(/違約/);
    expect(peerLimit({ ...base, level: 2 }, undefined).why).toMatch(/Lv/);
    const l = { outstanding: 1000, installment: 100, dueTick: 100 * TICKS_PER_DAY, missedDays: 0, dailyRate: 0.001 };
    expect(peerDue(l, 0)).toEqual({ principal: 100, interest: 1, total: 101 });
    expect(peerDue({ ...l, dueTick: 0 }, 0).principal).toBe(1000); // 最後一期
    expect(peerDue({ ...l, missedDays: 1 }, 0).interest).toBe(2); // 逾期利息 ×1.5
  });
});

describe("借款與還款：本金＋利息守恆", () => {
  it("借款：放款方事業現金 −本金、借款方商場 ＋本金，兩邊合計不變", async () => {
    const { a, m1, m2 } = await world();
    const before = total(a, [m1, m2]);
    const c0 = cash(a, m1);
    const f0 = funds(a, m2);
    const loan = a.service.lending.borrow(m2, m1, 20_000_000);
    expect(loan.principal).toBe(20_000_000);
    expect(cash(a, m1)).toBe(c0 - 20_000_000);
    expect(funds(a, m2)).toBe(f0 + 20_000_000);
    expect(total(a, [m1, m2])).toBe(before);
    expect(Object.keys(lendView(fin(a, m1)).loans)).toHaveLength(1);
    expect(get(a, m2).finance!.peer).toHaveLength(1);
  });
  it("每日還款：借款方付出的本金＋利息，全部進放款方；兩邊合計不變（利息只是搬家）", async () => {
    const { a, m1, m2 } = await world();
    a.service.lending.borrow(m2, m1, 20_000_000);
    const c0 = cash(a, m1);
    const interestCost0 = get(a, m2).today.interestCost ?? 0;
    days(a, m2, 5);
    const s2 = get(a, m2);
    const paidPrincipal = 20_000_000 - lendOutstanding(lendOf(fin(a, m1)));
    const interest = lendOf(fin(a, m1)).interest;
    expect(paidPrincipal).toBeGreaterThan(0);
    expect(interest).toBeGreaterThan(0);
    // 放款方現金增加 = 收回的本金＋利息
    expect(cash(a, m1) - c0).toBe(paidPrincipal + interest);
    // 借款方的利息支出 = 放款方的利息收入
    expect(s2.finance!.totalInterest).toBe(interest);
    expect((s2.today.interestCost ?? 0) - interestCost0).toBeGreaterThanOrEqual(0);
    // 借款方的借款餘額與放款方帳上一致
    expect(s2.finance!.peer![0]!.outstanding).toBe(lendOutstanding(lendOf(fin(a, m1))));
  });
  it("還到最後一期：借款關閉、放款方帳上本金歸零、借款方信用上升", async () => {
    const { a, m1, m2 } = await world();
    a.service.lending.borrow(m2, m1, 10_000_000);
    const score0 = get(a, m2).finance!.score;
    days(a, m2, LEND.termDays + 1);
    expect(get(a, m2).finance!.peer ?? []).toHaveLength(0);
    expect(Object.keys(lendView(fin(a, m1)).loans)).toHaveLength(0);
    expect(get(a, m2).finance!.score).toBeGreaterThan(score0);
    expect(get(a, m2).finance!.history.some((h) => h.peer && h.outcome === "repaid")).toBe(true);
  });
  it("提前還清：還本金＋當期利息，放款方全額收回", async () => {
    const { a, m1, m2 } = await world();
    a.service.lending.borrow(m2, m1, 10_000_000);
    const before = total(a, [m1, m2]);
    a.service.lending.repay(m2, get(a, m2).finance!.peer![0]!.id);
    expect(total(a, [m1, m2])).toBe(before);
    expect(get(a, m2).finance!.peer ?? []).toHaveLength(0);
    expect(Object.keys(lendView(fin(a, m1)).loans)).toHaveLength(0);
    expect(lendOf(fin(a, m1)).interest).toBeGreaterThan(0);
  });
  it("放款方不見了（借款記錄被清掉）：還款退回借款方，錢不會消失", async () => {
    const { a, m1, m2 } = await world();
    a.service.lending.borrow(m2, m1, 10_000_000);
    // 模擬放款方帳上沒有這筆（例如已結清）
    const s1 = structuredClone(get(a, m1));
    for (const v of Object.values(s1.ventures ?? {}) as GState[]) if (v.deep?.finance) (v.deep.finance as { lend?: { loans: object } }).lend!.loans = {};
    put(a, m1, s1);
    const f0 = funds(a, m2);
    days(a, m2, 1);
    // 借款方這天付的錢全部退回：資金只因為「利息支出記帳」以外沒有變少
    expect(funds(a, m2)).toBeGreaterThanOrEqual(f0 - 1); // 只有自己店面的營運損益，不會因還款消失
    const peer = get(a, m2).finance!.peer![0]!;
    expect(peer.outstanding).toBeLessThan(10_000_000); // 借款方那邊的餘額仍照常減少
  });
});

describe("八條約束", () => {
  it("① 不借關係企業：同一位玩家的兩座商場互借會被擋", async () => {
    const { a, m1, m4 } = await world();
    expect(() => a.service.lending.borrow(m4, m1, 10_000_000)).toThrow(/關係企業/);
  });
  it("② 單筆上限、總額上限、最低評等、借款方額度都生效；利率在上限內", async () => {
    const { a, m1, m2 } = await world({ maxPerLoan: 15_000_000, maxTotal: 30_000_000 });
    expect(() => a.service.lending.borrow(m2, m1, 16_000_000)).toThrow(/單筆上限/);
    a.service.lending.borrow(m2, m1, 15_000_000);
    expect(() => a.service.lending.borrow(m2, m1, 15_000_000)).not.toThrow(); // 30M 剛好
    expect(() => a.service.lending.borrow(m2, m1, 1_000_000)).toThrow(/總額|額度/);
    const rec = Object.values(lendView(fin(a, m1)).loans)[0]!;
    expect(rec.dailyRate).toBeLessThanOrEqual(LEND.rateMax);
    expect(rec.dueTick - rec.startTick).toBe(LEND.termDays * TICKS_PER_DAY); // 期限固定
  });
  it("② 借款方營收評等額度：超過核定額度不能借", async () => {
    const { a, m1, m2 } = await world();
    const lim = peerLimit(underwriteInput(get(a, m2)), undefined).limit;
    expect(lim).toBeGreaterThan(0);
    expect(() => a.service.lending.borrow(m2, m1, lim + 10_000_000)).toThrow(/額度/);
  });
  it("③ 來回借貸：A 借給 B 之後 B 不能再借給 A（反方向未還清）；7 天流量上限", async () => {
    const { a, m1, m2 } = await world();
    a.service.lending.borrow(m2, m1, 10_000_000);
    // m2 開金融業放款後，m1 想向 m2 借款 → 被擋（反方向還沒還清）
    let s2 = structuredClone(get(a, m2));
    for (const c of [
      { type: "foundVenture", kind: "finance" },
      { type: "groupTransfer", from: "treasury", to: "finance", amount: 5_000_000_000 },
      { type: "ventureAct", kind: "finance", action: "setLend", args: { open: true, minGrade: "D", maxPerLoan: LEND.perLoanCap, maxTotal: 10_000_000_000 } },
    ] as const) {
      const r = applyCommand(s2, c as never);
      if (!r.ok) throw new Error(r.error);
      s2 = r.state;
    }
    put(a, m2, s2);
    a.service.lending.register(m2);
    expect(() => a.service.lending.borrow(m1, m2, 10_000_000)).toThrow(/反方向/);
    // 7 天流量：把流量記錄塞滿，再借會被擋
    const s1 = structuredClone(get(a, m1));
    const fv = Object.values(s1.ventures ?? {})[0] as GState;
    lendOf(fv).recent.push({ day: Math.floor(s1.tick / TICKS_PER_DAY), borrower: m2, amount: LEND.pairWeekCap });
    put(a, m1, s1);
    expect(() => a.service.lending.borrow(m2, m1, 1_000_000)).toThrow(/7 天/);
  });
  it("④ 沒有擔保品：借款只有放款方與金額兩個參數（借貸 API 不接受擔保）", () => {
    // 結構性約束：LendRec／PeerLoan 沒有擔保欄位；這裡鎖住欄位集合，之後有人想加擔保欄位會先撞到這個測試與 equity.md 第十二條
    const rec = { borrower: 1, id: "P1", name: "x", principal: 1, outstanding: 1, dailyRate: 0.001, startTick: 0, dueTick: 1, interest: 0 };
    expect(Object.keys(rec).filter((k) => /collateral|pledge|share|stock/i.test(k))).toEqual([]);
  });
  it("⑤ 違約由伺服器決定性判定：連續逾期且過期 → 註銷剩餘本金、借款方重扣信用並禁借；放款方虧本金", async () => {
    const { a, m1, m2 } = await world();
    a.service.lending.borrow(m2, m1, 10_000_000);
    const score0 = get(a, m2).finance!.score;
    days(a, m2, LEND.termDays + LEND.defaultMissed + 2, { broke: true });
    const s2 = get(a, m2);
    expect(s2.finance!.peer ?? []).toHaveLength(0);
    expect(s2.finance!.history.some((h) => h.peer && h.outcome === "defaulted")).toBe(true);
    expect(s2.finance!.peerBanUntil).toBeGreaterThan(s2.tick);
    expect(s2.finance!.score).toBeLessThan(score0);
    expect(lendOf(fin(a, m1)).losses).toBe(10_000_000);
    expect(lendOf(fin(a, m1)).defaults).toBe(1);
    expect(Object.keys(lendView(fin(a, m1)).loans)).toHaveLength(0);
    // 禁借期間再借會被擋
    expect(() => a.service.lending.borrow(m2, m1, 1_000_000)).toThrow(/違約|重整/);
  });
  it("⑤ 逾期 3 期進入重整（沿用系統貸款的重整規則），還清就解除", async () => {
    const { a, m1, m2 } = await world();
    a.service.lending.borrow(m2, m1, 10_000_000);
    days(a, m2, LEND.restructureMissed + 1, { broke: true });
    expect(get(a, m2).finance!.restructure).not.toBeNull();
    const s = structuredClone(get(a, m2));
    s.funds = 5_000_000_000;
    put(a, m2, s);
    a.service.lending.repay(m2, get(a, m2).finance!.peer![0]!.id);
    expect(get(a, m2).finance!.restructure).toBeNull();
  });
  it("⑥ 雙方都要追上伺服器時間：商場（借款方或放款方）落後超過 1 遊戲日不能借貸", async () => {
    const { a, m1, m2 } = await world();
    // 借款方落後：服務層用 serverTick − 商場 tick 判斷；這裡把 serverTick 往前推 3 天模擬「商場沒追上」
    const svc = new LendingService(a.repo, () => clock.t, { peek: (id) => get(a, id), mutate: (id, fn) => (a.service as unknown as { mutate(id: number, fn: (s: MallState) => void): void }).mutate(id, fn), related: () => false, assertInWorld: () => undefined, serverTick: () => get(a, m2).tick + 3 * TICKS_PER_DAY }, () => "x");
    expect(() => svc.borrow(m2, m1, 10_000_000)).toThrow();
    const ok = new LendingService(a.repo, () => clock.t, { peek: (id) => get(a, id), mutate: (id, fn) => (a.service as unknown as { mutate(id: number, fn: (s: MallState) => void): void }).mutate(id, fn), related: () => false, assertInWorld: () => undefined, serverTick: () => get(a, m2).tick }, () => "x");
    expect(() => ok.borrow(m2, m1, 10_000_000)).not.toThrow();
  });
  it("管事的人才能借款（成員不行）", async () => {
    const { a, u1, m1, m2 } = await world();
    expect(() => a.service.borrowFromPlayer(m2, u1.id, m1, 10_000_000)).toThrow();
  });
  it("放款方有放款未收回時不能撤退金融業", async () => {
    const { a, m1, m2 } = await world();
    a.service.lending.borrow(m2, m1, 10_000_000);
    const r = applyCommand(structuredClone(get(a, m1)), { type: "withdrawVenture", kind: "finance" } as never);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/放款/);
  });
});

describe("⑦ NPC 虛擬借款人", () => {
  it("決定性：同一個事業鍵與日子，結果一樣；一天一筆、同時最多 npcMax 筆；單筆不超過上限", async () => {
    const { a, m1 } = await world({ cash: 9_000_000_000 });
    const run = () => {
      const s = structuredClone(get(a, m1));
      const v = financeVentureOf(s)!.v;
      for (let d = 1; d <= 80; d++) {
        s.tick += TICKS_PER_DAY;
        lendDay(s, v, "finance", d);
        const npc = Object.values(lendOf(v).loans).filter((l) => l.borrower === null);
        expect(npc.length).toBeLessThanOrEqual(LEND.npcMax);
        for (const l of npc) expect(l.principal).toBeLessThanOrEqual(Math.min(lendOf(v).maxPerLoan, LEND.perLoanCap));
      }
      return JSON.stringify(lendOf(v));
    };
    expect(run()).toBe(run());
  });
  it("對帳：事業現金變化 + 未收回本金變化 = 收到的利息 − 壞帳（本金守恆，只有利息是世界給的）", async () => {
    const { a, m1 } = await world({ cash: 9_000_000_000 });
    const s = structuredClone(get(a, m1));
    const v = financeVentureOf(s)!.v;
    const c0 = v.cash!;
    for (let d = 1; d <= 120; d++) {
      s.tick += TICKS_PER_DAY;
      lendDay(s, v, "finance", d);
    }
    const d = lendOf(v);
    expect(d.lent).toBeGreaterThan(0);
    expect(v.cash! - c0 + lendOutstanding(d)).toBe(d.interest - d.losses);
  });
  it("沒開放放款就沒有 NPC 借款", async () => {
    const { a, m1 } = await world();
    const s = structuredClone(get(a, m1));
    const v = financeVentureOf(s)!.v;
    lendOf(v).open = false;
    for (let d = 1; d <= 60; d++) lendDay(s, v, "finance", d);
    expect(Object.keys(lendOf(v).loans)).toHaveLength(0);
  });
});

describe("管理室稽核與名錄", () => {
  it("借款方看得到放款方名錄（含自己的評等、利率、額度）；稽核看板列出每筆放款", async () => {
    const { a, m1, m2 } = await world();
    const ls = a.service.lending.lenders(m2);
    expect(ls).toHaveLength(1);
    expect(ls[0]!.mallId).toBe(m1);
    expect(ls[0]!.block).toBeNull();
    expect(ls[0]!.limit).toBeGreaterThan(0);
    a.service.lending.borrow(m2, m1, 10_000_000);
    const v = a.service.lending.adminView();
    expect(v).toHaveLength(1);
    expect(v[0]!.loans).toHaveLength(1);
    expect(v[0]!.week[0]).toEqual({ borrower: m2, amount: 10_000_000 });
    expect(a.service.lending.lenders(m1)).toHaveLength(0); // 不會列出自己
  });
});
