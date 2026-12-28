import { describe, expect, it } from "vitest";
import { dayOfYmd } from "../calendar";
import { salaryFor, salaryPremium } from "./extras";
import { PERK, perkMall, perkPower, perkVenture, type ClubPerks } from "./perks";
import { initWorld, npcShop, table } from "./world";

describe("球隊帶給集團的好處", () => {
  const perks: ClubPerks = { baseball: { until: 10, power: perkPower("baseball", 0, 80), name: "甲" }, soccer: { until: 10, power: perkPower("soccer", 1, 100), name: "乙" } };
  it("隨人氣成長、有上限、過期就沒有", () => {
    expect(perkPower("soccer", 4, 80)).toBeLessThan(perkPower("soccer", 1, 80));
    expect(perkMall(perks, 10, true)).toBe(PERK.mallCap);
    expect(perkVenture(perks, 10, "hotel", false)).toBe(PERK.ventureCap);
    expect(perkVenture(perks, 10, "finance", false)).toBe(0);
    expect(perkMall(perks, 11, true)).toBe(0);
  });
  it("強隊的選手比較貴；NPC 球隊每月會上市場補強", () => {
    const hot = { sport: "baseball" as const, tier: 0, owner: { mall: 1, vkey: "baseball" }, fame: 90, titles: [] };
    expect(salaryPremium(hot)).toBeGreaterThan(1.4);
    expect(salaryFor(hot, 70)).toBeGreaterThan(salaryFor({ sport: "baseball", tier: 0 }, 70));
    const w = initWorld(3, dayOfYmd(2027, 3, 1));
    const star = { ...table(w, "baseball", 0)[0]!.roster[0]!, id: 999_999, ovr: 95, pos: "投" };
    w.free.push(star);
    for (let i = 0; i < 30 && w.free.some((p) => p.id === star.id); i++) {
      w.day += 1;
      npcShop(w);
    }
    expect(w.clubs.some((c) => c.roster.some((p) => p.id === star.id))).toBe(true);
  });
});
