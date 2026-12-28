// 破產程序的狀態機：預告 → 民事再生／破產清算 → 歇業 →（伺服器）重開。規則與數字見 shared/game/bankruptcy.ts、docs/bankruptcy.md。
// 全部是 (狀態, tick) 的決定性函式；跨實體的事（追回否認款、發 REIT 持有人、清法人持股、重開出資）由伺服器 world/bankruptcy.ts 處理，
// 它們只讀寫 insolvency 的幾個旗標（clawDone、reitOwed、holdCleared）。

import {
  BANKRUPTCY,
  CATEGORY_BY_ID,
  INDEX_START,
  ASSET_DEPR_BASE,
  ASSET_DEPR_EQUIP,
  TICKS_PER_DAY,
  TRUSTEES,
  assess,
  bankruptcyCause,
  claimsOf,
  cooldownTicks,
  dayOfTick,
  distribute,
  estFee,
  liquidationRate,
  liquidationValue,
  newFinanceState,
  recordTicks,
  rehabVote,
  type Insolvency,
  type MallState,
  type Shop,
} from "@coidle/shared";
import { vacate } from "./leasing";
import { addLog, createInitialState } from "./state";

export type BkResult = { ok: true; note: string } | { ok: false; error: string };

const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;
const DAY = TICKS_PER_DAY;
const REHAB_T = BANKRUPTCY.rehab;
const BK_T = BANKRUPTCY.bankrupt;

/** 距離程序開始過了幾個遊戲日 */
const daysSince = (s: MallState, ins: Insolvency): number => Math.floor((s.tick - ins.since) / DAY);

// ───────── 掛在指令管道上的檢查 ─────────

/** 重整、再生、清算期間不能做的事；可以做回傳 null */
export function insolvencyBlock(s: MallState, type: string): string | null {
  const st = s.insolvency?.stage;
  if (!st || st === "warn") return null;
  if (type === "touch") return null;
  if (st === "closed") return "商場已歇業，等待重開（成員到商場頁選擇重開出資）";
  if (st === "bankrupt") return `破產清算中，商場由管財人${s.insolvency!.trustee ?? ""}接管（唯讀）`;
  // rehab
  if (type === "takeLoan" || type === "repayLoan" || type === "setBizInsurance") return "民事再生期間禁止借款與個別清償（保全令）";
  return null;
}

/** 任何指令（含 touch）都算「有人上線」：破產預告期間用來決定要不要延長 */
export function markSeen(s: MallState): void {
  if (s.insolvency?.stage === "warn") s.insolvency.seen = true;
}

// ───────── 玩家指令 ─────────

export function fileRehab(s: MallState): BkResult {
  const st = s.insolvency?.stage;
  if (st === "rehab") return { ok: false, error: "已經在民事再生中" };
  if (st === "bankrupt" || st === "closed") return { ok: false, error: "破產程序已經開始，不能再申請再生" };
  const a = assess(s);
  if (!a.rehabOk) return { ok: false, error: "要先進入重整，或帳上現金為負，才能申請民事再生" };
  s.insolvency = { stage: "rehab", since: s.tick, filing: "self", stay: true, plan: {} };
  addLog(s, "warn", `⚖️ 向法院申請民事再生。保全令生效：停止還款與扣款，禁止股利、撤資與股份轉讓；${REHAB_T.openDays} 個遊戲日後開始決定。`);
  return { ok: true, note: "已申請民事再生" };
}

export function fileBankruptcy(s: MallState): BkResult {
  const st = s.insolvency?.stage;
  if (st === "bankrupt" || st === "closed") return { ok: false, error: "破產程序已經開始" };
  if (st !== "warn" && st !== "rehab") {
    const a = assess(s);
    if (!bankruptcyCause(a)) {
      return { ok: false, error: a.insolvent ? "還沒到支付不能：重整中現金為負滿 14 個遊戲日、貸款連續 6 期沒繳足或稅單逾期 30 日，才能申請破產" : "資產還大於負債（債務超過才能申請破產），可以考慮先進入重整或申請民事再生" };
    }
  }
  startBankruptcy(s, "self");
  return { ok: true, note: "已申請破產" };
}

export function submitPlan(s: MallState, rate: number): BkResult {
  const ins = s.insolvency;
  if (ins?.stage !== "rehab") return { ok: false, error: "目前不在民事再生程序" };
  if (ins.plan?.approvedAt !== undefined) return { ok: false, error: "再生計畫已經生效" };
  const d = daysSince(s, ins);
  if (d < REHAB_T.openDays + REHAB_T.claimDays) return { ok: false, error: "債權申報還沒結束，等申報期結束才能提出計畫" };
  if (d >= REHAB_T.openDays + REHAB_T.claimDays + REHAB_T.planDays) return { ok: false, error: "提出計畫的期限已過（已採預設計畫）" };
  if (!Number.isInteger(rate) || rate < 1 || rate > 100) return { ok: false, error: "清償率請輸入 1–100 的整數（%）" };
  const min = Math.ceil(liquidationRate(s) * 100);
  if (rate < min) return { ok: false, error: `清償率不得低於破產清算的預估配當（${min}%）——清算價值保障原則` };
  ins.plan = { ...ins.plan, rate };
  addLog(s, "info", `⚖️ 提出再生計畫：一般債權清償 ${rate}%，${REHAB_T.payDays} 個遊戲日內分期。`);
  return { ok: true, note: `已提出清償率 ${rate}% 的再生計畫` };
}

/** 展期協議（私的整理）：重整中、一次、剩餘期數 ×2；成功後逾期期數清零 */
export function extendLoans(s: MallState): BkResult {
  const f = s.finance;
  if (!f?.restructure) return { ok: false, error: "只有重整中才能向銀行協商展期" };
  if (f.extended) return { ok: false, error: "展期協議只能用一次" };
  if (f.loans.length === 0 && (f.peer?.length ?? 0) === 0) return { ok: false, error: "沒有貸款可以展期" };
  if (s.insolvency?.stage === "rehab" || s.insolvency?.stage === "bankrupt") return { ok: false, error: "法院程序中不能再協商展期" };
  for (const l of [...f.loans, ...(f.peer ?? [])]) {
    const remain = Math.max(1, Math.ceil((l.dueTick - s.tick) / DAY));
    const next = remain * BANKRUPTCY.extendMult;
    l.dueTick = s.tick + next * DAY;
    l.installment = Math.ceil(l.outstanding / next);
    l.missedDays = 0;
  }
  f.extended = true;
  addLog(s, "info", `🏦 與銀行達成展期協議：所有貸款剩餘期數放寬為 ${BANKRUPTCY.extendMult} 倍，逾期紀錄清零（只能用這一次）。`);
  return { ok: true, note: "展期協議成立" };
}

// ───────── 破產開始 ─────────

function startBankruptcy(s: MallState, filing: "self" | "bank"): void {
  const pool = liquidationValue(s);
  const trustee = TRUSTEES[Math.abs((s.seed ^ s.tick) | 0) % TRUSTEES.length]!;
  s.insolvency = {
    stage: "bankrupt",
    since: s.tick,
    filing,
    stay: true,
    trustee,
    sold: 0,
    simple: pool < estFee(pool),
    clawFrom: Math.max(0, s.tick - BANKRUPTCY.lookbackDays * DAY),
    clawDone: false,
  };
  // 歇業：客人幾乎不上門（沿用搬遷的歇業係數）
  s.modifiers.push({ kind: "traffic", persona: "all", mult: BANKRUPTCY.closedTraffic, endTick: s.tick + 400 * DAY });
  s.builds = [];
  addLog(s, "warn", `⚖️ 破產手続開始：${filing === "bank" ? "銀行申立" : "自行申立"}。管財人${trustee}接管商場，全部指令凍結；債權申報後逐日變賣資產。`);
}

/** 強制移付清算（追徵規費扣不足額） */
export function forceBankruptcy(s: MallState): void {
  const stage = s.insolvency?.stage;
  if (stage !== "bankrupt" && stage !== "closed") startBankruptcy(s, "bank");
}

// ───────── 每日 ─────────

/** 每個遊戲日結束時（日報、稅務之後）呼叫 */
export function bankruptcyDaily(s: MallState): void {
  const ins = s.insolvency;
  if (!ins) {
    watch(s);
    return;
  }
  if (ins.stage === "warn") warnDaily(s, ins);
  else if (ins.stage === "rehab") rehabDaily(s, ins);
  else if (ins.stage === "bankrupt") bankruptDaily(s, ins);
  else closedDaily(s);
}

/** 平常：累計現金為負的天數、檢查要不要進入破產預告（銀行自動申立） */
function watch(s: MallState): void {
  const neg = s.funds < 0;
  if (neg || s.distress) s.distress = { negDays: neg ? (s.distress?.negDays ?? 0) + 1 : 0 };
  if (s.distress && s.distress.negDays === 0 && !neg) delete s.distress;
  const a = assess(s);
  if (!bankruptcyCause(a)) return;
  s.insolvency = { stage: "warn", since: s.tick, filing: "bank", warnEnd: s.tick + BANKRUPTCY.warnDays * DAY, warnExt: 0, seen: false };
  addLog(s, "warn", `⚖️ 破產預告：${a.unable}，而且負債（${money(a.liabilities)}）超過清算價值（${money(a.assets)}）。${BANKRUPTCY.warnDays} 個遊戲日（約 24 小時）後銀行將申請破產；現在可以申請民事再生、補足資金或與銀行展期。`);
}

function warnDaily(s: MallState, ins: Insolvency): void {
  const neg = s.funds < 0;
  s.distress = { negDays: neg ? (s.distress?.negDays ?? 0) + 1 : 0 };
  const a = assess(s);
  if (!bankruptcyCause(a)) {
    delete s.insolvency;
    addLog(s, "info", "⚖️ 破產原因已經消失，預告解除。");
    return;
  }
  if (s.tick < (ins.warnEnd ?? 0)) return;
  if (!ins.seen && (ins.warnExt ?? 0) < BANKRUPTCY.warnExtMax) {
    ins.warnExt = (ins.warnExt ?? 0) + 1;
    ins.warnEnd = s.tick + BANKRUPTCY.warnDays * DAY;
    addLog(s, "warn", `⚖️ 預告期間沒有成員上線，延長 ${BANKRUPTCY.warnDays} 個遊戲日（第 ${ins.warnExt} 次）。`);
    return;
  }
  startBankruptcy(s, "bank");
}

// ───────── 民事再生 ─────────

function rehabDaily(s: MallState, ins: Insolvency): void {
  const plan = (ins.plan ??= {});
  const d = daysSince(s, ins);
  if (plan.approvedAt === undefined) {
    const planBy = REHAB_T.openDays + REHAB_T.claimDays + REHAB_T.planDays;
    if (d === REHAB_T.openDays) addLog(s, "info", "⚖️ 再生手続開始決定。債權人申報中（系統自動以帳上債務申報）。");
    if (d === REHAB_T.openDays + REHAB_T.claimDays) addLog(s, "info", `⚖️ 債權申報結束。請在 ${REHAB_T.planDays} 個遊戲日內提出再生計畫（清償率），逾期採預設計畫。`);
    if (d < planBy + REHAB_T.voteDays) return;
    // 表決
    const liq = liquidationRate(s);
    const rate = (plan.rate ?? Math.max(1, Math.ceil(liq * 100))) / 100;
    const revenueOk = s.reports.slice(-7).reduce((a, r) => a + r.revenue + r.rentIncome, 0) > 0;
    const vote = rehabVote(rate, claimsOf(s), liq, revenueOk);
    plan.rate = Math.round(rate * 100);
    plan.vote = vote;
    if (!vote.approved) {
      addLog(s, "warn", `⚖️ 再生計畫被債權人否決（同意金額 ${money(vote.yesAmount)} / ${money(vote.totalAmount)}）：${vote.lines.filter((l) => !l.yes).map((l) => `${l.who}：${l.reason}`).join("；")}。轉為破產清算。`);
      startBankruptcy(s, "self");
      return;
    }
    applyPlan(s, ins, rate);
    return;
  }
  // 履行（監督）
  const f = s.finance;
  const loans = [...(f?.loans ?? []), ...(f?.peer ?? [])];
  if (loans.length === 0) {
    delete s.insolvency;
    const until = s.tick + Math.round(recordTicks(1) / 2);
    s.bankruptcyRecord = { count: s.bankruptcyRecord?.count ?? 0, until: Math.max(until, s.bankruptcyRecord?.until ?? 0), lastAt: s.tick, kind: s.bankruptcyRecord?.kind ?? "rehab" };
    addLog(s, "info", "⚖️ 再生計畫履行完畢，程序終結。商場恢復正常經營（信用紀錄期仍在）。");
    return;
  }
  if (loans.some((l) => l.missedDays >= REHAB_T.missMax) || s.tick >= plan.approvedAt + (REHAB_T.payDays + 5) * DAY) {
    addLog(s, "warn", "⚖️ 沒有依再生計畫履行，法院廢止計畫、轉為破產清算（牽連破產）。");
    startBankruptcy(s, "self");
  }
}

function applyPlan(s: MallState, ins: Insolvency, rate: number): void {
  const f = (s.finance ??= newFinanceState());
  const day = dayOfTick(s.tick);
  let forgiven = 0;
  const reshape = (l: { outstanding: number; dailyRate: number; installment: number; dueTick: number; termDays: number; missedDays: number }): number => {
    const next = Math.ceil(l.outstanding * rate);
    const cut = l.outstanding - next;
    l.outstanding = next;
    l.dailyRate = 0;
    l.termDays = REHAB_T.payDays;
    l.dueTick = s.tick + REHAB_T.payDays * DAY;
    l.installment = Math.max(1, Math.ceil(next / REHAB_T.payDays));
    l.missedDays = 0;
    return cut;
  };
  for (const l of f.loans) forgiven += reshape(l);
  for (const l of f.peer ?? []) {
    const cut = reshape(l);
    forgiven += cut;
    if (cut > 0) (f.peerOut ??= []).push({ to: l.lender, id: l.id, k: "cut", principal: cut, interest: 0, day });
  }
  f.loans = f.loans.filter((l) => l.outstanding > 0);
  ins.plan!.approvedAt = s.tick;
  delete ins.stay;
  addLog(s, "info", `⚖️ 再生計畫認可：一般債權清償 ${Math.round(rate * 100)}%，免除 ${money(forgiven)}；剩餘 ${REHAB_T.payDays} 個遊戲日分期、免息。監督期間禁止股利、撤資與擴建。`);
}

// ───────── 破產清算 ─────────

/** 一間店變價的收入：庫存＋設備折舊價，各乘回收率 */
function shopProceeds(s: MallState, shop: Shop): number {
  const cat = CATEGORY_BY_ID[shop.category];
  if (!cat) return 0;
  const factor = ASSET_DEPR_BASE + (ASSET_DEPR_EQUIP * Math.min(100, Math.max(0, s.equipment ?? 0))) / 100;
  const stock = shop.mode === "direct" ? Math.max(0, shop.stock + (shop.incoming ?? []).reduce((a, i) => a + i.qty, 0)) * cat.refPrice * cat.costRatio : 0;
  return stock * BANKRUPTCY.recover.stock + cat.buildCost * shop.level * factor * BANKRUPTCY.recover.equip;
}

/** 破產期間不收固定成本與維修（財團付管財費）：把當天日報的固定支出退回 */
function refundFixed(s: MallState): void {
  const last = s.reports[s.reports.length - 1];
  if (last) s.funds += Math.max(0, last.fixed);
}

function bankruptDaily(s: MallState, ins: Insolvency): void {
  refundFixed(s);
  const d = daysSince(s, ins);
  if (ins.simple) {
    if (d < BK_T.openDays) return;
    settle(s, ins);
    return;
  }
  if (d === BK_T.openDays && !ins.claims) {
    ins.claims = claimsOf(s);
    addLog(s, "info", `⚖️ 破產手続開始決定。債權申報：共 ${ins.claims.length} 筆、${money(ins.claims.reduce((a, c) => a + c.amount, 0))}。`);
  }
  const sellFrom = BK_T.openDays + BK_T.claimDays;
  if (d >= sellFrom && d < sellFrom + BK_T.sellDays) {
    const target = Math.min(BK_T.sellDays, d - sellFrom + 1);
    while ((ins.sold ?? 0) < target) sellChunk(s, ins);
    return;
  }
  if (d >= sellFrom + BK_T.sellDays) {
    while ((ins.sold ?? 0) < BK_T.sellDays) sellChunk(s, ins);
    settle(s, ins);
  }
}

function sellChunk(s: MallState, ins: Insolvency): void {
  const left = BK_T.sellDays - (ins.sold ?? 0);
  if (!ins.holdCleared) {
    if ((s.holdMark ?? 0) > 0) {
      const v = Math.round(s.holdMark! * BANKRUPTCY.recover.hold);
      s.funds += v;
      addLog(s, "info", `⚖️ 管財人賣出法人持股，得款 ${money(v)}。`);
    }
    s.holdMark = 0;
    ins.holdCleared = true;
  }
  const shops = s.shops.slice().sort((a, b) => a.id.localeCompare(b.id));
  const n = Math.ceil(shops.length / left);
  let got = 0;
  const names: string[] = [];
  for (const shop of shops.slice(0, n)) {
    got += shopProceeds(s, shop);
    names.push(`「${shop.name}」`);
    vacate(s, shop);
  }
  s.funds += Math.round(got);
  ins.sold = (ins.sold ?? 0) + 1;
  if (names.length > 0) addLog(s, "info", `⚖️ 管財人變賣 ${names.join("、")}（庫存與設備），得款 ${money(got)}。`);
}

/** 配當與終結：債權人按順序受償，法人（這一期的商場）消滅，進入歇業 */
function settle(s: MallState, ins: Insolvency): void {
  const f = (s.finance ??= newFinanceState());
  const day = dayOfTick(s.tick);
  const pool = Math.max(0, Math.floor(s.funds));
  let result;
  if (ins.simple) {
    // 小額簡易版（同時廃止）：資產連手續費都不夠，只收固定費，債權不受償（放款玩家記壞帳）
    const fee = Math.min(pool, BANKRUPTCY.fee.simple);
    for (const l of f.peer ?? []) {
      (f.peerOut ??= []).push({ to: l.lender, id: l.id, k: "default", principal: l.outstanding, interest: 0, day });
    }
    result = { pool, fee, clawed: ins.clawed ?? 0, classes: [], generalRate: 0, residual: Math.max(0, pool - fee), tick: s.tick };
    s.funds = Math.max(0, pool - fee);
    addLog(s, "warn", `⚖️ 小額簡易手続：資產不足以支付管財費用，同時廃止。債權人沒有受償（手續費 ${money(fee)}）。`);
  } else {
    const claims = ins.claims ?? claimsOf(s);
    const dist = distribute(pool, claims);
    // 銀行、稅務、欠薪、供應商：錢離開遊戲；放款玩家：寄 pay＋default；REIT 持有人：交給伺服器發
    let reit = 0;
    const settleClaim = (c: { id: string; kind: string; owner?: number; ref?: string; amount: number }, paid: number) => {
      if (c.kind === "peer") {
        (f.peerOut ??= []).push({ to: c.owner!, id: c.ref!, k: "pay", principal: paid, interest: 0, day });
        if (c.amount - paid > 0) (f.peerOut ??= []).push({ to: c.owner!, id: c.ref!, k: "default", principal: c.amount - paid, interest: 0, day });
      } else if (c.kind === "reit" || c.kind === "reitArrears") reit += paid;
    };
    for (const c of claims) settleClaim(c, dist.paid[c.id] ?? 0);
    for (const c of dist.deficiency) settleClaim(c, dist.paid[c.id] ?? 0);
    ins.reitOwed = reit;
    result = { pool, fee: dist.fee, clawed: ins.clawed ?? 0, classes: dist.classes, generalRate: dist.generalRate, residual: dist.residual, tick: s.tick };
    s.funds = dist.residual;
    addLog(s, "warn", `⚖️ 配當完成：財團 ${money(pool)}，管財費用 ${money(dist.fee)}；一般債權受償 ${(dist.generalRate * 100).toFixed(1)}%。破產手続終結。`);
  }
  // 法人消滅：債務、稅單、貸款、保險、REIT 一併了結
  s.reit = undefined;
  s.tax.bills = [];
  s.tax.lossCarry = 0;
  s.finance = { ...newFinanceState(), score: 25, peerOut: f.peerOut ?? [], ...(f.peerNextId ? { peerNextId: f.peerNextId } : {}) };
  s.modifiers = s.modifiers.filter((m) => !(m.kind === "traffic" && m.mult === BANKRUPTCY.closedTraffic));
  s.modifiers.push({ kind: "traffic", persona: "all", mult: BANKRUPTCY.closedTraffic, endTick: s.tick + 400 * DAY });
  const count = (s.bankruptcyRecord?.count ?? 0) + 1;
  s.bankruptcyRecord = { count, until: s.tick + recordTicks(count), lastAt: s.tick, kind: "bankrupt" };
  delete s.distress;
  ins.stage = "closed";
  ins.since = s.tick;
  ins.result = result;
  ins.reopenAt = s.tick + cooldownTicks(count);
  delete ins.stay;
  delete ins.claims;
}

function closedDaily(s: MallState): void {
  // 歇業中：沒有店、沒有帳單、沒有成本
  s.tax.bills = [];
  const keep = Math.max(0, s.funds);
  s.funds = keep;
  s.shops = [];
  s.builds = [];
}

// ───────── 重開 ─────────

/** 重開：留下商場編號、名稱、位置、破產紀錄與歷史日誌；店、庫存、貸款、口碑、報表歸零；funds＝成員出資（加上清算殘餘） */
export function reopenState(old: MallState, funds: number, nowMs: number): MallState {
  const fresh = createInitialState(old.seed, old.tick, nowMs, { bare: true });
  fresh.clock = old.clock;
  fresh.flags = { ...old.flags };
  fresh.funds = Math.max(0, Math.floor(funds)) + Math.max(0, Math.floor(old.funds));
  fresh.localRep = fresh.peakLocal = Math.max(0, INDEX_START - BANKRUPTCY.reopenRepCut);
  fresh.touristHeat = fresh.peakTourist = Math.max(0, INDEX_START - BANKRUPTCY.reopenRepCut);
  fresh.today.startIndex = { localRep: fresh.localRep, touristHeat: fresh.touristHeat };
  if (old.site) fresh.site = old.site;
  if (old.bankruptcyRecord) fresh.bankruptcyRecord = old.bankruptcyRecord;
  fresh.finance = { ...newFinanceState(), score: 25 };
  fresh.generation = (old.generation ?? 1) + 1;
  fresh.log = [...old.log.slice(-20)];
  addLog(fresh, "info", `🏬 商場重新開幕（第 ${fresh.generation} 期）。口碑從頭累積，信用紀錄期內授信受限。`);
  return fresh;
}
