import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { MIGRATIONS } from "./db";

describe("解散商場名稱的回填", () => {
  it("從稽核紀錄撈最後一次的名稱，不蓋現存商場", () => {
    const at = MIGRATIONS.findIndex((m) => m.includes("CREATE TABLE deleted_malls"));
    const db = new DatabaseSync(":memory:");
    for (const m of MIGRATIONS.slice(0, at)) db.exec(m);
    db.exec("INSERT INTO malls (id, name, invite_code, seed, created_at) VALUES (1, '還在', 'a', 1, 0)");
    const add = db.prepare("INSERT INTO audit_log (ts, actor_name, action, target) VALUES (?, 'o', 'x', ?)");
    for (const [ts, target] of [[1, "mall#1(還在)"], [2, "mall#2(舊名)"], [3, "mall#2(新名(本店)) ← user#3(a)"], [4, "mall#4(?)"]] as const) add.run(ts, target);
    db.exec(MIGRATIONS[at]!);
    expect(db.prepare("SELECT mall_id, name FROM deleted_malls ORDER BY mall_id").all()).toEqual([{ mall_id: 2, name: "新名(本店)" }]);
  });
});
