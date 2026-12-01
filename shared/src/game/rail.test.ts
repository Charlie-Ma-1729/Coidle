import { describe, expect, it } from "vitest";
import { RAIL, RAIL_SPEC, capacityOf, commuterBase, railDay } from "./rail";
import { mergeFx, type GCtx, type GState } from "./ventureKit";
import { summarizeWeatherDay } from "./weather";

const WEEKDAY = Math.floor(Date.UTC(2027, 3, 13) / 86_400_000); // 星期二
const clear = summarizeWeatherDay({ clear: 144, cloudy: 0, rain: 0, storm: 0 }, 18);
const storm = summarizeWeatherDay({ clear: 0, cloudy: 0, rain: 0, storm: 144 }, 18);
const ctx = (over: Partial<GCtx> = {}): GCtx => ({ day: WEEKDAY, shops: 20, level: 9, groups: 5000, weather: clear, ...over });
const mk = (tracks: number, stations: number, trains: number, deep: object = {}, prices: Record<string, number> = {}): GState => ({ since: 0, assets: { tracks, stations, trains }, prices, xp: {}, hist: [], profit: 0, deep: { rail: deep } });

describe("私鐵每日結算", () => {
  it("沒有區間、車站或編成就沒有營收", () => {
    expect(railDay(mk(0, 2, 2), ctx()).revenue).toBe(0);
    expect(railDay(mk(2, 3, 0), ctx()).revenue).toBe(0);
    expect(railDay(mk(2, 1, 2), ctx()).revenue).toBe(0);
  });

  it("颱風停駛：營收 0、成本還在（車輛成本打 4 折）", () => {
    const ok = railDay(mk(3, 4, 4), ctx());
    const stopped = railDay(mk(3, 4, 4), ctx({ weather: storm }));
    expect(ok.revenue).toBeGreaterThan(0);
    expect(stopped.revenue).toBe(0);
    expect(stopped.cost).toBeGreaterThan(0);
    expect(stopped.cost).toBeLessThan(ok.cost);
  });

  it("運能不足時載客被運能卡住；運能過剩時多買編成只增加成本", () => {
    const few = railDay(mk(4, 5, 1), ctx());
    const enough = railDay(mk(4, 5, 12), ctx());
    const many = railDay(mk(4, 5, 24), ctx());
    expect(few.m.riders).toBe(capacityOf(1, 4, 2));
    expect(enough.revenue).toBeGreaterThan(few.revenue);
    expect(many.revenue).toBe(enough.revenue);
    expect(many.cost).toBeGreaterThan(enough.cost);
  });

  it("車站邊際遞減；沒有區間連起來的車站沒有客", () => {
    const gain = (n: number) => commuterBase(n + 1, 8) - commuterBase(n, 8);
    expect(gain(1)).toBeGreaterThan(gain(4));
    expect(commuterBase(9, 2)).toBe(commuterBase(3, 2));
  });

  it("運賃認可上限：倍率超過上限不再多收", () => {
    const a = railDay(mk(4, 5, 6, {}, { fare: RAIL.fareCap }), ctx());
    const b = railDay(mk(4, 5, 6, {}, { fare: 1.5 }), ctx());
    expect(b.revenue).toBe(a.revenue);
  });

  it("平日通勤多、假日行楽多", () => {
    const sat = Math.floor(Date.UTC(2027, 3, 17) / 86_400_000);
    const w = railDay(mk(4, 5, 8), ctx());
    const h = railDay(mk(4, 5, 8), ctx({ day: sat }));
    expect(w.m.commuters!).toBeGreaterThan(h.m.commuters!);
    expect(h.m.leisure!).toBeGreaterThan(w.m.leisure!);
  });
});

describe("站前導流契約", () => {
  const fx = (tier: 0 | 1 | 2, riders = 100, stations = 5) => {
    const v = mk(4, stations, 6, { contract: tier });
    v.last = { day: 0, revenue: 1, cost: 1, m: { riders } };
    return RAIL_SPEC.fx!(v, 9);
  };
  it("沒簽或沒在營運：沒有加成", () => {
    expect(fx(0).stationTraffic).toBeUndefined();
    expect(fx(2, 0).stationTraffic).toBeUndefined();
  });
  it("加成依等級與車站數，永遠不超過 +4%（疊多個事業再夾限）", () => {
    expect(fx(1).stationTraffic).toBeCloseTo(1.015, 5);
    expect(fx(2).stationTraffic).toBeCloseTo(1.03, 5);
    expect(fx(2, 100, 2).stationTraffic!).toBeLessThan(1.03);
    expect(mergeFx([{ stationTraffic: 1.03 }, { stationTraffic: 1.03 }]).stationTraffic).toBe(1.04);
  });
});
