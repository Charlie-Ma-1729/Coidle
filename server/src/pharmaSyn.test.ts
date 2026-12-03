import { describe, expect, it } from "vitest";
import { pharmaDay, type GCtx, type GState } from "@coidle/shared";

describe("藥妝：集團協同", () => {
  it("冷鏈減少藥品耗損、保險合作不讓病人變少", () => {
    const run = (extra: Partial<GCtx>) => {
      const v = { since: 0, assets: { store: 3, clinic: 1 }, prices: {}, xp: {}, hist: [], profit: 0, deep: { pharma: { lic: { state: "ok" }, zone: "kt" } } } as unknown as GState;
      return pharmaDay(v, { day: 20800, shops: 5, level: 9, groups: 100, ...extra });
    };
    const base = run({});
    const syn = run({ coldChain: true, medIns: true });
    expect(syn.m.patients!).toBeGreaterThanOrEqual(base.m.patients!);
    expect(syn.m.spoil!).toBeLessThan(base.m.spoil!);
  });
});
