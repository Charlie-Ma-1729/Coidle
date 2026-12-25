import { describe, expect, it } from "vitest";
import { POLICE_SCRIPT, patrolPoint, policePhase } from "./riot";

describe("警察到場短片", () => {
  it("照順序播：開車、走近、制伏、押送、上車、開走，播完就沒了", () => {
    let at = 0;
    const seen = POLICE_SCRIPT.map(([, len]) => {
      const p = policePhase(at + 0.01)!.phase;
      at += len;
      return p;
    });
    expect(seen).toEqual(["drive", "approach", "grab", "escort", "board", "leave"]);
    expect(policePhase(at + 0.01)).toBeNull();
  });
});

describe("保全巡邏路線", () => {
  it("兩條走道繞一圈回到原點；一條走道來回走", () => {
    const loop = (d: number) => patrolPoint([100, 300], 232, d);
    expect(loop(0)).toMatchObject({ x: 16, y: 100 });
    expect(loop(200)).toMatchObject({ x: 216, y: 100 });
    expect(loop(400)).toMatchObject({ x: 216, y: 300 });
    expect(loop(600)).toMatchObject({ x: 16, y: 300 });
    expect(loop(800)).toEqual(loop(0));
    expect(patrolPoint([100], 232, 300)).toEqual({ x: 116, y: 100, face: -1 });
  });
});
