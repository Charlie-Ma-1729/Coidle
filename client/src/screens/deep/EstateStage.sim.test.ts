import "../../../../shared/src/game/testDurations";
import { describe, expect, it } from "vitest";
import type { GState } from "@coidle/shared";
import { SLOTS, districtSpans, floorsOf, snapshotOf, trafficOf, windowLit, windowRank, daylight, type LotView } from "./EstateStage.sim";

const APR = Math.floor(Date.UTC(2027, 3, 10) / 86_400_000);
const mk = (lots: unknown[], tieUp = 0): GState => ({ since: 0, assets: {}, prices: { rent: 1.05 }, xp: {}, hist: [], profit: 0, deep: { estate: { lots, tieUp } } }) as unknown as GState;
const ctx = (day = APR) => ({ day, minute: 600, weather: "clear" as const });

describe("不動產場景：快照", () => {
  it("沒有地：空輸入；地價走勢 60 點", () => {
    const i = snapshotOf(mk([]), ctx(), false);
    expect(i.lots).toEqual([]);
    expect(i.trend).toHaveLength(60);
    expect(i.spring).toBe(true);
  });
  it("地塊依駅前→住宅街→郊外排序；空地、施工中、完工各自對應", () => {
    const i = snapshotOf(
      mk([
        { id: "L1", district: "suburb" },
        { id: "L2", district: "front", building: "office", since: APR - 100 },
        { id: "L3", district: "town", build: { kind: "housing", start: APR - 20, due: APR + 20 } },
        { id: "L4", district: "town", building: "housing", since: APR - 5 },
      ]),
      ctx(),
      true,
    );
    expect(i.lots.map((l) => l.id)).toEqual(["L2", "L3", "L4", "L1"]);
    expect(i.lots[0]).toMatchObject({ kind: "office", building: null, leasing: false });
    expect(i.lots[0]!.occ).toBeGreaterThan(0.8);
    expect(i.lots[1]!.building!.progress).toBeCloseTo(0.5);
    expect(i.lots[2]!.leasing).toBe(true);
    expect(i.lots[3]).toMatchObject({ kind: null, building: null, occ: 0 });
    expect(i.event).toBe(true);
  });
  it("最多畫 12 塊；七月不是旺季", () => {
    const lots = Array.from({ length: 15 }, (_, k) => ({ id: `L${k}`, district: "town" }));
    expect(snapshotOf(mk(lots), ctx(), false).lots).toHaveLength(SLOTS);
    expect(snapshotOf(mk([]), ctx(APR + 100), false).spring).toBe(false);
  });
});

describe("不動產場景：輔助", () => {
  it("地區分段", () => {
    expect(districtSpans([{ district: "front" }, { district: "front" }, { district: "town" }, { district: "suburb" }])).toEqual([
      { district: "front", from: 0, to: 2 },
      { district: "town", from: 2, to: 3 },
      { district: "suburb", from: 3, to: 4 },
    ]);
  });
  it("窗燈：入居率越高亮越多；住宅白天多半暗、晚上全亮；商辦深夜熄燈", () => {
    const count = (occ: number, minute: number, kind: "housing" | "office") => Array.from({ length: 200 }, (_, k) => windowLit(occ, windowRank(1, k), minute, kind)).filter(Boolean).length;
    expect(count(0.9, 21 * 60, "housing")).toBeGreaterThan(count(0.3, 21 * 60, "housing"));
    expect(count(0.9, 12 * 60, "housing")).toBeLessThan(count(0.9, 21 * 60, "housing"));
    expect(count(0.9, 13 * 60, "office")).toBeGreaterThan(100);
    expect(count(0.9, 2 * 60, "office")).toBe(0);
    expect(count(0, 21 * 60, "housing")).toBe(0);
  });
  it("商辦比住宅高；白天亮度；人車數有上限", () => {
    expect(floorsOf("office")).toBeGreaterThan(floorsOf("housing"));
    expect(daylight(12 * 60)).toBe(1);
    expect(daylight(2 * 60)).toBe(0);
    const big: LotView[] = Array.from({ length: 12 }, (_, k) => ({ id: `${k}`, district: "town", kind: "housing", building: null, occ: 0.95, leasing: false }));
    expect(trafficOf(big)).toEqual({ people: 14, cars: 6 });
    expect(trafficOf([]).people).toBeGreaterThan(0);
  });
});
