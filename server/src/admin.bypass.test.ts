import { describe, expect, it } from "vitest";
import { buildApp } from "./app";

/** 管理 API 的閘門要看「比對到的路由」，不能看原始網址：路由器會解開百分比編碼 */
describe("管理 API 不能用網址編碼繞過", () => {
  const paths = ["/api/admin/overview", "/api/%61dmin/overview", "/api/adm%69n/overview", "/%61pi/admin/overview", "/api/%61dmin/audit"];

  it("未登入與一般玩家都拿不到資料", async () => {
    const { app } = buildApp({ config: { dbPath: ":memory:" } });
    await app.ready();
    const reg = await app.inject({ method: "POST", url: "/api/auth/register", payload: { username: "intruder", password: "password123" } });
    expect(reg.statusCode).toBe(200);
    const cookie = String(reg.headers["set-cookie"]).split(";")[0]!;
    for (const url of paths) {
      const anon = await app.inject({ method: "GET", url });
      expect(`${url} ${anon.statusCode}`).toMatch(/ (401|403|404)$/);
      const player = await app.inject({ method: "GET", url, headers: { cookie } });
      expect(`${url} ${player.statusCode}`).toMatch(/ (403|404)$/);
    }
    const write = await app.inject({ method: "POST", url: "/api/%61dmin/users/1/reset-password", headers: { cookie }, payload: {} });
    expect([403, 404]).toContain(write.statusCode);
    await app.close();
  });
});
