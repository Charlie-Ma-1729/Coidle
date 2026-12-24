import { describe, expect, it } from "vitest";
import { openDb } from "./db/db";
import { Repo } from "./db/repo";
import { covertLog } from "./world/covert";

describe("管理室暗潮紀錄", () => {
  it("案件與出手紀錄合成一份，不重複列，寫得出結果", () => {
    const repo = new Repo(openDb(":memory:"));
    const add = (ts: number, kind: string, extra: Partial<{ caught: boolean; solveAt: number }> = {}) => repo.addIncident({ ts, kind, attacker: 1, userId: 0, targetKey: "m:2", cost: 100, caught: false, solveAt: 0, ...extra });
    add(10, "smear");
    repo.addAttack(10, 1, "m:2", "smear");
    repo.settleRowdy(add(20, "rowdy"), "arrested", true, 99);
    repo.addAttack(20, 1, "m:2", "rowdy");
    repo.addAttack(30, 1, "m:2", "smear"); // 沒有案件的就是爆集團黑料
    repo.addAttack(40, -1, "m:2", "office");
    const rows = covertLog(repo, (k) => k, (id) => (id >= 0 ? `m:${id}` : "n:x"));
    expect(rows.map((r) => r.kind)).toEqual(["poach", "expose", "rowdy", "smear"]);
    expect(rows[0]).toMatchObject({ attacker: "n:x", target: "m:2", cost: null });
    expect(rows[2]!.outcome).toBe("警察當場帶走人；追查中，之後會曝光");
    expect(rows[3]!.outcome).toBe("沒被查出");
  });
});
