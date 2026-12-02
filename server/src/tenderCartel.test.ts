import { describe, expect, it } from "vitest";
import { GROUP_MIN_REVENUE, STARTER_QUESTS, TENDER, auditChance, collusionFeeFor, dayOfTick, depositFor, openOn, type GState, type MallState, type Tender } from "@coidle/shared";
import { advanceTo, applyCommand, createInitialState, type Command } from "./sim";

// 談合（圍標）與稽查：付談合費、最強對手退出、開標時有機率被查（罰款＋沒收保證金＋指名停止＋違約紀錄）。

const START = (Date.UTC(2027, 3, 1) - 9 * 3_600_000) / 300_000;
const DAY = 288;
const apply = (s: MallState, c: Command): MallState => {
  const r = applyCommand(s, c);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const fails = (s: MallState, c: Command): string | null => {
  const r = applyCommand(s, c);
  return r.ok ? null : r.error;
};
const vOf = (s: MallState): GState => (s.ventures as Record<string, GState>).logistics!;

function ready(): MallState {
  let s = createInitialState(7, START, 0);
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  s.level = 8;
  s.funds = 100_000_000_000;
  s.totalRevenue = GROUP_MIN_REVENUE + 1;
  s = apply(s, { type: "foundGroup", name: "測試集團" });
  s = apply(s, { type: "foundVenture", kind: "logistics" });
  s = apply(s, { type: "groupTransfer", from: "mall", to: "logistics", amount: 6_000_000_000 });
  s = apply(s, { type: "ventureOps", kind: "logistics", assets: { trucks: 8, cold: 1 } });
  return advanceTo(structuredClone(s), s.tick + 10 * DAY);
}
/** 把營收調高、實績補到 A，讓任何案子都投得進去（只測談合機制） */
function boost(s: MallState, cartel: number): MallState {
  const c = structuredClone(s);
  const v = vOf(c);
  v.tn ??= { bids: {}, contracts: [], done: {}, breach: 0, recent: [] };
  for (const p of ["osaka", "hyogo", "kyoto", "nara", "wakayama"]) v.tn.done[p] = 30;
  const everyZone = Object.fromEntries(["kinki", "chubu", "kanto", "tohoku", "kyushu", "hokkaido", "chugoku", "shikoku"].map((z) => [z, { grade: "A", pts: 99, since: 0 }]));
  v.tn.cartel = cartel;
  for (const h of v.hist.slice(-7)) h.revenue = 60_000_000;
  const lg = v.deep?.logistics as { qual?: Record<string, unknown> } | undefined;
  if (lg) lg.qual = { ...(lg.qual ?? {}), ...everyZone };
  return c;
}
const nextTender = (s: MallState): { s: MallState; t: Tender } => {
  for (let i = 0; i < 60; i++) {
    const t = openOn(dayOfTick(s.tick), "logistics").find((x) => !x.id.endsWith("-r0") && !vOf(s).tn?.bids[x.id]); // 地方案（-r0）另測，這裡只用原本的近畿案
    if (t) return { s: boost(s, vOf(s).tn?.cartel ?? 0), t };
    s = advanceTo(structuredClone(s), s.tick + DAY);
  }
  throw new Error("none");
};
const runTo = (s: MallState, day: number): MallState => {
  while (dayOfTick(s.tick) <= day) s = advanceTo(structuredClone(s), s.tick + DAY);
  return s;
};

describe("談合與稽查", () => {
  it("談合投標：保證金之外多付談合費，帳上記 collude；不談合的沒有", () => {
    const { s: s0, t } = nextTender(ready());
    const price = Math.round(t.budget * 0.92);
    const cash = vOf(s0).cash!;
    const s1 = apply(s0, { type: "tenderBid", kind: "logistics", tenderId: t.id, price, collude: true });
    const b = vOf(s1).tn!.bids[t.id]!;
    expect(b.collude).toBe(true);
    expect(b.fee).toBe(collusionFeeFor(price, t.period));
    expect(vOf(s1).cash).toBe(cash - depositFor(price, t.period) - b.fee!);
    const s2 = apply(s0, { type: "tenderBid", kind: "logistics", tenderId: t.id, price });
    expect(vOf(s2).tn!.bids[t.id]!.collude).toBeUndefined();
    expect(vOf(s2).cash).toBe(cash - depositFor(price, t.period));
  });

  it("被查獲：罰款、沒收保證金、指名停止、違約 +1、公開紀錄；停標期間不能投標", () => {
    // 談合紀錄很多次→稽查機率到上限，多試幾份案子就會碰到被查的（結果是決定性的，固定案子序列不會變）
    expect(auditChance({ bids: {}, contracts: [], done: {}, breach: 0, recent: [], cartel: 40 })).toBe(TENDER.auditCap);
    let s = ready();
    let caught = false;
    s = boost(s, 40);
    for (let i = 0; i < 40 && !caught; i++) {
      const n = nextTender(s);
      s = n.s;
      const price = Math.round(n.t.budget * 0.9);
      const breach = vOf(s).tn!.breach;
      s = apply(s, { type: "tenderBid", kind: "logistics", tenderId: n.t.id, price, collude: true });
      s = runTo(s, n.t.closes);
      const book = vOf(s).tn!;
      if (book.recent.some((r) => r.tenderId === n.t.id && r.winner === "稽查")) {
        caught = true;
        expect(book.caught).toBeGreaterThanOrEqual(1);
        expect(book.breach).toBe(breach + 1);
        expect(book.ban).toBe(n.t.closes + TENDER.banDays);
        expect(book.contracts.some((c) => c.tenderId === n.t.id)).toBe(false);
        expect(s.log.some((l) => l.text.includes("沒收保證金"))).toBe(true);
        expect(s.log.some((l) => l.text.includes("談合被稽查查獲"))).toBe(true);
        const next = nextTender(s);
        expect(fails(next.s, { type: "tenderBid", kind: "logistics", tenderId: next.t.id, price: Math.round(next.t.budget * 0.9) })).toMatch(/指名停止/);
      }
    }
    expect(caught).toBe(true);
  });

  it("沒被查到時照常開標；稽查結果是決定性的", () => {
    const { s: s0, t } = nextTender(ready());
    const go = () => {
      let s = apply(structuredClone(s0), { type: "tenderBid", kind: "logistics", tenderId: t.id, price: Math.round(t.budget * 0.9), collude: true });
      s = runTo(s, t.closes);
      return JSON.stringify(vOf(s).tn);
    };
    expect(go()).toBe(go());
    expect(vOf(s0).tn!.cartel).toBe(0);
  });
});
