// 集團控股公司的 SQL（資料表在 db.ts 的 MIGRATIONS 尾端）。只有 HoldingService 用。
import type { PermLevel } from "@coidle/shared";
import type { Db } from "./db";

export interface HGroupRow {
  id: number;
  name: string;
  founder_id: number;
  total_shares: number;
  cash: number;
  founded_at: number;
  last_dividend_at: number;
}
export interface HHolderRow {
  user_id: number;
  name: string;
  shares: number;
  /** 最近一次取得股份的時間；null＝只有成立時的原始股份（不鎖定） */
  acquired_at: number | null;
  last_withdraw_at: number | null;
}
export interface HRequestRow {
  id: number;
  group_id: number;
  user_id: number;
  kind: "capital" | "contribute" | "sale";
  data_json: string;
  expires_at: number;
}
export interface HPermRow {
  user_id: number;
  ops: PermLevel;
  fin: PermLevel;
  ops_limit: number;
  fin_limit: number;
  spent_day: number;
  ops_spent: number;
  fin_spent: number;
}

export class HoldingRepo {
  constructor(private readonly db: Db) {}

  groups(): HGroupRow[] {
    return this.db.prepare("SELECT * FROM hgroups ORDER BY id").all() as unknown as HGroupRow[];
  }
  group(id: number): HGroupRow | undefined {
    return this.db.prepare("SELECT * FROM hgroups WHERE id = ?").get(id) as HGroupRow | undefined;
  }
  addGroup(name: string, founderId: number, totalShares: number, now: number): number {
    return Number(this.db.prepare("INSERT INTO hgroups (name, founder_id, total_shares, founded_at) VALUES (?, ?, ?, ?)").run(name, founderId, totalShares, now).lastInsertRowid);
  }
  setTotal(id: number, total: number): void {
    this.db.prepare("UPDATE hgroups SET total_shares = ? WHERE id = ?").run(total, id);
  }
  addGroupCash(id: number, delta: number): void {
    // CHECK (cash >= 0) 會擋掉扣到負數
    this.db.prepare("UPDATE hgroups SET cash = cash + ? WHERE id = ?").run(delta, id);
  }
  setLastDividend(id: number, now: number): void {
    this.db.prepare("UPDATE hgroups SET last_dividend_at = ? WHERE id = ?").run(now, id);
  }

  holders(groupId: number): HHolderRow[] {
    return this.db
      .prepare("SELECT h.user_id, u.display_name AS name, h.shares, h.acquired_at, h.last_withdraw_at FROM hgroup_holdings h JOIN users u ON u.id = h.user_id WHERE h.group_id = ? AND h.shares > 0 ORDER BY h.shares DESC, h.user_id")
      .all(groupId) as unknown as HHolderRow[];
  }
  holder(groupId: number, userId: number): HHolderRow | undefined {
    return this.holders(groupId).find((h) => h.user_id === userId);
  }
  groupIdsOfUser(userId: number): number[] {
    return (this.db.prepare("SELECT group_id AS id FROM hgroup_holdings WHERE user_id = ? AND shares > 0 ORDER BY group_id").all(userId) as { id: number }[]).map((r) => r.id);
  }
  /** 設定持股；acquiredAt 有給才更新取得時間。0 股也保留列（撤資冷卻要看） */
  setHolder(groupId: number, userId: number, shares: number, acquiredAt?: number): void {
    this.db
      .prepare("INSERT INTO hgroup_holdings (group_id, user_id, shares, acquired_at) VALUES (?, ?, ?, ?) ON CONFLICT(group_id, user_id) DO UPDATE SET shares = excluded.shares, acquired_at = COALESCE(excluded.acquired_at, acquired_at)")
      .run(groupId, userId, Math.max(0, shares), acquiredAt ?? null);
  }
  lastWithdrawAt(groupId: number, userId: number): number | null {
    const r = this.db.prepare("SELECT last_withdraw_at AS t FROM hgroup_holdings WHERE group_id = ? AND user_id = ?").get(groupId, userId) as { t: number | null } | undefined;
    return r?.t ?? null;
  }
  setLastWithdraw(groupId: number, userId: number, now: number): void {
    this.db.prepare("UPDATE hgroup_holdings SET last_withdraw_at = ? WHERE group_id = ? AND user_id = ?").run(now, groupId, userId);
  }

  mallsOfGroup(groupId: number): { mall_id: number; shares: number }[] {
    return this.db.prepare("SELECT mall_id, shares FROM hgroup_malls WHERE group_id = ? AND shares > 0 ORDER BY mall_id").all(groupId) as { mall_id: number; shares: number }[];
  }
  groupsOfMall(mallId: number): { group_id: number; shares: number }[] {
    return this.db.prepare("SELECT group_id, shares FROM hgroup_malls WHERE mall_id = ? AND shares > 0 ORDER BY shares DESC, group_id").all(mallId) as { group_id: number; shares: number }[];
  }
  addMallShares(groupId: number, mallId: number, shares: number): void {
    this.db.prepare("INSERT INTO hgroup_malls (group_id, mall_id, shares) VALUES (?, ?, ?) ON CONFLICT(group_id, mall_id) DO UPDATE SET shares = shares + excluded.shares").run(groupId, mallId, shares);
  }

  apps(): { id: number; founder_id: number; expires_at: number; data_json: string }[] {
    return this.db.prepare("SELECT * FROM hgroup_apps ORDER BY id").all() as never;
  }
  app(id: number): { id: number; founder_id: number; expires_at: number; data_json: string } | undefined {
    return this.db.prepare("SELECT * FROM hgroup_apps WHERE id = ?").get(id) as never;
  }
  addApp(founderId: number, expiresAt: number, data: string): number {
    return Number(this.db.prepare("INSERT INTO hgroup_apps (founder_id, expires_at, data_json) VALUES (?, ?, ?)").run(founderId, expiresAt, data).lastInsertRowid);
  }
  setApp(id: number, data: string): void {
    this.db.prepare("UPDATE hgroup_apps SET data_json = ? WHERE id = ?").run(data, id);
  }
  deleteApp(id: number): void {
    this.db.prepare("DELETE FROM hgroup_apps WHERE id = ?").run(id);
  }

  requests(groupId: number, now: number): HRequestRow[] {
    return this.db.prepare("SELECT * FROM hgroup_requests WHERE group_id = ? AND expires_at > ? ORDER BY id").all(groupId, now) as unknown as HRequestRow[];
  }
  salesTo(userId: number, now: number): HRequestRow[] {
    return (this.db.prepare("SELECT * FROM hgroup_requests WHERE kind = 'sale' AND expires_at > ? ORDER BY id").all(now) as unknown as HRequestRow[]).filter((r) => (JSON.parse(r.data_json) as { to: number }).to === userId);
  }
  request(id: number): HRequestRow | undefined {
    return this.db.prepare("SELECT * FROM hgroup_requests WHERE id = ?").get(id) as HRequestRow | undefined;
  }
  addRequest(groupId: number, userId: number, kind: HRequestRow["kind"], data: string, expiresAt: number): number {
    return Number(this.db.prepare("INSERT INTO hgroup_requests (group_id, user_id, kind, data_json, expires_at) VALUES (?, ?, ?, ?, ?)").run(groupId, userId, kind, data, expiresAt).lastInsertRowid);
  }
  setRequest(id: number, data: string): void {
    this.db.prepare("UPDATE hgroup_requests SET data_json = ? WHERE id = ?").run(data, id);
  }
  deleteRequest(id: number): void {
    this.db.prepare("DELETE FROM hgroup_requests WHERE id = ?").run(id);
  }

  perms(groupId: number): HPermRow[] {
    return this.db.prepare("SELECT user_id, ops, fin, ops_limit, fin_limit, spent_day, ops_spent, fin_spent FROM hgroup_perms WHERE group_id = ?").all(groupId) as unknown as HPermRow[];
  }
  setPerm(groupId: number, userId: number, p: { ops: PermLevel; fin: PermLevel; opsLimit: number; finLimit: number } | null): void {
    if (!p) {
      this.db.prepare("DELETE FROM hgroup_perms WHERE group_id = ? AND user_id = ?").run(groupId, userId);
      return;
    }
    this.db
      .prepare("INSERT INTO hgroup_perms (group_id, user_id, ops, fin, ops_limit, fin_limit) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(group_id, user_id) DO UPDATE SET ops = excluded.ops, fin = excluded.fin, ops_limit = excluded.ops_limit, fin_limit = excluded.fin_limit")
      .run(groupId, userId, p.ops, p.fin, p.opsLimit, p.finLimit);
  }
  addPermSpend(groupId: number, userId: number, domain: "ops" | "fin", day: number, cost: number): void {
    this.db.prepare("UPDATE hgroup_perms SET ops_spent = CASE WHEN spent_day = ? THEN ops_spent ELSE 0 END, fin_spent = CASE WHEN spent_day = ? THEN fin_spent ELSE 0 END, spent_day = ? WHERE group_id = ? AND user_id = ?").run(day, day, day, groupId, userId);
    const col = domain === "ops" ? "ops_spent" : "fin_spent";
    this.db.prepare(`UPDATE hgroup_perms SET ${col} = ${col} + ? WHERE group_id = ? AND user_id = ?`).run(cost, groupId, userId);
  }
}
