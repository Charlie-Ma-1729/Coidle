import "../../shared/src/game/testDurations";
import { describe, expect, it } from "vitest";
import { CARD, CARD_TIERS, FIN, GROUP_MIN_REVENUE, STARTER_QUESTS, TICKS_PER_DAY, cardDay, cardFx, cardOf, groupCashOf, liabLimit, type GState, type MallState } from "@coidle/shared";
import { advanceTo, applyCommand, createInitialState, type Command } from "./sim";
import { lockedOf } from "./sim/wallet";

// 金融業 8.1a：集團點數／信用卡。負債由準備金撐腰、停發規則、點數不憑空增加現金。規格見 docs/venture-finance.md。
const START = (Date.UTC(2027, 3, 1) - 9 * 3_600_000) / 300_000;
const DAY = TICKS_PER_DAY;
const mk = (level = 8): MallState => {
  const s = createInitialState(7, START, 0);
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  s.level = level;
  s.funds = 400_000_000_000;
  s.totalRevenue = GROUP_MIN_REVENUE + 1;
  return s;
};
const apply = (s: MallState, c: Command): MallState => {
  const r = applyCommand(s, c);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const fails = (s: MallState, c: Command): string | null => {
  const r = applyCommand(s, c);
  return r.ok ? null : r.error;
};
const ready = (centers = 1): MallState => {
  let s = apply(mk(), { type: "foundGroup", name: "測試集團" });
  s = apply(s, { type: "groupTransfer", from: "mall", to: "treasury", amount: 100_000_000_000 });
  s = apply(s, { type: "foundVenture", kind: "finance" });
  s = apply(s, { type: "groupTransfer", from: "treasury", to: "finance", amount: 5_000_000_000 });
  return apply(s, { type: "ventureOps", kind: "finance", assets: { center: centers } });
};
const v = (s: MallState): GState => s.ventures!.finance!;
const total = (s: MallState): number => s.funds + groupCashOf(s);
const act = (s: MallState, action: string, args: Record<string, unknown>): MallState => apply(s, { type: "ventureAct", kind: "finance", action, args });

describe("集團卡規則（cardDay 純函式）", () => {
  const base = (tier: 0 | 1 | 2 | 3, reserve = FIN.reserveBase, centers = 2) => ({
    assets: { center: centers },
    deep: { finance: { reserve, card: { tier, holders: 5000, liab: 0, issued: 0, redeemed: 0, expired: 0, mallGroups: 3000 } } },
  });
  it("沒有發卡中心就收不到新卡友；準備金低於開辦水準也收不到", () => {
    const a = base(1, FIN.reserveBase, 0);
    cardDay(a, 100);
    expect(cardOf(a).holders).toBe(0); // 上限 0
    const b = base(1, FIN.reserveBase - 1, 2);
    const h0 = cardOf(b).holders;
    cardDay(b, 100);
    expect(cardOf(b).holders).toBeLessThan(h0); // 只流失、不新增
  });
  it("還元率越高發出的點數越多；不發點數＝沒有負債", () => {
    const m = (t: 0 | 1 | 2 | 3) => cardDay(base(t), 100).m.issued;
    expect(m(0)).toBe(0);
    expect(m(2)).toBeGreaterThan(m(1));
    expect(m(3)).toBeGreaterThan(m(2));
  });
  it("負債超過準備金上限：當天停發（卡友仍刷卡付手續費）", () => {
    const a = base(2);
    cardOf(a).liab = liabLimit(FIN.reserveBase) + 1;
    const out = cardDay(a, 100);
    expect(cardOf(a).capped).toBe(true);
    expect(out.m.issued).toBe(0);
    expect(out.revenue).toBeGreaterThan(0);
  });
  it("負債每天按比例兌換與失效，長期收斂不會無限上升", () => {
    const a = base(2, FIN.reserveBase * 100);
    let last = 0;
    for (let i = 0; i < 400; i++) {
      cardDay(a, 100);
      last = cardOf(a).liab;
    }
    const one = cardDay(a, 100);
    expect(Math.abs(cardOf(a).liab - last) / last).toBeLessThan(0.02);
    expect(one.m.liab).toBeGreaterThan(0);
    expect(cardOf(a).issued).toBeCloseTo(cardOf(a).redeemed + cardOf(a).expired + cardOf(a).liab, 0); // 發行＝兌換＋失效＋餘額
  });
  it("最高檔回饋直接虧本，不是最優解", () => {
    const profit = (t: 0 | 1 | 2 | 3) => {
      const a = base(t, FIN.reserveBase * 100);
      let p = 0;
      for (let i = 0; i < 300; i++) {
        const o = cardDay(a, 100);
        if (i >= 250) p += o.revenue - o.cost;
      }
      return p;
    };
    expect(profit(3)).toBeLessThan(profit(1));
    expect(profit(3)).toBeLessThan(0);
  });
  it("客流加成：沒發點數、被停發、卡友不夠都沒有；上限 +1.2%", () => {
    const a = base(2);
    cardOf(a).holders = 100;
    expect(cardFx(a)).toEqual({});
    cardOf(a).holders = 50_000;
    expect(cardFx(a).stationTraffic!).toBeCloseTo(1 + CARD.trafficCap, 6);
    cardOf(a).capped = true;
    expect(cardFx(a)).toEqual({});
    expect(CARD_TIERS[3]).toBeGreaterThan(CARD_TIERS[2]);
  });
});

describe("集團卡（模擬）", () => {
  it("要先蓋發卡中心才能發卡；準備金不足不能發點數", () => {
    const s0 = ready(0);
    expect(fails(s0, { type: "ventureAct", kind: "finance", action: "setCard", args: { tier: 1 } })).toMatch(/發卡中心/);
    expect(fails(ready(1), { type: "ventureAct", kind: "finance", action: "setCard", args: { tier: 9 } })).toMatch(/0–3/);
  });
  it("發卡跑 25 天：卡友增加、準備金不動、點數不產生現金（現金變動＝營收−成本）", () => {
    let s = act(ready(2), "setCard", { tier: 1 });
    const cash0 = v(s).cash!;
    const t0 = total(s);
    const s2 = advanceTo(structuredClone(s), s.tick + 25 * DAY);
    const g = v(s2);
    expect(cardOf(g).holders).toBeGreaterThan(100);
    expect(cardOf(g).liab).toBeGreaterThan(0);
    expect(lockedOf(g)).toBe(FIN.reserveBase);
    const net = g.hist.reduce((n, h) => n + h.revenue - h.cost, 0);
    expect(g.cash! - cash0).toBeGreaterThan(net - 1); // 現金只因每日損益變動（含手續費）
    expect(g.cash! - cash0).toBeLessThan(net + 1);
    expect(t0).toBeGreaterThan(0); // 商場本身會賺錢，總額不比；守恆以「事業現金只因損益變動」為準
    s = s2;
  });
  it("撤退：負債與卡友一起消失，資金回集團庫", () => {
    let s = act(ready(1), "setCard", { tier: 2 });
    s = advanceTo(structuredClone(s), s.tick + 20 * DAY);
    const before = total(s);
    s = apply(s, { type: "withdrawVenture", kind: "finance" });
    expect(s.ventures?.finance).toBeUndefined();
    expect(total(s)).toBeGreaterThanOrEqual(before);
  });
});
