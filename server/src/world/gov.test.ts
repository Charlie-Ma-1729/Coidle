import { describe, expect, it } from "vitest";
import { AUCTION, LICENSE_BY_ID, activeLicenses, bidTiers, openBids, tierSlots } from "@coidle/shared";
import { openDb } from "../db/db";
import { Repo } from "../db/repo";
import { MallService } from "../services/mallService";

describe("特許競拍規則", () => {
  it("依納稅分三組，沒繳稅的是新銳", () => {
    const t = bidTiers(new Map([["a", 500], ["b", 400], ["c", 300], ["d", 0], ["e", 0]]));
    expect([t.get("a"), t.get("b"), t.get("c"), t.get("d")]).toEqual(["large", "medium", "medium", "new"]);
  });
  it("名額不足 3 個時三組輪流", () => {
    expect(tierSlots(LICENSE_BY_ID.tobacco!, 1, 0)).toEqual({ large: 1, medium: 0, new: 0 });
    expect(tierSlots(LICENSE_BY_ID.tobacco!, 1, 2)).toEqual({ large: 0, medium: 0, new: 1 });
  });
  it("得標者都付最低得標價，低於底價的不算", () => {
    const r = openBids([{ bidder: "a", amount: 900 }, { bidder: "b", amount: 700 }, { bidder: "c", amount: 800 }, { bidder: "d", amount: 10 }], 2, 100, 1);
    expect(r).toEqual({ winners: ["a", "c"], price: 800 });
  });
});

describe("特許競拍流程", () => {
  const DAY_MS = 4 * 3_600_000;
  it("出價圈存、開標得標、店裡賣得出去", () => {
    let now = Date.UTC(2026, 11, 26);
    const repo = new Repo(openDb(":memory:"));
    const service = new MallService(repo, () => now);
    const user = repo.createUser("u", "u", "x", now);
    const { mallId } = service.adminCreateTestMall(user, "測試");
    // 走到「這座商場的組別有名額」的某一季第 1 天
    let good;
    for (let i = 0; i < 400 && !good; i++) {
      const v = service.gov.view(mallId);
      good = v.bidding && v.day === 1 ? v.goods.find((g) => g.slots > 0) : undefined;
      if (!good) now += DAY_MS;
    }
    expect(good).toBeTruthy();
    good = good!;
    const before = service.sync(mallId).funds;
    service.gov.bid(mallId, user, good.id, good.reserve * 3);
    expect(service.sync(mallId).funds).toBeLessThan(before);
    now += AUCTION.openDay * DAY_MS;
    service.tickAll();
    const s = service.sync(mallId);
    const held = s.licenses!.find((h) => h.good === good.id)!;
    expect(held.shopId).toBeTruthy();
    expect(activeLicenses(s.licenses, held.shopId!, held.from).length).toBeGreaterThan(0);
    for (let i = 0; i < 20; i++) {
      now += DAY_MS;
      service.tickAll();
    }
    expect(service.sync(mallId).licenses!.find((h) => h.good === good.id)!.earned).toBeGreaterThan(0);
  }, 60_000);
});
