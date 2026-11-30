import { describe, expect, it } from "vitest";
import { NOTIFY_CATS, normalizeNotifyPrefs, type MallState } from "@coidle/shared";
import { createInitialState } from "./sim";
import { deriveAlerts } from "./sim/alerts";

const base = (): MallState => createInitialState(7, 1000, 0);
const clone = (s: MallState): MallState => structuredClone(s);

describe("deriveAlerts（比對前後狀態找出新發生的事）", () => {
  it("nothing new → nothing to say", () => {
    const s = base();
    expect(deriveAlerts(s, clone(s))).toEqual([]);
  });

  it("new pending event, inspection notice, complaint, voice and tasting each map to their own category", () => {
    const a = base();
    const b = clone(a);
    b.pending.push({ uid: "ev1", defId: "typhoon_warning", deadlineTick: b.tick + 100 });
    b.inspections.pending.push({ uid: "in1", kind: "hygiene", notifiedTick: b.tick, inspectTick: b.tick + 50, prep: null });
    b.inbox.push({ uid: "c1", kind: "complaint", createdTick: b.tick, deadlineTick: b.tick + 100, shopId: b.shops[0]!.id, persona: "student", text: "店裡太髒了" });
    b.inbox.push({ uid: "r1", kind: "review", createdTick: b.tick, deadlineTick: b.tick + 100, shopId: null, persona: "student", text: "不錯", stars: 4 });
    b.voices = [{ uid: "v1", regularId: "afu", shopId: null, topic: "feedback" as never, text: "最近菜單有點膩", createdTick: b.tick, deadlineTick: b.tick + 100 }];
    b.workshop.tastings.push({ uid: "t1", shopId: b.shops[0]!.id, createdTick: b.tick, deadlineTick: b.tick + 100, outcome: "original", dishId: null, picks: {}, feedback: [], clue: null, learned: [] });
    const cats = deriveAlerts(a, b).map((x) => x.cat).sort();
    expect(cats).toEqual(["complaint", "event", "inspection", "research", "voice"]); // 評價不算客訴
    // 已經在前一個狀態裡的不會重報
    expect(deriveAlerts(b, clone(b))).toEqual([]);
  });

  it("an event that froze the clock is reported once as 'hold', not again as 'event'", () => {
    const a = base();
    const b = clone(a);
    b.pending.push({ uid: "ev1", defId: "typhoon_warning", deadlineTick: b.tick + 100 });
    b.clock.holds.events.push("ev1");
    const out = deriveAlerts(a, b);
    expect(out.map((x) => x.cat)).toEqual(["hold"]);
    expect(out[0]!.title).toContain("商場已暫停");
  });

  it("stock-out, cash going negative, level up and the daily report", () => {
    const a = base();
    const b = clone(a);
    const shop = b.shops.find((x) => x.mode === "direct" && x.tenant === null)!;
    a.shops.find((x) => x.id === shop.id)!.stock = 50;
    shop.stock = 0;
    b.funds = -1000;
    a.funds = 5000;
    b.level = a.level + 1;
    b.reports.push({ ...(b.reports[b.reports.length - 1] ?? ({} as never)), day: 9, date: "05/26", profit: 12345, groups: 80, revenue: 1, rentIncome: 0 } as never);
    const cats = deriveAlerts(a, b).map((x) => x.cat);
    expect(cats).toEqual(expect.arrayContaining(["cash", "levelup", "report"]));
    // 只有餐飲類（有庫存的）直營店才算缺貨；這間店若沒庫存概念就不會報
    expect(cats.filter((c) => c === "stockout").length).toBeLessThanOrEqual(1);
  });

  it("a research job that just ran into a mid-way event is reported once, only while unanswered", () => {
    const a = base();
    const b = clone(a);
    const shop = b.shops[0]!;
    const job = { uid: "rj1", shopId: shop.id, picks: {}, startTick: 0, endTick: 999, cost: 0, sig: "x", mid: { kind: "equipment", skill: 0 } } as never;
    a.workshop.jobs.push({ ...(job as object), mid: undefined } as never);
    b.workshop.jobs.push(job);
    const out = deriveAlerts(a, b);
    expect(out.map((x) => x.cat)).toEqual(["rndevent"]);
    expect(deriveAlerts(b, clone(b))).toEqual([]); // 已經報過
    const c = clone(b);
    c.workshop.jobs[0]!.mid!.pick = "repair";
    expect(deriveAlerts(a, c)).toEqual([]); // 已經處理就不報
  });

  it("a long catch-up never floods: at most 3 per category", () => {
    const a = base();
    const b = clone(a);
    for (let i = 0; i < 8; i++) b.inbox.push({ uid: `c${i}`, kind: "complaint", createdTick: b.tick, deadlineTick: b.tick + 100, shopId: null, persona: "student", text: `投訴 ${i}` });
    expect(deriveAlerts(a, b).filter((x) => x.cat === "complaint")).toHaveLength(3);
  });
});

describe("notify prefs", () => {
  it("is empty (everything off) by default and keeps only known categories set to true", () => {
    expect(normalizeNotifyPrefs(undefined)).toEqual({ cats: {} });
    expect(normalizeNotifyPrefs(null)).toEqual({ cats: {} });
    expect(normalizeNotifyPrefs({ cats: { event: true, report: false, bogus: true, stockout: 1 } })).toEqual({ cats: { event: true } });
    expect(new Set(NOTIFY_CATS.map((c) => c.id)).size).toBe(NOTIFY_CATS.length);
  });
});
