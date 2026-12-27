import { describe, expect, it } from "vitest";
import roster from "../talent/roster.data.json";
import { dayOfYmd } from "../calendar";
import { castFit, castingOf, profileOf, retireDayOf } from "./talentProfile";

const EPOCH = dayOfYmd(2027, 4, 1);

describe("藝人個人資料與徵選條件", () => {
  it("名冊每個人都有資料，性別不和人設的他／她打架，年齡落在年齡層", () => {
    for (const t of roster.talents) {
      const p = profileOf(t.id)!;
      expect(p, t.id).toBeDefined();
      const she = t.persona.includes("她");
      const he = /(?<!其)他/.test(t.persona);
      if (she !== he) expect(p.gender, t.id).toBe(she ? "f" : "m");
      expect(Math.floor(p.age / 10) * 10, t.id).toBe(Number.parseInt(t.ageBand));
      // 生日過了長一歲；引退日在起點之後至少兩年
      expect(profileOf(t.id, EPOCH + 366)!.age).toBe(p.age + 1);
      expect(retireDayOf(t.id), t.id).toBeGreaterThan(EPOCH + 720);
    }
  });
  it("同月同角色條件固定；性別不符擋下，少年聲可反串男角", () => {
    expect(castingOf("anime", "voice", 3)).toEqual(castingOf("anime", "voice", 29));
    const c = { gender: "m" as const, ageMin: 15, ageMax: 30, personality: "開朗" as const, voice: "低沉" as const };
    const p = { birthday: { m: 1, d: 1 }, gender: "f" as const, age: 20, height: 160, voice: "清亮" as const, personality: "開朗" as const };
    expect(castFit(p, c).blocked).toBeDefined();
    expect(castFit({ ...p, voice: "少年聲" }, c).blocked).toBeUndefined();
    expect(castFit({ ...p, gender: "m", voice: "低沉" }, c).odds).toBeGreaterThan(castFit({ ...p, gender: "m", age: 45 }, c).odds);
  });
});
