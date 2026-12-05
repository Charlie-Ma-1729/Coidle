import type { Db } from "./db";

// 追蹤器的 SQL（資料表見 db.ts 的最後一個 migration；規則見 docs/overseer.md）

export interface ActionRow {
  id: number;
  ts: number;
  user_id: number | null;
  username: string;
  mall_id: number | null;
  action: string;
  ok: number;
  status: number;
  error: string;
  game_day: number;
  sandbox: number;
  detail: string;
}

export interface ActionFilter {
  from?: number;
  to?: number;
  mall?: number;
  user?: number;
  action?: string;
  /** 只看失敗的 */
  failed?: boolean;
  before?: number;
  limit: number;
}

export interface ActionDailyRow {
  day: string;
  action: string;
  count: number;
  failed: number;
  users: number;
}

export interface MallDailyRow {
  mall_id: number;
  day: number;
  recorded_at: number;
  data: Record<string, unknown>;
}

export interface VentureDailyRow {
  mall_id: number;
  vkey: string;
  day: number;
  recorded_at: number;
  group_id: number | null;
  group_name: string;
  name: string;
  cash: number;
  profit: number;
  revenue: number;
  cost: number;
  assets: number;
}

export interface EconomyRow {
  day: string;
  recorded_at: number;
  data: Record<string, number>;
}

type Params = (string | number | null)[];

export class TrackRepo {
  constructor(private readonly db: Db) {}

  private all<T>(sql: string, params: Params = []): T[] {
    return this.db.prepare(sql).all(...params) as unknown as T[];
  }
  private run(sql: string, params: Params = []): void {
    this.db.prepare(sql).run(...params);
  }

  addAction(r: Omit<ActionRow, "id">): void {
    this.run("INSERT INTO track_actions (ts, user_id, username, mall_id, action, ok, status, error, game_day, sandbox, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", [r.ts, r.user_id, r.username, r.mall_id, r.action, r.ok, r.status, r.error, r.game_day, r.sandbox, r.detail]);
  }

  private where(f: Omit<ActionFilter, "limit">): { sql: string; params: Params } {
    const cond: string[] = [];
    const params: Params = [];
    const add = (c: string, v: string | number) => {
      cond.push(c);
      params.push(v);
    };
    if (f.from !== undefined) add("ts >= ?", f.from);
    if (f.to !== undefined) add("ts < ?", f.to);
    if (f.mall !== undefined) add("mall_id = ?", f.mall);
    if (f.user !== undefined) add("user_id = ?", f.user);
    if (f.action) {
      cond.push("(action = ? OR substr(action, 1, length(?) + 1) = ? || '.')");
      params.push(f.action, f.action, f.action);
    }
    if (f.before !== undefined) add("id < ?", f.before);
    if (f.failed) cond.push("ok = 0");
    return { sql: cond.length ? `WHERE ${cond.join(" AND ")}` : "", params };
  }

  /** 最新在前 */
  actions(f: ActionFilter): ActionRow[] {
    const w = this.where(f);
    return this.all(`SELECT * FROM track_actions ${w.sql} ORDER BY id DESC LIMIT ?`, [...w.params, f.limit]);
  }

  /** 動作排行（原始資料範圍內） */
  actionRanking(f: Omit<ActionFilter, "limit">): { action: string; count: number; failed: number; users: number }[] {
    const w = this.where(f);
    return this.all(`SELECT action, COUNT(*) AS count, SUM(1 - ok) AS failed, COUNT(DISTINCT user_id) AS users FROM track_actions ${w.sql} GROUP BY action ORDER BY count DESC LIMIT 100`, w.params);
  }

  /** 最常見的失敗原因 */
  actionErrors(f: Omit<ActionFilter, "limit">): { action: string; error: string; count: number }[] {
    const w = this.where({ ...f, failed: true });
    return this.all(`SELECT action, error, COUNT(*) AS count FROM track_actions ${w.sql} GROUP BY action, error ORDER BY count DESC LIMIT 50`, w.params);
  }

  /** 把 since 之後的原始紀錄彙總成每日列（重算覆蓋）；dayShiftMs 是日界線的時區偏移 */
  rollupActions(since: number, dayShiftMs: number): void {
    this.run(
      `INSERT OR REPLACE INTO track_action_daily (day, action, count, failed, users)
       SELECT strftime('%Y-%m-%d', (ts + ?) / 1000, 'unixepoch') AS day, action, COUNT(*), SUM(1 - ok), COUNT(DISTINCT user_id)
       FROM track_actions WHERE ts >= ? GROUP BY day, action`,
      [dayShiftMs, since],
    );
  }

  actionDaily(sinceDay: string): ActionDailyRow[] {
    return this.all("SELECT * FROM track_action_daily WHERE day >= ? ORDER BY day, count DESC", [sinceDay]);
  }

  pruneActions(before: number, maxRows: number): void {
    this.run("DELETE FROM track_actions WHERE ts < ?", [before]);
    this.run("DELETE FROM track_actions WHERE id <= (SELECT MAX(id) FROM track_actions) - ?", [maxRows]);
  }

  lastMallDay(mallId: number): number {
    return this.all<{ d: number | null }>("SELECT MAX(day) AS d FROM track_mall_daily WHERE mall_id = ?", [mallId])[0]?.d ?? -1;
  }
  lastVentureDay(mallId: number): number {
    return this.all<{ d: number | null }>("SELECT MAX(day) AS d FROM track_venture_daily WHERE mall_id = ?", [mallId])[0]?.d ?? -1;
  }

  putMallDay(mallId: number, day: number, at: number, data: object): void {
    this.run("INSERT OR REPLACE INTO track_mall_daily (mall_id, day, recorded_at, data) VALUES (?, ?, ?, ?)", [mallId, day, at, JSON.stringify(data)]);
  }

  putVentureDay(r: VentureDailyRow): void {
    this.run("INSERT OR REPLACE INTO track_venture_daily (mall_id, vkey, day, recorded_at, group_id, group_name, name, cash, profit, revenue, cost, assets) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", [r.mall_id, r.vkey, r.day, r.recorded_at, r.group_id, r.group_name, r.name, r.cash, r.profit, r.revenue, r.cost, r.assets]);
  }

  mallDays(mallId: number | undefined, sinceDay: number, limit = 8000): MallDailyRow[] {
    const rows = this.all<{ mall_id: number; day: number; recorded_at: number; data: string }>(
      `SELECT * FROM track_mall_daily WHERE day >= ? ${mallId === undefined ? "" : "AND mall_id = ?"} ORDER BY day DESC, mall_id LIMIT ?`,
      mallId === undefined ? [sinceDay, limit] : [sinceDay, mallId, limit],
    );
    return rows.reverse().map((r) => ({ ...r, data: JSON.parse(r.data) as Record<string, unknown> }));
  }

  ventureDays(mallId: number | undefined, sinceDay: number, limit = 8000): VentureDailyRow[] {
    return this.all<VentureDailyRow>(
      `SELECT * FROM track_venture_daily WHERE day >= ? ${mallId === undefined ? "" : "AND mall_id = ?"} ORDER BY day DESC, mall_id, vkey LIMIT ?`,
      mallId === undefined ? [sinceDay, limit] : [sinceDay, mallId, limit],
    ).reverse();
  }

  maxSnapshotDay(table: "track_mall_daily" | "track_venture_daily"): number {
    return this.all<{ d: number | null }>(`SELECT MAX(day) AS d FROM ${table}`)[0]?.d ?? 0;
  }

  putEconomy(day: string, at: number, data: object): void {
    this.run("INSERT OR REPLACE INTO track_economy_daily (day, recorded_at, data) VALUES (?, ?, ?)", [day, at, JSON.stringify(data)]);
  }

  economy(days: number): EconomyRow[] {
    return this.all<{ day: string; recorded_at: number; data: string }>("SELECT * FROM track_economy_daily ORDER BY day DESC LIMIT ?", [days])
      .reverse()
      .map((r) => ({ ...r, data: JSON.parse(r.data) as Record<string, number> }));
  }

  /** 全服金流的現況（商場與事業現金在服務層加總） */
  economyTotals(since: number): Record<string, number> {
    const one = (sql: string, params: Params = []): number => Number(this.all<{ v: number | null }>(sql, params)[0]?.v ?? 0);
    return {
      wallets: one("SELECT SUM(cash) AS v FROM wallets"),
      groupCompanyCash: one("SELECT SUM(cash) AS v FROM hgroups"),
      personalStockCost: one("SELECT SUM(cost_total) AS v FROM stock_positions"),
      mallStockCost: one("SELECT SUM(cost_total) AS v FROM mall_positions"),
      stockTrades: one("SELECT COUNT(*) AS v FROM stock_trades WHERE at >= ?", [since]),
      stockValue: one("SELECT SUM(price * shares) AS v FROM stock_trades WHERE at >= ?", [since]),
      bookTrades: one("SELECT COUNT(*) AS v FROM book_trades WHERE at >= ?", [since]),
      interMallTrades: one("SELECT COUNT(*) AS v FROM trades WHERE ts >= ?", [since]),
      attacks: one("SELECT COUNT(*) AS v FROM attacks WHERE ts >= ?", [since]),
    };
  }
}
