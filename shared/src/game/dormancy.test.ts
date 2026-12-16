import { describe, expect, it } from "vitest";
import { PROXY, TAKEOVER, proxyOf, takeoverRoom, DORMANT_DAYS, DORMANT_WARN_DAYS, ESCROW_EXPIRE_DAYS, daysOffline, dormancyOf, escrowExpired } from "./dormancy";

const DAY = 86_400_000;
const NOW = 1_000 * DAY;

describe("長期未上線", () => {
  it("邊界：6／7／9／10 天", () => {
    const at = (d: number) => dormancyOf(NOW - d * DAY, NOW);
    expect(at(0)).toBe("active");
    expect(at(DORMANT_WARN_DAYS - 1)).toBe("active");
    expect(at(DORMANT_WARN_DAYS)).toBe("warned");
    expect(at(DORMANT_DAYS - 1)).toBe("warned");
    expect(at(DORMANT_DAYS)).toBe("dormant");
    expect(at(400)).toBe("dormant");
  });
  it("沒有上線紀錄（0）視為活躍，不會一上線就把舊帳號全判休眠", () => {
    expect(daysOffline(0, NOW)).toBe(0);
    expect(dormancyOf(0, NOW)).toBe("active");
  });
  it("託管 180 天逾期", () => {
    expect(escrowExpired(NOW - (ESCROW_EXPIRE_DAYS * DAY - 1), NOW)).toBe(false);
    expect(escrowExpired(NOW - ESCROW_EXPIRE_DAYS * DAY, NOW)).toBe(true);
  });
});

describe("休眠股承接額度", () => {
  it("持股要 ≥ 5%；每日 10%、累計 50%、不超過現有持股", () => {
    expect(takeoverRoom(400, 0, 0, 10_000).eligible).toBe(false); // 4%
    expect(takeoverRoom(500, 0, 0, 10_000)).toMatchObject({ eligible: true, room: 50 }); // 每日 10%
    expect(takeoverRoom(2500, 0, 200, 10_000).room).toBe(50); // 今天這位買過 200
    expect(takeoverRoom(1300, 1200, 0, 10_000).room).toBe(50); // 已累計 1200，上限 1250
    expect(takeoverRoom(1250, 1250, 0, 10_000).room).toBe(0);
    expect(TAKEOVER.totalPct).toBe(50);
  });
});

describe("掌權者休眠的代行者", () => {
  const T = 1_000 * DAY;
  const h = (userId: number, shares: number, daysAgo: number) => ({ userId, shares, lastSeenAt: T - daysAgo * DAY });
  it("掌權者活躍＝沒有代行者", () => {
    expect(proxyOf(1, [h(1, 6000, 1), h(2, 4000, 0)], 10_000, T)).toBeNull();
  });
  it("掌權者休眠：活躍持股最多者代行（本人 ≥ 5%、活躍合計 ≥ 20%）", () => {
    expect(proxyOf(1, [h(1, 6000, 30), h(2, 3000, 0), h(3, 1000, 2)], 10_000, T)).toBe(2);
    expect(proxyOf(1, [h(1, 8000, 30), h(2, 1000, 0), h(3, 1000, 20)], 10_000, T)).toBeNull(); // 活躍合計只有 10%
    expect(proxyOf(1, [h(1, 7700, 30), h(2, 300, 0), h(3, 2000, 15)], 10_000, T)).toBeNull(); // 活躍者只有 3% < 5%
    expect(PROXY.minPct).toBe(5);
  });
});
