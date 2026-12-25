import { describe, expect, it } from "vitest";
import { makeRng } from "../crowd";
import { BowlingSim, layoutBowling } from "./bowling.sim";

describe("保齡球規則", () => {
  it("一格最多兩球（第 10 格三球）、同一人丟完才換人、打滿 10 格離場", () => {
    const sim = new BowlingSim(layoutBowling(1), makeRng(3), [true], 1);
    const lane = sim.lanes[0]!;
    lane.frame = 0;
    const players = lane.party!.length;
    const log: { turn: number; frame: number; ball: number; standing: number }[] = [];
    let prev = lane.phase;
    for (let i = 0; i < 40000 && lane.party; i++) {
      sim.update(0.1, 1);
      if (lane.phase === "roll" && prev !== "roll") log.push({ turn: lane.turn, frame: lane.frame, ball: lane.ball, standing: lane.pins.filter(Boolean).length });
      prev = lane.phase;
      if (lane.phase === "leaving") break;
    }
    expect(lane.phase).toBe("leaving");
    expect(new Set(log.map((t) => t.turn)).size).toBe(players * 10);
    for (const t of log) {
      expect(t.ball).toBeLessThanOrEqual(t.frame === 9 ? 2 : 1);
      // 第一球一定是滿瓶
      if (t.ball === 0) expect(t.standing).toBe(10);
    }
    // 第二球是同一個人接著丟
    log.forEach((t, i) => {
      if (t.ball > 0) expect(log[i - 1]!.turn).toBe(t.turn);
    });
  });
});
