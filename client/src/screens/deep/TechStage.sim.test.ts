import { describe, expect, it } from "vitest";
import type { GState } from "@coidle/shared";
import { MAX_FC, W, layoutOf, snapshotOf, trafficOf } from "./TechStage.sim";

const ctx = { day: 20000, minute: 600, weather: "clear" as const };
const mk = (assets: Record<string, number>, tech: Record<string, unknown> = {}): GState => ({ since: 0, assets, prices: {}, xp: {}, hist: [], profit: 0, deep: { tech } }) as unknown as GState;

describe("科技場景：排版與輸入", () => {
  it("排版寬度不超過畫面寬、超過上限的用 extra 表示", () => {
    const lay = layoutOf({ fc: 9, lockers: 9, hubs: 6 });
    expect(lay.width).toBeLessThanOrEqual(W);
    expect(lay.extra.fc).toBe(9 - MAX_FC);
    expect(layoutOf({ fc: 0, lockers: 0, hubs: 0 }).slots).toHaveLength(0);
  });
  it("負荷與塞住：需求超過出貨量才算 late；沒有物流中心不會除以零", () => {
    expect(snapshotOf(mk({}), ctx, false).load).toBe(0);
    const a = snapshotOf(mk({ fc: 1 }, { orders: 500, demand: 700 }), ctx, true);
    expect(a.late).toBe(true);
    expect(a.event).toBe(true);
    expect(snapshotOf(mk({ fc: 1 }, { orders: 300, demand: 300 }), ctx, false).late).toBe(false);
  });
  it("貨車與行人數量有上限", () => {
    const t = trafficOf({ fc: 9, lockers: 9, hubs: 6, rep: 100, load: 1.2 });
    expect(t.vans).toBeLessThanOrEqual(3);
    expect(t.people).toBeLessThanOrEqual(12);
    expect(trafficOf({ fc: 0, lockers: 0, hubs: 0, rep: 50, load: 0 }).vans).toBe(0);
  });
});
