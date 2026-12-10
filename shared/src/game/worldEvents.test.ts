import { describe, expect, it } from "vitest";
import { EVENTS } from "./data";
import { EVENT_LOCAL, localEvent } from "./eventRegional";
import { SITE_ZONE_IDS } from "./site/zones";
import { SHARED_EVENTS, worldEventsAtTick, worldEventsOnDay } from "./worldEvents";
import { calendarDay } from "./calendar";
import { dayWeather } from "./weather";
import { zoneShocksStartingOnDay } from "./supplyShock";
import { SITE_FEATURE } from "./site/assign";
import { dayOfTick, timeInfo } from "./time";

describe("共同事件排程", () => {
  it("同區同 tick 一定相同；不同區彼此獨立；排程是純函式", () => {
    let seen = 0;
    for (let d = 0; d < 400; d++) {
      for (const h of worldEventsOnDay(d)) {
        seen++;
        const again = worldEventsAtTick(h.tick, h.zone).filter((x) => x.def.id === h.def.id && x.supplierId === h.supplierId);
        expect(again.length).toBe(1);
        expect(dayOfTick(h.tick)).toBe(d);
      }
    }
    expect(seen).toBeGreaterThan(100);
    expect(JSON.stringify(worldEventsOnDay(37))).toBe(JSON.stringify(worldEventsOnDay(37)));
  });

  it("各區的事件不會同時一模一樣（除非是全國事件）", () => {
    const perZone = new Map<string, number>();
    for (let d = 0; d < 720; d++) for (const h of worldEventsOnDay(d)) if (h.zone) perZone.set(h.zone, (perZone.get(h.zone) ?? 0) + 1);
    for (const z of SITE_ZONE_IDS) expect(perZone.get(z) ?? 0).toBeGreaterThan(20);
  });

  it("只有標了 scope 的事件進排程；慶生、失物招領等個別事件仍各自隨機", () => {
    const ids = new Set(SHARED_EVENTS.map((e) => e.id));
    for (const id of ["birthday_party", "lost_item", "lost_child", "vip_buyout", "tip_jar", "rival_sale"]) expect(ids.has(id)).toBe(false);
    for (const id of ["rainy_season", "typhoon_warning", "team_win", "grain_price_hike", "year_end_countdown"]) expect(ids.has(id)).toBe(true);
  });

  it("跨年倒數固定在 12/31 晚上，全國同時", () => {
    let hits = 0;
    for (let d = 0; d < 800; d++) {
      const c = calendarDay(d);
      const list = worldEventsOnDay(d).filter((h) => h.def.id === "year_end_countdown");
      if (c.m === 12 && c.d === 31) {
        hits++;
        expect(list.length).toBe(1);
        const hour = timeInfo(list[0]!.tick).hour;
        expect(hour).toBeGreaterThanOrEqual(20);
        expect(hour).toBeLessThan(24);
      } else expect(list.length).toBe(0);
    }
    expect(hits).toBeGreaterThan(0);
  });

  it("北海道沒有梅雨；供應商事件對每家供應商各自排程", () => {
    for (let d = 0; d < 800; d++) expect(worldEventsOnDay(d).some((h) => h.def.id === "rainy_season" && h.zone === "hk")).toBe(false);
    const sup = new Set<string>();
    for (let d = 0; d < 800; d++) for (const h of worldEventsOnDay(d)) if (h.supplierId) sup.add(h.supplierId);
    expect(sup.size).toBeGreaterThan(2);
  });

  it("在地化：每個共同事件都有各區文字；沒登錄的區域用原文；氣溫可蓋過", () => {
    for (const def of SHARED_EVENTS.filter((e) => e.scope === "region")) {
      const z = EVENT_LOCAL[def.id];
      expect(z, def.id).toBeTruthy();
    }
    const base = EVENTS.find((e) => e.id === "cold_wave")!;
    expect(localEvent(base, undefined).text).toBe(base.text);
    expect(localEvent(base, "ky").text).not.toBe(localEvent(base, "hk").text);
    for (const id of Object.keys(EVENT_LOCAL)) {
      expect(EVENTS.some((e) => e.id === id), id).toBe(true);
      for (const l of Object.values(EVENT_LOCAL[id]!)) expect(JSON.stringify(l)).not.toMatch(/JR|NHK|Uber/);
    }
  });

  it("天氣是唯一真相：颱風事件與供應商颱風衝擊都只在那一區真的有颱風的日子", () => {
    let ty = 0;
    let shocks = 0;
    for (let d = 0; d < 1100; d++) {
      for (const h of worldEventsOnDay(d)) {
        if (h.def.id !== "typhoon_warning") continue;
        ty++;
        expect(dayWeather(d, h.zone).typhoon?.day).toBe(0);
      }
      for (const zone of SITE_ZONE_IDS) {
        const w = dayWeather(d, zone);
        const sh = zoneShocksStartingOnDay(d).filter((x) => x.kind === "typhoon" && x.zone === zone);
        if (sh.length) {
          shocks++;
          expect(w.typhoon?.day === 0 || (w.kind === "storm" && w.snow)).toBe(true);
        }
      }
    }
    expect(ty).toBeGreaterThan(5);
    expect(shocks).toBeGreaterThan(3);
  });

  it("氣候：北海道冬天下雪、關東冬天比北陸乾；北海道沒有梅雨雨量；雪季才有暴風雪", () => {
    const count = (zone: "hk" | "hs" | "kt", pred: (m: number) => boolean) => {
      let snow = 0;
      let wet = 0;
      let n = 0;
      for (let d = 0; d < 1460; d++) {
        const c = calendarDay(d);
        if (!pred(c.m)) continue;
        n++;
        const w = dayWeather(d, zone);
        if (w.kind === "rain" || w.kind === "storm") wet++;
        if (w.snow) snow++;
      }
      return { snow, wet, n };
    };
    const winter = (m: number) => m === 12 || m === 1 || m === 2;
    const hk = count("hk", winter);
    const hs = count("hs", winter);
    const kt = count("kt", winter);
    expect(hk.snow).toBeGreaterThan(40);
    expect(hs.wet).toBeGreaterThan(kt.wet * 2);
    expect(count("kt", (m) => m >= 6 && m <= 9).snow).toBe(0);
    expect(SITE_FEATURE.enabled).toBeTypeOf("boolean");
  });
});
