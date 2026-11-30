import { describe, expect, it } from "vitest";
import { RAIL_LINES, type RailLineView, type RailNet } from "@coidle/shared";
import { actionOf, allView, backgroundLinks, lineView, mapLinks, mapPins, nodesOf, ownerText, pickLinks, pickPins, plannedOf, stationShares, viewOf, type MapInput, type MapQueueItem } from "./RailMap.model";
import type { StageInput } from "./RailStage.sim";

const stage: StageInput = { day: 10, minute: 600, weather: "clear", tracks: 3, stations: 4, trains: 4, building: [], service: 2, contract: 0, riders: 1000, util: 0.6, suspended: false, event: false };
const net = (segs: number, stations: string[], line: string | null = "kotou"): RailNet => ({ line, segs, stations });
const input = (n: RailNet, queue: MapQueueItem[] = [], over: Partial<StageInput> = {}, lines: RailLineView[] = []): MapInput => ({ stage: { ...stage, ...over }, net: n, queue, lines });
const q = (x: Partial<MapQueueItem> & Pick<MapQueueItem, "asset">): MapQueueItem => ({ id: "q", start: 0, due: 10, progress: 0.4, ...x });

describe("私鐵路網圖模型：單線", () => {
  it("沒有路線時沒有節點；剛領許可只有起點與下一個延伸候補", () => {
    expect(nodesOf(net(0, [], null), [])).toEqual([]);
    const n = nodesOf(net(0, []), []);
    expect(n.slice(0, 3).map((x) => [x.id, x.kind])).toEqual([["kotou.0", "junction"], ["kotou.1", "candidate"], ["kotou.2", "future"]]);
    expect(actionOf(n[0])).toEqual({ kind: "station" });
    expect(actionOf(n[1])).toEqual({ kind: "extend" });
    expect(actionOf(n[2])).toBeNull();
  });
  it("車站、施工中的車站、施工中的區間都算進節點狀態", () => {
    const n = nodesOf(net(2, ["kotou.0"]), [q({ asset: "stations", node: "kotou.2" }), q({ asset: "tracks" })]);
    expect(n.slice(0, 5).map((x) => x.kind)).toEqual(["station", "junction", "building", "junction", "candidate"]);
    expect(n[0]!.rank).toBe(0);
    expect(plannedOf(net(2, []), [q({ asset: "tracks" }), q({ asset: "stations" })])).toBe(3);
  });
  it("蓋到終點就沒有延伸候補", () => {
    const n = nodesOf(net(8, []), []);
    expect(n.some((x) => x.kind === "candidate")).toBe(false);
  });
  it("圖釘與連線：營運區間有列車、施工中是虛線、契約連到最近的車站", () => {
    const m = input(net(2, ["kotou.0", "kotou.2"]), [q({ asset: "tracks" })], { contract: 1 });
    const nodes = nodesOf(m.net, m.queue);
    const pins = mapPins(m, nodes, { sel: null });
    expect(pins.filter((p) => p.icon === "station")).toHaveLength(2);
    expect(pins.find((p) => p.id === "mall")).toBeTruthy();
    const links = mapLinks(m, nodes);
    expect(links.filter((l) => l.id.startsWith("seg:") && l.mover === "train")).toHaveLength(2);
    expect(links.find((l) => l.id === "seg:3")).toMatchObject({ dashed: true, label: "施工 40%" });
    expect(links.find((l) => l.id === "contract")).toBeTruthy();
    expect(mapLinks(input(net(0, [], null)), [])).toEqual([]);
  });
  it("停駛時列車不動；載客依車站遞減分配", () => {
    const m = input(net(1, ["kotou.0"]), [], { suspended: true });
    expect(mapLinks(m, nodesOf(m.net, m.queue))[0]!.speed).toBe(0);
    const sh = stationShares(1000, 3);
    expect(sh[0]!).toBeGreaterThan(sh[1]!);
    expect(sh.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(998);
    expect(stationShares(10, 0)).toEqual([]);
  });
  it("視角框住整條線；全部路線的視角涵蓋所有節點", () => {
    const v1 = lineView(RAIL_LINES[0]!);
    expect(v1.zoom).toBeGreaterThan(1);
    const all = allView("kinki");
    expect(all.zoom).toBeLessThan(v1.zoom);
    const one = viewOf([{ lon: 135, lat: 35 }]);
    expect(one.zoom).toBeLessThanOrEqual(55);
  });
});

describe("私鐵路網圖模型：選線", () => {
  const lines: RailLineView[] = [
    { id: "kotou", segs: 3, owner: { kind: "group", name: "甲集團", mine: false, vkey: "rail" } },
    { id: "ikoma", segs: 2, owner: { kind: "group", name: "乙集團", partner: "丙集團" } },
  ];
  it("每條路線每個節點一顆圖釘、每段區間一條連線；選中的線高亮", () => {
    const kinki = RAIL_LINES.filter((l) => l.region === "kinki");
    const pins = pickPins(lines, "umikaze", "kinki");
    expect(pins).toHaveLength(kinki.length * 2); // 只畫起點與終點，而且只畫這個區域的線
    expect(pins.filter((p) => p.label).length).toBe(kinki.length); // 每條線只在起點標線名
    const ls = pickLinks(lines, "umikaze", "kinki");
    expect(ls).toHaveLength(kinki.reduce((n, l) => n + l.nodes.length - 1, 0));
    expect(new Set(ls.map((l) => l.id)).size).toBe(ls.length);
  });
  it("經營者文字：上市／集團／合資／空線", () => {
    const by = (id: string) => RAIL_LINES.find((l) => l.id === id)!;
    expect(ownerText(undefined, by("hokurei_main"))).toMatch(/北嶺鉄道グループ.*上市/);
    expect(ownerText(lines[0], by("kotou"))).toBe("甲集團");
    expect(ownerText(lines[1], by("ikoma"))).toBe("乙集團 × 丙集團（合資）");
    expect(ownerText(undefined, by("umikaze"))).toBe("空線");
  });
  it("單線畫面的背景：不重複畫自己的線，只畫同區域的其他線", () => {
    const bg = backgroundLinks(lines, "kotou");
    expect(bg.some((l) => l.id.startsWith("bg:kotou:"))).toBe(false);
    expect(bg.some((l) => l.id.startsWith("bg:hokurei_main:"))).toBe(true);
    expect(bg.some((l) => l.id.startsWith("bg:shinto:"))).toBe(false); // 關東的線不在近畿的畫面上
  });
});
