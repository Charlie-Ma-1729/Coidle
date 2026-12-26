import { describe, expect, it } from "vitest";
import { keibaCams, layoutOf, type KeibaStageInput } from "./KeibaStage.sim";

const base: KeibaStageInput = { course: 0, stand: 0, night: 0, food: 0, offtrack: 0, stable: 0, farm: 0, raceDay: false, crowd: 0, day: 1, minute: 600, weather: "sunny", event: false };

describe("競馬事業場景", () => {
  it("沒蓋跑道就沒有馬，蓋了之後開催日是一整群", () => {
    expect(layoutOf(base).runners).toBe(0);
    const built = { ...base, course: 1, stand: 3, stable: 12 };
    expect(layoutOf(built).runners).toBeLessThanOrEqual(3);
    expect(layoutOf({ ...built, raceDay: true, crowd: 20000 }).runners).toBeGreaterThanOrEqual(6);
  });
  it("畫面上的數量有上限", () => {
    const l = layoutOf({ ...base, course: 1, stand: 15, food: 18, offtrack: 24, stable: 36, farm: 60, raceDay: true, crowd: 999999 });
    expect(l).toMatchObject({ stands: 5, barns: 6, stalls: 6, booths: 3, mares: 7 });
    expect(l.people).toBeLessThanOrEqual(90);
  });
  it("只有蓋了的區塊有鏡頭", () => {
    expect(keibaCams(base)).toEqual([]);
    expect(keibaCams({ ...base, course: 1, stable: 2 }).map((c) => c.id)).toEqual(["track", "stable"]);
  });
});
