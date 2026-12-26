import { describe, expect, it } from "vitest";
import { win5Odds, win5Races } from "@coidle/shared";

describe("WIN5", () => {
  it("中央開催日取最後五場，平日沒有", () => {
    const days = Array.from({ length: 14 }, (_, i) => 21140 + i);
    const open = days.filter((d) => win5Races(d).length === 5);
    expect(open.length).toBeGreaterThanOrEqual(4);
    expect(open.length).toBeLessThan(days.length);
  });
  it("彩池制：自己押越多賠率越低", () => {
    expect(win5Odds(1e-4, 1000, 1000)).toBeGreaterThan(win5Odds(1e-4, 1_000_000, 1_000_000));
  });
});
