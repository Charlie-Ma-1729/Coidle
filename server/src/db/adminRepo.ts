import type { Db } from "./db";

// 管理室唯讀查詢（只有 SELECT；畫面欄位的中文標題在 services/adminViews.ts）

export type Row = Record<string, string | number | null>;

const mall = (col: string) => `COALESCE((SELECT name FROM malls WHERE id = ${col}), (SELECT name || '（已解散）' FROM deleted_malls WHERE mall_id = ${col}), '（已解散 #' || ${col} || '，沒有留下名稱）')`;
const user = (col: string) => `COALESCE((SELECT display_name FROM users WHERE id = ${col}), '#' || ${col})`;

export class AdminRepo {
  constructor(private readonly db: Db) {}

  private q(sql: string, ...params: (string | number)[]): Row[] {
    return this.db.prepare(sql).all(...params) as unknown as Row[];
  }

  // ── 單座商場
  mallHolders(id: number): Row[] {
    return this.q(`SELECT ${user("h.user_id")} AS name, h.shares FROM holdings h WHERE h.mall_id = ? ORDER BY h.shares DESC`, id);
  }
  mallShareInfo(id: number): Row[] {
    return this.q("SELECT total_shares, treasury_shares, last_dividend_at, hq_group FROM malls WHERE id = ?", id);
  }
  mallGroupHolders(id: number): Row[] {
    return this.q("SELECT g.name, h.shares FROM hgroup_malls h JOIN hgroups g ON g.id = h.group_id WHERE h.mall_id = ? AND h.shares > 0", id);
  }
  mallPerms(id: number): Row[] {
    return this.q(`SELECT ${user("p.user_id")} AS name, p.ops, p.fin, p.ops_limit, p.fin_limit FROM member_perms p WHERE p.mall_id = ?`, id);
  }
  mallApprovals(id: number): Row[] {
    return this.q(`SELECT a.created_at, ${user("a.user_id")} AS name, a.label, a.cost, a.status, a.note FROM approvals a WHERE a.mall_id = ? ORDER BY a.id DESC LIMIT 50`, id);
  }
  mallActivity(id: number): Row[] {
    return this.q("SELECT ts, actor, text FROM activity WHERE mall_id = ? ORDER BY id DESC LIMIT 100", id);
  }
  mallPositions(id: number): Row[] {
    return this.q("SELECT company, shares, cost_total FROM mall_positions WHERE mall_id = ? ORDER BY cost_total DESC", id);
  }

  // ── 集團
  groupInfo(): Row[] {
    return this.q(`SELECT g.id, g.name, ${user("g.founder_id")} AS founder, g.founded_at, (SELECT id FROM malls WHERE hq_group = g.id) AS hq FROM hgroups g ORDER BY g.id`);
  }
  groupHolders(): Row[] {
    return this.q(`SELECT g.name AS grp, ${user("h.user_id")} AS name, h.shares FROM holdings h JOIN malls m ON m.id = h.mall_id JOIN hgroups g ON g.id = m.hq_group WHERE h.shares > 0 ORDER BY g.id, h.shares DESC`);
  }
  groupMalls(): Row[] {
    return this.q(`SELECT g.name AS grp, ${mall("h.mall_id")} AS mall, h.shares FROM hgroup_malls h JOIN hgroups g ON g.id = h.group_id WHERE h.shares > 0 ORDER BY g.id, h.mall_id`);
  }
  groupApps(): Row[] {
    return this.q(`SELECT a.id, ${user("a.founder_id")} AS founder, a.expires_at, substr(a.data_json, 1, 200) AS data FROM hgroup_apps a ORDER BY a.id DESC LIMIT 50`);
  }

  // ── 使用者
  userWallet(id: number): number {
    return Number(this.q("SELECT cash FROM wallets WHERE user_id = ?", id)[0]?.cash ?? 0);
  }
  userMalls(id: number): Row[] {
    return this.q(`SELECT m.mall_id, ${mall("m.mall_id")} AS mall, m.role, m.is_owner, m.last_active_at, m.active_days, (SELECT shares FROM holdings h WHERE h.mall_id = m.mall_id AND h.user_id = m.user_id) AS shares FROM memberships m WHERE m.user_id = ?`, id);
  }
  userLedger(id: number): Row[] {
    return this.q("SELECT at, kind, amount, balance_after, note FROM wallet_ledger WHERE user_id = ? ORDER BY id DESC LIMIT 100", id);
  }
  /** 錢包流水依類型加總：進帳、出帳、筆數 */
  userLedgerAgg(id: number): Row[] {
    return this.q("SELECT kind, SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END) AS inflow, SUM(CASE WHEN amount < 0 THEN -amount ELSE 0 END) AS outflow, COUNT(*) AS n FROM wallet_ledger WHERE user_id = ? GROUP BY kind", id);
  }
  /** 錢包餘額走勢（舊的在前，最多 400 筆） */
  userBalanceSeries(id: number): { at: number; balance: number }[] {
    const rows = this.q("SELECT at, balance_after AS balance FROM wallet_ledger WHERE user_id = ? ORDER BY id DESC LIMIT 400", id) as { at: number; balance: number }[];
    return rows.reverse();
  }
  userLedgerN(id: number, limit: number): Row[] {
    return this.q("SELECT at, kind, amount, balance_after, note FROM wallet_ledger WHERE user_id = ? ORDER BY id DESC LIMIT ?", id, limit);
  }
  userStocks(id: number): Row[] {
    return this.q("SELECT company, shares, cost_total FROM stock_positions WHERE user_id = ? ORDER BY cost_total DESC", id);
  }

  // ── 股市
  stockTrades(): Row[] {
    return this.q(`SELECT t.at, ${user("t.user_id")} AS name, t.company, t.side, t.shares, t.price, t.fee, t.tax, t.gain FROM stock_trades t ORDER BY t.id DESC LIMIT 200`);
  }
  stockOrders(): Row[] {
    return this.q(`SELECT o.created_at, ${user("o.user_id")} AS name, o.company, o.side, o.shares, o.status, o.note FROM stock_orders o ORDER BY o.id DESC LIMIT 100`);
  }
  stockHoldings(): Row[] {
    return this.q("SELECT company, COUNT(*) AS holders, SUM(shares) AS shares, SUM(cost_total) AS cost_total FROM stock_positions GROUP BY company ORDER BY cost_total DESC");
  }
  disclosures(): Row[] {
    return this.q("SELECT at, company, holder, pct, kind FROM stock_disclosures ORDER BY id DESC LIMIT 50");
  }

  // ── 股權
  ipos(): Row[] {
    return this.q(`SELECT o.opened_at, ${mall("o.mall_id")} AS mall, o.status, o.price, o.offered, o.sold, o.raised, o.fees, o.closes_at FROM ipo_offers o ORDER BY o.id DESC LIMIT 100`);
  }
  bookOrders(): Row[] {
    return this.q(`SELECT o.created_at, ${mall("o.mall_id")} AS mall, CASE WHEN o.owner_mall IS NULL THEN ${user("o.user_id")} ELSE ${mall("o.owner_mall")} END AS name, o.side, o.price, o.remaining, o.reserved FROM book_orders o WHERE o.status = 'open' ORDER BY o.id DESC LIMIT 200`);
  }
  bookTrades(): Row[] {
    return this.q(`SELECT t.at, ${mall("t.mall_id")} AS mall, t.price, t.shares, CASE WHEN t.buyer_mall IS NULL THEN ${user("t.buyer")} ELSE ${mall("t.buyer_mall")} END AS buyer, CASE WHEN t.seller_mall IS NULL THEN ${user("t.seller")} ELSE ${mall("t.seller_mall")} END AS seller, t.fees, t.tax FROM book_trades t ORDER BY t.id DESC LIMIT 200`);
  }
  tobs(): Row[] {
    return this.q(`SELECT o.created_at, ${mall("o.mall_id")} AS mall, ${user("o.bidder")} AS bidder, o.status, o.price, o.max_shares, o.accepted, o.bought, o.paid, o.closes_at FROM tob_offers o ORDER BY o.id DESC LIMIT 100`);
  }
  reits(): Row[] {
    return this.q(`SELECT ${mall("r.mall_id")} AS mall, ${user("r.user_id")} AS name, r.units FROM reit_units r ORDER BY r.mall_id, r.units DESC LIMIT 300`);
  }
  reitAsks(): Row[] {
    return this.q(`SELECT a.created_at, ${mall("a.mall_id")} AS mall, ${user("a.seller")} AS name, a.units, a.price FROM reit_asks a ORDER BY a.id DESC LIMIT 100`);
  }
  resolutions(): Row[] {
    return this.q(`SELECT r.created_at, ${mall("r.mall_id")} AS mall, r.kind, ${user("r.proposer")} AS name, r.status, (SELECT COUNT(*) FROM resolution_votes v WHERE v.resolution_id = r.id) AS votes, r.closes_at, r.note FROM resolutions r ORDER BY r.id DESC LIMIT 100`);
  }

  // ── 跨商場
  alliances(): Row[] {
    return this.q("SELECT created_at, a_key, b_key, status, ends_at FROM alliances ORDER BY id DESC LIMIT 100");
  }
  trades(): Row[] {
    return this.q(`SELECT t.ts, ${mall("t.from_mall")} AS src, ${mall("t.to_mall")} AS dst, t.kind, t.amount, t.detail FROM trades t ORDER BY t.id DESC LIMIT 200`);
  }
  attacks(): Row[] {
    return this.q(`SELECT a.ts, a.attacker, a.attacker_key, a.target_key, a.persona FROM attacks a ORDER BY a.id DESC LIMIT 100`);
  }
  jvs(): Row[] {
    return this.q(`SELECT j.created_at, ${mall("j.op_mall")} AS src, ${mall("j.partner_mall")} AS dst, j.kind, j.share_pct, j.capital, j.status FROM jv_deals j ORDER BY j.id DESC LIMIT 100`);
  }
  groupDeals(): Row[] {
    return this.q(`SELECT d.created_at, d.type, ${mall("d.from_mall")} AS src, ${mall("d.to_mall")} AS dst, d.status, substr(d.data, 1, 200) AS data FROM group_deals d ORDER BY d.id DESC LIMIT 100`);
  }
  ventureSales(): Row[] {
    return this.q(`SELECT s.created_at, ${mall("s.seller_mall")} AS src, ${mall("s.buyer_mall")} AS dst, s.kind, s.price, s.status FROM venture_sales s ORDER BY s.id DESC LIMIT 100`);
  }
  brandEntries(): Row[] {
    return this.q(`SELECT b.created_at, ${mall("b.owner_mall")} AS src, ${mall("b.mall_id")} AS dst, b.brand, b.status FROM brand_entries b ORDER BY b.id DESC LIMIT 100`);
  }
  mediaDeals(): Row[] {
    return this.q(`SELECT d.created_at, ${mall("d.owner_mall")} AS src, ${mall("d.mall_id")} AS dst, d.work_id, d.status FROM media_deals d ORDER BY d.id DESC LIMIT 100`);
  }
  seasons(): Row[] {
    return this.q("SELECT season, settled_at, substr(result_json, 1, 300) AS result FROM seasons ORDER BY season DESC LIMIT 20");
  }
  railLines(): Row[] {
    return this.q(`SELECT r.line_id, ${mall("r.mall_id")} AS mall, r.vkey, r.since FROM rail_lines r ORDER BY r.since DESC`);
  }

  // ── 儀表板
  errorActions(since: number): Row[] {
    return this.q("SELECT action, error, COUNT(*) AS count FROM track_actions WHERE ts >= ? AND status >= 500 GROUP BY action, error ORDER BY count DESC LIMIT 10", since);
  }
  actionCounts(since: number): Row {
    return this.q("SELECT COUNT(*) AS count, COALESCE(SUM(1 - ok), 0) AS failed, COUNT(DISTINCT user_id) AS users FROM track_actions WHERE ts >= ?", since)[0]!;
  }
}
