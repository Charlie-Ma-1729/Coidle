// 階段 6（IPO／TOB／REIT）的結算規則——只有純函式，還沒接任何服務。
// 目的：先把「錢怎麼動」寫成可驗證的規則，再用 server/src/stage6Conservation.test.ts 證明資金守恆，
// 之後的服務層只是照著這裡產生的 Move 清單去扣款／入帳（商場狀態是唯一帳本，見 docs/group-ma.md §4.7）。
//
// 帳戶名稱：`w:<使用者>` 個人錢包、`m:<商場>` 商場現金、`escrow:<編號>` 託管（只存在收購方的商場狀態裡）。
// `BURN` ＝ 離開遊戲（手續費、稅、公告成本），全服總資金只准因它變少。
import { CORPORATE_FEE_RATE, corporateCost } from "./ma";

export const BURN = "burn" as const;
export type Account = string;

export interface Move {
  from: Account;
  to: Account | typeof BURN;
  /** 整數、> 0 */
  amount: number;
  why: string;
}

/** 敵意收購失敗／撤回的「公告成本」：收購額的 0.5%，離開遊戲 */
export const TOB_ANNOUNCE_COST_RATE = 0.005;
/** 股利／租金分配的稅（與商場股利同為 20%） */
export const PAYOUT_TAX_RATE = 0.2;

const mv = (from: Account, to: Account | typeof BURN, amount: number, why: string): Move[] => {
  const a = Math.round(amount);
  return a > 0 ? [{ from, to, amount: a, why }] : [];
};

/* ───────────────────────── 分配（超額認購／超額應賣共用） ───────────────────────── */

export interface Order {
  acct: Account;
  shares: number;
}

/**
 * 總量超過上限時按比例分配：每人先拿 floor(比例)，剩下的股數依「小數部分大者優先、同分依帳戶名」發完。
 * 決定性、整數、總和 = min(總量, 上限)，每人拿到的不會超過自己下的量。
 */
export function allocate(orders: Order[], cap: number): Map<Account, number> {
  const valid = orders.filter((o) => o.shares > 0).map((o) => ({ acct: o.acct, shares: Math.floor(o.shares) }));
  const sum = valid.reduce((a, o) => a + o.shares, 0);
  const out = new Map<Account, number>();
  const limit = Math.max(0, Math.floor(cap));
  if (sum <= limit) {
    for (const o of valid) out.set(o.acct, (out.get(o.acct) ?? 0) + o.shares);
    return out;
  }
  const rows = valid.map((o) => {
    const exact = (o.shares * limit) / sum;
    return { acct: o.acct, want: o.shares, got: Math.min(o.shares, Math.floor(exact)), frac: exact - Math.floor(exact) };
  });
  let left = limit - rows.reduce((a, r) => a + r.got, 0);
  for (const r of [...rows].sort((a, b) => b.frac - a.frac || a.acct.localeCompare(b.acct))) {
    if (left <= 0) break;
    if (r.got < r.want) {
      r.got++;
      left--;
    }
  }
  for (const r of rows) out.set(r.acct, (out.get(r.acct) ?? 0) + r.got);
  return out;
}

/* ───────────────────────── TOB ───────────────────────── */

export interface TobTerms {
  offerId: string;
  /** 收購方的商場帳戶（`m:<id>`） */
  bidder: Account;
  /** 每股收購價（對所有股東一致） */
  price: number;
  /** 上限股數（超過按比例收） */
  maxShares: number;
  /** 最低收購股數（成立門檻） */
  minShares: number;
  kind: "friendly" | "hostile";
}

export const escrowAccount = (offerId: string): Account => `escrow:${offerId}`;

/** 宣告當下預扣：收購價 × 上限股數 ＋ 最高手續費，從收購方現金移到託管 */
export function tobReserve(t: TobTerms): { total: number; moves: Move[] } {
  const c = corporateCost(t.maxShares, t.price);
  return { total: c.total, moves: mv(t.bidder, escrowAccount(t.offerId), c.total, "tob_escrow") };
}

export type TobEnd = "succeeded" | "failed" | "withdrawn" | "blocked";

export interface TobSettlement {
  outcome: TobEnd;
  /** 各股東實際被收購的股數（失敗／撤回／不准時為空） */
  accepted: Map<Account, number>;
  moves: Move[];
}

/**
 * 結算（託管資金已預扣）。
 * - succeeded：應賣股數達最低門檻，按上限比例收；賣方各得 floor(價 × 股)；手續費按實付額 ceil 計、離開遊戲；託管剩下的退收購方。
 *   （呼叫端要保證 tendered 總和 ≥ minShares，否則視為 failed。）
 * - failed／withdrawn：託管全退；敵意收購另扣「公告成本」（預扣本金的 0.5%）離開遊戲，友好不扣。
 * - blocked（反壟斷不准）：託管全退、不扣任何成本（審查不是收購方的錯）。
 */
export function tobSettle(t: TobTerms, end: TobEnd, tendered: Order[] = []): TobSettlement {
  const esc = escrowAccount(t.offerId);
  const reserved = corporateCost(t.maxShares, t.price);
  const moves: Move[] = [];
  const accepted = new Map<Account, number>();
  let remaining = reserved.total;

  let outcome: TobEnd = end;
  if (outcome === "succeeded") {
    const alloc = allocate(tendered, t.maxShares);
    const got = [...alloc.values()].reduce((a, n) => a + n, 0);
    if (got < t.minShares) outcome = "failed";
    else {
      let paid = 0;
      for (const [acct, n] of [...alloc.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
        if (n <= 0) continue;
        const pay = Math.floor(n * t.price);
        accepted.set(acct, n);
        if (pay > 0) moves.push(...mv(esc, acct, pay, "tob_pay"));
        paid += pay;
      }
      const fee = Math.min(Math.ceil(paid * CORPORATE_FEE_RATE), reserved.total - paid);
      moves.push(...mv(esc, BURN, fee, "tob_fee"));
      remaining = reserved.total - paid - fee;
      moves.push(...mv(esc, t.bidder, remaining, "tob_refund"));
      return { outcome, accepted, moves };
    }
  }

  const cost = outcome !== "blocked" && t.kind === "hostile" ? Math.min(reserved.total, Math.ceil(reserved.amount * TOB_ANNOUNCE_COST_RATE)) : 0;
  moves.push(...mv(esc, BURN, cost, "tob_announce_cost"));
  moves.push(...mv(esc, t.bidder, remaining - cost, "tob_refund"));
  return { outcome, accepted, moves };
}

/**
 * 擠出（收購後持股 ≥ 90%）：少數股東一律以收購價（不得更低）被買走，零頭向下取整；
 * 款項與手續費由收購方的商場現金直接付（此時託管已結清）。
 */
export function squeezeOut(t: TobTerms, minority: Order[]): Move[] {
  const moves: Move[] = [];
  let paid = 0;
  for (const o of [...minority].sort((a, b) => a.acct.localeCompare(b.acct))) {
    const n = Math.floor(o.shares);
    const pay = Math.floor(n * t.price);
    if (n > 0 && pay > 0) {
      moves.push(...mv(t.bidder, o.acct, pay, "squeeze_pay"));
      paid += pay;
    }
  }
  moves.push(...mv(t.bidder, BURN, Math.ceil(paid * CORPORATE_FEE_RATE), "squeeze_fee"));
  return moves;
}

/* ───────────────────────── IPO ───────────────────────── */

export interface IpoTerms {
  /** 發行商場的帳戶 */
  issuer: Account;
  /** 每股發行價（公開公式） */
  price: number;
  /** 這次釋出的股數 */
  offered: number;
}

/** 認購結算：超額按比例；投資人付股款（進發行商場）加手續費（離開遊戲）；回傳實際配到的股數 */
export function ipoSubscribe(t: IpoTerms, orders: Order[]): { allocated: Map<Account, number>; moves: Move[] } {
  const allocated = allocate(orders, t.offered);
  const moves: Move[] = [];
  for (const [acct, n] of [...allocated.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (n <= 0) continue;
    const c = corporateCost(n, t.price);
    moves.push(...mv(acct, t.issuer, c.amount, "ipo_proceeds"));
    moves.push(...mv(acct, BURN, c.fee, "ipo_fee"));
  }
  return { allocated, moves };
}

/* ───────────────────────── 股利／REIT 租金 ───────────────────────── */

/**
 * 發行方把 `pool` 按持股比例分給股東：每人毛額 floor(pool × 持股 ÷ 總股數)，稅 20%（進位後離開遊戲）、淨額入帳；
 * 沒分完的零頭留在發行方（不產生也不消滅任何錢）。庫藏股（沒人持有的股）不分。
 */
export function payout(issuer: Account, pool: number, total: number, holders: Order[], why = "dividend"): Move[] {
  const moves: Move[] = [];
  if (!(total > 0) || !(pool > 0)) return moves;
  for (const h of [...holders].sort((a, b) => a.acct.localeCompare(b.acct))) {
    const gross = Math.floor((pool * Math.max(0, Math.floor(h.shares))) / total);
    if (gross <= 0) continue;
    const tax = Math.ceil(gross * PAYOUT_TAX_RATE);
    moves.push(...mv(issuer, h.acct, gross - tax, why));
    moves.push(...mv(issuer, BURN, tax, `${why}_tax`));
  }
  return moves;
}

/* ───────────────────────── 帳本（測試與服務層共用的記帳模型） ───────────────────────── */

/**
 * 最小的帳本模型：帳戶餘額、離開遊戲的累計、已套用的信件編號（冪等）。
 * 服務層的真實帳本是各商場狀態與錢包，這個只用來驗證 Move 清單本身守恆。
 */
export class Ledger {
  readonly balances = new Map<Account, number>();
  burned = 0;
  private readonly applied = new Set<string>();

  constructor(initial: Record<Account, number> = {}) {
    for (const [k, v] of Object.entries(initial)) this.balances.set(k, v);
  }

  get(a: Account): number {
    return this.balances.get(a) ?? 0;
  }

  /** 全服總資金（含託管，不含已離開遊戲的） */
  total(): number {
    let s = 0;
    for (const v of this.balances.values()) s += v;
    return s;
  }

  /** 套用一組 Move；`id` 重複就整組略過（冪等）。任何帳戶會變負就整組作廢（沒有任何資金移動）。回傳是否套用。 */
  apply(id: string, moves: Move[]): boolean {
    if (this.applied.has(id)) return false;
    const next = new Map<Account, number>();
    for (const m of moves) {
      if (!Number.isInteger(m.amount) || m.amount <= 0) return false;
      next.set(m.from, (next.get(m.from) ?? this.get(m.from)) - m.amount);
      if (m.to !== BURN) next.set(m.to, (next.get(m.to) ?? this.get(m.to)) + m.amount);
    }
    for (const v of next.values()) if (v < 0) return false;
    for (const [k, v] of next) this.balances.set(k, v);
    for (const m of moves) if (m.to === BURN) this.burned += m.amount;
    this.applied.add(id);
    return true;
  }
}
