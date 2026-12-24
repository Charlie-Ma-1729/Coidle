import { describe, expect, it, vi } from "vitest";
import { openDb } from "./db";
import { checkDb } from "./health";

describe("資料庫檢查", () => {
  it("正常回 ok；檢查本身丟錯也回報失敗", () => {
    const db = openDb(":memory:");
    expect(checkDb(db, 5)).toEqual({ at: 5, ok: true, problems: [] });
    db.close();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const bad = checkDb(db, 6);
    expect(bad.ok).toBe(false);
    expect(bad.problems.length).toBeGreaterThan(0);
  });
});
