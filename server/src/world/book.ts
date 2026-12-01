// 玩家商場二級市場（限價簿）。規則在 shared/src/game/book.ts。完成過 IPO 的商場才有（`ipo_offers.status = 'done'`）。
// 帳本：買單掛出時錢包預扣（reserved），賣單不鎖股、掛出時檢查「持股 − 已掛賣」夠不夠，成交時再驗一次；
// 每筆成交在同一個資料庫交易內：買方預扣 → 賣方錢包（扣手續費）、股份從賣方移到買方、雙方手續費離開遊戲。
import { BOOK, buyReserve, crossesOwn, crossesTenderLine, fillAmounts, matchOrder, priceBand, roundPrice, type BookLevel, type BookOrder, type BookSide, type BookView } from "@coidle/shared";
import type { BookOrderRow, Repo } from "../db/repo";
import { ServiceError } from "../services/errors";

export interface BookHost {
  assertEquityMall(mallId: number): void;
  equityBlocker(userId: number): string | null;
  mallName(mallId: number): string;
  /** 把股份從賣方移到買方（含持股門檻紀錄與控制權變動通知） */
  move(mallId: number, fromId: number, toId: number, shares: number): void;
  outstanding(mallId: number): number;
}

const led = (now: number, kind: "book_buy" | "book_sell" | "book_refund", note: string) => ({ kind, note, at: now });
const asOrder = (r: BookOrderRow): BookOrder => ({ id: r.id, userId: r.user_id, side: r.side, price: r.price, remaining: r.remaining });

export class BookService {
  constructor(
    private readonly repo: Repo,
    private readonly now: () => number,
    private readonly host: BookHost,
  ) {}

  isListed(mallId: number): boolean {
    return this.repo.lastIpoPrice(mallId) !== null;
  }

  /** 參考價：最近成交價，沒有就用最近一次 IPO 發行價 */
  refPrice(mallId: number): number {
    return roundPrice(this.repo.lastBookPrice(mallId) ?? this.repo.lastIpoPrice(mallId) ?? 0);
  }

  private levels(rows: BookOrderRow[], side: BookSide): BookLevel[] {
    const m = new Map<number, number>();
    for (const r of rows) if (r.side === side && r.remaining > 0) m.set(r.price, (m.get(r.price) ?? 0) + r.remaining);
    return [...m.entries()].map(([price, shares]) => ({ price, shares })).sort((a, b) => (side === "buy" ? b.price - a.price : a.price - b.price)).slice(0, 8);
  }

  view(mallId: number, userId?: number): BookView {
    const open = this.repo.bookOpen(mallId);
    const ref = this.refPrice(mallId);
    const band = priceBand(ref);
    const mine = userId === undefined ? undefined : open.filter((o) => o.user_id === userId);
    return {
      mallId,
      mallName: this.host.mallName(mallId),
      ref,
      last: this.repo.lastBookPrice(mallId),
      bandMin: band.min,
      bandMax: band.max,
      bids: this.levels(open, "buy"),
      asks: this.levels(open, "sell"),
      volume: this.repo.bookVolume(mallId, this.now() - 86_400_000),
      ...(mine ? { mine: mine.map((o) => ({ id: o.id, side: o.side, price: o.price, shares: o.shares, remaining: o.remaining, reserved: o.reserved, createdAt: o.created_at })) } : {}),
      ...(userId !== undefined ? { held: this.repo.sharesOf(mallId, userId), listedForSale: mine!.filter((o) => o.side === "sell").reduce((a, o) => a + o.remaining, 0) } : {}),
    };
  }

  list(userId?: number): BookView[] {
    return this.repo.listedMalls().map((id) => this.view(id, userId));
  }

  /** 掛單：先撮合，沒成交完的留在簿上 */
  place(userId: number, mallId: number, side: BookSide, shares: number, rawPrice: number): BookView {
    this.host.assertEquityMall(mallId);
    if (!this.isListed(mallId)) throw new ServiceError(404, "這座商場還沒有上市（要先完成公開發行）");
    if (side !== "buy" && side !== "sell") throw new ServiceError(400, "方向要是買或賣");
    if (!Number.isInteger(shares) || shares < 1) throw new ServiceError(400, "股數要是 1 以上的整數");
    if (!Number.isFinite(rawPrice) || rawPrice <= 0) throw new ServiceError(400, "價格要大於 0");
    const price = roundPrice(rawPrice);
    const why = this.host.equityBlocker(userId);
    if (why) throw new ServiceError(403, why);
    const band = priceBand(this.refPrice(mallId));
    if (price < band.min || price > band.max) throw new ServiceError(409, `限價要在參考價的 ±${Math.round(BOOK.bandPct * 100)}% 內（${band.min.toLocaleString()}–${band.max.toLocaleString()}）`);
    const mine = this.repo.bookOpenOfUser(userId);
    if (mine.filter((o) => o.mall_id === mallId).length >= BOOK.maxOpenPerMall) throw new ServiceError(429, `同一座商場最多同時掛 ${BOOK.maxOpenPerMall} 張單，先取消幾張`);
    if (mine.length >= BOOK.maxOpenTotal) throw new ServiceError(429, `最多同時掛 ${BOOK.maxOpenTotal} 張單`);
    // 公開收購期間：收購方不能在二級市場買賣目標股票（內線禁止期）
    if (this.repo.tobActive(mallId).some((t) => t.bidder === userId)) throw new ServiceError(403, "你正在收購這座商場，收購期間不能在二級市場買賣它的股票");
    // 持股要超過 33.4% 就只能走公開收購
    if (side === "buy" && crossesTenderLine(this.repo.sharesOf(mallId, userId), shares, this.host.outstanding(mallId))) throw new ServiceError(403, "持股要超過 33.4% 必須走公開收購，不能在二級市場一路買上去");
    const open = this.repo.bookOpen(mallId);
    if (crossesOwn({ side, price, userId }, open.map(asOrder))) throw new ServiceError(409, "這張單會和你自己的掛單成交，先取消對面的單");
    let reserved = 0;
    if (side === "sell") {
      const free = this.repo.sharesOf(mallId, userId) - this.repo.tobLocked(mallId, userId) - mine.filter((o) => o.mall_id === mallId && o.side === "sell").reduce((a, o) => a + o.remaining, 0);
      if (free < shares) throw new ServiceError(400, `可賣的股數只有 ${Math.max(0, free).toLocaleString()}（已掛賣的不能重複賣）`);
    } else {
      reserved = buyReserve(price, shares);
      if (this.repo.walletOf(userId) < reserved) throw new ServiceError(402, `錢包不夠：這張買單要預扣 ${reserved.toLocaleString()}（含手續費）`);
    }
    const name = this.host.mallName(mallId);
    this.repo.tx(() => {
      if (side === "buy") this.repo.addCash(userId, -reserved, led(this.now(), "book_buy", `${name} 掛買 ${shares.toLocaleString()} 股 @ ${price}（預扣）`));
      const id = this.repo.addBookOrder({ mallId, userId, side, price, shares, reserved, at: this.now() });
      this.run(id);
    });
    return this.view(mallId, userId);
  }

  /** 撮合一張剛掛出的單（在交易內呼叫） */
  private run(orderId: number): void {
    const inc = this.repo.bookOrderById(orderId)!;
    const book = this.repo.bookOpen(inc.mall_id).filter((o) => o.id !== inc.id);
    const { fills } = matchOrder({ side: inc.side, price: inc.price, remaining: inc.remaining, userId: inc.user_id }, book.map(asOrder));
    let remaining = inc.remaining;
    let reserved = inc.reserved;
    const name = this.host.mallName(inc.mall_id);
    for (const f of fills) {
      const rest = this.repo.bookOrderById(f.restingId)!;
      const buyerId = inc.side === "buy" ? inc.user_id : rest.user_id;
      const sellerId = inc.side === "buy" ? rest.user_id : inc.user_id;
      // 賣方持股不夠（成交前被轉走、撤資了）：作廢那張賣單，不成交
      if (this.repo.sharesOf(inc.mall_id, sellerId) < f.shares) {
        if (rest.side === "sell") this.repo.updateBookOrder(rest.id, 0, 0, "cancelled");
        else {
          // 進來的是賣單但賣方持股不夠——掛單時檢查過，這裡不該發生；保險起見整張取消
          remaining = 0;
          break;
        }
        continue;
      }
      const a = fillAmounts(f.price, f.shares);
      const buyerSpend = a.amount + a.buyFee;
      // 買方預扣來源：進來的是買單用自己的 reserved，被吃的是買單用它的 reserved
      const buyOrder = inc.side === "buy" ? { id: inc.id, reserved } : { id: rest.id, reserved: rest.reserved };
      if (buyOrder.reserved < buyerSpend) throw new Error("book reserve shortfall");
      if (inc.side === "buy") reserved -= buyerSpend;
      else this.repo.updateBookOrder(rest.id, rest.remaining - f.shares, rest.reserved - buyerSpend, rest.remaining - f.shares > 0 ? "open" : "filled");
      this.repo.addCash(sellerId, a.amount - a.sellFee, led(this.now(), "book_sell", `${name} 賣出 ${f.shares.toLocaleString()} 股 @ ${f.price}（扣手續費 ${a.sellFee.toLocaleString()}）`));
      this.host.move(inc.mall_id, sellerId, buyerId, f.shares);
      this.repo.addBookTrade({ mallId: inc.mall_id, price: f.price, shares: f.shares, buyer: buyerId, seller: sellerId, fees: a.buyFee + a.sellFee, at: this.now() });
      if (inc.side === "sell") {
        // 被吃的是買單：它的剩餘股數減少；完成就把多的預扣退回
        const left = rest.remaining - f.shares;
        const resRemain = rest.reserved - buyerSpend;
        if (left <= 0 && resRemain > 0) {
          this.repo.addCash(rest.user_id, resRemain, led(this.now(), "book_refund", `${name} 買單完成：退回多預扣`));
          this.repo.updateBookOrder(rest.id, 0, 0, "filled");
        }
      } else {
        const left = rest.remaining - f.shares;
        this.repo.updateBookOrder(rest.id, left, 0, left > 0 ? "open" : "filled");
      }
      remaining -= f.shares;
    }
    if (inc.side === "buy" && remaining <= 0 && reserved > 0) {
      this.repo.addCash(inc.user_id, reserved, led(this.now(), "book_refund", `${name} 買單完成：退回多預扣`));
      reserved = 0;
    }
    this.repo.updateBookOrder(inc.id, remaining, reserved, remaining > 0 ? "open" : "filled");
  }

  cancel(userId: number, orderId: number): BookView {
    const o = this.repo.bookOrderById(orderId);
    if (!o || o.user_id !== userId || o.status !== "open") throw new ServiceError(404, "找不到這張未成交的單");
    this.repo.tx(() => {
      if (o.side === "buy" && o.reserved > 0) this.repo.addCash(userId, o.reserved, led(this.now(), "book_refund", `${this.host.mallName(o.mall_id)} 取消買單：退回預扣`));
      this.repo.updateBookOrder(o.id, o.remaining, 0, "cancelled");
    });
    return this.view(o.mall_id, userId);
  }
}
