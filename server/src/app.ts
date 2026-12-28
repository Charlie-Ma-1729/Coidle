import { dayOfTick } from "@coidle/shared";
import { TalentNewcomerService } from "./world/talentNewcomers";
import { SportsNewcomerService } from "./world/sportsNewcomers";
import cookie from "@fastify/cookie";
import websocket from "@fastify/websocket";
import Fastify from "fastify";
import type { HealthResponse } from "@coidle/shared";
import { registerRoutes } from "./api/routes";
import { registerWs } from "./api/ws";
import * as webpush from "web-push";
import { loadConfig, type Config } from "./config";
import { openDb } from "./db/db";
import { checkDb } from "./db/health";
import { Repo } from "./db/repo";
import { ContentService } from "./ai/service";
import { setFlavorSource } from "./sim/flavor";
import { registerSecurityHeaders, registerStatic } from "./static";
import { MallService, ServiceError } from "./services/mallService";
import { PushService, type PushSender } from "./services/push";
import { AuditService, type AuditSink } from "./services/audit";
import { Metrics } from "./services/metrics";
import { Tracker, trackable } from "./services/tracker";
import { userFromRequest } from "./api/auth";

export interface BuildOptions {
  config?: Partial<Config>;
  /** 測試用：可注入假時鐘 */
  now?: () => number;
  /** 測試用：可注入假的推播送出函式 */
  pushSender?: PushSender;
  /** 稽核紀錄印到哪裡；預設是 console（測試時預設不印），傳 null 關閉 */
  auditSink?: AuditSink | null;
}

export function buildApp(opts: BuildOptions = {}) {
  const config: Config = { ...loadConfig(), ...opts.config };
  const now = opts.now ?? Date.now;
  const db = openDb(config.dbPath);
  const repo = new Repo(db);
  // 啟動時檢查一次資料庫，之後由 index.ts 每小時檢查
  let dbHealth = checkDb(db, now());
  const health = { last: () => dbHealth, check: () => (dbHealth = checkDb(db, now())) };
  // .env 沒設推播金鑰時，自動產生一組存進資料庫（只產生一次，之後重啟沿用），不用手動改 .env
  if (!opts.pushSender && !process.env.VITEST && !(config.vapidPublicKey && config.vapidPrivateKey)) {
    try {
      let keys = JSON.parse(repo.getMeta("vapid_keys") ?? "null") as { publicKey: string; privateKey: string } | null;
      if (!keys?.publicKey || !keys.privateKey) {
        keys = webpush.generateVAPIDKeys();
        repo.setMeta("vapid_keys", JSON.stringify(keys));
        console.log("已自動產生推播（VAPID）金鑰並存入資料庫");
      }
      config.vapidPublicKey = keys.publicKey;
      config.vapidPrivateKey = keys.privateKey;
    } catch (e) {
      console.warn("推播金鑰自動產生失敗：", e);
    }
  }
  const push = new PushService(repo, config, now, opts.pushSender ?? null);
  const service = new MallService(repo, now, push);
  const content = new ContentService(repo, config.ai, now);
  const audit = new AuditService(repo, now, opts.auditSink !== undefined ? opts.auditSink : process.env.VITEST ? null : (line) => console.log(line));
  setFlavorSource(content.flavorSource());
  const newcomers = new TalentNewcomerService(repo, content, () => dayOfTick(service.serverTick()), now);
  newcomers.load();
  // 藝人名冊人不夠時補新人（很久才發生一次；沒有金鑰就什麼都不做）
  const newcomerTimer = process.env.VITEST ? null : setInterval(() => void newcomers.tick().catch((e) => console.error(e)), 3_600_000);
  newcomerTimer?.unref();
  const rookies = new SportsNewcomerService(repo, content, now);
  const rookieTimer = process.env.VITEST ? null : setInterval(() => void rookies.tick().catch((e) => console.error(e)), 3_600_000);
  rookieTimer?.unref();
  const app = Fastify({ logger: false, bodyLimit: 16 * 1024, trustProxy: config.production ? "loopback" : false });
  // 只信任本機的 nginx：trustProxy: true 會採信用戶端自己填的 X-Forwarded-For，登入失敗次數限制就能繞過

  app.register(cookie);
  app.register(websocket, { options: { maxPayload: 4 * 1024 } }); // 用戶端只會送很短的訊息

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ServiceError) return reply.status(err.status).send({ error: err.message });
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) return reply.status(status).send({ error: "請求格式不正確" });
    console.error(err);
    return reply.status(500).send({ error: "伺服器發生錯誤" });
  });

  app.get("/api/health", async (): Promise<HealthResponse> => ({
    ok: true,
    name: "coidle",
    time: new Date().toISOString(),
  }));

  const metrics = new Metrics(repo, now, service);
  app.addHook("onResponse", async (req, reply) => {
    if (req.routeOptions.url?.startsWith("/api/")) metrics.request(reply.statusCode);
  });
  service.npcActor.onAction = () => metrics.npcAction();
  // 追蹤器：玩家的寫入操作（路由前先認人，刪帳號／退出類的操作才認得到）與商場每日快照
  const tracker = new Tracker(repo, now, service);
  service.onPersist = (id, s) => tracker.snapshot(id, s);
  const tracked = new WeakMap<object, { user: { id: number; username: string }; error: string }>();
  app.addHook("preHandler", async (req) => {
    const route = req.routeOptions.url ?? "";
    if (!trackable(req.method, route)) return;
    const user = userFromRequest(req, repo, now());
    if (user && user.role !== "overseer") tracked.set(req, { user: { id: user.id, username: user.username }, error: "" });
  });
  app.addHook("onError", async (req, _reply, err) => {
    const t = tracked.get(req);
    if (t) t.error = err instanceof ServiceError ? err.message : "伺服器發生錯誤";
  });
  app.addHook("onResponse", async (req, reply) => {
    const t = tracked.get(req);
    if (!t) return;
    tracker.action({ method: req.method, route: req.routeOptions.url!, params: (req.params ?? {}) as Record<string, string>, body: req.body, status: reply.statusCode, error: t.error, user: t.user });
  });
  const deps = { config, repo, service, push, now, content, audit, metrics, tracker, health };
  registerRoutes(app, deps);
  registerWs(app, deps);
  registerSecurityHeaders(app);
  registerStatic(app, config.staticDir);

  app.addHook("onClose", async () => {
    metrics.stop();
    if (newcomerTimer) clearInterval(newcomerTimer);
    if (rookieTimer) clearInterval(rookieTimer);
    db.close();
  });

  return { app, service, repo, config, push, content, audit, metrics, tracker, health };
}
