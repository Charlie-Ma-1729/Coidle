import { STATION_BUILD, TICKS_PER_DAY, builtTier, siteOf } from "@coidle/shared";
import { describe, expect, it } from "vitest";
import { StationBuild } from "./services/stationBuild";

function setup() {
  const built: Record<string, { station: string; mode: "rail" | "lrt"; hq_mall_id: number; ready_tick: number; developed: number }> = {};
  const hq = { funds: 0, ventures: { rail: { cash: STATION_BUILD.rail.cost * 2 }, estate: { cash: 0 } } };
  const clock = { tick: 1000 };
  const repo = {
    builtStations: () => Object.values(built),
    builtStation: (id: string) => built[id],
    addBuiltStation: (station: string, mode: "rail" | "lrt", hq_mall_id: number, ready_tick: number) => void (built[station] = { station, mode, hq_mall_id, ready_tick, developed: 0 }),
    developStation: (id: string) => void (built[id]!.developed = 1),
    allSites: () => [],
  };
  const sb = new StationBuild({ repo: repo as never, sync: () => hq as never, mutate: (_id, fn) => fn(hq as never), assertAuthority: () => {}, serverTick: () => clock.tick, mail: () => {} });
  return { sb, hq, clock };
}

describe("自建軌道", () => {
  it("通車前不能開店，通車後照種類給分級，錢從私鐵事業扣", () => {
    const { sb, hq, clock } = setup();
    expect(() => sb.assertOpen("nago")).toThrow(/自建/);
    sb.build(1, 1, "nago", "rail");
    expect(hq.ventures.rail.cash).toBe(STATION_BUILD.rail.cost);
    expect(() => sb.assertOpen("nago")).toThrow();
    clock.tick += STATION_BUILD.rail.days * TICKS_PER_DAY;
    expect(sb.assertOpen("nago")).toBe("m");
    expect(sb.assertOpen("tokyo")).toBeUndefined();
    expect(siteOf({ station: "nago", tier: "m" })?.tier).toBe("m");
  });
  it("離島只能蓋輕軌；沒有私鐵與不動產事業不能蓋", () => {
    const { sb, hq } = setup();
    expect(() => sb.build(1, 1, "ishigaki", "rail")).toThrow(/輕軌/);
    delete (hq.ventures as Record<string, unknown>).estate;
    expect(() => sb.build(1, 1, "ishigaki", "lrt")).toThrow(/不動產/);
    expect(builtTier("xs", "lrt", true)).toBe("s");
  });
});
