import { describe, expect, it } from "vitest";
import { BACK_Y, FRONT_Y, TOWER, W, coinAt, layoutTown, treasuryFloors, type TownInput } from "./GroupTown.sim";

const input: TownInput = {
  day: 1,
  minute: 600,
  weather: "clear",
  needPref: false,
  treasury: 1e9,
  malls: [1, 2, 3, 4, 5].map((id) => ({ id, level: 5, shops: 3 })),
  ventures: [1e6, -5, 0].map((net, i) => ({ key: `v${i}`, icon: "🚚", net, event: i === 0 })),
};

describe("集團街景模型", () => {
  it("超過畫得下的只記數量，建築不出界、彼此與總部不重疊", () => {
    const l = layoutTown(input);
    expect(l.moreMalls).toBe(1);
    expect(l.moreVentures).toBe(0);
    for (const s of [...l.malls, ...l.ventures]) expect(s.x >= 0 && s.x + s.w <= W).toBe(true);
    const back = [...l.malls, { x: TOWER.x, w: TOWER.w }].sort((a, b) => a.x - b.x);
    for (let i = 1; i < back.length; i++) expect(back[i]!.x).toBeGreaterThanOrEqual(back[i - 1]!.x + back[i - 1]!.w);
  });
  it("金流方向跟著損益", () => {
    const l = layoutTown(input);
    expect(l.ventures.map((v) => v.flow)).toEqual(["in", "out", "none"]);
    const [gain, loss] = l.ventures;
    expect(coinAt(gain!, 0)).toEqual({ x: gain!.x + gain!.w / 2, y: FRONT_Y - 3 });
    expect(coinAt(gain!, 1)).toEqual({ x: TOWER.x + TOWER.w / 2, y: BACK_Y - 3 });
    expect(coinAt(loss!, 0)).toEqual({ x: TOWER.x + TOWER.w / 2, y: BACK_Y - 3 });
  });
  it("集團庫越多亮越多層", () => {
    expect(treasuryFloors(0)).toBe(0);
    expect(treasuryFloors(1e6)).toBeLessThan(treasuryFloors(1e10));
    expect(treasuryFloors(1e30)).toBe(8);
  });
});
