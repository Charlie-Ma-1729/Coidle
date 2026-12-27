// 本機測試服專用：時間快轉。只有 TEST_SERVER=1 且不是 production 時才會掛上路由。
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { FastifyInstance } from "fastify";
import { TIME_SCALE } from "@coidle/shared";
import { SESSION_TTL_MS, setSessionCookie, userFromRequest } from "../api/auth";
import { hashToken, newSessionToken } from "../auth/password";
import type { Repo } from "../db/repo";
import { ServiceError, type MallService } from "../services/mallService";

const HOUR_MS = 3_600_000;
/** 一次最多快轉幾個遊戲日（再久就分幾次按） */
const MAX_GAME_DAYS = 91;

export function testModeEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.TEST_SERVER === "1" && env.NODE_ENV !== "production";
}

/** 可以往前撥的時鐘；撥過的量存在資料庫旁邊，重啟後時間不會倒退 */
export function testClock(dbPath: string, real: () => number = Date.now) {
  const file = `${dbPath}.clock`;
  let offset = existsSync(file) ? Math.round(Number(readFileSync(file, "utf8")) || 0) : 0;
  return {
    now: () => real() + offset,
    advance(realMs: number): void {
      offset += Math.round(realMs); // 時間戳要是整數（資料表欄位是 INTEGER）
      writeFileSync(file, String(offset));
    },
    offsetMs: () => offset,
  };
}

export type TestClock = ReturnType<typeof testClock>;

export function registerTestRoutes(app: FastifyInstance, deps: { repo: Repo; service: MallService; clock: TestClock }): void {
  const { repo, service, clock } = deps;
  let running = false;

  const requireUser = (req: Parameters<typeof userFromRequest>[0]): void => {
    if (!userFromRequest(req, repo, clock.now())) throw new ServiceError(401, "請先登入");
  };

  // 免帳號密碼：直接用測試帳號登入（只有本機測試服會掛上這條路由）
  app.post("/api/test/login", async (_req, reply) => {
    const user = repo.userByName("tester");
    if (!user) throw new ServiceError(404, "沒有測試帳號");
    const token = newSessionToken();
    repo.createSession(hashToken(token), user.id, clock.now() + SESSION_TTL_MS);
    setSessionCookie(reply, token, false);
    return { ok: true };
  });

  app.get("/api/test/status", async (req) => {
    requireUser(req);
    return { test: true, offsetGameHours: Math.round((clock.offsetMs() * TIME_SCALE) / HOUR_MS), running };
  });

  app.post("/api/test/forward", async (req) => {
    requireUser(req);
    // 短跳（看賽事用）：以真實秒數往前
    const seconds = (req.body as { realSeconds?: unknown } | null)?.realSeconds;
    if (typeof seconds === "number" && seconds > 0 && seconds <= 3600) {
      clock.advance(seconds * 1000);
      service.tickMarket();
      service.tickAll();
      return { ok: true };
    }
    const hours = (req.body as { gameHours?: unknown } | null)?.gameHours;
    if (typeof hours !== "number" || !Number.isInteger(hours) || hours < 1 || hours > MAX_GAME_DAYS * 24) {
      throw new ServiceError(400, `一次可以快轉 1 小時到 ${MAX_GAME_DAYS} 天`);
    }
    if (running) throw new ServiceError(409, "正在快轉中");
    running = true;
    try {
      // 分段推進：股市、信件、世界事件都要照順序發生
      const step = hours <= 48 ? 1 : 6;
      for (let done = 0; done < hours; done += step) {
        clock.advance((Math.min(step, hours - done) * HOUR_MS) / TIME_SCALE);
        service.tickMarket();
        service.tickAll();
        await new Promise((resolve) => setImmediate(resolve));
      }
    } finally {
      running = false;
    }
    return { ok: true };
  });
}
