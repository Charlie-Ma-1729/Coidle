// 玩家商場 IPO（階段 6.1，一級市場）。規則在 shared/src/game/ipo.ts、結算在 shared/src/game/securities.ts。
// 流程：管事的人開一檔（價格由公開公式定）→ 其他玩家認購（錢包當下預扣股款＋手續費）→ 截止時按比例配售：
// 配到的股款進商場現金、新股（先用庫藏股）進投資人持股、手續費離開遊戲、多扣的退回錢包。
// 帳本：預扣在 ipo_orders.reserved（錢包已扣），結算同一個資料庫交易內搬完；商場落後超過金融門檻就延後，等太久整檔取消、全額退款。
import { IPO, corporateCost, crossesTenderLine, ipoBlocker, ipoInvestorCap, ipoIssuerFee, ipoMaxOffered, ipoSubscribe, RELATED_STAKE_PCT, type IpoFacts, type IpoOfferView } from "@coidle/shared";
import type { IpoOfferRow, Repo } from "../db/repo";
import { ServiceError } from "../services/errors";

export interface IpoHost {
  assertEquityMall(mallId: number): void;
  assertAuthority(mallId: number, userId: number, what: string): void;
  assertCanInteract(mallId: number): void;
  /** 集團股份的 50% 上限 */
  assertCap(mallId: number, userId: number, sharesAfter: number, totalAfter: number): void;
  /** 目前的發行價、資格事實、商場落後的 tick 數 */
  quote(mallId: number): { price: number; outstanding: number; facts: IpoFacts; lagTicks: number };
  /** 把配到的股份與股款記進商場（錢包已預扣、不在這裡動） */
  /** issuerFee：發行人付的發行費（離開遊戲），從募得的錢裡扣，剩下的才進集團庫 */
  issue(mallId: number, buyers: { userId: number; shares: number; cost: number }[], issuerFee: number): void;
  mallName(mallId: number): string;
  /** 掛牌用的名稱與主力事業（集團名優先；不推進時間） */
  listing(mallId: number): { name: string; main?: string };
  /** 股權變現門檻（帳號夠老、真的有在營運）；回原因或 null */
  equityBlocker(userId: number): string | null;
  outstanding(mallId: number): number;
}

const ledger = (now: number, kind: "ipo_buy" | "ipo_refund", note: string) => ({ kind, note, at: now });
const FINANCE_LAG_TICKS = 288;

export class IpoService {
  constructor(
    private readonly repo: Repo,
    private readonly now: () => number,
    private readonly host: IpoHost,
  ) {}

  /** 內部人：商場成員、曾經離開的人、持股 ≥ 20% 的股東——不能認購自家的新股（防左手轉右手） */
  isInsider(mallId: number, userId: number): boolean {
    if (this.repo.member(mallId, userId) || this.repo.hasLeftMall(mallId, userId)) return true;
    const total = this.host.outstanding(mallId);
    return this.repo.sharesOf(mallId, userId) >= Math.ceil(total * RELATED_STAKE_PCT);
  }

  private view(r: IpoOfferRow, userId?: number): IpoOfferView {
    const orders = r.status === "open" ? this.repo.ipoOrdersOf(r.id) : [];
    const mine = userId === undefined ? undefined : this.repo.ipoOrder(r.id, userId);
    const li = this.host.listing(r.mall_id);
    return {
      id: r.id,
      mallId: r.mall_id,
      mallName: li.name,
      ...(li.main ? { mainBusiness: li.main } : {}),
      price: r.price,
      offered: r.offered,
      ordered: orders.reduce((a, o) => a + o.shares, 0),
      status: r.status,
      opensAt: r.opened_at,
      closesAt: r.closes_at,
      ...(r.status === "done" ? { sold: r.sold, raised: r.raised } : {}),
      ...(mine ? { mine: { shares: mine.shares, reserved: mine.reserved } } : {}),
      cap: ipoInvestorCap(r.offered),
      ...(userId !== undefined ? { insider: this.isInsider(r.mall_id, userId) } : {}),
    };
  }

  /** 認購中的發行（所有人看得到）；userId 有給就帶上自己的認購與是否內部人 */
  list(userId?: number): IpoOfferView[] {
    return this.repo.ipoOffers("open").map((r) => this.view(r, userId));
  }

  /** 這座商場的發行紀錄（管事的人看） */
  historyOf(mallId: number): IpoOfferView[] {
    return this.repo.ipoOffers("all", mallId).map((r) => this.view(r));
  }

  open(mallId: number, userId: number, offered: number): IpoOfferView {
    this.host.assertEquityMall(mallId);
    this.host.assertAuthority(mallId, userId, "公開發行新股");
    this.host.assertCanInteract(mallId);
    if (this.repo.ipoOffers("open", mallId).length > 0) throw new ServiceError(409, "已經有一檔在認購中");
    const last = this.repo.lastIpoAt(mallId);
    if (last > 0 && this.now() < last + IPO.cooldownMs) throw new ServiceError(409, "兩次發行之間要隔 7 天（真實時間）");
    const q = this.host.quote(mallId);
    if (q.lagTicks > FINANCE_LAG_TICKS) throw new ServiceError(409, "商場時間落後太多，等追上伺服器時間再發行");
    const why = ipoBlocker(q.facts, offered);
    if (why) throw new ServiceError(409, why);
    if (!(q.price > 0)) throw new ServiceError(409, "商場估值不足，沒辦法定價");
    const t = this.now();
    const id = this.repo.addIpoOffer({ mallId, price: q.price, offered, openedAt: t, closesAt: t + IPO.windowMs, createdBy: userId });
    return this.view(this.repo.ipoOfferById(id)!, userId);
  }

  /** 認購（重複下單＝改單：舊的預扣先退回） */
  order(userId: number, offerId: number, shares: number): IpoOfferView {
    const o = this.repo.ipoOfferById(offerId);
    if (!o || o.status !== "open") throw new ServiceError(404, "這檔發行不存在或已經結束");
    if (this.now() >= o.closes_at) throw new ServiceError(409, "認購期間已經結束，等待配售");
    if (!Number.isInteger(shares) || shares < 1) throw new ServiceError(400, "股數要是 1 以上的整數");
    if (this.repo.isSandbox(o.mall_id) && this.repo.groupOfHq(o.mall_id) === null) throw new ServiceError(403, "測試商場不能發行新股");
    if (this.isInsider(o.mall_id, userId)) throw new ServiceError(403, "自家商場的成員、離開的人與持股 20% 以上的股東不能認購自己的新股");
    const why = this.host.equityBlocker(userId);
    if (why) throw new ServiceError(403, why);
    if (crossesTenderLine(this.repo.sharesOf(o.mall_id, userId), shares, this.host.outstanding(o.mall_id) + o.offered)) throw new ServiceError(403, "持股要超過 33.4% 必須走公開收購");
    this.host.assertCap(o.mall_id, userId, this.repo.sharesOf(o.mall_id, userId) + shares, this.host.outstanding(o.mall_id) + o.offered);
    const cap = ipoInvestorCap(o.offered);
    if (shares > cap) throw new ServiceError(409, `單一投資人最多認購 ${cap.toLocaleString()} 股`);
    const need = corporateCost(shares, o.price).total;
    const prev = this.repo.ipoOrder(o.id, userId);
    const refund = prev?.reserved ?? 0;
    if (this.repo.walletOf(userId) + refund < need) throw new ServiceError(402, `錢包不夠：認購 ${shares.toLocaleString()} 股要預扣 ${need.toLocaleString()}（含手續費）`);
    const name = this.host.mallName(o.mall_id);
    this.repo.tx(() => {
      if (refund > 0) this.repo.addCash(userId, refund, ledger(this.now(), "ipo_refund", `${name} 改單：退回舊的預扣`));
      this.repo.addCash(userId, -need, ledger(this.now(), "ipo_buy", `${name} 認購 ${shares.toLocaleString()} 股（預扣股款與手續費）`));
      this.repo.setIpoOrder(o.id, userId, shares, need, this.now());
    });
    return this.view(this.repo.ipoOfferById(o.id)!, userId);
  }

  /** 撤回認購：預扣全額退回（認購期間內都可以） */
  withdraw(userId: number, offerId: number): IpoOfferView {
    const o = this.repo.ipoOfferById(offerId);
    if (!o || o.status !== "open") throw new ServiceError(404, "這檔發行不存在或已經結束");
    const prev = this.repo.ipoOrder(o.id, userId);
    if (!prev) throw new ServiceError(404, "你沒有這檔的認購");
    this.repo.tx(() => {
      this.repo.addCash(userId, prev.reserved, ledger(this.now(), "ipo_refund", `${this.host.mallName(o.mall_id)} 撤回認購`));
      this.repo.deleteIpoOrder(o.id, userId);
    });
    return this.view(this.repo.ipoOfferById(o.id)!, userId);
  }

  /** 管事的人取消這檔：所有預扣全額退回 */
  cancel(mallId: number, userId: number, offerId: number): IpoOfferView {
    const o = this.repo.ipoOfferById(offerId);
    if (!o || o.mall_id !== mallId || o.status !== "open") throw new ServiceError(404, "這檔發行不存在或已經結束");
    this.host.assertAuthority(mallId, userId, "取消發行");
    this.refundAll(o, "cancelled", "發行取消");
    return this.view(this.repo.ipoOfferById(o.id)!);
  }

  private refundAll(o: IpoOfferRow, status: "cancelled" | "failed", why: string): void {
    const name = this.host.mallName(o.mall_id);
    this.repo.tx(() => {
      for (const ord of this.repo.ipoOrdersOf(o.id)) {
        this.repo.addCash(ord.user_id, ord.reserved, ledger(this.now(), "ipo_refund", `${name} ${why}：退回預扣`));
        this.repo.deleteIpoOrder(o.id, ord.user_id);
      }
      this.repo.finishIpoOffer(o.id, status, this.now());
    });
  }

  /** 定時呼叫：結算到期的發行 */
  tick(): void {
    const t = this.now();
    for (const o of this.repo.ipoOffers("open")) {
      if (t < o.closes_at) continue;
      try {
        this.settle(o);
      } catch {
        // 單一發行出問題不影響其他檔；下次 tick 再試（預扣仍在 ipo_orders，沒有任何資金移動）
      }
    }
  }

  /** 結算：按比例配售（securities.ipoSubscribe），同一個資料庫交易內完成；商場落後太多就延後，等太久整檔取消退款 */
  settle(o: IpoOfferRow): void {
    const orders = this.repo.ipoOrdersOf(o.id);
    if (orders.length === 0) {
      this.repo.finishIpoOffer(o.id, "failed", this.now());
      return;
    }
    const q = this.host.quote(o.mall_id);
    if (q.lagTicks > FINANCE_LAG_TICKS) {
      if (this.now() > o.closes_at + IPO.maxSettleWaitMs) this.refundAll(o, "cancelled", "商場時間落後太久，發行取消");
      return;
    }
    const { allocated, moves } = ipoSubscribe({ issuer: `m:${o.mall_id}`, price: o.price, offered: o.offered }, orders.map((x) => ({ acct: `w:${x.user_id}`, shares: x.shares })));
    const buyers: { userId: number; shares: number; cost: number }[] = [];
    let fees = 0;
    const reservedBy = new Map(orders.map((x) => [x.user_id, x.reserved]));
    const refunds: { userId: number; amount: number }[] = [];
    for (const x of orders) {
      const n = allocated.get(`w:${x.user_id}`) ?? 0;
      const c = n > 0 ? corporateCost(n, o.price) : { amount: 0, fee: 0, total: 0 };
      if (n > 0) buyers.push({ userId: x.user_id, shares: n, cost: c.amount });
      fees += c.fee;
      refunds.push({ userId: x.user_id, amount: (reservedBy.get(x.user_id) ?? 0) - c.total });
    }
    const raised = buyers.reduce((a, b) => a + b.cost, 0);
    const sold = buyers.reduce((a, b) => a + b.shares, 0);
    // moves 與上面的逐人計算是同一套規則；這裡只做一致性檢查，避免兩邊算法日後分歧
    const movedIn = moves.filter((m) => m.why === "ipo_proceeds").reduce((a, m) => a + m.amount, 0);
    if (movedIn !== raised) throw new Error("ipo settle mismatch");
    const issuerFee = ipoIssuerFee(raised);
    fees += issuerFee; // fees 欄＝這一檔離開遊戲的總額（投資人手續費＋發行人發行費），守恆測試用它
    const name = this.host.mallName(o.mall_id);
    this.repo.tx(() => {
      this.host.issue(o.mall_id, buyers, issuerFee);
      for (const r of refunds) if (r.amount > 0) this.repo.addCash(r.userId, r.amount, ledger(this.now(), "ipo_refund", `${name} 配售結果：退回未配到的預扣`));
      for (const x of orders) this.repo.deleteIpoOrder(o.id, x.user_id);
      this.repo.finishIpoOffer(o.id, "done", this.now(), sold, raised, fees);
    });
  }
}

export { ipoMaxOffered };
