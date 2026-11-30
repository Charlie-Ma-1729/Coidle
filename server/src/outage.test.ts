import { describe, expect, it } from "vitest";
import { EVENT_BY_ID, TECH_BY_ID, techFx } from "@coidle/shared";
import { createInitialState } from "./sim";
import { spawnEvent } from "./sim/events";
import { createRng } from "./sim/rng";

// 停電：沒有儲能電池就全部店停業 1 遊戲小時＋庫存 −3%；研發「儲能電池」後店面照常營業、庫存不損失。

const outage = EVENT_BY_ID.power_outage!;

function setup(done: string[]) {
  const s = createInitialState(11, 0, 0);
  s.tick = 500;
  s.tech.done = done;
  for (const shop of s.shops) shop.stock = 1000;
  return s;
}

describe("power outage", () => {
  it("closes every shop for an hour and spoils some stock without backup power", () => {
    const s = setup([]);
    expect(s.shops.length).toBeGreaterThan(0);
    spawnEvent(s, outage, createRng(1));
    for (const shop of s.shops) {
      expect(shop.closedUntilTick).toBe(s.tick + 12);
      expect(shop.stock).toBeLessThan(1000);
    }
  });

  it("keeps shops open and stock intact with the storage-battery tech", () => {
    expect(techFx(["t_storage"]).outageShield).toBe(true);
    expect(TECH_BY_ID.t_storage!.effectText).toContain("停電");
    const s = setup(["t_storage"]);
    spawnEvent(s, outage, createRng(1));
    for (const shop of s.shops) {
      expect(shop.closedUntilTick).toBeLessThanOrEqual(s.tick);
      expect(shop.stock).toBe(1000);
    }
    expect(s.log.some((l) => l.text.includes("儲能電池"))).toBe(true);
    expect(s.today.events).toContain("停電"); // 事件還是發生了，只是沒有損失
  });
});
