import cookie from "@fastify/cookie";
import websocket from "@fastify/websocket";
import Fastify from "fastify";
import type { HealthResponse } from "@coidle/shared";
import { registerRoutes } from "./api/routes";
import { registerWs } from "./api/ws";
import * as webpush from "web-push";
import { loadConfig, type Config } from "./config";
import { openDb } from "./db/db";
import { Repo } from "./db/repo";
import { ContentService } from "./ai/service";
import { setFlavorSource } from "./sim/flavor";
import { registerSecurityHeaders, registerStatic } from "./static";
import { MallService, ServiceError } from "./services/mallService";
import { PushService, type PushSender } from "./services/push";
import { AuditService, type AuditSink } from "./services/audit";
import { Metrics } from "./services/metrics";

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
  const app = Fastify({ logger: false, bodyLimit: 16 * 1024, trustProxy: config.production ? "loopback" : false });
  // 只信任本機的 nginx：trustProxy: true 會採信用戶端自己填的 X-Forwarded-For，登入失敗次數限制就能繞過

  app.register(cookie);
  app.register(websocket);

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
  const deps = { config, repo, service, push, now, content, audit, metrics };
  registerRoutes(app, deps);
  registerWs(app, deps);
  registerSecurityHeaders(app);
  registerStatic(app, config.staticDir);

  app.addHook("onClose", async () => {
    metrics.stop();
    db.close();
  });

  return { app, service, repo, config, push, content, audit, metrics };
}
