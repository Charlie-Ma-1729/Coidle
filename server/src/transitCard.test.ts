import { describe, expect, it } from "vitest";
import {
  CARD_TRANSIT,
  GROUP_MIN_REVENUE,
  RAIL,
  SPECS,
  STARTER_QUESTS,
  TICKS_PER_DAY,
  cardDay,
  cardView,
  cardOf as finCardOf,
  cardEffect,
  cardStepShare,
  cardTargetShare,
  cleanCardName,
  railDay,
  summarizeWeatherDay,
  type GCtx,
  type GState,
  type MallState,
} from "@coidle/shared";
import { advanceTo, applyCommand, createInitialState, type Command } from "./sim";
import { grantLicense } from "./sim/deep/rail";

const START = (Date.UTC(2027, 3, 1) - 9 * 3_600_000) / 300_000;
const apply = (s: MallState, c: Command): MallState => {
  const r = applyCommand(s, c);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const fails = (s: MallState, c: Command): string => {
  const r = applyCommand(s, c);
  return r.ok ? "" : r.error;
};
const v = (s: MallState): GState => (s.ventures as Record<string, GState>).rail!;
const actCmd = (action: string, args: Record<string, unknown> = {}): Command => ({ type: "ventureAct", kind: "rail", action, args });
const act = (s: MallState, action: string, args: Record<string, unknown> = {}): MallState => apply(s, actCmd(action, args));
type Card = { name?: string; tier?: number; share?: number; swipes?: number; interop?: number };
const cardOf = (s: MallState): Card | undefined => (v(s).deep!.rail as { card?: Card }).card;

function base(level = 9): MallState {
  let s = createInitialState(7, START, 0);
  s.flags["feature:instant_build"] = true; // 這裡不驗工期（見 orders.test.ts）
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  s.level = level;
  s.funds = 100_000_000_000;
  s.totalRevenue = GROUP_MIN_REVENUE + 1;
  s = apply(s, { type: "foundGroup", name: "測試集團" });
  s = apply(s, { type: "foundVenture", kind: "rail" });
  s = apply(s, { type: "groupTransfer", from: "mall", to: "rail", amount: 3_600_000_000 });
  grantLicense(s, v(s), "kotou");
  return s;
}
/** 直接擺好一條營運中的線（區間 4、車站 5、編成 trains） */
function running(trains: number, counters = 0): MallState {
  const s = base();
  const g = v(s);
  g.assets.tracks = 4;
  g.assets.stations = 5;
  g.assets.trains = trains;
  g.assets.counter = counters;
  return s;
}
const clear = summarizeWeatherDay({ clear: 144, cloudy: 0, rain: 0, storm: 0 }, 18);
const ctx = (day = 20_000): GCtx => ({ day, shops: 20, level: 9, groups: 5000, weather: clear }) as GCtx;
const setCard = (s: MallState, card: Card): void => {
  (v(s).deep!.rail as { card?: Card }).card = { ...card };
};

describe("交通卡：規則", () => {
  it("沒有發卡櫃台＝完全沒有效果；有沒有 card 欄位結果都一樣（舊存檔不受影響）", () => {
    const a = running(6);
    const b = running(6);
    setCard(b, { tier: 2, share: 0.7 }); // 有卡但沒櫃台
    const ra = railDay(v(a), ctx());
    const rb = railDay(v(b), ctx());
    expect(rb.revenue).toBe(ra.revenue);
    expect(rb.cost).toBe(ra.cost);
    expect(cardEffect(undefined, 0)).toMatchObject({ share: 0, demandMult: 1, fareMult: 1, upkeep: 0 });
  });

  it("持卡比例逐日往目標靠攏：每座櫃台 25%、最多 75%；櫃台沒了就往 0 掉", () => {
    expect(cardTargetShare(1)).toBe(0.25);
    expect(cardTargetShare(3)).toBe(0.75);
    expect(cardTargetShare(9)).toBe(CARD_TRANSIT.shareCap);
    let sh = 0;
    for (let i = 0; i < 200; i++) sh = cardStepShare(sh, 2);
    expect(sh).toBeGreaterThan(0.49);
    expect(sh).toBeLessThanOrEqual(0.5);
    const first = cardStepShare(0, 2);
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(0.05);
    expect(cardStepShare(0.5, 0)).toBeLessThan(0.5);
  });

  it("每日結算會推進持卡比例並記下刷卡次數；維持費記成本", () => {
    const s = running(6, 2);
    setCard(s, { tier: 1, share: 0 });
    const noCard = running(6, 2);
    const day1 = railDay(v(s), ctx());
    expect(cardOf(s)!.share).toBeGreaterThan(0);
    const base0 = railDay(v(noCard), ctx());
    // 第一天 share=0：營收相同，成本只多櫃台維持費
    expect(day1.revenue).toBe(base0.revenue);
    expect(day1.cost - base0.cost).toBe(0);
    for (let i = 0; i < 120; i++) railDay(v(s), ctx(20_000 + i));
    const later = railDay(v(s), ctx(20_200));
    expect(later.m.cardShare).toBeGreaterThan(0.45);
    expect(cardOf(s)!.swipes).toBeGreaterThan(0);
  });

  it("折扣高檔不是最優解：運能吃緊時，折扣越高淨利越低", () => {
    const profit = (tier: number): number => {
      const s = running(3, 3); // 3 編成＝運能吃緊
      setCard(s, { tier, share: 0.75 });
      const d = railDay(v(s), ctx());
      return d.revenue - d.cost;
    };
    const p0 = profit(0);
    const p1 = profit(1);
    const p2 = profit(2);
    expect(p2).toBeLessThan(p1);
    expect(p2).toBeLessThan(p0);
  });

  it("運能充裕時中檔有益、最高檔不比中檔好", () => {
    const profit = (tier: number): number => {
      const s = running(9, 3); // 運能充裕
      setCard(s, { tier, share: 0.75 });
      const d = railDay(v(s), ctx());
      return d.revenue - d.cost;
    };
    expect(profit(1)).toBeGreaterThanOrEqual(profit(2));
  });

  it("卡名檢查：1–12 字、不含控制字元或 < >", () => {
    expect(cleanCardName("  海風 IC  ")).toBe("海風 IC");
    expect(cleanCardName("")).toBeNull();
    expect(cleanCardName("<b>x")).toBeNull();
    expect(cleanCardName("一二三四五六七八九十一二三")).toBeNull();
    expect(cleanCardName(5)).toBeNull();
  });

  it("卡名不能含真實品牌（全形／大小寫／空白皆擋），但一般字不誤殺", () => {
    for (const bad of ["Suica2", "ＰＡＳＭＯ", "小田急卡", "J R 卡", "my-line pay"]) expect(cleanCardName(bad), bad).toBeNull();
    for (const ok of ["湖東ICカード", "海風卡", "Jrsey", "Deadline"]) expect(cleanCardName(ok), ok).not.toBeNull();
  });
});

describe("交通卡：動作與資金守恆", () => {
  it("增設櫃台：商場要 Lv7、要有路線與區間；付款來自事業現金、不憑空生錢", () => {
    const s = base();
    expect(fails(s, actCmd("buyCounter"))).toMatch(/區間/);
    const low = base();
    low.level = CARD_TRANSIT.minLevel - 1;
    v(low).assets.tracks = 1;
    expect(fails(low, actCmd("buyCounter"))).toMatch(/Lv7/);

    let t = base();
    v(t).assets.tracks = 1;
    const def = SPECS.rail!.assets.find((a) => a.id === "counter")!;
    const cash0 = v(t).cash!;
    const funds0 = t.funds;
    t = act(t, "buyCounter");
    expect(v(t).assets.counter).toBe(1);
    expect(v(t).cash).toBe(cash0 - def.cost);
    expect(t.funds).toBe(funds0); // 商場現金不動：錢只從事業現金出去（系統回收）
    expect(cardOf(t)).toMatchObject({ tier: 1, share: 0 });
    // 上限＝規格上限（含 capMult 放大）
    const cap = def.max(t.level);
    for (let i = 1; i < cap; i++) t = act(t, "buyCounter");
    expect(v(t).assets.counter).toBe(cap);
    expect(fails(t, actCmd("buyCounter"))).toMatch(/最多/);
  });

  it("資金不足不能買櫃台", () => {
    const s = base();
    v(s).assets.tracks = 1;
    v(s).cash = 1000;
    expect(fails(s, actCmd("buyCounter"))).toMatch(/資金不足/);
  });

  it("折扣檔位與卡名：要有櫃台、參數要合法", () => {
    let s = base();
    v(s).assets.tracks = 1;
    expect(fails(s, actCmd("setCard", { tier: 2 }))).toMatch(/還沒有發卡櫃台/);
    expect(fails(s, actCmd("nameCard", { name: "海風卡" }))).toMatch(/還沒有發卡櫃台/);
    s = act(s, "buyCounter");
    s = act(s, "setCard", { tier: 2 });
    s = act(s, "nameCard", { name: "  海風卡 " });
    expect(cardOf(s)).toMatchObject({ tier: 2, name: "海風卡" });
    expect(fails(s, actCmd("setCard", { tier: 3 }))).toMatch(/0、1、2/);
    expect(fails(s, actCmd("nameCard", { name: "" }))).toMatch(/卡名/);
    expect(fails(s, actCmd("nameCard", { name: "x".repeat(13) }))).toMatch(/卡名/);
  });

  it("折扣只是少收運賃：事業營收減少、沒有任何一方多拿到錢", () => {
    const withCard = running(9, 3);
    setCard(withCard, { tier: 2, share: 0.75 });
    const plain = running(9, 0);
    const a = railDay(v(withCard), ctx());
    const b = railDay(v(plain), ctx());
    // 折扣檔 9% × 持卡 75%：每位乘客的運賃最多少收 ~6.75%，需求提升帶來的營收增加不會讓總額暴增
    const maxGain = 1 + CARD_TRANSIT.lift[2] * 0.75;
    expect(a.revenue).toBeLessThanOrEqual(Math.round(b.revenue * maxGain));
    expect(a.cost).toBeGreaterThan(b.cost); // 櫃台維持費
    expect(RAIL.fareCap).toBe(1.2); // 運賃認可上限不被交通卡改動
  });
});

describe("交通卡：點數互通", () => {
  /** 金融（有卡友、點數負債）＋私鐵（2 座櫃台、持卡 50%）同集團 */
  function pair(railOn: boolean, finOn: boolean): MallState {
    let s = base();
    s = apply(s, { type: "groupTransfer", from: "mall", to: "treasury", amount: 50_000_000_000 });
    s = apply(s, { type: "foundVenture", kind: "finance" });
    s = apply(s, { type: "groupTransfer", from: "treasury", to: "finance", amount: 5_000_000_000 });
    s = apply(s, { type: "ventureOps", kind: "finance", assets: { center: 1 } });
    const g = v(s);
    g.assets.tracks = 4;
    g.assets.stations = 5;
    g.assets.trains = 6;
    g.assets.counter = 2;
    Object.assign(g.deep!.rail as object, { segs: 4, nodes: ["kotou.0", "kotou.1", "kotou.2", "kotou.3", "kotou.4"] });
    (g.deep!.rail as { card?: Card }).card = { tier: 1, share: 0.5, interop: railOn ? 1 : 0 };
    const f = (s.ventures as Record<string, GState>).finance!;
    Object.assign(finCardOf(f), { tier: 2, holders: 5000, liab: 50_000_000, interop: finOn ? 1 : 0 });
    return s;
  }
  const fin = (s: MallState) => cardView((s.ventures as Record<string, GState>).finance!) as unknown as { railPaidTotal?: number; railShare?: number; holders: number };
  const rail = (s: MallState) => v(s).deep!.rail as { inbox?: { card?: number }; earned?: { card?: number } };

  it("雙方都開：金融結算給私鐵的點數款＝私鐵收到的（inbox＋earned），一毛不差", () => {
    let s = pair(true, true);
    s = advanceTo(s, s.tick + 3 * TICKS_PER_DAY);
    const paid = fin(s).railPaidTotal ?? 0;
    expect(paid).toBeGreaterThan(0);
    expect(Math.round((rail(s).earned?.card ?? 0) + (rail(s).inbox?.card ?? 0))).toBe(paid);
    expect(fin(s).railShare).toBeGreaterThan(0.3);
  });

  it("只有一邊開：不結算、金融不被扣", () => {
    for (const [r, f] of [[true, false], [false, true]] as const) {
      let s = pair(r, f);
      s = advanceTo(s, s.tick + 3 * TICKS_PER_DAY);
      expect(fin(s).railPaidTotal ?? 0).toBe(0);
      expect((rail(s).earned?.card ?? 0) + (rail(s).inbox?.card ?? 0)).toBe(0);
    }
  });

  it("一邊中途撤退（關掉開關）：之後不再結算，已結算的款項不追回", () => {
    let s = pair(true, true);
    s = advanceTo(s, s.tick + 2 * TICKS_PER_DAY);
    const before = fin(s).railPaidTotal ?? 0;
    expect(before).toBeGreaterThan(0);
    s = apply(s, { type: "ventureAct", kind: "finance", action: "setInterop", args: { on: false } });
    s = advanceTo(s, s.tick + 3 * TICKS_PER_DAY);
    expect(fin(s).railPaidTotal ?? 0).toBe(before);
  });

  it("互通的好處：金融卡友招募與刷卡額變多、私鐵需求提升加成；沒有夥伴時私鐵沒有加成", () => {
    const mk = (railShare: number, interop: 0 | 1) => ({
      assets: { center: 2 },
      deep: { finance: { reserve: 1e12, card: { tier: 2, holders: 5000, liab: 0, issued: 0, redeemed: 0, expired: 0, mallGroups: 3000, interop, railShare } } },
    });
    const a = mk(0.5, 1);
    const b = mk(0.5, 0);
    const ra = cardDay(a, 100);
    const rb = cardDay(b, 100);
    expect(ra.m.spend).toBeGreaterThan(rb.m.spend);
    expect(ra.m.holders).toBeGreaterThan(rb.m.holders);
    // 私鐵端
    const card = { tier: 1 as const, share: 0.5, interop: 1 as const };
    expect(cardEffect(card, 2, { finance: true }).demandMult).toBeGreaterThan(cardEffect(card, 2, {}).demandMult);
    expect(cardEffect({ ...card, interop: 0 }, 2, { finance: true, tech: true }).demandMult).toBe(cardEffect(card, 2, {}).demandMult);
    expect(CARD_TRANSIT.interop.redeemShare).toBeLessThan(0.2); // 結算比例小：不讓金融變成純付款方
  });

  it("開關動作：私鐵要有櫃台；金融與科技可開關", () => {
    let s = base();
    expect(fails(s, actCmd("setCardInterop", { on: true }))).toMatch(/還沒有發卡櫃台/);
    v(s).assets.tracks = 1;
    s = act(s, "buyCounter");
    s = act(s, "setCardInterop", { on: true });
    expect(cardOf(s)).toMatchObject({ interop: 1 });
    s = act(s, "setCardInterop", { on: false });
    expect(cardOf(s)).toMatchObject({ interop: 0 });
    let p = pair(false, false);
    p = apply(p, { type: "ventureAct", kind: "finance", action: "setInterop", args: { on: true } });
    expect(cardView((p.ventures as Record<string, GState>).finance!)).toMatchObject({ interop: 1 });
  });
});
