import { describe, expect, it } from "vitest";
import { BANKRUPTCY, TICKS_PER_DAY, TICK_MINUTES, assess, bankruptcyCause, cooldownTicks, distribute, rehabVote, trusteeFee, type Claim, type MallState } from "@coidle/shared";
import { advanceFully, applyCommand, createInitialState, type Command } from "./sim";
import { reopenState } from "./sim/bankruptcy";
import { financeOf } from "./sim/finance";

const START = (Date.UTC(2027, 2, 2) - 9 * 3_600_000) / (TICK_MINUTES * 60_000);
const DAY = TICKS_PER_DAY;

const must = (r: ReturnType<typeof applyCommand>): MallState => {
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const apply = (s: MallState, c: Command) => must(applyCommand(s, c));
const fails = (s: MallState, c: Command) => {
  const r = applyCommand(s, c);
  return r.ok ? null : r.error;
};

function mall(days = 10, seed = 7): MallState {
  let s = createInitialState(seed, START);
  s.flags.noWorldShocks = true;
  s.inspections.nextAt = { hygiene: s.tick + 10_000_000, fire: s.tick + 10_000_000 };
  s.funds = 20_000_000;
  s = advanceFully(s, s.tick + days * DAY);
  return s;
}

/** 逾期很久、資不抵債的商場：銀行貸款 3,000 萬、放款玩家 1,000 萬、現金 −500 萬 */
function broke(): MallState {
  const s = mall(10);
  const f = financeOf(s);
  const base = { principal: 30_000_000, outstanding: 30_000_000, dailyRate: 0.002, startTick: s.tick, dueTick: s.tick + 30 * DAY, termDays: 30, installment: 1_000_000, missedDays: 6, interestPaid: 0 };
  f.loans.push({ id: "L1", product: "working", lender: "tokiwa_fin", ...base });
  f.nextId = 2;
  f.peer = [{ id: "P1", lender: 99, lenderName: "テスト金融", ...base, principal: 10_000_000, outstanding: 10_000_000, installment: 333_334 }];
  f.restructure = { since: s.tick, reason: "overdue", forcedShops: [], nextRoundTick: s.tick + 3 * DAY };
  s.funds = -5_000_000;
  return s;
}

describe("配當順序與守恆（純函式）", () => {
  const claims: Claim[] = [
    { id: "reit", cls: "secured", kind: "reit", amount: 600_000, cap: 300_000 },
    { id: "tax", cls: "priority", kind: "tax", amount: 400_000 },
    { id: "bank:L1", cls: "general", kind: "bank", amount: 1_000_000 },
    { id: "peer:P1", cls: "general", kind: "peer", owner: 9, ref: "P1", amount: 1_000_000 },
  ];
  it("先管財費、再擔保、優先、一般；總額不多不少", () => {
    const pool = 3_000_000;
    const d = distribute(pool, claims);
    expect(d.fee).toBe(trusteeFee(pool));
    expect(d.paid.reit).toBe(300_000); // 擔保只能拿擔保品變價款
    expect(d.paid.tax).toBe(400_000);
    const total = d.fee + Object.values(d.paid).reduce((a, b) => a + b, 0) + d.residual;
    expect(total).toBe(pool);
    // 擔保不足額 300k 轉一般債權，三筆一般債權按比例
    expect(d.deficiency.map((x) => x.amount)).toEqual([300_000]);
    expect(d.generalRate).toBeGreaterThan(0.5);
    expect(d.generalRate).toBeLessThan(1);
  });
  it("錢不夠時優先債權先拿、一般債權什麼都沒有", () => {
    const d = distribute(500_000, claims);
    expect(d.paid.tax).toBe(Math.min(400_000, 500_000 - d.fee - (d.paid.reit ?? 0)));
    expect(d.generalRate).toBe(0);
    expect(d.fee + Object.values(d.paid).reduce((a, b) => a + b, 0) + d.residual).toBe(500_000);
  });
  it("零頭決定性分配、不超付", () => {
    const d = distribute(1_000_003, [
      { id: "a", cls: "general", kind: "bank", amount: 700_001 },
      { id: "b", cls: "general", kind: "trade", amount: 900_007 },
    ]);
    const sum = (d.paid.a ?? 0) + (d.paid.b ?? 0);
    expect(sum + d.fee + d.residual).toBe(1_000_003);
    expect(d.paid.a!).toBeLessThanOrEqual(700_001);
  });
  it("冷卻隨前科階乘、再生表決", () => {
    expect(cooldownTicks(1)).toBe(6 * DAY);
    expect(cooldownTicks(2)).toBe(18 * DAY);
    expect(cooldownTicks(5)).toBe(54 * DAY);
    const cl: Claim[] = [
      { id: "bank:L1", cls: "general", kind: "bank", grp: "bank:tokiwa_fin", amount: 9_000_000 },
      { id: "peer:P1", cls: "general", kind: "peer", grp: "peer:5", owner: 5, amount: 1_000_000 },
    ];
    expect(rehabVote(0.3, cl, 0.2, true).approved).toBe(true); // 0.3 ≥ 0.2×1.15
    expect(rehabVote(0.2, cl, 0.2, true).approved).toBe(false); // 低於清算 × 1.15
    expect(rehabVote(0.6, cl, 0.2, false).approved).toBe(false); // 營收沒起色：銀行（金額過半）否決
    expect(rehabVote(0.01, [], 0, true).approved).toBe(true);
  });
});

describe("破產程序：預告 → 清算 → 歇業", () => {
  it("健康的商場不是破產原因，也不能申請破產", () => {
    const s = mall(10);
    expect(bankruptcyCause(assess(s))).toBe(false);
    expect(fails(s, { type: "fileBankruptcy" })).toMatch(/還大於負債|還沒到支付不能/);
    expect(fails(s, { type: "fileRehab" })).toMatch(/重整|現金/);
  });

  it("資不抵債＋支付不能 → 銀行預告；有人上線不延長；預告期滿自動進入破產", () => {
    let s = broke();
    expect(bankruptcyCause(assess(s))).toBe(true);
    s = advanceFully(s, s.tick + DAY);
    expect(s.insolvency?.stage).toBe("warn");
    s = apply(s, { type: "touch" }); // 上線
    s = advanceFully(s, s.tick + (BANKRUPTCY.warnDays + 1) * DAY);
    expect(s.insolvency?.stage).toBe("bankrupt");
    expect(s.insolvency?.trustee).toBeTruthy();
    expect(s.insolvency?.stay).toBe(true);
    expect(fails(s, { type: "setPrice", shopId: s.shops[0]?.id ?? "x", price: 100 })).toMatch(/破產清算/);
  });

  it("沒人上線就延長，最多兩次", () => {
    let s = broke();
    s = advanceFully(s, s.tick + DAY);
    expect(s.insolvency?.stage).toBe("warn");
    s = advanceFully(s, s.tick + (BANKRUPTCY.warnDays * (BANKRUPTCY.warnExtMax + 1) + 1) * DAY);
    expect(s.insolvency?.warnExt ?? BANKRUPTCY.warnExtMax).toBe(BANKRUPTCY.warnExtMax);
    expect(s.insolvency?.stage).toBe("bankrupt");
  });

  it("全程走完：變賣、配當、放款玩家收到 pay＋default、商場歇業、紀錄與冷卻", () => {
    let s = broke();
    s = apply(s, { type: "fileBankruptcy" }); // 自行申立（破產原因成立）
    expect(s.insolvency?.stage).toBe("bankrupt");
    const shopsBefore = s.shops.length;
    expect(shopsBefore).toBeGreaterThan(0);
    s = advanceFully(s, s.tick + (BANKRUPTCY.bankrupt.openDays + BANKRUPTCY.bankrupt.claimDays + BANKRUPTCY.bankrupt.sellDays + 3) * DAY);
    const ins = s.insolvency!;
    expect(ins.stage).toBe("closed");
    expect(s.shops.length).toBe(0);
    const r = ins.result!;
    // 守恆：財團＝管財費＋各類受償＋殘餘
    expect(r.fee + r.classes.reduce((a, c) => a + c.paid, 0) + r.residual).toBe(r.pool);
    // 放款玩家：pay＋default＝原本金，沒有多也沒有少
    const out = financeOf(s).peerOut ?? [];
    const pay = out.filter((o) => o.k === "pay").reduce((a, o) => a + o.principal, 0);
    const lost = out.filter((o) => o.k === "default").reduce((a, o) => a + o.principal, 0);
    expect(pay + lost).toBe(10_000_000);
    expect(pay).toBeLessThanOrEqual(r.pool);
    // 債務一筆勾銷、紀錄與冷卻
    expect(financeOf(s).loans.length).toBe(0);
    expect(s.tax.bills.length).toBe(0);
    expect(s.bankruptcyRecord?.count).toBe(1);
    expect(s.bankruptcyRecord!.until).toBeGreaterThan(s.tick);
    expect(ins.reopenAt).toBeGreaterThan(s.tick);
    expect(fails(s, { type: "setHours", open: 9, close: 20 })).toMatch(/歇業/);
  });

  it("重開：店與貸款歸零、保留紀錄、第 2 期、授信評等上限與保費加成", () => {
    let s = broke();
    s = apply(s, { type: "fileBankruptcy" });
    s = advanceFully(s, s.tick + 16 * DAY);
    expect(s.insolvency?.stage).toBe("closed");
    const n = reopenState(s, 3_000_000, 0);
    expect(n.insolvency).toBeUndefined();
    expect(n.shops.length).toBe(0);
    expect(n.funds).toBeGreaterThanOrEqual(3_000_000);
    expect(n.generation).toBe(2);
    expect(n.bankruptcyRecord?.count).toBe(1);
    expect(n.localRep).toBeLessThan(50);
    expect(financeOf(n).loans.length).toBe(0);
  });
});

describe("民事再生與展期", () => {
  it("展期協議：重整中可用一次，剩餘期數 ×2、逾期清零", () => {
    let s = broke();
    const before = financeOf(s).loans[0]!.dueTick - s.tick;
    s = apply(s, { type: "extendLoans" });
    expect(financeOf(s).loans[0]!.dueTick - s.tick).toBe(before * BANKRUPTCY.extendMult);
    expect(financeOf(s).loans[0]!.missedDays).toBe(0);
    expect(fails(s, { type: "extendLoans" })).toMatch(/只能用一次/);
  });

  it("申請再生 → 保全令（不扣款）→ 提出計畫 → 表決通過 → 貸款依清償率削減；放款方收到 cut；履行完畢程序終結", () => {
    let s = broke();
    financeOf(s).loans[0]!.outstanding = 200_000_000; // 債務遠大於資產：清算預估很低，30% 的計畫能通過
    s = apply(s, { type: "fileRehab" });
    expect(s.insolvency?.stage).toBe("rehab");
    s.funds = 3_000_000; // 保全期間有現金進貨，營收恢復（銀行表決看近 7 日營收）
    expect(fails(s, { type: "takeLoan", product: "working", amount: 1_000_000 })).toMatch(/再生/);
    expect(fails(s, { type: "submitPlan", rate: 30 })).toMatch(/債權申報還沒結束/);
    s = advanceFully(s, s.tick + 3 * DAY);
    const outBefore = financeOf(s).loans[0]!.outstanding;
    expect(outBefore).toBe(200_000_000); // 保全令：沒扣款、沒計息
    expect(fails(s, { type: "submitPlan", rate: 0 })).toMatch(/1–100/);
    s = apply(s, { type: "submitPlan", rate: 30 });
    s = advanceFully(s, s.tick + 11 * DAY);
    expect(s.insolvency?.plan?.approvedAt).toBeDefined();
    expect(s.insolvency?.stay).toBeUndefined();
    const f = financeOf(s);
    expect(f.loans[0]!.outstanding).toBeLessThanOrEqual(Math.ceil(200_000_000 * 0.3));
    expect(f.loans[0]!.dailyRate).toBe(0);
    const cut = (f.peerOut ?? []).filter((o) => o.k === "cut").reduce((a, o) => a + o.principal, 0);
    expect(cut).toBe(7_000_000); // 1,000 萬 × 70%
    // 有錢了就把剩下的分期還完 → 程序終結
    s.funds = 900_000_000;
    s = advanceFully(s, s.tick + 70 * DAY);
    expect(s.insolvency).toBeUndefined();
    expect(financeOf(s).loans.length).toBe(0);
    expect(s.bankruptcyRecord?.kind).toBe("rehab");
  });

  it("表決被否決（清償率太低）→ 轉破產", () => {
    let s = broke();
    // 讓資產可觀：清算預估高，低清償率被否決
    s.funds = 60_000_000;
    s.finance!.loans[0]!.outstanding = 70_000_000;
    s.finance!.peer = [];
    s = apply(s, { type: "fileRehab" });
    s = advanceFully(s, s.tick + 3 * DAY);
    s = apply(s, { type: "submitPlan", rate: 100 });
    // 先把計畫改成低清償率：直接動狀態模擬「玩家提出低率計畫」
    s.insolvency!.plan!.rate = 1;
    s.funds = 60_000_000;
    s = advanceFully(s, s.tick + 11 * DAY);
    expect(["bankrupt", "closed"]).toContain(s.insolvency?.stage);
  });
});
