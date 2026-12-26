import { calendarFor, mallTime, stationById, taiwanCorporateTax, taiwanHoliday, TICKS_PER_DAY, dayOfTick } from "@coidle/shared";
import { describe, expect, it } from "vitest";

const dayOf = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;

describe("台灣商場的假日與稅", () => {
  it("春節、國慶與週末假日的補假", () => {
    expect(taiwanHoliday(dayOf("2027-02-06"))).toBe("春節");
    expect(taiwanHoliday(dayOf("2027-02-04"))).toBe("小年夜");
    expect(taiwanHoliday(dayOf("2027-10-10"))).toBe("國慶日"); // 週日
    expect(taiwanHoliday(dayOf("2027-10-11"))).toBe("補假");
    expect(taiwanHoliday(dayOf("2027-05-05"))).toBeNull(); // 日本的兒童節台灣不放
    expect(calendarFor(dayOf("2027-02-06"), true).traffic.family).toBeGreaterThan(1);
    expect(stationById("taipei")?.pref).toBe("taiwan");
  });
  it("遊戲時間照商場所在地", () => {
    const tick = (dayOf("2027-05-05") + 0.5) * TICKS_PER_DAY;
    expect(dayOfTick(tick)).toBe(dayOf("2027-05-05"));
    expect(mallTime({ station: "tokyo" }, tick).offDay).toBe(true);
    expect(mallTime({ station: "taipei" }, tick).offDay).toBe(false);
  });
  it("營所稅：12 萬台幣以下免稅，之上 20%（含緩衝）", () => {
    expect(taiwanCorporateTax(120_000 * 4.8)).toBe(0);
    expect(taiwanCorporateTax(130_000 * 4.8)).toBe(Math.round(10_000 * 4.8 / 2));
    expect(taiwanCorporateTax(100_000_000)).toBe(20_000_000);
  });
});
