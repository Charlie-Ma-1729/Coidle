// 玩家商場的二級市場（階段 6.1 後續）：完成過 IPO 的商場，股份可以在玩家之間用限價單買賣。
// 沒有造市者、沒有系統出錢——每一筆成交都是一位玩家付、另一位玩家收（兩邊各付 0.5% 手續費，離開遊戲），所以全服資金只會因手續費變少。
// 這裡只有純規則：撮合與結算金額；錢包、持股與資料表在 server/src/world/book.ts。
import { CORPORATE_FEE_RATE } from "./ma";

export const BOOK = {
  /** 限價相對參考價（最近成交價，沒有就用最近一次 IPO 發行價）最多偏離多少 */
  bandPct: 0.1,
  /** 一個人在同一座商場同時最多幾張未成交的單 */
  maxOpenPerMall: 5,
  /** 一個人同時最多幾張未成交的單（全部商場） */
  maxOpenTotal: 12,
  feeRate: CORPORATE_FEE_RATE,
};

export type BookSide = "buy" | "sell";

export interface BookOrder {
  id: number;
  userId: number;
  side: BookSide;
  /** 限價（每股，兩位小數） */
  price: number;
  remaining: number;
}

export interface BookFill {
  /** 被吃到的掛單 */
  restingId: number;
  /** 成交價＝掛單的價格 */
  price: number;
  shares: number;
}

/** 價格取兩位小數（避免浮點尾數累積） */
export const roundPrice = (p: number): number => Math.round(p * 100) / 100;

/** 限價允許的區間 */
export function priceBand(ref: number): { min: number; max: number } {
  return { min: roundPrice(Math.max(0.01, ref * (1 - BOOK.bandPct))), max: roundPrice(ref * (1 + BOOK.bandPct)) };
}

/** 一筆成交雙方的金額：股款（進位）、買方手續費、賣方手續費（各自進位、離開遊戲） */
export function fillAmounts(price: number, shares: number): { amount: number; buyFee: number; sellFee: number } {
  const amount = Math.max(0, Math.ceil(price * shares - 1e-9));
  const fee = Math.ceil(amount * BOOK.feeRate);
  return { amount, buyFee: fee, sellFee: fee };
}

/** 買單預扣：限價 × 股數 ＋ 手續費，再多留每股 2 元的進位緩衝（拆成多筆成交時股款與手續費各自進位），結束後多的退回 */
export function buyReserve(price: number, shares: number): number {
  const a = fillAmounts(price, shares);
  return a.amount + a.buyFee + 2 * shares;
}

/**
 * 撮合：新單依價格優先、時間（編號）優先吃對面的掛單，成交價是掛單的價格。
 * 對面掛單不含自己的單（呼叫端要先擋掉「會和自己成交」的新單）。回傳依序的成交與新單剩下的股數。
 */
export function matchOrder(incoming: Pick<BookOrder, "side" | "price" | "remaining" | "userId">, resting: BookOrder[]): { fills: BookFill[]; left: number } {
  const opp = resting
    .filter((o) => o.side !== incoming.side && o.remaining > 0 && o.userId !== incoming.userId)
    .sort((a, b) => (incoming.side === "buy" ? a.price - b.price : b.price - a.price) || a.id - b.id);
  const fills: BookFill[] = [];
  let left = incoming.remaining;
  for (const o of opp) {
    if (left <= 0) break;
    const crosses = incoming.side === "buy" ? o.price <= incoming.price : o.price >= incoming.price;
    if (!crosses) break;
    const n = Math.min(left, o.remaining);
    fills.push({ restingId: o.id, price: o.price, shares: n });
    left -= n;
  }
  return { fills, left };
}

/** 新單會不會和自己的對面掛單成交（會就要擋，避免自買自賣洗量） */
export function crossesOwn(incoming: Pick<BookOrder, "side" | "price" | "userId">, resting: BookOrder[]): boolean {
  return resting.some((o) => o.userId === incoming.userId && o.side !== incoming.side && o.remaining > 0 && (incoming.side === "buy" ? o.price <= incoming.price : o.price >= incoming.price));
}

// ───────── 畫面用的檢視 ─────────
export interface BookLevel {
  price: number;
  shares: number;
}
export interface BookMyOrder {
  id: number;
  side: BookSide;
  price: number;
  shares: number;
  remaining: number;
  reserved: number;
  createdAt: number;
}
export interface BookView {
  mallId: number;
  mallName: string;
  /** 參考價（最近成交價，沒有就是最近 IPO 發行價） */
  ref: number;
  last: number | null;
  bandMin: number;
  bandMax: number;
  bids: BookLevel[];
  asks: BookLevel[];
  /** 近 24 小時（真實時間）成交股數 */
  volume: number;
  /** 我的未成交單與我的持股 */
  mine?: BookMyOrder[];
  held?: number;
  /** 持股中有多少已掛賣單 */
  listedForSale?: number;
}
