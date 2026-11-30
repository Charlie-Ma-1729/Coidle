import { describe, expect, it } from "vitest";
import { RAIL_NODES, RAIL_ROUTES, legacyStationIdx, parseRailNode, railCanExtend, railFirstFreeNode, railNetOf, railNodeReachable, railPlannedSegs, railSegEnds } from "./railNet";
import type { GState } from "./ventureKit";

const g = (assets: Record<string, number>, deep?: unknown): GState => ({ assets, deep: deep ? { rail: deep } : undefined } as unknown as GState);

describe("私鐵路網", () => {
  it("節點都有座標且 id 不重複；b、c 的區間 1 從接點出發", () => {
    expect(new Set(RAIL_NODES.map((n) => n.id)).size).toBe(RAIL_NODES.length);
    expect(RAIL_NODES.length).toBe(9 + 5 + 5);
    expect(railSegEnds("b", 1)).toEqual(["a1", "b1"]);
    expect(railSegEnds("c", 1)).toEqual(["a2", "c1"]);
    expect(railSegEnds("a", 3)).toEqual(["a2", "a3"]);
    expect(parseRailNode("b0")).toBeNull();
    expect(parseRailNode("a9")).toBeNull();
    expect(parseRailNode("c5")).toEqual({ route: "c", idx: 5 });
  });
  it("舊存檔（沒有 segs／nodes）視為 a 線、車站均勻分布；有新欄位就用新欄位", () => {
    const old = railNetOf(g({ tracks: 3, stations: 4 }));
    expect(old.segs).toEqual({ a: 3, b: 0, c: 0 });
    expect(old.stations).toEqual(["a0", "a1", "a2", "a3"]);
    expect(legacyStationIdx(3, 2)).toEqual([0, 3]);
    const fresh = railNetOf(g({ tracks: 3, stations: 2 }, { segs: { a: 2, b: 1 }, nodes: ["a0", "b1"] }));
    expect(fresh.segs).toEqual({ a: 2, b: 1, c: 0 });
    expect(fresh.stations).toEqual(["a0", "b1"]);
  });
  it("延伸規則：分支要先把主線蓋到接點、不能超過終點；施工中的區間算進規劃數", () => {
    const built = { a: 0, b: 0, c: 0 };
    expect(railCanExtend("a", built, built)).toBeNull();
    expect(railCanExtend("b", built, built)).toMatch(/湖東線/);
    expect(railCanExtend("b", { ...built, a: 1 }, { ...built, a: 1 })).toBeNull();
    expect(railCanExtend("c", { ...built, a: 1 }, { ...built, a: 1 })).toMatch(/梅北/);
    expect(railCanExtend("b", { ...built, a: 1, b: 5 }, { ...built, a: 1, b: 5 })).toMatch(/終點/);
    const v = g({ tracks: 1 }, { segs: { a: 1 }, nodes: [], queue: [{ id: "x", asset: "tracks", start: 0, due: 9, route: "b" }] });
    expect(railPlannedSegs(v)).toEqual({ a: 1, b: 1, c: 0 });
  });
  it("節點接不接得到：要有軌道連到，分支還要主線到接點", () => {
    expect(railNodeReachable("a0", { a: 0, b: 0, c: 0 })).toBe(true);
    expect(railNodeReachable("a1", { a: 0, b: 0, c: 0 })).toBe(false);
    expect(railNodeReachable("b1", { a: 0, b: 1, c: 0 })).toBe(false);
    expect(railNodeReachable("b1", { a: 1, b: 1, c: 0 })).toBe(true);
    expect(railFirstFreeNode({ a: 1, b: 0, c: 0 }, ["a0"])).toBe("a1");
  });
});
