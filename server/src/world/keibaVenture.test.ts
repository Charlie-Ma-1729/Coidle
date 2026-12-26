import { describe, expect, it } from "vitest";
import { KEIBA_SPEC, isHostDay, prefQuota, prefVenueCap, racesOn, venueNameError } from "@coidle/shared";

describe("競馬事業", () => {
  it("府縣上限與賽日照定案", () => {
    expect([prefVenueCap("北海道"), prefVenueCap("埼玉県")]).toEqual([6, 2]);
    expect([prefQuota("北海道"), prefQuota("奈良県"), prefQuota("兵庫県")]).toEqual([258, 63, 174]);
    let n = 0;
    for (let d = 7000; d < 7000 + 365; d++) if (isHostDay(63, d)) n++;
    expect(n).toBeGreaterThanOrEqual(61);
    expect(n).toBeLessThanOrEqual(65);
  });
  it("不能用現實的競馬場名", () => {
    expect(venueNameError("中山")).toBeTruthy();
    expect(venueNameError("大井競馬場")).toBeTruthy();
    expect(venueNameError("葦原")).toBeNull();
  });
  it("玩家的場在開催日排進賽程", () => {
    const venue = { id: "p1", name: "葦原競馬場", pref: "埼玉県", kind: "local" as const, lap: 1400, straight: 310, turn: "left" as const, hostDays: 78 };
    const days = Array.from({ length: 30 }, (_, i) => 7000 + i);
    for (const d of days) expect(racesOn(d, [venue]).some((r) => r.venue.id === "p1")).toBe(isHostDay(78, d));
  });
  it("沒選用地就沒有開催收入", () => {
    const v = { assets: { course: 1, stand: 2 }, prices: {} } as never;
    expect(KEIBA_SPEC.day(v, { day: 7000, shops: 0, level: 7, groups: 0 }).revenue).toBe(0);
  });
});
