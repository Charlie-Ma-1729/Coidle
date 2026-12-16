import { describe, expect, it } from "vitest";
import { DORMANT_DAYS, DORMANT_WARN_DAYS, ESCROW_EXPIRE_DAYS, daysOffline, dormancyOf, escrowExpired } from "./dormancy";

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
