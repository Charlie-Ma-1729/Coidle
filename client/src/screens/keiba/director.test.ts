import { describe, expect, it } from "vitest";
import { runners, timeline } from "@coidle/shared";
import { LOAD_FIRST, LOAD_STEP, LOAD_WALK, loadedAt, loadingCall, programAt } from "./director";

describe("導播時間", () => {
  const tl = timeline(runners("x-tamano-1", 12), 1600, "turf", 0, 7);
  const win = tl.finish[tl.order[0]! - 1]!;

  it("重播只放衝線前後幾秒", () => {
    for (let t = tl.duration + 8; t < tl.duration + 32; t += 0.5) {
      const p = programAt(t, tl);
      expect(["replay", "replaysky"]).toContain(p.phase);
      expect(p.raceT).toBeGreaterThanOrEqual(win - 5);
      expect(p.raceT).toBeLessThanOrEqual(win + 2.5);
    }
  });

  it("進閘字幕跟著馬走：單號一動就播，最後一匹進去才說完畢", () => {
    expect(loadingCall(LOAD_FIRST - LOAD_WALK, 12)).toContain("單號");
    expect(loadingCall(loadedAt(2, 12) - LOAD_WALK, 12)).toContain("雙號");
    const last = LOAD_FIRST + 11 * LOAD_STEP;
    expect(loadedAt(12, 12)).toBeCloseTo(last);
    expect(loadingCall(last, 12)).toContain("完畢");
  });
});
