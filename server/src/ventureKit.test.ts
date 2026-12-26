import { describe, expect, it } from "vitest";
import {
  ADS,
  ALL_VENTURE_BY_KIND,
  ENERGY,
  HOTEL,
  LOGISTICS,
  GROUP_MIN_REVENUE,
  NO_FX,
  PPA_PRICE,
  mallBookValue,
  STARTER_QUESTS,
  SPECS,
  adEconomy,
  dailyOverhead,
  freightSeason,
  mergeFx,
  powerPrice,
  travelSeason,
  ventureFx,
  type GCtx,
  type GState,
  type MallState,
  type VentureSpec,
} from "@coidle/shared";
import { advanceTo, applyCommand, createInitialState, type Command } from "./sim";

// 階段 4 的通用事業框架與四個事業：開辦、買賣資產、每日結算、事件、對商場的影響（有上限）、價格接受度、決定性。

const START = (Date.UTC(2027, 3, 1) - 9 * 3_600_000) / 300_000;
const DAY = 288;
const mk = (): MallState => {
  const s = createInitialState(7, START, 0);
  s.flags["feature:instant_build"] = true; // 這裡不驗工期（見 orders.test.ts）
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  s.level = 8;
  s.funds = 200_000_000_000;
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
const withGroup = (): MallState => apply(mk(), { type: "foundGroup", name: "測試集團" });
const KINDS = ["logistics", "ads", "hotel", "energy"] as const;
const vOf = (s: MallState, key: string): GState => (s.ventures as Record<string, GState>)[key]!;
const cashOf = (s: MallState, key: string): number => (s.ventures as Record<string, GState>)[key]!.cash!;
/** 開辦後由集團撥 5 億到事業自己的現金（分配制） */
const fund = (s: MallState, key: string, amount = 25_000_000_000): MallState => apply(s, { type: "groupTransfer", from: "mall", to: key, amount });
const open = (kind: string, assets: Record<string, number>, extra: Partial<Extract<Command, { type: "ventureOps" }>> = {}): MallState => {
  const s = fund(apply(withGroup(), { type: "foundVenture", kind }), kind);
  if (kind === "energy") {
    // 電力的資產要在專屬畫面買賣（lockLegacyAssets），測試直接放進狀態
    const c = structuredClone(s);
    const v = (c.ventures as Record<string, GState>)[kind]!;
    v.assets = { ...v.assets, ...assets };
    const { assets: _a, ...rest } = extra as Record<string, unknown>;
    return Object.keys(rest).length ? apply(c, { type: "ventureOps", kind, ...rest } as Command) : c;
  }
  return apply(s, { type: "ventureOps", kind, assets, ...extra });
};
const ctx = (over: Partial<GCtx> = {}): GCtx => ({ day: Math.floor(START / DAY) + 5, shops: 20, level: 8, groups: 5000, ...over });
const gs = (assets: Record<string, number>, prices: Record<string, number> = {}): GState => ({ since: 0, assets, prices, xp: {}, hist: [], profit: 0 });
const BIG: Record<string, Record<string, number>> = { logistics: { trucks: 8, cold: 1 }, ads: { screens: 8, studio: 1 }, hotel: { rooms: 32, onsen: 1 }, energy: { solar: 8, battery: 2, ppa: 1 } };

describe("opening a venture", () => {
  it("each of the four needs a group, level and cash, costs its fee once, and starts empty", () => {
    for (const kind of KINDS) {
      const def = ALL_VENTURE_BY_KIND[kind]!;
      expect(fails(mk(), { type: "foundVenture", kind })).toMatch(/設立集團/);
      const g = withGroup();
      const low = { ...structuredClone(g), level: def.minLevel - 1 };
      expect(fails(low, { type: "foundVenture", kind })).toMatch(/Lv\./);
      const v = apply(g, { type: "foundVenture", kind });
      expect(g.funds - v.funds).toBe(def.cost);
      expect((v.ventures as Record<string, GState>)[kind]).toMatchObject({ assets: {}, profit: -def.cost });
      expect(fails(v, { type: "foundVenture", kind })).toMatch(/累計淨利/); // 第 2 間要先把第 1 間做起來
    }
  });
});

describe("buying and selling assets", () => {
  it("charges per unit, caps by level, refunds only part of the price, and validates input", () => {
    for (const kind of KINDS) {
      if (kind === "energy") continue; // 電力鎖了舊資產指令，改在專屬測試涵蓋
      const spec = SPECS[kind]!;
      const s = fund(apply(withGroup(), { type: "foundVenture", kind }), kind);
      const a = spec.assets[0]!;
      const have = (s.ventures as Record<string, GState>)[kind]!.assets[a.id] ?? 0; // 飯店開辦就有起始客房（深度版）
      expect(fails(s, { type: "ventureOps", kind, assets: { [a.id]: a.max(s.level) + 1 } })).toMatch(/最多/);
      expect(fails(s, { type: "ventureOps", kind, assets: { nope: 1 } })).toMatch(/沒有這種資產/);
      expect(fails(s, { type: "ventureOps", kind, assets: { [a.id]: -1 } })).toMatch(/無效/);
      expect(fails(s, { type: "ventureOps", kind, prices: { nope: 1 } })).toMatch(/沒有這個報價/);
      expect(fails(s, { type: "ventureOps", kind, focus: "nope" })).toMatch(/專攻/);
      const bought = apply(s, { type: "ventureOps", kind, assets: { [a.id]: have + 2 } });
      expect(cashOf(s, kind) - cashOf(bought, kind)).toBe(2 * a.cost);
      expect(bought.funds).toBe(s.funds); // 商場現金不動
      const sold = apply(bought, { type: "ventureOps", kind, assets: { [a.id]: have } });
      // 買了再賣一定虧（來回套利沒用）
      expect(cashOf(sold, kind)).toBeLessThan(cashOf(s, kind));
      expect(cashOf(sold, kind) - cashOf(bought, kind)).toBe(Math.round(2 * a.cost * a.refund));
      const poor = structuredClone(s);
      (poor.ventures as Record<string, GState>)[kind]!.cash = 10;
      expect(fails(poor, { type: "ventureOps", kind, assets: { [a.id]: have + 1 } })).toMatch(/資金不足/);
    }
  });
});

describe("daily settlement", () => {
  it("revenue and costs go through the mall books; the venture profit tracks funds", () => {
    for (const kind of KINDS) {
      const s = open(kind, BIG[kind]!);
      const before = s.funds;
      const rev0 = s.totalRevenue;
      const d = advanceTo(structuredClone(s), s.tick + 4 * DAY);
      const v = (d.ventures as Record<string, GState>)[kind]!;
      expect(v.hist.length).toBeGreaterThanOrEqual(3);
      const sum = v.hist.reduce((a, r) => a + r.revenue - r.cost, 0);
      expect(Math.round(v.profit - (s.ventures as Record<string, GState>)[kind]!.profit)).toBe(Math.round(sum));
      expect(d.totalRevenue).toBeGreaterThan(rev0); // 事業營收併進商場累計營收
      expect(d.funds).not.toBe(before);
    }
  });

  it("nothing owned means nothing earned or spent, and no events", () => {
    for (const kind of KINDS) {
      if (kind === "hotel") continue; // 飯店開辦就有起始客房（深度版），不是空的
      const s = apply(withGroup(), { type: "foundVenture", kind });
      const d = advanceTo(structuredClone(s), s.tick + 3 * DAY);
      const v = (d.ventures as Record<string, GState>)[kind]!;
      expect(v.hist.every((r) => r.revenue === 0 && r.cost === 0)).toBe(true);
      expect(v.event).toBeUndefined();
    }
  });

  it("is deterministic and catching up equals running in steps", () => {
    for (const kind of KINDS) {
      const base = open(kind, BIG[kind]!);
      const a = advanceTo(structuredClone(base), base.tick + 9 * DAY);
      const mid = advanceTo(structuredClone(base), base.tick + 4 * DAY);
      const b = advanceTo(mid, base.tick + 9 * DAY);
      expect(b.ventures).toEqual(a.ventures);
      expect(Math.round(b.funds)).toBe(Math.round(a.funds));
    }
  });
});

describe("events", () => {
  it("each venture eventually raises one; it can be resolved once; unresolved ones fall back to the default", () => {
    for (const kind of KINDS) {
      const spec = SPECS[kind]!;
      let s = open(kind, BIG[kind]!);
      let seen: MallState | null = null;
      for (let i = 0; i < 300 && !seen; i++) {
        s = advanceTo(s, s.tick + DAY);
        if ((s.ventures as Record<string, GState>)[kind]!.event) seen = structuredClone(s);
      }
      expect(seen, `${kind} 沒出事件`).not.toBeNull();
      const ev = spec.events.find((e) => e.id === (seen!.ventures as Record<string, GState>)[kind]!.event!.id)!;
      expect(fails(seen!, { type: "resolveVentureEvent", kind, optionId: "nope" })).toMatch(/沒有這個選項/);
      const o = ev.options[0]!;
      const done = apply(seen!, { type: "resolveVentureEvent", kind, optionId: o.id });
      expect((done.ventures as Record<string, GState>)[kind]!.event).toBeUndefined();
      expect(fails(done, { type: "resolveVentureEvent", kind, optionId: o.id })).toMatch(/沒有待處理/);
      const later = advanceTo(structuredClone(seen!), seen!.tick + 3 * DAY);
      expect(later.log.some((l) => l.text.includes("自動採預設"))).toBe(true);
    }
  });

  it("weather events only come when the weather matches", () => {
    const typhoon = LOGISTICS.events.find((e) => e.id === "typhoon")!;
    expect(typhoon.when!(ctx())).toBe(false);
    expect(typhoon.when!(ctx({ weather: { kind: "storm", temp: 20, hours: { clear: 0, cloudy: 2, rain: 4, storm: 6 } } }))).toBe(true);
    const heat = ENERGY.events.find((e) => e.id === "heat_peak")!;
    expect(heat.when!(ctx({ weather: { kind: "clear", temp: 35, hours: { clear: 12, cloudy: 0, rain: 0, storm: 0 } } }))).toBe(true);
    expect(heat.when!(ctx({ weather: { kind: "clear", temp: 20, hours: { clear: 12, cloudy: 0, rain: 0, storm: 0 } } }))).toBe(false);
  });
});

describe("the mall effects stay small and capped", () => {
  it("no ventures means no effect; each effect is bounded no matter how much you build", () => {
    expect(ventureFx({})).toEqual(NO_FX);
    const huge = { ventures: { logistics: gs({ trucks: 30, cold: 3 }), ads: gs({ screens: 24 }), hotel: { ...gs({ rooms: 80, onsen: 3 }), last: { day: 1, revenue: 0, cost: 0, m: { occ: 1 } } }, energy: gs({ solar: 20 }) } };
    const fx = ventureFx(huge);
    expect(fx.purchaseMult).toBeGreaterThanOrEqual(0.97);
    expect(fx.spoilMult).toBeGreaterThanOrEqual(0.6);
    expect(fx.utilityMult).toBeGreaterThanOrEqual(0.8);
    expect(fx.touristTraffic).toBeLessThanOrEqual(1.04);
    expect(fx.localTraffic).toBeGreaterThanOrEqual(0.96);
    expect(mergeFx([{ purchaseMult: 0.5, touristTraffic: 3 }, { purchaseMult: 0.5 }]).purchaseMult).toBe(0.97);
  });

  it("logistics lowers purchase cost and spoilage; energy lowers the utility bill; ads with too many screens annoy locals", () => {
    expect(LOGISTICS.fx!(gs({ trucks: 8, cold: 2 }), 8).purchaseMult!).toBeLessThan(1);
    expect(LOGISTICS.fx!(gs({ trucks: 8, cold: 2 }), 8).spoilMult!).toBeLessThan(1);
    const base = mk();
    const withSolar = { ...structuredClone(base), ventures: { energy: gs({ solar: 10 }) } };
    expect(dailyOverhead(withSolar)).toBeLessThan(dailyOverhead(base));
    expect(ADS.fx!(gs({ screens: 6 }), 8).localTraffic!).toBe(1);
    expect(ADS.fx!(gs({ screens: 16 }), 8).localTraffic!).toBeLessThan(1);
    expect(HOTEL.fx!(gs({ rooms: 40 }), 8).touristTraffic ?? 1).toBeGreaterThanOrEqual(1);
  });
});

describe("pricing, seasons and markets", () => {
  const each = (spec: VentureSpec, assets: Record<string, number>, price: number): number => {
    const prices = Object.fromEntries(spec.prices.map((p) => [p.id, price]));
    return spec.day(gs(assets, prices), ctx()).revenue;
  };
  it("charging far above the tolerance loses money in every venture that has prices", () => {
    for (const spec of [LOGISTICS, ADS, HOTEL]) {
      const assets = BIG[spec.kind]!;
      expect(each(spec, assets, 1.5)).toBeLessThan(each(spec, assets, 1.2));
    }
  });

  it("seasons point the right way", () => {
    const d = (m: number) => Math.floor(Date.UTC(2027, m - 1, 10) / 86_400_000);
    expect(freightSeason(d(12))).toBeGreaterThan(freightSeason(d(6)));
    expect(travelSeason(d(8))).toBeGreaterThan(travelSeason(d(6)));
    expect(adEconomy(d(12))).toBeGreaterThan(adEconomy(d(2)));
  });

  it("the power price is a pure function of the date, and locking via PPA gives up a little expected value", () => {
    const start = Math.floor(Date.UTC(2027, 3, 1) / 86_400_000);
    expect(powerPrice(start + 10)).toBe(powerPrice(start + 10));
    let sum = 0;
    for (let i = 0; i < 365; i++) sum += powerPrice(start + i);
    const mean = sum / 365;
    expect(PPA_PRICE).toBeLessThan(mean);
    expect(PPA_PRICE).toBeGreaterThan(mean * 0.9);
  });

  it("more of an asset than the market can use adds cost but no revenue", () => {
    const small = LOGISTICS.day(gs({ trucks: 14 }), ctx());
    const huge = LOGISTICS.day(gs({ trucks: 30 }), ctx());
    expect(huge.revenue).toBe(small.revenue);
    expect(huge.cost).toBeGreaterThan(small.cost);
  });
});

describe("opening more than one of a kind (very high bar)", () => {
  const ready = (kind: string, extra = 0): MallState => {
    const s = apply(withGroup(), { type: "foundVenture", kind });
    (s.ventures as Record<string, GState>)[kind]!.profit = ALL_VENTURE_BY_KIND[kind]!.cost * 5 + extra;
    return s;
  };
  it("needs the latest one to have earned five times its opening fee, and a high mall level", () => {
    const kind = "hotel";
    const cost = ALL_VENTURE_BY_KIND[kind]!.cost;
    const s = ready(kind);
    const second = apply(s, { type: "foundVenture", kind });
    expect(s.funds - second.funds).toBe(cost * 3); // 第 2 間 ×3
    const ventures = second.ventures as Record<string, GState>;
    expect(Object.keys(ventures).sort()).toEqual(["hotel", "hotel#2"]);
    expect(ventures["hotel#2"]!.profit).toBe(-cost * 3);
    const short = ready(kind, -1);
    expect(fails(short, { type: "foundVenture", kind })).toMatch(/累計淨利/);
    const lowLevel = { ...structuredClone(s), level: 7 };
    expect(fails(lowLevel, { type: "foundVenture", kind })).toMatch(/Lv\.8/);
  });

  it("the third costs nine times, the fourth is refused, and the instances run independently", () => {
    const kind = "logistics";
    const cost = ALL_VENTURE_BY_KIND[kind]!.cost;
    let s = ready(kind);
    s = apply(s, { type: "foundVenture", kind });
    (s.ventures as Record<string, GState>)["logistics#2"]!.profit = cost * 5;
    const before = s.funds;
    s = apply(s, { type: "foundVenture", kind });
    expect(before - s.funds).toBe(cost * 9);
    (s.ventures as Record<string, GState>)["logistics#3"]!.profit = cost * 50;
    expect(fails(s, { type: "foundVenture", kind })).toMatch(/最多/);
    // 各自買資產、各自結算
    s = fund(s, "logistics#2");
    s = apply(s, { type: "ventureOps", kind: "logistics#2", assets: { trucks: 6 } });
    const v = s.ventures as Record<string, GState>;
    expect(v["logistics#2"]!.assets.trucks).toBe(6);
    expect(v.logistics!.assets.trucks ?? 0).toBe(0);
    const d = advanceTo(structuredClone(s), s.tick + 3 * DAY);
    const dv = d.ventures as Record<string, GState>;
    expect(dv["logistics#2"]!.hist.some((r) => r.revenue > 0)).toBe(true);
    expect(dv.logistics!.hist.every((r) => r.revenue === 0)).toBe(true);
  });

  it("the same asset in two instances still has capped mall effects", () => {
    const one = { ventures: { logistics: gs({ trucks: 30, cold: 3 }) } };
    const two = { ventures: { logistics: gs({ trucks: 30, cold: 3 }), "logistics#2": gs({ trucks: 30, cold: 3 }), "logistics#3": gs({ trucks: 30, cold: 3 }) } };
    expect(ventureFx(two).purchaseMult).toBeGreaterThanOrEqual(0.97);
    expect(ventureFx(two).spoilMult).toBeGreaterThanOrEqual(0.6);
    expect(ventureFx(two).spoilMult).toBeLessThanOrEqual(ventureFx(one).spoilMult);
  });

  it("staffing stays a single instance", () => {
    const s = apply(withGroup(), { type: "foundVenture", kind: "staffing" });
    expect(fails(s, { type: "foundVenture", kind: "staffing" })).toMatch(/已經開辦/);
  });
});

describe("group funds: each venture has its own cash and P&L, the group moves money between pockets", () => {
  const total = (s: MallState): number => s.funds + (s.group?.treasury ?? 0) + Object.values(s.ventures ?? {}).reduce((a, v) => a + ((v as GState).cash ?? 0), 0);

  it("founding a group opens a treasury; the venture earns and spends only its own cash", () => {
    const g = withGroup();
    expect(g.group?.treasury).toBe(0);
    const v = apply(g, { type: "foundVenture", kind: "hotel" });
    expect(cashOf(v, "hotel")).toBe(0);
    const funded = fund(v, "hotel", 1_200_000_000);
    expect(funded.funds).toBe(v.funds - 1_200_000_000);
    expect(cashOf(funded, "hotel")).toBe(1_200_000_000);
    const r0 = vOf(v, "hotel").assets.rooms ?? 0; // 開辦就有起始客房
    const withAssets = apply(funded, { type: "ventureOps", kind: "hotel", assets: { rooms: r0 + 10 } });
    expect(withAssets.funds).toBe(funded.funds); // 商場現金不受影響
    expect(cashOf(withAssets, "hotel")).toBe(1_200_000_000 - 10 * SPECS.hotel!.assets[0]!.cost);
    // 沒有撥錢的事業買不起資產
    expect(fails(v, { type: "ventureOps", kind: "hotel", assets: { rooms: r0 + 1 } })).toMatch(/資金不足/);
  });

  it("transfers are zero-sum, validated, and a negative venture balance cannot send money out", () => {
    const s = fund(apply(withGroup(), { type: "foundVenture", kind: "ads" }), "ads", 600_000_000);
    const t0 = total(s);
    const toTreasury = apply(s, { type: "groupTransfer", from: "ads", to: "treasury", amount: 240_000_000 });
    expect(total(toTreasury)).toBe(t0);
    expect(toTreasury.group!.treasury).toBe(240_000_000);
    expect(fails(s, { type: "groupTransfer", from: "ads", to: "ads", amount: 1 })).toMatch(/不能相同/);
    expect(fails(s, { type: "groupTransfer", from: "ads", to: "mall", amount: 0 })).toMatch(/正整數/);
    expect(fails(s, { type: "groupTransfer", from: "ads", to: "mall", amount: 1.5 })).toMatch(/正整數/);
    expect(fails(s, { type: "groupTransfer", from: "ads", to: "mall", amount: 720_000_000 })).toMatch(/不夠/);
    expect(fails(s, { type: "groupTransfer", from: "nope", to: "mall", amount: 1 })).toMatch(/不存在/);
    expect(fails(s, { type: "groupTransfer", from: "mall", to: "hotel", amount: 1 })).toMatch(/不存在/);
    const debt = structuredClone(s);
    (debt.ventures as Record<string, GState>).ads!.cash = -5;
    expect(fails(debt, { type: "groupTransfer", from: "ads", to: "mall", amount: 1 })).toMatch(/不夠/);
  });

  it("the opening fee comes from the treasury when it can pay, otherwise the mall; you can choose", () => {
    const def = ALL_VENTURE_BY_KIND.logistics!;
    let g = withGroup();
    g = apply(g, { type: "groupTransfer", from: "mall", to: "treasury", amount: def.cost + 5 });
    const viaTreasury = apply(g, { type: "foundVenture", kind: "logistics" });
    expect(viaTreasury.group!.treasury).toBe(5);
    expect(viaTreasury.funds).toBe(g.funds);
    const viaMall = apply(g, { type: "foundVenture", kind: "logistics", from: "mall" });
    expect(viaMall.group!.treasury).toBe(def.cost + 5);
    expect(g.funds - viaMall.funds).toBe(def.cost);
    expect(fails(g, { type: "foundVenture", kind: "logistics", from: "nope" as never })).toMatch(/出資方/);
  });

  it("moving money between pockets does not change the mall valuation", () => {
    const s = apply(withGroup(), { type: "foundVenture", kind: "energy" });
    const before = mallBookValue(s);
    const moved = apply(apply(s, { type: "groupTransfer", from: "mall", to: "treasury", amount: 3_600_000_000 }), { type: "groupTransfer", from: "treasury", to: "energy", amount: 2_400_000_000 });
    expect(mallBookValue(moved)).toBe(before);
  });

  it("a legacy group (no treasury) keeps the old behaviour and can be upgraded", () => {
    const s = apply(withGroup(), { type: "foundVenture", kind: "hotel" });
    const legacy = structuredClone(s);
    delete legacy.group!.treasury;
    delete (legacy.ventures as Record<string, GState>).hotel!.cash;
    // 舊事業買資產直接動商場現金
    const bought = apply(legacy, { type: "ventureOps", kind: "hotel", assets: { rooms: (vOf(legacy, "hotel").assets.rooms ?? 0) + 2 } });
    expect(legacy.funds - bought.funds).toBe(2 * SPECS.hotel!.assets[0]!.cost);
    expect(fails(legacy, { type: "groupTransfer", from: "mall", to: "hotel", amount: 1 })).toMatch(/資金分配制/);
    const up = apply(legacy, { type: "upgradeGroupFunds" });
    expect(up.group!.treasury).toBe(0);
    expect(cashOf(up, "hotel")).toBe(0);
    expect(fails(up, { type: "upgradeGroupFunds" })).toMatch(/已經是/);
  });

  it("each instance can be named, names are unique, and renaming works", () => {
    const g = withGroup();
    const a = apply(g, { type: "foundVenture", kind: "hotel", name: "湯之宿" });
    expect((a.ventures as Record<string, GState>).hotel!.name).toBe("湯之宿");
    expect(fails(g, { type: "foundVenture", kind: "hotel", name: "一二三四五六七八九十一二三四五六七" })).toMatch(/名稱/);
    (a.ventures as Record<string, GState>).hotel!.profit = ALL_VENTURE_BY_KIND.hotel!.cost * 5;
    expect(fails(a, { type: "foundVenture", kind: "hotel", name: "湯之宿" })).toMatch(/同名/);
    const b2 = apply(a, { type: "foundVenture", kind: "hotel", name: "山之宿" });
    expect(Object.keys(b2.ventures!).sort()).toEqual(["hotel", "hotel#2"]);
    expect((b2.ventures as Record<string, GState>)["hotel#2"]!.name).toBe("山之宿");
    expect(fails(b2, { type: "renameVenture", kind: "hotel", name: "山之宿" })).toMatch(/同名/);
    expect(fails(b2, { type: "renameVenture", kind: "nope", name: "x" })).toMatch(/找不到/);
    const c2 = apply(b2, { type: "renameVenture", kind: "hotel", name: "雪之宿" });
    expect((c2.ventures as Record<string, GState>).hotel!.name).toBe("雪之宿");
  });

  it("daily income goes to the venture's own cash, not the mall's", () => {
    const base = open("logistics", { trucks: 8 });
    const d = advanceTo(structuredClone(base), base.tick + 3 * DAY);
    const v = (d.ventures as Record<string, GState>).logistics!;
    expect(v.cash).toBe(cashOf(base, "logistics") + v.hist.reduce((a, r) => a + r.revenue - r.cost, 0));
  });
});
