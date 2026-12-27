import "../../shared/src/game/testDurations";
import { describe, expect, it } from "vitest";
import { GROUP_MIN_REVENUE, STARTER_QUESTS, TENDER, TENDER_KINDS, TENDER_TYPES, dayOfTick, openOn, type GState, type MallState, type Tender } from "@coidle/shared";
import { advanceTo, applyCommand, createInitialState, type Command } from "./sim";

// 後來加的事業（私鐵、不動產、藝人、藥妝・醫療、科技）也有政府標案：公告、投標、保證金、開標、履約都走同一套。
const START = (Date.UTC(2027, 3, 1) - 9 * 3_600_000) / 300_000;
const DAY = 288;
const apply = (s: MallState, c: Command): MallState => {
  const r = applyCommand(s, c);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const vOf = (s: MallState, key: string): GState => (s.ventures as Record<string, GState>)[key]!;

describe("新事業的政府標案", () => {
  it("每個新事業都有標案類型（科技 5 種、其餘 3 種）、每種大小都有、近畿與地方都會公告", () => {
    for (const kind of ["rail", "estate", "talent", "pharma", "tech", "food"]) {
      expect(TENDER_KINDS).toContain(kind);
      const types = TENDER_TYPES.filter((x) => x.kind === kind);
      expect([...new Set(types.map((x) => x.size))].sort()).toEqual(["L", "M", "S"]);
      expect(types.length).toBe(kind === "tech" ? 5 : 3);
      let near = 0;
      let regional = 0;
      for (let d = 20000; d < 20200; d++) for (const t of openOn(d, kind)) (/-r\d+$/.test(t.id) ? regional++ : near++);
      expect(near, kind).toBeGreaterThan(0);
      expect(regional, kind).toBeGreaterThan(0);
    }
  });
  it("科技事業：開起來、跑幾天有營收，就能投標；保證金從事業現金出、商場現金不動", () => {
    let s = createInitialState(7, START, 0);
    for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
    s.level = 9;
    s.funds = 100_000_000_000;
    s.totalRevenue = GROUP_MIN_REVENUE + 1;
    s = apply(s, { type: "foundGroup", name: "測試集團" });
    s = apply(s, { type: "foundVenture", kind: "tech" });
    s = apply(s, { type: "groupTransfer", from: "mall", to: "tech", amount: 30_000_000_000 });
    s = apply(s, { type: "ventureAct", kind: "tech", action: "build", args: { asset: "fc", n: 3 } });
    s = apply(s, { type: "ventureAct", kind: "tech", action: "build", args: { asset: "hub", n: 1 } });
    s = advanceTo(structuredClone(s), s.tick + 20 * DAY);
    let pick: Tender | undefined;
    for (let i = 0; i < 40 && !pick; i++) {
      const v = vOf(s, "tech");
      const avg = v.hist.slice(-7).reduce((a, r) => a + r.revenue, 0) / Math.max(1, Math.min(7, v.hist.length));
      pick = openOn(dayOfTick(s.tick), "tech").find((t) => t.minGrade === "D" && Math.ceil(t.budget * 0.9) <= avg * TENDER.capShare && !v.tn?.bids[t.id]);
      if (!pick) s = advanceTo(structuredClone(s), s.tick + DAY);
    }
    expect(pick, "找不到能投的科技標案").toBeTruthy();
    const funds = s.funds;
    const cash = vOf(s, "tech").cash!;
    s = apply(s, { type: "tenderBid", kind: "tech", tenderId: pick!.id, price: Math.ceil(pick!.budget * 0.9) });
    expect(vOf(s, "tech").cash!).toBeLessThan(cash);
    expect(s.funds).toBe(funds);
    // 跑到開標後，帳上不再有這份投標
    s = advanceTo(structuredClone(s), s.tick + (pick!.closes - dayOfTick(s.tick) + 2) * DAY);
    expect(vOf(s, "tech").tn!.bids[pick!.id]).toBeUndefined();
    expect(vOf(s, "tech").tn!.recent[0]?.tenderId).toBe(pick!.id);
  });
});
