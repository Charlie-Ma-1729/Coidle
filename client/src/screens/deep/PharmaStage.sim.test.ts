import { describe, expect, it } from "vitest";
import type { GState } from "@coidle/shared";
import { MAX_CLINICS, MAX_STORES, fluLevel, layoutOf, pollenLevel, snapshotOf, trafficOf, daylight } from "./PharmaStage.sim";

const mk = (assets: Record<string, number>, deep: Record<string, unknown> = {}): GState =>
  ({ since: 0, assets, prices: {}, xp: {}, hist: [], profit: 0, deep: { pharma: { lic: { state: "ok" }, ...deep } } }) as unknown as GState;
const ctx = { day: 20000, minute: 600, weather: "clear" as const };

describe("藥妝場景：快照與排版", () => {
  it("沒有設施：空輸入、候診 0、貨架 0", () => {
    const i = snapshotOf(mk({}), ctx, false);
    expect(i.stores + i.clinics + i.depots).toBe(0);
    expect(i.queue).toBe(0);
    expect(i.shelves.cold).toBe(0);
    expect(i.trend).toEqual([]);
  });
  it("貨架滿度＝庫存／容量；訊號取最新一天；排隊與爆滿", () => {
    const i = snapshotOf(
      mk({ store: 2, clinic: 1 }, { stock: { cold: 160, allergy: 0, cosme: 400, daily: 100 }, sig: [{ day: 1, flu: 1, pollen: 0 }, { day: 2, flu: 2.2, pollen: 0.4 }], patients: 36, turnedAway: 14, rep: 70 }),
      ctx,
      true,
    );
    expect(i.shelves.cold).toBeCloseTo(0.5);
    expect(i.shelves.allergy).toBe(0);
    expect(i.shelves.cosme).toBe(1);
    expect(i.flu).toBe(2.2);
    expect(i.trend).toHaveLength(2);
    expect(i.queue).toBe(10);
    expect(i.overflow).toBe(true);
    expect(i.event).toBe(true);
    expect(i.license).toBe("ok");
  });
  it("排版：店、診所、配送倉依序排，超過畫面上限用 extra 表示；總寬不超過畫面", () => {
    const lay = layoutOf({ stores: 12, clinics: 9, depots: 6 });
    expect(lay.slots.filter((s) => s.kind === "store")).toHaveLength(MAX_STORES);
    expect(lay.slots.filter((s) => s.kind === "clinic")).toHaveLength(MAX_CLINICS);
    expect(lay.slots.filter((s) => s.kind === "depot")).toHaveLength(1);
    expect(lay.extra).toEqual({ stores: 12 - MAX_STORES, clinics: 9 - MAX_CLINICS });
    expect(lay.width).toBeLessThanOrEqual(360);
    const xs = lay.slots.map((s) => s.x);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
  });
  it("視覺強度、日夜、人流都有範圍", () => {
    expect(fluLevel(0.6)).toBe(0);
    expect(fluLevel(3)).toBe(1);
    expect(pollenLevel(0)).toBe(0);
    expect(pollenLevel(1.5)).toBe(1);
    expect(daylight(180)).toBe(0);
    expect(daylight(720)).toBe(1);
    expect(trafficOf({ stores: 20, clinics: 9, rep: 100 }).people).toBeLessThanOrEqual(14);
    expect(trafficOf({ stores: 0, clinics: 0, rep: 50 }).people).toBeGreaterThan(0);
  });
});
