// 玩家放款（階段 8.2）的伺服器端：玩家金融業把可動用現金借給其他玩家商場。規格見 docs/venture-finance.md 8.2。
// 資金路徑（equity.md 第十二條）：借款＝放款事業現金 → 借款方商場現金；每日還款（本金＋利息）＝借款方商場現金 → 放款事業現金；
// 壞帳＝放款方註銷剩餘本金（錢已在借款方手上、不退回）。兩邊商場各有時鐘，所以收付都走「借款方模擬端寫 outbox → 這裡取走並清空
// → 在放款方商場上同步入帳」；放款方收不到（借款記錄不在）就把錢退回借款方，寧可漏寄也不重寄、錢不消失也不憑空增加。
import {
  LEND,
  dayOfTick,
  financeBlocker,
  lendBlock,
  lendLimit,
  lendOf,
  lendOutstanding,
  lendView,
  pairFlowBlock,
  peerLimit,
  peerRate,
  reserveOf,
  underwriteInput,
  insView,
  type Grade,
  type LendRec,
  type LenderView,
  type LendGrade,
  type MallState,
  type PeerLoan,
  type PeerOut,
} from "@coidle/shared";
import type { Repo } from "../db/repo";
import { ServiceError } from "../services/errors";
import { addLog } from "../sim/state";
import { addPeerLoan, repayPeerLoan } from "../sim/finance";
import { lendOut, lendReceive, lendKey } from "../sim/deep/financeLend";
import { walletOf } from "../sim/wallet";
import { financeVentureOf } from "./insurance";

export interface LendHost {
  peek(mallId: number): MallState;
  mutate(mallId: number, fn: (s: MallState) => void): void;
  related?(a: number, b: number): boolean;
  assertInWorld(mallId: number): void;
  assertCanInteract?(mallId: number): void;
  serverTick(): number;
}

const META = "lend_registry";
const META_BORROWERS = "lend_borrowers";
const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;

export class LendingService {
  constructor(
    private readonly repo: Repo,
    private readonly now: () => number,
    private readonly host: LendHost,
    private readonly nameOf: (mallId: number) => string,
  ) {}

  // ───────── 登記簿 ─────────
  private ids(key: string): number[] {
    try {
      const a = JSON.parse(this.repo.getMeta(key) ?? "[]") as unknown;
      return Array.isArray(a) ? a.filter((x): x is number => Number.isInteger(x)) : [];
    } catch {
      return [];
    }
  }
  private save(key: string, ids: number[]): void {
    this.repo.setMeta(key, JSON.stringify([...new Set(ids)].sort((a, b) => a - b)));
  }
  /** 放款方開放放款後呼叫 */
  register(mallId: number): void {
    const ids = this.ids(META);
    if (!ids.includes(mallId)) this.save(META, [...ids, mallId]);
  }

  private lag(mallId: number): string | null {
    return financeBlocker(this.host.serverTick() - this.host.peek(mallId).tick);
  }

  // ───────── 借款方：可借的放款方名錄 ─────────
  lenders(forMall: number): LenderView[] {
    const out: LenderView[] = [];
    const sb = this.host.peek(forMall);
    const input = underwriteInput(sb);
    const credit = peerLimit(input, sb.finance?.peerBanUntil);
    for (const id of this.ids(META)) {
      if (id === forMall) continue;
      try {
        out.push(this.viewOf(id, forMall, credit));
      } catch {
        /* 商場不見了就略過 */
      }
    }
    return out;
  }

  private viewOf(lender: number, forMall: number, credit: ReturnType<typeof peerLimit>): LenderView {
    const s = this.host.peek(lender);
    const fv = financeVentureOf(s);
    if (!fv) throw new ServiceError(404, "這家金融業已經不在了");
    const d = lendView(fv.v);
    const room = Math.max(0, Math.min(lendLimit(d, reserveOf(fv.v)) - lendOutstanding(d), walletOf(s, fv.v)));
    const probe = Math.max(LEND.minLoan, Math.min(credit.limit, d.maxPerLoan, room));
    let block: string | null = credit.why;
    if (!block && this.host.related?.(forMall, lender)) block = "關係企業（有共同經營者）與同集團之間不能互相借貸";
    if (!block) block = lendBlock(d, reserveOf(fv.v), walletOf(s, fv.v), credit.grade, probe, insView(fv.v).advance);
    return {
      mallId: lender,
      mallName: this.nameOf(lender),
      ventureName: fv.v.name ?? "金融業",
      minGrade: d.minGrade,
      maxPerLoan: Math.min(d.maxPerLoan, LEND.perLoanCap),
      room: Math.floor(room),
      loans: Object.keys(d.loans).length,
      grade: credit.grade,
      rate: peerRate(credit.grade),
      limit: Math.min(credit.limit, d.maxPerLoan, Math.floor(room)),
      block,
    };
  }

  /** 放款方這一側：自己的借款清單（含 NPC 虛擬借款人） */
  loansOf(lender: number): LendRec[] {
    const fv = financeVentureOf(this.host.peek(lender));
    return fv ? Object.values(lendView(fv.v).loans) : [];
  }

  // ───────── 借款 ─────────
  borrow(borrower: number, lender: number, amount: number): PeerLoan {
    this.host.assertInWorld(borrower);
    this.host.assertCanInteract?.(borrower);
    if (!Number.isInteger(lender) || lender === borrower) throw new ServiceError(400, "請選擇另一座商場的金融業");
    this.host.assertInWorld(lender);
    if (!Number.isInteger(amount) || amount < LEND.minLoan) throw new ServiceError(400, `借款金額至少 ${money(LEND.minLoan)}（整數）`);
    // ① 關係企業與同集團
    if (this.host.related?.(borrower, lender)) throw new ServiceError(400, "關係企業（有共同經營者）與同集團之間不能互相借貸");
    // ⑥ 雙方都要追上伺服器時間（落後超過 1 遊戲日的商場看不到最新狀態，不能借貸）
    const lagB = this.lag(borrower);
    if (lagB) throw new ServiceError(400, lagB);
    const lagL = this.lag(lender);
    if (lagL) throw new ServiceError(400, `放款方${lagL}`);
    const sb = this.host.peek(borrower);
    const sl = this.host.peek(lender);
    const fv = financeVentureOf(sl);
    if (!fv) throw new ServiceError(404, "這家金融業已經不在了");
    // ② 借款方額度與評等（含違約後禁借、重整中不能借）
    const credit = peerLimit(underwriteInput(sb), sb.finance?.peerBanUntil);
    if (credit.why) throw new ServiceError(400, credit.why);
    if (amount > credit.limit) throw new ServiceError(400, `核定額度只有 ${money(credit.limit)}`);
    // ③ 來回借貸與 7 天流量
    const day = dayOfTick(sl.tick);
    const bv = financeVentureOf(sb);
    const reverse = (sl.finance?.peer ?? []).some((l) => l.lender === borrower) || (bv ? Object.values(lendView(bv.v).loans).some((l) => l.borrower === lender) : false);
    const out = lendView(fv.v).recent.filter((r) => r.borrower === borrower);
    const back = bv ? lendView(bv.v).recent.filter((r) => r.borrower === lender) : [];
    const flow = pairFlowBlock(out, back, amount, day, reverse);
    if (flow) throw new ServiceError(400, flow);
    // 放款方自己的限制
    const why = lendBlock(lendView(fv.v), reserveOf(fv.v), walletOf(sl, fv.v), credit.grade, amount, insView(fv.v).advance);
    if (why) throw new ServiceError(400, why);

    const rate = peerRate(credit.grade);
    const lenderName = this.nameOf(lender);
    // 借款方先入帳，再讓放款方付出；放款方那邊（最新狀態）再檢查一次，失敗就把借款方的入帳退回（同步、不會被別人插隊）
    let loan: PeerLoan | null = null;
    this.host.mutate(borrower, (x) => {
      loan = addPeerLoan(x, lender, lenderName, amount, rate);
    });
    const created = loan as PeerLoan | null;
    if (!created) throw new ServiceError(500, "借款建立失敗");
    try {
      this.host.mutate(lender, (x) => {
        const f2 = financeVentureOf(x);
        if (!f2) throw new ServiceError(404, "這家金融業已經不在了");
        const w = lendBlock(lendOf(f2.v), reserveOf(f2.v), walletOf(x, f2.v), credit.grade, amount, insView(f2.v).advance);
        if (w) throw new ServiceError(400, w);
        lendOut(x, f2.v, borrower, this.nameOf(borrower), created.id, amount, rate, created.startTick, created.dueTick, dayOfTick(x.tick));
      });
    } catch (e) {
      this.host.mutate(borrower, (x) => {
        x.funds -= amount;
        if (x.finance) x.finance.peer = (x.finance.peer ?? []).filter((l) => l.id !== created.id);
        addLog(x, "warn", `🏦 向「${lenderName}」的借款沒有成立，已退回。`);
      });
      throw e;
    }
    this.register(lender);
    this.save(META_BORROWERS, [...this.ids(META_BORROWERS), borrower]);
    return created;
  }

  /** 借款方提前還清一筆 */
  repay(borrower: number, loanId: string): void {
    this.host.assertInWorld(borrower);
    this.host.assertCanInteract?.(borrower);
    let err: string | null = null;
    this.host.mutate(borrower, (x) => {
      const r = repayPeerLoan(x, loanId);
      if (!r.ok) err = r.error;
    });
    if (err) throw new ServiceError(400, err);
    this.flushOne(borrower);
  }

  // ───────── 排程：每次 tickAll ─────────
  tick(): void {
    for (const b of this.ids(META_BORROWERS)) {
      try {
        this.flushOne(b);
        const s = this.host.peek(b);
        if ((s.finance?.peer?.length ?? 0) === 0 && (s.finance?.peerOut?.length ?? 0) === 0) this.save(META_BORROWERS, this.ids(META_BORROWERS).filter((x) => x !== b));
      } catch (e) {
        console.error(`lending tick failed for borrower ${b}`, e);
        try {
          this.host.peek(b);
        } catch {
          this.save(META_BORROWERS, this.ids(META_BORROWERS).filter((x) => x !== b)); // 商場不在了
        }
      }
    }
    for (const l of this.ids(META)) {
      try {
        if (!financeVentureOf(this.host.peek(l))) this.save(META, this.ids(META).filter((x) => x !== l));
      } catch {
        this.save(META, this.ids(META).filter((x) => x !== l));
      }
    }
  }

  /** 把借款方產生的還款與違約通知，一筆一筆在放款方商場上入帳／註銷 */
  flushOne(borrower: number): void {
    const s = this.host.peek(borrower);
    if (!s.finance?.peerOut?.length) return;
    let taken: PeerOut[] = [];
    this.host.mutate(borrower, (x) => {
      taken = x.finance?.peerOut ?? [];
      if (x.finance) x.finance.peerOut = [];
    });
    for (const e of taken) this.apply(borrower, e);
  }

  private apply(borrower: number, e: PeerOut): void {
    let accepted = false;
    try {
      this.host.mutate(e.to, (x) => {
        const fv = financeVentureOf(x);
        if (!fv) return;
        accepted = lendReceive(x, fv.v, borrower, e);
      });
    } catch (err) {
      console.error("lending apply failed", err);
    }
    // 放款方的借款記錄已不在（放款事業撤退／已結清）：還款不能消失，退回借款方；違約註銷沒有錢要退
    if (!accepted && e.k === "pay") {
      try {
        this.host.mutate(borrower, (x) => {
          x.funds += e.principal + e.interest;
          x.today.repairs -= e.interest;
          x.today.interestCost = (x.today.interestCost ?? 0) - e.interest;
        });
      } catch (err) {
        console.error("lending refund failed", err);
      }
    }
  }

  /** 管理室稽核：每家放款方的放款、利息、壞帳、近 7 天對各借款方的流量；只讀 */
  adminView(): {
    mallId: number;
    mallName: string;
    open: boolean;
    minGrade: string;
    outstanding: number;
    limit: number;
    lent: number;
    interest: number;
    losses: number;
    defaults: number;
    loans: { borrower: number | null; name: string; principal: number; outstanding: number; dailyRate: number; interest: number; dueTick: number }[];
    week: { borrower: number; amount: number }[];
  }[] {
    const out = [];
    for (const id of this.ids(META)) {
      try {
        const s = this.host.peek(id);
        const fv = financeVentureOf(s);
        if (!fv) continue;
        const d = lendView(fv.v);
        const day = dayOfTick(s.tick);
        const week = new Map<number, number>();
        for (const r of d.recent) if (r.day > day - LEND.flowDays) week.set(r.borrower, (week.get(r.borrower) ?? 0) + r.amount);
        out.push({
          mallId: id,
          mallName: this.nameOf(id),
          open: d.open,
          minGrade: d.minGrade,
          outstanding: lendOutstanding(d),
          limit: lendLimit(d, reserveOf(fv.v)),
          lent: d.lent,
          interest: d.interest,
          losses: d.losses,
          defaults: d.defaults,
          loans: Object.values(d.loans).map((l) => ({ borrower: l.borrower, name: l.name, principal: l.principal, outstanding: l.outstanding, dailyRate: l.dailyRate, interest: l.interest, dueTick: l.dueTick })),
          week: [...week.entries()].map(([borrower, amount]) => ({ borrower, amount })),
        });
      } catch {
        /* 商場不見了 */
      }
    }
    return out;
  }
}

export { lendKey };
