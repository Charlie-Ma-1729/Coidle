import { describe, expect, it } from "vitest";
import { newHotelDeep } from "../../../../shared/src/game/deep/hotelRules";
import { HotelCrowd, buildInput, cellAt, layoutRooms, roomStatus } from "./HotelStage.sim";

const input = (h: ReturnType<typeof newHotelDeep>, day: number, minute: number) => buildInput(h, day, minute, { kind: "clear", temp: 15 }, 5, () => 10_000);

describe("hotel stage sim", () => {
  it("lays out every room exactly once inside the building, same types adjacent", () => {
    const L = layoutRooms({ single: 2, twin: 8, tatami: 6, wayo: 6 });
    expect(L.cells).toHaveLength(22);
    expect(L.floors).toBe(3);
    expect(new Set(L.cells.map((c) => `${c.x},${c.y}`)).size).toBe(22);
    expect(cellAt(L, L.cells[0]!.x + 1, L.cells[0]!.y + 1)).toBe(L.cells[0]);
    expect(layoutRooms({}).cells).toHaveLength(0);
  });

  it("derives room status from the booking pipe: reserved before check-in, occupied after, leaving in the morning", () => {
    const h = newHotelDeep("arima");
    const day = 21000;
    h.pipe.push({ a: day, s: "couple", r: "twin", c: "ota", n: 2, k: 2, p: 14_000, m: "none", d: 0 });
    h.today = { day, occ: 0, adr: 0, revpar: 0, trevpar: 0, rooms: 6, sold: 2, arrivals: 2, cancelled: 0, walked: 0, roomRev: 0, mealRev: 0, feeRev: 0, costs: {}, rating: 3.6, gop: 0 };
    const L = layoutRooms(h.rooms);
    const twin = L.cells.filter((c) => c.type === "twin");
    expect(roomStatus(twin[0]!, input(h, day, 12 * 60))).toBe("reserved");
    expect(roomStatus(twin[0]!, input(h, day, 20 * 60))).toBe("occupied");
    expect(roomStatus(twin[3]!, input(h, day, 20 * 60))).toBe("vacant");
    expect(roomStatus(twin[0]!, { ...input(h, day, 20 * 60), shut: true })).toBe("closed");
  });

  it("crowd is deterministic, stays bounded, and arrivals only appear in the check-in window", () => {
    const h = newHotelDeep("arima");
    const L = layoutRooms(h.rooms);
    const run = (minute: number) => {
      const c = new HotelCrowd(5);
      const inp = { ...input(h, 21000, minute), arrivals: 6, baths: { main: 1, open: 1, priv: 0, sauna: 0, foot: 0 }, steam: 0.8 };
      let seen = false;
      for (let i = 0; i < 600; i++) {
        c.update(0.1, inp, L);
        if (c.agents.some((x) => x.role === "arrive")) seen = true;
      }
      return Object.assign(c, { seen });
    };
    const a = run(16 * 60);
    const b = run(16 * 60);
    expect(JSON.stringify(a.agents)).toBe(JSON.stringify(b.agents));
    expect(a.agents.length).toBeLessThanOrEqual(40);
    expect(a.parts.length).toBeLessThanOrEqual(260);
    expect(a.seen).toBe(true);
    expect(run(3 * 60).seen).toBe(false);
  });
});
