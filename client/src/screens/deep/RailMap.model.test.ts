import { describe, expect, it } from "vitest";
import type { RailNet } from "@coidle/shared";
import { actionOf, mapLinks, mapPins, nodesOf, plannedOf, stationShares, viewOf, type MapInput, type MapQueueItem } from "./RailMap.model";
import type { StageInput } from "./RailStage.sim";

const stage: StageInput = { day: 10, minute: 600, weather: "clear", tracks: 3, stations: 4, trains: 4, building: [], service: 2, contract: 0, riders: 1000, util: 0.6, suspended: false, event: false };
const net = (segs: Partial<RailNet["segs"]>, stations: string[]): RailNet => ({ segs: { a: 0, b: 0, c: 0, ...segs }, stations });
const input = (n: RailNet, queue: MapQueueItem[] = [], over: Partial<StageInput> = {}): MapInput => ({ stage: { ...stage, ...over }, net: n, queue });
const q = (x: Partial<MapQueueItem> & Pick<MapQueueItem, "asset">): MapQueueItem => ({ id: "q", start: 0, due: 10, progress: 0.4, ...x });

describe("私鐵路網圖模型", () => {
  it("剛開始只有起點湊町與下一個延伸候補", () => {
    const n = nodesOf(net({}, []), []);
    expect(n.map((x) => [x.id, x.kind])).toEqual([["a0", "junction"], ["a1", "candidate"]]);
    expect(actionOf(n[0])).toEqual({ kind: "station" });
    expect(actionOf(n[1])).toEqual({ kind: "extend", route: "a" });
  });
  it("昭和橋通車後才出現生駒線的候補；梅北通車後才出現臨海線的候補", () => {
    const ids = (s: Partial<RailNet["segs"]>) => nodesOf(net(s, ["a0"]), []).filter((x) => x.kind === "candidate").map((x) => x.id);
    expect(ids({ a: 1 })).toEqual(["a2", "b1"]);
    expect(ids({ a: 2 })).toEqual(["a3", "b1", "c1"]);
  });
  it("營運車站、施工中的車站、經過的點各自分類；施工中的區間算進可到達", () => {
    const n = nodesOf(net({ a: 2, b: 1 }, ["a0", "a2", "b1"]), [q({ asset: "stations", node: "a1" }), q({ asset: "tracks", route: "c" })]);
    const kind = (id: string) => n.find((x) => x.id === id)?.kind;
    expect(kind("a0")).toBe("station");
    expect(kind("a1")).toBe("building");
    expect(kind("b1")).toBe("station");
    expect(kind("c1")).toBe("junction"); // 臨海線的區間在施工中
    expect(kind("a4")).toBeUndefined();
    expect(plannedOf(net({ a: 2 }, []), [q({ asset: "tracks" })]).a).toBe(3);
  });
  it("區間連線：通車的實線有列車、施工中的虛線帶進度；分支從接點出發", () => {
    const m = input(net({ a: 2, b: 1 }, ["a0", "a2"]), [q({ asset: "tracks", route: "b" })]);
    const nodes = nodesOf(m.net, m.queue);
    const links = mapLinks(m, nodes);
    expect(links.filter((l) => l.mover === "train").map((l) => l.id).sort()).toEqual(["seg:a1", "seg:a2", "seg:b1"]);
    const b1 = links.find((l) => l.id === "seg:b1")!;
    expect(b1.from).toBe("node:a1");
    const b2 = links.find((l) => l.id === "seg:b2")!;
    expect(b2.dashed).toBe(true);
    expect(b2.label).toBe("施工 40%");
    const ids = new Set(mapPins(m, nodes, {}).map((p) => p.id));
    for (const l of links) {
      expect(ids.has(l.from as string)).toBe(true);
      expect(ids.has(l.to as string)).toBe(true);
    }
  });
  it("颱風停駛時列車不動、轉警示色；契約連線連到離商場最近的車站", () => {
    const m = input(net({ a: 2 }, ["a0", "a1", "a2"]), [], { suspended: true, contract: 1 });
    const links = mapLinks(m, nodesOf(m.net, m.queue));
    expect(links.filter((l) => l.mover === "train").every((l) => l.speed === 0 && l.state === "warn")).toBe(true);
    expect(links.find((l) => l.id === "contract")!.to).toBe("node:a1");
    expect(mapLinks(input(net({ a: 2 }, ["a0"])), nodesOf(net({ a: 2 }, ["a0"]), [])).some((l) => l.id === "contract")).toBe(false);
  });
  it("視角：路網越大放得越小；客流分配加總回到載客量", () => {
    const small = viewOf(nodesOf(net({ a: 1 }, ["a0"]), []));
    const big = viewOf(nodesOf(net({ a: 8, b: 5, c: 5 }, ["a0"]), []));
    expect(small.zoom).toBeGreaterThan(big.zoom);
    const s = stationShares(1000, 4);
    expect(Math.abs(s.reduce((a, b) => a + b, 0) - 1000)).toBeLessThanOrEqual(2);
    expect(s[0]).toBeGreaterThan(s[3]!);
  });
});
