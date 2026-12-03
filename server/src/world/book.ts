// 玩家商場二級市場（限價簿）。規則在 shared/src/game/book.ts。完成過 IPO 的商場才有（`ipo_offers.status = 'done'`）。
// 帳本：買單掛出時錢包預扣（reserved），賣單不鎖股、掛出時檢查「持股 − 已掛賣」夠不夠，成交時再驗一次；
// 每筆成交在同一個資料庫交易內：買方預扣 → 賣方錢包（扣手續費）、股份從賣方移到買方、雙方手續費離開遊戲。
import {
  BOOK,
  CORP_BOOK,
  basisFor,
  bookSaleTax,
  gameYearAt,
  buyReserve,
  corpBookDailyBlocker,
  corpBookPriceBlocker,
  corpBookTargetBlocker,
  corporateCap,
  crossesOwn,
  crossesTenderLine,
  fillAmounts,
  localGameMs,
  matchOrder,
  priceBand,
  roundPrice,
  limitTick,
  type BookCorpAccount,
  type BookLevel,
  type BookOrder,
  type BookSide,
  type BookView,
  type MarketHistory,
  type MarketRange,
  type ServerClock,
} from "@coidle/shared";
import type { BookOrderRow, Repo } from "../db/repo";
import { ServiceError } from "../services/errors";

/** 公司資金（商場）這一方要用到的東西；實作在 MallService（動公司現金、持倉、估值） */
export interface CorpHost {
  /** 我管事的非測試商場 */
  accountsOf(userId: number): { mallId: number; mallName: string; funds: number }[];
  /** 下公司單前的檢查：管事的人、非測試商場、落後不超過 1 遊戲日；不通過就丟 ServiceError */
  assertCanTrade(mallId: number, userId: number): void;
  funds(mallId: number): number;
  /** 這座商場全部投資的市值（40 檔加玩家集團，玩家集團用保守價） */
  portfolioValue(mallId: number): number;
  position(mallId: number, target: number): { shares: number; costTotal: number };
  /** 兩座商場是不是關係企業 */
  related(a: number, b: number): boolean;
  /** 這個人是不是這座商場的關係人（現任成員、離開過、持股 ≥ 20%） */
  userRelated(mallId: number, userId: number): boolean;
  /** buyer 買 target 會不會形成互相持股（含繞一圈） */
  cyclic(buyer: number, target: number): boolean;
  /** 公允價（估值÷流通股）與流通股數 */
  fair(target: number): { price: number; outstanding: number };
  /** 預扣：公司現金 −amount（不夠丟 409） */
  reserve(mallId: number, amount: number): void;
  /** 退回：公司現金 +amount */
  refund(mallId: number, amount: number): void;
  /** 公司買進成交：持倉加股數與成本（含手續費）、5% 大量持有報告、更新持股市價淨值 */
  buyFill(mallId: number, target: number, shares: number, spend: number): void;
  /** 公司賣出成交：持倉減股數、公司現金加股款（已扣手續費）、損益併入今天的投資損益 */
  sellFill(mallId: number, target: number, shares: number, net: number): void;
  /** 個人賣給公司：個人持股減少（紀錄持股門檻），流通股數不變 */
  moveToCorp(target: number, fromUser: number, shares: number): void;
  /** 公司賣給個人：個人持股增加 */
  moveFromCorp(target: number, toUser: number, shares: number): void;
}

export interface BookHost {
  corp: CorpHost;
  assertEquityMall(mallId: number): void;
  assertCap?(mallId: number, userId: number, sharesAfter: number, totalAfter: number): void;
  /** 友好收購進行中，目標方內部人不能賣 */
  sellBanned(mallId: number, userId: number): boolean;
  equityBlocker(userId: number): string | null;
  mallName(mallId: number): string;
  /** 掛牌用的名稱與主力事業（集團名優先；不推進時間） */
  listing(mallId: number): { name: string; main?: string };
  /** 股市 v2 的開休市：open＝現在可以成交；dayOpenMs＝今天這個交易日開盤的真實時間（今天不開或還沒開盤＝null）；臨時暫停也算休市 */
  market(): { open: boolean; nextOpenAt: number; dayOpenMs: number | null; reason: string | null };
  /** 伺服器的遊戲時鐘（走勢圖用遊戲時間顯示） */
  clock(): ServerClock;
  /** 把股份從賣方移到買方（含持股門檻紀錄與控制權變動通知） */
  move(mallId: number, fromId: number, toId: number, shares: number): void;
  outstanding(mallId: number): number;
}

const led = (now: number, kind: "book_buy" | "book_sell" | "book_refund", note: string) => ({ kind, note, at: now });
/** 撮合用的身分：公司單用負的商場編號，這樣同一個人的個人單與公司單、不同公司的單都不會被當成同一人（自成交檢查），關係人另外在 blocked() 擋 */
const asOrder = (r: BookOrderRow): BookOrder => ({ id: r.id, userId: r.owner_mall ? -r.owner_mall : r.user_id, side: r.side, price: r.price, remaining: r.remaining });

export class BookService {
  constructor(
    private readonly repo: Repo,
    private readonly now: () => number,
    private readonly host: BookHost,
  ) {}

  isListed(mallId: number): boolean {
    return this.repo.lastIpoPrice(mallId) !== null;
  }

  /**
   * 參考價（限價區間與漲跌的基準）：今天已經開盤＝前一交易日收盤（今天開盤之前的最後一筆成交）；
   * 今天還沒開盤或休市＝最近成交價（下次開盤要用的收盤）；都沒有成交就用最近一次 IPO 發行價。
   */
  refPrice(mallId: number): number {
    const m = this.host.market();
    const prior = m.dayOpenMs !== null ? this.repo.lastBookPriceBefore(mallId, m.dayOpenMs) : this.repo.lastBookPrice(mallId);
    return roundPrice(prior ?? this.repo.lastBookPrice(mallId) ?? this.repo.lastIpoPrice(mallId) ?? 0);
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
    const personal = mine?.filter((o) => !o.owner_mall);
    const li = this.host.listing(mallId);
    const mk = this.host.market();
    const last = this.repo.lastBookPrice(mallId);
    return {
      mallId,
      mallName: li.name,
      ...(li.main ? { mainBusiness: li.main } : {}),
      tier: "グロース",
      marketOpen: mk.open,
      nextOpenAt: mk.nextOpenAt,
      closedReason: mk.open ? null : mk.reason,
      change: last !== null && ref > 0 ? Math.round(((last - ref) / ref) * 10_000) / 100 : 0,
      ref,
      last,
      bandMin: band.min,
      bandMax: band.max,
      bids: this.levels(open, "buy"),
      asks: this.levels(open, "sell"),
      volume: this.repo.bookVolume(mallId, this.now() - 86_400_000),
      ...(mine ? { mine: mine.map((o) => ({ id: o.id, side: o.side, price: o.price, shares: o.shares, remaining: o.remaining, reserved: o.reserved, createdAt: o.created_at, ownerMall: o.owner_mall })) } : {}),
      ...(userId !== undefined ? { held: this.repo.sharesOf(mallId, userId), listedForSale: personal!.filter((o) => o.side === "sell").reduce((a, o) => a + o.remaining, 0) } : {}),
      ...(userId !== undefined ? this.corpPart(mallId, userId) : {}),
      fair: this.host.corp.fair(mallId).price,
      ...(this.repo.mallSharesTotal(`m:${mallId}`) > 0 ? { corpHeld: this.repo.mallSharesTotal(`m:${mallId}`) } : {}),
    };
  }

  /**
   * 走勢：玩家集團沒有價格引擎，只有成交紀錄。1d／5d＝每筆成交一點（最近 1／5 個遊戲日，即 4／20 真實小時）；
   * 1m／3m／all＝每個遊戲日一根（開高低收，沒成交的日子不畫）。休市與沒成交時圖是空的，prevClose 是參考價。
   */
  history(mallId: number, range: MarketRange): MarketHistory {
    if (!this.isListed(mallId)) throw new ServiceError(404, "這座商場還沒有上市");
    const clock = this.host.clock();
    const GAME_DAY_REAL_MS = 4 * 3_600_000;
    const days = range === "1d" ? 1 : range === "5d" ? 5 : range === "1m" ? 30 : range === "3m" ? 90 : 100_000;
    const rows = this.repo.bookTradesSince(mallId, this.now() - days * GAME_DAY_REAL_MS);
    const intraday = range === "1d" || range === "5d";
    let points: MarketHistory["points"];
    if (intraday) {
      points = rows.map((r) => ({ at: r.at, price: r.price }));
    } else {
      const byDay = new Map<number, { at: number; open: number; high: number; low: number; close: number }>();
      for (const r of rows) {
        const d = Math.floor(localGameMs(r.at, clock) / 86_400_000);
        const cur = byDay.get(d);
        if (!cur) byDay.set(d, { at: r.at, open: r.price, high: r.price, low: r.price, close: r.price });
        else {
          cur.high = Math.max(cur.high, r.price);
          cur.low = Math.min(cur.low, r.price);
          cur.close = r.price;
          cur.at = r.at;
        }
      }
      points = [...byDay.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => ({ at: v.at, price: v.close, open: v.open, high: v.high, low: v.low }));
    }
    return { key: `m:${mallId}`, name: this.host.listing(mallId).name, range, kind: intraday ? "intraday" : "daily", points, prevClose: this.refPrice(mallId) || null, clock, events: [] };
  }

  /** 這個人能用哪些公司資金帳戶交易這檔、各自持有多少、不能交易的原因 */
  private corpPart(mallId: number, userId: number): { accounts?: BookCorpAccount[] } {
    const accounts = this.host.corp.accountsOf(userId).map((a) => {
      const held = this.host.corp.position(a.mallId, mallId).shares;
      const blocked = a.mallId === mallId ? corpBookTargetBlocker({ buyer: a.mallId, target: mallId, related: false, cyclic: false }) : this.corpTargetBlocker(a.mallId, mallId, "buy");
      return { mallId: a.mallId, mallName: a.mallName, funds: a.funds, held, blocked };
    });
    return accounts.length > 0 ? { accounts } : {};
  }

  /** 對象層級的限制：不買自己、關係企業、互持（只擋買進；已經持有的可以賣） */
  private corpTargetBlocker(buyer: number, target: number, side: BookSide): string | null {
    if (buyer === target) return corpBookTargetBlocker({ buyer, target, related: false, cyclic: false });
    if (side === "sell") return null;
    return corpBookTargetBlocker({ buyer, target, related: this.host.corp.related(buyer, target), cyclic: this.host.corp.cyclic(buyer, target) });
  }

  list(userId?: number): BookView[] {
    return this.repo.listedMalls().map((id) => this.view(id, userId));
  }

  /**
   * 掛單：開市中先撮合、沒成交完的留在簿上；休市時只掛單不成交，等開盤（tick）撮合。
   * asMall＝用這座商場的公司資金下單（只有管事的人；規則見 docs/group-ma.md §10：公允價帶、不買自己／關係人／互持、10%／40%／每日額度）。
   */
  place(userId: number, mallId: number, side: BookSide, shares: number, rawPrice: number, asMall?: number | null): BookView {
    this.host.assertEquityMall(mallId);
    if (!this.isListed(mallId)) throw new ServiceError(404, "這座商場還沒有上市（要先完成公開發行）");
    if (side !== "buy" && side !== "sell") throw new ServiceError(400, "方向要是買或賣");
    if (!Number.isInteger(shares) || shares < 1) throw new ServiceError(400, "股數要是 1 以上的整數");
    if (!Number.isFinite(rawPrice) || rawPrice <= 0) throw new ServiceError(400, "價格要大於 0");
    const corp = asMall !== undefined && asMall !== null;
    if (corp && (!Number.isInteger(asMall) || asMall < 1)) throw new ServiceError(400, "公司資金帳戶不正確");
    const owner = corp ? asMall : null;
    const price = limitTick(side, roundPrice(rawPrice));
    const why = this.host.equityBlocker(userId);
    if (why) throw new ServiceError(403, why);
    const band = priceBand(this.refPrice(mallId));
    if (price < band.min || price > band.max) throw new ServiceError(409, `限價要在參考價的 ±${Math.round(BOOK.bandPct * 100)}% 內（${band.min.toLocaleString()}–${band.max.toLocaleString()}）`);
    const mine = corp ? this.repo.bookOpenOfMall(owner!) : this.repo.bookOpenOfUser(userId).filter((o) => !o.owner_mall);
    if (mine.filter((o) => o.mall_id === mallId).length >= BOOK.maxOpenPerMall) throw new ServiceError(429, `同一座商場最多同時掛 ${BOOK.maxOpenPerMall} 張單，先取消幾張`);
    if (mine.length >= BOOK.maxOpenTotal) throw new ServiceError(429, `最多同時掛 ${BOOK.maxOpenTotal} 張單`);
    // 公開收購期間：收購方不能在二級市場買賣目標股票（內線禁止期）；用公司資金下單的管事的人也算
    if (this.repo.tobActive(mallId).some((t) => t.bidder === userId)) throw new ServiceError(403, "你正在收購這座商場，收購期間不能在二級市場買賣它的股票");
    if (side === "sell" && this.host.sellBanned(mallId, userId)) throw new ServiceError(403, "這座商場正在友好公開收購中，管事的人與成員在結束前不能賣出自家股票");
    const open = this.snapOpen(mallId);
    const me = { side, price, userId: corp ? -owner! : userId };
    if (crossesOwn(me, open.map(asOrder))) throw new ServiceError(409, "這張單會和你自己的掛單成交，先取消對面的單");
    let reserved = 0;
    if (corp) {
      this.host.corp.assertCanTrade(owner!, userId);
      if (!this.host.market().open) throw new ServiceError(409, "公司資金只能在股市開市中下單（沒有預約單）");
      const tb = this.corpTargetBlocker(owner!, mallId, side);
      if (tb) throw new ServiceError(403, tb);
      const fair = this.host.corp.fair(mallId);
      const pb = corpBookPriceBlocker(side, price, fair.price);
      if (pb) throw new ServiceError(409, pb);
      const pos = this.host.corp.position(owner!, mallId);
      if (side === "sell") {
        const free = pos.shares - open.filter((o) => o.owner_mall === owner && o.side === "sell").reduce((a, o) => a + o.remaining, 0);
        if (free < shares) throw new ServiceError(400, `公司可賣的股數只有 ${Math.max(0, free).toLocaleString()}（已掛賣的不能重複賣）`);
      } else {
        const funds = this.host.corp.funds(owner!);
        const cap = corporateCap({ outstanding: fair.outstanding, held: pos.shares, price, mallCash: funds, portfolioValue: this.host.corp.portfolioValue(owner!) });
        if (shares > cap.maxShares) {
          const msg =
            cap.binding === "stock"
              ? `單一集團最多持有流通股的 10%，這檔還能買 ${cap.byStock.toLocaleString()} 股`
              : cap.binding === "total"
                ? `全部投資的市值最多占公司現金的 40%，這檔最多還能買 ${cap.byTotal.toLocaleString()} 股`
                : `公司資金不足（最多買 ${cap.byCash.toLocaleString()} 股）`;
          throw new ServiceError(409, msg);
        }
        const usedWindow = this.repo.bookBoughtByMall(owner!, this.now() - CORP_BOOK.windowMs) + this.repo.bookOpenOfMall(owner!).filter((o) => o.side === "buy").reduce((a, o) => a + o.price * o.remaining, 0);
        const qb = corpBookDailyBlocker(funds, usedWindow, price * shares);
        if (qb) throw new ServiceError(409, qb);
        reserved = buyReserve(price, shares);
      }
    } else if (side === "sell") {
      const free = this.repo.sharesOf(mallId, userId) - this.repo.tobLocked(mallId, userId) - mine.filter((o) => o.mall_id === mallId && o.side === "sell").reduce((a, o) => a + o.remaining, 0);
      if (free < shares) throw new ServiceError(400, `可賣的股數只有 ${Math.max(0, free).toLocaleString()}（已掛賣的不能重複賣）`);
    } else {
      // 持股要超過 33.4% 就只能走公開收購
      this.host.assertCap?.(mallId, userId, this.repo.sharesOf(mallId, userId) + shares, this.host.outstanding(mallId));
      if (crossesTenderLine(this.repo.sharesOf(mallId, userId), shares, this.host.outstanding(mallId))) throw new ServiceError(403, "持股要超過 33.4% 必須走公開收購，不能在二級市場一路買上去");
      reserved = buyReserve(price, shares);
      if (this.repo.walletOf(userId) < reserved) throw new ServiceError(402, `錢包不夠：這張買單要預扣 ${reserved.toLocaleString()}（含手續費）`);
    }
    const name = this.host.mallName(mallId);
    this.repo.tx(() => {
      if (side === "buy") {
        if (corp) this.host.corp.reserve(owner!, reserved);
        else this.repo.addCash(userId, -reserved, led(this.now(), "book_buy", `${name} 掛買 ${shares.toLocaleString()} 股 @ ${price}（預扣）`));
      }
      const id = this.repo.addBookOrder({ mallId, userId, side, price, shares, reserved, at: this.now(), ownerMall: owner });
      if (this.host.market().open) this.run(id);
    });
    return this.view(mallId, userId);
  }

  /**
   * 定時呼叫：開市中把休市時累積、互相交叉的掛單撮合掉。
   * 依掛單編號（時間）由舊到新，每張單只和比它早掛的對面單成交、成交價是先掛的那張的價格（和平常掛單的規則一樣）。
   */
  tick(): void {
    const open0 = this.repo.listedMalls().map((id) => [id, this.snapOpen(id)] as const);
    if (!this.host.market().open) return;
    for (const [mallId, open] of open0) {
      const bestBid = Math.max(0, ...open.filter((o) => o.side === "buy").map((o) => o.price));
      const bestAsk = Math.min(Infinity, ...open.filter((o) => o.side === "sell").map((o) => o.price));
      if (bestBid < bestAsk) continue; // 沒有交叉
      try {
        this.repo.tx(() => {
          for (const o of open) {
            const cur = this.repo.bookOrderById(o.id);
            if (cur && cur.status === "open" && cur.remaining > 0) this.run(o.id, true);
          }
        });
      } catch {
        // 單一商場出問題不影響其他檔；下次 tick 再試（交易整筆回滾，沒有任何資金移動）
      }
    }
  }

  /**
   * 未成交單對齊呼値（呼値上線前掛的兩位小數價格）：買單往下、賣單往上。
   * 預扣不動——買價只會變低，多的在完成或取消時退回。
   */
  private snapOpen(mallId: number): BookOrderRow[] {
    const rows = this.repo.bookOpen(mallId);
    for (const o of rows) {
      const p = limitTick(o.side, o.price);
      if (p === o.price) continue;
      this.repo.setBookOrderPrice(o.id, p);
      o.price = p;
    }
    return rows;
  }

  /** 這兩張單不能互相成交（關係人）：公司單不和公司的關係企業、也不和公司的關係人（成員、離開者、≥ 20% 股東）的個人單成交 */
  private blocked(a: BookOrderRow, b: BookOrderRow): boolean {
    if (a.owner_mall && b.owner_mall) return this.host.corp.related(a.owner_mall, b.owner_mall);
    if (a.owner_mall) return this.host.corp.userRelated(a.owner_mall, b.user_id);
    if (b.owner_mall) return this.host.corp.userRelated(b.owner_mall, a.user_id);
    return false;
  }

  /** 撮合一張單（在交易內呼叫）；earlierOnly＝只和比它早掛的單成交（開盤撮合用） */
  private run(orderId: number, earlierOnly = false): void {
    const inc = this.repo.bookOrderById(orderId)!;
    const book = this.repo.bookOpen(inc.mall_id).filter((o) => o.id !== inc.id && (!earlierOnly || o.id < inc.id) && !this.blocked(inc, o));
    const { fills } = matchOrder({ side: inc.side, price: inc.price, remaining: inc.remaining, userId: asOrder(inc).userId }, book.map(asOrder));
    const target = inc.mall_id;
    let remaining = inc.remaining;
    let reserved = inc.reserved;
    const name = this.host.mallName(target);
    const refundBuyer = (ord: { user_id: number; owner_mall: number | null }, amount: number, note: string) => {
      if (amount <= 0) return;
      if (ord.owner_mall) this.host.corp.refund(ord.owner_mall, amount);
      else this.repo.addCash(ord.user_id, amount, led(this.now(), "book_refund", note));
    };
    for (const f of fills) {
      const rest = this.repo.bookOrderById(f.restingId)!;
      const buyOrd = inc.side === "buy" ? inc : rest;
      const sellOrd = inc.side === "buy" ? rest : inc;
      const buyerId = buyOrd.user_id;
      const sellerId = sellOrd.user_id;
      const sellerHeld = sellOrd.owner_mall ? this.host.corp.position(sellOrd.owner_mall, target).shares : this.repo.sharesOf(target, sellerId);
      // 賣方持股不夠（成交前被轉走、撤資了）：作廢那張賣單，不成交
      if (sellerHeld < f.shares) {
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
      const buyReservedNow = inc.side === "buy" ? reserved : rest.reserved;
      if (buyReservedNow < buyerSpend) throw new Error("book reserve shortfall");
      if (inc.side === "buy") reserved -= buyerSpend;
      else this.repo.updateBookOrder(rest.id, rest.remaining - f.shares, rest.reserved - buyerSpend, rest.remaining - f.shares > 0 ? "open" : "filled");
      // 賣方收款與股份移轉：個人↔個人、個人→公司、公司→個人、公司↔公司
      // 個人賣出要課證券所得稅（階段 6.3，和 40 檔股市同稅率；成本＝買進／認購的平均成本，沒紀錄的股份用發行價；虧損不退稅）。公司賣出的損益併入當天投資損益、年度決算課稅
      let saleTax = 0;
      if (sellOrd.owner_mall) this.host.corp.sellFill(sellOrd.owner_mall, target, f.shares, a.amount - a.sellFee);
      else {
        const basis = basisFor(this.repo.basisOf(target, sellerId), sellerHeld, f.shares, this.repo.lastIpoPrice(target) ?? f.price);
        saleTax = this.repo.settleInvTax(sellerId, gameYearAt(this.now(), this.host.clock()), bookSaleTax(a.amount, a.sellFee, basis).gain);
        this.repo.basisReduce(target, sellerId, f.shares);
        this.repo.addCash(
          sellerId,
          a.amount - a.sellFee - saleTax,
          led(this.now(), "book_sell", `${name} 賣出 ${f.shares.toLocaleString()} 股 @ ${f.price}（扣手續費 ${a.sellFee.toLocaleString()}${saleTax > 0 ? `、證券所得稅 ${saleTax.toLocaleString()}` : saleTax < 0 ? `、退稅 ${(-saleTax).toLocaleString()}` : ""}）`),
        );
      }
      if (!buyOrd.owner_mall) this.repo.basisAdd(target, buyerId, f.shares, buyerSpend, this.now());
      if (!sellOrd.owner_mall && !buyOrd.owner_mall) this.host.move(target, sellerId, buyerId, f.shares);
      else if (!sellOrd.owner_mall && buyOrd.owner_mall) this.host.corp.moveToCorp(target, sellerId, f.shares);
      else if (sellOrd.owner_mall && !buyOrd.owner_mall) this.host.corp.moveFromCorp(target, buyerId, f.shares);
      if (buyOrd.owner_mall) this.host.corp.buyFill(buyOrd.owner_mall, target, f.shares, buyerSpend);
      this.repo.addBookTrade({ mallId: target, price: f.price, shares: f.shares, buyer: buyerId, seller: sellerId, fees: a.buyFee + a.sellFee + saleTax, tax: saleTax, at: this.now(), buyerMall: buyOrd.owner_mall, sellerMall: sellOrd.owner_mall });
      if (inc.side === "sell") {
        // 被吃的是買單：它的剩餘股數減少；完成就把多的預扣退回
        const left = rest.remaining - f.shares;
        const resRemain = rest.reserved - buyerSpend;
        if (left <= 0 && resRemain > 0) {
          refundBuyer(rest, resRemain, `${name} 買單完成：退回多預扣`);
          this.repo.updateBookOrder(rest.id, 0, 0, "filled");
        }
      } else {
        const left = rest.remaining - f.shares;
        this.repo.updateBookOrder(rest.id, left, 0, left > 0 ? "open" : "filled");
      }
      remaining -= f.shares;
    }
    if (inc.side === "buy" && remaining <= 0 && reserved > 0) {
      refundBuyer(inc, reserved, `${name} 買單完成：退回多預扣`);
      reserved = 0;
    }
    this.repo.updateBookOrder(inc.id, remaining, reserved, remaining > 0 ? "open" : "filled");
  }

  cancel(userId: number, orderId: number): BookView {
    const o = this.repo.bookOrderById(orderId);
    if (!o || o.user_id !== userId || o.status !== "open") throw new ServiceError(404, "找不到這張未成交的單");
    this.repo.tx(() => {
      if (o.side === "buy" && o.reserved > 0) {
        if (o.owner_mall) this.host.corp.refund(o.owner_mall, o.reserved);
        else this.repo.addCash(userId, o.reserved, led(this.now(), "book_refund", `${this.host.mallName(o.mall_id)} 取消買單：退回預扣`));
      }
      this.repo.updateBookOrder(o.id, o.remaining, 0, "cancelled");
    });
    return this.view(o.mall_id, userId);
  }
}
