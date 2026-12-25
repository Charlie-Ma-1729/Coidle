import { describe, expect, it } from "vitest";
import { PATROL_SECONDS, RUN, WALK, guardRound, pathLength, patrolRoute, policePhase, policeScript, walkPath } from "./riot";

const geo = { stair: { x: 280, y: 420 }, top: 100, bottom: 320, width: 560 };
const phases = (upstairs: boolean) => {
  const script = policeScript(upstairs, geo, 300);
  let at = 0;
  const seen = script.map(([, len]) => {
    const p = policePhase(at + 0.01, script)!.phase;
    at += len;
    return p;
  });
  expect(policePhase(at + 0.01, script)).toBeNull();
  return seen;
};

describe("警察到場短片", () => {
  it("一樓直接走過去；樓上多了上樓與下樓", () => {
    expect(phases(false)).toEqual(["drive", "approach", "grab", "escort", "board", "leave"]);
    expect(phases(true)).toEqual(["drive", "enter", "approach", "grab", "escort", "descend", "board", "leave"]);
  });

  it("跑步比走路快，但不超過兩倍", () => {
    expect(RUN).toBeGreaterThan(WALK);
    expect(RUN).toBeLessThanOrEqual(WALK * 2);
  });
});

describe("保全巡邏", () => {
  it("從手扶梯出來、繞一圈回手扶梯", () => {
    const route = patrolRoute({ stair: { x: 100, y: 300 }, top: 100, bottom: 260, width: 232 });
    expect(route[0]).toEqual(route[route.length - 1]);
    expect(walkPath(route, 0)).toMatchObject({ x: 100, y: 300 });
    expect(walkPath(route, pathLength(route) + 99)).toMatchObject({ x: 100, y: 300 });
  });

  it("全館就這幾個人，一層一層上下", () => {
    const floors = [0, 1, 2, 3, 4, 5].map((n) => guardRound(0, 1, 3, n * PATROL_SECONDS).floor);
    expect(floors).toEqual([0, 1, 2, 1, 0, 1]);
    // 兩個人錯開，不擠在同一層
    expect(guardRound(1, 2, 5, 0).floor).not.toBe(guardRound(0, 2, 5, 0).floor);
  });
});
