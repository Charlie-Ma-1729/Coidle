// 玩家商場的公開收購（TOB，階段 6.5 第一版：收購方的個人錢包 → 託管 → 應賣股東）。
// 規則：shared/src/game/tob.ts（時程、溢價、資格）、ma.ts（狀態機 nextTenderState）、securities.ts（預扣、配售、結算、擠出的金額）。
// 流程：宣告（預扣＝價×上限股數＋手續費，進託管）→ 公告期 → 收購期（股東應賣，鎖住那些股）→ 期滿：達最低股數就按比例收、
// 否則失敗退回 → 持股 ≥ 90% 擠出剩下的少數股東。所有狀態轉移都走 nextTenderState，回 null 就是錯誤。
// 這一版沒有：反壟斷審查（要商場層級的市占）、防禦手段（毒藥丸、白衣騎士）、延長收購期間、提高價格。
import { BURN, SQUEEZE_OUT_PCT, TOB, TOB_ACTIVE, escrowAccount, nextTenderState, squeezeOut, tobBlocker, tobReserve, tobSettle, type Move, type TenderEvent, type TenderKind, type TenderState, type TobTerms, type TobView } from "@coidle/shared";
import type { Repo, TobOfferRow } from "../db/repo";
import { ServiceError } from "../services/errors";

export interface TobHost {
  assertEquityMall(mallId: number): void;
  assertCap?(mallId: number, userId: number, sharesAfter: number, totalAfter: number): void;
  equityBlocker(userId: number): string | null;
  mallName(mallId: number): string;
  userName(userId: number): string;
  outstanding(mallId: number): number;
  authorityOf(mallId: number): number | null;
  /** 二級市場參考價（最近成交價，沒有就用 IPO 發行價） */
  refPrice(mallId: number): number;
  /** 把股份從甲移到乙（處理大股東離開紀錄與控制權變動） */
  move(mallId: number, fromId: number, toId: number, shares: number): void;
  /** 應賣／擠出的賣方證券所得稅（負數＝損益通算退稅）；要在股份移轉前呼叫 */
  saleTax(mallId: number, seller: number, buyer: number, shares: number, proceeds: number): number;
}

const led = (now: number, kind: "tob_escrow" | "tob_pay" | "tob_refund", note: string) => ({ kind, note, at: now });
const uidOf = (acct: string): number => Number(acct.slice(2));

export class TobService {
  constructor(
    private readonly repo: Repo,
    private readonly now: () => number,
    private readonly host: TobHost,
  ) {}

  private terms(o: TobOfferRow): TobTerms {
    return { offerId: `T${o.id}`, bidder: `w:${o.bidder}`, price: o.price, maxShares: o.max_shares, minShares: o.min_shares, kind: o.kind };
  }

  private go(o: TobOfferRow, ev: TenderEvent): TenderState {
    const next = nextTenderState(o.status as TenderState, ev);
    if (!next) throw new ServiceError(409, "這檔收購現在不能這樣做");
    this.repo.setTob(o.id, { status: next });
    o.status = next;
    return next;
  }

  /** 把一組 Move 記進真實帳本：託管是 tob_offers.escrow，其餘是個人錢包，BURN 累計進 fees。在交易內呼叫。 */
  private apply(o: TobOfferRow, moves: Move[]): void {
    const esc = escrowAccount(`T${o.id}`);
    let escrow = o.escrow;
    let fees = o.fees;
    let paid = o.paid;
    const name = this.host.mallName(o.mall_id);
    for (const m of moves) {
      if (m.from === esc) escrow -= m.amount;
      else if (m.from.startsWith("w:")) this.repo.addCash(uidOf(m.from), -m.amount, led(this.now(), m.to === esc ? "tob_escrow" : "tob_pay", `${name} 公開收購：${m.why}`));
      if (m.to === esc) escrow += m.amount;
      else if (m.to === BURN) fees += m.amount;
      else if (m.to.startsWith("w:")) {
        this.repo.addCash(uidOf(m.to), m.amount, led(this.now(), m.why === "tob_refund" ? "tob_refund" : "tob_pay", `${name} 公開收購：${m.why === "tob_refund" ? "退回預扣" : "股款"}`));
        if (m.why === "tob_pay" || m.why === "squeeze_pay") paid += m.amount;
      }
    }
    if (escrow < 0) throw new Error("tob escrow negative");
    this.repo.setTob(o.id, { escrow, fees, paid });
    o.escrow = escrow;
    o.fees = fees;
    o.paid = paid;
  }

  /** 賣方課稅後移股：股款已經進賣方錢包，這裡扣（或退）稅，稅記進這檔的 fees（離開遊戲） */
  private takeShares(o: TobOfferRow, acct: string, shares: number, moves: Move[]): void {
    const seller = uidOf(acct);
    const proceeds = moves.filter((m) => m.to === acct).reduce((a, m) => a + m.amount, 0);
    const tax = this.host.saleTax(o.mall_id, seller, o.bidder, shares, proceeds);
    if (tax !== 0) {
      const name = this.host.mallName(o.mall_id);
      this.repo.addCash(seller, -tax, led(this.now(), "tob_pay", `${name} 公開收購：${tax > 0 ? "證券所得稅" : "退稅"}`));
      o.fees += tax;
      this.repo.setTob(o.id, { fees: o.fees });
    }
    this.host.move(o.mall_id, seller, o.bidder, shares);
  }

  private view(o: TobOfferRow, userId?: number): TobView {
    const tenders = this.repo.tobTenders(o.id);
    const authority = this.host.authorityOf(o.mall_id);
    const mineShares = userId === undefined ? 0 : this.repo.tobTenderOf(o.id, userId);
    const freeFor = (uid: number) => this.repo.sharesOf(o.mall_id, uid) - this.repo.bookOpenOfUser(uid).filter((b) => b.mall_id === o.mall_id && b.side === "sell").reduce((a, b) => a + b.remaining, 0);
    return {
      id: o.id,
      mallId: o.mall_id,
      mallName: this.host.mallName(o.mall_id),
      bidderName: this.host.userName(o.bidder),
      kind: o.kind,
      price: o.price,
      premium: o.ref_price > 0 ? Math.round((o.price / o.ref_price - 1) * 1000) / 10 : 0,
      maxShares: o.max_shares,
      minShares: o.min_shares,
      status: o.status as TenderState,
      opensAt: o.opens_at,
      closesAt: o.closes_at,
      tendered: tenders.reduce((a, t) => a + t.shares, 0),
      accepted: o.accepted === 1,
      isBidder: userId === o.bidder,
      canAccept: userId !== undefined && o.kind === "friendly" && o.accepted === 0 && o.status === "announced" && authority === userId,
      ...(userId !== undefined && o.status === "open" && userId !== o.bidder ? { mine: { tendered: mineShares, free: Math.max(0, freeFor(userId)) } } : {}),
      ...(o.status === "completed" || o.status === "failed" || o.status === "withdrawn" ? { bought: o.bought, paid: o.paid } : {}),
    };
  }

  list(userId?: number): TobView[] {
    return this.repo.tobRecent(12).map((o) => this.view(o, userId));
  }

  /** 宣告收購：預扣（價 × 上限股數 ＋ 手續費）從個人錢包進託管 */
  create(userId: number, mallId: number, kind: TenderKind, price: number, maxShares: number, minShares: number): TobView {
    this.host.assertEquityMall(mallId);
    this.host.assertCap?.(mallId, userId, this.repo.sharesOf(mallId, userId) + maxShares, this.host.outstanding(mallId));
    if (this.repo.lastIpoPrice(mallId) === null) throw new ServiceError(404, "只有完成公開發行的商場才能被收購");
    if (kind !== "friendly" && kind !== "hostile") throw new ServiceError(400, "收購種類要是友好或敵意");
    const why = this.host.equityBlocker(userId);
    if (why) throw new ServiceError(403, why);
    if (this.repo.tobActive(mallId).length > 0) throw new ServiceError(409, "這座商場已經有一檔收購在進行");
    if (this.repo.tobActiveOfBidder(userId).length >= TOB.maxActivePerBidder) throw new ServiceError(409, "你同時只能有一檔收購在進行");
    const ref = this.host.refPrice(mallId);
    const p = Math.round(Number(price) * 100) / 100;
    const bad = tobBlocker({ kind, price: p, ref, maxShares, minShares, outstanding: this.host.outstanding(mallId), held: this.repo.sharesOf(mallId, userId) });
    if (bad) throw new ServiceError(409, bad);
    const t = this.now();
    const terms: TobTerms = { offerId: "pending", bidder: `w:${userId}`, price: p, maxShares, minShares, kind };
    const need = tobReserve(terms).total;
    if (this.repo.walletOf(userId) < need) throw new ServiceError(402, `錢包不夠：收購要預扣 ${need.toLocaleString()}（價 × 上限股數 ＋ 手續費）`);
    const id = this.repo.tx(() => {
      const newId = this.repo.addTob({ mallId, bidder: userId, kind, price: p, ref, maxShares, minShares, at: t, opensAt: t + TOB.announceMs, closesAt: t + TOB.announceMs + TOB.openMs });
      const row = this.repo.tobById(newId)!;
      this.apply(row, tobReserve(this.terms(row)).moves);
      return newId;
    });
    return this.view(this.repo.tobById(id)!, userId);
  }

  /** 友好收購：目標商場管事的人同意（公告期內） */
  accept(userId: number, tobId: number): TobView {
    const o = this.repo.tobById(tobId);
    if (!o || o.kind !== "friendly" || o.status !== "announced") throw new ServiceError(404, "找不到可以同意的友好收購");
    if (this.host.authorityOf(o.mall_id) !== userId) throw new ServiceError(403, "只有目標商場管事的人可以同意");
    this.repo.setTob(o.id, { accepted: 1 });
    return this.view(this.repo.tobById(o.id)!, userId);
  }

  /** 收購方撤回（公告期或收購期）：託管退回；敵意扣預扣本金的 0.5%，友好不扣 */
  withdraw(userId: number, tobId: number): TobView {
    const o = this.repo.tobById(tobId);
    if (!o || o.bidder !== userId) throw new ServiceError(404, "找不到你的收購");
    this.repo.tx(() => {
      this.go(o, "withdraw");
      this.apply(o, tobSettle(this.terms(o), "withdrawn").moves);
      this.repo.setTob(o.id, { doneAt: this.now() });
    });
    return this.view(this.repo.tobById(o.id)!, userId);
  }

  /** 應賣（收購期間內）：股份被鎖住（不能再掛賣單），期滿達標才按比例被收；可以改量或撤回（shares=0） */
  tender(userId: number, tobId: number, shares: number): TobView {
    const o = this.repo.tobById(tobId);
    if (!o || o.status !== "open") throw new ServiceError(404, "這檔收購不在收購期間");
    if (o.bidder === userId) throw new ServiceError(400, "收購方不能應賣自己的收購");
    if (!Number.isInteger(shares) || shares < 0) throw new ServiceError(400, "股數要是 0 以上的整數");
    const held = this.repo.sharesOf(o.mall_id, userId);
    const selling = this.repo.bookOpenOfUser(userId).filter((b) => b.mall_id === o.mall_id && b.side === "sell").reduce((a, b) => a + b.remaining, 0);
    if (shares > held - selling) throw new ServiceError(409, `可應賣的股數只有 ${Math.max(0, held - selling).toLocaleString()}（已掛賣的先取消）`);
    this.repo.setTobTender(o.id, userId, shares);
    return this.view(o, userId);
  }

  /** 定時呼叫：公告期滿開始收購、收購期滿結算 */
  tick(): void {
    const t = this.now();
    for (const o of this.repo.tobActive()) {
      try {
        this.advance(o, t);
      } catch {
        // 單檔出問題不影響其他檔；下次 tick 再試（交易整個回滾，沒有任何資金移動）
      }
    }
  }

  advance(o: TobOfferRow, t = this.now()): void {
    if (o.status === "announced" && t >= o.opens_at) {
      this.repo.tx(() => {
        if (o.kind === "friendly" && o.accepted === 0) {
          // 友好收購沒等到同意：撤回、全額退回、不扣成本
          this.go(o, "open");
          this.go(o, "withdraw");
          this.apply(o, tobSettle(this.terms(o), "withdrawn").moves);
          this.repo.setTob(o.id, { doneAt: t });
        } else this.go(o, "open");
      });
      return;
    }
    if (o.status === "open" && t >= o.closes_at) this.close(o, t);
  }

  private close(o: TobOfferRow, t: number): void {
    this.repo.tx(() => {
      // 期滿當下重新核對：應賣的人還持有那些股（被轉走、撤資了就只算還在的）、收購方自己不算
      const orders = this.repo
        .tobTenders(o.id)
        .filter((x) => x.user_id !== o.bidder)
        .map((x) => ({ acct: `w:${x.user_id}`, shares: Math.min(x.shares, this.repo.sharesOf(o.mall_id, x.user_id)) }))
        .filter((x) => x.shares > 0);
      const s = tobSettle(this.terms(o), "succeeded", orders);
      if (s.outcome === "failed") {
        this.go(o, "fail");
        this.apply(o, s.moves);
        this.repo.setTob(o.id, { doneAt: t });
        return;
      }
      this.go(o, "succeed");
      this.apply(o, s.moves);
      let bought = 0;
      for (const [acct, n] of s.accepted) {
        this.takeShares(o, acct, n, s.moves);
        bought += n;
      }
      const outstanding = this.host.outstanding(o.mall_id);
      const heldPct = this.repo.sharesOf(o.mall_id, o.bidder) / outstanding;
      let squeezed = false;
      if (heldPct >= SQUEEZE_OUT_PCT) {
        const minority = this.repo.holdingsOfMall(o.mall_id).filter((h) => h.userId !== o.bidder && h.shares > 0).map((h) => ({ acct: `w:${h.userId}`, shares: h.shares }));
        const moves = squeezeOut(this.terms(o), minority);
        const need = moves.filter((m) => m.from === `w:${o.bidder}`).reduce((a, m) => a + m.amount, 0);
        if (minority.length > 0 && this.repo.walletOf(o.bidder) >= need) {
          this.go(o, "squeeze");
          this.apply(o, moves);
          for (const m of minority) {
            this.takeShares(o, m.acct, m.shares, moves);
            bought += m.shares;
          }
          this.go(o, "finish");
          squeezed = true;
        }
      }
      if (!squeezed) this.go(o, "settle");
      this.repo.setTob(o.id, { bought, doneAt: t });
    });
  }
}

export { TOB_ACTIVE };
