import "../../shared/src/game/testDurations";
import { describe, expect, it } from "vitest";
import { GROUP_MIN_REVENUE, STARTER_QUESTS, TENDER, openOn, type GState, type MallState, type Tender } from "@coidle/shared";
import { advanceTo, applyCommand, createInitialState, type Command } from "./sim";
import { dayOfTick } from "@coidle/shared";

// 政府標案（T1）：投標 → 保證金 → 開標 → 履約收支 → 退保證金／實績；撤標、同集團只能一個事業投標、決定性。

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
const vOf = (s: MallState, key: string): GState => (s.ventures as Record<string, GState>)[key]!;

/** 開集團、開物流、撥 5 億、買一些車，跑 10 天累積營運紀錄 */
function ready(kind = "logistics"): MallState {
  let s = createInitialState(7, START, 0);
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  s.level = 8;
  s.funds = 2_000_000_000;
  s.totalRevenue = GROUP_MIN_REVENUE + 1;
  s = apply(s, { type: "foundGroup", name: "測試集團" });
  s = apply(s, { type: "foundVenture", kind });
  s = apply(s, { type: "groupTransfer", from: "mall", to: kind, amount: 500_000_000 });
  s = apply(s, { type: "ventureOps", kind, assets: { trucks: 8, cold: 1 } });
  s = advanceTo(structuredClone(s), s.tick + 10 * DAY);
  return s;
}

const cheapPrice = (t: Tender) => Math.ceil(t.budget * 0.72);
/** 找一份現在能投的案子：等級 D、報價不超過事業日營收 30%（不夠就多跑幾天等新公告） */
function pick(s: MallState, kind: string): { s: MallState; t: Tender } {
  for (let i = 0; i < 40; i++) {
    const v = vOf(s, kind);
    const avg = v.hist.slice(-7).reduce((a, r) => a + r.revenue, 0) / Math.max(1, Math.min(7, v.hist.length));
    const x = openOn(dayOfTick(s.tick), kind).find((t) => t.minGrade === "D" && cheapPrice(t) <= avg * TENDER.capShare && !v.tn?.bids[t.id]);
    if (x) return { s, t: x };
    s = advanceTo(structuredClone(s), s.tick + DAY);
  }
  throw new Error("找不到能投的案子");
}

describe("政府標案：投標與開標", () => {
  it("沒有營運紀錄、種類不符、找不到的案子都被擋", () => {
    const base = createInitialState(7, START, 0);
    base.level = 8;
    expect(fails(base, { type: "tenderBid", kind: "logistics", tenderId: "T1-logistics-0", price: 1 })).toMatch(/還沒有開辦/);
    const s = ready();
    expect(fails(s, { type: "tenderBid", kind: "logistics", tenderId: "nope", price: 1 })).toMatch(/找不到/);
    const other = openOn(dayOfTick(s.tick), "ads")[0];
    if (other) expect(fails(s, { type: "tenderBid", kind: "logistics", tenderId: other.id, price: other.budget })).toMatch(/不是這個事業/);
  });

  it("投標扣保證金、記在事業的帳；同一份不能重投；撤標沒收 20%", () => {
    const { s, t } = pick(ready(), "logistics");
    const price = cheapPrice(t);
    const before = vOf(s, "logistics").cash!;
    const s2 = apply(s, { type: "tenderBid", kind: "logistics", tenderId: t.id, price });
    const dep = vOf(s2, "logistics").tn!.bids[t.id]!.deposit;
    expect(before - vOf(s2, "logistics").cash!).toBe(dep);
    expect(s2.funds).toBe(s.funds); // 商場現金不動
    expect(fails(s2, { type: "tenderBid", kind: "logistics", tenderId: t.id, price })).toMatch(/已經投過/);
    const s3 = apply(s2, { type: "tenderWithdraw", kind: "logistics", tenderId: t.id });
    expect(before - vOf(s3, "logistics").cash!).toBe(Math.round(dep * 0.2));
    expect(vOf(s3, "logistics").tn!.bids[t.id]).toBeUndefined();
  });

  it("跑到開標：得標就簽約、每日收支併進帳；沒得標退保證金；履約完成退保證金並記實績", () => {
    const p = pick(ready(), "logistics");
    let s = p.s;
    const t = p.t;
    const price = cheapPrice(t);
    s = apply(s, { type: "tenderBid", kind: "logistics", tenderId: t.id, price });
    const cashAfterBid = vOf(s, "logistics").cash!;
    const dep = vOf(s, "logistics").tn!.bids[t.id]!.deposit;
    // 跑到截止日之後
    const toDay = t.closes + 1;
    s = advanceTo(structuredClone(s), s.tick + (toDay - dayOfTick(s.tick) + 1) * DAY);
    const book = vOf(s, "logistics").tn!;
    expect(book.bids[t.id]).toBeUndefined(); // 已開標
    expect(book.recent[0]?.tenderId).toBe(t.id);
    if (book.recent[0]!.won) {
      const c = book.contracts.find((x) => x.tenderId === t.id) ?? null;
      // 合約可能已在這段時間內開始；有的話價格、成本比例要對
      if (c) {
        expect(c.price).toBe(price);
        expect(c.costRatio).toBeGreaterThanOrEqual(0.72);
        expect(c.costRatio).toBeLessThanOrEqual(0.86);
        expect(c.cost).toBe(Math.round(t.budget * c.costRatio)); // 工作量成本由預算決定，不隨報價變
      }
      // 再跑完整個履約期：保證金退回、實績 +1（除非違約）
      s = advanceTo(structuredClone(s), s.tick + (t.period + 3) * DAY);
      const b2 = vOf(s, "logistics").tn!;
      expect(b2.contracts.find((x) => x.tenderId === t.id)).toBeUndefined();
      expect((b2.done[t.issuer.pref] ?? 0) + b2.breach).toBeGreaterThanOrEqual(1);
    } else {
      expect(book.recent[0]!.winner).toBeTruthy();
      expect(vOf(s, "logistics").cash!).toBeGreaterThan(cashAfterBid + dep - 1); // 保證金退回（營運另有收支）
    }
  });
});

describe("政府標案：決定性與上限", () => {
  it("同樣的狀態與指令，結果完全相同（含離線追趕）", () => {
    const { s: a, t } = pick(ready(), "logistics");
    const b = structuredClone(a);
    const cmd: Command = { type: "tenderBid", kind: "logistics", tenderId: t.id, price: cheapPrice(t) };
    const sa = advanceTo(apply(a, cmd), a.tick + 40 * DAY);
    let sb = apply(b, cmd);
    for (let i = 0; i < 40; i++) sb = advanceTo(sb, sb.tick + DAY);
    expect(JSON.stringify(vOf(sa, "logistics").tn)).toBe(JSON.stringify(vOf(sb, "logistics").tn));
  });

  it("合約收入不超過事業日營收 30%（上限在投標時擋）", () => {
    const s = ready();
    const rev = vOf(s, "logistics").hist.slice(-7).reduce((a, r) => a + r.revenue, 0) / 7;
    expect(rev).toBeGreaterThan(0);
    const t = openOn(dayOfTick(s.tick), "logistics").find((x) => Math.ceil(x.budget * 0.72) > rev * TENDER.capShare);
    expect(t).toBeTruthy();
    expect(fails(s, { type: "tenderBid", kind: "logistics", tenderId: t!.id, price: Math.ceil(t!.budget * 0.72) })).toMatch(/日營收|資格/);
  });

  it("沒有標案的舊事業完全不受影響（沒有 tn 欄位）", () => {
    const s = ready();
    expect(vOf(s, "logistics").tn).toBeUndefined();
  });
});
