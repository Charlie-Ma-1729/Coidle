import { describe, expect, it } from "vitest";
import type { EstateLot, GState } from "@coidle/shared";
import { LAND_DOMAIN, holdingsOf, landValues, lotPins, prefInfo, railLayer } from "./EstateMap.model";

const DAY = Math.floor(Date.UTC(2027, 3, 10) / 86_400_000);
const lot = (id: string, pref: EstateLot["pref"], extra: Partial<EstateLot> = {}): EstateLot => ({ id, district: "front", pref, ...extra });
const rail = (line: string, nodes: string[]): GState => ({ since: 0, assets: { tracks: nodes.length - 1, stations: nodes.length }, prices: {}, xp: {}, hist: [], profit: 0, deep: { rail: { line, segs: nodes.length - 1, nodes } } }) as unknown as GState;

describe("不動產地圖：模型", () => {
  it("各縣地價水準：47 縣、東京最高、在色階範圍內", () => {
    const v = landValues(DAY);
    expect(Object.keys(v)).toHaveLength(47);
    expect(v.tokyo!).toBeGreaterThan(v.osaka!);
    expect(v.osaka!).toBeGreaterThan(v.akita!);
    for (const x of Object.values(v)) {
      expect(x).toBeGreaterThanOrEqual(LAND_DOMAIN[0]);
      expect(x).toBeLessThanOrEqual(LAND_DOMAIN[1]);
    }
  });
  it("持有統計與圖釘：每縣一個，金＝有完工、橘＝施工、灰＝空地；選到的縣標籤一定顯示", () => {
    const lots = [lot("a", "osaka", { building: "office" }), lot("b", "osaka"), lot("c", "kyoto", { build: { kind: "housing", start: 0, due: 9 } }), lot("d", "shiga"), lot("old", undefined)];
    expect(holdingsOf(lots)).toEqual({ osaka: { n: 2, built: 1, building: 0 }, kyoto: { n: 1, built: 0, building: 1 }, shiga: { n: 1, built: 0, building: 0 } });
    const pins = lotPins(lots, "kyoto");
    expect(pins.map((p) => p.id).sort()).toEqual(["lot:kyoto", "lot:osaka", "lot:shiga"]);
    expect(pins.find((p) => p.id === "lot:osaka")!.color).toBe(0xe0b44a);
    expect(pins.find((p) => p.id === "lot:kyoto")!.color).toBe(0xff9a3d);
    expect(pins.find((p) => p.id === "lot:shiga")!.color).toBe(0x9aa3b2);
    expect(pins.find((p) => p.id === "lot:kyoto")!.labelAlways).toBe(true);
    expect(pins.find((p) => p.id === "lot:osaka")!.label).toBe("大阪 2塊");
  });
  it("私鐵圖層：車站圖釘依序連線；沒有私鐵＝空；rail#2 也算", () => {
    expect(railLayer(undefined)).toEqual({ pins: [], links: [] });
    const l = railLayer({ rail: rail("kotou", ["kotou.2", "kotou.0", "kotou.1"]), "rail#2": rail("ikoma", ["ikoma.0", "ikoma.1"]) });
    expect(l.pins).toHaveLength(5);
    expect(l.links).toHaveLength(3);
    expect(l.links[0]).toMatchObject({ from: "st:kotou.0", to: "st:kotou.1", mover: "train" });
    expect(l.pins.every((p) => p.icon === "station")).toBe(true);
  });
  it("縣資訊：行情、同縣車站數與各地區的加成", () => {
    const i = prefInfo("osaka", DAY, [lot("a", "osaka", { building: "office" })], { osaka: 3 });
    expect(i.land).toBe(1.5);
    expect(i.stations).toBe(3);
    expect(i.bonus.front).toBeCloseTo(0.06);
    expect(i.bonus.town).toBeCloseTo(0.03);
    expect(i.bonus.suburb).toBe(0);
    expect(i.holding).toEqual({ n: 1, built: 1, building: 0 });
    expect(prefInfo("akita", DAY, [], {}).bonus.front).toBe(0);
  });
});
