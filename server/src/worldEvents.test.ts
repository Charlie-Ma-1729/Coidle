import { describe, expect, it } from "vitest";
import { STATIONS, ZONE_OF_PREF, SUPPLIERS, TICKS_PER_DAY, chosenSupplier, worldEventsOnDay, type MallState } from "@coidle/shared";
import { createInitialState } from "./sim";
import { createRng } from "./sim/rng";
import { spawnWorldEvents, maybeSpawnEvent } from "./sim/events";
import { timeInfo } from "./sim/time";
const timeInfoAt = (t: number) => timeInfo(t);

// 共同事件：同區／同供應商的商場在同一個 tick 一起遇到；個別事件不進排程
const stationIn = (zone: string) => STATIONS.find((s) => ZONE_OF_PREF[s.pref] === zone)!.id;
function mall(seed: number, zone: string): MallState {
  const s = createInitialState(seed, 0);
  s.site = { station: stationIn(zone) } as MallState["site"];
  s.flags.noWorldShocks = true;
  return s;
}
function firstHit(pred: (h: ReturnType<typeof worldEventsOnDay>[number]) => boolean) {
  for (let d = 5; d < 800; d++) {
    const h = worldEventsOnDay(d).find(pred);
    if (h) return h;
  }
  throw new Error("no hit");
}

describe("共同事件（伺服器）", () => {
  it("同區的兩座商場同一個 tick 一起遇到；別區的商場不會", () => {
    const h = firstHit((x) => x.zone === "ks" && x.def.id === "team_win" && !x.def.needsZone);
    const a = mall(1, "ks");
    const b = mall(2, "ks");
    const c = mall(3, "hk");
    for (const s of [a, b, c]) {
      s.tick = h.tick;
      spawnWorldEvents(s, h.tick, timeInfoAt(h.tick), createRng(h.tick));
    }
    expect(a.today.events).toContain("主場球隊逆轉勝");
    expect(b.today.events).toContain("主場球隊逆轉勝");
    expect(c.today.events).not.toContain("主場球隊逆轉勝");
    expect(a.log.some((l) => l.text.includes("甲子園"))).toBe(true);
  });

  it("供應商事件：只有主力是那一家的商場會遇到", () => {
    const h = firstHit((x) => x.def.id === "grain_price_hike");
    const mine = mall(1, "kt");
    const other = mall(2, "kt");
    const target = SUPPLIERS.find((x) => x.id === h.supplierId)!;
    const rival = SUPPLIERS.find((x) => x.family === "grain" && x.id !== target.id)!;
    for (const [s, id] of [[mine, target.id], [other, rival.id]] as const) {
      s.supply.choice.grain = id;
      s.tick = h.tick;
      // 要有麵粉用量才會符合 needsFamily：直接檢查主力是否正確
      expect(chosenSupplier(s, "grain")?.def.id).toBe(id);
    }
    const rng = createRng(1);
    const tm = timeInfoAt(h.tick);
    mine.shops.forEach((sh) => (sh.category = "ramen"));
    other.shops.forEach((sh) => (sh.category = "ramen"));
    const got = (s: MallState) => spawnWorldEvents(s, h.tick, tm, rng)?.def.id === "grain_price_hike";
    expect(got(other)).toBe(false);
    expect(got(mine)).toBe(true);
  });

  it("個別隨機事件池不含共同事件", () => {
    const s = mall(7, "kt");
    const seen = new Set<string>();
    for (let t = 0; t < 4000; t++) {
      s.tick = t * 7;
      s.cooldowns = {};
      const r = maybeSpawnEvent(s, timeInfoAt(s.tick), createRng(t + 1));
      if (r) seen.add(r.def.id);
    }
    for (const id of seen) expect(["rainy_season", "typhoon_warning", "team_win", "year_end_countdown", "grain_price_hike"].includes(id)).toBe(false);
    expect(TICKS_PER_DAY).toBe(288);
  });
});
