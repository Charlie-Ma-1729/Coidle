import { describe, expect, it } from "vitest";
import { buildApp } from "./app";
import { actionName, redact, safeCsv } from "./services/tracker";
import { overseerLogin } from "./testutil";

const T0 = Date.UTC(2026, 10, 24);

async function setup() {
  let t = T0;
  const b = buildApp({ config: { dbPath: ":memory:" }, now: () => t });
  const reg = await b.app.inject({ method: "POST", url: "/api/auth/register", payload: { username: "alice", password: "secret-password-1", displayName: "愛麗絲" } });
  const headers = { cookie: `coidle_sid=${reg.cookies.find((c) => c.name === "coidle_sid")!.value}` };
  const made = await b.app.inject({ method: "POST", url: "/api/malls", headers, payload: { name: "測試座", role: "ops" } });
  return { ...b, headers, made, advance: (ms: number) => (t += ms) };
}

describe("追蹤器", () => {
  it("遮掉敏感欄位、動作代號分得出指令種類", () => {
    expect(redact({ password: "x", inviteCode: "y", code: "z", vkey: "hotel#2", nested: { token: "t" } })).toEqual({ password: "***", inviteCode: "***", code: "***", vkey: "hotel#2", nested: { token: "***" } });
    expect(actionName({ method: "POST", route: "/api/malls/:id/commands", params: {}, body: { command: { type: "ventureAct", action: "setIns" } } })).toBe("cmd.ventureAct.setIns");
    expect(safeCsv([{ a: "=1+1", b: -5 }], ["a", "b"])).toContain("'=1+1,-5");
  });

  it("記下成功與失敗的玩家操作，不記帳號密碼與讀取", async () => {
    const s = await setup();
    expect(s.made.statusCode).toBeLessThan(300);
    const mallId = s.repo.allMallIds()[0]!;
    await s.app.inject({ method: "POST", url: `/api/malls/${mallId}/commands`, headers: s.headers, payload: { command: { type: "setHours", open: 10, close: 22 } } });
    await s.app.inject({ method: "POST", url: `/api/malls/${mallId}/commands`, headers: s.headers, payload: { command: { type: "closeShop", shopId: "沒有這間" } } });
    await s.app.inject({ method: "GET", url: "/api/malls", headers: s.headers });
    const rows = s.tracker.db.actions({ limit: 50 });
    expect(rows.map((r) => r.action).sort()).toEqual(["cmd.closeShop", "cmd.setHours", "malls"]);
    const bad = rows.find((r) => r.action === "cmd.closeShop")!;
    expect(bad.ok).toBe(0);
    expect(bad.error).not.toBe("");
    expect(bad.mall_id).toBe(mallId);
    expect(JSON.stringify(rows)).not.toContain("secret-password-1");

    s.tracker.rollup();
    const daily = s.tracker.db.actionDaily("2000-01-01");
    expect(daily.find((d) => d.action === "cmd.closeShop")).toMatchObject({ count: 1, failed: 1, users: 1 });

    // 超過保存期限：原始紀錄清掉、每日彙總留著
    s.advance(91 * 86_400_000);
    s.tracker.hourly();
    expect(s.tracker.db.actions({ limit: 50 })).toHaveLength(0);
    expect(s.tracker.db.actionDaily("2000-01-01").length).toBeGreaterThan(0);
    await s.app.close();
  });

  it("商場快照與管理室查詢、匯出（只有 Overseer）", async () => {
    const s = await setup();
    const mallId = s.repo.allMallIds()[0]!;
    s.advance(2 * 86_400_000);
    s.service.tickAll();
    expect(s.tracker.db.mallDays(mallId, 0).length).toBeGreaterThan(0);

    expect((await s.app.inject({ method: "GET", url: "/api/admin/track/actions", headers: s.headers })).statusCode).toBe(403);
    const { headers } = await overseerLogin(s, T0 + 2 * 86_400_000);
    for (const url of ["/api/admin/dashboard", "/api/admin/track/actions", "/api/admin/track/malls", "/api/admin/track/ventures", "/api/admin/track/economy", "/api/admin/view/groups", "/api/admin/view/stocks", "/api/admin/view/equity", "/api/admin/view/inter-mall", `/api/admin/view/malls/${mallId}`, "/api/admin/view/users/1", `/api/admin/finance/malls/${mallId}`, "/api/admin/finance/users", "/api/admin/finance/users/1"]) {
      const res = await s.app.inject({ method: "GET", url, headers });
      expect(res.statusCode, `${url} ${res.body}`).toBe(200);
    }
    // 儀表板的全服經濟要是攤平的列（不是包在 data 裡），否則畫面全是 0
    s.tracker.economy();
    const dash = (await s.app.inject({ method: "GET", url: "/api/admin/dashboard", headers })).json() as { economy: Record<string, unknown>[] };
    expect(dash.economy.at(-1)).toMatchObject({ day: expect.any(String), mallFunds: expect.any(Number), wallets: expect.any(Number) });
    for (const kind of ["actions", "actionDaily", "malls", "ventures", "economy"]) {
      const res = await s.app.inject({ method: "GET", url: `/api/admin/track/export?kind=${kind}`, headers });
      expect(res.statusCode, `${kind} ${res.body}`).toBe(200);
    }
    await s.app.close();
  });

  it("平衡數據的商場清單不受篩選影響；解散後仍顯示原名", async () => {
    const s = await setup();
    const first = s.repo.allMallIds()[0]!;
    const reg = await s.app.inject({ method: "POST", url: "/api/auth/register", payload: { username: "bob", password: "secret-password-2", displayName: "小鮑" } });
    const bob = { cookie: `coidle_sid=${reg.cookies.find((c) => c.name === "coidle_sid")!.value}` };
    const made = await s.app.inject({ method: "POST", url: "/api/malls", headers: bob, payload: { name: "第二座", role: "ops" } });
    expect(made.statusCode, made.body).toBeLessThan(300);
    const second = s.repo.allMallIds().find((id) => id !== first)!;
    s.advance(3 * 86_400_000);
    s.service.tickAll();
    const { headers } = await overseerLogin(s, T0 + 3 * 86_400_000);
    const get = async () => (await s.app.inject({ method: "GET", url: `/api/admin/balance?days=60&mall=${first}`, headers })).json() as { malls: { id: number; name: string }[]; rows: { mall_id: number }[] };
    const before = await get();
    expect(before.malls.map((m) => m.id)).toEqual([first, second].sort((a, b) => a - b));
    expect(new Set(before.rows.map((r) => r.mall_id))).toEqual(new Set([first]));

    s.service.dissolveMall(second);
    expect((await get()).malls.find((m) => m.id === second)?.name).toBe("第二座（已解散）");
    expect(s.repo.mallDisplayName(999)).toContain("沒有留下名稱");
    await s.app.close();
  });
});
