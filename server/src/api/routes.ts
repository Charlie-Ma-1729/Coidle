import { randomBytes } from "node:crypto";
import { newcomerList } from "../world/talentNewcomers";
import { GovError } from "../world/gov";
import { KeibaError } from "../world/keiba";
import type { FastifyInstance } from "fastify";
import { npcIdFromNumeric, NPC_CONVERTED, NPC_STATION, SITE_FEATURE, SITE_ZONES, zoneOfSite, EVENTS, MARKET_DAILY_BUY_LIMIT, MARKET_HOLD_CAP, NPC_BY_ID, NPC_MALLS, RELATION_JV_MIN, ROLE_IDS, SHOCK_KINDS, SUPPLIER_BY_ID, isPaused, SUPPLY_FAMILIES, TICKS_PER_DAY, WEATHER_NAMES, groupScale, normalizeNotifyPrefs, publicKey, relationLabel, scaleRelation, shocksStartingOnDay, speedPreset, unsafeInput,type MeResponse, type RoleId, type ShockKind } from "@coidle/shared";
import { covertLog } from "../world/covert";
import type { ContentService, ContentKind } from "../ai/service";
import { hashPassword, hashToken, newInviteCode, newSessionToken, verifyPassword } from "../auth/password";
import type { Config } from "../config";
import type { Repo } from "../db/repo";
import { MallService, ServiceError, type ClockPatch } from "../services/mallService";
import type { PushService } from "../services/push";
import type { Command } from "../sim";
import { RESERVED_USERNAMES, overseerByKey } from "../auth/overseer";
import { NPC_BASE_P, type ManualAction } from "../world/npcActor";
import { dailyCsv, sampleCsv, type DailyStat, type Metrics, type MetricsSample } from "../services/metrics";
import type { UserRow } from "../db/repo";
import { balanceCsv, balanceShopCsv } from "../services/balance";
import type { AuditService } from "../services/audit";
import { COOKIE_NAME, SESSION_TTL_MS, requireOverseer, requireUser, sessionToken, setSessionCookie, userFromRequest } from "./auth";
import { decodeUpload } from "../world/socialArt";

declare module "fastify" {
  interface FastifyRequest {
    /** 管理 API：通過驗證的 Overseer */
    actor?: UserRow;
    /** 管理 API：處理函式留給稽核紀錄的說明 */
    auditNote?: { action: string; target: string; detail: unknown };
  }
}

import { AdminViews } from "../services/adminViews";
import { detailText, type NameLookup } from "../services/actionText";
import { trollScaleOf, actionLabel } from "@coidle/shared";
import type { DbHealth } from "../db/health";
import { ACTION_CSV, safeCsv, type Tracker } from "../services/tracker";

export interface Deps {
  config: Config;
  repo: Repo;
  service: MallService;
  push: PushService;
  now: () => number;
  content: ContentService;
  audit: AuditService;
  metrics: Metrics;
  tracker: Tracker;
  health: { last: () => DbHealth; check: () => DbHealth };
}

const USERNAME_RE = /^[A-Za-z0-9_぀-ヿ一-鿿]{2,20}$/;

function str(v: unknown, field: string, min: number, max: number): string {
  if (typeof v !== "string") throw new ServiceError(400, `${field} 格式不正確`);
  const t = v.trim();
  if (t.length < min || t.length > max) throw new ServiceError(400, `${field} 長度需在 ${min}–${max} 字之間`);
  return t;
}

function body(req: { body: unknown }): Record<string, unknown> {
  if (typeof req.body !== "object" || req.body === null || Array.isArray(req.body)) throw new ServiceError(400, "請求內容格式不正確");
  return req.body as Record<string, unknown>;
}

function aidOf(params: unknown): number {
  const id = Number((params as { aid?: string }).aid);
  if (!Number.isInteger(id) || id < 1) throw new ServiceError(400, "協議編號無效");
  return id;
}

function mallIdOf(params: unknown): number {
  const id = Number((params as { id?: string }).id);
  if (!Number.isInteger(id) || id < 1) throw new ServiceError(400, "商場編號無效");
  return id;
}

export function registerRoutes(app: FastifyInstance, deps: Deps): void {
  const { config, repo, service, push, now, content, audit, metrics, tracker } = deps;
  const views = new AdminViews(repo, now, service, tracker);
  const failures = new Map<string, { n: number; resetAt: number }>();

  /** 管理 API 處理函式用：替這次操作寫一句稽核說明（沒寫的話，會自動記下方法與路徑） */
  const note = (req: { auditNote?: { action: string; target: string; detail: unknown } }, action: string, target = "", detail: unknown = {}) => {
    req.auditNote = { action, target, detail };
  };

  // 所有請求的內容與路徑參數先過同一道檢查（見 shared/src/game/inputGuard.ts）
  app.addHook("preValidation", async (req) => {
    if (unsafeInput(req.params) || unsafeInput(req.query) || unsafeInput(req.body)) throw new ServiceError(400, "請求內容格式不正確");
  });

  // ── 所有 /api/admin/*：只有 Overseer 能用，每個非讀取的操作都留下稽核紀錄
  app.addHook("preHandler", async (req) => {
    // 要看「比對到的路由」：req.url 是原始字串，路由器會解開百分比編碼（/api/%61dmin/… 也會進到管理路由）
    if (!req.routeOptions.url?.startsWith("/api/admin/")) return;
    try {
      req.actor = requireOverseer(req, repo, now());
    } catch (e) {
      const who = userFromRequest(req, repo, now());
      audit.record({ id: who?.id ?? null, name: who?.username ?? "(未登入)" }, "admin.denied", `${req.method} ${req.url.split("?")[0]}`, {}, req.ip);
      throw e;
    }
  });
  app.addHook("onResponse", async (req, reply) => {
    const actor = req.actor;
    if (!actor) return;
    const n = req.auditNote;
    if (req.method === "GET" && !n) return;
    const ok = reply.statusCode < 400;
    const path = req.url.split("?")[0]!;
    const base = n ? (ok ? n.action : `${n.action}.failed`) : `http.${req.method.toLowerCase()}`;
    const detail = { ...(n ? (n.detail as object) : { body: req.body }), status: reply.statusCode };
    audit.record({ id: actor.id, name: actor.username }, base, n?.target ?? path, detail, req.ip);
  });

  const requireMember = (req: Parameters<typeof requireUser>[0], mallId: number) => {
    const user = requireUser(req, repo, now());
    const member = repo.member(mallId, user.id);
    if (!member) throw new ServiceError(403, "你不是這座商場的成員");
    return { user, member };
  };

  /**
   * 經營商場（下指令、調時鐘、跨商場互動）：成員，而且在這座商場至少持有 1 股（IPO 以前的規則）。
   * 沒有股份的成員仍可看、可買股／申請注資／離開，只是不能動商場。
   */
  const requireOperator = (req: Parameters<typeof requireUser>[0], mallId: number) => {
    const r = requireMember(req, mallId);
    if (repo.sharesOf(mallId, r.user.id) < 1 && service.groupAccess(mallId, r.user.id) === null) throw new ServiceError(403, "你在這座商場還沒有股份，至少要持有 1 股才能經營（可向股東購買，或申請注資）");
    return r;
  };

  /** 只讀的存取：成員，或旁觀中的 Overseer（旁觀不算在場、不能操作；每 10 分鐘最多記一次稽核） */
  const spectated = new Map<string, number>();
  const requireReader = (req: Parameters<typeof requireUser>[0], mallId: number) => {
    const user = requireUser(req, repo, now());
    const member = repo.member(mallId, user.id);
    if (member) return { user, member, spectator: false };
    if (user.role !== "overseer") throw new ServiceError(403, "你不是這座商場的成員");
    if (!repo.mallById(mallId)) throw new ServiceError(404, "商場不存在");
    const k = `${user.id}|${mallId}`;
    if ((spectated.get(k) ?? 0) + 600_000 < now()) {
      spectated.set(k, now());
      audit.record({ id: user.id, name: user.username }, "spectate.open", `mall#${mallId}`, {}, req.ip);
    }
    return { user, member: undefined, spectator: true };
  };

  const startSession = (reply: Parameters<typeof setSessionCookie>[0], userId: number) => {
    const token = newSessionToken();
    repo.createSession(hashToken(token), userId, now() + SESSION_TTL_MS);
    setSessionCookie(reply, token, config.production);
  };

  // ── 集團控股公司（總開關在 shared/src/game/holding.ts；關閉時服務層一律拒絕）
  const gid = (req: { params: unknown }) => Number((req.params as { gid: string }).gid);
  const contribList = (v: unknown) => (Array.isArray(v) ? (v as { mallId: number; shares: number }[]) : []);
  const holdingUser = (req: Parameters<typeof requireUser>[0]) => requireUser(req, repo, now());
  const holdingOverview = (userId: number) => service.holding.overview(userId);
  /** 用名單挑的人（inviteIds／toId）只能是認識的人（同商場或同集團）；其他人要打帳號 */
  const knownPlayer = (userId: number, id: unknown): number => {
    const hit = service.holding.friendsOf(userId).find((f) => f.userId === Number(id));
    if (!hit) throw new ServiceError(404, "找不到這位玩家");
    return hit.userId;
  };
  app.get("/api/groups", async (req) => holdingOverview(holdingUser(req).id));
  app.post("/api/groups/apps", async (req) => {
    const user = holdingUser(req);
    const b = body(req);
    const names = Array.isArray(b.invite) ? (b.invite as unknown[]).map(String) : [];
    const ids = names.map((n) => {
      const u = repo.userByName(n.trim());
      if (!u) throw new ServiceError(404, `找不到玩家「${n}」`);
      return u.id;
    });
    if (Array.isArray(b.inviteIds)) for (const x of b.inviteIds as unknown[]) ids.push(knownPlayer(user.id, x));
    service.holding.createApp(user.id, str(b.name, "集團名稱", 1, 16), ids);
    return holdingOverview(user.id);
  });
  app.post("/api/groups/apps/:gid/:action", async (req) => {
    const user = holdingUser(req);
    const b = body(req);
    const id = gid(req);
    const action = (req.params as { action: string }).action;
    if (action === "contributions") service.holding.setContributions(id, user.id, contribList(b.contributions));
    else if (action === "mallpay") service.holding.setMallPay(id, user.id, Number(b.mallId), Number(b.amount));
    else if (action === "consent") service.holding.consentMallPay(id, user.id, Number(b.mallId));
    else if (action === "confirm") service.holding.confirm(id, user.id);
    else if (action === "decline") service.holding.decline(id, user.id);
    else throw new ServiceError(404, "沒有這個操作");
    return holdingOverview(user.id);
  });
  app.get("/api/groups/:gid/requests", async (req) => ({ requests: service.holding.requests(gid(req), holdingUser(req).id) }));
  app.post("/api/groups/:gid/:action", async (req) => {
    const user = holdingUser(req);
    const b = body(req);
    const id = gid(req);
    const action = (req.params as { action: string }).action;
    if (action === "open") {
      const station = typeof b.station === "string" ? b.station : undefined;
      return service.openGroupMall(id, user.id, str(b.name, "商場名稱", 1, 30), station);
    }
    if (action === "funds") {
      const dir = b.dir === "up" || b.dir === "down" ? b.dir : null;
      if (!dir) throw new ServiceError(400, "要指定上繳或撥入");
      service.transferGroupFunds(id, user.id, Number(b.mallId), dir, Number(b.amount));
      return { ok: true };
    }
    if (action === "card") {
      service.setGroupCard(id, user.id, Number(b.rate));
      return { ok: true };
    }
    if (action === "hq") {
      service.setHqPref(id, user.id, str(b.pref, "總部縣", 1, 20));
      return { ok: true };
    }
    if (action === "sale") {
      const to = b.toId !== undefined ? knownPlayer(user.id, b.toId) : repo.userByName(String(b.to ?? "").trim())?.id;
      if (to === undefined) throw new ServiceError(404, "找不到這位玩家");
      service.holding.offerSale(id, user.id, to, Number(b.shares), Number(b.price));
    } else if (action === "capital") service.holding.requestCapital(id, user.id, Number(b.amount));
    else if (action === "contribute") service.holding.requestContribute(id, user.id, contribList(b.contributions));
    else if (action === "buyback") service.holding.buyback(id, user.id, Number(b.shares));
    else if (action === "dividend") service.holding.declareDividend(id, user.id, Number(b.amount));
    else if (action === "takeover") service.holding.takeOverDormant(id, user.id, Number(b.sellerId), Number(b.shares));
    else if (action === "perm") service.holding.setPerm(id, user.id, Number(b.userId), (b.perm ?? null) as never);
    else throw new ServiceError(404, "沒有這個操作");
    return holdingOverview(user.id);
  });
  app.post("/api/group-requests/:gid/:action", async (req) => {
    const user = holdingUser(req);
    const action = (req.params as { action: string }).action;
    if (action === "accept") service.holding.acceptSale(gid(req), user.id);
    else if (action === "approve" || action === "reject") service.holding.approve(gid(req), user.id, action === "approve");
    else throw new ServiceError(404, "沒有這個操作");
    return holdingOverview(user.id);
  });

  // ── 認證
  app.post("/api/auth/register", async (req, reply) => {
    const b = body(req);
    if (config.signupSecret && b.signupSecret !== config.signupSecret) throw new ServiceError(403, "註冊密語不正確");
    const username = str(b.username, "帳號", 2, 20);
    if (!USERNAME_RE.test(username)) throw new ServiceError(400, "帳號只能用英數字、底線、中日文");
    if (RESERVED_USERNAMES.includes(username.toLowerCase())) throw new ServiceError(400, "這個帳號名稱不能使用");
    const password = typeof b.password === "string" ? b.password : "";
    if (password.length < 8 || password.length > 72) throw new ServiceError(400, "密碼長度需在 8–72 字之間");
    const displayName = b.displayName === undefined ? username : str(b.displayName, "暱稱", 1, 20);
    if (repo.userByName(username)) throw new ServiceError(409, "這個帳號已被使用");
    const id = repo.createUser(username, displayName, await hashPassword(password), now());
    startSession(reply, id);
    return { ok: true };
  });

  app.post("/api/auth/login", async (req, reply) => {
    const b = body(req);
    const username = str(b.username, "帳號", 1, 40);
    const password = typeof b.password === "string" ? b.password : "";
    const key = `${req.ip}|${username.toLowerCase()}`;
    if (failures.size > 5000) for (const [k, v] of failures) if (v.resetAt <= now()) failures.delete(k);
    const f = failures.get(key);
    if (f && f.resetAt > now() && f.n >= 8) throw new ServiceError(429, "嘗試次數過多，請稍後再試");
    const user = repo.userByName(username);
    // 帳號不存在時也跑一次雜湊，避免用回應時間猜帳號
    // Overseer 只能用金鑰登入；這裡一律當成帳號或密碼錯誤
    const ok = user && user.role !== "overseer" && user.role !== "virtual" ? await verifyPassword(password, user.pass_hash) : (await hashPassword(password), false);
    if (!ok || !user) {
      const cur = f && f.resetAt > now() ? f : { n: 0, resetAt: now() + 10 * 60_000 };
      cur.n++;
      failures.set(key, cur);
      throw new ServiceError(401, "帳號或密碼不正確");
    }
    failures.delete(key);
    startSession(reply, user.id);
    return { ok: true };
  });

  // Overseer（世界管理者）：只用金鑰登入。失敗次數限制比一般登入更嚴，成功與失敗都留下稽核紀錄。
  app.post("/api/auth/overseer", async (req, reply) => {
    const key = typeof body(req).key === "string" ? (body(req).key as string).trim() : "";
    const fkey = `ovs|${req.ip}`;
    const f = failures.get(fkey);
    if (f && f.resetAt > now() && f.n >= 5) {
      audit.record({ id: null, name: "(未登入)" }, "overseer.login.blocked", "", {}, req.ip);
      throw new ServiceError(429, "嘗試次數過多，請稍後再試");
    }
    const user = key.length >= 20 && key.length <= 200 ? await overseerByKey(repo, key) : null;
    if (!user) {
      const cur = f && f.resetAt > now() ? f : { n: 0, resetAt: now() + 15 * 60_000 };
      cur.n++;
      failures.set(fkey, cur);
      audit.record({ id: null, name: "(未登入)" }, "overseer.login.fail", "", {}, req.ip);
      throw new ServiceError(401, "金鑰不正確");
    }
    failures.delete(fkey);
    startSession(reply, user.id);
    audit.record({ id: user.id, name: user.username }, "overseer.login", "", {}, req.ip);
    return { ok: true };
  });

  app.post("/api/auth/logout", async (req, reply) => {
    const token = sessionToken(req);
    if (token) repo.deleteSession(hashToken(token));
    reply.clearCookie(COOKIE_NAME, { path: "/" });
    return { ok: true };
  });

  app.get("/api/me", async (req): Promise<MeResponse> => {
    const user = requireUser(req, repo, now());
    return {
      user: { id: user.id, username: user.username, displayName: user.display_name, role: user.role === "overseer" ? "overseer" : "player" },
      malls: repo.mallsOfUser(user.id).map((m) => {
        const c = service.peek(m.id)?.clock; // 只讀，不推進時間
        return { id: m.id, name: m.name, role: m.role, isOwner: m.is_owner === 1, isFounder: m.founder === 1, paused: c ? isPaused(c) : false, waiting: c?.holds.events.length ?? 0 };
      }),
    };
  });

  app.post("/api/me/profile", async (req) => {
    const user = requireUser(req, repo, now());
    const name = str(body(req).displayName, "暱稱", 1, 20);
    repo.setDisplayName(user.id, name);
    for (const m of repo.mallsOfUser(user.id)) service.announceMembersOf(m.id);
    return { ok: true, displayName: name };
  });

  app.post("/api/me/password", async (req) => {
    const user = requireUser(req, repo, now());
    if (user.role === "overseer") throw new ServiceError(403, "Overseer 只能用金鑰登入；要換金鑰請用伺服器上的指令列");
    const b = body(req);
    const current = typeof b.current === "string" ? b.current : "";
    const next = typeof b.next === "string" ? b.next : "";
    const key = `pw|${user.id}`;
    const f = failures.get(key);
    if (f && f.resetAt > now() && f.n >= 8) throw new ServiceError(429, "嘗試次數過多，請稍後再試");
    if (!(await verifyPassword(current, user.pass_hash))) {
      failures.set(key, { n: (f && f.resetAt > now() ? f.n : 0) + 1, resetAt: now() + 15 * 60_000 });
      throw new ServiceError(403, "目前的密碼不正確");
    }
    if (next.length < 8 || next.length > 72) throw new ServiceError(400, "新密碼長度需在 8–72 字之間");
    if (next === current) throw new ServiceError(400, "新密碼不能和舊密碼一樣");
    repo.setPassHash(user.id, await hashPassword(next));
    // 其他裝置全部登出；目前這個保留
    const token = sessionToken(req);
    repo.deleteSessionsOfUser(user.id, token ? hashToken(token) : undefined);
    return { ok: true };
  });

  app.post("/api/me/delete", async (req, reply) => {
    const user = requireUser(req, repo, now());
    if (user.role === "overseer") throw new ServiceError(403, "Overseer 帳號不能自行刪除");
    const password = typeof body(req).password === "string" ? (body(req).password as string) : "";
    if (!(await verifyPassword(password, user.pass_hash))) throw new ServiceError(403, "密碼不正確");
    service.deleteAccount(user.id);
    reply.clearCookie(COOKIE_NAME, { path: "/" });
    return { ok: true };
  });

  // ── 商場
  app.post("/api/malls", async (req) => {
    const user = requireUser(req, repo, now());
    const name = str(body(req).name, "商場名稱", 1, 30);
    const station = typeof body(req).station === "string" ? (body(req).station as string) : undefined;
    if (user.role !== "overseer") service.siteAssertOpen(station);
    const paid = user.role !== "overseer" && service.chargeFounding(user.id); // 第一座免費，之後要自己出資、開的是空商場
    const { mallId, inviteCode } = service.createMall(user.id, name, undefined, { bare: paid });
    if (station && SITE_FEATURE.enabled && user.role !== "overseer") service.chooseSite(mallId, user.id, station);
    // Overseer 開的商場一律是獨立測試商場：不進名錄／排行／賽季，也不會變成世界裡一座沒人經營的真商場
    if (user.role === "overseer") {
      service.adminMakeSandbox(user.id, mallId);
      audit.record({ id: user.id, name: user.username }, "mall.sandbox", `mall#${mallId}`, { created: true, owner: user.username }, req.ip);
    }
    return { id: mallId, inviteCode, sandbox: user.role === "overseer" };
  });

  app.post("/api/malls/join", async (req) => {
    const user = requireUser(req, repo, now());
    const b = body(req);
    const code = str(b.code, "邀請碼", 4, 16);
    const role = typeof b.role === "string" && ROLE_IDS.includes(b.role) ? (b.role as RoleId) : undefined;
    const id = service.joinMall(code, user.id, role, config.maxMembers, { invest: b.invest === true });
    // 第一次參與商場的玩家，把自己一次性的起始資金投進來換股份（失敗就留著，下次再試）
    let grant = { contributed: false, shares: 0 };
    if (user.role !== "overseer") {
      try {
        grant = service.contributeGrant(id, user.id);
      } catch {
        // 商場暫時落後伺服器時間等原因：不影響加入
      }
    }
    return { id, grantShares: grant.contributed ? grant.shares : undefined };
  });

  app.get("/api/malls/:id", async (req) => {
    const mallId = mallIdOf(req.params);
    const { member } = requireReader(req, mallId);
    const mall = repo.mallById(mallId)!;
    return {
      id: mall.id,
      name: mall.name,
      inviteCode: member && service.authorityOf(mallId) === member.user_id ? mall.invite_code : undefined,
      members: service.members(mallId),
      // 自己在這座商場的股數（旁觀者沒有）；0 股不能經營，畫面據此顯示提示並藏起操作
      myShares: member ? repo.sharesOf(mallId, member.user_id) : undefined,
      viaGroup: member ? service.groupAccess(mallId, member.user_id) !== null : undefined,
      myPerm: member ? service.permLevels(mallId, member.user_id) : undefined,
    };
  });

  app.get("/api/malls/:id/state", async (req) => {
    const mallId = mallIdOf(req.params);
    const { spectator } = requireReader(req, mallId);
    return service.getState(mallId, !spectator); // 旁觀不更新「最近造訪」，所以不會讓商場被當成有人在
  });

  app.get("/api/malls/:id/activity", async (req) => {
    const mallId = mallIdOf(req.params);
    requireReader(req, mallId);
    const limit = Math.min(100, Math.max(1, Number((req.query as { limit?: string }).limit ?? 30) || 30));
    return repo.activity(mallId, limit);
  });

  app.post("/api/malls/:id/commands", async (req) => {
    const mallId = mallIdOf(req.params);
    const { user } = requireOperator(req, mallId);
    const cmd = body(req).command;
    if (typeof cmd !== "object" || cmd === null || typeof (cmd as { type?: unknown }).type !== "string") {
      throw new ServiceError(400, "指令格式不正確");
    }
    const result = service.runCommand(mallId, { id: user.id, displayName: user.display_name }, cmd as Command);
    if (!result.ok) throw new ServiceError(422, result.error);
    metrics.command();
    // 金融操作（借款、還款、投保）留稽核紀錄
    const ct = (cmd as Command).type;
    if (ct === "takeLoan" || ct === "repayLoan" || ct === "setBizInsurance") {
      const c = cmd as Record<string, unknown>;
      audit.record({ id: user.id, name: user.username }, `finance.${ct}`, `mall#${mallId}`, { product: c.product, loanId: c.loanId, amount: c.amount, level: c.level }, req.ip);
    }
    return result.publicState;
  });

  app.post("/api/malls/:id/commands/preview", async (req) => {
    const mallId = mallIdOf(req.params);
    const { user } = requireOperator(req, mallId);
    const cmd = body(req).command;
    if (typeof cmd !== "object" || cmd === null || typeof (cmd as { type?: unknown }).type !== "string") {
      throw new ServiceError(400, "指令格式不正確");
    }
    return { cost: service.previewCost(mallId, { id: user.id, displayName: user.display_name }, cmd as Command) };
  });

  /** 融資與保險頁：各金融機構的授信氣候與每個產品的預審（不扣任何東西） */
  app.get("/api/malls/:id/finance", async (req) => {
    const mallId = mallIdOf(req.params);
    const { user } = requireMember(req, mallId);
    return service.financeView(mallId, user.id);
  });

  // ── 競馬（個人錢包，和商場無關）
  const keibaRun = <T>(fn: () => T): T => {
    try {
      return fn();
    } catch (e) {
      if (e instanceof KeibaError) throw new ServiceError(400, e.message);
      throw e;
    }
  };
  const raceId = (params: unknown) => str((params as { race: string }).race, "場次", 1, 40);
  /** 名冊外的新人（畫面要靠它顯示名字與資料） */
  app.get("/api/talent/newcomers", async (req) => {
    requireUser(req, repo, now());
    return { talents: newcomerList(repo) };
  });

  /** 球賽轉播：登入就能看，不開放投注 */
  app.get("/api/sports/live", async (req) => {
    requireUser(req, repo, now());
    service.sports.tick();
    return service.sports.airList();
  });
  app.get("/api/sports/standings", async (req) => {
    requireUser(req, repo, now());
    service.sports.tick();
    return service.sports.standings();
  });
  app.get("/api/sports/club/:club", async (req) => {
    requireUser(req, repo, now());
    service.sports.tick();
    const club = service.sports.roster(Number((req.params as { club: string }).club));
    if (!club) throw new ServiceError(404, "找不到這支球隊");
    return club;
  });
  app.get("/api/sports/live/:match", async (req) => {
    requireUser(req, repo, now());
    service.sports.tick();
    const match = service.sports.airMatch(Number((req.params as { match: string }).match));
    if (!match) throw new ServiceError(404, "這場比賽已經下架");
    return match;
  });

  app.get("/api/malls/:id/sports/:sport", async (req) => {
    const { id, sport } = req.params as { id: string; sport: string };
    const mallId = Number(id);
    if (!Number.isInteger(mallId) || (sport !== "baseball" && sport !== "soccer")) throw new ServiceError(400, "請求格式不正確");
    requireMember(req, mallId);
    service.sports.tick();
    return service.sports.view(mallId, service.sync(mallId), sport, Number((req.query as { peek?: string }).peek) || undefined);
  });

  app.get("/api/keiba/prefs", async (req) => (requireUser(req, repo, now()), service.keiba.prefs()));
  app.get("/api/keiba", async (req) => service.keiba.board(requireUser(req, repo, now()).id));
  app.get("/api/keiba/horses", async (req) => {
    requireUser(req, repo, now());
    const q = (req.query as { q?: unknown }).q;
    return service.keiba.searchHorses(typeof q === "string" ? q.slice(0, 20) : "");
  });
  app.get("/api/keiba/horse/:id", async (req) => (requireUser(req, repo, now()), keibaRun(() => service.keiba.horse(Number((req.params as { id: string }).id)))));
  app.get("/api/keiba/race/:race", async (req) => keibaRun(() => service.keiba.view(requireUser(req, repo, now()).id, raceId(req.params))));
  app.post("/api/keiba/race/:race/quote", async (req) => {
    requireUser(req, repo, now());
    const b = body(req);
    return { odds: keibaRun(() => service.keiba.quote(raceId(req.params), b.type as never, b.combos as number[][])) };
  });
  app.post("/api/keiba/race/:race/bet", async (req) => {
    const user = requireUser(req, repo, now());
    const b = body(req);
    keibaRun(() => service.keiba.bet(user.id, raceId(req.params), b.type as never, b.combos as number[][], Number(b.stake)));
    return service.keiba.view(user.id, raceId(req.params));
  });

  app.post("/api/keiba/win5", async (req) => {
    const user = requireUser(req, repo, now());
    const b = body(req);
    keibaRun(() => service.keiba.betWin5(user.id, Number(b.day), b.picks as number[][], Number(b.stake)));
    return service.keiba.board(user.id);
  });

  // ── 特許競拍
  const govRun = <T>(fn: () => T): T => {
    try {
      return fn();
    } catch (e) {
      if (e instanceof GovError) throw new ServiceError(400, e.message);
      throw e;
    }
  };
  app.get("/api/malls/:id/gov", async (req) => {
    const mallId = mallIdOf(req.params);
    const { user } = requireMember(req, mallId);
    return service.gov.view(mallId, user.id);
  });
  app.post("/api/malls/:id/gov/bid", async (req) => {
    const mallId = mallIdOf(req.params);
    const { user } = requireOperator(req, mallId);
    const b = body(req);
    govRun(() => service.gov.bid(mallId, user.id, str(b.good, "商品", 1, 40), Number(b.amount)));
    return service.gov.view(mallId, user.id);
  });
  app.post("/api/malls/:id/gov/withdraw", async (req) => {
    const mallId = mallIdOf(req.params);
    const { user } = requireOperator(req, mallId);
    govRun(() => service.gov.withdraw(mallId, str(body(req).good, "商品", 1, 40)));
    return service.gov.view(mallId, user.id);
  });
  app.post("/api/malls/:id/gov/take", async (req) => {
    const mallId = mallIdOf(req.params);
    const { user } = requireOperator(req, mallId);
    govRun(() => service.gov.take(mallId, str(body(req).id, "委託", 1, 20)));
    return service.gov.view(mallId, user.id);
  });
  app.post("/api/malls/:id/gov/bond", async (req) => {
    const mallId = mallIdOf(req.params);
    const { user } = requireMember(req, mallId);
    govRun(() => service.gov.buyBond(user.id, Number(body(req).amount)));
    return service.gov.view(mallId, user.id);
  });
  app.post("/api/malls/:id/gov/shop", async (req) => {
    const mallId = mallIdOf(req.params);
    const { user } = requireOperator(req, mallId);
    const b = body(req);
    govRun(() => service.gov.setShop(mallId, str(b.good, "商品", 1, 40), str(b.shopId, "店", 1, 40)));
    return service.gov.view(mallId, user.id);
  });

  app.post("/api/malls/:id/role", async (req) => {
    const mallId = mallIdOf(req.params);
    const { user } = requireMember(req, mallId);
    const role = body(req).role;
    if (typeof role !== "string" || !ROLE_IDS.includes(role)) throw new ServiceError(400, "職位無效");
    repo.setRole(mallId, user.id, role as RoleId);
    return { members: service.members(mallId) };
  });

  app.post("/api/malls/:id/leave", async (req) => {
    const mallId = mallIdOf(req.params);
    const { user } = requireMember(req, mallId);
    return service.leaveMall(mallId, user.id);
  });

  app.post("/api/malls/:id/members/:uid/kick", async (req) => {
    const mallId = mallIdOf(req.params);
    const { user } = requireMember(req, mallId);
    service.kickMember(mallId, user.id, Number((req.params as { uid: string }).uid));
    return { members: service.members(mallId) };
  });

  // 集團內授權：成員看自己的授權與申請；掌權者看全部、設定授權、核准或駁回
  app.get("/api/malls/:id/perms", async (req) => {
    const mallId = mallIdOf(req.params);
    const { user } = requireMember(req, mallId);
    return service.permsView(mallId, user.id);
  });

  app.post("/api/malls/:id/perms/:uid", async (req) => {
    const mallId = mallIdOf(req.params);
    const { user } = requireMember(req, mallId);
    const b = body(req);
    const target = Number((req.params as { uid: string }).uid);
    if (!Number.isInteger(target)) throw new ServiceError(400, "對象無效");
    if (b.clear === true) return service.setMemberPerm(mallId, user.id, target, null);
    return service.setMemberPerm(mallId, user.id, target, { ops: b.ops as never, fin: b.fin as never, opsLimit: b.opsLimit as number | undefined, finLimit: b.finLimit as number | undefined });
  });

  app.post("/api/malls/:id/approvals/:aid", async (req) => {
    const mallId = mallIdOf(req.params);
    const { user } = requireMember(req, mallId);
    const aid = Number((req.params as { aid: string }).aid);
    if (!Number.isInteger(aid)) throw new ServiceError(400, "申請編號無效");
    return service.decideApproval(mallId, user.id, aid, body(req).approve === true);
  });

  // 股權：成員看得到股權表；持股的人（含已離開商場的）可以把股份無償轉給現任成員
  app.get("/api/malls/:id/holdings", async (req) => {
    const mallId = mallIdOf(req.params);
    // 股東（含被請出商場、不再是成員的人）也看得到股權表，才能處理自己的持股
    const me = userFromRequest(req, repo, now());
    if (!(me && repo.sharesOf(mallId, me.id) > 0)) requireReader(req, mallId);
    const view = service.holdings(mallId);
    return me ? { ...view, cashOutBlocker: service.equityBlockerOf(me.id), capitalRoom: service.capitalDirectRoom(mallId, me.id) } : view;
  });

  app.post("/api/malls/:id/shares/transfer", async (req) => {
    const mallId = mallIdOf(req.params);
    const user = requireUser(req, repo, now());
    const b = body(req);
    if (typeof b.userId !== "number" || !Number.isInteger(b.userId)) throw new ServiceError(400, "對象無效");
    if (typeof b.shares !== "number") throw new ServiceError(400, "股數無效");
    return service.transferShares(mallId, user.id, b.userId, b.shares);
  });

  // 賣給其他股東：出價（只有出價與被出價的人看得到）→ 對方同意／拒絕，任一方可取消
  app.get("/api/malls/:id/shares/offers", async (req) => {
    const mallId = mallIdOf(req.params);
    const user = requireUser(req, repo, now());
    return { offers: service.offers(mallId, user.id), requests: service.authorityOf(mallId) === user.id ? service.capitalRequests(mallId) : service.capitalRequests(mallId).filter((r) => r.userId === user.id) };
  });
  app.post("/api/malls/:id/shares/offer", async (req) => {
    const mallId = mallIdOf(req.params);
    const user = requireUser(req, repo, now());
    const b = body(req);
    if (typeof b.userId !== "number" || !Number.isInteger(b.userId)) throw new ServiceError(400, "對象無效");
    if (typeof b.shares !== "number") throw new ServiceError(400, "股數無效");
    return { offers: service.offerShares(mallId, user.id, b.userId, b.shares) };
  });
  app.post("/api/shares/offers/:oid/respond", async (req) => {
    const user = requireUser(req, repo, now());
    const oid = Number((req.params as { oid: string }).oid);
    if (!Number.isInteger(oid)) throw new ServiceError(400, "出價編號無效");
    return service.respondOffer(oid, user.id, body(req).accept === true);
  });

  // 商場回購、股利、注資換股
  app.post("/api/malls/:id/shares/buyback", async (req) => {
    const mallId = mallIdOf(req.params);
    const user = requireUser(req, repo, now());
    if (typeof body(req).shares !== "number") throw new ServiceError(400, "股數無效");
    return service.buybackShares(mallId, user.id, body(req).shares as number);
  });
  app.post("/api/malls/:id/dividend", async (req) => {
    const mallId = mallIdOf(req.params);
    const user = requireUser(req, repo, now());
    if (typeof body(req).amount !== "number") throw new ServiceError(400, "金額無效");
    return service.declareDividend(mallId, user.id, body(req).amount as number);
  });
  app.post("/api/malls/:id/capital", async (req) => {
    const mallId = mallIdOf(req.params);
    const user = requireUser(req, repo, now());
    if (typeof body(req).amount !== "number") throw new ServiceError(400, "金額無效");
    return service.requestCapital(mallId, user.id, body(req).amount as number);
  });
  app.post("/api/capital/:rid/respond", async (req) => {
    const user = requireUser(req, repo, now());
    const rid = Number((req.params as { rid: string }).rid);
    if (!Number.isInteger(rid)) throw new ServiceError(400, "申請編號無效");
    return service.respondCapital(rid, user.id, body(req).accept === true);
  });

  // 長期未上線期間被託管的股利：回來按領取才進錢包（docs/group-inactive-holders.md）
  app.get("/api/me/escrow", async (req) => {
    const user = requireUser(req, repo, now());
    return { entries: service.escrowOf(user.id) };
  });
  app.post("/api/me/escrow/claim", async (req) => {
    const user = requireUser(req, repo, now());
    return service.claimEscrow(user.id);
  });
  // 承接長期未上線股東的股份（docs/group-inactive-holders.md 第二期 E）
  app.get("/api/malls/:id/takeover/:sellerId", async (req) => {
    const user = requireUser(req, repo, now());
    const p = req.params as { id: string; sellerId: string };
    return service.takeoverInfo(mallIdOf(p), Number(p.sellerId), user.id);
  });
  app.post("/api/malls/:id/takeover", async (req) => {
    const user = requireUser(req, repo, now());
    const b = body(req);
    if (typeof b.sellerId !== "number" || typeof b.shares !== "number") throw new ServiceError(400, "參數無效");
    return service.takeOverDormant(mallIdOf(req.params), user.id, b.sellerId, b.shares);
  });
  app.get("/api/me/wealth", async (req) => {
    const user = requireUser(req, repo, now());
    return service.wealth(user.id);
  });
  // 個人財務頁：跨商場的持股、出價、注資申請；錢包流水
  app.get("/api/me/equity", async (req) => {
    const user = requireUser(req, repo, now());
    return service.personalEquity(user.id);
  });
  app.get("/api/me/ledger", async (req) => {
    const user = requireUser(req, repo, now());
    const n = Number((req.query as { limit?: string }).limit);
    return { entries: repo.ledgerOfUser(user.id, Number.isInteger(n) ? Math.min(200, Math.max(1, n)) : 100) };
  });

  // 資產走勢（每個遊戲日一筆快照）與股票損益彙總
  app.get("/api/me/wealth/history", async (req) => {
    const user = requireUser(req, repo, now());
    return { points: repo.wealthSnapshots(user.id, 150) };
  });
  app.get("/api/me/stock-summary", async (req) => {
    const user = requireUser(req, repo, now());
    return { ...repo.stockSummary(user.id), unrealized: service.market.portfolio(user.id).pnl };
  });

  // 法人投資：商場用公司資金買賣上市股票（只有管事的人）
  app.get("/api/me/corporate", async (req) => service.corporateView(requireUser(req, repo, now()).id));
  for (const side of ["buy", "sell"] as const) {
    app.post(`/api/malls/:id/portfolio/:key/${side}`, async (req) => {
      const user = requireUser(req, repo, now());
      const mallId = mallIdOf(req.params);
      const key = decodeURIComponent((req.params as { key: string }).key);
      const r = service.corporateTrade(user.id, mallId, key, side, body(req).shares);
      audit.record({ id: user.id, name: user.username }, `portfolio.${side}`, key, { mall: mallId, shares: r.shares, price: r.price, fee: r.fee, tax: r.tax, cash: r.cash }, req.ip);
      return r;
    });
  }

  // 股票市場：虛構集團的股票，用個人錢包買賣
  app.get("/api/market", async (req) => service.market.list(requireUser(req, repo, now()).id));
  app.get("/api/market/status", async (req) => {
    requireUser(req, repo, now());
    return service.market.status();
  });
  app.get("/api/market/news", async (req) => {
    requireUser(req, repo, now());
    const n = Number((req.query as { limit?: string }).limit);
    const limit = Number.isInteger(n) ? Math.min(100, Math.max(1, n)) : 40;
    // 球界大事（奪冠、升降級、入主）也進新聞串
    return { items: [...service.market.newsFeed(limit), ...service.sports.headlines()].sort((a, b) => b.at - a.at).slice(0, limit) };
  });
  app.get("/api/market/:key/history", async (req) => {
    requireUser(req, repo, now());
    const range = (req.query as { range?: string }).range;
    const ok = range === "1d" || range === "5d" || range === "1m" || range === "3m" || range === "all";
    return service.market.history(decodeURIComponent((req.params as { key: string }).key), ok ? range : "1d");
  });
  app.get("/api/me/portfolio", async (req) => service.market.portfolio(requireUser(req, repo, now()).id));
  for (const side of ["buy", "sell"] as const) {
    app.post(`/api/market/:key/${side}`, async (req) => {
      const user = requireUser(req, repo, now());
      const key = decodeURIComponent((req.params as { key: string }).key);
      const shares = body(req).shares;
      const r = side === "buy" ? service.market.buy(user.id, key, shares) : service.market.sell(user.id, key, shares);
      audit.record({ id: user.id, name: user.username }, `stock.${side}`, key, { shares: r.shares, price: r.price, fee: r.fee, tax: r.tax, cash: r.cash }, req.ip);
      return r;
    });
  }

  // 預約單：休市時下的開盤市價單
  app.post("/api/market/:key/order", async (req) => {
    const user = requireUser(req, repo, now());
    const key = decodeURIComponent((req.params as { key: string }).key);
    const b = body(req);
    const r = service.market.placeOrder(user.id, key, b.side, b.shares);
    audit.record({ id: user.id, name: user.username }, "stock.order", key, { side: r.side, shares: r.shares, order: r.id }, req.ip);
    return r;
  });
  app.post("/api/market/orders/:id/cancel", async (req) => {
    const user = requireUser(req, repo, now());
    const id = Number((req.params as { id: string }).id);
    if (!Number.isInteger(id)) throw new ServiceError(400, "預約單編號不對");
    const r = service.market.cancelOrder(user.id, id);
    audit.record({ id: user.id, name: user.username }, "stock.order.cancel", r.key, { order: id }, req.ip);
    return r;
  });

  // 商場位置（階段 7.5c）
  app.get("/api/sites", async (req) => {
    requireUser(req, repo, now());
    return service.siteList();
  });
  app.get("/api/malls/:id/site", async (req) => {
    const mallId = mallIdOf(req.params);
    requireReader(req, mallId);
    return { site: service.siteInfo(mallId) };
  });
  app.post("/api/malls/:id/site", async (req) => {
    const mallId = mallIdOf(req.params);
    const { user } = requireMember(req, mallId);
    service.chooseSite(mallId, user.id, str(body(req).station, "車站", 1, 60));
    return service.siteList();
  });

  // 休館、出讓、撤店
  app.get("/api/malls/:id/exit", async (req) => {
    const mallId = mallIdOf(req.params);
    requireMember(req, mallId);
    return service.exit.view(mallId);
  });
  app.post("/api/malls/:id/exit", async (req) => {
    const mallId = mallIdOf(req.params);
    const { user } = requireMember(req, mallId);
    const b = body(req);
    if (b.action === "recess") service.exit.startRecess(mallId, user.id, b.keepStaff === true);
    else if (b.action === "reopen") service.exit.reopen(mallId, user.id);
    else if (b.action === "list") service.exit.list(mallId, user.id, Number(b.price), b.keepLand === true);
    else if (b.action === "unlist") service.exit.unlist(mallId, user.id);
    else if (b.action === "accept") service.exit.accept(mallId, user.id, Number(b.offerId));
    else if (b.action === "close") {
      service.exit.close(mallId, user.id);
      return { closed: true };
    } else throw new ServiceError(400, "不認得的動作");
    return { closed: false };
  });
  app.get("/api/listings", async (req) => {
    const user = requireUser(req, repo, now());
    return { listings: service.exit.market(), groups: service.exit.buyers(user.id) };
  });
  app.post("/api/listings/:id/offer", async (req) => {
    const mallId = mallIdOf(req.params);
    const user = requireUser(req, repo, now());
    const b = body(req);
    service.exit.offer(user.id, mallId, Number(b.price), typeof b.groupId === "number" ? b.groupId : null);
    return { ok: true };
  });

  // 自建軌道：id 是集團本部
  app.post("/api/malls/:id/stations", async (req) => {
    const mallId = mallIdOf(req.params);
    const { user } = requireMember(req, mallId);
    const b = body(req);
    const station = str(b.station, "車站", 1, 60);
    if (b.action === "develop") service.stations.develop(mallId, user.id, station);
    else service.stations.build(mallId, user.id, station, str(b.mode, "種類", 1, 10) as "rail" | "lrt");
    return service.siteList();
  });

  app.post("/api/malls/:id/rename", async (req) => {
    const mallId = mallIdOf(req.params);
    const { user } = requireMember(req, mallId);
    const name = str(body(req).name, "商場名稱", 1, 30);
    service.renameMall(mallId, user.id, name);
    return { name };
  });

  app.post("/api/malls/:id/invite/regenerate", async (req) => {
    const mallId = mallIdOf(req.params);
    const { member } = requireMember(req, mallId);
    if (service.authorityOf(mallId) !== member.user_id) throw new ServiceError(403, "只有管事的人（實際控制人，沒有就是創辦人）可以更換邀請碼");
    const code = newInviteCode();
    repo.setInviteCode(mallId, code);
    return { inviteCode: code };
  });

  // ── 追趕速度／暫停（任何成員都可以）：落後伺服器基準時間時用追趕速度加速，追上後一律 1×
  app.post("/api/malls/:id/clock", async (req) => {
    const mallId = mallIdOf(req.params);
    const { user } = requireOperator(req, mallId);
    const b = body(req);
    const patch: ClockPatch = {};
    if (b.speed !== undefined) {
      if (typeof b.speed !== "string" || !speedPreset(b.speed)) throw new ServiceError(400, "流速檔位無效");
      patch.speed = b.speed as ClockPatch["speed"];
    }
    for (const key of ["paused", "pauseOnEvents"] as const) {
      if (b[key] !== undefined) {
        if (typeof b[key] !== "boolean") throw new ServiceError(400, `${key} 格式不正確`);
        patch[key] = b[key] as boolean;
      }
    }
    if (b.idlePauseDays !== undefined) {
      if (b.idlePauseDays !== null && typeof b.idlePauseDays !== "number") throw new ServiceError(400, "天數格式不正確");
      patch.idlePauseDays = b.idlePauseDays as number | null;
    }
    return service.setClock(mallId, { id: user.id, displayName: user.display_name }, patch);
  });

  // ── 推播訂閱（瀏覽器端要等 M4 的 Service Worker 才能真的收到）
  app.get("/api/push/key", async (req) => {
    requireUser(req, repo, now());
    return { publicKey: push.publicKey };
  });

  // ── 通知設定：每位玩家在每座商場各自的分類開關（預設全關）。subscribed＝這位玩家有幾台裝置訂閱了推播
  app.get("/api/malls/:id/notify/prefs", async (req) => {
    const { user } = requireMember(req, mallIdOf(req.params));
    return { prefs: repo.notifyPrefs(user.id, mallIdOf(req.params)), serverReady: push.enabled, devices: repo.pushSubsForUser(user.id).length };
  });

  app.put("/api/malls/:id/notify/prefs", async (req) => {
    const mallId = mallIdOf(req.params);
    const { user } = requireMember(req, mallId);
    const prefs = normalizeNotifyPrefs(body(req));
    repo.setNotifyPrefs(user.id, mallId, prefs, now());
    return { prefs };
  });

  // 送一則測試通知給自己的裝置（不看分類設定），確認推播有通
  app.post("/api/notify/test", async (req) => {
    const user = requireUser(req, repo, now());
    if (!push.enabled) throw new ServiceError(503, "伺服器還沒有推播金鑰（重啟後會自動產生）");
    const n = push.sendTest(user.id);
    if (n === 0) throw new ServiceError(409, "這個帳號還沒有任何裝置開啟通知");
    return { ok: true, devices: n };
  });

  app.post("/api/push/subscribe", async (req) => {
    const user = requireUser(req, repo, now());
    const b = body(req);
    const keys = (b.keys ?? {}) as Record<string, unknown>;
    const endpoint = str(b.endpoint, "endpoint", 10, 600);
    if (!/^https:\/\//.test(endpoint)) throw new ServiceError(400, "endpoint 必須是 https");
    repo.addPushSub(user.id, endpoint, str(keys.p256dh, "p256dh", 10, 200), str(keys.auth, "auth", 10, 100), now());
    return { ok: true };
  });

  app.post("/api/push/unsubscribe", async (req) => {
    const user = requireUser(req, repo, now());
    repo.removePushSub(str(body(req).endpoint, "endpoint", 10, 600), user.id);
    return { ok: true };
  });

  // ── 管理：開放內容的旗標
  app.post("/api/admin/malls/:id/flags", async (req) => {
    const mallId = mallIdOf(req.params);
    const b = body(req);
    const flag = str(b.flag, "flag", 3, 60);
    if (!/^(zone|feature):[a-z0-9_]+$/.test(flag) || typeof b.value !== "boolean") throw new ServiceError(400, "旗標格式不正確");
    note(req, "mall.flag", `mall#${mallId}`, { flag, value: b.value });
    return service.setFlag(mallId, flag, b.value);
  });

  // ── 管理：事業實驗室（只限測試商場）：開集團與四個事業、撥款、買好起步資產，再把時間模擬 N 天讓報表有東西可看
  app.post("/api/admin/malls/:id/venture-lab", async (req) => {
    const mallId = mallIdOf(req.params);
    const b = body(req);
    const days = typeof b.days === "number" && Number.isFinite(b.days) ? Math.floor(b.days) : 30;
    if (days < 1 || days > 120) throw new ServiceError(400, "天數要在 1–120 之間");
    note(req, "mall.ventureLab", `mall#${mallId}`, { days });
    const r = service.runVentureLab(mallId, days);
    return { ok: true, notes: r.notes };
  });

  // ── 玩家端：AI 事件的定義（顯示待決事件卡片要用）
  app.get("/api/content/events", async (req) => {
    requireUser(req, repo, now());
    return { events: content.publicEvents() };
  });
  // ── 玩家端：核准上線的新常客（名字、簡介與故事）
  app.get("/api/content/regulars", async (req) => {
    requireUser(req, repo, now());
    return { regulars: content.publicRegulars() };
  });

  // ── 跨商場世界：全服公開的商場名錄（真人商場＋NPC 商場）、排行榜與賽季。只有公開欄位。
  app.get("/api/world", async (req) => {
    requireUser(req, repo, now());
    return { ...service.world.view(), events: service.nearby.publicActive() };
  });

  // ── 虛擬社群「町聲」：看＝商場成員；發文、回覆、按讚＝能經營這座商場的人
  const viewer = (req: Parameters<typeof requireUser>[0], mallId: number, write: boolean) => {
    const r = write ? requireOperator(req, mallId) : requireReader(req, mallId);
    if (write) service.assertInWorld(mallId);
    return { userId: r.user.id, mallId };
  };
  const pid = (params: unknown) => Number((params as { pid?: string }).pid);
  app.get("/api/malls/:id/social/feed", async (req) => {
    const v = viewer(req, mallIdOf(req.params), false);
    const q = req.query as { tab?: string; tag?: string; ts?: string; id?: string };
    const before = Number(q.ts) > 0 && Number(q.id) > 0 ? { ts: Number(q.ts), id: Number(q.id) } : undefined;
    const tab = q.tab === "following" || q.tab === "local" ? q.tab : "hot";
    const tag = typeof q.tag === "string" && q.tag.length <= 20 ? q.tag : undefined;
    return { ...service.community.feedPage(v, tab, tag, before), trends: service.community.trends(v) };
  });
  app.get("/api/malls/:id/social/posts/:pid", async (req) => service.community.thread(viewer(req, mallIdOf(req.params), false), pid(req.params)));
  app.get("/api/malls/:id/social/notices", async (req) => {
    const v = viewer(req, mallIdOf(req.params), false);
    return { posts: service.community.notices(v), traceBusy: service.compete.traceBusy(v.mallId) };
  });
  app.get("/api/malls/:id/social/account", async (req) => service.community.account(viewer(req, mallIdOf(req.params), false), String((req.query as { as?: string }).as ?? "").slice(0, 60)));
  app.get("/api/malls/:id/social/profile", async (req) => {
    const q = req.query as { key?: string; ts?: string; id?: string; tab?: string };
    const tab = q.tab === "replies" || q.tab === "reposts" ? q.tab : "posts";
    const key = String(q.key ?? "").slice(0, 60);
    const before = Number(q.ts) > 0 && Number(q.id) > 0 ? { ts: Number(q.ts), id: Number(q.id) } : undefined;
    return service.community.profile(viewer(req, mallIdOf(req.params), false), key, before, tab);
  });
  app.get("/api/malls/:id/social/bubbles", async (req) => {
    const id = mallIdOf(req.params);
    viewer(req, id, false);
    return { bubbles: service.community.bubbles(id) };
  });
  app.post("/api/malls/:id/social/posts", async (req) => {
    const b = body(req);
    const v = viewer(req, mallIdOf(req.params), true);
    const num = (x: unknown) => (x === undefined || x === null ? undefined : Number(x));
    const id = service.community.post(v, { text: b.text, type: b.type, replyTo: num(b.replyTo), quoteOf: num(b.quoteOf), as: b.as });
    // 不讓玩家等：審核在背景跑
    void service.community.review(content.ask.bind(content)).catch((e) => console.error("[social]", e));
    return { id };
  });
  app.post("/api/malls/:id/social/posts/:pid/react", async (req) => {
    const b = body(req);
    service.community.react(viewer(req, mallIdOf(req.params), true), pid(req.params), b.kind, b.on);
    return { ok: true };
  });
  app.get("/api/malls/:id/social/faces", async (req) => {
    const v = viewer(req, mallIdOf(req.params), false);
    const as = (req.query as { as?: string }).as;
    return service.community.art.faces(service.community.actor(v, as || undefined).key);
  });
  app.get("/api/social/art/:art", async (req, reply) => {
    const user = requireUser(req, repo, now());
    const art = service.community.art.read(Number((req.params as { art: string }).art), (key) => key === `u:${user.id}` || (/^[mgv]:/.test(key) && !!repo.member(Number(key.split(":")[1]), user.id)));
    if (!art) throw new ServiceError(404, "沒有這張圖");
    return reply.header("cache-control", "private, max-age=86400").header("x-content-type-options", "nosniff").type(art.mime).send(Buffer.from(art.data));
  });
  app.post("/api/malls/:id/social/art", { bodyLimit: 300 * 1024 }, async (req) => {
    const b = body(req);
    const v = viewer(req, mallIdOf(req.params), true);
    const slot = b.slot === "b" ? "b" : "a";
    const key = service.community.actor(v, b.as).key;
    const img = b.data === null ? null : decodeUpload(b.data);
    if (b.data !== null && !img) throw new ServiceError(400, "只收 200KB 以內的 PNG、JPEG、WebP 圖片");
    if (img && service.community.art.uploadsSince(key, now() - 86_400_000) >= 10) throw new ServiceError(429, "今天換太多次了，明天再來");
    service.community.art.upload(key, slot, img);
    return { ok: true };
  });
  app.post("/api/malls/:id/social/me", async (req) => {
    const b = body(req);
    service.community.setPersonName(viewer(req, mallIdOf(req.params), true), b.name, b.handle);
    return { ok: true };
  });
  app.post("/api/malls/:id/social/bio", async (req) => {
    const b = body(req);
    service.community.setBio(viewer(req, mallIdOf(req.params), true), b.bio, b.as);
    return { ok: true };
  });
  app.post("/api/malls/:id/social/follow", async (req) => {
    const b = body(req);
    service.community.follow(viewer(req, mallIdOf(req.params), true), b.key, b.on);
    return { ok: true };
  });

  /** 跨商場操作也要遵守集團內授權（permGate 只管遊戲指令）。沒被授權的成員維持現狀。見 docs/delegation.md */
  const assertDelegated = (mallId: number, userId: number, route: string) => {
    const perm = service.permLevels(mallId, userId);
    if (!perm) return;
    const deny = () => {
      throw new ServiceError(403, "你的授權不能做這個操作，請掌權者處理或提升授權");
    };
    // 改變規模與方向（合資、事業買賣、事業往來合約）只有掌權者
    if (/\/world\/(jv|sales|deals|rail-lines|guild)/.test(route)) deny();
    if (route.endsWith("/trade/funds")) {
      if (perm.fin !== "decide") deny();
    } else if (/\/(compete|rowdy|smear|troll|disclose|mole|probe|tip|sic|expose|special|scout|joint)$/.test(route)) {
      if (perm.ops !== "decide") deny(); // 直接花錢、沒有走核決額度的營運操作
    } else if (/\/world\/(alliance|trade)/.test(route)) {
      if (perm.ops === "view" || perm.ops === "none") deny();
    }
  };

  // ── 聯名協議（跨商場合作）：只有該商場的成員能操作
  const memberOf = (req: Parameters<typeof requireUser>[0], params: unknown, write = true) => {
    const mallId = mallIdOf(params);
    const { user } = write ? requireOperator(req, mallId) : requireReader(req, mallId);
    if (write) service.assertInWorld(mallId);
    if (write && req.method !== "GET") assertDelegated(mallId, user.id, req.routeOptions.url ?? "");
    if (write && /\/world\/(alliance|attack|rowdy|smear|troll|disclose|mole|probe|tip|sic|expose|scout|trade)/.test(req.routeOptions.url ?? "")) service.assertNotHq(mallId);
    return { user, mallId };
  };
  app.get("/api/malls/:id/world/alliances", async (req) => {
    const { mallId } = memberOf(req, req.params, false);
    // related：和你有共同經營者的真人商場（名錄用它標示「關係企業」，不能聯名、貿易、搶客）
    return { alliances: service.alliances.list(mallId), related: service.relatedMalls(mallId).map((id) => `m:${id}`) };
  });
  // 集團關係值：和這座商場（集團）有過往來的對象與關係值。集團成立初期，繼承來的關係打 8 折，之後慢慢回到 1.0。
  app.get("/api/malls/:id/world/relations", async (req) => {
    const { mallId } = memberOf(req, req.params, false);
    const st = service.sync(mallId);
    const scale = st.group ? groupScale((st.tick - st.group.foundedTick) * 50_000) : 1;
    const names = new Map(service.world.entries().map((e) => [e.key, e.name]));
    const rows = service.relations
      .partners(`m:${mallId}`)
      .filter((r) => names.has(r.key))
      .map((r) => {
        const value = scaleRelation(r.value, scale);
        return { key: publicKey(r.key), name: names.get(r.key)!, value, label: relationLabel(value), jointVenture: value >= RELATION_JV_MIN };
      });
    return { relations: rows, scale, grouped: !!st.group };
  });
  app.post("/api/malls/:id/world/alliance", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const b = body(req);
    const out = service.alliances.propose(mallId, service.world.resolve(str(b.target, "target", 3, 40)));
    service.logWorld(mallId, user.display_name, "送出了一份聯名邀請（或簽下聯名協議）");
    return { alliances: out };
  });
  app.post("/api/malls/:id/world/alliance/:aid/respond", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const b = body(req);
    if (typeof b.accept !== "boolean") throw new ServiceError(400, "請選擇接受或婉拒");
    const out = service.alliances.respond(mallId, aidOf(req.params), b.accept);
    service.logWorld(mallId, user.display_name, b.accept ? "接受了一份聯名協議" : "婉拒了一份聯名邀請");
    return { alliances: out };
  });
  app.post("/api/malls/:id/world/alliance/:aid/end", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const out = service.alliances.end(mallId, aidOf(req.params));
    service.logWorld(mallId, user.display_name, "結束了一份聯名協議（或取消邀請）");
    return { alliances: out };
  });
  app.post("/api/malls/:id/world/compete", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const b = body(req);
    const r = service.compete.attack(mallId, service.world.resolve(str(b.target, "target", 3, 40)), str(b.persona, "persona", 3, 12));
    service.logWorld(mallId, user.display_name, `對「${r.target}」辦了一場搶客促銷（花費 ¥${r.cost.toLocaleString("en-US")}）`);
    return r;
  });
  app.post("/api/malls/:id/world/rowdy", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const b = body(req);
    const r = service.compete.rowdy(mallId, service.world.resolve(str(b.target, "target", 3, 40)), user.id, b.scale === 1 || b.scale === 3 ? b.scale : 2);
    service.logWorld(mallId, user.display_name, `派人到「${r.target}」鬧場（花費 ¥${r.cost.toLocaleString("en-US")}）`);
    return r;
  });
  app.post("/api/malls/:id/world/smear", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const b = body(req);
    const r = service.compete.smear(mallId, service.world.resolve(str(b.target, "target", 3, 40)), str(b.topic, "topic", 3, 12), user.id);
    service.logWorld(mallId, user.display_name, `找人爆了「${r.target}」的料（花費 ¥${r.cost.toLocaleString("en-US")}）`);
    return r;
  });
  app.post("/api/malls/:id/world/troll", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const b = body(req);
    const key = b.target === undefined || b.target === null ? null : service.world.resolve(str(b.target, "target", 3, 40));
    const r = service.compete.troll(mallId, key, user.id, trollScaleOf(b.scale));
    service.logWorld(mallId, user.display_name, key === null ? `雇水軍灌自己好評（花費 ¥${r.cost.toLocaleString("en-US")}）` : `雇水軍洗「${r.target}」的負評（花費 ¥${r.cost.toLocaleString("en-US")}）`);
    return r;
  });
  app.post("/api/malls/:id/world/disclose", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const r = service.compete.disclose(mallId);
    service.logWorld(mallId, user.display_name, `委任律師追查匿名貼文（花費 ¥${r.cost.toLocaleString("en-US")}）`);
    return r;
  });
  app.get("/api/malls/:id/world/leads", async (req) => {
    const { mallId } = memberOf(req, req.params);
    const target = str((req.query as { target?: string }).target, "target", 3, 40);
    const key = service.world.resolve(target);
    return { ...service.compete.leads(mallId, key), cases: service.compete.cases(mallId, key) };
  });
  app.post("/api/malls/:id/world/mole", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const b = body(req);
    const r = service.compete.mole(mallId, service.world.resolve(str(b.target, "target", 3, 40)), user.id);
    service.logWorld(mallId, user.display_name, `向「${r.target}」的員工打聽內情（花費 ¥${r.cost.toLocaleString("en-US")}）`);
    return r;
  });
  app.post("/api/malls/:id/world/probe", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const b = body(req);
    const r = service.compete.probe(mallId, service.world.resolve(str(b.target, "target", 3, 40)), user.id);
    service.logWorld(mallId, user.display_name, `請徵信社查「${r.target}」的帳（花費 ¥${r.cost.toLocaleString("en-US")}）`);
    return r;
  });
  app.post("/api/malls/:id/world/tip", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const b = body(req);
    const r = service.compete.tip(mallId, service.world.resolve(str(b.target, "target", 3, 40)));
    service.logWorld(mallId, user.display_name, `向國稅局檢舉了「${r.target}」`);
    return r;
  });
  app.post("/api/malls/:id/world/sic", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const b = body(req);
    const r = service.compete.sic(mallId, service.world.resolve(str(b.target, "target", 3, 40)));
    service.logWorld(mallId, user.display_name, `請人「關照」了「${r.target}」`);
    return r;
  });
  app.post("/api/malls/:id/world/special", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const b = body(req);
    const r = service.specialTarget(mallId, str(b.vkey, "vkey", 3, 40), str(b.action, "action", 3, 10), service.world.resolve(str(b.target, "target", 3, 40)));
    service.logWorld(mallId, user.display_name, `透過事業對「${r.target}」出手`);
    return r;
  });
  app.post("/api/malls/:id/world/expose", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const b = body(req);
    const r = service.compete.expose(mallId, service.world.resolve(str(b.target, "target", 3, 40)));
    service.logWorld(mallId, user.display_name, `向媒體爆了「${r.target}」集團的料`);
    return r;
  });
  app.post("/api/malls/:id/world/scout", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const b = body(req);
    const r = service.compete.scout(mallId, service.world.resolve(str(b.target, "target", 3, 40)));
    service.logWorld(mallId, user.display_name, `刺探了「${r.target}」（花費 ¥${r.cost.toLocaleString("en-US")}）`);
    return r;
  });
  app.get("/api/malls/:id/world/scouts", async (req) => {
    const { mallId } = memberOf(req, req.params, false);
    return { scouts: service.compete.scouts(mallId) };
  });
  app.post("/api/malls/:id/world/trade/funds", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const b = body(req);
    const r = service.trade.sendFunds(mallId, service.world.resolve(str(b.target, "target", 3, 40)), Number(b.amount));
    service.logWorld(mallId, user.display_name, `送出支援資金 ¥${r.sent.toLocaleString("en-US")}`);
    return r;
  });
  app.post("/api/malls/:id/world/trade/goods", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const b = body(req);
    const r = service.trade.sendGoods(mallId, service.world.resolve(str(b.target, "target", 3, 40)), str(b.shopId, "shopId", 1, 40), Number(b.qty));
    service.logWorld(mallId, user.display_name, r.fee !== undefined ? `調了 ${r.sent} 份貨給關係企業（運費 ¥${r.fee.toLocaleString("en-US")}）` : `調了 ${r.sent} 份貨給友好商場${r.rescue ? "（缺貨救援）" : ""}`);
    return r;
  });
  // ── 私鐵路線（誰在經營、領營業許可）
  app.get("/api/malls/:id/world/rail-lines", async (req) => {
    const { mallId } = memberOf(req, req.params);
    return { lines: service.railLines.list(mallId) };
  });
  app.post("/api/malls/:id/world/rail-lines", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const b = body(req);
    const lines = service.railLines.claim(mallId, str(b.vkey, "vkey", 2, 30), str(b.line, "line", 2, 30));
    service.logWorld(mallId, user.display_name, `取得了私鐵路線「${str(b.line, "line", 2, 30)}」的營業許可`);
    return { lines };
  });
  // ── 玩家保險（8.1b）：被保人看得到的保險公司名錄、投保／改回；保險公司自己的保單清單
  app.get("/api/malls/:id/world/insurers", async (req) => {
    const { mallId } = memberOf(req, req.params, false);
    return { insurers: service.insurance.insurers(mallId), mine: service.insurance.policiesOf(mallId) };
  });
  app.post("/api/malls/:id/world/insurance", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const b = body(req);
    const insurer = b.insurer === null || b.insurer === undefined ? null : Number(b.insurer);
    service.chooseInsurer(mallId, user.id, Number(b.level), insurer);
    audit.record({ id: user.id, name: user.username }, "finance.chooseInsurer", `mall#${mallId}`, { insurer, level: b.level }, req.ip);
    service.logWorld(mallId, user.display_name, insurer === null ? "營業中斷險改回霞生命保険" : "營業中斷險改向玩家保險公司投保");
    return { insurers: service.insurance.insurers(mallId) };
  });
  // ── 玩家放款（階段 8.2）
  app.get("/api/malls/:id/world/lenders", async (req) => {
    const { mallId } = memberOf(req, req.params, false);
    return { lenders: service.lending.lenders(mallId), mine: service.lending.loansOf(mallId) };
  });
  app.post("/api/malls/:id/world/loans", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const b = body(req);
    service.borrowFromPlayer(mallId, user.id, Number(b.lender), Number(b.amount));
    audit.record({ id: user.id, name: user.username }, "finance.borrowFromPlayer", `mall#${mallId}`, { lender: b.lender, amount: b.amount }, req.ip);
    service.logWorld(mallId, user.display_name, "向玩家金融業借款");
    return { lenders: service.lending.lenders(mallId) };
  });
  app.post("/api/malls/:id/world/loans/repay", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const b = body(req);
    service.repayToPlayer(mallId, user.id, str(b.loanId, "loanId", 1, 20));
    audit.record({ id: user.id, name: user.username }, "finance.repayToPlayer", `mall#${mallId}`, { loanId: b.loanId }, req.ip);
    return { lenders: service.lending.lenders(mallId) };
  });
  // ── 合資事業
  const jidOf = (params: unknown): number => Number((params as { jid: string }).jid);
  app.get("/api/malls/:id/world/jv", async (req) => {
    const { mallId } = memberOf(req, req.params);
    return { deals: service.jv.list(mallId) };
  });
  app.post("/api/malls/:id/world/jv", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const b = body(req);
    const d = service.jv.propose(mallId, service.groupTarget(service.world.resolve(str(b.target, "target", 3, 40))), str(b.kind, "kind", 2, 20), Number(b.sharePct), Number(b.total));
    service.logWorld(mallId, user.display_name, `向「${d.otherName}」提出合資邀請（${d.kindName}）`);
    return { deal: d, deals: service.jv.list(mallId) };
  });
  app.post("/api/malls/:id/world/jv/:jid/respond", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const b = body(req);
    if (typeof b.accept !== "boolean") throw new ServiceError(400, "請選擇接受或婉拒");
    const d = service.jv.respond(mallId, jidOf(req.params), b.accept);
    service.logWorld(mallId, user.display_name, b.accept ? `接受了與「${d.otherName}」的合資` : "婉拒了一份合資邀請");
    return { deal: d, deals: service.jv.list(mallId) };
  });
  app.post("/api/malls/:id/world/jv/:jid/cancel", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const d = service.jv.cancel(mallId, jidOf(req.params));
    service.logWorld(mallId, user.display_name, "撤回了一份合資邀請");
    return { deal: d, deals: service.jv.list(mallId) };
  });
  app.post("/api/malls/:id/world/jv/:jid/end", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const d = service.jv.requestEnd(mallId, jidOf(req.params));
    service.logWorld(mallId, user.display_name, `提出解散與「${d.otherName}」的合資`);
    return { deal: d, deals: service.jv.list(mallId) };
  });
  app.post("/api/malls/:id/world/jv/:jid/agree", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const d = service.jv.agreeEnd(mallId, jidOf(req.params));
    service.logWorld(mallId, user.display_name, `同意解散與「${d.otherName}」的合資`);
    return { deal: d, deals: service.jv.list(mallId) };
  });
  // ── 事業出售
  const sidOf = (params: unknown): number => Number((params as { sid: string }).sid);
  app.get("/api/malls/:id/world/sales", async (req) => {
    const { mallId } = memberOf(req, req.params);
    return { deals: service.sales.list(mallId), sellable: service.sales.sellable(mallId) };
  });
  app.post("/api/malls/:id/world/sales", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const b = body(req);
    const d = service.sales.propose(mallId, service.groupTarget(service.world.resolve(str(b.target, "target", 3, 40))), str(b.vkey, "vkey", 2, 30), Number(b.price));
    service.logWorld(mallId, user.display_name, `向「${d.otherName}」提出事業出售邀請（${d.kindName}）`);
    return { deal: d, deals: service.sales.list(mallId) };
  });
  app.post("/api/malls/:id/world/sales/:sid/respond", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const b = body(req);
    if (typeof b.accept !== "boolean") throw new ServiceError(400, "請選擇接受或婉拒");
    const d = service.sales.respond(mallId, sidOf(req.params), b.accept);
    service.logWorld(mallId, user.display_name, b.accept ? `買下了「${d.otherName}」的事業` : "婉拒了一份事業出售邀請");
    return { deal: d, deals: service.sales.list(mallId) };
  });
  app.post("/api/malls/:id/world/sales/:sid/cancel", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const d = service.sales.cancel(mallId, sidOf(req.params));
    service.logWorld(mallId, user.display_name, "撤回了一份事業出售邀請");
    return { deal: d, deals: service.sales.list(mallId) };
  });
  // ── 外食自有品牌進駐：申請與雙方議價。:id 是呼叫者那一邊（品牌＝持有事業的狀態；商場＝被申請的商場）
  const eidOf = (params: unknown): number => Number((params as { eid: string }).eid);
  const entryTerms = (b: Record<string, unknown>) => ({ rent: Number(b.rent), commission: Number(b.commission), termDays: Number(b.termDays) });
  app.get("/api/malls/:id/brand-entries", async (req) => {
    const mallId = mallIdOf(req.params);
    requireReader(req, mallId);
    return service.brandEntries.list(mallId);
  });
  app.post("/api/malls/:id/brand-entries", async (req) => {
    const mallId = mallIdOf(req.params);
    const { user } = requireOperator(req, mallId);
    const b = body(req);
    service.brandEntries.propose(mallId, user.id, str(b.vkey, "vkey", 2, 30), str(b.brand, "brand", 1, 40), Number(b.target), entryTerms(b));
    return service.brandEntries.list(mallId);
  });
  app.post("/api/malls/:id/brand-names", async (req) => {
    const mallId = mallIdOf(req.params);
    const { user } = requireOperator(req, mallId);
    const b = body(req);
    service.brandEntries.nameBrand(mallId, user.id, str(b.vkey, "vkey", 2, 30), str(b.cat, "cat", 1, 40), str(b.name, "name", 1, 40));
    return service.brandEntries.list(mallId);
  });
  app.get("/api/malls/:id/own-brands", async (req) => {
    const mallId = mallIdOf(req.params);
    const { user } = requireOperator(req, mallId);
    return { brands: service.brandEntries.ownBrands(mallId, user.id) };
  });
  app.post("/api/malls/:id/own-brands", async (req) => {
    const mallId = mallIdOf(req.params);
    const { user } = requireOperator(req, mallId);
    const b = body(req);
    service.brandEntries.openOwn(mallId, user.id, Number(b.owner), str(b.vkey, "vkey", 2, 30), str(b.brand, "brand", 1, 40), Number(b.slot));
    return { brands: service.brandEntries.ownBrands(mallId, user.id) };
  });
  app.post("/api/malls/:id/brand-entries/:eid/:action", async (req) => {
    const mallId = mallIdOf(req.params);
    const { user } = requireOperator(req, mallId);
    const action = (req.params as { action: string }).action;
    if (action === "counter") service.brandEntries.counter(mallId, user.id, eidOf(req.params), entryTerms(body(req)));
    else if (action === "accept") service.brandEntries.accept(mallId, user.id, eidOf(req.params));
    else if (action === "leave") service.brandEntries.leave(mallId, user.id, eidOf(req.params));
    else if (action === "withdraw") service.brandEntries.withdraw(mallId, user.id, eidOf(req.params));
    else throw new ServiceError(404, "沒有這個動作");
    return service.brandEntries.list(mallId);
  });
  // ── 藝人作品首發。:id 是呼叫者那一邊
  app.get("/api/malls/:id/media", async (req) => {
    const mallId = mallIdOf(req.params);
    requireReader(req, mallId);
    return service.media.list(mallId);
  });
  app.post("/api/malls/:id/media", async (req) => {
    const mallId = mallIdOf(req.params);
    const { user } = requireOperator(req, mallId);
    const b = body(req);
    service.media.offer(mallId, user.id, str(b.vkey, "vkey", 2, 30), Number(b.work), str(b.kind, "kind", 1, 20), Number(b.target));
    return service.media.list(mallId);
  });
  app.post("/api/malls/:id/media/:mid/:action", async (req) => {
    const mallId = mallIdOf(req.params);
    const { user } = requireOperator(req, mallId);
    const { mid, action } = req.params as { mid: string; action: string };
    if (action === "accept") service.media.accept(mallId, user.id, Number(mid));
    else if (action === "decline") service.media.decline(mallId, user.id, Number(mid));
    else if (action === "list") service.media.shelve(mallId, user.id, Number(mid));
    else if (action === "delist") service.media.unshelve(mallId, user.id, Number(mid));
    else throw new ServiceError(404, "沒有這個動作");
    return service.media.list(mallId);
  });
  // ── 集團之間的往來（D3）：事業間委託、集團間聯合投標
  const didOf = (params: unknown): number => Number((params as { did: string }).did);
  app.get("/api/malls/:id/world/deals", async (req) => {
    const { mallId } = memberOf(req, req.params);
    return { deals: service.deals.list(mallId) };
  });
  app.post("/api/malls/:id/world/deals/commission", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const b = body(req);
    const d = service.deals.proposeCommission(mallId, service.groupTarget(service.world.resolve(str(b.target, "target", 3, 40))), str(b.kind, "kind", 2, 20), Number(b.rate), Number(b.days));
    service.logWorld(mallId, user.display_name, `向「${d.otherName}」提出事業委託（${d.commission?.kindName}）`);
    return { deal: d, deals: service.deals.list(mallId) };
  });
  app.post("/api/malls/:id/world/deals/joint", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const b = body(req);
    const d = service.deals.proposeJoint(mallId, service.groupTarget(service.world.resolve(str(b.target, "target", 3, 40))), str(b.tenderId, "tenderId", 3, 40), Number(b.price), str(b.ownKey, "ownKey", 2, 30), Number(b.ownPct));
    service.logWorld(mallId, user.display_name, `邀請「${d.otherName}」聯合投標「${d.joint?.title}」`);
    return { deal: d, deals: service.deals.list(mallId) };
  });
  app.post("/api/malls/:id/world/deals/:did/respond", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const b = body(req);
    if (typeof b.accept !== "boolean") throw new ServiceError(400, "請選擇接受或婉拒");
    const d = service.deals.respond(mallId, didOf(req.params), b.accept, typeof b.vkey === "string" ? b.vkey : undefined);
    service.logWorld(mallId, user.display_name, b.accept ? `接受了「${d.otherName}」的${d.type === "joint" ? "聯合投標" : "事業委託"}邀請` : `婉拒了「${d.otherName}」的${d.type === "joint" ? "聯合投標" : "事業委託"}邀請`);
    return { deal: d, deals: service.deals.list(mallId) };
  });
  app.post("/api/malls/:id/world/deals/:did/cancel", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const d = service.deals.cancel(mallId, didOf(req.params));
    service.logWorld(mallId, user.display_name, `結束／撤回了與「${d.otherName}」的${d.type === "joint" ? "聯合投標" : "事業委託"}`);
    return { deal: d, deals: service.deals.list(mallId) };
  });
  // ── 玩家商場 IPO（一級市場）
  const oidOf = (params: unknown): number => Number((params as { oid: string }).oid);
  app.get("/api/ipo", async (req) => {
    const user = requireUser(req, repo, now());
    return { offers: service.ipo.list(user.id) };
  });
  app.post("/api/ipo/:oid/order", async (req) => {
    const user = requireUser(req, repo, now());
    const b = body(req);
    const v = service.ipo.order(user.id, oidOf(req.params), Number(b.shares));
    return { offer: v, offers: service.ipo.list(user.id) };
  });
  app.post("/api/ipo/:oid/withdraw", async (req) => {
    const user = requireUser(req, repo, now());
    const v = service.ipo.withdraw(user.id, oidOf(req.params));
    return { offer: v, offers: service.ipo.list(user.id) };
  });
  app.get("/api/malls/:id/world/ipo", async (req) => {
    const { mallId } = memberOf(req, req.params);
    return { offers: service.ipo.historyOf(mallId) };
  });
  app.post("/api/malls/:id/world/ipo", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const v = service.ipo.open(mallId, user.id, Number(body(req).offered));
    service.logWorld(mallId, user.display_name, `公開發行新股 ${v.offered.toLocaleString()} 股，每股 ${v.price.toLocaleString()}`);
    return { offer: v, offers: service.ipo.historyOf(mallId) };
  });
  app.post("/api/malls/:id/world/ipo/:oid/cancel", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const v = service.ipo.cancel(mallId, user.id, oidOf(req.params));
    service.logWorld(mallId, user.display_name, "取消了公開發行");
    return { offer: v, offers: service.ipo.historyOf(mallId) };
  });
  // ── 商場 REIT（售後租回）
  app.get("/api/reit", async (req) => {
    const user = requireUser(req, repo, now());
    return { offers: service.reit.openOffers(user.id), mine: service.reit.mine(user.id) };
  });
  app.post("/api/reit/:mid/buy", async (req) => {
    const user = requireUser(req, repo, now());
    const v = service.reit.buy(user.id, Number((req.params as { mid: string }).mid), Number(body(req).units));
    return { reit: v, offers: service.reit.openOffers(user.id), mine: service.reit.mine(user.id) };
  });
  const reitRes = (userId: number, v: unknown) => ({ reit: v, offers: service.reit.openOffers(userId), mine: service.reit.mine(userId) });
  app.post("/api/reit/:mid/force", async (req) => {
    const user = requireUser(req, repo, now());
    return reitRes(user.id, service.reit.forceRedeem(Number((req.params as { mid: string }).mid), user.id));
  });
  app.post("/api/reit/:mid/ask", async (req) => {
    const user = requireUser(req, repo, now());
    const b = body(req);
    return reitRes(user.id, service.reit.ask(user.id, Number((req.params as { mid: string }).mid), Number(b.units), Number(b.price)));
  });
  app.post("/api/reit/ask/:aid/cancel", async (req) => {
    const user = requireUser(req, repo, now());
    return reitRes(user.id, service.reit.cancelAsk(user.id, Number((req.params as { aid: string }).aid)));
  });
  app.post("/api/reit/ask/:aid/buy", async (req) => {
    const user = requireUser(req, repo, now());
    return reitRes(user.id, service.reit.buyAsk(user.id, Number((req.params as { aid: string }).aid), Number(body(req).units)));
  });
  app.get("/api/malls/:id/world/reit", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    return { reit: service.reit.view(mallId, user.id) };
  });
  app.post("/api/malls/:id/world/reit/offer", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const v = service.reit.offer(mallId, user.id, Number(body(req).units), body(req).yield === undefined ? undefined : Number(body(req).yield));
    service.logWorld(mallId, user.display_name, `開放 REIT 認購（售後租回）共 ${v.offered.toLocaleString()} 口`);
    return { reit: v };
  });
  app.post("/api/malls/:id/world/reit/cancel", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    return { reit: service.reit.cancelOffer(mallId, user.id) };
  });
  app.post("/api/malls/:id/world/reit/redeem", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const v = service.reit.redeem(mallId, user.id);
    service.logWorld(mallId, user.display_name, "贖回了全部 REIT，租約結束");
    return { reit: v };
  });
  // ── 破產與重開（docs/bankruptcy.md）：程序本身走一般指令（fileRehab／fileBankruptcy／submitPlan／extendLoans），這裡是狀態、重開出資與重開
  app.get("/api/malls/:id/bankruptcy", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    return { bankruptcy: service.bankruptcy.view(mallId, user.id) };
  });
  app.post("/api/malls/:id/bankruptcy/pledge", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const b = body(req);
    return { bankruptcy: service.bankruptcy.pledge(mallId, user.id, Number(b.amount), b.relief === true) };
  });
  app.post("/api/malls/:id/bankruptcy/unpledge", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    return { bankruptcy: service.bankruptcy.unpledge(mallId, user.id) };
  });
  app.post("/api/malls/:id/bankruptcy/reopen", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    return { bankruptcy: service.bankruptcy.reopen(mallId, user.id) };
  });
  // ── 玩家商場二級市場（限價簿）
  app.get("/api/book", async (req) => {
    const user = requireUser(req, repo, now());
    return { books: service.book.list(user.id) };
  });
  app.get("/api/book/:mid/history", async (req) => {
    requireUser(req, repo, now());
    const range = (req.query as { range?: string }).range;
    const ok = range === "1d" || range === "5d" || range === "1m" || range === "3m" || range === "all";
    return service.book.history(Number((req.params as { mid: string }).mid), ok ? range : "1d");
  });
  // 股東會（階段 6.2）：股東（不一定是成員）看議案、提案、投票
  app.get("/api/malls/:id/resolutions", async (req) => {
    const user = requireUser(req, repo, now());
    return service.resolutionsOf(mallIdOf(req.params), user.id);
  });
  app.post("/api/malls/:id/resolutions", async (req) => {
    const user = requireUser(req, repo, now());
    const b = body(req);
    return service.resolutions.propose(user.id, mallIdOf(req.params), String(b.kind) as never, { name: typeof b.name === "string" ? b.name : undefined, amount: typeof b.amount === "number" ? b.amount : undefined, userId: typeof b.userId === "number" ? b.userId : undefined, op: typeof b.op === "string" ? b.op : undefined, price: typeof b.price === "number" ? b.price : undefined, keepLand: b.keepLand === true });
  });
  app.post("/api/resolutions/:rid/vote", async (req) => {
    const user = requireUser(req, repo, now());
    return service.resolutions.vote(user.id, Number((req.params as { rid: string }).rid), body(req).yes === true);
  });
  app.post("/api/resolutions/:rid/withdraw", async (req) => {
    const user = requireUser(req, repo, now());
    return service.resolutions.withdraw(user.id, Number((req.params as { rid: string }).rid));
  });
  app.post("/api/book/:mid/order", async (req) => {
    const user = requireUser(req, repo, now());
    const b = body(req);
    const side = b.side === "sell" ? "sell" : b.side === "buy" ? "buy" : null;
    if (!side) throw new ServiceError(400, "方向要是買或賣");
    const asMall = b.asMall === undefined || b.asMall === null ? null : Number(b.asMall);
    const v = service.book.place(user.id, Number((req.params as { mid: string }).mid), side, Number(b.shares), Number(b.price), asMall);
    return { book: v, books: service.book.list(user.id) };
  });
  app.post("/api/book/orders/:oid/cancel", async (req) => {
    const user = requireUser(req, repo, now());
    const v = service.book.cancel(user.id, oidOf(req.params));
    return { book: v, books: service.book.list(user.id) };
  });
  // ── 公開收購（TOB）
  const tidOf = (params: unknown): number => Number((params as { tid: string }).tid);
  app.get("/api/tob", async (req) => {
    const user = requireUser(req, repo, now());
    return { tobs: service.tob.list(user.id) };
  });
  app.post("/api/tob", async (req) => {
    const user = requireUser(req, repo, now());
    const b = body(req);
    const v = service.tob.create(user.id, Number(b.mallId), b.kind === "friendly" ? "friendly" : "hostile", Number(b.price), Number(b.maxShares), Number(b.minShares));
    return { tob: v, tobs: service.tob.list(user.id) };
  });
  app.post("/api/tob/:tid/tender", async (req) => {
    const user = requireUser(req, repo, now());
    const v = service.tob.tender(user.id, tidOf(req.params), Number(body(req).shares));
    return { tob: v, tobs: service.tob.list(user.id) };
  });
  app.post("/api/tob/:tid/accept", async (req) => {
    const user = requireUser(req, repo, now());
    const v = service.tob.accept(user.id, tidOf(req.params));
    return { tob: v, tobs: service.tob.list(user.id) };
  });
  app.post("/api/tob/:tid/extend", async (req) => {
    const user = requireUser(req, repo, now());
    const v = service.tob.extend(user.id, tidOf(req.params));
    return { tob: v, tobs: service.tob.list(user.id) };
  });
  app.post("/api/tob/:tid/raise", async (req) => {
    const user = requireUser(req, repo, now());
    const v = service.tob.raise(user.id, tidOf(req.params), Number(body(req).price));
    return { tob: v, tobs: service.tob.list(user.id) };
  });
  app.post("/api/tob/:tid/pill", async (req) => {
    const user = requireUser(req, repo, now());
    const v = service.tob.pill(user.id, tidOf(req.params));
    return { tob: v, tobs: service.tob.list(user.id) };
  });
  app.post("/api/tob/:tid/withdraw", async (req) => {
    const user = requireUser(req, repo, now());
    const v = service.tob.withdraw(user.id, tidOf(req.params));
    return { tob: v, tobs: service.tob.list(user.id) };
  });
  // ── 業界公會：自願加入、同業排行
  app.get("/api/malls/:id/world/guild/:kind", async (req) => {
    const { mallId } = memberOf(req, req.params);
    return service.guildBoard(mallId, str((req.params as { kind: string }).kind, "kind", 2, 20));
  });
  app.post("/api/malls/:id/world/guild", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const on = body(req).on === true;
    service.setGuild(mallId, on);
    service.logWorld(mallId, user.display_name, on ? "加入了業界公會" : "退出了業界公會");
    return { joined: on };
  });
  app.post("/api/malls/:id/world/alliance/:aid/joint", async (req) => {
    const { mallId, user } = memberOf(req, req.params);
    const out = service.alliances.joint(mallId, aidOf(req.params));
    service.logWorld(mallId, user.display_name, `辦了一場聯名活動（花費 ¥${out.cost.toLocaleString("en-US")}）`);
    return { alliances: out.views, cost: out.cost };
  });

  // ── AI 內容管理
  app.get("/api/admin/ai/status", async (req) => {
    const b = content.budget();
    return {
      enabled: content.enabled,
      model: config.ai.model,
      budget: { ...b, windowStart: new Date(b.windowStart).toISOString(), windowEnd: new Date(b.windowEnd).toISOString() },
      pool: {
        news: repo.contentCount("news", "active"),
        review: repo.contentCount("review", "active"),
        eventActive: repo.contentCount("event", "active"),
        eventPending: repo.contentCount("event", "pending"),
        brand: repo.contentCount("brand", "active"),
        dish: repo.contentCount("dish", "active"),
        regularActive: repo.contentCount("regular", "active"),
        regularPending: repo.contentCount("regular", "pending"),
      },
      recent: repo.ledgerRecent(10),
    };
  });
  app.get("/api/admin/ai/items", async (req) => {
    const q = req.query as { kind?: string; status?: string };
    return { items: repo.contentList(q.kind ?? null, q.status ?? null, 100) };
  });
  app.post("/api/admin/ai/generate", async (req) => {
    const b = body(req);
    if (!["news", "review", "event", "brand", "dish", "regular"].includes(b.kind as string)) throw new ServiceError(400, "kind 無效");
    const count = typeof b.count === "number" ? Math.min(20, Math.max(1, Math.floor(b.count))) : undefined;
    note(req, "ai.generate", String(b.kind), { count });
    return content.generate(b.kind as ContentKind, count);
  });
  app.post("/api/admin/ai/events/:id/:action", async (req) => {
    const p = req.params as { id: string; action: string };
    const id = Number(p.id);
    const ok = p.action === "approve" ? content.approveEvent(id) : p.action === "reject" ? content.rejectEvent(id) : false;
    note(req, `ai.event.${p.action}`, `content#${id}`);
    if (!ok) throw new ServiceError(400, "找不到這個事件，或狀態不允許這個操作");
    return { ok: true };
  });
  app.post("/api/admin/ai/items/:id/remove", async (req) => {
    note(req, "ai.remove", `content#${(req.params as { id: string }).id}`);
    if (!content.removeText(Number((req.params as { id: string }).id))) throw new ServiceError(400, "找不到這則內容");
    return { ok: true };
  });

  // ── 管理後台：概況、商場與使用者
  app.get("/api/admin/db-health", async () => deps.health.last());
  app.get("/api/admin/overview", async (req) => {
    return {
      users: repo.allUsers(),
      serverTick: service.serverTick(),
      malls: repo.allMalls().map((m) => ({ ...m, online: service.connectionsOf(m.id), members_list: repo.members(m.id), ...(service.summary(m.id) ?? { level: 0, funds: 0, tick: 0, day: 0, flags: {}, lag: null, paused: false }) })),
    };
  });
  app.post("/api/admin/users/:id/reset-password", async (req) => {
    const id = Number((req.params as { id: string }).id);
    const target = repo.userById(id);
    if (!target) throw new ServiceError(404, "找不到這位使用者");
    if (target.role === "overseer") throw new ServiceError(400, "Overseer 沒有密碼，要換金鑰請用伺服器上的指令列");
    note(req, "user.reset-password", `user#${id}(${target.username})`);
    const temp = randomBytes(9).toString("base64url");
    repo.setPassHash(id, await hashPassword(temp));
    repo.deleteSessionsOfUser(id);
    return { tempPassword: temp };
  });
  app.post("/api/admin/users/:id/delete", async (req) => {
    const id = Number((req.params as { id: string }).id);
    const target = repo.userById(id);
    if (!target) throw new ServiceError(404, "找不到這位使用者");
    if (target.role === "overseer") throw new ServiceError(400, "不能刪除 Overseer 帳號");
    note(req, "user.delete", `user#${id}(${target.username})`);
    service.adminDeleteUser(id);
    return { ok: true };
  });
  app.post("/api/admin/malls/:id/delete", async (req) => {
    const id = Number((req.params as { id: string }).id);
    const mall = repo.mallById(id);
    if (!mall) throw new ServiceError(404, "找不到這座商場");
    note(req, "mall.dissolve", `mall#${id}(${mall.name})`);
    service.dissolveMall(id);
    return { ok: true };
  });

  // ── 商場與成員管理
  const idParam = (req: { params: unknown }, name = "id"): number => {
    const id = Number((req.params as Record<string, string>)[name]);
    if (!Number.isInteger(id) || id < 1) throw new ServiceError(400, "編號無效");
    return id;
  };
  const mallLabel = (id: number): string => `mall#${id}(${repo.mallById(id)?.name ?? "?"})`;
  const userLabel = (id: number): string => `user#${id}(${repo.userById(id)?.username ?? "?"})`;

  app.post("/api/admin/users/:id/rename", async (req) => {
    const id = idParam(req);
    if (!repo.userById(id)) throw new ServiceError(404, "找不到這位使用者");
    const name = str(body(req).displayName, "暱稱", 1, 20);
    note(req, "user.rename", userLabel(id), { displayName: name });
    repo.setDisplayName(id, name);
    for (const m of repo.mallsOfUser(id)) service.announceMembersOf(m.id);
    return { ok: true };
  });
  app.post("/api/admin/users/:id/logout", async (req) => {
    const id = idParam(req);
    if (!repo.userById(id)) throw new ServiceError(404, "找不到這位使用者");
    note(req, "user.logout-all", userLabel(id));
    repo.deleteSessionsOfUser(id);
    return { ok: true };
  });
  app.post("/api/admin/malls/:id/rename", async (req) => {
    const id = idParam(req);
    const name = str(body(req).name, "商場名稱", 1, 30);
    note(req, "mall.rename", mallLabel(id), { name });
    service.adminRenameMall(id, name);
    return { ok: true };
  });
  app.post("/api/admin/malls/:id/funds", async (req) => {
    const id = idParam(req);
    const funds = body(req).funds;
    if (typeof funds !== "number") throw new ServiceError(400, "金額不正確");
    note(req, "mall.funds", mallLabel(id), { funds });
    service.adminSetFunds(id, funds);
    return { ok: true };
  });
  app.post("/api/admin/malls/:id/level", async (req) => {
    const id = idParam(req);
    const level = body(req).level;
    if (typeof level !== "number") throw new ServiceError(400, "等級不正確");
    note(req, "mall.level", mallLabel(id), { level });
    service.adminSetLevel(id, level);
    return { ok: true };
  });
  app.post("/api/admin/malls/:id/clock", async (req) => {
    const id = idParam(req);
    const b = body(req);
    const patch: ClockPatch = {};
    if (b.speed !== undefined) {
      if (typeof b.speed !== "string" || !speedPreset(b.speed)) throw new ServiceError(400, "流速檔位無效");
      patch.speed = b.speed as ClockPatch["speed"];
    }
    for (const key of ["paused", "pauseOnEvents"] as const) {
      if (b[key] !== undefined) {
        if (typeof b[key] !== "boolean") throw new ServiceError(400, `${key} 格式不正確`);
        patch[key] = b[key] as boolean;
      }
    }
    note(req, "mall.clock", mallLabel(id), patch);
    const a = req.actor!;
    service.setClock(id, { id: a.id, displayName: "Overseer" }, patch);
    return { ok: true };
  });
  app.post("/api/admin/malls/:id/notice", async (req) => {
    const id = idParam(req);
    const text = str(body(req).text, "通知內容", 4, 120);
    note(req, "mall.notice", mallLabel(id), { text });
    service.adminNotice(id, text);
    return { ok: true };
  });
  app.post("/api/admin/malls/:id/members", async (req) => {
    const id = idParam(req);
    const b = body(req);
    const uid = typeof b.userId === "number" ? b.userId : NaN;
    if (!Number.isInteger(uid)) throw new ServiceError(400, "使用者編號無效");
    const role = typeof b.role === "string" && ROLE_IDS.includes(b.role) ? (b.role as RoleId) : "ops";
    note(req, "mall.member-add", `${mallLabel(id)} ← ${userLabel(uid)}`, { role });
    service.adminAddMember(id, uid, role);
    return { ok: true };
  });
  app.post("/api/admin/malls/:id/members/:uid/remove", async (req) => {
    const id = idParam(req);
    const uid = idParam(req, "uid");
    note(req, "mall.member-remove", `${mallLabel(id)} ✕ ${userLabel(uid)}`);
    service.adminRemoveMember(id, uid);
    return { ok: true };
  });
  // 只跑一次：把已經在營運、成員沒各自投入起始資金的商場補成每人一份，股份均分
  app.post("/api/admin/malls/:id/settle-grants", async (req) => {
    const id = idParam(req);
    note(req, "mall.settle-grants", mallLabel(id));
    return service.adminSettleGrants(id);
  });
  app.post("/api/admin/malls/:id/owner", async (req) => {
    const id = idParam(req);
    const rawUid = body(req).userId;
    const uid = typeof rawUid === "number" ? rawUid : NaN;
    if (!Number.isInteger(uid)) throw new ServiceError(400, "使用者編號無效");
    note(req, "mall.owner", `${mallLabel(id)} → ${userLabel(uid)}`);
    service.adminSetOwner(id, uid);
    return { ok: true };
  });

  // ── 隨機事件：Overseer 手寫、上下架、對商場觸發
  const targetsOf = (v: unknown): "all" | number[] => {
    if (v === "all") return "all";
    if (Array.isArray(v) && v.length > 0 && v.length <= 200 && v.every((x) => Number.isInteger(x) && x > 0)) return v as number[];
    throw new ServiceError(400, "請選擇要套用的商場（全部，或指定幾座）");
  };
  // 位置總覽：各站使用數、哪些商場在哪站（含世界裡的 NPC 商場，管理室才看得到）
  app.get("/api/admin/sites", async () => {
    const list = service.siteList();
    const byStation: Record<string, string[]> = {};
    const idsByStation: Record<string, number[]> = {};
    for (const row of repo.allSites()) {
      (byStation[row.station] ??= []).push(repo.mallById(row.mallId)?.name ?? `#${row.mallId}`);
      (idsByStation[row.station] ??= []).push(row.mallId); // 玩家商場排在前面，索引和 malls 對齊
    }
    for (const [npc, st] of Object.entries(NPC_STATION)) if (!NPC_CONVERTED.has(npc)) (byStation[st] ??= []).push(`${npc}（世界商場）`);
    return {
      enabled: SITE_FEATURE.enabled,
      required: list.required,
      withoutSite: repo.mallsWithoutSite().map((id) => ({ id, name: repo.mallById(id)?.name ?? `#${id}` })),
      stations: list.stations.filter((s) => (s.used as number) > 0).map((s) => ({ id: s.id, name: s.name, tierName: s.tierName, zoneName: s.zoneName, capacity: s.capacity, used: s.used, malls: byStation[s.id as string] ?? [] })),
      totalStations: list.stations.length,
      allStations: list.stations.map((s) => ({ ...s, malls: byStation[s.id as string] ?? [], mallIds: idsByStation[s.id as string] ?? [] })),
    };
  });
  app.get("/api/admin/events", async () => ({
    events: repo.contentList("event", null, 500).map((r) => ({ id: r.id, status: r.status, model: r.model, createdAt: r.created_at, def: r.payload })),
    catalog: EVENTS.map((e) => ({ id: e.id, title: e.title, category: e.category, hasChoice: !!e.choice, source: e.id.startsWith("ov_") ? "overseer" : e.id.startsWith("ai_") ? "ai" : "builtin" })),
  }));
  app.post("/api/admin/events", async (req) => {
    const b = body(req);
    note(req, "event.create", String((b.event as { title?: unknown } | undefined)?.title ?? ""));
    try {
      return content.addManualEvent(b.event);
    } catch (e) {
      throw new ServiceError(400, e instanceof Error ? e.message : "事件格式不正確");
    }
  });
  app.post("/api/admin/events/:id/retire", async (req) => {
    const id = idParam(req);
    note(req, "event.retire", `content#${id}`);
    if (!content.rejectEvent(id)) throw new ServiceError(400, "找不到這個事件，或狀態不允許這個操作");
    return { ok: true };
  });
  app.post("/api/admin/events/:id/activate", async (req) => {
    const id = idParam(req);
    note(req, "event.activate", `content#${id}`);
    if (!content.activateEvent(id)) throw new ServiceError(400, "只有已下架的事件可以重新上線");
    return { ok: true };
  });
  app.post("/api/admin/events/trigger", async (req) => {
    const b = body(req);
    const eventId = str(b.eventId, "事件", 3, 60);
    if (!EVENTS.some((e) => e.id === eventId)) throw new ServiceError(404, "找不到這個事件");
    const malls = targetsOf(b.malls);
    note(req, "event.trigger", eventId, { malls });
    return { sent: service.adminBroadcast(malls, "admin_event", { eventId }) };
  });

  // ── 股市：臨時暫停交易、調整每日買進與持股上限（不動價格；價格是種子與時間的純函式）
  const marketAdminView = () => {
    const m = service.market;
    return { status: m.status(), halt: m.haltInfo(), limits: m.limits(), defaults: { dailyBuyLimit: MARKET_DAILY_BUY_LIMIT, holdCap: MARKET_HOLD_CAP } };
  };
  app.get("/api/admin/market", async () => marketAdminView());
  app.post("/api/admin/market/halt", async (req) => {
    const b = body(req);
    const on = b.on === true;
    const reason = typeof b.reason === "string" ? b.reason.trim().slice(0, 80) : "";
    note(req, on ? "market.halt" : "market.resume", "market", { reason });
    service.market.setHalt(on, reason);
    return marketAdminView();
  });
  app.post("/api/admin/market/limits", async (req) => {
    const b = body(req);
    const pick = (v: unknown) => (v === null || v === undefined ? null : typeof v === "number" ? v : Number.NaN);
    const patch = { dailyBuyLimit: pick(b.dailyBuyLimit), holdCap: pick(b.holdCap) };
    note(req, "market.limits", "market", patch);
    service.market.setLimits(patch);
    return marketAdminView();
  });

  // ── 全服供應衝擊：看排程（純函式，伺服器 tick 決定）、手動對指定供應商加一段衝擊
  app.get("/api/admin/supply-shocks", async () => {
    const tick = service.serverTick();
    const day = Math.floor(tick / TICKS_PER_DAY);
    const rows = [];
    for (let d = Math.max(0, day - 10); d <= day + 7; d++) {
      for (const sh of shocksStartingOnDay(d)) {
        if (sh.endTick <= tick) continue;
        const def = SUPPLIER_BY_ID[sh.supplierId];
        rows.push({
          id: sh.id,
          supplierId: sh.supplierId,
          supplier: def?.name ?? sh.supplierId,
          family: SUPPLY_FAMILIES[sh.family].name,
          kind: sh.kind,
          label: SHOCK_KINDS[sh.kind].label,
          icon: SHOCK_KINDS[sh.kind].icon,
          warnTick: sh.warnTick,
          startTick: sh.startTick,
          endTick: sh.endTick,
          fill: sh.fill,
          priceMult: sh.priceMult ?? null,
          phase: sh.startTick > tick ? (sh.warnTick <= tick ? "warning" : "scheduled") : "live",
        });
      }
    }
    rows.sort((a, b) => a.startTick - b.startTick);
    return { tick, shocks: rows };
  });
  app.post("/api/admin/supply-shocks/trigger", async (req) => {
    const b = body(req);
    const supplierId = str(b.supplierId, "供應商", 3, 40);
    const def = SUPPLIER_BY_ID[supplierId];
    if (!def) throw new ServiceError(404, "找不到這家供應商");
    const kind = typeof b.kind === "string" && b.kind in SHOCK_KINDS ? (b.kind as ShockKind) : null;
    if (!kind) throw new ServiceError(400, "衝擊種類不正確");
    const days = typeof b.days === "number" && Number.isFinite(b.days) ? Math.min(10, Math.max(1, Math.round(b.days))) : 3;
    const fill = typeof b.fill === "number" && Number.isFinite(b.fill) ? Math.min(1, Math.max(0, b.fill)) : SHOCK_KINDS[kind].fill[0];
    let malls = targetsOf(b.malls);
    // 指定氣候區（7.5f）：只套用在所在站屬於該區的商場；沒給＝全國
    const zone = typeof b.zone === "string" && b.zone in SITE_ZONES ? b.zone : null;
    if (zone) {
      const ids = malls === "all" ? repo.allMallIds() : malls;
      malls = ids.filter((id) => zoneOfSite(repo.siteOf(id) ?? undefined) === zone);
      if (malls.length === 0) throw new ServiceError(400, "這個區域目前沒有符合的商場（位置功能關閉時所有商場都沒有位置）");
    }
    note(req, "supply.shock", supplierId, { kind, days, fill, malls, zone });
    return { sent: service.adminBroadcast(malls, "admin_supply_shock", { supplierId, kind, days, fill }) };
  });

  // ── 天氣：對全部（不含測試商場）或指定商場套用一段天氣
  app.post("/api/admin/weather", async (req) => {
    const b = body(req);
    const kind = typeof b.kind === "string" && b.kind in WEATHER_NAMES ? b.kind : null;
    if (!kind) throw new ServiceError(400, "天氣種類不正確");
    const temp = typeof b.temp === "number" && Number.isFinite(b.temp) ? Math.round(Math.min(42, Math.max(-10, b.temp))) : 22;
    const hours = typeof b.hours === "number" && Number.isFinite(b.hours) ? Math.min(72, Math.max(1, b.hours)) : 12;
    const malls = targetsOf(b.malls);
    note(req, "weather.set", malls === "all" ? "all" : `malls:${malls.join(",")}`, { kind, temp, hours });
    return { sent: service.adminBroadcast(malls, "admin_weather", { kind, temp, ticks: Math.round(hours * 12) }) };
  });

  // ── NPC 商場：調整、自動出手設定、手動出手
  const npcIdParam = (req: { params: unknown }): string => {
    const id = (req.params as { id?: string }).id ?? "";
    if (!NPC_BY_ID[id]) throw new ServiceError(404, "找不到這座 NPC 商場");
    return id;
  };
  const npcActionView = (r: { id: number; ts: number; npc_id: string; action: string; target_key: string; detail: string; manual: number }) => ({
    id: r.id,
    ts: r.ts,
    npcId: r.npc_id,
    npcName: service.world.npc.entryAny(r.npc_id)?.name ?? r.npc_id,
    action: r.action,
    target: r.target_key.startsWith("#") ? r.target_key : (service.world.entries().find((e) => e.key === r.target_key)?.name ?? r.target_key),
    detail: r.detail,
    manual: r.manual === 1,
  });
  app.get("/api/admin/npc", async () => {
    const t = now();
    const rows = service.world.npc.overrideRows();
    return {
      settings: { auto: service.world.npc.auto(), activity: service.world.npc.activity(), baseProbPerHour: NPC_BASE_P },
      npcs: NPC_MALLS.map((def) => {
        const e = service.world.npc.entryAny(def.id, t)!;
        const ov = rows.find((r) => r.npcId === def.id);
        return {
          id: def.id,
          publicKey: publicKey(`n:${def.id}`),
          baseName: def.name,
          converted: NPC_CONVERTED.has(def.id),
          entry: { name: e.name, level: e.level, stars: e.stars, score: e.score, localRep: e.localRep, touristHeat: e.touristHeat, revenue30: e.revenue30, shops: e.shops, stockouts: e.stockouts },
          override: ov?.override ?? null,
          expiresAt: ov?.expiresAt ?? 0,
          pending: service.npcActor.pendingOf(def.id),
          actions24h: repo.npcActionCount(def.id, null, t - 86_400_000),
          recent: repo.npcActions(5, def.id).map(npcActionView),
        };
      }),
    };
  });
  app.get("/api/admin/npc/actions", async (req) => {
    const limit = Math.min(200, Math.max(1, Number((req.query as { limit?: string }).limit) || 50));
    return { actions: repo.npcActions(limit).map(npcActionView) };
  });
  app.post("/api/admin/npc/settings", async (req) => {
    const b = body(req);
    if (b.auto !== undefined) {
      if (typeof b.auto !== "boolean") throw new ServiceError(400, "auto 格式不正確");
      service.world.npc.setAuto(b.auto);
    }
    if (b.activity !== undefined) {
      if (typeof b.activity !== "number" || !Number.isFinite(b.activity)) throw new ServiceError(400, "activity 格式不正確");
      service.world.npc.setActivity(b.activity);
    }
    note(req, "npc.settings", "", { auto: b.auto, activity: b.activity });
    return { auto: service.world.npc.auto(), activity: service.world.npc.activity() };
  });
  app.post("/api/admin/npc/:id/override", async (req) => {
    const id = npcIdParam(req);
    const b = body(req);
    const hours = typeof b.hours === "number" && b.hours > 0 ? Math.min(24 * 365, b.hours) : 0;
    note(req, "npc.override", `npc:${id}`, { override: b.override, hours });
    const ov = service.world.npc.set(id, b.override, hours > 0 ? now() + hours * 3_600_000 : 0);
    return { override: ov };
  });
  app.post("/api/admin/npc/:id/clear", async (req) => {
    const id = npcIdParam(req);
    note(req, "npc.clear", `npc:${id}`);
    service.world.npc.clear(id);
    return { ok: true };
  });
  app.post("/api/admin/npc/:id/act", async (req) => {
    const id = npcIdParam(req);
    const b = body(req) as Record<string, unknown>;
    const act: ManualAction = {
      action: b.action as ManualAction["action"],
      target: typeof b.target === "string" ? b.target : undefined,
      persona: typeof b.persona === "string" ? b.persona : undefined,
      allianceId: typeof b.allianceId === "number" ? b.allianceId : undefined,
      accept: typeof b.accept === "boolean" ? b.accept : undefined,
      ignoreLimits: b.ignoreLimits === true,
    };
    note(req, "npc.act", `npc:${id}`, { ...act });
    return { message: service.npcActor.manual(id, act) };
  });

  // ── 虛擬玩家（docs/virtual-players.md）：清單、設定（人數上限／每日自動加入）、手動加入、凍結／淘汰、立刻上線
  app.get("/api/admin/covert", async () => {
    const npcNames = new Map(service.world.entries().map((e) => [e.key, e.name]));
    const nameOf = (key: string) => (key.startsWith("m:") ? (repo.mallById(Number(key.slice(2)))?.name ?? `已收掉的商場 #${key.slice(2)}`) : (npcNames.get(publicKey(key)) ?? NPC_MALLS.find((n) => `n:${n.id}` === key)?.name ?? key));
    const attackerKey = (id: number) => (id >= 0 ? `m:${id}` : `n:${npcIdFromNumeric(id) ?? id}`);
    return { rows: covertLog(repo, nameOf, attackerKey) };
  });
  app.get("/api/admin/social", async (req) => {
    const f = (req.query as { filter?: string }).filter;
    return { posts: service.community.adminList(f === "hidden" || f === "pending" || f === "player" ? f : "all") };
  });
  app.post("/api/admin/social/ban", async (req) => {
    const b = body(req);
    const key = str(b.key, "帳號", 1, 40);
    const on = b.on !== false;
    service.community.ban(key, on);
    note(req, on ? "social.ban" : "social.unban", key);
    return { ok: true };
  });
  app.post("/api/admin/social/face", async (req) => {
    const key = str(body(req).key, "帳號", 1, 60);
    service.community.art.takedown(key);
    note(req, "social.face.hide", key);
    return { ok: true };
  });
  app.post("/api/admin/social/:pid", async (req) => {
    const id = Number((req.params as { pid: string }).pid);
    const hide = body(req).hide !== false;
    service.community.moderate(id, hide);
    note(req, hide ? "social.hide" : "social.restore", `post#${id}`);
    return { ok: true };
  });

  app.get("/api/admin/virtual", async () => ({
    settings: service.virtual.settings(),
    players: service.virtual.list(),
    pending: service.virtual.pending(),
    recent: service.virtual.recent(80),
    retention: (({ pool: _p, ...r }) => r)(service.virtual.retention()),
    joined24h: repo.virtualRows().filter((r) => r.born_at > now() - 86_400_000 && r.source === "auto").length,
  }));
  app.post("/api/admin/virtual/settings", async (req) => {
    const b = body(req) as Record<string, unknown>;
    const patch = {
      ...(typeof b.enabled === "boolean" ? { enabled: b.enabled } : {}),
      ...(typeof b.maxPlayers === "number" ? { maxPlayers: b.maxPlayers } : {}),
      ...(typeof b.joinPerDay === "number" ? { joinPerDay: b.joinPerDay } : {}),
    };
    const out = service.virtual.setSettings(patch);
    note(req, "virtual.settings", "", { ...patch });
    return out;
  });
  app.post("/api/admin/virtual/add", async (req) => {
    const b = body(req) as Record<string, unknown>;
    const policy = b.policy === "diligent" || b.policy === "periodic" || b.policy === "lazy" || b.policy === "chaotic" ? b.policy : undefined;
    const userId = service.virtual.addManual({
      policy,
      displayName: typeof b.displayName === "string" ? b.displayName.slice(0, 20) : undefined,
      mallName: typeof b.mallName === "string" ? b.mallName.slice(0, 30) : undefined,
      malls: typeof b.malls === "number" ? b.malls : undefined,
    });
    note(req, "virtual.add", `virtual:${userId}`, { policy: policy ?? "random" });
    return { userId };
  });
  app.post("/api/admin/virtual/:id/state", async (req) => {
    const id = Number((req.params as { id: string }).id);
    const st = (body(req) as { state?: string }).state;
    if (st !== "active" && st !== "idle" && st !== "retired") throw new ServiceError(400, "狀態只能是 active／idle／retired");
    service.virtual.setState(id, st);
    note(req, "virtual.state", `virtual:${id}`, { state: st });
    return { ok: true };
  });
  app.post("/api/admin/virtual/:id/visit", async (req) => {
    const id = Number((req.params as { id: string }).id);
    note(req, "virtual.visit", `virtual:${id}`);
    return service.virtual.visitNow(id);
  });

  // ── 營運與玩家數據
  app.get("/api/admin/metrics/live", async () => ({ now: metrics.live(), recent: repo.samples(now() - 3 * 3_600_000, now() + 1, 200) }));
  app.get("/api/admin/metrics", async (req) => {
    const q = req.query as { from?: string; to?: string; limit?: string };
    const to = Number(q.to) || now() + 1;
    const from = Number(q.from) || to - 24 * 3_600_000;
    const limit = Math.min(5000, Math.max(10, Number(q.limit) || 1500));
    const rows = repo.samples(from, to, 50_000);
    // 區間太長時等距抽樣，免得圖表與傳輸太大
    const step = Math.max(1, Math.ceil(rows.length / limit));
    return { from, to, samples: rows.filter((_, i) => i % step === 0) };
  });
  app.get("/api/admin/metrics/daily", async (req) => {
    const days = Math.min(365, Math.max(1, Number((req.query as { days?: string }).days) || 30));
    return { days: repo.dailyStats(days).reverse() };
  });
  app.get("/api/admin/metrics/export", async (req, reply) => {
    const q = req.query as { kind?: string; format?: string; from?: string; to?: string };
    const kind = q.kind === "daily" ? "daily" : "samples";
    const format = q.format === "json" ? "json" : "csv";
    const to = Number(q.to) || now() + 1;
    const from = Number(q.from) || to - 7 * 86_400_000;
    note(req, "metrics.export", kind, { format, from, to });
    const stamp = new Date(now()).toISOString().slice(0, 10);
    const rows = kind === "daily" ? (repo.dailyStats(3650).reverse() as unknown as DailyStat[]) : (repo.samples(from, to, 200_000) as unknown as MetricsSample[]);
    reply.header("content-disposition", `attachment; filename="coidle-${kind}-${stamp}.${format}"`);
    if (format === "json") return reply.type("application/json").send(JSON.stringify(rows));
    return reply.type("text/csv; charset=utf-8").send(kind === "daily" ? dailyCsv(rows as DailyStat[]) : sampleCsv(rows as MetricsSample[]));
  });

  // ── 平衡數據：每座商場每個遊戲日一列（永久保存），給管理室看圖與匯出
  const balanceRange = (q: { days?: string; from?: string; to?: string; mall?: string }) => {
    // day 是遊戲日序；沒指定 from 就取「最近 days 個遊戲日」（預設 60）
    const all = repo.balanceRows(0, 1e9, q.mall ? Number(q.mall) : undefined);
    const maxDay = all.reduce((a, r) => Math.max(a, r.day), 0);
    const fromDay = Number(q.from) || maxDay - (Math.min(3650, Math.max(1, Number(q.days) || 60)) - 1);
    const toDay = Number(q.to) || Infinity;
    return all.filter((r) => r.day >= fromDay && r.day <= toDay);
  };
  // 玩家保險稽核（8.1b）：承保額度、損失率、7 天淨流量與系統墊付
  app.get("/api/admin/insurance", async (req) => {
    note(req, "insurance.view", "all", {});
    return { insurers: service.insurance.adminView() };
  });
  app.get("/api/admin/lending", async (req) => {
    note(req, "lending.view", "all", {});
    return { lenders: service.lending.adminView() };
  });
  app.get("/api/admin/ventures", async (req) => {
    note(req, "venture.view", "all", {});
    return { groups: service.adminVentures() };
  });
  app.get("/api/admin/balance", async (req) => {
    const rows = balanceRange(req.query as never).slice(-8000);
    const names = new Map(repo.allMalls().map((m) => [m.id, m]));
    return {
      // 下拉選單要列出所有有資料的商場，不能只列目前篩到的
      malls: repo.balanceMallIds().map((id) => ({ id, name: repo.mallDisplayName(id), sandbox: names.get(id)?.sandbox ?? 0 })),
      rows: rows.map((r) => ({ ...r, detail: JSON.parse(r.detail_json) as unknown, detail_json: undefined })),
    };
  });
  app.get("/api/admin/balance/export", async (req, reply) => {
    const q = req.query as { kind?: string; format?: string; days?: string; from?: string; to?: string; mall?: string };
    const kind = q.kind === "shop" ? "shop" : "mall";
    const format = q.format === "json" ? "json" : "csv";
    const rows = balanceRange(q);
    note(req, "balance.export", kind, { format, rows: rows.length });
    const stamp = new Date(now()).toISOString().slice(0, 10);
    reply.header("content-disposition", `attachment; filename="coidle-balance-${kind}-${stamp}.${format}"`);
    if (format === "json") return reply.type("application/json").send(JSON.stringify(rows.map((r) => ({ ...r, detail: JSON.parse(r.detail_json) as unknown, detail_json: undefined }))));
    return reply.type("text/csv; charset=utf-8").send(kind === "shop" ? balanceShopCsv(rows) : balanceCsv(rows));
  });

  // ── 管理室唯讀畫面與追蹤器（docs/overseer.md）
  app.get("/api/admin/dashboard", async () => {
    tracker.rollup();
    tracker.economy({ marketHalted: service.market.haltInfo() ? 1 : 0 });
    return views.dashboard({ pendingAi: repo.contentCount("event", "pending") + repo.contentCount("regular", "pending") });
  });
  app.get("/api/admin/view/groups", async () => ({ sections: views.groups() }));
  app.get("/api/admin/view/stocks", async () => ({ sections: views.stocks() }));
  app.get("/api/admin/view/equity", async () => ({ sections: views.equity() }));
  app.get("/api/admin/view/inter-mall", async () => ({ sections: views.interMall() }));
  app.get("/api/admin/view/malls/:id", async (req) => {
    const id = idParam(req);
    if (!repo.mallById(id)) throw new ServiceError(404, "商場不存在");
    return { sections: views.mall(id) };
  });
  app.get("/api/admin/view/users/:id", async (req) => {
    const id = idParam(req);
    if (!repo.userById(id)) throw new ServiceError(404, "找不到這位使用者");
    return { sections: views.user(id) };
  });

  app.get("/api/admin/finance/users", async () => ({ users: views.usersFinance() }));
  app.get("/api/admin/finance/users/:id", async (req) => {
    const id = idParam(req);
    if (!repo.userById(id)) throw new ServiceError(404, "找不到這位使用者");
    return views.userFinance(id);
  });
  app.get("/api/admin/finance/malls/:id", async (req) => {
    const id = idParam(req);
    if (!repo.mallById(id)) throw new ServiceError(404, "商場不存在");
    return views.mallFinance(id);
  });

  type TrackQuery = { kind?: string; format?: string; days?: string; mall?: string; user?: string; action?: string; failed?: string; before?: string; limit?: string };
  const intOf = (v?: string) => (v && Number.isInteger(Number(v)) ? Number(v) : undefined);
  const daysOf = (q: TrackQuery, d: number) => Math.min(3650, Math.max(1, intOf(q.days) ?? d));
  const actionFilter = (q: TrackQuery) => ({ from: now() - daysOf(q, 7) * 86_400_000, mall: intOf(q.mall), user: intOf(q.user), action: q.action || undefined, failed: q.failed === "1" });
  const actionLookup = (): NameLookup => {
    const states = new Map<number, ReturnType<typeof service.peek>>();
    return {
      shop: (mallId, shopId) => {
        if (mallId === null) return undefined;
        if (!states.has(mallId)) states.set(mallId, service.peek(mallId));
        return states.get(mallId)?.shops.find((x) => x.id === shopId)?.name;
      },
      user: (id) => repo.userById(id)?.display_name,
      mall: (id) => repo.mallById(id)?.name,
    };
  };
  app.get("/api/admin/track/actions", async (req) => {
    const q = req.query as TrackQuery;
    const f = actionFilter(q);
    tracker.rollup();
    const names = actionLookup();
    return {
      rows: tracker.db.actions({ ...f, before: intOf(q.before), limit: Math.min(500, intOf(q.limit) ?? 100) }).map((r) => ({ ...r, mall_name: r.mall_id === null ? null : repo.mallDisplayName(r.mall_id), label: actionLabel(r.action), summary: detailText(r.detail, r.mall_id, names) })),
      ranking: tracker.db.actionRanking(f).map((r) => ({ ...r, label: actionLabel(r.action) })),
      errors: tracker.db.actionErrors(f).map((r) => ({ ...r, label: actionLabel(r.action) })),
      daily: tracker.db.actionDaily(tracker.dayKey(now() - daysOf(q, 7) * 86_400_000)).map((r) => ({ ...r, label: actionLabel(r.action) })),
    };
  });
  // 快照的 days 是遊戲日數（經濟是真實日數）
  const sinceGameDay = (table: "track_mall_daily" | "track_venture_daily", days: number) => tracker.db.maxSnapshotDay(table) - days + 1;
  app.get("/api/admin/track/malls", async (req) => {
    const q = req.query as TrackQuery;
    const rows = tracker.db.mallDays(intOf(q.mall), sinceGameDay("track_mall_daily", daysOf(q, 60)));
    return { rows: rows.map((r) => ({ mall_id: r.mall_id, name: repo.mallDisplayName(r.mall_id), day: r.day, ...r.data })) };
  });
  app.get("/api/admin/track/ventures", async (req) => {
    const q = req.query as TrackQuery;
    return { rows: tracker.db.ventureDays(intOf(q.mall), sinceGameDay("track_venture_daily", daysOf(q, 60))).map((r) => ({ ...r, mall_name: repo.mallDisplayName(r.mall_id) })) };
  });
  app.get("/api/admin/track/economy", async (req) => ({ rows: tracker.db.economy(daysOf(req.query as TrackQuery, 60)).map((r) => ({ day: r.day, ...r.data })) }));
  app.get("/api/admin/track/export", async (req, reply) => {
    const q = req.query as TrackQuery;
    const kind = ["actions", "actionDaily", "malls", "ventures", "economy"].includes(q.kind ?? "") ? q.kind! : "actions";
    const format = q.format === "json" ? "json" : "csv";
    const days = daysOf(q, 90);
    tracker.rollup();
    const rows: object[] =
      kind === "actions"
        ? tracker.db.actions({ ...actionFilter({ ...q, days: String(days) }), limit: 200_000 }).map((r) => ({ ...r, label: actionLabel(r.action) }))
        : kind === "actionDaily"
          ? tracker.db.actionDaily(tracker.dayKey(now() - days * 86_400_000)).map((r) => ({ ...r, label: actionLabel(r.action) }))
          : kind === "malls"
            ? tracker.db.mallDays(intOf(q.mall), sinceGameDay("track_mall_daily", days), 200_000).map((r) => ({ mall_id: r.mall_id, day: r.day, recorded_at: r.recorded_at, ...r.data }))
            : kind === "ventures"
              ? tracker.db.ventureDays(intOf(q.mall), sinceGameDay("track_venture_daily", days), 200_000)
              : tracker.db.economy(days).map((r) => ({ day: r.day, ...r.data }));
    note(req, "track.export", kind, { format, rows: rows.length });
    const stamp = new Date(now()).toISOString().slice(0, 10);
    reply.header("content-disposition", `attachment; filename="coidle-track-${kind}-${stamp}.${format}"`);
    if (format === "json") return reply.type("application/json").send(JSON.stringify(rows));
    const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    return reply.type("text/csv; charset=utf-8").send(safeCsv(rows, columns.length ? columns : ACTION_CSV));
  });

  // ── 稽核紀錄：查詢（最新在前）；before 是上一頁最後一筆的 id
  app.get("/api/admin/audit", async (req) => {
    const q = req.query as { limit?: string; before?: string; action?: string; actor?: string; since?: string; until?: string };
    const num = (v?: string) => (v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined);
    const rows = repo.audit({
      limit: Math.min(500, Math.max(1, num(q.limit) ?? 100)),
      before: num(q.before),
      action: q.action || undefined,
      actor: q.actor || undefined,
      since: num(q.since),
      until: num(q.until),
    });
    return { entries: rows.map((r) => ({ id: r.id, ts: r.ts, actor: r.actor_name, actorId: r.actor_id, action: r.action, target: r.target, detail: JSON.parse(r.detail) as unknown, ip: r.ip })) };
  });
}
