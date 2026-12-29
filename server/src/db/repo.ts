import { invTaxStep, type InvTaxYear } from "@coidle/shared";
import { DEFAULT_SERVER_CLOCK, INITIAL_SHARES, normalizeNotifyPrefs, serverTickAt, type ActivityEntry, type EquityStanding, type LedgerEntry, type LedgerKind, type MemberInfo, type MemberPerm, type NotifyPrefs, type PermDomain, type PermLevel, type RoleId, type ServerClock } from "@coidle/shared";
import type { Db } from "./db";

export type UserRole = "player" | "overseer" | "virtual";

export interface SaleRow {
  id: number;
  seller_mall: number;
  buyer_mall: number;
  vkey: string;
  kind: string;
  price: number;
  status: "pending" | "done" | "declined" | "cancelled" | "expired";
  created_at: number;
  expires_at: number;
  done_at: number | null;
}

export interface IpoOfferRow {
  id: number;
  mall_id: number;
  price: number;
  offered: number;
  status: "open" | "done" | "cancelled" | "failed" | "delisted";
  opened_at: number;
  closes_at: number;
  settled_at: number | null;
  sold: number;
  raised: number;
  fees: number;
  created_by: number;
}
export interface TobOfferRow {
  id: number;
  mall_id: number;
  bidder: number;
  kind: "friendly" | "hostile";
  price: number;
  ref_price: number;
  max_shares: number;
  min_shares: number;
  status: string;
  accepted: number;
  escrow: number;
  fees: number;
  extensions: number;
  pill_at: number;
  paid: number;
  bought: number;
  created_at: number;
  opens_at: number;
  closes_at: number;
  done_at: number | null;
}
export interface ResolutionRow {
  id: number;
  mall_id: number;
  kind: string;
  payload: string;
  proposer: number;
  created_at: number;
  closes_at: number;
  status: string;
  closed_at: number | null;
  note: string | null;
}
export interface BookOrderRow {
  id: number;
  mall_id: number;
  user_id: number;
  side: "buy" | "sell";
  price: number;
  shares: number;
  remaining: number;
  reserved: number;
  status: "open" | "filled" | "cancelled";
  created_at: number;
  /** 公司資金的單（掛單主體是這座商場）；null＝個人的單。user_id 是下單的管事的人 */
  owner_mall: number | null;
}
export interface IpoOrderRow {
  offer_id: number;
  user_id: number;
  shares: number;
  reserved: number;
  created_at: number;
}

export interface MediaDealRow {
  id: number;
  owner_mall: number;
  vkey: string;
  work_id: number;
  mall_id: number;
  status: "open" | "live" | "listing" | "done" | "declined" | "expired";
  created_at: number;
  expires_at: number;
  data: string;
}

export interface BrandEntryRow {
  id: number;
  owner_mall: number;
  vkey: string;
  brand: string;
  mall_id: number;
  status: "open" | "agreed" | "left" | "expired" | "ended";
  created_at: number;
  expires_at: number;
  done_at: number | null;
  data: string;
}

export interface GroupDealRow {
  id: number;
  type: "commission" | "joint";
  from_mall: number;
  to_mall: number;
  status: "pending" | "active" | "declined" | "cancelled" | "expired" | "done";
  created_at: number;
  expires_at: number;
  done_at: number | null;
  data: string;
}

export interface RailLineRow {
  line_id: string;
  mall_id: number;
  vkey: string;
  since: number;
}

export interface JvRow {
  id: number;
  op_mall: number;
  partner_mall: number;
  kind: string;
  share_pct: number;
  capital: number;
  status: "pending" | "active" | "ending" | "ended" | "declined" | "expired" | "cancelled";
  vkey: string | null;
  created_at: number;
  expires_at: number;
  started_at: number | null;
  ended_at: number | null;
  end_by: number | null;
  end_deadline: number | null;
}

export interface UserRow {
  id: number;
  username: string;
  display_name: string;
  pass_hash: string;
  role: UserRole;
}

export interface AuditRow {
  id: number;
  ts: number;
  actor_id: number | null;
  actor_name: string;
  action: string;
  target: string;
  detail: string;
  ip: string;
}

export interface MallRow {
  id: number;
  name: string;
  invite_code: string;
  seed: number;
  created_at: number;
}

export interface MembershipRow {
  mall_id: number;
  user_id: number;
  role: RoleId;
  is_owner: number;
}

/** 薄薄一層資料存取；所有 SQL 都集中在這裡。node:sqlite 是同步 API。 */
/** balance_daily 的一列（平衡分析用；day 是遊戲日序，自 1970-01-01 起算） */
export interface BalanceRow {
  mall_id: number;
  day: number;
  recorded_at: number;
  level: number;
  shops: number;
  members: number;
  funds: number | null;
  revenue: number;
  profit: number;
  purchases: number;
  fixed: number;
  groups: number;
  units: number;
  walkouts: number;
  lost_capacity: number;
  stockouts: number;
  price_walks: number;
  local_rep: number;
  tourist_heat: number;
  avg_sat: number | null;
  price_ratio: number | null;
  detail_json: string;
  /** 每日收支明細（JSON；舊資料是 "{}"）：rent／repairs／invest／facCost／facRev */
  extra_json?: string;
}

export interface KeibaBetRow {
  id: number;
  user_id: number;
  race_id: string;
  type: string;
  combo: string;
  stake: number;
  status: string;
  payout: number;
  placed_at: number;
}

export interface GovBidRow {
  quarter: number;
  good: string;
  bidder: string;
  mall_id: number;
  user_id: number;
  tier: string;
  amount: number;
  status: string;
  paid: number;
}

export interface KeibaHorseRow {
  id: number; name: string; born: number; sex: string; coat: number; base: string; sire: string; dam: string; damsire: string; trainer: string; style: string; ability: number; weight: number;
  runs: number; wins: number; seconds: number; thirds: number; last_day: number; last_weight: number;
}
export interface KeibaRunRow {
  race_id: string; no: number; horse_id: number; day: number; minute: number; venue: string; race_no: number; name: string; grade: string; distance: number; surface: string; going: number; runners: number;
  /** JSON：這場的出馬資料（含能力），編好就不再變 */
  entry: string;
  finish: number | null;
  time: number | null;
}

export interface BuiltStationRow {
  station: string;
  mode: "rail" | "lrt";
  hq_mall_id: number;
  ready_tick: number;
  developed: number;
}

export class Repo {
  constructor(readonly db: Db) {}

  // ── users
  createUser(username: string, displayName: string, passHash: string, now: number): number {
    const r = this.db
      .prepare("INSERT INTO users (username, username_lc, display_name, pass_hash, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(username, username.toLowerCase(), displayName, passHash, now);
    return Number(r.lastInsertRowid);
  }
  userByName(username: string): UserRow | undefined {
    return this.db.prepare("SELECT id, username, display_name, pass_hash, role FROM users WHERE username_lc = ?").get(username.toLowerCase()) as UserRow | undefined;
  }
  userById(id: number): UserRow | undefined {
    return this.db.prepare("SELECT id, username, display_name, pass_hash, role FROM users WHERE id = ?").get(id) as UserRow | undefined;
  }
  /** 建立 Overseer（世界管理者）帳號：keyHash 是登入金鑰的雜湊 */
  createOverseer(username: string, displayName: string, keyHash: string, now: number): number {
    const r = this.db
      .prepare("INSERT INTO users (username, username_lc, display_name, pass_hash, created_at, role) VALUES (?, ?, ?, ?, ?, 'overseer')")
      .run(username, username.toLowerCase(), displayName, keyHash, now);
    return Number(r.lastInsertRowid);
  }
  // ── 虛擬玩家（docs/virtual-players.md）：帳號是 role='virtual' 的 users；登入永遠失敗（密碼雜湊不是合法格式）
  createVirtualUser(username: string, displayName: string, now: number): number {
    const r = this.db
      .prepare("INSERT INTO users (username, username_lc, display_name, pass_hash, created_at, last_seen_at, role) VALUES (?, ?, ?, '!', ?, ?, 'virtual')")
      .run(username, username.toLowerCase(), displayName, now, now);
    return Number(r.lastInsertRowid);
  }
  /** 把一位虛擬玩家與他的商場「註冊時間」往前挪（回填歷史用） */
  backdate(userId: number, mallId: number, at: number): void {
    this.db.prepare("UPDATE users SET created_at = ? WHERE id = ?").run(at, userId);
    this.db.prepare("UPDATE malls SET created_at = ? WHERE id = ?").run(at, mallId);
    this.db.prepare("UPDATE mall_directory SET created_at = ? WHERE mall_id = ?").run(at, mallId);
    this.db.prepare("UPDATE memberships SET joined_at = ? WHERE mall_id = ? AND user_id = ?").run(at, mallId, userId);
  }
  setLastSeen(userId: number, at: number): void {
    this.db.prepare("UPDATE users SET last_seen_at = ? WHERE id = ?").run(at, userId);
  }
  insertVirtual(r: { userId: number; persona: unknown; nextAt: number; bornAt: number; source: string; legacyNpc?: string }): void {
    this.db
      .prepare("INSERT INTO virtual_players (user_id, persona_json, plan_json, next_at, state, born_at, source, legacy_npc) VALUES (?, ?, '{}', ?, 'active', ?, ?, ?)")
      .run(r.userId, JSON.stringify(r.persona), r.nextAt, r.bornAt, r.source, r.legacyNpc ?? null);
  }
  virtualRows(): { user_id: number; persona_json: string; plan_json: string; next_at: number; state: string; born_at: number; source: string; legacy_npc: string | null; display_name: string; last_seen_at: number }[] {
    return this.db
      .prepare("SELECT v.user_id, v.persona_json, v.plan_json, v.next_at, v.state, v.born_at, v.source, v.legacy_npc, u.display_name, u.last_seen_at FROM virtual_players v JOIN users u ON u.id = v.user_id ORDER BY v.user_id")
      .all() as never;
  }
  setVirtualState(userId: number, state: string): void {
    this.db.prepare("UPDATE virtual_players SET state = ? WHERE user_id = ?").run(state, userId);
  }
  setVirtualNext(userId: number, nextAt: number, plan?: unknown): void {
    if (plan === undefined) this.db.prepare("UPDATE virtual_players SET next_at = ? WHERE user_id = ?").run(nextAt, userId);
    else this.db.prepare("UPDATE virtual_players SET next_at = ?, plan_json = ? WHERE user_id = ?").run(nextAt, JSON.stringify(plan), userId);
  }
  setVirtualBorn(userId: number, bornAt: number): void {
    this.db.prepare("UPDATE virtual_players SET born_at = ? WHERE user_id = ?").run(bornAt, userId);
  }
  setVirtualPersona(userId: number, persona: unknown): void {
    this.db.prepare("UPDATE virtual_players SET persona_json = ? WHERE user_id = ?").run(JSON.stringify(persona), userId);
  }
  addVirtualAction(r: { ts: number; userId: number; mallId: number; action: string; detail: string }): void {
    this.db.prepare("INSERT INTO virtual_actions (ts, user_id, mall_id, action, detail) VALUES (?, ?, ?, ?, ?)").run(r.ts, r.userId, r.mallId, r.action, r.detail);
    this.db.prepare("DELETE FROM virtual_actions WHERE id < (SELECT MAX(id) FROM virtual_actions) - 5000").run();
  }
  virtualActions(limit: number, userId?: number): { id: number; ts: number; user_id: number; mall_id: number; action: string; detail: string }[] {
    return (userId === undefined
      ? this.db.prepare("SELECT * FROM virtual_actions ORDER BY id DESC LIMIT ?").all(limit)
      : this.db.prepare("SELECT * FROM virtual_actions WHERE user_id = ? ORDER BY id DESC LIMIT ?").all(userId, limit)) as never;
  }
  virtualActionCount(sinceMs: number, action?: string): number {
    const r = (action === undefined
      ? this.db.prepare("SELECT COUNT(*) AS n FROM virtual_actions WHERE ts >= ?").get(sinceMs)
      : this.db.prepare("SELECT COUNT(*) AS n FROM virtual_actions WHERE ts >= ? AND action = ?").get(sinceMs, action)) as { n: number };
    return r.n;
  }
  /** 這座商場（或集團本部）是不是虛擬玩家經營的（創辦人是 role='virtual'）；統計與平衡數據要排除 */
  isVirtualMall(mallId: number): boolean {
    return !!this.db.prepare("SELECT 1 AS x FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.mall_id = ? AND m.is_owner = 1 AND u.role = 'virtual' LIMIT 1").get(mallId);
  }
  virtualMallIds(userId: number): number[] {
    return (this.db.prepare("SELECT mall_id AS id FROM memberships WHERE user_id = ? ORDER BY mall_id").all(userId) as { id: number }[]).map((r) => r.id);
  }
  overseers(): UserRow[] {
    return this.db.prepare("SELECT id, username, display_name, pass_hash, role FROM users WHERE role = 'overseer' ORDER BY id").all() as unknown as UserRow[];
  }
  /** 已登入使用者的「最後上線」：每位使用者最多每分鐘寫一次 */
  touchSeen(userId: number, now: number): void {
    this.db.prepare("UPDATE users SET last_seen_at = ? WHERE id = ? AND last_seen_at < ?").run(now, userId, now - 60_000);
  }

  // ── sessions
  createSession(tokenHash: string, userId: number, expiresAt: number): void {
    this.db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").run(tokenHash, userId, expiresAt);
  }
  sessionUser(tokenHash: string, now: number): UserRow | undefined {
    return this.db
      .prepare(
        "SELECT u.id, u.username, u.display_name, u.pass_hash, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?",
      )
      .get(tokenHash, now) as UserRow | undefined;
  }
  deleteSession(tokenHash: string): void {
    this.db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
  }
  purgeExpiredSessions(now: number): void {
    this.db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now);
  }

  // ── malls
  createMall(name: string, inviteCode: string, seed: number, now: number): number {
    const r = this.db.prepare("INSERT INTO malls (name, invite_code, seed, created_at) VALUES (?, ?, ?, ?)").run(name, inviteCode, seed, now);
    return Number(r.lastInsertRowid);
  }
  /** 創辦人只在開店時寫一次，之後不改 */
  setFounder(mallId: number, userId: number): void {
    this.db.prepare("UPDATE malls SET founder_id = ? WHERE id = ? AND founder_id IS NULL").run(userId, mallId);
  }
  mallById(id: number): MallRow | undefined {
    return this.db.prepare("SELECT id, name, invite_code, seed, created_at FROM malls WHERE id = ?").get(id) as MallRow | undefined;
  }
  mallByCode(code: string): MallRow | undefined {
    return this.db.prepare("SELECT id, name, invite_code, seed, created_at FROM malls WHERE invite_code = ?").get(code) as MallRow | undefined;
  }
  // ── 商場位置（階段 7.5c）
  siteOf(mallId: number): { station: string; since: number } | null {
    return (this.db.prepare("SELECT station, since FROM mall_sites WHERE mall_id = ?").get(mallId) as { station: string; since: number } | undefined) ?? null;
  }
  /** 各站真人商場數（沙盒不算） */
  siteCounts(): Record<string, number> {
    const rows = this.db.prepare("SELECT s.station AS station, COUNT(*) AS n FROM mall_sites s JOIN malls m ON m.id = s.mall_id WHERE m.sandbox = 0 GROUP BY s.station").all() as { station: string; n: number }[];
    return Object.fromEntries(rows.map((r) => [r.station, r.n]));
  }
  /** 在交易內檢查容量後寫入；容量＝站名額，npcAt＝被 NPC 佔掉的名額。成功回傳 true */
  claimSite(mallId: number, station: string, since: number, capacity: number, npcAt: number): boolean {
    return this.tx(() => {
      const r = this.db.prepare("SELECT COUNT(*) AS n FROM mall_sites s JOIN malls m ON m.id = s.mall_id WHERE s.station = ? AND s.mall_id <> ? AND m.sandbox = 0").get(station, mallId) as { n: number };
      if (r.n + npcAt >= capacity) return false;
      this.db.prepare("INSERT INTO mall_sites (mall_id, station, since) VALUES (?, ?, ?) ON CONFLICT(mall_id) DO UPDATE SET station = excluded.station, since = excluded.since").run(mallId, station, since);
      return true;
    });
  }
  /** 還沒有位置的非沙盒商場（依 id） */
  /** 有位置紀錄的所有商場（含測試商場；功能關閉時清除用） */
  allSiteMallIds(): number[] {
    return (this.db.prepare("SELECT mall_id AS id FROM mall_sites").all() as { id: number }[]).map((r) => r.id);
  }
  clearSite(mallId: number): void {
    this.db.prepare("DELETE FROM mall_sites WHERE mall_id = ?").run(mallId);
  }
  mallsWithoutSite(): number[] {
    return (this.db.prepare("SELECT id FROM malls WHERE sandbox = 0 AND id NOT IN (SELECT mall_id FROM mall_sites) ORDER BY id").all() as { id: number }[]).map((r) => r.id);
  }
  allSites(): { mallId: number; station: string }[] {
    return (this.db.prepare("SELECT s.mall_id AS mallId, s.station AS station FROM mall_sites s JOIN malls m ON m.id = s.mall_id WHERE m.sandbox = 0").all() as { mallId: number; station: string }[]);
  }
  /** 集團本部 */
  setHq(mallId: number, groupId: number): void {
    this.db.prepare("UPDATE malls SET hq_group = ?, sandbox = 1 WHERE id = ?").run(groupId, mallId);
  }
  hqOfGroup(groupId: number): number | null {
    return (this.db.prepare("SELECT id FROM malls WHERE hq_group = ?").get(groupId) as { id: number } | undefined)?.id ?? null;
  }
  builtStations(): BuiltStationRow[] {
    return this.db.prepare("SELECT * FROM built_stations").all() as unknown as BuiltStationRow[];
  }
  builtStation(station: string): BuiltStationRow | undefined {
    return this.db.prepare("SELECT * FROM built_stations WHERE station = ?").get(station) as BuiltStationRow | undefined;
  }
  addBuiltStation(station: string, mode: "rail" | "lrt", hqMallId: number, readyTick: number): void {
    this.db.prepare("INSERT INTO built_stations (station, mode, hq_mall_id, ready_tick) VALUES (?, ?, ?, ?)").run(station, mode, hqMallId, readyTick);
  }
  developStation(station: string): void {
    this.db.prepare("UPDATE built_stations SET developed = 1 WHERE station = ?").run(station);
  }
  stationFeeMonth(mallId: number): number | undefined {
    return (this.db.prepare("SELECT month FROM station_fees WHERE mall_id = ?").get(mallId) as { month: number } | undefined)?.month;
  }
  setStationFeeMonth(mallId: number, month: number): void {
    this.db.prepare("INSERT INTO station_fees (mall_id, month) VALUES (?, ?) ON CONFLICT(mall_id) DO UPDATE SET month = excluded.month").run(mallId, month);
  }
  mallInGroup(groupId: number, mallId: number): boolean {
    return !!this.db.prepare("SELECT 1 FROM hgroup_malls WHERE group_id = ? AND mall_id = ? AND shares > 0").get(groupId, mallId);
  }
  groupOfHq(mallId: number): number | null {
    return (this.db.prepare("SELECT hq_group AS g FROM malls WHERE id = ?").get(mallId) as { g: number | null } | undefined)?.g ?? null;
  }

  /** 參加國家更新與競馬的：一般商場＋集團本部（本部在資料表上是 sandbox，但集團的稅和事業都在那裡） */
  playerStateIds(): number[] {
    return (this.db.prepare("SELECT id FROM malls WHERE sandbox = 0 OR hq_group IS NOT NULL ORDER BY id").all() as { id: number }[]).map((r) => r.id);
  }
  sandboxIds(): number[] {
    return (this.db.prepare("SELECT id FROM malls WHERE sandbox = 1 AND hq_group IS NULL ORDER BY id").all() as { id: number }[]).map((r) => r.id);
  }

  talentNewcomers(): { id: string; data: string; hidden: number }[] {
    return this.db.prepare("SELECT id, data, hidden FROM talent_newcomers ORDER BY created_at, id").all() as unknown as { id: string; data: string; hidden: number }[];
  }

  addTalentNewcomer(id: string, data: string, at: number): void {
    this.db.prepare("INSERT OR IGNORE INTO talent_newcomers (id, data, created_at) VALUES (?, ?, ?)").run(id, data, at);
  }

  hideTalentNewcomer(id: string): boolean {
    return Number(this.db.prepare("UPDATE talent_newcomers SET hidden = 1 WHERE id = ?").run(id).changes) > 0;
  }

  sportsNewcomers(): { id: string; data: string; hidden: number }[] {
    return this.db.prepare("SELECT id, data, hidden FROM sports_newcomers ORDER BY created_at, id").all() as { id: string; data: string; hidden: number }[];
  }

  addSportsNewcomer(id: string, data: string, at: number): void {
    this.db.prepare("INSERT OR IGNORE INTO sports_newcomers (id, data, created_at) VALUES (?, ?, ?)").run(id, data, at);
  }

  hideSportsNewcomer(id: string): boolean {
    return Number(this.db.prepare("UPDATE sports_newcomers SET hidden = 1 WHERE id = ?").run(id).changes) > 0;
  }

  sportsWorld(): string | null {
    return (this.db.prepare("SELECT data FROM sports_world WHERE id = 1").get() as { data: string } | undefined)?.data ?? null;
  }

  setSportsWorld(data: string): void {
    this.db.prepare("INSERT INTO sports_world (id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data").run(data);
  }

  addTalentListing(fromMall: number, vkey: string, fromName: string, why: string, data: string, at: number): void {
    this.db.prepare("INSERT INTO talent_market (from_mall, vkey, from_name, why, data, status, created_at) VALUES (?, ?, ?, ?, ?, 'open', ?)").run(fromMall, vkey, fromName, why, data, at);
  }
  openTalentListings(): { id: number; from_mall: number; vkey: string; from_name: string; data: string }[] {
    return this.db.prepare("SELECT id, from_mall, vkey, from_name, data FROM talent_market WHERE status = 'open' ORDER BY id LIMIT 20").all() as unknown as { id: number; from_mall: number; vkey: string; from_name: string; data: string }[];
  }
  closeTalentListing(id: number): void {
    this.db.prepare("UPDATE talent_market SET status = 'done' WHERE id = ?").run(id);
  }

  allMallIds(): number[] {
    return (this.db.prepare("SELECT id FROM malls").all() as { id: number }[]).map((r) => r.id);
  }
  setInviteCode(mallId: number, code: string): void {
    this.db.prepare("UPDATE malls SET invite_code = ? WHERE id = ?").run(code, mallId);
  }

  // ── memberships
  addMember(mallId: number, userId: number, role: RoleId, isOwner: boolean, now: number): void {
    this.db
      .prepare("INSERT INTO memberships (mall_id, user_id, role, is_owner, joined_at) VALUES (?, ?, ?, ?, ?)")
      .run(mallId, userId, role, isOwner ? 1 : 0, now);
  }
  member(mallId: number, userId: number): MembershipRow | undefined {
    return this.db
      .prepare("SELECT mall_id, user_id, role, is_owner FROM memberships WHERE mall_id = ? AND user_id = ?")
      .get(mallId, userId) as MembershipRow | undefined;
  }
  memberCount(mallId: number): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM memberships WHERE mall_id = ?").get(mallId) as { n: number }).n;
  }
  setRole(mallId: number, userId: number, role: RoleId): void {
    this.db.prepare("UPDATE memberships SET role = ? WHERE mall_id = ? AND user_id = ?").run(role, mallId, userId);
  }
  members(mallId: number): MemberInfo[] {
    const rows = this.db
      .prepare(
        `SELECT m.user_id, u.display_name, m.role, m.is_owner, m.user_id = ma.founder_id AS founder, m.joined_at, m.last_active_at, COALESCE(h.shares, 0) * 2 > (ma.total_shares - ma.treasury_shares) AS ctrl, (e.user_id IS NOT NULL) AS exec
         FROM memberships m JOIN users u ON u.id = m.user_id JOIN malls ma ON ma.id = m.mall_id
         LEFT JOIN holdings h ON h.mall_id = m.mall_id AND h.user_id = m.user_id
         LEFT JOIN mall_exec e ON e.mall_id = m.mall_id AND e.user_id = m.user_id
         WHERE m.mall_id = ? ORDER BY m.joined_at, m.user_id`,
      )
      .all(mallId) as { user_id: number; display_name: string; role: RoleId; is_owner: number; founder: number | null; joined_at: number; last_active_at: number; ctrl: number; exec: number }[];
    return rows.map((r) => ({
      userId: r.user_id,
      displayName: r.display_name,
      role: r.role,
      isOwner: r.is_owner === 1,
      isFounder: r.founder === 1,
      isController: r.ctrl === 1,
      isExec: r.exec === 1,
      joinedAt: r.joined_at,
      lastActiveAt: r.last_active_at,
    }));
  }
  /** 這位成員剛剛在這座商場（只往後記，不會倒退） */
  touchMember(mallId: number, userId: number, now: number): void {
    this.db.prepare("UPDATE memberships SET last_active_at = ? WHERE mall_id = ? AND user_id = ? AND last_active_at < ?").run(now, mallId, userId, now);
  }
  /** 玩家下了會改變商場的指令：同一個遊戲日只算一次（點再多次也只 +1） */
  recordActiveDay(mallId: number, userId: number, day: number): void {
    this.db
      .prepare("UPDATE memberships SET active_days = active_days + 1, last_active_day = ? WHERE mall_id = ? AND user_id = ? AND last_active_day < ?")
      .run(day, mallId, userId, day);
  }
  /** 把所有現有成員視為達標（測試與管理用；正式環境只有 migration 那一次） */
  /** 虛擬玩家由伺服器控制、不計平衡數據（沒有 balance_daily 營收），股權防濫用門檻直接視為已擔保 */
  vouchUser(userId: number): void {
    this.db.prepare("UPDATE memberships SET vouched = 1 WHERE user_id = ? AND vouched = 0").run(userId);
  }
  vouchAllMembers(): void {
    this.db.prepare("UPDATE memberships SET vouched = 1").run();
  }
  /** 股權變現門檻用：帳號年齡＋所有成員身分中最好的一座（活躍遊戲日、加入後的商場營業額）。有任何一座達標就算達標 */
  equityStanding(userId: number, thresholds: { days: number; revenue: number }): EquityStanding {
    const u = this.db.prepare("SELECT created_at FROM users WHERE id = ?").get(userId) as { created_at: number } | undefined;
    const rows = this.db
      .prepare(
        `SELECT m.active_days, m.vouched,
           COALESCE((SELECT SUM(b.revenue) FROM balance_daily b WHERE b.mall_id = m.mall_id AND b.recorded_at >= m.joined_at), 0) AS rev
         FROM memberships m WHERE m.user_id = ?`,
      )
      .all(userId) as { active_days: number; vouched: number; rev: number }[];
    let best = { activeDays: 0, mallRevenue: 0 };
    let vouched = false;
    for (const r of rows) {
      if (r.vouched === 1) vouched = true;
      const ok = r.active_days >= thresholds.days && r.rev >= thresholds.revenue;
      const bestOk = best.activeDays >= thresholds.days && best.mallRevenue >= thresholds.revenue;
      if ((ok && !bestOk) || (ok === bestOk && r.active_days + r.rev / 1e6 > best.activeDays + best.mallRevenue / 1e6)) {
        best = { activeDays: r.active_days, mallRevenue: r.rev };
      }
    }
    return { accountCreatedAt: u?.created_at ?? 0, activeDays: best.activeDays, mallRevenue: best.mallRevenue, vouched };
  }
  mallsOfUser(userId: number): { id: number; name: string; role: RoleId; is_owner: number; founder: number | null }[] {
    return this.db
      .prepare("SELECT ma.id, ma.name, m.role, m.is_owner, m.user_id = ma.founder_id AS founder FROM memberships m JOIN malls ma ON ma.id = m.mall_id WHERE m.user_id = ? AND ma.hq_group IS NULL ORDER BY m.joined_at")
      .all(userId) as { id: number; name: string; role: RoleId; is_owner: number; founder: number | null }[];
  }

  // ── mall state
  saveState(mallId: number, tick: number, json: string, now: number): void {
    this.db
      .prepare(
        "INSERT INTO mall_state (mall_id, tick, state_json, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(mall_id) DO UPDATE SET tick = excluded.tick, state_json = excluded.state_json, updated_at = excluded.updated_at",
      )
      .run(mallId, tick, json, now);
  }
  loadState(mallId: number): string | undefined {
    const r = this.db.prepare("SELECT state_json FROM mall_state WHERE mall_id = ?").get(mallId) as { state_json: string } | undefined;
    return r?.state_json;
  }

  // ── push subscriptions
  addPushSub(userId: number, endpoint: string, p256dh: string, auth: string, now: number): void {
    this.db
      .prepare(
        "INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth",
      )
      .run(userId, endpoint, p256dh, auth, now);
  }
  removePushSub(endpoint: string, userId?: number): void {
    if (userId === undefined) this.db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").run(endpoint);
    else this.db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?").run(endpoint, userId);
  }
  pushSubsForMall(mallId: number): { userId: number; endpoint: string; p256dh: string; auth: string }[] {
    return (
      this.db
        .prepare(
          "SELECT p.user_id AS userId, p.endpoint, p.p256dh, p.auth FROM push_subscriptions p JOIN memberships m ON m.user_id = p.user_id WHERE m.mall_id = ?",
        )
        .all(mallId) as { userId: number; endpoint: string; p256dh: string; auth: string }[]
    );
  }
  pushSubsForUser(userId: number): { endpoint: string; p256dh: string; auth: string }[] {
    return this.db.prepare("SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?").all(userId) as { endpoint: string; p256dh: string; auth: string }[];
  }

  // ── 通知設定（沒有資料列＝預設全關）
  notifyPrefs(userId: number, mallId: number): NotifyPrefs {
    const r = this.db.prepare("SELECT prefs FROM notify_prefs_mall WHERE user_id = ? AND mall_id = ?").get(userId, mallId) as { prefs: string } | undefined;
    if (!r) return { cats: {} };
    try {
      return normalizeNotifyPrefs(JSON.parse(r.prefs));
    } catch {
      return { cats: {} };
    }
  }
  setNotifyPrefs(userId: number, mallId: number, prefs: NotifyPrefs, now: number): void {
    this.db
      .prepare("INSERT INTO notify_prefs_mall (user_id, mall_id, prefs, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, mall_id) DO UPDATE SET prefs = excluded.prefs, updated_at = excluded.updated_at")
      .run(userId, mallId, JSON.stringify(normalizeNotifyPrefs(prefs)), now);
  }

  // ── activity feed
  addActivity(mallId: number, ts: number, actor: string, text: string): ActivityEntry {
    const r = this.db.prepare("INSERT INTO activity (mall_id, ts, actor, text) VALUES (?, ?, ?, ?)").run(mallId, ts, actor, text);
    // 只保留最近 500 筆
    this.db.prepare("DELETE FROM activity WHERE mall_id = ? AND id <= ?").run(mallId, Number(r.lastInsertRowid) - 500);
    return { id: Number(r.lastInsertRowid), ts, actor, text };
  }
  activity(mallId: number, limit: number): ActivityEntry[] {
    return this.db
      .prepare("SELECT id, ts, actor, text FROM activity WHERE mall_id = ? ORDER BY id DESC LIMIT ?")
      .all(mallId, limit) as unknown as ActivityEntry[];
  }

  // ── meta
  getMeta(key: string): string | null {
    const r = this.db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as { value: string } | undefined;
    return r?.value ?? null;
  }
  setMeta(key: string, value: string): void {
    this.db.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
  }

  // ── LLM 用量帳本
  addLedger(e: { ts: number; purpose: string; model: string; promptTokens: number; completionTokens: number; costUsd: number; ok: boolean; note?: string }): void {
    this.db
      .prepare("INSERT INTO llm_ledger (ts, purpose, model, prompt_tokens, completion_tokens, cost_usd, ok, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(e.ts, e.purpose, e.model, e.promptTokens, e.completionTokens, e.costUsd, e.ok ? 1 : 0, e.note ?? null);
  }
  /** except：不算進去的用途前綴 */
  ledgerSpent(fromMs: number, toMs: number, except = ""): number {
    const r = this.db.prepare("SELECT COALESCE(SUM(cost_usd), 0) AS s FROM llm_ledger WHERE ts >= ? AND ts < ? AND (? = '' OR purpose NOT LIKE ? || '%')").get(fromMs, toMs, except, except) as { s: number };
    return r.s;
  }
  ledgerCalls(fromMs: number, toMs: number): number {
    const r = this.db.prepare("SELECT COUNT(*) AS n FROM llm_ledger WHERE ts >= ? AND ts < ? AND purpose NOT LIKE 'social%' AND purpose NOT LIKE 'art%'").get(fromMs, toMs) as { n: number };
    return r.n;
  }
  ledgerRecent(limit: number): { ts: number; purpose: string; model: string; cost_usd: number; ok: number; note: string | null }[] {
    return this.db.prepare("SELECT ts, purpose, model, cost_usd, ok, note FROM llm_ledger ORDER BY id DESC LIMIT ?").all(limit) as never;
  }

  // ── 內容池
  /** 回傳 false 代表內容已存在（以雜湊去重） */
  addContent(kind: string, status: string, hash: string, payload: unknown, model: string | null, now: number): boolean {
    const r = this.db
      .prepare("INSERT OR IGNORE INTO content_pool (kind, status, hash, payload, model, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(kind, status, hash, JSON.stringify(payload), model, now);
    return Number(r.changes) > 0;
  }
  contentList(kind: string | null, status: string | null, limit = 200): { id: number; kind: string; status: string; payload: unknown; model: string | null; created_at: number }[] {
    const rows = this.db
      .prepare("SELECT id, kind, status, payload, model, created_at FROM content_pool WHERE (? IS NULL OR kind = ?) AND (? IS NULL OR status = ?) ORDER BY id DESC LIMIT ?")
      .all(kind, kind, status, status, limit) as { id: number; kind: string; status: string; payload: string; model: string | null; created_at: number }[];
    return rows.map((r) => ({ ...r, payload: JSON.parse(r.payload) as unknown }));
  }
  contentCount(kind: string, status: string): number {
    const r = this.db.prepare("SELECT COUNT(*) AS n FROM content_pool WHERE kind = ? AND status = ?").get(kind, status) as { n: number };
    return r.n;
  }
  setContentStatus(id: number, status: string): boolean {
    return Number(this.db.prepare("UPDATE content_pool SET status = ? WHERE id = ?").run(status, id).changes) > 0;
  }

  // ── 帳號與商場管理
  setDisplayName(userId: number, name: string): void {
    this.db.prepare("UPDATE users SET display_name = ? WHERE id = ?").run(name, userId);
  }
  setPassHash(userId: number, hash: string): void {
    this.db.prepare("UPDATE users SET pass_hash = ? WHERE id = ?").run(hash, userId);
  }
  /** 刪除這位使用者的登入 session；exceptHash 是目前這個（改密碼後保留，其他裝置全部登出） */
  deleteSessionsOfUser(userId: number, exceptHash?: string): void {
    if (exceptHash) this.db.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?").run(userId, exceptHash);
    else this.db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
  }
  deleteUser(userId: number): void {
    this.db.prepare("DELETE FROM users WHERE id = ?").run(userId);
  }
  /** 把成員移出商場；給了 now 就留下離開紀錄（關係企業的判斷會把剛離開的人也算進去） */
  // ───────── 商場內授權（member_perms）與待核准（approvals） ─────────
  memberPerm(mallId: number, userId: number): (MemberPerm & { spentDay: number; opsSpent: number; finSpent: number }) | undefined {
    const r = this.db.prepare("SELECT * FROM member_perms WHERE mall_id = ? AND user_id = ?").get(mallId, userId) as
      | { user_id: number; ops: PermLevel; fin: PermLevel; ops_limit: number; fin_limit: number; spent_day: number; ops_spent: number; fin_spent: number }
      | undefined;
    return r && { userId: r.user_id, ops: r.ops, fin: r.fin, opsLimit: r.ops_limit, finLimit: r.fin_limit, spentDay: r.spent_day, opsSpent: r.ops_spent, finSpent: r.fin_spent };
  }
  memberPerms(mallId: number): MemberPerm[] {
    const rows = this.db.prepare("SELECT user_id, ops, fin, ops_limit, fin_limit FROM member_perms WHERE mall_id = ?").all(mallId) as { user_id: number; ops: PermLevel; fin: PermLevel; ops_limit: number; fin_limit: number }[];
    return rows.map((r) => ({ userId: r.user_id, ops: r.ops, fin: r.fin, opsLimit: r.ops_limit, finLimit: r.fin_limit }));
  }
  setMemberPerm(mallId: number, p: MemberPerm, now: number): void {
    this.db
      .prepare(
        `INSERT INTO member_perms (mall_id, user_id, ops, fin, ops_limit, fin_limit, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (mall_id, user_id) DO UPDATE SET ops = excluded.ops, fin = excluded.fin, ops_limit = excluded.ops_limit, fin_limit = excluded.fin_limit, updated_at = excluded.updated_at`,
      )
      .run(mallId, p.userId, p.ops, p.fin, p.opsLimit, p.finLimit, now);
  }
  /** 取消授權（回到維持現狀）；這個人待核准的指令一併作廢 */
  clearMemberPerm(mallId: number, userId: number, now: number): void {
    this.db.prepare("DELETE FROM member_perms WHERE mall_id = ? AND user_id = ?").run(mallId, userId);
    this.db.prepare("UPDATE approvals SET status = 'expired', decided_at = ?, note = '授權已變更，作廢' WHERE mall_id = ? AND user_id = ? AND status = 'pending'").run(now, mallId, userId);
  }
  /** 累計今天已花的額度（跨天歸零） */
  addPermSpend(mallId: number, userId: number, domain: PermDomain, day: number, amount: number): void {
    const col = domain === "ops" ? "ops_spent" : "fin_spent";
    this.db.prepare("UPDATE member_perms SET ops_spent = 0, fin_spent = 0, spent_day = ? WHERE mall_id = ? AND user_id = ? AND spent_day != ?").run(day, mallId, userId, day);
    this.db.prepare(`UPDATE member_perms SET ${col} = ${col} + ? WHERE mall_id = ? AND user_id = ?`).run(amount, mallId, userId);
  }
  addApproval(a: { mallId: number; userId: number; domain: PermDomain; label: string; cmdJson: string; cost: number; now: number }): number {
    const r = this.db.prepare("INSERT INTO approvals (mall_id, user_id, domain, label, cmd_json, cost, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(a.mallId, a.userId, a.domain, a.label, a.cmdJson, a.cost, a.now);
    return Number(r.lastInsertRowid);
  }
  approval(id: number): { id: number; mall_id: number; user_id: number; domain: PermDomain; label: string; cmd_json: string; cost: number; created_at: number; status: string } | undefined {
    return this.db.prepare("SELECT id, mall_id, user_id, domain, label, cmd_json, cost, created_at, status FROM approvals WHERE id = ?").get(id) as never;
  }
  approvals(mallId: number, limit: number, userId?: number): { id: number; user_id: number; domain: PermDomain; label: string; cost: number; created_at: number; status: string; note: string | null }[] {
    const where = userId === undefined ? "mall_id = ?" : "mall_id = ? AND user_id = ?";
    const args = userId === undefined ? [mallId, limit] : [mallId, userId, limit];
    return this.db.prepare(`SELECT id, user_id, domain, label, cost, created_at, status, note FROM approvals WHERE ${where} ORDER BY (status = 'pending') DESC, id DESC LIMIT ?`).all(...args) as never;
  }
  decideApproval(id: number, status: "approved" | "rejected" | "expired" | "failed", by: number | null, now: number, note?: string): void {
    this.db.prepare("UPDATE approvals SET status = ?, decided_by = ?, decided_at = ?, note = ? WHERE id = ?").run(status, by, now, note ?? null, id);
  }
  expireApprovals(mallId: number, before: number): void {
    this.db.prepare("UPDATE approvals SET status = 'expired', decided_at = ?, note = '逾期沒人處理' WHERE mall_id = ? AND status = 'pending' AND created_at < ?").run(before, mallId, before);
  }
  removeMember(mallId: number, userId: number, now?: number): void {
    const had = this.member(mallId, userId);
    this.db.prepare("DELETE FROM memberships WHERE mall_id = ? AND user_id = ?").run(mallId, userId);
    this.clearMemberPerm(mallId, userId, now ?? 0); // 離開或被請出：授權立刻失效，待核准的也作廢
    if (had && now !== undefined) this.db.prepare("INSERT INTO membership_trail (mall_id, user_id, left_at) VALUES (?, ?, ?)").run(mallId, userId, now);
  }
  /**
   * 兩座商場是不是關係企業：有同一位玩家是現任成員，或在 since 之後離開過。
   * 不分角色（一般成員也算），因為任何成員都能對商場下指令。
   */
  areRelated(a: number, b: number, since: number): boolean {
    if (a === b) return true;
    const r = this.db
      .prepare(
        `WITH link AS (
           SELECT mall_id, user_id FROM memberships
           UNION SELECT mall_id, user_id FROM membership_trail WHERE left_at > ?
           UNION SELECT h.mall_id, h.user_id FROM holdings h JOIN malls ma ON ma.id = h.mall_id WHERE h.shares * 5 >= (ma.total_shares - ma.treasury_shares)
         )
         SELECT 1 AS hit FROM link x JOIN link y ON x.user_id = y.user_id WHERE x.mall_id = ? AND y.mall_id = ? LIMIT 1`,
      )
      .get(since, a, b);
    return r !== undefined;
  }
  /** 這座商場的所有關係企業（不含自己） */
  relatedMalls(mallId: number, since: number): number[] {
    const rows = this.db
      .prepare(
        `WITH link AS (
           SELECT mall_id, user_id FROM memberships
           UNION SELECT mall_id, user_id FROM membership_trail WHERE left_at > ?
           UNION SELECT h.mall_id, h.user_id FROM holdings h JOIN malls ma ON ma.id = h.mall_id WHERE h.shares * 5 >= (ma.total_shares - ma.treasury_shares)
         )
         SELECT DISTINCT y.mall_id AS id FROM link x JOIN link y ON x.user_id = y.user_id WHERE x.mall_id = ? AND y.mall_id <> ? ORDER BY y.mall_id`,
      )
      .all(since, mallId, mallId) as { id: number }[];
    return rows.map((r) => r.id);
  }

  // ── 股權
  /** 這座商場所有股東（含已離開、不是成員的），持股多的在前 */
  holdingsOfMall(mallId: number): { userId: number; displayName: string; shares: number; isMember: boolean }[] {
    const rows = this.db
      .prepare(
        `SELECT h.user_id, u.display_name, h.shares,
                EXISTS (SELECT 1 FROM memberships m WHERE m.mall_id = h.mall_id AND m.user_id = h.user_id) AS is_member
         FROM holdings h JOIN users u ON u.id = h.user_id WHERE h.mall_id = ? ORDER BY h.shares DESC, h.user_id`,
      )
      .all(mallId) as { user_id: number; display_name: string; shares: number; is_member: number }[];
    return rows.map((r) => ({ userId: r.user_id, displayName: r.display_name, shares: r.shares, isMember: r.is_member === 1 }));
  }
  /** 一位玩家的所有持股 */
  holdingsOfUser(userId: number): { mallId: number; mallName: string; shares: number; isMember: boolean }[] {
    const rows = this.db
      .prepare(
        `SELECT h.mall_id, ma.name, h.shares,
                EXISTS (SELECT 1 FROM memberships m WHERE m.mall_id = h.mall_id AND m.user_id = h.user_id) AS is_member
         FROM holdings h JOIN malls ma ON ma.id = h.mall_id WHERE h.user_id = ? ORDER BY h.shares DESC, h.mall_id`,
      )
      .all(userId) as { mall_id: number; name: string; shares: number; is_member: number }[];
    return rows.map((r) => ({ mallId: r.mall_id, mallName: r.name, shares: r.shares, isMember: r.is_member === 1 }));
  }
  sharesOf(mallId: number, userId: number): number {
    const r = this.db.prepare("SELECT shares FROM holdings WHERE mall_id = ? AND user_id = ?").get(mallId, userId) as { shares: number } | undefined;
    return r?.shares ?? 0;
  }
  /** 直接設定持股（0 股就刪掉這一列）；總數由呼叫端（MallService）維持 */
  setShares(mallId: number, userId: number, shares: number): void {
    if (shares <= 0) {
      this.db.prepare("DELETE FROM holdings WHERE mall_id = ? AND user_id = ?").run(mallId, userId);
      return;
    }
    this.db
      .prepare("INSERT INTO holdings (mall_id, user_id, shares) VALUES (?, ?, ?) ON CONFLICT(mall_id, user_id) DO UPDATE SET shares = excluded.shares")
      .run(mallId, userId, shares);
  }
  /** 這座商場的股份全部歸到一個人（建立商場、測試商場換擁有者用）；庫藏股與出價一併清掉 */
  setAllShares(mallId: number, userId: number, total: number = INITIAL_SHARES): void {
    this.db.prepare("DELETE FROM holdings WHERE mall_id = ?").run(mallId);
    this.db.prepare("DELETE FROM share_offers WHERE mall_id = ?").run(mallId);
    this.db.prepare("DELETE FROM capital_requests WHERE mall_id = ?").run(mallId);
    this.db.prepare("UPDATE malls SET treasury_shares = 0, total_shares = ? WHERE id = ?").run(total, mallId);
    this.setShares(mallId, userId, total);
  }
  totalSharesOf(mallId: number): number {
    return (this.db.prepare("SELECT total_shares AS n FROM malls WHERE id = ?").get(mallId) as { n: number } | undefined)?.n ?? INITIAL_SHARES;
  }
  setTotalShares(mallId: number, total: number): void {
    this.db.prepare("UPDATE malls SET total_shares = ? WHERE id = ?").run(total, mallId);
  }

  /** 這個人離開（或被請出）時，他在這座商場的出價與注資申請一併作廢 */
  dropPendingOf(mallId: number, userId: number): void {
    this.db.prepare("DELETE FROM share_offers WHERE mall_id = ? AND (from_id = ? OR to_id = ?)").run(mallId, userId, userId);
    this.db.prepare("DELETE FROM capital_requests WHERE mall_id = ? AND user_id = ?").run(mallId, userId);
  }

  // ── 開商場：每位玩家只有第一座商場是免費的起始資金，之後要自己出資
  foundedCount(userId: number): number {
    return (this.db.prepare("SELECT founded_count AS n FROM users WHERE id = ?").get(userId) as { n: number } | undefined)?.n ?? 0;
  }
  bumpFounded(userId: number): void {
    this.db.prepare("UPDATE users SET founded_count = founded_count + 1 WHERE id = ?").run(userId);
  }

  mallsFounded(userId: number): number {
    return (this.db.prepare("SELECT malls_founded AS n FROM users WHERE id = ?").get(userId) as { n: number } | undefined)?.n ?? 0;
  }
  bumpMallsFounded(userId: number): void {
    this.db.prepare("UPDATE users SET malls_founded = malls_founded + 1 WHERE id = ?").run(userId);
  }

  // ── 注資申請（一人在一座商場同時只有一份）
  setCapitalRequest(mallId: number, userId: number, amount: number, expiresAt: number): number {
    this.db.prepare("DELETE FROM capital_requests WHERE mall_id = ? AND user_id = ?").run(mallId, userId);
    const r = this.db.prepare("INSERT INTO capital_requests (mall_id, user_id, amount, expires_at) VALUES (?, ?, ?, ?)").run(mallId, userId, amount, expiresAt);
    return Number(r.lastInsertRowid);
  }
  capitalRequestById(id: number): { id: number; mall_id: number; user_id: number; amount: number; expires_at: number } | undefined {
    return this.db.prepare("SELECT * FROM capital_requests WHERE id = ?").get(id) as never;
  }
  /** 這座商場待處理的注資申請（過期的順手清掉） */
  capitalRequests(mallId: number, now: number): { id: number; user_id: number; user_name: string; amount: number; expires_at: number }[] {
    this.db.prepare("DELETE FROM capital_requests WHERE expires_at <= ?").run(now);
    return this.db
      .prepare("SELECT c.id, c.user_id, u.display_name AS user_name, c.amount, c.expires_at FROM capital_requests c JOIN users u ON u.id = c.user_id WHERE c.mall_id = ? ORDER BY c.id")
      .all(mallId) as never;
  }
  deleteCapitalRequest(id: number): void {
    this.db.prepare("DELETE FROM capital_requests WHERE id = ?").run(id);
  }
  treasuryOf(mallId: number): number {
    return (this.db.prepare("SELECT treasury_shares AS n FROM malls WHERE id = ?").get(mallId) as { n: number } | undefined)?.n ?? 0;
  }
  setTreasury(mallId: number, shares: number): void {
    this.db.prepare("UPDATE malls SET treasury_shares = ? WHERE id = ?").run(shares, mallId);
  }
  lastDividendAt(mallId: number): number {
    return (this.db.prepare("SELECT last_dividend_at AS t FROM malls WHERE id = ?").get(mallId) as { t: number } | undefined)?.t ?? 0;
  }
  setLastDividendAt(mallId: number, at: number): void {
    this.db.prepare("UPDATE malls SET last_dividend_at = ? WHERE id = ?").run(at, mallId);
  }

  // ── 玩家商場 IPO（一級市場）
  ipoOfferById(id: number): IpoOfferRow | undefined {
    return this.db.prepare("SELECT * FROM ipo_offers WHERE id = ?").get(id) as IpoOfferRow | undefined;
  }
  ipoOffers(where: "open" | "all", mallId?: number): IpoOfferRow[] {
    const cond = [where === "open" ? "status = 'open'" : "1=1", mallId === undefined ? "1=1" : `mall_id = ${Math.floor(mallId)}`].join(" AND ");
    return this.db.prepare(`SELECT * FROM ipo_offers WHERE ${cond} ORDER BY id DESC LIMIT 200`).all() as unknown as IpoOfferRow[];
  }
  addIpoOffer(o: { mallId: number; price: number; offered: number; openedAt: number; closesAt: number; createdBy: number }): number {
    const r = this.db
      .prepare("INSERT INTO ipo_offers (mall_id, price, offered, status, opened_at, closes_at, created_by) VALUES (?, ?, ?, 'open', ?, ?, ?)")
      .run(o.mallId, o.price, o.offered, o.openedAt, o.closesAt, o.createdBy);
    return Number(r.lastInsertRowid);
  }
  finishIpoOffer(id: number, status: "done" | "cancelled" | "failed", at: number, sold = 0, raised = 0, fees = 0): void {
    this.db.prepare("UPDATE ipo_offers SET status = ?, settled_at = ?, sold = ?, raised = ?, fees = ? WHERE id = ?").run(status, at, sold, raised, fees, id);
  }
  ipoOrdersOf(offerId: number): IpoOrderRow[] {
    return this.db.prepare("SELECT * FROM ipo_orders WHERE offer_id = ? ORDER BY user_id").all(offerId) as unknown as IpoOrderRow[];
  }
  reitAsks(mallId: number): { id: number; mall_id: number; seller: number; units: number; price: number; created_at: number }[] {
    return this.db.prepare("SELECT * FROM reit_asks WHERE mall_id = ? AND units > 0 ORDER BY price, id").all(mallId) as unknown as { id: number; mall_id: number; seller: number; units: number; price: number; created_at: number }[];
  }
  reitAskById(id: number): { id: number; mall_id: number; seller: number; units: number; price: number } | undefined {
    return this.db.prepare("SELECT * FROM reit_asks WHERE id = ?").get(id) as unknown as { id: number; mall_id: number; seller: number; units: number; price: number } | undefined;
  }
  addReitAsk(mallId: number, seller: number, units: number, price: number, at: number): number {
    return Number(this.db.prepare("INSERT INTO reit_asks (mall_id, seller, units, price, created_at) VALUES (?, ?, ?, ?, ?)").run(mallId, seller, units, price, at).lastInsertRowid);
  }
  setReitAsk(id: number, units: number): void {
    if (units <= 0) this.db.prepare("DELETE FROM reit_asks WHERE id = ?").run(id);
    else this.db.prepare("UPDATE reit_asks SET units = ? WHERE id = ?").run(units, id);
  }
  deleteReitAsksOfMall(mallId: number): void {
    this.db.prepare("DELETE FROM reit_asks WHERE mall_id = ?").run(mallId);
  }
  reitOfferingMalls(): number[] {
    return (this.db.prepare("SELECT mall_id FROM reit_offers").all() as unknown as { mall_id: number }[]).map((r) => r.mall_id);
  }
  touchReitOffering(mallId: number, on: boolean): void {
    if (on) this.db.prepare("INSERT OR IGNORE INTO reit_offers (mall_id) VALUES (?)").run(mallId);
    else this.db.prepare("DELETE FROM reit_offers WHERE mall_id = ?").run(mallId);
  }
  reitUnitsOf(mallId: number, userId: number): number {
    const r = this.db.prepare("SELECT units FROM reit_units WHERE mall_id = ? AND user_id = ?").get(mallId, userId) as { units: number } | undefined;
    return r?.units ?? 0;
  }
  reitHolders(mallId: number): { userId: number; units: number }[] {
    return (this.db.prepare("SELECT user_id, units FROM reit_units WHERE mall_id = ? AND units > 0 ORDER BY user_id").all(mallId) as unknown as { user_id: number; units: number }[]).map((r) => ({ userId: r.user_id, units: r.units }));
  }
  reitMalls(): number[] {
    return (this.db.prepare("SELECT DISTINCT mall_id FROM reit_units WHERE units > 0").all() as unknown as { mall_id: number }[]).map((r) => r.mall_id);
  }
  setReitUnits(mallId: number, userId: number, units: number): void {
    if (units <= 0) this.db.prepare("DELETE FROM reit_units WHERE mall_id = ? AND user_id = ?").run(mallId, userId);
    else this.db.prepare("INSERT INTO reit_units (mall_id, user_id, units) VALUES (?, ?, ?) ON CONFLICT(mall_id, user_id) DO UPDATE SET units = excluded.units").run(mallId, userId, units);
  }
  reitUnitsOfUser(userId: number): { mallId: number; units: number }[] {
    return (this.db.prepare("SELECT mall_id, units FROM reit_units WHERE user_id = ? AND units > 0").all(userId) as unknown as { mall_id: number; units: number }[]).map((r) => ({ mallId: r.mall_id, units: r.units }));
  }
  ipoOrder(offerId: number, userId: number): IpoOrderRow | undefined {
    return this.db.prepare("SELECT * FROM ipo_orders WHERE offer_id = ? AND user_id = ?").get(offerId, userId) as IpoOrderRow | undefined;
  }
  setIpoOrder(offerId: number, userId: number, shares: number, reserved: number, at: number): void {
    this.db
      .prepare("INSERT INTO ipo_orders (offer_id, user_id, shares, reserved, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(offer_id, user_id) DO UPDATE SET shares = excluded.shares, reserved = excluded.reserved, created_at = excluded.created_at")
      .run(offerId, userId, shares, reserved, at);
  }
  deleteIpoOrder(offerId: number, userId: number): void {
    this.db.prepare("DELETE FROM ipo_orders WHERE offer_id = ? AND user_id = ?").run(offerId, userId);
  }
  lastIpoAt(mallId: number): number {
    return (this.db.prepare("SELECT COALESCE(MAX(opened_at), 0) AS t FROM ipo_offers WHERE mall_id = ? AND status IN ('open','done')").get(mallId) as { t: number }).t;
  }
  /** 還在認購中的預扣金額合計（守恆測試與管理室對帳用） */
  ipoReservedTotal(): number {
    return (this.db.prepare("SELECT COALESCE(SUM(o.reserved), 0) AS n FROM ipo_orders o JOIN ipo_offers f ON f.id = o.offer_id WHERE f.status = 'open'").get() as { n: number }).n;
  }
  /** 這個人曾經離開過這座商場（含被請出）：算內部人 */
  hasLeftMall(mallId: number, userId: number): boolean {
    return this.db.prepare("SELECT 1 AS x FROM membership_trail WHERE mall_id = ? AND user_id = ?").get(mallId, userId) !== undefined;
  }

  // ── 公開收購（TOB）
  tobById(id: number): TobOfferRow | undefined {
    return this.db.prepare("SELECT * FROM tob_offers WHERE id = ?").get(id) as TobOfferRow | undefined;
  }
  /** 進行中（公告或收購期間，還沒結束）的收購 */
  tobActive(mallId?: number): TobOfferRow[] {
    const cond = mallId === undefined ? "" : ` AND mall_id = ${Math.floor(mallId)}`;
    return this.db.prepare(`SELECT * FROM tob_offers WHERE status IN ('announced','antitrust_review','open')${cond} ORDER BY id`).all() as unknown as TobOfferRow[];
  }
  tobRecent(limit = 20): TobOfferRow[] {
    return this.db.prepare("SELECT * FROM tob_offers ORDER BY id DESC LIMIT ?").all(limit) as unknown as TobOfferRow[];
  }
  tobActiveOfBidder(userId: number): TobOfferRow[] {
    return this.db.prepare("SELECT * FROM tob_offers WHERE bidder = ? AND status IN ('announced','antitrust_review','open')").all(userId) as unknown as TobOfferRow[];
  }
  addTob(o: { mallId: number; bidder: number; kind: string; price: number; ref: number; maxShares: number; minShares: number; at: number; opensAt: number; closesAt: number }): number {
    const r = this.db
      .prepare("INSERT INTO tob_offers (mall_id, bidder, kind, price, ref_price, max_shares, min_shares, status, created_at, opens_at, closes_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'announced', ?, ?, ?)")
      .run(o.mallId, o.bidder, o.kind, o.price, o.ref, o.maxShares, o.minShares, o.at, o.opensAt, o.closesAt);
    return Number(r.lastInsertRowid);
  }
  setTob(id: number, patch: { status?: string; accepted?: number; escrow?: number; fees?: number; paid?: number; bought?: number; doneAt?: number }): void {
    const cur = this.tobById(id)!;
    this.db
      .prepare("UPDATE tob_offers SET status = ?, accepted = ?, escrow = ?, fees = ?, paid = ?, bought = ?, done_at = ? WHERE id = ?")
      .run(patch.status ?? cur.status, patch.accepted ?? cur.accepted, patch.escrow ?? cur.escrow, patch.fees ?? cur.fees, patch.paid ?? cur.paid, patch.bought ?? cur.bought, patch.doneAt ?? cur.done_at, id);
  }
  /** 提價、延長、毒藥丸 */
  setTobTerms(id: number, patch: { price?: number; opensAt?: number; closesAt?: number; extensions?: number; pillAt?: number }): void {
    const cur = this.tobById(id)!;
    this.db.prepare("UPDATE tob_offers SET price = ?, opens_at = ?, closes_at = ?, extensions = ?, pill_at = ? WHERE id = ?").run(patch.price ?? cur.price, patch.opensAt ?? cur.opens_at, patch.closesAt ?? cur.closes_at, patch.extensions ?? cur.extensions, patch.pillAt ?? cur.pill_at, id);
  }
  lastPillAt(mallId: number): number {
    return Number((this.db.prepare("SELECT COALESCE(MAX(pill_at), 0) AS n FROM tob_offers WHERE mall_id = ?").get(mallId) as { n: number }).n);
  }
  /** 無償配股：股數增加、取得成本與取得時間不變（沒有紀錄的人維持沒有紀錄） */
  basisBonus(mallId: number, userId: number, shares: number): void {
    this.db.prepare("UPDATE holding_basis SET shares = shares + ? WHERE mall_id = ? AND user_id = ? AND shares > 0").run(shares, mallId, userId);
  }
  tobTenders(offerId: number): { user_id: number; shares: number }[] {
    return this.db.prepare("SELECT user_id, shares FROM tob_tenders WHERE offer_id = ? ORDER BY user_id").all(offerId) as { user_id: number; shares: number }[];
  }
  tobTenderOf(offerId: number, userId: number): number {
    return (this.db.prepare("SELECT shares FROM tob_tenders WHERE offer_id = ? AND user_id = ?").get(offerId, userId) as { shares: number } | undefined)?.shares ?? 0;
  }
  setTobTender(offerId: number, userId: number, shares: number): void {
    if (shares <= 0) this.db.prepare("DELETE FROM tob_tenders WHERE offer_id = ? AND user_id = ?").run(offerId, userId);
    else this.db.prepare("INSERT INTO tob_tenders (offer_id, user_id, shares) VALUES (?, ?, ?) ON CONFLICT(offer_id, user_id) DO UPDATE SET shares = excluded.shares").run(offerId, userId, shares);
  }
  /** 這個人在進行中的收購裡已應賣（鎖住）的股數 */
  tobLocked(mallId: number, userId: number): number {
    return (
      this.db
        .prepare("SELECT COALESCE(SUM(t.shares), 0) AS n FROM tob_tenders t JOIN tob_offers o ON o.id = t.offer_id WHERE o.mall_id = ? AND t.user_id = ? AND o.status IN ('announced','antitrust_review','open')")
        .get(mallId, userId) as { n: number }
    ).n;
  }
  /** 收購託管合計（守恆測試對帳用） */
  tobEscrowTotal(): number {
    return (this.db.prepare("SELECT COALESCE(SUM(escrow), 0) AS n FROM tob_offers").get() as { n: number }).n;
  }
  tobFeesTotal(): number {
    return (this.db.prepare("SELECT COALESCE(SUM(fees), 0) AS n FROM tob_offers").get() as { n: number }).n;
  }

  // ── 玩家商場二級市場（限價簿）
  /** 這座商場有沒有成功發行過（完成 IPO ＝ 上市，才有二級市場） */
  lastIpoPrice(mallId: number): number | null {
    const r = this.db.prepare("SELECT price FROM ipo_offers WHERE mall_id = ? AND status = 'done' ORDER BY id DESC LIMIT 1").get(mallId) as { price: number } | undefined;
    return r?.price ?? null;
  }
  listedMalls(): number[] {
    return (this.db.prepare("SELECT DISTINCT mall_id FROM ipo_offers WHERE status = 'done' ORDER BY mall_id").all() as { mall_id: number }[]).map((r) => r.mall_id);
  }
  bookOpen(mallId: number): BookOrderRow[] {
    return this.db.prepare("SELECT * FROM book_orders WHERE mall_id = ? AND status = 'open' ORDER BY id").all(mallId) as unknown as BookOrderRow[];
  }
  bookOpenOfUser(userId: number): BookOrderRow[] {
    return this.db.prepare("SELECT * FROM book_orders WHERE user_id = ? AND status = 'open' ORDER BY id").all(userId) as unknown as BookOrderRow[];
  }
  bookOrderById(id: number): BookOrderRow | undefined {
    return this.db.prepare("SELECT * FROM book_orders WHERE id = ?").get(id) as BookOrderRow | undefined;
  }
  addBookOrder(o: { mallId: number; userId: number; side: "buy" | "sell"; price: number; shares: number; reserved: number; at: number; ownerMall?: number | null }): number {
    const r = this.db
      .prepare("INSERT INTO book_orders (mall_id, user_id, side, price, shares, remaining, reserved, status, created_at, owner_mall) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)")
      .run(o.mallId, o.userId, o.side, o.price, o.shares, o.shares, o.reserved, o.at, o.ownerMall ?? null);
    return Number(r.lastInsertRowid);
  }
  updateBookOrder(id: number, remaining: number, reserved: number, status: "open" | "filled" | "cancelled"): void {
    this.db.prepare("UPDATE book_orders SET remaining = ?, reserved = ?, status = ? WHERE id = ?").run(remaining, reserved, status, id);
  }
  invTaxYear(userId: number, year: number): InvTaxYear {
    const r = this.db.prepare("SELECT net, withheld FROM inv_tax_years WHERE user_id = ? AND year = ?").get(userId, year) as { net: number; withheld: number } | undefined;
    return r ? { net: Number(r.net), withheld: Number(r.withheld) } : { net: 0, withheld: 0 };
  }
  /** 記一筆投資損益，回傳這筆要扣的稅（負數＝退稅）。呼叫端要在同一個交易裡收付款。 */
  settleInvTax(userId: number, year: number, gain: number): number {
    const r = invTaxStep(this.invTaxYear(userId, year), gain);
    this.db
      .prepare("INSERT INTO inv_tax_years (user_id, year, net, withheld) VALUES (?, ?, ?, ?) ON CONFLICT (user_id, year) DO UPDATE SET net = excluded.net, withheld = excluded.withheld")
      .run(userId, year, r.next.net, r.next.withheld);
    return r.tax;
  }
  addMarketFlow(company: string, day: number, amount: number): void {
    this.db.prepare("INSERT INTO market_flow (company, day, net) VALUES (?, ?, ?) ON CONFLICT (company, day) DO UPDATE SET net = net + excluded.net").run(company, day, amount);
  }
  addMarketBuzz(company: string, day: number, step: number, pct: number, source: string): void {
    this.db.prepare("INSERT INTO market_buzz (company, day, step, pct, source) VALUES (?, ?, ?, ?, ?)").run(company, day, step, pct, source);
  }
  marketBuzz(company: string, day: number): { step: number; pct: number }[] {
    return this.db.prepare("SELECT step, pct FROM market_buzz WHERE company = ? AND day = ? ORDER BY id").all(company, day) as never;
  }
  playerBuzz(company: string, day: number): number {
    const r = this.db.prepare("SELECT SUM(ABS(pct)) AS n FROM market_buzz WHERE company = ? AND day = ? AND source = 'player'").get(company, day) as { n: number | null };
    return Number(r.n ?? 0);
  }
  marketFlow(company: string, day: number): number {
    const r = this.db.prepare("SELECT net FROM market_flow WHERE company = ? AND day = ?").get(company, day) as { net: number } | undefined;
    return r ? Number(r.net) : 0;
  }
  setBookOrderPrice(id: number, price: number): void {
    this.db.prepare("UPDATE book_orders SET price = ? WHERE id = ?").run(price, id);
  }
  addBookTrade(t: { mallId: number; price: number; shares: number; buyer: number; seller: number; fees: number; at: number; buyerMall?: number | null; sellerMall?: number | null; tax?: number }): void {
    // fees＝離開遊戲的總額（手續費＋證券所得稅，守恆測試用）；tax 另存只給畫面顯示
    this.db
      .prepare("INSERT INTO book_trades (mall_id, price, shares, buyer, seller, fees, at, buyer_mall, seller_mall, tax) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(t.mallId, t.price, t.shares, t.buyer, t.seller, t.fees, t.at, t.buyerMall ?? null, t.sellerMall ?? null, t.tax ?? 0);
  }

  // ── 6.3 持股成本與撤資紀錄（只記買進／認購／受贈的股份；沒有紀錄的股份成本用發行價）
  basisOf(mallId: number, userId: number): { shares: number; cost: number; acquiredAt: number; lastWithdrawAt: number | null } | null {
    const r = this.db.prepare("SELECT shares, cost, acquired_at, last_withdraw_at FROM holding_basis WHERE mall_id = ? AND user_id = ?").get(mallId, userId) as
      | { shares: number; cost: number; acquired_at: number; last_withdraw_at: number | null }
      | undefined;
    return r ? { shares: r.shares, cost: r.cost, acquiredAt: r.acquired_at, lastWithdrawAt: r.last_withdraw_at } : null;
  }
  /** 取得股份：成本累加、取得時間更新成現在（鎖定與折數都看最近一次） */
  basisAdd(mallId: number, userId: number, shares: number, cost: number, at: number): void {
    this.db
      .prepare(
        `INSERT INTO holding_basis (mall_id, user_id, shares, cost, acquired_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(mall_id, user_id) DO UPDATE SET shares = shares + excluded.shares, cost = cost + excluded.cost, acquired_at = excluded.acquired_at`,
      )
      .run(mallId, userId, shares, cost, at);
  }
  /** 賣出／轉走 n 股：有紀錄的部分按平均成本減少；回傳被帶走的成本與股數 */
  basisReduce(mallId: number, userId: number, n: number): { shares: number; cost: number } {
    const b = this.basisOf(mallId, userId);
    if (!b || b.shares <= 0) return { shares: 0, cost: 0 };
    const take = Math.min(n, b.shares);
    const cost = take === b.shares ? b.cost : Math.round((b.cost * take) / b.shares);
    if (take === b.shares && b.lastWithdrawAt === null) this.db.prepare("DELETE FROM holding_basis WHERE mall_id = ? AND user_id = ?").run(mallId, userId);
    else this.db.prepare("UPDATE holding_basis SET shares = shares - ?, cost = cost - ? WHERE mall_id = ? AND user_id = ?").run(take, cost, mallId, userId);
    return { shares: take, cost };
  }
  setLastWithdraw(mallId: number, userId: number, at: number): void {
    this.db
      .prepare("INSERT INTO holding_basis (mall_id, user_id, shares, cost, acquired_at, last_withdraw_at) VALUES (?, ?, 0, 0, 0, ?) ON CONFLICT(mall_id, user_id) DO UPDATE SET last_withdraw_at = excluded.last_withdraw_at")
      .run(mallId, userId, at);
  }

  // ── 6.2 股東會議案
  addResolution(r: { mallId: number; kind: string; payload: string; proposer: number; at: number; closesAt: number }): number {
    const x = this.db.prepare("INSERT INTO resolutions (mall_id, kind, payload, proposer, created_at, closes_at) VALUES (?, ?, ?, ?, ?, ?)").run(r.mallId, r.kind, r.payload, r.proposer, r.at, r.closesAt);
    return Number(x.lastInsertRowid);
  }
  resolutionById(id: number): ResolutionRow | null {
    return (this.db.prepare("SELECT * FROM resolutions WHERE id = ?").get(id) as unknown as ResolutionRow | undefined) ?? null;
  }
  resolutionsOfMall(mallId: number, limit = 12): ResolutionRow[] {
    return this.db.prepare("SELECT * FROM resolutions WHERE mall_id = ? ORDER BY id DESC LIMIT ?").all(mallId, limit) as unknown as ResolutionRow[];
  }
  openResolutions(mallId?: number): ResolutionRow[] {
    return (mallId === undefined
      ? this.db.prepare("SELECT * FROM resolutions WHERE status = 'open' ORDER BY id").all()
      : this.db.prepare("SELECT * FROM resolutions WHERE mall_id = ? AND status = 'open' ORDER BY id").all(mallId)) as unknown as ResolutionRow[];
  }
  closeResolution(id: number, status: string, at: number, note: string): void {
    this.db.prepare("UPDATE resolutions SET status = ?, closed_at = ?, note = ? WHERE id = ?").run(status, at, note, id);
  }
  /** 同類型最近一次沒通過（否決／失效／撤回）的結束時間，冷卻用 */
  lastFailedResolutionAt(mallId: number, kind: string): number | null {
    const r = this.db.prepare("SELECT MAX(closed_at) AS t FROM resolutions WHERE mall_id = ? AND kind = ? AND status IN ('rejected','expired','withdrawn')").get(mallId, kind) as { t: number | null };
    return r.t;
  }
  putVote(resolutionId: number, userId: number, yes: boolean, at: number): void {
    this.db
      .prepare("INSERT INTO resolution_votes (resolution_id, user_id, yes, at) VALUES (?, ?, ?, ?) ON CONFLICT(resolution_id, user_id) DO UPDATE SET yes = excluded.yes, at = excluded.at")
      .run(resolutionId, userId, yes ? 1 : 0, at);
  }
  votesOf(resolutionId: number): { userId: number; yes: boolean }[] {
    return (this.db.prepare("SELECT user_id, yes FROM resolution_votes WHERE resolution_id = ?").all(resolutionId) as { user_id: number; yes: number }[]).map((v) => ({ userId: v.user_id, yes: v.yes === 1 }));
  }
  /** 股東選任的管事者（沒有人持股過半時，取代創辦人） */
  execOf(mallId: number): number | null {
    return (this.db.prepare("SELECT user_id FROM mall_exec WHERE mall_id = ?").get(mallId) as { user_id: number } | undefined)?.user_id ?? null;
  }
  setExec(mallId: number, userId: number | null, at: number): void {
    if (userId === null) this.db.prepare("DELETE FROM mall_exec WHERE mall_id = ?").run(mallId);
    else this.db.prepare("INSERT INTO mall_exec (mall_id, user_id, since) VALUES (?, ?, ?) ON CONFLICT(mall_id) DO UPDATE SET user_id = excluded.user_id, since = excluded.since").run(mallId, userId, at);
  }
  /** 下市：已完成的發行改標成 delisted（lastIpoPrice／listedMalls 只認 done），簿上的單由呼叫端先取消退款 */
  delistMall(mallId: number): void {
    this.db.prepare("UPDATE ipo_offers SET status = 'delisted' WHERE mall_id = ? AND status = 'done'").run(mallId);
  }
  /** 這座商場簿上所有還開著的單（下市清單用，個人與公司都含） */
  allBookOpen(mallId: number): BookOrderRow[] {
    return this.bookOpen(mallId);
  }
  /** 某座商場（公司資金）從某個時刻起買進玩家集團的股款合計（每日額度用） */
  bookBoughtByMall(mallId: number, since: number): number {
    return Number((this.db.prepare("SELECT COALESCE(SUM(price * shares), 0) AS n FROM book_trades WHERE buyer_mall = ? AND at >= ?").get(mallId, since) as { n: number }).n);
  }
  /** 這座商場（公司資金）還掛著的單 */
  bookOpenOfMall(mallId: number): BookOrderRow[] {
    return this.db.prepare("SELECT * FROM book_orders WHERE owner_mall = ? AND status = 'open' ORDER BY id").all(mallId) as unknown as BookOrderRow[];
  }
  lastBookPrice(mallId: number): number | null {
    const r = this.db.prepare("SELECT price FROM book_trades WHERE mall_id = ? ORDER BY id DESC LIMIT 1").get(mallId) as { price: number } | undefined;
    return r?.price ?? null;
  }
  /** 某個時刻之後的成交（走勢圖用，由舊到新） */
  bookTradesSince(mallId: number, since: number): { price: number; shares: number; at: number }[] {
    return this.db.prepare("SELECT price, shares, at FROM book_trades WHERE mall_id = ? AND at >= ? ORDER BY id").all(mallId, since) as { price: number; shares: number; at: number }[];
  }
  /** 某個時刻之前的最後一筆成交價（前一交易日收盤用） */
  lastBookPriceBefore(mallId: number, ms: number): number | null {
    const r = this.db.prepare("SELECT price FROM book_trades WHERE mall_id = ? AND at < ? ORDER BY id DESC LIMIT 1").get(mallId, ms) as { price: number } | undefined;
    return r?.price ?? null;
  }
  bookVolume(mallId: number, since: number): number {
    return (this.db.prepare("SELECT COALESCE(SUM(shares), 0) AS n FROM book_trades WHERE mall_id = ? AND at >= ?").get(mallId, since) as { n: number }).n;
  }
  /** 掛單中的買單預扣合計（守恆測試對帳用） */
  bookReservedTotal(): number {
    return (this.db.prepare("SELECT COALESCE(SUM(reserved), 0) AS n FROM book_orders WHERE status = 'open' AND side = 'buy'").get() as { n: number }).n;
  }
  bookFeesTotal(): number {
    return (this.db.prepare("SELECT COALESCE(SUM(fees), 0) AS n FROM book_trades").get() as { n: number }).n;
  }

  // ── 競馬
  addKeibaBet(userId: number, raceId: string, type: string, combo: string, stake: number, at: number): void {
    this.db.prepare("INSERT INTO keiba_bets (user_id, race_id, type, combo, stake, placed_at) VALUES (?, ?, ?, ?, ?, ?)").run(userId, raceId, type, combo, stake, at);
  }
  keibaBetsOfRace(raceId: string): KeibaBetRow[] {
    return this.db.prepare("SELECT * FROM keiba_bets WHERE race_id = ?").all(raceId) as unknown as KeibaBetRow[];
  }
  keibaBetsOfUser(userId: number, limit: number): KeibaBetRow[] {
    return this.db.prepare("SELECT * FROM keiba_bets WHERE user_id = ? ORDER BY id DESC LIMIT ?").all(userId, limit) as unknown as KeibaBetRow[];
  }
  keibaOpenRaces(): string[] {
    return (this.db.prepare("SELECT DISTINCT race_id FROM keiba_bets WHERE status = 'open'").all() as { race_id: string }[]).map((r) => r.race_id);
  }
  settleKeibaBet(id: number, status: string, payout: number): void {
    this.db.prepare("UPDATE keiba_bets SET status = ?, payout = ? WHERE id = ?").run(status, payout, id);
  }

  // ── 競馬名冊
  keibaTx<T>(fn: () => T): T {
    return this.tx(fn);
  }
  keibaEntries(raceId: string): KeibaRunRow[] {
    return this.db.prepare("SELECT * FROM keiba_runs WHERE race_id = ? ORDER BY no").all(raceId) as unknown as KeibaRunRow[];
  }
  /** 沒出賽衝突（前後 rest 天內沒有場次）、年齡還能跑的馬 */
  keibaPool(base: string, day: number, rest: number, minBorn: number, maxBorn: number): KeibaHorseRow[] {
    return this.db.prepare("SELECT * FROM keiba_horses WHERE base = ? AND born BETWEEN ? AND ? AND (last_day = 0 OR ABS(last_day - ?) >= ?)").all(base, minBorn, maxBorn, day, rest) as unknown as KeibaHorseRow[];
  }
  keibaNextHorseId(): number {
    return Number((this.db.prepare("SELECT COALESCE(MAX(id), 0) + 1 AS n FROM keiba_horses").get() as { n: number }).n);
  }
  keibaHasName(name: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM keiba_horses WHERE name = ?").get(name);
  }
  addKeibaHorse(h: { id: number; name: string; born: number; sex: string; coat: number; base: string; sire: string; dam: string; damsire: string; trainer: string; style: string; ability: number; weight: number }): void {
    this.db.prepare("INSERT INTO keiba_horses (id, name, born, sex, coat, base, sire, dam, damsire, trainer, style, ability, weight) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(h.id, h.name, h.born, h.sex, h.coat, h.base, h.sire, h.dam, h.damsire, h.trainer, h.style, h.ability, h.weight);
  }
  addKeibaRun(r: Omit<KeibaRunRow, "finish" | "time">, weight: number): void {
    this.db.prepare("INSERT INTO keiba_runs (race_id, no, horse_id, day, minute, venue, race_no, name, grade, distance, surface, going, runners, entry) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(r.race_id, r.no, r.horse_id, r.day, r.minute, r.venue, r.race_no, r.name, r.grade, r.distance, r.surface, r.going, r.runners, r.entry);
    this.db.prepare("UPDATE keiba_horses SET last_day = MAX(last_day, ?), last_weight = ? WHERE id = ?").run(r.day, weight, r.horse_id);
  }
  /** 還沒寫結果的場次（到 day 為止），依時間順序 */
  keibaPending(day: number): KeibaRunRow[] {
    return this.db.prepare("SELECT * FROM keiba_runs WHERE finish IS NULL AND day <= ? ORDER BY day, minute, race_id, no").all(day) as unknown as KeibaRunRow[];
  }
  finishKeibaRun(raceId: string, no: number, horseId: number, finish: number, time: number): void {
    this.db.prepare("UPDATE keiba_runs SET finish = ?, time = ? WHERE race_id = ? AND no = ?").run(finish, time, raceId, no);
    this.db.prepare("UPDATE keiba_horses SET runs = runs + 1, wins = wins + ?, seconds = seconds + ?, thirds = thirds + ? WHERE id = ?").run(Number(finish === 1), Number(finish === 2), Number(finish === 3), horseId);
  }
  /** 這匹馬在某場之前跑完的紀錄，新的在前 */
  keibaRunsOf(horseId: number, beforeDay: number, beforeMinute: number, limit: number): KeibaRunRow[] {
    return this.db.prepare("SELECT * FROM keiba_runs WHERE horse_id = ? AND finish IS NOT NULL AND (day < ? OR (day = ? AND minute < ?)) ORDER BY day DESC, minute DESC LIMIT ?").all(horseId, beforeDay, beforeDay, beforeMinute, limit) as unknown as KeibaRunRow[];
  }
  keibaHorse(id: number): KeibaHorseRow | null {
    return (this.db.prepare("SELECT * FROM keiba_horses WHERE id = ?").get(id) as unknown as KeibaHorseRow | undefined) ?? null;
  }
  keibaSearch(q: string, limit: number): KeibaHorseRow[] {
    return this.db.prepare("SELECT * FROM keiba_horses WHERE instr(name, ?) > 0 OR instr(trainer, ?) > 0 OR instr(sire, ?) > 0 ORDER BY wins DESC, runs DESC, id LIMIT ?").all(q, q, q, limit) as unknown as KeibaHorseRow[];
  }

  // ── 國庫與特許競拍
  addGovTax(mallId: number, quarter: number, amount: number): void {
    this.db.prepare("INSERT INTO gov_tax (mall_id, quarter, amount) VALUES (?, ?, ?) ON CONFLICT(mall_id, quarter) DO UPDATE SET amount = amount + excluded.amount").run(mallId, quarter, Math.round(amount));
  }
  govTaxSum(mallId: number, from: number, to: number): number {
    return Number((this.db.prepare("SELECT COALESCE(SUM(amount), 0) AS n FROM gov_tax WHERE mall_id = ? AND quarter BETWEEN ? AND ?").get(mallId, from, to) as { n: number }).n);
  }
  govQuarter(quarter: number): string | null {
    return (this.db.prepare("SELECT data FROM gov_quarters WHERE quarter = ?").get(quarter) as { data: string } | undefined)?.data ?? null;
  }
  saveGovQuarter(quarter: number, data: string): void {
    this.db.prepare("INSERT INTO gov_quarters (quarter, data) VALUES (?, ?) ON CONFLICT(quarter) DO UPDATE SET data = excluded.data").run(quarter, data);
  }
  closeGovQuarter(quarter: number): void {
    this.db.prepare("UPDATE gov_quarters SET closed = 1 WHERE quarter = ?").run(quarter);
  }
  govOpenQuarters(): number[] {
    return (this.db.prepare("SELECT DISTINCT quarter FROM gov_bids WHERE status = 'open' ORDER BY quarter").all() as { quarter: number }[]).map((r) => r.quarter);
  }
  /** 那一季有人出價但沒人得標的「商品:組別」 */
  govUnsold(quarter: number): string[] {
    return (this.db.prepare("SELECT good || ':' || tier AS k FROM gov_bids WHERE quarter = ? GROUP BY good, tier HAVING SUM(status = 'won') = 0").all(quarter) as { k: string }[]).map((r) => r.k);
  }
  govBid(quarter: number, good: string, bidder: string): GovBidRow | undefined {
    return this.db.prepare("SELECT * FROM gov_bids WHERE quarter = ? AND good = ? AND bidder = ?").get(quarter, good, bidder) as GovBidRow | undefined;
  }
  govBidsOfMall(mallId: number, quarter: number): GovBidRow[] {
    return this.db.prepare("SELECT * FROM gov_bids WHERE mall_id = ? AND quarter = ?").all(mallId, quarter) as unknown as GovBidRow[];
  }
  govBidsOfQuarter(quarter: number): GovBidRow[] {
    return this.db.prepare("SELECT * FROM gov_bids WHERE quarter = ?").all(quarter) as unknown as GovBidRow[];
  }
  saveGovBid(quarter: number, good: string, bidder: string, mallId: number, userId: number, tier: string, amount: number): void {
    this.db
      .prepare("INSERT INTO gov_bids (quarter, good, bidder, mall_id, user_id, tier, amount) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(quarter, good, bidder) DO UPDATE SET amount = excluded.amount, user_id = excluded.user_id")
      .run(quarter, good, bidder, mallId, userId, tier, amount);
  }
  deleteGovBid(quarter: number, good: string, bidder: string): void {
    this.db.prepare("DELETE FROM gov_bids WHERE quarter = ? AND good = ? AND bidder = ?").run(quarter, good, bidder);
  }
  settleGovBid(quarter: number, good: string, bidder: string, status: string, paid: number): void {
    this.db.prepare("UPDATE gov_bids SET status = ?, paid = ? WHERE quarter = ? AND good = ? AND bidder = ?").run(status, paid, quarter, good, bidder);
  }

  govTaxTotal(quarter: number): number {
    return Number((this.db.prepare("SELECT COALESCE(SUM(amount), 0) AS n FROM gov_tax WHERE quarter = ? AND mall_id >= 0").get(quarter) as { n: number }).n);
  }
  govPolicy(quarter: number): { band: string; ids: string } | undefined {
    return this.db.prepare("SELECT band, ids FROM gov_policies WHERE quarter = ?").get(quarter) as { band: string; ids: string } | undefined;
  }
  saveGovPolicy(quarter: number, band: string, ids: string): void {
    this.db.prepare("INSERT OR IGNORE INTO gov_policies (quarter, band, ids) VALUES (?, ?, ?)").run(quarter, band, ids);
  }
  /** 近期有上線、而且是某座商場股東或成員的真人 */
  activeHolders(since: number): number[] {
    return (this.db.prepare("SELECT id FROM users WHERE role != 'virtual' AND last_seen_at >= ? AND id IN (SELECT user_id FROM memberships)").all(since) as { id: number }[]).map((r) => r.id);
  }
  buyGovBond(userId: number, quarter: number, amount: number, dueDay: number): void {
    this.db.prepare("INSERT INTO gov_bonds (user_id, quarter, amount, due_day) VALUES (?, ?, ?, ?)").run(userId, quarter, amount, dueDay);
  }
  govBondsOf(userId: number): { id: number; user_id: number; amount: number; due_day: number }[] {
    return this.db.prepare("SELECT id, user_id, amount, due_day FROM gov_bonds WHERE user_id = ? AND paid = 0").all(userId) as { id: number; user_id: number; amount: number; due_day: number }[];
  }
  govBondsDue(day: number): { id: number; user_id: number; amount: number; due_day: number }[] {
    return this.db.prepare("SELECT id, user_id, amount, due_day FROM gov_bonds WHERE paid = 0 AND due_day <= ?").all(day) as { id: number; user_id: number; amount: number; due_day: number }[];
  }
  payGovBond(id: number): void {
    this.db.prepare("UPDATE gov_bonds SET paid = 1 WHERE id = ?").run(id);
  }

  // ── 個人錢包
  walletOf(userId: number): number {
    return (this.db.prepare("SELECT cash FROM wallets WHERE user_id = ?").get(userId) as { cash: number } | undefined)?.cash ?? 0;
  }
  /**
   * 加減錢包現金；不能扣成負的（呼叫端要先檢查）。
   * 有給 ledger 就在同一個地方寫一筆錢包流水（個人財務頁的「明細」），所以所有動錢包的地方都該帶上它。
   */
  addCash(userId: number, delta: number, ledger?: { kind: LedgerKind; note?: string; at: number }): void {
    if (this.walletOf(userId) + delta < 0) throw new Error("wallet would go negative");
    this.db
      .prepare("INSERT INTO wallets (user_id, cash) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET cash = cash + excluded.cash")
      .run(userId, Math.max(0, delta));
    if (delta < 0) this.db.prepare("UPDATE wallets SET cash = cash + ? WHERE user_id = ?").run(delta, userId);
    if (ledger && delta !== 0) {
      this.db
        .prepare("INSERT INTO wallet_ledger (user_id, kind, amount, balance_after, note, at) VALUES (?, ?, ?, ?, ?, ?)")
        .run(userId, ledger.kind, delta, this.walletOf(userId), ledger.note ?? "", ledger.at);
    }
  }
  /** 最近的錢包流水（新的在前） */
  /** 這個人從錢包注資進某座商場的總額（流水沒有商場編號，用名稱＋開場時間對） */
  capitalPaidInto(userId: number, mallName: string, since: number): number {
    const prefix = `${mallName} 取得 `;
    const r = this.db
      .prepare("SELECT COALESCE(-SUM(amount), 0) AS n FROM wallet_ledger WHERE user_id = ? AND kind = 'capital' AND amount < 0 AND at >= ? AND substr(note, 1, length(?)) = ?")
      .get(userId, since, prefix, prefix) as { n: number };
    return r.n;
  }

  ledgerOfUser(userId: number, limit: number): LedgerEntry[] {
    const rows = this.db
      .prepare("SELECT id, kind, amount, balance_after, note, at FROM wallet_ledger WHERE user_id = ? ORDER BY id DESC LIMIT ?")
      .all(userId, limit) as { id: number; kind: LedgerKind; amount: number; balance_after: number; note: string; at: number }[];
    return rows.map((r) => ({ id: r.id, kind: r.kind, amount: r.amount, balanceAfter: r.balance_after, note: r.note, at: r.at }));
  }

  // ── 長期未上線股東（docs/group-inactive-holders.md）
  lastSeenOf(userId: number): number {
    return (this.db.prepare("SELECT last_seen_at AS t FROM users WHERE id = ?").get(userId) as { t: number } | undefined)?.t ?? 0;
  }
  addEscrow(scope: string, userId: number, gross: number, name: string, at: number, kind: "dividend" | "sale" = "dividend"): void {
    if (gross > 0) this.db.prepare("INSERT INTO dividend_escrow (scope, user_id, gross, name, kind, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(scope, userId, gross, name, kind, at);
  }
  escrowOfUser(userId: number): { id: number; scope: string; name: string; gross: number; kind: "dividend" | "sale"; createdAt: number }[] {
    return (this.db.prepare("SELECT id, scope, name, gross, kind, created_at FROM dividend_escrow WHERE user_id = ? ORDER BY id").all(userId) as unknown as { id: number; scope: string; name: string; gross: number; kind: "dividend" | "sale"; created_at: number }[]).map((r) => ({ id: r.id, scope: r.scope, name: r.name, gross: r.gross, kind: r.kind, createdAt: r.created_at }));
  }
  escrowOfScope(scope: string): { id: number; userId: number; gross: number; createdAt: number }[] {
    return (this.db.prepare("SELECT id, user_id, gross, created_at FROM dividend_escrow WHERE scope = ? AND kind = 'dividend' ORDER BY id").all(scope) as unknown as { id: number; user_id: number; gross: number; created_at: number }[]).map((r) => ({ id: r.id, userId: r.user_id, gross: r.gross, createdAt: r.created_at }));
  }
  /** 最後上線在 (fromMs, toMs] 之間、持有商場股份的玩家（7 天提醒用） */
  holdersLastSeenBetween(fromMs: number, toMs: number): { userId: number; mallId: number; lastSeen: number }[] {
    return (this.db.prepare("SELECT h.user_id, h.mall_id, u.last_seen_at FROM holdings h JOIN users u ON u.id = h.user_id WHERE h.shares > 0 AND u.last_seen_at > ? AND u.last_seen_at <= ?").all(fromMs, toMs) as unknown as { user_id: number; mall_id: number; last_seen_at: number }[]).map((r) => ({ userId: r.user_id, mallId: r.mall_id, lastSeen: r.last_seen_at }));
  }
  addTakeover(scope: string, sellerId: number, buyerId: number, shares: number, price: number, at: number): void {
    this.db.prepare("INSERT INTO dormant_takeovers (scope, seller_id, buyer_id, shares, price, at) VALUES (?, ?, ?, ?, ?, ?)").run(scope, sellerId, buyerId, shares, price, at);
  }
  /** 賣方最後一次上線（sinceMs）之後被承接的股數；buyerId 有給就只算這位承接者 */
  takenSince(scope: string, sellerId: number, sinceMs: number, buyerId?: number): number {
    const r = this.db
      .prepare(`SELECT COALESCE(SUM(shares), 0) AS n FROM dormant_takeovers WHERE scope = ? AND seller_id = ? AND at > ?${buyerId === undefined ? "" : " AND buyer_id = ?"}`)
      .get(...(buyerId === undefined ? [scope, sellerId, sinceMs] : [scope, sellerId, sinceMs, buyerId])) as { n: number };
    return Number(r.n);
  }
  addDirectCapital(scope: string, userId: number, amount: number, at: number): void {
    this.db.prepare("INSERT INTO direct_capital (scope, user_id, amount, at) VALUES (?, ?, ?, ?)").run(scope, userId, amount, at);
  }
  /** 這位股東在 sinceMs 之後已免核准直接注入的金額 */
  directCapitalSince(scope: string, userId: number, sinceMs: number): number {
    const r = this.db.prepare("SELECT COALESCE(SUM(amount), 0) AS n FROM direct_capital WHERE scope = ? AND user_id = ? AND at > ?").get(scope, userId, sinceMs) as { n: number };
    return Number(r.n);
  }
  deleteEscrow(id: number): void {
    this.db.prepare("DELETE FROM dividend_escrow WHERE id = ?").run(id);
  }

  // ── 破產（docs/bankruptcy.md）
  recordPayout(mallId: number, userId: number, kind: "dividend" | "buyback", amount: number, at: number): void {
    if (amount > 0) this.db.prepare("INSERT INTO mall_payouts (mall_id, user_id, kind, amount, at) VALUES (?, ?, ?, ?, ?)").run(mallId, userId, kind, amount, at);
  }
  /** 這座商場在 sinceMs 之後付給股東、還沒被追回的款項（否認權） */
  payoutsSince(mallId: number, sinceMs: number): { id: number; userId: number; amount: number }[] {
    return (this.db.prepare("SELECT id, user_id, amount FROM mall_payouts WHERE mall_id = ? AND at >= ? AND clawed = 0 ORDER BY id").all(mallId, sinceMs) as unknown as { id: number; user_id: number; amount: number }[]).map((r) => ({ id: r.id, userId: r.user_id, amount: r.amount }));
  }
  markClawed(mallId: number): void {
    this.db.prepare("UPDATE mall_payouts SET clawed = 1 WHERE mall_id = ?").run(mallId);
  }
  pledgesOf(mallId: number): { userId: number; amount: number; relief: boolean }[] {
    return (this.db.prepare("SELECT user_id, amount, relief FROM reopen_pledges WHERE mall_id = ? ORDER BY user_id").all(mallId) as unknown as { user_id: number; amount: number; relief: number }[]).map((r) => ({ userId: r.user_id, amount: r.amount, relief: r.relief === 1 }));
  }
  setPledge(mallId: number, userId: number, amount: number, relief: boolean): void {
    this.db.prepare("INSERT INTO reopen_pledges (mall_id, user_id, amount, relief) VALUES (?, ?, ?, ?) ON CONFLICT(mall_id, user_id) DO UPDATE SET amount = excluded.amount, relief = excluded.relief").run(mallId, userId, amount, relief ? 1 : 0);
  }
  deletePledge(mallId: number, userId: number): void {
    this.db.prepare("DELETE FROM reopen_pledges WHERE mall_id = ? AND user_id = ?").run(mallId, userId);
  }
  clearPledges(mallId: number): void {
    this.db.prepare("DELETE FROM reopen_pledges WHERE mall_id = ?").run(mallId);
  }
  userBankruptcy(userId: number): { count: number; untilMs: number } {
    const r = this.db.prepare("SELECT count, until_ms FROM user_bankruptcies WHERE user_id = ?").get(userId) as { count: number; until_ms: number } | undefined;
    return { count: r?.count ?? 0, untilMs: r?.until_ms ?? 0 };
  }
  bumpUserBankruptcy(userId: number, untilMs: number, now: number): number {
    this.db.prepare("INSERT INTO user_bankruptcies (user_id, count, until_ms, last_ms) VALUES (?, 1, ?, ?) ON CONFLICT(user_id) DO UPDATE SET count = count + 1, until_ms = MAX(until_ms, excluded.until_ms), last_ms = excluded.last_ms").run(userId, untilMs, now);
    return this.userBankruptcy(userId).count;
  }
  reliefUsed(userId: number): boolean {
    return ((this.db.prepare("SELECT relief_used AS n FROM users WHERE id = ?").get(userId) as { n: number } | undefined)?.n ?? 0) === 1;
  }
  setReliefUsed(userId: number): void {
    this.db.prepare("UPDATE users SET relief_used = 1 WHERE id = ?").run(userId);
  }
  /** 破產終結：這座商場的股份作廢（個人、集團、法人持股、庫藏股、出價與注資申請、法人持股資料表）；總股數歸零，重開時重新發行 */
  voidMallShares(mallId: number): void {
    this.db.prepare("DELETE FROM holdings WHERE mall_id = ?").run(mallId);
    this.db.prepare("DELETE FROM share_offers WHERE mall_id = ?").run(mallId);
    this.db.prepare("DELETE FROM capital_requests WHERE mall_id = ?").run(mallId);
    this.db.prepare("DELETE FROM hgroup_malls WHERE mall_id = ?").run(mallId);
    this.db.prepare("DELETE FROM mall_positions WHERE mall_id = ?").run(mallId);
    this.db.prepare("DELETE FROM mall_positions WHERE company = ?").run(`m:${mallId}`);
    this.db.prepare("UPDATE malls SET treasury_shares = 0, total_shares = 0 WHERE id = ?").run(mallId);
  }
  /**
   * 在一個資料庫交易裡做事：丟錯就整個還原。
   * `node:sqlite` 是同步的，所以只要整段 fn 沒有 await，就不會被別的請求插進來。
   */
  tx<T>(fn: () => T): T {
    this.db.exec("BEGIN");
    try {
      const out = fn();
      this.db.exec("COMMIT");
      return out;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  // ── 股票市場
  positionsOfUser(userId: number): { company: string; shares: number; costTotal: number }[] {
    const rows = this.db.prepare("SELECT company, shares, cost_total FROM stock_positions WHERE user_id = ? ORDER BY company").all(userId) as { company: string; shares: number; cost_total: number }[];
    return rows.map((r) => ({ company: r.company, shares: r.shares, costTotal: r.cost_total }));
  }
  positionOf(userId: number, company: string): { shares: number; costTotal: number } {
    const r = this.db.prepare("SELECT shares, cost_total FROM stock_positions WHERE user_id = ? AND company = ?").get(userId, company) as { shares: number; cost_total: number } | undefined;
    return { shares: r?.shares ?? 0, costTotal: r?.cost_total ?? 0 };
  }
  /** 直接設定持倉（0 股就刪掉這一列） */
  setPosition(userId: number, company: string, shares: number, costTotal: number): void {
    if (shares <= 0) {
      this.db.prepare("DELETE FROM stock_positions WHERE user_id = ? AND company = ?").run(userId, company);
      return;
    }
    this.db
      .prepare("INSERT INTO stock_positions (user_id, company, shares, cost_total) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, company) DO UPDATE SET shares = excluded.shares, cost_total = excluded.cost_total")
      .run(userId, company, shares, costTotal);
  }
  addStockTrade(t: { userId: number; company: string; side: "buy" | "sell"; shares: number; price: number; fee: number; tax: number; day: number; at: number; gain?: number }): void {
    this.db
      .prepare("INSERT INTO stock_trades (user_id, company, side, shares, price, fee, tax, day, at, gain) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(t.userId, t.company, t.side, t.shares, t.price, t.fee, t.tax, t.day, t.at, t.gain ?? 0);
  }
  /** 這個遊戲日已經買進多少（價格 × 股數，不含手續費） */
  boughtOnDay(userId: number, day: number): number {
    return (this.db.prepare("SELECT COALESCE(SUM(price * shares), 0) AS n FROM stock_trades WHERE user_id = ? AND day = ? AND side = 'buy'").get(userId, day) as { n: number }).n;
  }

  /** 股票損益彙總：已實現損益（賣出，扣手續費後）、手續費、證券所得稅、配息（稅後） */
  stockSummary(userId: number): { trades: number; realized: number; fees: number; tax: number; dividends: number } {
    const a = this.db
      .prepare("SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN side = 'sell' THEN gain ELSE 0 END), 0) AS realized, COALESCE(SUM(fee), 0) AS fees, COALESCE(SUM(tax), 0) AS tax FROM stock_trades WHERE user_id = ?")
      .get(userId) as { n: number; realized: number; fees: number; tax: number };
    const d = this.db.prepare("SELECT COALESCE(SUM(amount), 0) AS n FROM wallet_ledger WHERE user_id = ? AND kind = 'stock_dividend'").get(userId) as { n: number };
    return { trades: Number(a.n), realized: Number(a.realized), fees: Number(a.fees), tax: Number(a.tax), dividends: Number(d.n) };
  }
  /** 持有某檔股票的人與股數（配息用） */
  holdersOf(company: string): { userId: number; shares: number }[] {
    const rows = this.db.prepare("SELECT user_id, shares FROM stock_positions WHERE company = ? ORDER BY user_id").all(company) as { user_id: number; shares: number }[];
    return rows.map((r) => ({ userId: r.user_id, shares: r.shares }));
  }
  /** 玩家（不含管理者）的 id */
  playerIds(): number[] {
    return (this.db.prepare("SELECT id FROM users WHERE role = 'player' ORDER BY id").all() as { id: number }[]).map((r) => r.id);
  }
  /** 最近的成交紀錄（新的在前） */
  stockTradesOfUser(userId: number, limit: number): { company: string; side: "buy" | "sell"; shares: number; price: number; fee: number; tax: number; day: number; at: number }[] {
    return this.db.prepare("SELECT company, side, shares, price, fee, tax, day, at FROM stock_trades WHERE user_id = ? ORDER BY id DESC LIMIT ?").all(userId, limit) as never;
  }

  // ── 法人投資（商場用公司資金持有的股票）
  mallPositions(mallId: number): { company: string; shares: number; costTotal: number }[] {
    const rows = this.db.prepare("SELECT company, shares, cost_total FROM mall_positions WHERE mall_id = ? ORDER BY company").all(mallId) as { company: string; shares: number; cost_total: number }[];
    return rows.map((r) => ({ company: r.company, shares: r.shares, costTotal: r.cost_total }));
  }
  mallPositionOf(mallId: number, company: string): { shares: number; costTotal: number } {
    const r = this.db.prepare("SELECT shares, cost_total FROM mall_positions WHERE mall_id = ? AND company = ?").get(mallId, company) as { shares: number; cost_total: number } | undefined;
    return { shares: r?.shares ?? 0, costTotal: r?.cost_total ?? 0 };
  }
  setMallPosition(mallId: number, company: string, shares: number, costTotal: number): void {
    if (shares <= 0) {
      this.db.prepare("DELETE FROM mall_positions WHERE mall_id = ? AND company = ?").run(mallId, company);
      return;
    }
    this.db
      .prepare("INSERT INTO mall_positions (mall_id, company, shares, cost_total) VALUES (?, ?, ?, ?) ON CONFLICT(mall_id, company) DO UPDATE SET shares = excluded.shares, cost_total = excluded.cost_total")
      .run(mallId, company, shares, costTotal);
  }
  /** 持有某檔股票的商場（配息用；不含測試商場） */
  mallHoldersOf(company: string): { mallId: number; shares: number }[] {
    const rows = this.db
      .prepare("SELECT p.mall_id, p.shares FROM mall_positions p JOIN malls m ON m.id = p.mall_id WHERE p.company = ? AND m.sandbox = 0 ORDER BY p.mall_id")
      .all(company) as { mall_id: number; shares: number }[];
    return rows.map((r) => ({ mallId: r.mall_id, shares: r.shares }));
  }
  /** 某檔股票被商場持有的股數合計（算大量持有比例用） */
  mallSharesTotal(company: string): number {
    return Number((this.db.prepare("SELECT COALESCE(SUM(shares), 0) AS n FROM mall_positions WHERE company = ?").get(company) as { n: number }).n);
  }
  addDisclosure(d: { company: string; holder: string; pct: number; kind: "cross" | "drop"; at: number }): void {
    this.db.prepare("INSERT INTO stock_disclosures (company, holder, pct, kind, at) VALUES (?, ?, ?, ?, ?)").run(d.company, d.holder, d.pct, d.kind, d.at);
  }
  disclosuresSince(since: number, until: number): { id: number; company: string; holder: string; pct: number; kind: "cross" | "drop"; at: number }[] {
    return this.db.prepare("SELECT id, company, holder, pct, kind, at FROM stock_disclosures WHERE at >= ? AND at <= ? ORDER BY at DESC, id DESC").all(since, until) as never;
  }

  // ── 股票預約單、配息、資產快照
  addOrder(o: { userId: number; company: string; side: "buy" | "sell"; shares: number; createdAt: number }): number {
    const r = this.db.prepare("INSERT INTO stock_orders (user_id, company, side, shares, created_at) VALUES (?, ?, ?, ?, ?)").run(o.userId, o.company, o.side, o.shares, o.createdAt);
    return Number(r.lastInsertRowid);
  }
  orderById(id: number): { id: number; user_id: number; company: string; side: "buy" | "sell"; shares: number; status: string; created_at: number; settled_at: number | null; price: number | null; note: string } | undefined {
    return this.db.prepare("SELECT * FROM stock_orders WHERE id = ?").get(id) as never;
  }
  openOrders(): { id: number; user_id: number; company: string; side: "buy" | "sell"; shares: number; created_at: number }[] {
    return this.db.prepare("SELECT id, user_id, company, side, shares, created_at FROM stock_orders WHERE status = 'open' ORDER BY id").all() as never;
  }
  openOrderCount(userId: number): number {
    return Number((this.db.prepare("SELECT COUNT(*) AS n FROM stock_orders WHERE user_id = ? AND status = 'open'").get(userId) as { n: number }).n);
  }
  ordersOfUser(userId: number, limit: number): { id: number; company: string; side: "buy" | "sell"; shares: number; status: "open" | "filled" | "cancelled" | "rejected"; created_at: number; settled_at: number | null; price: number | null; note: string }[] {
    return this.db.prepare("SELECT id, company, side, shares, status, created_at, settled_at, price, note FROM stock_orders WHERE user_id = ? ORDER BY id DESC LIMIT ?").all(userId, limit) as never;
  }
  settleOrder(id: number, status: "filled" | "cancelled" | "rejected", at: number, price: number | null, note: string): void {
    this.db.prepare("UPDATE stock_orders SET status = ?, settled_at = ?, price = ?, note = ? WHERE id = ? AND status = 'open'").run(status, at, price, note, id);
  }
  dividendPaid(company: string, exDay: number): boolean {
    return this.db.prepare("SELECT 1 AS x FROM stock_dividends WHERE company = ? AND ex_day = ?").get(company, exDay) !== undefined;
  }
  recordDividend(d: { company: string; exDay: number; perShare: number; holders: number; gross: number; tax: number; paidAt: number }): void {
    this.db.prepare("INSERT INTO stock_dividends (company, ex_day, per_share, holders, gross, tax, paid_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(d.company, d.exDay, d.perShare, d.holders, d.gross, d.tax, d.paidAt);
  }
  saveWealthSnapshot(userId: number, day: number, v: { cash: number; stakes: number; stocks: number; corporate: number; total: number }): void {
    this.db
      .prepare("INSERT INTO wealth_snapshots (user_id, day, cash, stakes, stocks, corporate, total) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, day) DO UPDATE SET cash = excluded.cash, stakes = excluded.stakes, stocks = excluded.stocks, corporate = excluded.corporate, total = excluded.total")
      .run(userId, day, v.cash, v.stakes, v.stocks, v.corporate, v.total);
  }
  hasWealthSnapshot(userId: number, day: number): boolean {
    return this.db.prepare("SELECT 1 AS x FROM wealth_snapshots WHERE user_id = ? AND day = ?").get(userId, day) !== undefined;
  }
  /** 資產快照（舊的在前），最多 limit 天 */
  wealthSnapshots(userId: number, limit: number): { day: number; cash: number; stakes: number; stocks: number; corporate: number; total: number }[] {
    const rows = this.db.prepare("SELECT day, cash, stakes, stocks, corporate, total FROM wealth_snapshots WHERE user_id = ? ORDER BY day DESC LIMIT ?").all(userId, limit) as never as { day: number; cash: number; stakes: number; stocks: number; corporate: number; total: number }[];
    return rows.reverse();
  }

  // ── 股份出價
  addOffer(o: { mallId: number; fromId: number; toId: number; shares: number; price: number; expiresAt: number }): number {
    const r = this.db
      .prepare("INSERT INTO share_offers (mall_id, from_id, to_id, shares, price, expires_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(o.mallId, o.fromId, o.toId, o.shares, o.price, o.expiresAt);
    return Number(r.lastInsertRowid);
  }
  offerById(id: number): { id: number; mall_id: number; from_id: number; to_id: number; shares: number; price: number; expires_at: number } | undefined {
    return this.db.prepare("SELECT * FROM share_offers WHERE id = ?").get(id) as never;
  }
  /** 和這位玩家有關（他出價或被出價）的有效出價；過期的順手清掉 */
  offersOfUser(mallId: number, userId: number, now: number): { id: number; from_id: number; from_name: string; to_id: number; to_name: string; shares: number; price: number; expires_at: number }[] {
    this.db.prepare("DELETE FROM share_offers WHERE expires_at <= ?").run(now);
    return this.db
      .prepare(
        `SELECT o.id, o.from_id, f.display_name AS from_name, o.to_id, t.display_name AS to_name, o.shares, o.price, o.expires_at
         FROM share_offers o JOIN users f ON f.id = o.from_id JOIN users t ON t.id = o.to_id
         WHERE o.mall_id = ? AND (o.from_id = ? OR o.to_id = ?) ORDER BY o.id`,
      )
      .all(mallId, userId, userId) as never;
  }
  openOfferCount(mallId: number, fromId: number, now: number): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM share_offers WHERE mall_id = ? AND from_id = ? AND expires_at > ?").get(mallId, fromId, now) as { n: number }).n;
  }
  deleteOffer(id: number): void {
    this.db.prepare("DELETE FROM share_offers WHERE id = ?").run(id);
  }
  /** 留下一筆離開紀錄（成員離開，或持股掉到關係企業門檻以下時；關係企業的判斷會把剛離開的人也算進去） */
  addTrail(mallId: number, userId: number, now: number): void {
    this.db.prepare("INSERT INTO membership_trail (mall_id, user_id, left_at) VALUES (?, ?, ?)").run(mallId, userId, now);
  }
  setOwner(mallId: number, userId: number, owner: boolean): void {
    this.db.prepare("UPDATE memberships SET is_owner = ? WHERE mall_id = ? AND user_id = ?").run(owner ? 1 : 0, mallId, userId);
  }
  renameMall(mallId: number, name: string): void {
    this.db.prepare("UPDATE malls SET name = ? WHERE id = ?").run(name, mallId);
  }
  deleteMall(mallId: number): void {
    for (const t of ["holding_basis", "mall_exec"]) this.db.prepare(`DELETE FROM ${t} WHERE mall_id = ?`).run(mallId);
    this.db.prepare("DELETE FROM resolution_votes WHERE resolution_id IN (SELECT id FROM resolutions WHERE mall_id = ?)").run(mallId);
    this.db.prepare("DELETE FROM resolutions WHERE mall_id = ?").run(mallId);
    this.db.prepare("INSERT OR REPLACE INTO deleted_malls (mall_id, name, sandbox, deleted_at) SELECT id, name, sandbox, ? FROM malls WHERE id = ?").run(Date.now(), mallId);
    this.db.prepare("DELETE FROM malls WHERE id = ?").run(mallId);
  }
  /** 管理室顯示用：現存商場的名稱，或解散前的名稱；舊資料沒留下名稱就照實說 */
  mallDisplayName(mallId: number): string {
    const live = this.mallById(mallId)?.name;
    if (live !== undefined) return live;
    const old = this.db.prepare("SELECT name FROM deleted_malls WHERE mall_id = ?").get(mallId) as { name: string } | undefined;
    return old ? `${old.name}（已解散）` : `（已解散 #${mallId}，沒有留下名稱）`;
  }
  /** 平衡數據裡出現過的所有商場 */
  balanceMallIds(): number[] {
    return (this.db.prepare("SELECT DISTINCT mall_id AS id FROM balance_daily ORDER BY mall_id").all() as { id: number }[]).map((r) => r.id);
  }
  allUsers(): { id: number; username: string; display_name: string; created_at: number; role: UserRole; last_seen_at: number }[] {
    return this.db.prepare("SELECT id, username, display_name, created_at, role, last_seen_at FROM users ORDER BY id").all() as never;
  }
  /** hq＝集團本部：資料表上標 sandbox 只是為了不進世界（名錄、競爭），不是測試商場 */
  allMalls(): { id: number; name: string; created_at: number; members: number; sandbox: number; hq: number }[] {
    return this.db
      .prepare("SELECT m.id, m.name, m.created_at, m.sandbox, m.hq_group IS NOT NULL AS hq, (SELECT COUNT(*) FROM memberships x WHERE x.mall_id = m.id) AS members FROM malls m ORDER BY m.id")
      .all() as never;
  }
  isSandbox(mallId: number): boolean {
    const r = this.db.prepare("SELECT sandbox FROM malls WHERE id = ?").get(mallId) as { sandbox: number } | undefined;
    return r?.sandbox === 1;
  }
  setSandbox(mallId: number, on: boolean): void {
    this.db.prepare("UPDATE malls SET sandbox = ? WHERE id = ?").run(on ? 1 : 0, mallId);
  }
  removeDirectory(mallId: number): void {
    this.db.prepare("DELETE FROM mall_directory WHERE mall_id = ?").run(mallId);
  }

  /** 玩家對 NPC 商場出手的紀錄（編號大於 afterId），NPC 回敬用 */
  attacksAgainstNpcs(afterId: number): { id: number; ts: number; attacker: number; target_key: string; persona: string }[] {
    return this.db.prepare("SELECT id, ts, attacker, target_key, persona FROM attacks WHERE id > ? AND target_key LIKE 'n:%' ORDER BY id LIMIT 50").all(afterId) as never;
  }

  /** 真人玩家的暱稱（風格校正用，只取字種與長度統計，不外送） */
  realDisplayNames(): string[] {
    return (this.db.prepare("SELECT display_name FROM users WHERE role = 'player' AND last_seen_at > 0 LIMIT 2000").all() as { display_name: string }[]).map((r) => r.display_name);
  }
  /** 真人玩家（排除管理者、虛擬玩家、測試帳號）的註冊與最後上線時間：留存追蹤用 */
  realPlayerSpans(): { created_at: number; last_seen_at: number }[] {
    return this.db
      .prepare("SELECT created_at, last_seen_at FROM users WHERE role = 'player' AND last_seen_at > 0 AND id NOT IN (SELECT ms.user_id FROM memberships ms JOIN malls m ON m.id = ms.mall_id WHERE m.sandbox = 1)")
      .all() as never;
  }
  /** 對虛擬商場出手的紀錄（編號大於 afterId），回敬用 */
  attacksAgainstMalls(afterId: number, mallIds: number[]): { id: number; ts: number; attacker: number; target_key: string; persona: string }[] {
    if (mallIds.length === 0) return [];
    const marks = mallIds.map(() => "?").join(",");
    return this.db.prepare(`SELECT id, ts, attacker, target_key, persona FROM attacks WHERE id > ? AND target_key IN (${marks}) ORDER BY id LIMIT 50`).all(afterId, ...mallIds.map((id) => `m:${id}`)) as never;
  }
  /** 虛擬商場收到的資金贈與（編號大於 afterId），回禮用 */
  fundsGiftsToMalls(afterId: number, mallIds: number[]): { id: number; ts: number; from_mall: number; to_mall: number; amount: number }[] {
    if (mallIds.length === 0) return [];
    const marks = mallIds.map(() => "?").join(",");
    return this.db.prepare(`SELECT id, ts, from_mall, to_mall, amount FROM trades WHERE id > ? AND kind = 'funds' AND to_mall IN (${marks}) ORDER BY id LIMIT 50`).all(afterId, ...mallIds) as never;
  }

  // ── NPC 商場：覆寫與動態
  npcOverrideRows(): { npc_id: string; json: string; expires_at: number; updated_at: number }[] {
    return this.db.prepare("SELECT npc_id, json, expires_at, updated_at FROM npc_overrides").all() as never;
  }
  setNpcOverride(npcId: string, json: string, expiresAt: number, now: number): void {
    this.db
      .prepare("INSERT INTO npc_overrides (npc_id, json, expires_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(npc_id) DO UPDATE SET json = excluded.json, expires_at = excluded.expires_at, updated_at = excluded.updated_at")
      .run(npcId, json, expiresAt, now);
  }
  clearNpcOverride(npcId: string): void {
    this.db.prepare("DELETE FROM npc_overrides WHERE npc_id = ?").run(npcId);
  }
  addNpcAction(e: { ts: number; npcId: string; action: string; targetKey: string; detail: string; manual: boolean }): void {
    this.db.prepare("INSERT INTO npc_actions (ts, npc_id, action, target_key, detail, manual) VALUES (?, ?, ?, ?, ?, ?)").run(e.ts, e.npcId, e.action, e.targetKey, e.detail, e.manual ? 1 : 0);
  }
  npcActions(limit: number, npcId?: string): { id: number; ts: number; npc_id: string; action: string; target_key: string; detail: string; manual: number }[] {
    return this.db
      .prepare("SELECT id, ts, npc_id, action, target_key, detail, manual FROM npc_actions WHERE (? IS NULL OR npc_id = ?) ORDER BY id DESC LIMIT ?")
      .all(npcId ?? null, npcId ?? null, limit) as never;
  }
  npcActionCount(npcId: string, action: string | null, since: number): number {
    return Number((this.db.prepare("SELECT COUNT(*) AS n FROM npc_actions WHERE npc_id = ? AND (? IS NULL OR action = ?) AND ts > ?").get(npcId, action, action, since) as { n: number }).n);
  }

  // ── 營運指標
  activePlayersSince(since: number): number {
    return Number((this.db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'player' AND last_seen_at >= ?").get(since) as { n: number }).n);
  }
  newPlayersSince(since: number): number {
    return Number((this.db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'player' AND created_at >= ?").get(since) as { n: number }).n);
  }
  countPlayers(): number {
    return Number((this.db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'player'").get() as { n: number }).n);
  }
  countRealMalls(): number {
    return Number((this.db.prepare("SELECT COUNT(*) AS n FROM malls WHERE sandbox = 0").get() as { n: number }).n);
  }
  addSample(s: { ts: number; online_users: number; online_malls: number; ws_conns: number; active_24h: number; active_7d: number; users_total: number; malls_total: number; requests: number; errors: number; commands: number; npc_actions: number; tick_ms: number; loop_lag_ms: number; rss_mb: number; heap_mb: number; uptime_s: number }): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO metrics_samples (ts, online_users, online_malls, ws_conns, active_24h, active_7d, users_total, malls_total, requests, errors, commands, npc_actions, tick_ms, loop_lag_ms, rss_mb, heap_mb, uptime_s)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(s.ts, s.online_users, s.online_malls, s.ws_conns, s.active_24h, s.active_7d, s.users_total, s.malls_total, s.requests, s.errors, s.commands, s.npc_actions, s.tick_ms, s.loop_lag_ms, s.rss_mb, s.heap_mb, s.uptime_s);
  }
  samples(from: number, to: number, limit: number): Record<string, number>[] {
    return this.db.prepare("SELECT * FROM metrics_samples WHERE ts >= ? AND ts < ? ORDER BY ts LIMIT ?").all(from, to, limit) as never;
  }
  // ── 平衡分析：每座商場每個遊戲日一列（永久保存）
  lastBalanceDay(mallId: number): number {
    const r = this.db.prepare("SELECT MAX(day) AS d FROM balance_daily WHERE mall_id = ?").get(mallId) as { d: number | null };
    return r.d ?? -1;
  }
  addBalanceDay(r: BalanceRow): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO balance_daily (mall_id, day, recorded_at, level, shops, members, funds, revenue, profit, purchases, fixed, groups, units, walkouts, lost_capacity, stockouts, price_walks, local_rep, tourist_heat, avg_sat, price_ratio, detail_json, extra_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(r.mall_id, r.day, r.recorded_at, r.level, r.shops, r.members, r.funds, r.revenue, r.profit, r.purchases, r.fixed, r.groups, r.units, r.walkouts, r.lost_capacity, r.stockouts, r.price_walks, r.local_rep, r.tourist_heat, r.avg_sat, r.price_ratio, r.detail_json, r.extra_json ?? "{}");
  }
  // ── 商場資金流水
  addMallFlows(mallId: number, flows: { t: number; k: string; a: number; n?: number; note?: string; by?: string }[]): void {
    const ins = this.db.prepare("INSERT INTO mall_flows (mall_id, tick, label, amount, n, note, by_name) VALUES (?, ?, ?, ?, ?, ?, ?)");
    for (const f of flows) ins.run(mallId, f.t, f.k, f.a, f.n ?? 1, f.note ?? "", f.by ?? "");
    // 每座商場只留最近 5000 筆
    this.db.prepare("DELETE FROM mall_flows WHERE mall_id = ? AND id <= (SELECT MAX(id) - 5000 FROM mall_flows WHERE mall_id = ?)").run(mallId, mallId);
  }
  mallFlows(mallId: number, limit: number): { tick: number; label: string; amount: number; n: number; note: string; by_name: string }[] {
    return this.db.prepare("SELECT tick, label, amount, n, note, by_name FROM mall_flows WHERE mall_id = ? ORDER BY id DESC LIMIT ?").all(mallId, limit) as never;
  }
  balanceRows(fromDay: number, toDay: number, mallId?: number): BalanceRow[] {
    return this.db
      .prepare(`SELECT * FROM balance_daily WHERE day >= ? AND day <= ? ${mallId ? "AND mall_id = ?" : ""} ORDER BY day, mall_id`)
      .all(...(mallId ? [fromDay, toDay, mallId] : [fromDay, toDay])) as never;
  }
  pruneSamples(before: number): void {
    this.db.prepare("DELETE FROM metrics_samples WHERE ts < ?").run(before);
  }
  upsertDaily(day: string, d: { dau: number; newUsers: number; online: number; ws: number; requests: number; errors: number; commands: number; npcActions: number; tickMs: number }): void {
    this.db
      .prepare(
        `INSERT INTO daily_stats (day, dau, new_users, peak_online, peak_ws, requests, errors, commands, npc_actions, max_tick_ms, samples)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
         ON CONFLICT(day) DO UPDATE SET dau = MAX(dau, excluded.dau), new_users = excluded.new_users,
           peak_online = MAX(peak_online, excluded.peak_online), peak_ws = MAX(peak_ws, excluded.peak_ws),
           requests = requests + excluded.requests, errors = errors + excluded.errors, commands = commands + excluded.commands,
           npc_actions = npc_actions + excluded.npc_actions, max_tick_ms = MAX(max_tick_ms, excluded.max_tick_ms), samples = samples + 1`,
      )
      .run(day, d.dau, d.newUsers, d.online, d.ws, d.requests, d.errors, d.commands, d.npcActions, d.tickMs);
  }
  dailyStats(limit: number): Record<string, number | string>[] {
    return this.db.prepare("SELECT * FROM daily_stats ORDER BY day DESC LIMIT ?").all(limit) as never;
  }
  dailyStatsBetween(fromDay: string, toDay: string): Record<string, number | string>[] {
    return this.db.prepare("SELECT * FROM daily_stats WHERE day >= ? AND day <= ? ORDER BY day").all(fromDay, toDay) as never;
  }

  // ── 稽核紀錄
  addAudit(e: { ts: number; actorId: number | null; actorName: string; action: string; target: string; detail: unknown; ip: string }): number {
    const r = this.db
      .prepare("INSERT INTO audit_log (ts, actor_id, actor_name, action, target, detail, ip) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(e.ts, e.actorId, e.actorName, e.action, e.target, JSON.stringify(e.detail ?? {}), e.ip);
    return Number(r.lastInsertRowid);
  }
  audit(q: { limit: number; before?: number; action?: string; actor?: string; since?: number; until?: number }): AuditRow[] {
    return this.db
      .prepare(
        `SELECT id, ts, actor_id, actor_name, action, target, detail, ip FROM audit_log
         WHERE (? IS NULL OR id < ?) AND (? IS NULL OR action LIKE ?) AND (? IS NULL OR actor_name = ?) AND (? IS NULL OR ts >= ?) AND (? IS NULL OR ts < ?)
         ORDER BY id DESC LIMIT ?`,
      )
      .all(q.before ?? null, q.before ?? null, q.action ?? null, `${q.action ?? ""}%`, q.actor ?? null, q.actor ?? null, q.since ?? null, q.since ?? null, q.until ?? null, q.until ?? null, q.limit) as unknown as AuditRow[];
  }

  // ── 跨商場世界：公開名錄、賽季、信箱
  upsertDirectory(row: { mallId: number; name: string; level: number; stars: number; score: number; localRep: number; touristHeat: number; revenue30: number; shops: number; topCategory: string; stockouts: number; stockoutCats?: string[]; groupName?: string; createdAt: number; updatedAt: number }): void {
    this.db
      .prepare(
        `INSERT INTO mall_directory (mall_id, name, level, stars, score, local_rep, tourist_heat, revenue30, shops, top_category, stockouts, stockout_cats, group_name, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(mall_id) DO UPDATE SET name = excluded.name, level = excluded.level, stars = excluded.stars, score = excluded.score,
           local_rep = excluded.local_rep, tourist_heat = excluded.tourist_heat, revenue30 = excluded.revenue30, shops = excluded.shops,
           top_category = excluded.top_category, stockouts = excluded.stockouts, stockout_cats = excluded.stockout_cats, group_name = excluded.group_name, created_at = excluded.created_at, updated_at = excluded.updated_at`,
      )
      .run(row.mallId, row.name, row.level, row.stars, row.score, row.localRep, row.touristHeat, row.revenue30, row.shops, row.topCategory, row.stockouts, (row.stockoutCats ?? []).join(","), row.groupName ?? "", row.createdAt, row.updatedAt);
  }
  directoryRows(): { mall_id: number; name: string; level: number; stars: number; score: number; local_rep: number; tourist_heat: number; revenue30: number; shops: number; top_category: string; stockouts: number; stockout_cats: string; group_name: string; created_at: number; updated_at: number }[] {
    return this.db.prepare("SELECT * FROM mall_directory ORDER BY mall_id").all() as never;
  }
  seasonResult(season: number): string | null {
    const r = this.db.prepare("SELECT result_json FROM seasons WHERE season = ?").get(season) as { result_json: string } | undefined;
    return r?.result_json ?? null;
  }
  saveSeason(season: number, settledAt: number, json: string): boolean {
    return Number(this.db.prepare("INSERT OR IGNORE INTO seasons (season, settled_at, result_json) VALUES (?, ?, ?)").run(season, settledAt, json).changes) > 0;
  }
  latestSeasons(limit: number): { season: number; settled_at: number; result_json: string }[] {
    return this.db.prepare("SELECT season, settled_at, result_json FROM seasons ORDER BY season DESC LIMIT ?").all(limit) as never;
  }
  /**
   * 寄一封信。atTick（伺服器 tick）有值＝這封信對商場生效的時間點：商場自己的時鐘模擬到那個 tick 才套用，
   * 落後的商場不會把效果套在自己的過去；沒給＝商場下一次同步時立刻套用（賽季獎勵、通知等不帶時間長度的信）。
   */
  addMail(toMall: number, kind: string, payload: unknown, createdAt: number, deliverAt: number, atTick: number | null = null): number {
    const r = this.db.prepare("INSERT INTO mall_mailbox (to_mall, kind, payload, created_at, deliver_at, at_tick) VALUES (?, ?, ?, ?, ?, ?)").run(toMall, kind, JSON.stringify(payload), createdAt, deliverAt, atTick);
    return Number(r.lastInsertRowid);
  }
  /** 立刻生效的信（沒有 at_tick）：真實時間已到 */
  dueMail(toMall: number, now: number): { id: number; kind: string; payload: Record<string, unknown> }[] {
    const rows = this.db.prepare("SELECT id, kind, payload FROM mall_mailbox WHERE to_mall = ? AND status = 'pending' AND at_tick IS NULL AND deliver_at <= ? ORDER BY id LIMIT 50").all(toMall, now) as { id: number; kind: string; payload: string }[];
    return rows.map((r) => ({ id: r.id, kind: r.kind, payload: JSON.parse(r.payload) as Record<string, unknown> }));
  }
  /** 帶 at_tick 的信：真實時間已到、而且商場能走到的 tick（upToTick）已經到達它的生效時間；依生效時間排序 */
  dueTimedMail(toMall: number, now: number, upToTick: number): { id: number; kind: string; payload: Record<string, unknown>; atTick: number }[] {
    const rows = this.db
      .prepare("SELECT id, kind, payload, at_tick FROM mall_mailbox WHERE to_mall = ? AND status = 'pending' AND at_tick IS NOT NULL AND at_tick <= ? AND deliver_at <= ? ORDER BY at_tick, id LIMIT 50")
      .all(toMall, upToTick, now) as { id: number; kind: string; payload: string; at_tick: number }[];
    return rows.map((r) => ({ id: r.id, kind: r.kind, payload: JSON.parse(r.payload) as Record<string, unknown>, atTick: r.at_tick }));
  }

  // ── 伺服器基準時間
  private serverClockCache: ServerClock | null = null;
  /** 資料庫裡有沒有存過伺服器時鐘（新資料庫第一次啟動時沒有） */
  hasServerClock(): boolean {
    return this.db.prepare("SELECT 1 AS x FROM server_clock WHERE id = 1").get() !== undefined;
  }
  /** 伺服器基準時鐘；還沒存過就用預設錨點 */
  serverClock(): ServerClock {
    if (this.serverClockCache) return this.serverClockCache;
    const r = this.db.prepare("SELECT anchor_real_ms, anchor_tick FROM server_clock WHERE id = 1").get() as { anchor_real_ms: number; anchor_tick: number } | undefined;
    this.serverClockCache = r ? { anchorRealMs: r.anchor_real_ms, anchorTick: r.anchor_tick } : DEFAULT_SERVER_CLOCK;
    return this.serverClockCache;
  }
  setServerClock(sc: ServerClock): void {
    this.db
      .prepare("INSERT INTO server_clock (id, anchor_real_ms, anchor_tick) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET anchor_real_ms = excluded.anchor_real_ms, anchor_tick = excluded.anchor_tick")
      .run(Math.round(sc.anchorRealMs), Math.round(sc.anchorTick));
    this.serverClockCache = { anchorRealMs: Math.round(sc.anchorRealMs), anchorTick: Math.round(sc.anchorTick) };
  }
  /** 真實時間 → 伺服器基準 tick */
  serverTick(nowMs: number): number {
    return serverTickAt(nowMs, this.serverClock());
  }
  /** 目前所有「非測試」商場裡最大的 tick（第一次啟用伺服器時鐘時，用它當起點，確保沒有商場領先）；沒有商場回傳 null */
  maxMallTick(): number | null {
    const r = this.db.prepare("SELECT MAX(s.tick) AS t FROM mall_state s JOIN malls m ON m.id = s.mall_id WHERE m.sandbox = 0").get() as { t: number | null } | undefined;
    return r?.t ?? null;
  }
  markMailDelivered(ids: number[]): void {
    const st = this.db.prepare("UPDATE mall_mailbox SET status = 'delivered' WHERE id = ?");
    for (const id of ids) st.run(id);
  }
  pendingMailCount(toMall: number): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM mall_mailbox WHERE to_mall = ? AND status = 'pending'").get(toMall) as { n: number }).n;
  }

  // ── 聯名協議
  addAlliance(a: string, b: string, status: string, createdAt: number, expiresAt: number, startedAt: number | null, endsAt: number | null): number {
    const r = this.db.prepare("INSERT INTO alliances (a_key, b_key, status, created_at, expires_at, started_at, ends_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(a, b, status, createdAt, expiresAt, startedAt, endsAt);
    return Number(r.lastInsertRowid);
  }
  allianceById(id: number): unknown {
    return this.db.prepare("SELECT * FROM alliances WHERE id = ?").get(id);
  }
  alliancesOf(key: string, statuses: string[]): unknown[] {
    const marks = statuses.map(() => "?").join(",");
    return this.db.prepare(`SELECT * FROM alliances WHERE (a_key = ? OR b_key = ?) AND status IN (${marks}) ORDER BY id`).all(key, key, ...statuses);
  }
  alliancesByStatus(status: string): unknown[] {
    return this.db.prepare("SELECT * FROM alliances WHERE status = ? ORDER BY id").all(status);
  }
  setAllianceStatus(id: number, status: string): void {
    this.db.prepare("UPDATE alliances SET status = ? WHERE id = ?").run(status, id);
  }
  activateAlliance(id: number, startedAt: number, endsAt: number): void {
    this.db.prepare("UPDATE alliances SET status = 'active', started_at = ?, ends_at = ? WHERE id = ?").run(startedAt, endsAt, id);
  }
  setAllianceJoint(id: number, at: number): void {
    this.db.prepare("UPDATE alliances SET last_joint_at = ? WHERE id = ?").run(at, id);
  }

  // ── 貿易紀錄
  addTrade(ts: number, from: number, to: number, kind: string, amount: number, detail = ""): void {
    this.db.prepare("INSERT INTO trades (ts, from_mall, to_mall, kind, amount, detail) VALUES (?, ?, ?, ?, ?, ?)").run(ts, from, to, kind, amount, detail);
  }
  /** 這一對商場（有方向）在某時間之後的轉出總量與筆數 */
  tradeSince(from: number, to: number, kind: string, since: number): { total: number; n: number } {
    const r = this.db.prepare("SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS n FROM trades WHERE from_mall = ? AND to_mall = ? AND kind = ? AND ts > ?").get(from, to, kind, since) as { total: number; n: number };
    return { total: Number(r.total), n: Number(r.n) };
  }
  /** 某座商場在某時間之後，從這些商場收到的資金／貨物總量（防「繞一圈」轉移用） */
  tradeReceivedFrom(to: number, fromIds: number[], kind: string, since: number): number {
    if (fromIds.length === 0) return 0;
    const marks = fromIds.map(() => "?").join(",");
    const r = this.db
      .prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM trades WHERE to_mall = ? AND kind = ? AND ts > ? AND from_mall IN (${marks})`)
      .get(to, kind, since, ...fromIds) as { total: number };
    return Number(r.total);
  }
  /** 一座商場為轉出方，某時間之後有幾筆（不分對象）：救援加成用 */
  tradeCountFrom(from: number, kind: string, since: number): number {
    return Number((this.db.prepare("SELECT COUNT(*) AS n FROM trades WHERE from_mall = ? AND kind = ? AND ts > ?").get(from, kind, since) as { n: number }).n);
  }
  recentTrades(limit: number): { id: number; ts: number; from_mall: number; to_mall: number; kind: string; amount: number; detail: string }[] {
    return this.db.prepare("SELECT * FROM trades ORDER BY id DESC LIMIT ?").all(limit) as never;
  }

  // ── 刺探其他商場
  setScout(mall: number, targetKey: string, until: number): void {
    this.db.prepare("INSERT INTO scouts (mall_id, target_key, until_ms) VALUES (?, ?, ?) ON CONFLICT(mall_id, target_key) DO UPDATE SET until_ms = excluded.until_ms").run(mall, targetKey, until);
  }
  scoutsOf(mall: number, now: number): Record<string, number> {
    const rows = this.db.prepare("SELECT target_key, until_ms FROM scouts WHERE mall_id = ? AND until_ms > ?").all(mall, now) as { target_key: string; until_ms: number }[];
    return Object.fromEntries(rows.map((r) => [r.target_key, Number(r.until_ms)]));
  }

  // ── 商戰搶客紀錄
  addAttack(ts: number, attacker: number, targetKey: string, persona: string): void {
    this.db.prepare("INSERT INTO attacks (ts, attacker, target_key, persona) VALUES (?, ?, ?, ?)").run(ts, attacker, targetKey, persona);
  }
  attacksOn(targetKey: string, since: number): { n: number; last: number } {
    const r = this.db.prepare("SELECT COUNT(*) AS n, COALESCE(MAX(ts), 0) AS last FROM attacks WHERE target_key = ? AND ts > ?").get(targetKey, since) as { n: number; last: number };
    return { n: Number(r.n), last: Number(r.last) };
  }
  attacksBy(attacker: number, since: number): { n: number; last: number } {
    const r = this.db.prepare("SELECT COUNT(*) AS n, COALESCE(MAX(ts), 0) AS last FROM attacks WHERE attacker = ? AND ts > ?").get(attacker, since) as { n: number; last: number };
    return { n: Number(r.n), last: Number(r.last) };
  }
  // ── 管理室「暗潮」：最近的出手紀錄（唯讀）
  covertIncidents(limit: number): { id: number; ts: number; kind: string; attacker: number; user_name: string | null; target_key: string; cost: number; caught: number; solve_at: number; done: number; asked: number; scale: number; result: string }[] {
    return this.db.prepare("SELECT i.id, i.ts, i.kind, i.attacker, u.username AS user_name, i.target_key, i.cost, i.caught, i.solve_at, i.done, i.asked, i.scale, i.result FROM incidents i LEFT JOIN users u ON u.id = i.user_id ORDER BY i.ts DESC, i.id DESC LIMIT ?").all(limit) as never;
  }
  covertAttacks(limit: number): { id: number; ts: number; attacker: number; target_key: string; persona: string }[] {
    return this.db.prepare("SELECT id, ts, attacker, target_key, persona FROM attacks ORDER BY ts DESC, id DESC LIMIT ?").all(limit) as never;
  }

  // ── 暗潮湧動的出手紀錄
  addIncident(i: { ts: number; kind: string; attacker: number; userId: number; targetKey: string; cost: number; caught: boolean; solveAt: number }): number {
    const r = this.db.prepare("INSERT INTO incidents (ts, kind, attacker, user_id, target_key, cost, caught, solve_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(i.ts, i.kind, i.attacker, i.userId, i.targetKey, i.cost, i.caught ? 1 : 0, i.solveAt);
    return Number(r.lastInsertRowid);
  }
  /** 鬧場：規模另外記；還沒收場的案件等對方商場回報結果 */
  setIncidentScale(id: number, scale: number): void {
    this.db.prepare("UPDATE incidents SET scale = ? WHERE id = ?").run(scale, id);
  }
  rowdyOpen(): { id: number; ts: number; attacker: number; target_key: string; scale: number }[] {
    return this.db.prepare("SELECT id, ts, attacker, target_key, scale FROM incidents WHERE kind = 'rowdy' AND result = '' ORDER BY id LIMIT 100").all() as never;
  }
  settleRowdy(id: number, result: string, caught: boolean, solveAt: number): void {
    this.db.prepare("UPDATE incidents SET result = ?, caught = ?, solve_at = ? WHERE id = ?").run(result, caught ? 1 : 0, solveAt, id);
  }
  incidentsDue(now: number): { id: number; kind: string; attacker: number; target_key: string; cost: number; caught: number; user_id: number; result: string }[] {
    return this.db.prepare("SELECT id, kind, attacker, target_key, cost, caught, user_id, result FROM incidents WHERE done = 0 AND solve_at > 0 AND solve_at <= ? ORDER BY id LIMIT 100").all(now) as never;
  }
  /** 期限內還沒追查過、也還沒結案的匿名攻擊（爆料與負評水軍），最新的一件 */
  openAttack(targetKey: string, since: number): { id: number; solve_at: number } | undefined {
    return this.db.prepare("SELECT id, solve_at FROM incidents WHERE target_key = ? AND kind IN ('smear', 'troll') AND asked = 0 AND done = 0 AND ts > ? ORDER BY id DESC LIMIT 1").get(targetKey, since) as never;
  }
  askIncident(id: number, solveAt: number): void {
    this.db.prepare("UPDATE incidents SET asked = 1, solve_at = ? WHERE id = ?").run(solveAt, id);
  }
  /** 查出對方漏稅、還沒檢舉的那次查帳 */
  openProbe(attacker: number, targetKey: string, since: number): { id: number } | undefined {
    return this.db.prepare("SELECT id FROM incidents WHERE attacker = ? AND target_key = ? AND kind = 'probe' AND caught = 1 AND done = 1 AND asked = 0 AND ts > ? ORDER BY id DESC LIMIT 1").get(attacker, targetKey, since) as never;
  }
  lastIncident(attacker: number, targetKey: string, kind: string, since: number): { ts: number; caught: boolean } | null {
    const r = this.db.prepare("SELECT ts, caught FROM incidents WHERE attacker = ? AND target_key = ? AND kind = ? AND ts > ? ORDER BY ts DESC LIMIT 1").get(attacker, targetKey, kind, since) as { ts: number; caught: number } | undefined;
    return r ? { ts: Number(r.ts), caught: !!r.caught } : null;
  }
  countIncidents(attacker: number, kind: string, since: number): number {
    return Number((this.db.prepare("SELECT COUNT(*) AS n FROM incidents WHERE attacker = ? AND kind = ? AND ts > ?").get(attacker, kind, since) as { n: number }).n);
  }
  /** 這個對象最近一件某種案子：solve_at＝回報時間、done＝有結果了沒、scale＝查帳查到的階級 */
  latestCase(attacker: number, targetKey: string, kind: string, since: number): { solve_at: number; done: number; scale: number } | undefined {
    return this.db.prepare("SELECT solve_at, done, scale FROM incidents WHERE attacker = ? AND target_key = ? AND kind = ? AND ts > ? ORDER BY id DESC LIMIT 1").get(attacker, targetKey, kind, since) as never;
  }
  /** 還在進行中的同類案子（用來算名額） */
  pendingCases(attacker: number, kind: string): string[] {
    return (this.db.prepare("SELECT target_key FROM incidents WHERE attacker = ? AND kind = ? AND done = 0").all(attacker, kind) as { target_key: string }[]).map((r) => r.target_key);
  }
  closeIncident(id: number): void {
    this.db.prepare("UPDATE incidents SET done = 1 WHERE id = ?").run(id);
  }
  /** 最近有被打到的對象（算保護期用） */
  recentAttackTargets(since: number): { target_key: string; last: number }[] {
    return this.db.prepare("SELECT target_key, MAX(ts) AS last FROM attacks WHERE ts > ? GROUP BY target_key").all(since) as never;
  }

  // ── 合資事業（jv_deals）：握手與時間；錢與持分在兩邊商場的狀態裡
  addJv(op: number, partner: number, kind: string, sharePct: number, capital: number, now: number, expiresAt: number): number {
    const r = this.db.prepare("INSERT INTO jv_deals (op_mall, partner_mall, kind, share_pct, capital, status, created_at, expires_at) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)").run(op, partner, kind, sharePct, capital, now, expiresAt);
    return Number(r.lastInsertRowid);
  }
  jvById(id: number): JvRow | undefined {
    return this.db.prepare("SELECT * FROM jv_deals WHERE id = ?").get(id) as JvRow | undefined;
  }
  /** 這座商場參與的合資（邀請中、生效、解散中；不含已結束） */
  jvOpenOf(mallId: number): JvRow[] {
    return this.db.prepare("SELECT * FROM jv_deals WHERE (op_mall = ? OR partner_mall = ?) AND status IN ('pending','active','ending') ORDER BY id").all(mallId, mallId) as unknown as JvRow[];
  }
  /** 這座商場參與過的所有合資（含已結束，新的在前，給畫面歷史用） */
  jvAllOf(mallId: number, limit = 20): JvRow[] {
    return this.db.prepare("SELECT * FROM jv_deals WHERE op_mall = ? OR partner_mall = ? ORDER BY id DESC LIMIT ?").all(mallId, mallId, limit) as unknown as JvRow[];
  }
  /** 全服還在跑的合資（排程要處理逾時與分配寄信） */
  jvRunning(): JvRow[] {
    return this.db.prepare("SELECT * FROM jv_deals WHERE status IN ('pending','active','ending') ORDER BY id").all() as unknown as JvRow[];
  }
  setJv(id: number, patch: Partial<Pick<JvRow, "status" | "vkey" | "started_at" | "ended_at" | "end_by" | "end_deadline">>): void {
    const keys = Object.keys(patch) as (keyof typeof patch)[];
    if (keys.length === 0) return;
    this.db.prepare(`UPDATE jv_deals SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`).run(...keys.map((k) => patch[k] ?? null), id);
  }
  /** 這座商場最近一次發起合資的時間（冷卻用） */
  lastJvProposed(mallId: number): number {
    const r = this.db.prepare("SELECT MAX(created_at) AS t FROM jv_deals WHERE op_mall = ? AND status IN ('pending', 'active', 'ending', 'ended')").get(mallId) as { t: number | null };
    return r.t ?? 0;
  }

  // ── 事業出售（venture_sales）
  addSale(seller: number, buyer: number, vkey: string, kind: string, price: number, now: number, expiresAt: number): number {
    const r = this.db.prepare("INSERT INTO venture_sales (seller_mall, buyer_mall, vkey, kind, price, status, created_at, expires_at) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)").run(seller, buyer, vkey, kind, price, now, expiresAt);
    return Number(r.lastInsertRowid);
  }
  saleById(id: number): SaleRow | undefined {
    return this.db.prepare("SELECT * FROM venture_sales WHERE id = ?").get(id) as SaleRow | undefined;
  }
  salesOf(mallId: number, limit = 20): SaleRow[] {
    return this.db.prepare("SELECT * FROM venture_sales WHERE seller_mall = ? OR buyer_mall = ? ORDER BY id DESC LIMIT ?").all(mallId, mallId, limit) as unknown as SaleRow[];
  }
  salesPending(): SaleRow[] {
    return this.db.prepare("SELECT * FROM venture_sales WHERE status = 'pending' ORDER BY id").all() as unknown as SaleRow[];
  }
  setSale(id: number, status: SaleRow["status"], doneAt: number | null): void {
    this.db.prepare("UPDATE venture_sales SET status = ?, done_at = ? WHERE id = ?").run(status, doneAt, id);
  }

  // ── 藝人作品首發（media_deals）
  addMediaDeal(owner: number, vkey: string, workId: number, mallId: number, data: unknown, now: number, expiresAt: number): number {
    const r = this.db.prepare("INSERT INTO media_deals (owner_mall, vkey, work_id, mall_id, created_at, expires_at, data) VALUES (?, ?, ?, ?, ?, ?, ?)").run(owner, vkey, workId, mallId, now, expiresAt, JSON.stringify(data));
    return Number(r.lastInsertRowid);
  }
  mediaDealById(id: number): MediaDealRow | undefined {
    return this.db.prepare("SELECT * FROM media_deals WHERE id = ?").get(id) as MediaDealRow | undefined;
  }
  mediaDealsOf(mallId: number, limit = 40): MediaDealRow[] {
    return this.db.prepare("SELECT * FROM media_deals WHERE owner_mall = ? OR mall_id = ? ORDER BY id DESC LIMIT ?").all(mallId, mallId, limit) as unknown as MediaDealRow[];
  }
  mediaDealsByStatus(status: MediaDealRow["status"]): MediaDealRow[] {
    return this.db.prepare("SELECT * FROM media_deals WHERE status = ? ORDER BY id").all(status) as unknown as MediaDealRow[];
  }
  setMediaDeal(id: number, status: MediaDealRow["status"], data: unknown): void {
    this.db.prepare("UPDATE media_deals SET status = ?, data = ? WHERE id = ?").run(status, JSON.stringify(data), id);
  }
  expireMediaDeals(now: number): void {
    this.db.prepare("UPDATE media_deals SET status = 'expired' WHERE status = 'open' AND expires_at <= ?").run(now);
  }
  addMediaListing(dealId: number, mallId: number): void {
    this.db.prepare("INSERT INTO media_listings (deal_id, mall_id) VALUES (?, ?)").run(dealId, mallId);
  }
  mediaListing(dealId: number, mallId: number): { active: number } | undefined {
    return this.db.prepare("SELECT active FROM media_listings WHERE deal_id = ? AND mall_id = ?").get(dealId, mallId) as { active: number } | undefined;
  }
  /** 上架中的商場 */
  mediaListingMalls(dealId: number): number[] {
    return (this.db.prepare("SELECT mall_id FROM media_listings WHERE deal_id = ? AND active = 1 ORDER BY mall_id").all(dealId) as { mall_id: number }[]).map((r) => r.mall_id);
  }
  /** 這座商場目前上架中、還在上架期的作品 */
  mediaListedDeals(mallId: number): MediaDealRow[] {
    return this.db.prepare("SELECT d.* FROM media_deals d JOIN media_listings l ON l.deal_id = d.id WHERE l.mall_id = ? AND l.active = 1 AND d.status = 'listing' ORDER BY d.id").all(mallId) as unknown as MediaDealRow[];
  }
  removeMediaListing(dealId: number, mallId: number): void {
    this.db.prepare("UPDATE media_listings SET active = 0 WHERE deal_id = ? AND mall_id = ?").run(dealId, mallId);
  }
  // ── 自有品牌進駐（brand_entries）
  addBrandEntry(owner: number, vkey: string, brand: string, mallId: number, data: unknown, now: number, expiresAt: number): number {
    const r = this.db.prepare("INSERT INTO brand_entries (owner_mall, vkey, brand, mall_id, created_at, expires_at, data) VALUES (?, ?, ?, ?, ?, ?, ?)").run(owner, vkey, brand, mallId, now, expiresAt, JSON.stringify(data));
    return Number(r.lastInsertRowid);
  }
  brandEntryById(id: number): BrandEntryRow | undefined {
    return this.db.prepare("SELECT * FROM brand_entries WHERE id = ?").get(id) as BrandEntryRow | undefined;
  }
  brandEntriesOf(mallId: number, limit = 60): BrandEntryRow[] {
    return this.db.prepare("SELECT * FROM brand_entries WHERE owner_mall = ? OR mall_id = ? ORDER BY id DESC LIMIT ?").all(mallId, mallId, limit) as unknown as BrandEntryRow[];
  }
  setBrandEntry(id: number, status: BrandEntryRow["status"], doneAt: number | null, data: unknown, expiresAt?: number): void {
    this.db.prepare("UPDATE brand_entries SET status = ?, done_at = ?, data = ?, expires_at = COALESCE(?, expires_at) WHERE id = ?").run(status, doneAt, JSON.stringify(data), expiresAt ?? null, id);
  }
  brandEntriesByStatus(status: BrandEntryRow["status"]): BrandEntryRow[] {
    return this.db.prepare("SELECT * FROM brand_entries WHERE status = ? ORDER BY id").all(status) as unknown as BrandEntryRow[];
  }
  expireBrandEntries(now: number): void {
    this.db.prepare("UPDATE brand_entries SET status = 'expired', done_at = ? WHERE status = 'open' AND expires_at <= ?").run(now, now);
  }

  // ── 集團之間的往來（group_deals）
  addGroupDeal(type: GroupDealRow["type"], from: number, to: number, data: unknown, now: number, expiresAt: number): number {
    const r = this.db.prepare("INSERT INTO group_deals (type, from_mall, to_mall, status, created_at, expires_at, data) VALUES (?, ?, ?, 'pending', ?, ?, ?)").run(type, from, to, now, expiresAt, JSON.stringify(data));
    return Number(r.lastInsertRowid);
  }
  groupDealById(id: number): GroupDealRow | undefined {
    return this.db.prepare("SELECT * FROM group_deals WHERE id = ?").get(id) as GroupDealRow | undefined;
  }
  groupDealsOf(mallId: number, limit = 30): GroupDealRow[] {
    return this.db.prepare("SELECT * FROM group_deals WHERE from_mall = ? OR to_mall = ? ORDER BY id DESC LIMIT ?").all(mallId, mallId, limit) as unknown as GroupDealRow[];
  }
  groupDealsByStatus(...status: GroupDealRow["status"][]): GroupDealRow[] {
    const q = status.map(() => "?").join(",");
    return this.db.prepare(`SELECT * FROM group_deals WHERE status IN (${q}) ORDER BY id`).all(...status) as unknown as GroupDealRow[];
  }
  setGroupDeal(id: number, status: GroupDealRow["status"], doneAt: number | null, data?: unknown): void {
    if (data === undefined) this.db.prepare("UPDATE group_deals SET status = ?, done_at = ? WHERE id = ?").run(status, doneAt, id);
    else this.db.prepare("UPDATE group_deals SET status = ?, done_at = ?, data = ? WHERE id = ?").run(status, doneAt, JSON.stringify(data), id);
  }

  // ── 私鐵路線登記（rail_lines）：每條路線全服只有一個經營的事業
  railLineAll(): RailLineRow[] {
    return this.db.prepare("SELECT * FROM rail_lines ORDER BY line_id").all() as unknown as RailLineRow[];
  }
  railLineGet(line: string): RailLineRow | undefined {
    return this.db.prepare("SELECT * FROM rail_lines WHERE line_id = ?").get(line) as RailLineRow | undefined;
  }
  /** 登記；路線已經有人就丟錯（主鍵衝突） */
  railLineInsert(line: string, mall: number, vkey: string, now: number): void {
    this.db.prepare("INSERT INTO rail_lines (line_id, mall_id, vkey, since) VALUES (?, ?, ?, ?)").run(line, mall, vkey, now);
  }
  railLineDelete(line: string): void {
    this.db.prepare("DELETE FROM rail_lines WHERE line_id = ?").run(line);
  }

  // ── 關係值用的往來紀錄（唯讀；key 是 m:<商場編號> 或 n:<NPC>）
  relationEvents(a: string, b: string): { kind: "alliance" | "joint" | "trade" | "attack" | "ended"; ts: number }[] {
    const out: { kind: "alliance" | "joint" | "trade" | "attack" | "ended"; ts: number }[] = [];
    const al = this.db
      .prepare("SELECT started_at, last_joint_at FROM alliances WHERE ((a_key = ? AND b_key = ?) OR (a_key = ? AND b_key = ?)) AND started_at IS NOT NULL")
      .all(a, b, b, a) as { started_at: number; last_joint_at: number }[];
    for (const r of al) {
      out.push({ kind: "alliance", ts: Number(r.started_at) });
      if (Number(r.last_joint_at) > 0) out.push({ kind: "joint", ts: Number(r.last_joint_at) });
    }
    const idOf = (k: string): number | null => (k.startsWith("m:") ? Number(k.slice(2)) : null);
    const ia = idOf(a);
    const ib = idOf(b);
    if (ia !== null && ib !== null) {
      const tr = this.db.prepare("SELECT ts FROM trades WHERE (from_mall = ? AND to_mall = ?) OR (from_mall = ? AND to_mall = ?)").all(ia, ib, ib, ia) as { ts: number }[];
      for (const r of tr) out.push({ kind: "trade", ts: Number(r.ts) });
    }
    for (const [x, y] of [[ia, b], [ib, a]] as [number | null, string][]) {
      if (x === null) continue;
      const at = this.db.prepare("SELECT ts FROM attacks WHERE attacker = ? AND target_key = ?").all(x, y) as { ts: number }[];
      for (const r of at) out.push({ kind: "attack", ts: Number(r.ts) });
    }
    if (ia !== null && ib !== null) {
      // 合資：生效算一次聯名等級的加分；解散時發起解散的一方有「提前結束」扣分
      const jv = this.db.prepare("SELECT started_at, ended_at, end_by FROM jv_deals WHERE ((op_mall = ? AND partner_mall = ?) OR (op_mall = ? AND partner_mall = ?)) AND started_at IS NOT NULL").all(ia, ib, ib, ia) as { started_at: number; ended_at: number | null; end_by: number | null }[];
      for (const r of jv) {
        out.push({ kind: "alliance", ts: Number(r.started_at) });
        if (r.ended_at !== null && r.end_by !== null) out.push({ kind: "ended", ts: Number(r.ended_at) });
      }
    }
    return out;
  }
  /** 和這個對象有過往來的所有對象（聯名生效過、貿易過、搶客過） */
  relationPartners(key: string): string[] {
    const set = new Set<string>();
    for (const r of this.db.prepare("SELECT a_key, b_key FROM alliances WHERE (a_key = ? OR b_key = ?) AND started_at IS NOT NULL").all(key, key) as { a_key: string; b_key: string }[]) set.add(r.a_key === key ? r.b_key : r.a_key);
    if (key.startsWith("m:")) {
      const id = Number(key.slice(2));
      for (const r of this.db.prepare("SELECT from_mall, to_mall FROM trades WHERE from_mall = ? OR to_mall = ?").all(id, id) as { from_mall: number; to_mall: number }[]) set.add(`m:${r.from_mall === id ? r.to_mall : r.from_mall}`);
      for (const r of this.db.prepare("SELECT DISTINCT target_key FROM attacks WHERE attacker = ?").all(id) as { target_key: string }[]) set.add(r.target_key);
    }
    for (const r of this.db.prepare("SELECT DISTINCT attacker FROM attacks WHERE target_key = ?").all(key) as { attacker: number }[]) set.add(`m:${r.attacker}`);
    set.delete(key);
    return [...set];
  }
}
