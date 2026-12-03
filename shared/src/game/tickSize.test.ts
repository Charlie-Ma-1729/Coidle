import { describe, expect, it } from "vitest";
import { ceilTick, floorTick, roundTick, tickOf } from "./tickSize";
import { priceBand } from "./book";

describe("呼値", () => {
  it("級距", () => {
    expect(tickOf(740)).toBe(1);
    expect(tickOf(3000)).toBe(1);
    expect(tickOf(3001)).toBe(5);
    expect(tickOf(12_000)).toBe(10);
    expect(tickOf(2_400_000)).toBe(1000);
    expect(tickOf(80_000_000)).toBe(100_000);
  });

  it("進位", () => {
    expect(roundTick(3002)).toBe(3000);
    expect(roundTick(3003)).toBe(3005);
    expect(floorTick(3004.9)).toBe(3000);
    expect(ceilTick(3000.5)).toBe(3005);
    expect(floorTick(0.4)).toBe(1);
    for (const p of [1, 2999, 3000, 5000, 30_000, 3_000_000]) {
      expect(floorTick(p)).toBe(p);
      expect(ceilTick(p)).toBe(p);
    }
  });

  it("限價區間落在呼値上、不超出 ±15%", () => {
    const b = priceBand(4_321.55);
    expect(b.min % tickOf(b.min)).toBe(0);
    expect(b.max % tickOf(b.max)).toBe(0);
    expect(b.min).toBeGreaterThanOrEqual(4_321.55 * 0.85);
    expect(b.max).toBeLessThanOrEqual(4_321.55 * 1.15);
  });
});
