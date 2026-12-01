import { describe, expect, it } from "vitest";
import { GUILD, guildScore, rankGuild } from "./guild";
import type { GState } from "./ventureKit";

const v = (profits: number[], name?: string): GState =>
  ({ since: 0, assets: {}, prices: {}, xp: {}, hist: profits.map((p, i) => ({ day: i, revenue: p + 100, cost: 100, m: {} })), ...(name ? { name } : {}) }) as unknown as GState;

describe("業界公會", () => {
  it("沒加入、紀錄不足、種類不符都不上榜", () => {
    const g = { name: "甲", foundedTick: 0 };
    expect(guildScore(g, { energy: v([10, 10, 10]) }, "energy")).toBeNull();
    expect(guildScore({ ...g, guild: true }, { energy: v([10, 10]) }, "energy")).toBeNull();
    expect(guildScore({ ...g, guild: true }, { energy: v([10, 10, 10]) }, "ads")).toBeNull();
  });
  it("同種多間取利潤最高的一間，只看近 7 日", () => {
    const g = { name: "甲", foundedTick: 0, guild: true };
    const old = Array(10).fill(1_000_000);
    const sc = guildScore(g, { "energy": v([5, 5, 5]), "energy#2": v([...old, 30, 30, 30, 30, 30, 30, 30], "二廠") }, "energy");
    expect(sc).toEqual({ venture: "二廠", avgProfit: 30 });
  });
  it("排名依利潤、同分依名稱，最多列 top 名", () => {
    const rows = Array.from({ length: 14 }, (_, i) => ({ group: `G${String(i).padStart(2, "0")}`, venture: "x", avgProfit: i % 3 }));
    const r = rankGuild(rows);
    expect(r).toHaveLength(GUILD.top);
    expect(r[0]!.rank).toBe(1);
    expect(r[0]!.avgProfit).toBe(2);
    expect(r.every((e, i) => i === 0 || r[i - 1]!.avgProfit >= e.avgProfit)).toBe(true);
  });
});
