import { describe, expect, it } from "vitest";
import { unsafeInput } from "@coidle/shared";
import { buildApp } from "./app";
import { applyCommand, createInitialState } from "./sim";

const START = (Date.UTC(2027, 3, 1) - 9 * 3_600_000) / 300_000;

describe("外部輸入檢查", () => {
  const s = createInitialState(7, START, 0);
  const run = (cmd: unknown) => applyCommand(s, cmd as never);

  it("原型鏈鍵名不能讓資金變成 NaN", () => {
    for (const cmd of [
      { type: "schedulePromo", defId: "constructor" },
      { type: "buildFacility", kind: "constructor" },
      { type: "renameVenture", kind: "__proto__", name: "x" },
      { type: "takeLoan", product: "toString", amount: 1 },
    ])
      expect(run(cmd).ok).toBe(false);
    expect((Object.prototype as { name?: string }).name).toBeUndefined();
  });

  it("非有限數字與型別亂給：回錯誤、不丟例外", () => {
    expect(run({ type: "setRestock", shopId: s.shops[0]!.id, rule: { target: Infinity } }).ok).toBe(false);
    expect(run({ type: "setRestock", shopId: s.shops[0]!.id, rule: null }).ok).toBe(false);
    expect(unsafeInput({ a: [{ b: "valueOf" }] })).toBe(true);
    expect(unsafeInput(JSON.parse('{"__proto__": 1}'))).toBe(true);
    expect(unsafeInput({ name: "拉麵店", n: 3, ok: true, x: null })).toBe(false);
  });

  it("HTTP 請求同樣擋下", async () => {
    const { app } = buildApp({ config: { dbPath: ":memory:" } });
    await app.ready();
    const res = await app.inject({ method: "POST", url: "/api/auth/register", payload: { username: "constructor", password: "password123" } });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(res.statusCode).toBeLessThan(500);
    await app.close();
  });
});
