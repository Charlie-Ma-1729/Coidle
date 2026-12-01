import { describe, expect, it } from "vitest";
import { vScale } from "./economy";
import type { GState } from "./ventureKit";
import {
  RAIL_LINES,
  RAIL_LINE_BY_ID,
  RAIL_NODE_BY_ID,
  RAIL_REGIONS,
  RAIL_REGION_BY_ID,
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
  it("超過 200 條線、9 個區域、代號與線名唯一、節點代號唯一", () => {
    expect(RAIL_LINES.length).toBeGreaterThan(200);
    expect(new Set(RAIL_LINES.map((l) => l.id)).size).toBe(RAIL_LINES.length);
    expect(new Set(RAIL_LINES.map((l) => l.name)).size).toBe(RAIL_LINES.length);
    for (const l of RAIL_LINES) expect(new Set(l.nodes.map((n) => n.name)).size).toBe(l.nodes.length);
    for (const r of RAIL_REGIONS) expect(RAIL_LINES.filter((l) => l.region === r.id).length).toBeGreaterThanOrEqual(8);
    const nodes = RAIL_LINES.flatMap((l) => l.nodes);
    expect(new Set(nodes.map((n) => n.id)).size).toBe(nodes.length);
    expect(Object.keys(RAIL_NODE_BY_ID)).toHaveLength(nodes.length);
    expect(RAIL_LINES.every((l) => l.nodes.length >= 4 && l.nodes.length <= 9)).toBe(true);
  });
  it("4 條被上市私鐵占用（北嶺 2、湊 2）、其餘全部開放；許可費＝每段單價 × 區間數", () => {
    expect(RAIL_LINES.filter((l) => l.listed).map((l) => l.listed!.stock).sort()).toEqual(["hokurei_rail", "hokurei_rail", "minato_rail", "minato_rail"]);
    expect(RAIL_OPEN_LINES).toHaveLength(RAIL_LINES.length - 4);
    for (const l of RAIL_LINES) expect(l.license % (l.nodes.length - 1)).toBe(0);
    expect(RAIL_LINE_BY_ID.kotou!.license).toBe(vScale(8_000_000));
  });
  it("節點座標都在日本範圍內，而且離自己區域的商場不會太遠", () => {
    for (const l of RAIL_LINES) {
      const mall = RAIL_REGION_BY_ID[l.region].mall;
      for (const n of l.nodes) {
        expect(n.lon).toBeGreaterThan(123.5);
        expect(n.lon).toBeLessThan(146);
        expect(n.lat).toBeGreaterThan(24);
        expect(n.lat).toBeLessThan(45.5);
        expect(Math.abs(n.lon - mall.lon)).toBeLessThan(4.5);
        expect(Math.abs(n.lat - mall.lat)).toBeLessThan(3);
      }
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
