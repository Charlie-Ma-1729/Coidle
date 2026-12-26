import { describe, expect, it } from "vitest";
import { metersAt, standingsAt, timeline, type RaceView } from "@coidle/shared";
import { programAt } from "./director";
import { liveFrame } from "./venueRace";

const runners = Array.from({ length: 8 }, (_, i) => ({ no: i + 1, waku: i + 1, coat: i % 6 }));
const rated = runners.map((r) => ({ no: r.no, ability: 0.4 + r.no / 40, style: "senko" as const }));
const view = { race: { id: "x", postMs: 1_000_000, distance: 1200 }, runners } as unknown as RaceView;
const tl = timeline(rated as never, 1200, "dirt", 1, 7);
const at = (s: number) => liveFrame(view, tl, 1_000_000 + s * 1000);

describe("自家場地的比賽畫面", () => {
  it("名次和落後距離跟轉播用的是同一套算法", () => {
    for (const s of [1, 10, 35, 60, tl.duration]) {
      const f = at(s);
      const order = standingsAt(tl, programAt(s, tl).raceT);
      expect(f.horses.map((h) => h.no)).toEqual(order);
      expect(f.screen!.map((h) => h.no)).toEqual(order);
      for (const h of f.horses) expect(f.lead - h.gap).toBeCloseTo(metersAt(tl, h.no, s));
    }
  });

  it("發走前跑道上沒有比賽：パドック時空著、返し馬、閘門；締切前不帶名次", () => {
    expect(at(-600).mode).toBe("empty");
    expect(at(-600).screen).toBeNull();
    expect(at(-120).mode).toBe("parade");
    expect(at(-30).mode).toBe("gate");
    expect(liveFrame(view, null, 1_000_000 - 30_000).screen).toBeNull();
  });

  it("衝線後跑道清空，大螢幕跟著重播與確定", () => {
    const f = at(tl.duration + 20);
    expect(f.mode).toBe("empty");
    expect(f.screen!.map((h) => h.no)).toEqual(standingsAt(tl, programAt(tl.duration + 20, tl).raceT));
  });
});
