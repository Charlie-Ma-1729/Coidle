import { afterEach, describe, expect, it } from "vitest";
import { announcedOn, clearFiscalBands, govQuarterOf, registerFiscalBands, taxRank, tenderById } from "@coidle/shared";

afterEach(clearFiscalBands);

describe("納稅信用", () => {
  it("分級照定案", () => {
    const day = 1000;
    expect(taxRank({ since: 0 }, day).bonus).toBe(8);
    expect(taxRank({ since: 900 }, day).bonus).toBe(0);
    expect(taxRank({ since: 0, late: 950 }, day).bonus).toBe(-8);
    expect(taxRank({ since: 0, evade: 950 }, day)).toMatchObject({ bonus: -20, noLarge: true });
  });
});

describe("財政影響出案", () => {
  const days = Array.from({ length: 80 }, (_, i) => 7000 + i);
  const all = () => days.flatMap(announcedOn);
  it("赤字不出 L 級、剩餘多出案並有公共工程，案號都找得回來", () => {
    const normal = all();
    const q = Object.fromEntries(days.map((d) => [govQuarterOf(d), "deficit" as const]));
    registerFiscalBands(q);
    expect(all().some((t) => t.size === "L" && !t.election)).toBe(false);
    registerFiscalBands(Object.fromEntries(Object.keys(q).map((k) => [k, "surplus" as const])));
    const rich = all();
    expect(rich.length).toBeGreaterThan(normal.length);
    expect(rich.some((t) => t.typeId.includes(":w-"))).toBe(true);
    for (const t of rich.slice(0, 60)) expect(tenderById(t.id)?.typeId).toBe(t.typeId);
    expect(new Set(rich.map((t) => t.id)).size).toBe(rich.length);
  });
});
