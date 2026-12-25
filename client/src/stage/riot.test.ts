import { describe, expect, it } from "vitest";
import { POLICE_SCRIPT, policePhase } from "./riot";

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
