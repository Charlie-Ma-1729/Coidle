import { describe, expect, it } from "vitest";
import type { GState } from "./ventureKit";
import {
  RAIL_LINES,
  RAIL_LINE_BY_ID,
  RAIL_NODE_BY_ID,
  RAIL_OPEN_LINES,
  lineMaxSegs,
  legacyStationIdx,
  parseRailNode,
  railCanExtend,
  railFirstFreeNode,
  railLineDemand,
  railNetOf,
  railNodeReachable,
  railPlannedSegs,
} from "./railLines";

const gs = (assets: Record<string, number>, rail?: Record<string, unknown>): GState => ({ assets, deep: rail ? { rail } : undefined }) as unknown as GState;

describe("私鐵路線目錄", () => {
  it("12 條線、代號唯一、節點代號唯一、站名不重複", () => {
    expect(RAIL_LINES).toHaveLength(12);
    expect(new Set(RAIL_LINES.map((l) => l.id)).size).toBe(12);
    const nodes = RAIL_LINES.flatMap((l) => l.nodes);
    expect(new Set(nodes.map((n) => n.id)).size).toBe(nodes.length);
    expect(Object.keys(RAIL_NODE_BY_ID)).toHaveLength(nodes.length);
    expect(RAIL_LINES.every((l) => l.nodes.length >= 4 && l.nodes.length <= 9)).toBe(true);
  });
  it("4 條被上市私鐵占用（北嶺 2、湊 2）、8 條開放；許可費＝每段單價 × 區間數", () => {
    expect(RAIL_LINES.filter((l) => l.listed).map((l) => l.listed!.stock).sort()).toEqual(["hokurei_rail", "hokurei_rail", "minato_rail", "minato_rail"]);
    expect(RAIL_OPEN_LINES).toHaveLength(8);
    for (const l of RAIL_LINES) expect(l.license % (l.nodes.length - 1)).toBe(0);
    expect(RAIL_LINE_BY_ID.kotou!.license).toBe(8_000_000);
  });
  it("節點座標都在近畿與周邊（地圖看得到）", () => {
    for (const n of RAIL_LINES.flatMap((l) => l.nodes)) {
      expect(n.lon).toBeGreaterThan(134);
      expect(n.lon).toBeLessThan(137);
      expect(n.lat).toBeGreaterThan(33.9);
      expect(n.lat).toBeLessThan(35.7);
    }
  });
  it("節點代號解析與可延伸規則", () => {
    expect(parseRailNode("kotou.3")).toEqual({ line: "kotou", idx: 3 });
    expect(parseRailNode("hokurei_main.6")).toEqual({ line: "hokurei_main", idx: 6 });
    expect(parseRailNode("kotou.99")).toBeNull();
    expect(parseRailNode("zzz.1")).toBeNull();
    expect(lineMaxSegs("kotou")).toBe(8);
    expect(railCanExtend(null, 0)).toMatch(/營業許可/);
    expect(railCanExtend("kotou", 7)).toBeNull();
    expect(railCanExtend("kotou", 8)).toMatch(/終點/);
    expect(railNodeReachable("kotou.2", "kotou", 2)).toBe(true);
    expect(railNodeReachable("kotou.3", "kotou", 2)).toBe(false);
    expect(railNodeReachable("ikoma.0", "kotou", 5)).toBe(false);
    expect(railFirstFreeNode("kotou", 2, ["kotou.0", "kotou.1"])).toBe("kotou.2");
    expect(railFirstFreeNode("kotou", 0, ["kotou.0"])).toBeNull();
  });
  it("舊存檔：沒有路線時借用湖東線顯示；樹狀三線存檔只取 a 線；有路線時車站限於這條線", () => {
    expect(legacyStationIdx(4, 2)).toEqual([0, 4]);
    expect(railNetOf(gs({ tracks: 3, stations: 4 }))).toMatchObject({ line: null, segs: 3, stations: ["kotou.0", "kotou.1", "kotou.2", "kotou.3"] });
    expect(railNetOf(gs({ tracks: 5, stations: 2 }, { segs: { a: 2, b: 3 }, nodes: ["a0", "a2", "b1"] }))).toMatchObject({ line: null, segs: 2, stations: ["kotou.0", "kotou.2"] });
    const own = railNetOf(gs({ tracks: 2, stations: 2 }, { line: "ikoma", segs: 2, nodes: ["ikoma.0", "kotou.1", "ikoma.2"] }));
    expect(own).toEqual({ line: "ikoma", segs: 2, stations: ["ikoma.0", "ikoma.2"] });
    expect(railPlannedSegs(gs({ tracks: 2 }, { line: "ikoma", segs: 2, queue: [{ id: "x", asset: "tracks", start: 0, due: 3 }] }))).toBe(3);
  });
  it("需求倍率：有路線才套用", () => {
    expect(railLineDemand(gs({}))).toBe(1);
    expect(railLineDemand(gs({}, { line: "umikaze" }))).toBe(1.12);
    expect(railLineDemand(gs({}, { line: "tanrei" }))).toBeLessThan(1);
  });
});
