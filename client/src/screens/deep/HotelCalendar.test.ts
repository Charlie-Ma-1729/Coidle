import { describe, expect, it } from "vitest";
import { newHotelDeep } from "../../../../shared/src/game/deep/hotelRules";
import { buildCalendar } from "./HotelCalendar";

describe("hotel 14-day calendar", () => {
  const from = Math.floor(Date.UTC(2027, 4, 1) / 86_400_000);
  it("lists a row of cells per built room type for 14 days, priced against the reference", () => {
    const h = newHotelDeep("arima");
    const cal = buildCalendar(h, from);
    expect(cal).toHaveLength(14);
    expect(cal[0]!.cells.map((c) => c.room).sort()).toEqual(["single", "twin"]);
    expect(cal[0]!.cells.every((c) => c.ref > 0 && c.price > 0)).toBe(true);
  });
  it("counts booked rooms including multi-night stays and flags overpricing", () => {
    const h = newHotelDeep("arima");
    h.pipe.push({ a: from, s: "couple", r: "twin", c: "ota", n: 2, k: 2, p: 14_000, m: "none", d: 0 });
    h.rate = { mode: "season", mult: { twin: 1.4 } };
    const cal = buildCalendar(h, from);
    const twin = (i: number) => cal[i]!.cells.find((c) => c.room === "twin")!;
    expect(twin(0).booked).toBe(2);
    expect(twin(1).booked).toBe(2);
    expect(twin(2).booked).toBe(0);
    expect(twin(0).advice).toBe("pricey");
  });
});
