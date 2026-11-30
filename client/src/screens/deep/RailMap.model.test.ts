import { describe, expect, it } from "vitest";
import { ROUTE, mapLinks, mapPins, nodesOf, stationShares } from "./RailMap.model";
import type { StageInput } from "./RailStage.sim";

const base: StageInput = { day: 10, minute: 600, weather: "clear", tracks: 3, stations: 4, trains: 4, building: [], service: 2, contract: 0, riders: 1000, util: 0.6, suspended: false, event: false };

describe("私鐵路線圖模型", () => {
  it("營運車站依 stationBoundaries 擺在節點上，其餘軌道經過的點是 junction", () => {
    const n = nodesOf(base);
    expect(n.filter((x) => x.kind === "station").map((x) => x.index)).toEqual([0, 1, 2, 3]);
    expect(n.slice(4).every((x) => x.kind === "future")).toBe(true);
    const sparse = nodesOf({ ...base, stations: 2 });
    expect(sparse.filter((x) => x.kind === "station").map((x) => x.index)).toEqual([0, 3]);
    expect(sparse[1]!.kind).toBe("junction");
  });
  it("施工中的軌道延伸到下一節點，施工中的車站畫在空的節點", () => {
    const n = nodesOf({ ...base, stations: 2, building: [{ asset: "tracks", progress: 0.4 }, { asset: "stations", progress: 0.2 }] });
    expect(n[4]!.kind).toBe("junction");
    expect(n.filter((x) => x.kind === "building")).toHaveLength(1);
    const l = mapLinks({ ...base, building: [{ asset: "tracks", progress: 0.4 }] }, nodesOf({ ...base, building: [{ asset: "tracks", progress: 0.4 }] }));
    const seg = l.find((x) => x.id === "seg:3")!;
    expect(seg.dashed).toBe(true);
    expect(seg.label).toBe("施工 40%");
  });
  it("通車區間有列車；颱風停駛時列車不動且變警示", () => {
    const nodes = nodesOf(base);
    const run = mapLinks(base, nodes).filter((x) => x.mover === "train");
    expect(run).toHaveLength(3);
    expect(run[0]!.speed).toBeGreaterThan(0);
    const stop = mapLinks({ ...base, suspended: true }, nodes).filter((x) => x.mover === "train");
    expect(stop.every((x) => x.speed === 0 && x.state === "warn")).toBe(true);
  });
  it("簽了契約才有商場連線；圖釘 id 都對得上連線端點", () => {
    const nodes = nodesOf({ ...base, contract: 1 });
    const links = mapLinks({ ...base, contract: 1 }, nodes);
    expect(links.some((x) => x.id === "contract")).toBe(true);
    expect(mapLinks(base, nodesOf(base)).some((x) => x.id === "contract")).toBe(false);
    const ids = new Set(mapPins({ ...base, contract: 1 }, nodes, {}).map((p) => p.id));
    for (const l of links) {
      expect(ids.has(l.from as string)).toBe(true);
      expect(ids.has(l.to as string)).toBe(true);
    }
  });
  it("客流分配加總回到載客量附近，且前面的站較多", () => {
    const s = stationShares(1000, 4);
    expect(Math.abs(s.reduce((a, b) => a + b, 0) - 1000)).toBeLessThanOrEqual(2);
    expect(s[0]).toBeGreaterThan(s[3]!);
    expect(ROUTE.length).toBe(9);
  });
});
