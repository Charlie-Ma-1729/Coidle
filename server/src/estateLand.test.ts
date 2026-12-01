import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GROUP_MIN_REVENUE, SITE, SITE_FEATURE, STARTER_QUESTS, TICKS_PER_DAY, siteLandPrice, siteMonthlyRent, siteRentScale, stationById, type GState, type MallState } from "@coidle/shared";
import { applyCommand, createInitialState, type Command } from "./sim";
import { taxDaily } from "./sim/tax";
import { timeInfo } from "./sim/time";

// 階段 7.5d 自有地：不動產事業買下自己商場所在地。價款離開遊戲、免地租、賣回只退 70%（資金只減不增）。
const START = (Date.UTC(2027, 3, 1) - 9 * 3_600_000) / 300_000;
beforeAll(() => void (SITE_FEATURE.enabled = true));
afterAll(() => void (SITE_FEATURE.enabled = true));
const apply = (s: MallState, c: Command): MallState => {
  const r = applyCommand(s, c);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const fails = (s: MallState, c: Command): string => {
  const r = applyCommand(s, c);
  return r.ok ? "" : r.error;
};
function base(station = "tokyo"): MallState {
  let s = createInitialState(7, START, 0);
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  s.level = 9;
  s.funds = 100_000_000_000;
  s.totalRevenue = GROUP_MIN_REVENUE + 1;
  s.site = { station, since: s.tick };
  s = apply(s, { type: "foundGroup", name: "測試集團" });
  s = apply(s, { type: "foundVenture", kind: "estate" });
  return apply(s, { type: "groupTransfer", from: "mall", to: "estate", amount: 20_000_000_000 });
}
const est = (s: MallState): GState => (s.ventures as Record<string, GState>).estate!;
const act = (s: MallState, action: string): Command => ({ type: "ventureAct", kind: "estate", action, args: {} });
const total = (s: MallState): number => s.funds + (s.group?.treasury ?? 0) + Object.values(s.ventures ?? {}).reduce((a, v) => a + ((v as GState).cash ?? 0), 0);
const firstOfMonthTick = (from: number): number => {
  let t = from;
  while (!timeInfo(t).date.endsWith("-01") || timeInfo(t).hour !== 0) t++;
  return t;
};
/** 把這座商場放到下一個月 1 日、在站已久，看開出多少地租帳單 */
const rentBill = (s: MallState): number => {
  const m: MallState = structuredClone(s);
  m.tax.bills = [];
  m.tick = firstOfMonthTick(s.tick + 40 * TICKS_PER_DAY);
  m.site = { ...m.site!, since: s.tick - 40 * TICKS_PER_DAY };
  taxDaily(m, timeInfo(m.tick), structuredClone(m.today));
  return m.tax.bills.filter((b) => b.kind === "site_rent").reduce((a, b) => a + b.amount, 0);
};

describe("自有地（7.5d）", () => {
  it("買地：價款＝24 個月租金（Lv5 規模）、事業現金減少、商場資金不動、標記自有", () => {
    const s0 = base();
    const st = stationById("tokyo")!;
    const price = Math.round(siteLandPrice(st, timeInfo(s0.tick).day, 0));
    expect(price).toBe(Math.round(siteMonthlyRent(siteRentScale(SITE.landPriceLevel), st, timeInfo(s0.tick).day, 0) * SITE.landBuyMonths));
    const funds = s0.funds;
    const cash = est(s0).cash!;
    const s1 = apply(s0, act(s0, "buyMallLand"));
    expect(s1.site!.owned).toBe(true);
    expect(s1.site!.landPrice).toBe(price);
    expect(cash - est(s1).cash!).toBe(price);
    expect(s1.funds).toBe(funds);
  });

  it("買下後不再開地租帳單；賣回後又開", () => {
    const s0 = base();
    expect(rentBill(s0)).toBeGreaterThan(0);
    const s1 = apply(s0, act(s0, "buyMallLand"));
    expect(rentBill(s1)).toBe(0);
    const s2 = apply(s1, act(s1, "sellMallLand"));
    expect(s2.site!.owned).toBeUndefined();
    expect(rentBill(s2)).toBeGreaterThan(0);
  });

  it("守恆：買＋賣之後全集團現金只減不增，差額剛好是 30% 價款", () => {
    const s0 = base();
    const t0 = total(s0);
    const s1 = apply(s0, act(s0, "buyMallLand"));
    const price = s1.site!.landPrice!;
    expect(total(s1)).toBe(t0 - price);
    const s2 = apply(s1, act(s1, "sellMallLand"));
    expect(total(s2)).toBe(t0 - price + Math.round(price * SITE.landSellPct));
    expect(total(s2)).toBeLessThan(t0);
  });

  it("不能重複買、沒買不能賣、資金不足、沒位置、旗標關閉都擋下", () => {
    const s0 = base();
    expect(fails(s0, act(s0, "sellMallLand"))).toContain("不是自己的");
    const s1 = apply(s0, act(s0, "buyMallLand"));
    expect(fails(s1, act(s1, "buyMallLand"))).toContain("已經是自己的");
    const poor = base();
    est(poor).cash = 1000;
    expect(fails(poor, act(poor, "buyMallLand"))).toContain("資金不足");
    const none = base();
    delete none.site;
    expect(fails(none, act(none, "buyMallLand"))).toContain("還沒有所在車站");
    SITE_FEATURE.enabled = false;
    try {
      expect(fails(s0, act(s0, "buyMallLand"))).toContain("還沒開放");
    } finally {
      SITE_FEATURE.enabled = true;
    }
  });
});
