import { describe, expect, it } from "vitest";
import {
  CARD_TRANSIT,
  GROUP_MIN_REVENUE,
  RAIL,
  SPECS,
  STARTER_QUESTS,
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
import { applyCommand, createInitialState, type Command } from "./sim";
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
type Card = { name?: string; tier?: number; share?: number; swipes?: number };
const cardOf = (s: MallState): Card | undefined => (v(s).deep!.rail as { card?: Card }).card;

function base(level = 9): MallState {
  let s = createInitialState(7, START, 0);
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
