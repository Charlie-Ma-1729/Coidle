import { describe, expect, it } from "vitest";
import { OPS, healthOf, opsDaily, opsLocations, opsMult, type OpsGroup } from "@coidle/shared";

const food = (): OpsGroup => ({ assets: { plant: 1, shelf: 2, outlet: 3 }, deep: { food: { outlets: [{ st: "a", day: 0 }, { st: "b", day: 0 }, { st: "c", day: 0 }] } }, last: { revenue: 1_000_000, cost: 400_000 } });

describe("事業營運看板", () => {
  it("資產變成據點；藝人與賽馬沒有看板", () => {
    expect(opsLocations("food", food()).map((l) => l.theme)).toEqual(["restaurant", "restaurant", "restaurant", "factory", "shelf", "shelf"]);
    expect(opsLocations("talent", { assets: { studio: 2 } })).toEqual([]);
  });

  it("一段時間內會冒出事件，逾期照放著處理，狀態影響營收", () => {
    const v = food();
    let raised = 0;
    let expired = 0;
    for (let d = 1; d <= 120; d++) {
      const logs = opsDaily("food", 1, v, d, 12, 42);
      raised += logs.filter((l) => l.startsWith("📌")).length;
      expired += logs.filter((l) => l.startsWith("⌛")).length;
      expect(v.ops!.q?.length ?? 0).toBeLessThanOrEqual(OPS.maxCases);
    }
    expect(raised).toBeGreaterThan(5);
    expect(expired).toBeGreaterThan(0);
    const low = food();
    low.ops = { h: Object.fromEntries(opsLocations("food", low).map((l) => [l.id, 40])) };
    expect(healthOf(low.ops, "plant0")).toBe(40);
    expect(opsMult("food", low)).toBeCloseTo(0.92);
  });
});
