import type { Db } from "./db";

// 町聲的資料表（SQL 集中在這裡）

export interface PostRow {
  id: number;
  ts: number;
  visible_at: number;
  author_key: string;
  author_name: string;
  handle: string;
  author_kind: string;
  kind: string;
  about_key: string | null;
  topic: string | null;
  user_id: number | null;
  text: string;
  reply_to: number | null;
  quote_of: number | null;
  status: string;
  reviewed: number;
  new_account: number;
  base_likes: number;
  base_reposts: number;
}

export type NewPost = Partial<PostRow> & Pick<PostRow, "ts" | "author_key" | "author_name" | "handle" | "author_kind" | "kind" | "text">;

/** 新聞永久保留，它引用的貼文也要留著 */
const NOT_QUOTED_BY_NEWS = "AND id NOT IN (SELECT quote_of FROM social_posts WHERE author_kind = 'media' AND quote_of IS NOT NULL)";

export class SocialRepo {
  constructor(private readonly db: Db) {}

  /** 某個帳號的主貼文（含還沒到顯示時間的） */
  newsBy(authorKey: string): { id: number; visibleAt: number; text: string }[] {
    return this.db.prepare("SELECT id, visible_at AS visibleAt, text FROM social_posts WHERE author_key = ? AND reply_to IS NULL AND status = 'ok' ORDER BY id DESC LIMIT 50").all(authorKey) as { id: number; visibleAt: number; text: string }[];
  }

  add(p: NewPost): number {
    const r = this.db
      .prepare("INSERT INTO social_posts (ts, visible_at, author_key, author_name, handle, author_kind, kind, about_key, topic, user_id, text, reply_to, quote_of, status, reviewed, new_account, base_likes, base_reposts) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(p.ts, p.visible_at ?? p.ts, p.author_key, p.author_name, p.handle, p.author_kind, p.kind, p.about_key ?? null, p.topic ?? null, p.user_id ?? null, p.text, p.reply_to ?? null, p.quote_of ?? null, p.status ?? "ok", p.reviewed ?? 0, p.new_account ?? 0, p.base_likes ?? 0, p.base_reposts ?? 0);
    return Number(r.lastInsertRowid);
  }

  get(id: number): PostRow | undefined {
    return this.db.prepare("SELECT * FROM social_posts WHERE id = ?").get(id) as unknown as PostRow | undefined;
  }

  /** 看得到的貼文：已上線且通過的，加上自己審核中的。由新到舊 */
  visible(now: number, userId: number, where = "1", args: (string | number)[] = [], limit = 60): PostRow[] {
    return this.db
      .prepare(`SELECT * FROM social_posts WHERE visible_at <= ? AND (status = 'ok' OR (status = 'pending' AND user_id = ?)) AND (${where}) ORDER BY visible_at DESC, id DESC LIMIT ${limit}`)
      .all(now, userId, ...args) as unknown as PostRow[];
  }

  replyCounts(ids: number[], now: number): Map<number, number> {
    if (ids.length === 0) return new Map();
    const rows = this.db.prepare(`SELECT reply_to AS id, COUNT(*) AS n FROM social_posts WHERE status = 'ok' AND visible_at <= ? AND reply_to IN (${ids.map(() => "?").join(",")}) GROUP BY reply_to`).all(now, ...ids) as { id: number; n: number }[];
    return new Map(rows.map((r) => [r.id, Number(r.n)]));
  }

  reactionCounts(ids: number[]): Map<string, number> {
    if (ids.length === 0) return new Map();
    const rows = this.db.prepare(`SELECT post_id, kind, COUNT(*) AS n FROM social_reactions WHERE post_id IN (${ids.map(() => "?").join(",")}) GROUP BY post_id, kind`).all(...ids) as { post_id: number; kind: string; n: number }[];
    return new Map(rows.map((r) => [`${r.post_id}:${r.kind}`, Number(r.n)]));
  }

  myReactions(userId: number, ids: number[]): Set<string> {
    if (ids.length === 0) return new Set();
    const rows = this.db.prepare(`SELECT post_id, kind FROM social_reactions WHERE user_id = ? AND post_id IN (${ids.map(() => "?").join(",")})`).all(userId, ...ids) as { post_id: number; kind: string }[];
    return new Set(rows.map((r) => `${r.post_id}:${r.kind}`));
  }

  react(postId: number, userId: number, kind: string, on: boolean): void {
    if (on) this.db.prepare("INSERT OR IGNORE INTO social_reactions (post_id, user_id, kind) VALUES (?, ?, ?)").run(postId, userId, kind);
    else this.db.prepare("DELETE FROM social_reactions WHERE post_id = ? AND user_id = ? AND kind = ?").run(postId, userId, kind);
  }

  follow(userId: number, key: string, on: boolean): void {
    if (on) this.db.prepare("INSERT OR IGNORE INTO social_follows (user_id, author_key) VALUES (?, ?)").run(userId, key);
    else this.db.prepare("DELETE FROM social_follows WHERE user_id = ? AND author_key = ?").run(userId, key);
  }

  follows(userId: number): string[] {
    return (this.db.prepare("SELECT author_key FROM social_follows WHERE user_id = ?").all(userId) as { author_key: string }[]).map((r) => r.author_key);
  }

  /** 官方帳號最後一次發主貼文的時間 */
  lastTopPost(authorKey: string): number {
    const r = this.db.prepare("SELECT COALESCE(MAX(ts), 0) AS t FROM social_posts WHERE author_key = ? AND reply_to IS NULL AND quote_of IS NULL").get(authorKey) as { t: number };
    return Number(r.t);
  }

  /** 這個帳號公開回覆過這則貼文幾次 */
  repliesTo(authorKey: string, postId: number): number {
    const r = this.db.prepare("SELECT COUNT(*) AS n FROM social_posts WHERE author_key = ? AND reply_to = ? AND status = 'ok'").get(authorKey, postId) as { n: number };
    return Number(r.n);
  }

  /** 這段時間內（含還沒公開的）講過話的帳號 */
  authorsBetween(from: number, to: number): Set<string> {
    const rows = this.db.prepare("SELECT DISTINCT author_key FROM social_posts WHERE visible_at BETWEEN ? AND ?").all(from, to) as { author_key: string }[];
    return new Set(rows.map((r) => r.author_key));
  }

  postedTopic(authorKey: string, topic: string, since: number): boolean {
    return !!this.db.prepare("SELECT 1 FROM social_posts WHERE author_key = ? AND topic = ? AND visible_at > ?").get(authorKey, topic, since);
  }

  /** 最近用過的貼文內容（避免撞句） */
  textsAbout(aboutKey: string, since: number, limit: number): string[] {
    return (this.db.prepare("SELECT text FROM social_posts WHERE about_key = ? AND ts > ? ORDER BY id DESC LIMIT ?").all(aboutKey, since, limit) as { text: string }[]).map((r) => r.text);
  }
  textsSince(since: number): Set<string> {
    return new Set((this.db.prepare("SELECT text FROM social_posts WHERE ts > ?").all(since) as { text: string }[]).map((r) => r.text));
  }

  textsBy(authorKey: string, since: number): Set<string> {
    return new Set((this.db.prepare("SELECT text FROM social_posts WHERE author_key = ? AND ts > ?").all(authorKey, since) as { text: string }[]).map((r) => r.text));
  }

  postedAbout(aboutKey: string, topic: string, since: number): boolean {
    return !!this.db.prepare("SELECT 1 FROM social_posts WHERE about_key = ? AND topic = ? AND visible_at > ?").get(aboutKey, topic, since);
  }

  /** 某人寫的回覆／引用（已公開） */
  playerRefs(since: number): PostRow[] {
    return this.db.prepare("SELECT * FROM social_posts WHERE user_id IS NOT NULL AND status = 'ok' AND ts > ? AND (reply_to IS NOT NULL OR quote_of IS NOT NULL) ORDER BY id LIMIT 200").all(since) as unknown as PostRow[];
  }

  playerTops(since: number): PostRow[] {
    return this.db.prepare("SELECT * FROM social_posts WHERE user_id IS NOT NULL AND status = 'ok' AND ts > ? AND reply_to IS NULL AND quote_of IS NULL ORDER BY id LIMIT 200").all(since) as unknown as PostRow[];
  }

  residentReplied(postId: number): boolean {
    return !!this.db.prepare("SELECT 1 FROM social_posts WHERE reply_to = ? AND author_kind = 'resident'").get(postId);
  }

  countTopic(aboutKey: string, topic: string, since: number): number {
    return Number((this.db.prepare("SELECT COUNT(*) AS n FROM social_posts WHERE about_key = ? AND topic = ? AND ts > ?").get(aboutKey, topic, since) as { n: number }).n);
  }

  followedUp(authorKey: string, aboutKey: string, since: number): boolean {
    return !!this.db.prepare("SELECT 1 FROM social_posts WHERE author_key = ? AND about_key = ? AND topic LIKE 'followup:%' AND ts > ?").get(authorKey, aboutKey, since);
  }
  disguise(id: number, a: { author_key: string; author_name: string; handle: string; author_kind: string }, topic: string, text: string): void {
    this.db.prepare("UPDATE social_posts SET author_key = ?, author_name = ?, handle = ?, author_kind = ?, new_account = 0, topic = ?, text = ? WHERE id = ?").run(a.author_key, a.author_name, a.handle, a.author_kind, topic, text, id);
  }
  setKind(id: number, kind: string): void {
    this.db.prepare("UPDATE social_posts SET kind = ? WHERE id = ?").run(kind, id);
  }
  hasTopic(topic: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM social_posts WHERE topic = ?").get(topic);
  }

  /** 最近一則宣傳主貼文的時間 */
  lastPromo(authorKey: string): number {
    return Number((this.db.prepare("SELECT COALESCE(MAX(ts), 0) AS t FROM social_posts WHERE author_key = ? AND kind = 'promo' AND status = 'ok'").get(authorKey) as { t: number }).t);
  }

  reactors(postId: number, except: number): number {
    return Number((this.db.prepare("SELECT COUNT(DISTINCT user_id) AS n FROM social_reactions WHERE post_id = ? AND user_id <> ?").get(postId, except) as { n: number }).n);
  }

  /** 抱怨處理掉了：不再能當把柄 */
  resolveComplaints(aboutKey: string): void {
    this.db.prepare("UPDATE social_posts SET topic = topic || ':done' WHERE about_key = ? AND kind = 'complaint' AND topic NOT LIKE '%:done'").run(aboutKey);
  }

  person(userId: number): { name: string; handle: string; renamed_at: number } | undefined {
    return this.db.prepare("SELECT name, handle, renamed_at FROM social_people WHERE user_id = ?").get(userId) as { name: string; handle: string; renamed_at: number } | undefined;
  }
  personNameTaken(name: string, except: number): boolean {
    return !!this.db.prepare("SELECT 1 FROM social_people WHERE name = ? COLLATE NOCASE AND user_id <> ? UNION ALL SELECT 1 FROM malls WHERE name = ? COLLATE NOCASE").get(name, except, name);
  }
  /** 別的帳號（居民、商場、別人）用過的不能拿 */
  handleTaken(handle: string, userId: number): boolean {
    return !!this.db.prepare("SELECT 1 FROM social_people WHERE handle = ? COLLATE NOCASE AND user_id <> ? UNION ALL SELECT 1 FROM social_posts WHERE handle = ? COLLATE NOCASE AND author_key <> ? LIMIT 1").get(handle, userId, handle, `u:${userId}`);
  }
  /** 改名連舊貼文一起改，同一個人前後才認得出來 */
  setPerson(userId: number, name: string, handle: string, ts: number): void {
    this.db.prepare("INSERT OR REPLACE INTO social_people (user_id, name, handle, renamed_at) VALUES (?, ?, ?, ?)").run(userId, name, handle, ts);
    this.db.prepare("UPDATE social_posts SET author_name = ?, handle = ? WHERE author_key = ?").run(name, handle, `u:${userId}`);
  }
  bio(key: string): string {
    return (this.db.prepare("SELECT bio FROM social_bios WHERE key = ?").get(key) as { bio: string } | undefined)?.bio ?? "";
  }
  setBio(key: string, bio: string): void {
    if (bio) this.db.prepare("INSERT OR REPLACE INTO social_bios (key, bio) VALUES (?, ?)").run(key, bio);
    else this.db.prepare("DELETE FROM social_bios WHERE key = ?").run(key);
  }
  memory(userId: number): string[] {
    const r = this.db.prepare("SELECT facts FROM social_memory WHERE user_id = ?").get(userId) as { facts: string } | undefined;
    return r ? (JSON.parse(r.facts) as string[]) : [];
  }
  setMemory(userId: number, facts: string[]): void {
    this.db.prepare("INSERT OR REPLACE INTO social_memory (user_id, facts) VALUES (?, ?)").run(userId, JSON.stringify(facts));
  }
  /** 真人（不含虛擬經營者）的新貼文，照編號；還在審的也列出來，讓呼叫端停在它前面 */
  realPostsAfter(id: number, limit: number): PostRow[] {
    return this.db.prepare("SELECT * FROM social_posts WHERE id > ? AND user_id IS NOT NULL AND status IN ('ok', 'pending') AND user_id NOT IN (SELECT user_id FROM virtual_players) ORDER BY id LIMIT ?").all(id, limit) as unknown as PostRow[];
  }
  /** 這個人在哪些商場（老闆的排前面） */
  mallsOf(userId: number): { id: number; name: string; owner: boolean }[] {
    const rows = this.db.prepare("SELECT ma.id, ma.name, m.is_owner FROM memberships m JOIN malls ma ON ma.id = m.mall_id WHERE m.user_id = ? AND ma.hq_group IS NULL ORDER BY m.is_owner DESC, m.joined_at, ma.id").all(userId) as { id: number; name: string; is_owner: number }[];
    return rows.map((r) => ({ id: r.id, name: r.name, owner: r.is_owner === 1 }));
  }

  /** 人工更正：不必再送審 */
  fixText(id: number, text: string): void {
    this.db.prepare("UPDATE social_posts SET text = ?, reviewed = 1 WHERE id = ?").run(text, id);
  }

  setText(id: number, text: string): void {
    this.db.prepare("UPDATE social_posts SET text = ?, reviewed = 0 WHERE id = ?").run(text, id);
  }

  rewardedReplies(authorKey: string, since: number): number {
    const r = this.db
      .prepare("SELECT COUNT(DISTINCT p.reply_to) AS n FROM social_posts p JOIN social_posts c ON c.id = p.reply_to WHERE p.author_key = ? AND p.ts > ? AND p.status = 'ok' AND c.kind = 'complaint'")
      .get(authorKey, since) as { n: number };
    return Number(r.n);
  }

  banned(key: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM social_bans WHERE author_key = ?").get(key);
  }
  ban(key: string, ts: number, on: boolean): void {
    if (on) this.db.prepare("INSERT OR REPLACE INTO social_bans (author_key, ts) VALUES (?, ?)").run(key, ts);
    else this.db.prepare("DELETE FROM social_bans WHERE author_key = ?").run(key);
  }

  setStatus(id: number, status: "ok" | "hidden" | "pending", reviewed = 1): void {
    this.db.prepare("UPDATE social_posts SET status = ?, reviewed = ? WHERE id = ?").run(status, reviewed, id);
  }

  /** 已經看得到、沒有【分類】的舊新聞（舊寫法） */
  oldNews(authorKey: string, now: number, limit: number): PostRow[] {
    return this.db.prepare("SELECT * FROM social_posts WHERE author_key = ? AND status = 'ok' AND visible_at <= ? AND text NOT LIKE '【%' ORDER BY id DESC LIMIT ?").all(authorKey, now, limit) as unknown as PostRow[];
  }

  /** 居民與商場帳號在真人貼文下的留言（新的在前） */
  repliesToPlayers(now: number): (PostRow & { parent: string })[] {
    return this.db
      .prepare("SELECT c.*, p.text AS parent FROM social_posts c JOIN social_posts p ON p.id = c.reply_to WHERE p.user_id IS NOT NULL AND c.user_id IS NULL AND c.status = 'ok' AND c.visible_at <= ? ORDER BY c.id DESC LIMIT 2000")
      .all(now) as unknown as (PostRow & { parent: string })[];
  }

  /** 居民與週刊講過第二次以上的同一句（留最早那則；有人回的不動） */
  repeats(): number[] {
    return (this.db.prepare("SELECT p.id FROM social_posts p WHERE p.status = 'ok' AND p.author_kind IN ('resident', 'media') AND EXISTS (SELECT 1 FROM social_posts e WHERE e.text = p.text AND e.status = 'ok' AND e.id < p.id) AND NOT EXISTS (SELECT 1 FROM social_posts c WHERE c.reply_to = p.id OR c.quote_of = p.id)").all() as { id: number }[]).map((r) => r.id);
  }

  /** 不是管理室下架的隱藏貼文（AI 補審誤藏的） */
  wronglyHidden(since: number): (PostRow & { parent_player: number })[] {
    return this.db
      .prepare("SELECT c.*, (p.user_id IS NOT NULL) AS parent_player FROM social_posts c LEFT JOIN social_posts p ON p.id = c.reply_to WHERE c.status = 'hidden' AND c.ts > ? AND 'post#' || c.id NOT IN (SELECT target FROM audit_log WHERE action = 'social.hide')")
      .all(since) as unknown as (PostRow & { parent_player: number })[];
  }

  unreviewed(limit = 60): PostRow[] {
    return this.db.prepare("SELECT * FROM social_posts WHERE reviewed = 0 ORDER BY id LIMIT ?").all(limit) as unknown as PostRow[];
  }

  adminList(filter: "all" | "hidden" | "pending" | "player", limit = 100): PostRow[] {
    const where = filter === "hidden" ? "status = 'hidden'" : filter === "pending" ? "status = 'pending' OR reviewed = 0" : filter === "player" ? "user_id IS NOT NULL" : "1";
    return this.db.prepare(`SELECT * FROM social_posts WHERE ${where} ORDER BY id DESC LIMIT ?`).all(limit) as unknown as PostRow[];
  }

  // ── 內線潛伏
  infiltrate(attacker: number, targetKey: string, userId: number, since: number, until: number): void {
    this.db.prepare("INSERT OR REPLACE INTO infiltrations (attacker, target_key, user_id, since, until_ts, checked) VALUES (?, ?, ?, ?, ?, ?)").run(attacker, targetKey, userId, since, until, since);
  }
  infiltrationsOf(attacker: number, now: number): { target_key: string; until_ts: number }[] {
    return this.db.prepare("SELECT target_key, until_ts FROM infiltrations WHERE attacker = ? AND until_ts > ?").all(attacker, now) as { target_key: string; until_ts: number }[];
  }
  infiltrationsDue(before: number): { attacker: number; target_key: string; user_id: number; until_ts: number; checked: number }[] {
    return this.db.prepare("SELECT attacker, target_key, user_id, until_ts, checked FROM infiltrations WHERE checked <= ?").all(before) as never;
  }
  checkInfiltration(attacker: number, targetKey: string, checked: number): void {
    this.db.prepare("UPDATE infiltrations SET checked = ? WHERE attacker = ? AND target_key = ?").run(checked, attacker, targetKey);
  }
  endInfiltration(attacker: number, targetKey: string): void {
    this.db.prepare("DELETE FROM infiltrations WHERE attacker = ? AND target_key = ?").run(attacker, targetKey);
  }

  /** 清舊貼文；週刊的報導留著，主頁可以一直往回看 */
  prune(before: number): void {
    this.db.prepare(`DELETE FROM social_reactions WHERE post_id IN (SELECT id FROM social_posts WHERE ts < ? AND author_kind != 'media' ${NOT_QUOTED_BY_NEWS})`).run(before);
    this.db.prepare(`DELETE FROM social_posts WHERE ts < ? AND author_kind != 'media' ${NOT_QUOTED_BY_NEWS}`).run(before);
  }
}
