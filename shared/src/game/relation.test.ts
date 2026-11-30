import { describe, expect, it } from "vitest";
import { RELATION_DAY_CAP, groupScale, relationAcceptMod, relationLabel, relationValue, scaleRelation, type RelationEvent } from "./relation";

const DAY = 86_400_000;
const NOW = 100 * DAY + DAY / 2;

describe("集團關係值", () => {
  it("沒有往來是 50，普通", () => {
    expect(relationValue([], NOW)).toBe(50);
    expect(relationLabel(50)).toBe("普通");
    expect(relationAcceptMod(50)).toBe(0);
  });

  it("聯名生效加分（單日上限 +3），搶客扣分", () => {
    expect(relationValue([{ kind: "alliance", ts: NOW }], NOW)).toBe(53);
    expect(relationValue([{ kind: "attack", ts: NOW }], NOW)).toBe(42);
  });

  it("同一天的小額貿易有上限，刷不出高關係", () => {
    const ev: RelationEvent[] = Array.from({ length: 200 }, () => ({ kind: "trade", ts: NOW }));
    expect(relationValue(ev, NOW)).toBe(50 + RELATION_DAY_CAP.up);
  });

  it("單日扣分也有上限", () => {
    const ev: RelationEvent[] = Array.from({ length: 20 }, () => ({ kind: "attack", ts: NOW }));
    expect(relationValue(ev, NOW)).toBe(50 + RELATION_DAY_CAP.down);
  });

  it("隨時間衰減回 50：10 天後剩一半", () => {
    const v = relationValue([{ kind: "alliance", ts: NOW - 10 * DAY }], NOW);
    expect(v).toBeGreaterThan(51.4);
    expect(v).toBeLessThan(51.6);
    expect(relationValue([{ kind: "alliance", ts: NOW - 200 * DAY }], NOW)).toBeCloseTo(50, 0);
  });

  it("持續往來能累積到友好，上下限 0–100", () => {
    const ev: RelationEvent[] = [];
    for (let i = 0; i < 40; i++) ev.push({ kind: "joint", ts: NOW - i * DAY }, { kind: "alliance", ts: NOW - i * DAY });
    const v = relationValue(ev, NOW);
    expect(v).toBeGreaterThanOrEqual(70);
    expect(v).toBeLessThanOrEqual(100);
    const bad: RelationEvent[] = Array.from({ length: 60 }, (_, i) => ({ kind: "attack", ts: NOW - i * DAY }));
    expect(relationValue(bad, NOW)).toBeGreaterThanOrEqual(0);
  });

  it("未來的事件不算", () => {
    expect(relationValue([{ kind: "alliance", ts: NOW + DAY }], NOW)).toBe(50);
  });

  it("標籤與接受率修正", () => {
    expect(relationLabel(75)).toBe("友好");
    expect(relationLabel(60)).toBe("良好");
    expect(relationLabel(40)).toBe("冷淡");
    expect(relationLabel(20)).toBe("交惡");
    expect(relationAcceptMod(70)).toBeCloseTo(0.1);
    expect(relationAcceptMod(100)).toBeCloseTo(0.1);
    expect(relationAcceptMod(30)).toBeCloseTo(-0.1);
    expect(relationAcceptMod(60)).toBeCloseTo(0.05);
  });

  it("集團繼承打 8 折，之後慢慢回到 1.0", () => {
    expect(groupScale(0)).toBeCloseTo(0.8);
    expect(groupScale(5 * DAY)).toBeCloseTo(0.9);
    expect(groupScale(30 * DAY)).toBe(1);
    expect(scaleRelation(70, 0.8)).toBe(66);
    expect(scaleRelation(30, 0.8)).toBe(34);
  });
});
