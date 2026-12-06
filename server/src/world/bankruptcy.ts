// 破產與商場重開的伺服器端（規則在 shared/game/bankruptcy.ts，狀態機在 sim/bankruptcy.ts，設計見 docs/bankruptcy.md）。
// 模擬端只管商場自己的帳；這裡處理跨實體的事，全部放在同一個資料庫交易裡、寧可漏做不重做：
//   ① 否認權：破產開始時，追回申立前 28 遊戲日內的股利與撤資（追回至錢包餘額為止，進財團）
//   ② 終結：股份作廢（個人、集團、法人持股）、REIT 持有人按口數領配當、記使用者的破產紀錄
//   ③ 重開：成員出資（錢包託管，或一次性的「再起金」）→ 重發股份 → 商場回到第 N+1 期
// 資金守恆：追回款＝錢包 → 財團（商場現金）；REIT 配當＝商場財團 → 持有人錢包（模擬端已把這筆從商場現金扣掉）；重開出資＝錢包 → 新商場現金；
// 再起金是唯一的新增來源（每帳號終生一次、只能用來重開出資）。
import { BANKRUPTCY, INITIAL_SHARES, TICKS_PER_DAY, assess, claimsOf, liquidationRate, type BankruptcyResult, type Claim, type MallState } from "@coidle/shared";
import type { Repo } from "../db/repo";
import { ServiceError } from "../services/errors";
import { reopenState } from "../sim/bankruptcy";

export interface BankruptcyHost {
  peek(mallId: number): MallState;
  mutate(mallId: number, fn: (s: MallState) => void): void;
  mallName(mallId: number): string;
  controllerOf(mallId: number): number | null;
  assertAuthority(mallId: number, userId: number, what: string): void;
  log(mallId: number, actor: string, text: string): void;
  /** 重開後要重新公告成員、刷新名錄 */
  afterReopen(mallId: number): void;
}

/** 真實 4 小時＝1 遊戲日 */
export const DAY_MS = 4 * 3_600_000;
const LOOKBACK_MS = BANKRUPTCY.lookbackDays * DAY_MS;

const led = (now: number, kind: "clawback" | "reopen_pledge" | "reopen_refund" | "bankrupt_payout" | "reit_redeem", note: string) => ({ kind, note, at: now });

export interface PledgeView {
  userId: number;
  name: string;
  amount: number;
  relief: boolean;
}

export interface BankruptcyView {
  mallId: number;
  stage: "none" | "warn" | "rehab" | "bankrupt" | "closed";
  /** 目前的資產（清算價值）、負債與判定 */
  assets: number;
  liabilities: number;
  insolvent: boolean;
  unable: string | null;
  /** 清算預估：一般債權可拿回幾成 */
  liqRate: number;
  claims: Claim[];
  result?: BankruptcyResult;
  record: { count: number; untilTick: number; kind: string } | null;
  generation: number;
  /** 歇業中：重開條件 */
  reopen?: {
    cooldownLeftDays: number;
    perMin: number;
    perMax: number;
    totalMin: number;
    pledges: PledgeView[];
    total: number;
    reliefAvailable: boolean;
    mine?: { amount: number; relief: boolean };
    ready: boolean;
  };
  /** 這位玩家自己的破產紀錄（使用者層） */
  userRecord?: { count: number; untilMs: number };
}

export class BankruptcyService {
  constructor(
    private readonly repo: Repo,
    private readonly now: () => number,
    private readonly host: BankruptcyHost,
  ) {}

  // ───────── 排程：每次 tickAll ─────────
  tick(): void {
    for (const id of this.repo.allMallIds()) {
      try {
        const s = this.host.peek(id);
        const ins = s.insolvency;
        if (!ins) continue;
        if (ins.stage === "bankrupt") this.claw(id, s);
        else if (ins.stage === "closed" && !ins.voided) this.finish(id, s);
      } catch (e) {
        console.error(`bankruptcy tick failed for mall ${id}`, e);
      }
    }
  }

  /** ① 否認權 */
  private claw(mallId: number, s: MallState): void {
    const ins = s.insolvency!;
    if (ins.clawDone) return;
    const rows = this.repo.payoutsSince(mallId, this.now() - LOOKBACK_MS);
    const per = new Map<number, number>();
    for (const r of rows) per.set(r.userId, (per.get(r.userId) ?? 0) + r.amount);
    let got = 0;
    let owed = 0;
    this.repo.tx(() => {
      for (const [userId, amt] of per) {
        const take = Math.min(amt, Math.floor(this.repo.walletOf(userId)));
        owed += amt;
        if (take > 0) {
          this.repo.addCash(userId, -take, led(this.now(), "clawback", `${this.host.mallName(mallId)} 破產：追回申立前的股利與撤資款`));
          got += take;
        }
      }
      this.repo.markClawed(mallId);
      this.host.mutate(mallId, (m) => {
        if (!m.insolvency) return;
        m.funds += got;
        m.insolvency.clawDone = true;
        m.insolvency.clawed = got;
      });
    });
    if (owed > 0) this.host.log(mallId, "管財人", `否認權：追回申立前 ${BANKRUPTCY.lookbackDays} 遊戲日內的股利與撤資 ${got.toLocaleString()}（應追 ${owed.toLocaleString()}，追到錢包餘額為止）`);
  }

  /** ② 終結：股份作廢、REIT 配當、使用者破產紀錄 */
  private finish(mallId: number, s: MallState): void {
    const ins = s.insolvency!;
    const controller = this.host.controllerOf(mallId);
    const owner = this.repo.members(mallId).find((m) => m.isOwner)?.userId ?? this.repo.members(mallId)[0]?.userId ?? null;
    const holders = this.repo.reitHolders(mallId);
    const owed = Math.max(0, Math.floor(ins.reitOwed ?? 0));
    const units = holders.reduce((a, h) => a + h.units, 0);
    this.repo.tx(() => {
      // REIT 持有人：按口數分配（零頭給口數最多的）
      if (holders.length > 0) {
        let left = owed;
        const share = holders.map((h) => ({ h, v: units > 0 ? Math.floor((owed * h.units) / units) : 0 }));
        left -= share.reduce((a, x) => a + x.v, 0);
        const big = share.slice().sort((a, b) => b.h.units - a.h.units || a.h.userId - b.h.userId)[0];
        if (big && left > 0) big.v += left;
        for (const x of share) {
          if (x.v > 0) this.repo.addCash(x.h.userId, x.v, led(this.now(), "reit_redeem", `${this.host.mallName(mallId)} 破產：REIT 配當`));
          this.repo.setReitUnits(mallId, x.h.userId, 0);
        }
        this.repo.deleteReitAsksOfMall(mallId);
        this.repo.touchReitOffering(mallId, false);
      }
      // 股份作廢（先留下管事者做紀錄），之後把全部股份暫放創辦人名下（只是讓估值與比例運算不除以零，重開時重新發行）
      this.repo.voidMallShares(mallId);
      if (owner !== null) this.repo.setAllShares(mallId, owner, INITIAL_SHARES);
      if (controller !== null) {
        const count = this.repo.bumpUserBankruptcy(controller, this.now() + BANKRUPTCY.recordDays * DAY_MS, this.now());
        this.host.log(mallId, "法院", `管事者留下破產紀錄（第 ${count} 次）`);
      }
      this.host.mutate(mallId, (m) => {
        if (m.insolvency) {
          m.insolvency.voided = true;
          m.insolvency.reitOwed = 0;
        }
      });
    });
    this.host.log(mallId, "法院", "破產手続終結：股份全部作廢，商場歇業，等待重開");
  }

  // ───────── 查詢 ─────────
  view(mallId: number, userId?: number): BankruptcyView {
    const s = this.host.peek(mallId);
    const a = assess(s);
    const ins = s.insolvency;
    const out: BankruptcyView = {
      mallId,
      stage: ins?.stage ?? "none",
      assets: Math.round(a.assets),
      liabilities: Math.round(a.liabilities),
      insolvent: a.insolvent,
      unable: a.unable,
      liqRate: ins?.stage === "closed" ? 0 : liquidationRate(s),
      claims: ins?.claims ?? (ins?.stage === "closed" ? [] : claimsOf(s)),
      ...(ins?.result ? { result: ins.result } : {}),
      record: s.bankruptcyRecord ? { count: s.bankruptcyRecord.count, untilTick: s.bankruptcyRecord.until, kind: s.bankruptcyRecord.kind } : null,
      generation: s.generation ?? 1,
      ...(userId !== undefined ? { userRecord: this.repo.userBankruptcy(userId) } : {}),
    };
    if (ins?.stage === "closed") {
      const pledges = this.repo.pledgesOf(mallId).map((p) => ({ userId: p.userId, name: this.repo.userById(p.userId)?.display_name ?? "成員", amount: p.amount, relief: p.relief }));
      const total = pledges.reduce((a2, p) => a2 + p.amount, 0);
      const mine = userId !== undefined ? pledges.find((p) => p.userId === userId) : undefined;
      const left = Math.max(0, (ins.reopenAt ?? 0) - s.tick);
      out.reopen = {
        cooldownLeftDays: Math.ceil(left / TICKS_PER_DAY),
        perMin: BANKRUPTCY.reopen.perMin,
        perMax: BANKRUPTCY.reopen.perMax,
        totalMin: BANKRUPTCY.reopen.totalMin,
        pledges,
        total,
        reliefAvailable: userId !== undefined ? !this.repo.reliefUsed(userId) : false,
        ...(mine ? { mine: { amount: mine.amount, relief: mine.relief } } : {}),
        ready: left === 0 && total >= BANKRUPTCY.reopen.totalMin,
      };
    }
    return out;
  }

  /** 開辦費加成：使用者在破產紀錄期內 */
  foundingMult(userId: number): number {
    const r = this.repo.userBankruptcy(userId);
    return r.untilMs > this.now() ? 1 + BANKRUPTCY.foundingUp : 1;
  }

  // ───────── 重開 ─────────
  private assertClosed(mallId: number): MallState {
    const s = this.host.peek(mallId);
    if (s.insolvency?.stage !== "closed" || !s.insolvency.voided) throw new ServiceError(409, "商場還沒歇業，不能重開");
    return s;
  }

  /** 成員出資：從錢包託管（金額在每人下限與上限之間）；或用一次性的再起金（金額＝下限，不扣錢包）。重複出資＝改金額（先退舊的） */
  pledge(mallId: number, userId: number, amount: number, relief: boolean): BankruptcyView {
    this.assertClosed(mallId);
    if (!this.repo.member(mallId, userId)) throw new ServiceError(403, "只有這座商場的成員可以出資");
    const R = BANKRUPTCY.reopen;
    if (relief) {
      if (this.repo.reliefUsed(userId)) throw new ServiceError(409, "再起金每個帳號終生只有一次，你已經用過了");
      amount = R.relief;
    }
    if (!Number.isInteger(amount) || amount < R.perMin || amount > R.perMax) throw new ServiceError(400, `每人出資要在 ${R.perMin.toLocaleString()}–${R.perMax.toLocaleString()} 之間（整數）`);
    this.repo.tx(() => {
      this.refundPledge(mallId, userId);
      if (!relief) {
        if (this.repo.walletOf(userId) < amount) throw new ServiceError(402, `錢包只有 ${this.repo.walletOf(userId).toLocaleString()}，不夠出資 ${amount.toLocaleString()}`);
        this.repo.addCash(userId, -amount, led(this.now(), "reopen_pledge", `${this.host.mallName(mallId)} 重開出資（託管）`));
      }
      this.repo.setPledge(mallId, userId, amount, relief);
    });
    return this.view(mallId, userId);
  }

  unpledge(mallId: number, userId: number): BankruptcyView {
    this.assertClosed(mallId);
    this.repo.tx(() => this.refundPledge(mallId, userId));
    return this.view(mallId, userId);
  }

  private refundPledge(mallId: number, userId: number): void {
    const old = this.repo.pledgesOf(mallId).find((p) => p.userId === userId);
    if (!old) return;
    if (!old.relief) this.repo.addCash(userId, old.amount, led(this.now(), "reopen_refund", `${this.host.mallName(mallId)} 重開出資退回`));
    this.repo.deletePledge(mallId, userId);
  }

  /** 管事的人按下重開：冷卻已過、出資合計達標。出資者按金額比例拿新發行的 10,000 股；沒出資的成員退出（創辦人留任）；商場回到第 N+1 期 */
  reopen(mallId: number, userId: number): BankruptcyView {
    this.host.assertAuthority(mallId, userId, "重開商場");
    const s = this.assertClosed(mallId);
    const left = (s.insolvency!.reopenAt ?? 0) - s.tick;
    if (left > 0) throw new ServiceError(409, `冷卻中，還要 ${Math.ceil(left / TICKS_PER_DAY)} 個遊戲日才能重開`);
    const pledges = this.repo.pledgesOf(mallId);
    const total = pledges.reduce((a, p) => a + p.amount, 0);
    if (total < BANKRUPTCY.reopen.totalMin) throw new ServiceError(409, `出資合計至少 ${BANKRUPTCY.reopen.totalMin.toLocaleString()}（目前 ${total.toLocaleString()}）`);
    const now = this.now();
    const members = this.repo.members(mallId);
    this.repo.tx(() => {
      // 股份：按出資比例發行，零頭給出資最多的人
      this.repo.voidMallShares(mallId);
      this.repo.setTotalShares(mallId, INITIAL_SHARES);
      this.repo.setTreasury(mallId, 0);
      const parts = pledges.map((p) => ({ p, sh: Math.floor((INITIAL_SHARES * p.amount) / total) }));
      let rest = INITIAL_SHARES - parts.reduce((a, x) => a + x.sh, 0);
      const big = parts.slice().sort((a, b) => b.p.amount - a.p.amount || a.p.userId - b.p.userId)[0]!;
      big.sh += rest;
      rest = 0;
      for (const x of parts) {
        this.repo.setShares(mallId, x.p.userId, x.sh);
        this.repo.basisAdd(mallId, x.p.userId, x.sh, x.p.amount, now);
        if (x.p.relief) this.repo.setReliefUsed(x.p.userId);
      }
      // 沒出資的成員退出（創辦人留任，避免商場沒有創辦人）
      for (const m of members) {
        if (pledges.some((p) => p.userId === m.userId) || m.isOwner) continue;
        this.repo.dropPendingOf(mallId, m.userId);
        this.repo.removeMember(mallId, m.userId, now);
      }
      this.repo.clearPledges(mallId);
      const gen = (s.generation ?? 1) + 1;
      this.repo.renameMall(mallId, `${this.host.mallName(mallId).replace(/（第\d+期）$/, "")}（第${gen}期）`);
      this.host.mutate(mallId, (m) => {
        const next = reopenState(m, total, now);
        for (const k of Object.keys(m)) delete (m as unknown as Record<string, unknown>)[k];
        Object.assign(m, next);
      });
    });
    this.host.log(mallId, "商場", `商場重新開幕（出資 ${total.toLocaleString()}，${pledges.length} 位股東）`);
    this.host.afterReopen(mallId);
    return this.view(mallId, userId);
  }
}
