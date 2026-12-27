import { describe, expect, it } from "vitest";
import { PLACE_TIER, STATIONS, freeStations, placeCost, placesFx, type GState, type MallState } from "@coidle/shared";
import { withPlaces } from "./sim/places";

const big = STATIONS.find((x) => x.tier === "xl")!;
const small = STATIONS.find((x) => x.tier === "s")!;
const mk = () => ({ s: { funds: 0, today: { fixed: 0 }, ventures: { pharma: { assets: { store: 1 }, cash: 1e12, profit: 0 } } } as unknown as MallState });
const v = (s: MallState) => (s.ventures as unknown as Record<string, GState>).pharma!;
const change = (s: MallState, n: number) => () => ((v(s).assets.store! += n), null);

describe("分店選址", () => {
  it("開在大站要補差額並記下站別；收掉指定那一間", () => {
    const { s } = mk();
    const cash = v(s).cash!;
    expect(withPlaces(s, "pharma", big.id, change(s, 1))).toBeNull();
    expect(v(s).places!.store).toEqual(["", big.id]);
    expect(v(s).cash!).toBeLessThan(cash);
    expect(withPlaces(s, "pharma", small.id, change(s, 1))).toBeNull();
    expect(freeStations(v(s), "store").some((x) => x.id === big.id)).toBe(false);
    expect(withPlaces(s, "pharma", big.id, change(s, -1))).toBeNull();
    expect(v(s).places!.store).toEqual(["", small.id]);
    expect(placesFx(v(s))).not.toBe(0);
  });
  it("站越大開辦費越高", () => {
    expect(placeCost(100, big.id)).toBe(100 * PLACE_TIER.xl.cost);
    expect(placeCost(100, small.id)).toBeLessThan(100);
    expect(placeCost(100, undefined)).toBe(100);
  });
});
