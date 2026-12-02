import { describe, expect, it } from "vitest";
import { FIN, type GState } from "@coidle/shared";
import { BRANCH_W, MAX_BRANCH, cardsInSky, layoutOf, umbrellasOf, snapshotOf, trafficOf, vaultLevel, barsOf, boardsOf, envelopesOf } from "./FinanceStage.sim";

const gs = (branch: number, reserve = FIN.reserveBase): GState => ({
  since: 0,
  assets: { branch },
  prices: { fee: 1 },
  xp: {},
  hist: [
    { day: 1, revenue: 100, cost: 10, m: { cases: 10 } },
    { day: 2, revenue: 200, cost: 10, m: { cases: 20 } },
  ],
  profit: 0,
  deep: { finance: { reserve } },
  last: { day: 2, revenue: 200, cost: 10, m: { cases: 20, demand: 30, util: 0.8 } },
});
const ctx = { day: 20_000, minute: 600, weather: "clear" as const };

describe("金融業場景的純邏輯", () => {
  it("snapshotOf 取出分行數、利用率、準備金水位與正規化走勢", () => {
    const i = snapshotOf(gs(3, FIN.reserveBase * 2), ctx, false);
    expect(i.branches).toBe(3);
    expect(i.util).toBe(0.8);
    expect(i.reserveRatio).toBeCloseTo(2, 6);
    expect(i.trend).toEqual([{ cases: 0.5, rev: 0.5 }, { cases: 1, rev: 1 }]);
    expect(snapshotOf({ ...gs(0), deep: undefined }, ctx, true).reserve).toBe(0); // 熱更新：沒有深度狀態不當掉
  });
  it("layoutOf 最多畫 6 間，超過的算在 extra；位置不重疊也不超出畫面", () => {
    const { slots, extra } = layoutOf({ branches: 9 });
    expect(slots).toHaveLength(MAX_BRANCH);
    expect(extra).toBe(3);
    for (let i = 1; i < slots.length; i++) expect(slots[i]!.x).toBeGreaterThanOrEqual(slots[i - 1]!.x + BRANCH_W);
    expect(slots[slots.length - 1]!.x + BRANCH_W).toBeLessThanOrEqual(360);
  });
  it("trafficOf：沒分行沒排隊；需求超過辦理時排隊變長，有上限", () => {
    expect(trafficOf({ branches: 0, demand: 50, cases: 0, util: 0 }).queue).toBe(0);
    const a = trafficOf({ branches: 2, demand: 10, cases: 10, util: 1 });
    const b = trafficOf({ branches: 2, demand: 60, cases: 10, util: 1 });
    expect(b.queue).toBeGreaterThan(a.queue);
    expect(trafficOf({ branches: 2, demand: 9999, cases: 0, util: 1 }).queue).toBeLessThanOrEqual(12);
  });
  it("集團卡輸入：沒有 card 狀態不當掉；cardsInSky 隨卡友數成長且有上限", () => {
    const i = snapshotOf(gs(1), ctx, false);
    expect(i.holders).toBe(0);
    expect(i.centers).toBe(0);
    expect(i.capped).toBe(false);
    expect(cardsInSky(0)).toBe(0);
    expect(cardsInSky(100)).toBe(1);
    expect(cardsInSky(9000)).toBe(7);
    expect(cardsInSky(999_999)).toBe(14);
  });
  it("保險輸入：沒有 ins 狀態不當掉；保護傘最多 8 把", () => {
    const i = snapshotOf(gs(1), ctx, false);
    expect(i.policies).toBe(0);
    expect(i.advance).toBe(0);
    expect(i.insOpen).toBe(false);
    expect(umbrellasOf(0)).toBe(0);
    expect(umbrellasOf(3)).toBe(3);
    expect(umbrellasOf(30)).toBe(8);
  });
  it("vaultLevel 夾在 0–1", () => {
    expect(vaultLevel(-1)).toBe(0);
    expect(vaultLevel(0.75)).toBeCloseTo(0.5, 6);
    expect(vaultLevel(9)).toBe(1);
  });
});

describe("行情看板（8.1c）", () => {
  it("看板數＝營業所數（最多 6）；休市沒有 K 棒、熱度越高越多根", () => {
    expect(boardsOf(0)).toBe(0);
    expect(boardsOf(9)).toBe(6);
    expect(barsOf(0)).toBe(0);
    expect(barsOf(2)).toBeGreaterThan(barsOf(0.5));
    expect(barsOf(9)).toBeLessThanOrEqual(6);
  });
});

describe("放款信封（8.2）", () => {
  it("每筆有效借款一個、最多 8 個", () => {
    expect(envelopesOf(0)).toBe(0);
    expect(envelopesOf(3)).toBe(3);
    expect(envelopesOf(99)).toBe(8);
  });
});
