import { describe, expect, it } from "vitest";
import { openDb } from "./db/db";
import { Repo } from "./db/repo";
import { RelationService } from "./world/relations";

const DAY = 86_400_000;
const NOW = 50 * DAY + DAY / 2;

function setup() {
  const db = openDb(":memory:");
  db.exec("PRAGMA foreign_keys = OFF");
  const repo = new Repo(db);
  return { repo, rel: new RelationService(repo, () => NOW) };
}

describe("關係值服務", () => {
  it("沒有往來是 50", () => {
    const { rel } = setup();
    expect(rel.value("m:1", "m:2")).toBe(50);
    expect(rel.partners("m:1")).toEqual([]);
  });

  it("聯名生效後兩邊都看得到、對稱", () => {
    const { repo, rel } = setup();
    repo.addAlliance("m:1", "n:abc", "active", NOW - DAY, NOW + DAY, NOW - DAY / 2, NOW + 5 * DAY);
    expect(rel.value("m:1", "n:abc")).toBeGreaterThan(50);
    expect(rel.value("m:1", "n:abc")).toBe(rel.value("n:abc", "m:1"));
    expect(rel.partners("m:1").map((r) => r.key)).toEqual(["n:abc"]);
    expect(rel.partners("n:abc").map((r) => r.key)).toEqual(["m:1"]);
  });

  it("還沒生效的邀請不算", () => {
    const { repo, rel } = setup();
    repo.addAlliance("m:1", "m:2", "pending", NOW - 1000, NOW + DAY, null, null);
    expect(rel.value("m:1", "m:2")).toBe(50);
  });

  it("搶客讓被打的人對攻擊者變冷淡；貿易加一點", () => {
    const { repo, rel } = setup();
    repo.addAttack(NOW - 1000, 1, "m:2", "x");
    expect(rel.value("m:1", "m:2")).toBeLessThan(50);
    repo.addTrade(NOW - 500, 3, 4, "funds", 10_000);
    expect(rel.value("m:3", "m:4")).toBeGreaterThan(50);
    expect(rel.partners("m:2").map((r) => r.key)).toContain("m:1");
  });

  it("友好才有資格合資", () => {
    const { repo, rel } = setup();
    expect(rel.meetsJointVenture("m:1", "m:2")).toBe(false);
    for (let i = 0; i < 20; i++) {
      repo.addAlliance("m:1", "m:2", "ended", NOW - i * DAY - 1000, NOW, NOW - i * DAY - 1000, NOW - i * DAY);
      repo.addTrade(NOW - i * DAY - 500, 1, 2, "funds", 10_000);
    }
    expect(rel.meetsJointVenture("m:1", "m:2")).toBe(true);
  });
});
