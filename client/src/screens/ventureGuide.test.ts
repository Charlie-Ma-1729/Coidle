import { describe, expect, it } from "vitest";
import type { GState } from "@coidle/shared";
import { nextOf } from "./ventureGuide";

const venture = (assets: Record<string, number>, orders: { slot: string; due: number }[] = [], deep?: Record<string, unknown>, extra: Record<string, unknown> = {}): GState =>
  ({ assets, prices: {}, profit: 0, orders: orders.map((o) => ({ ...o, n: 1, label: "x", paid: 0 })), ...(deep ? { deep } : {}), ...extra }) as unknown as GState;

describe("事業的下一步：下單中的東西不再叫玩家蓋", () => {
  it("第一步施工中就換下一個能做的步驟", () => {
    expect(nextOf("tech", venture({}, [{ slot: "a:fc", due: 160 }]), "map", 100).text).toBe("裝取貨置物櫃");
  });
  it("全部都在施工中就顯示最近的剩餘天數", () => {
    const v = venture({}, [{ slot: "a:branch", due: 190 }, { slot: "a:center", due: 160 }]);
    expect(nextOf("finance", v, "map", 100).text).toBe("分行施工中，剩 90 天");
  });
  it("派遣招募中不再叫玩家招募", () => {
    expect(nextOf("staffing", venture({}, [{ slot: "w:workers", due: 114 }]), "map", 100).text).toBe("開第一個補習班級");
  });
  it("貨車交車中：不叫玩家接單", () => {
    expect(nextOf("logistics", venture({}, [{ slot: "fleet:trucks", due: 114 }]), "map", 100).text).toBe("蓋冷藏倉接低溫貨");
  });
  it("私鐵看工程佇列", () => {
    const v = venture({}, [], { rail: { queue: [{ asset: "tracks", due: 460 }] } });
    expect(nextOf("rail", v, "map", 100).text).toBe("蓋兩座車站");
  });
  it("外食品牌研發中：等研發，不叫玩家開分店", () => {
    const v = venture({ plant: 1, shelf: 1, lab: 1 }, [], { food: { rnd: [{ done: 130 }] } });
    expect(nextOf("food", v, "map", 100).text).toBe("自有品牌研發中，剩 30 天");
  });
});
