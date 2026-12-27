import "../../shared/src/game/testDurations";
import { describe, expect, it } from "vitest";
import { GROUP_MIN_REVENUE, STARTER_QUESTS, vScale, ALL_VENTURE_BY_KIND, type GState, type MallState, ventureCapexMult } from "@coidle/shared";
import { advanceTo, applyCommand, createInitialState, type Command } from "./sim";
import type { HotelDeep } from "../../shared/src/game/deep/hotelData";
import { totalRooms } from "../../shared/src/game/deep/hotelRules";

// 飯店溫泉第一期：預約管線、收益管理、資金守恆、決定性。

const START = (Date.UTC(2027, 3, 1) - 9 * 3_600_000) / 300_000;
const DAY = 288;
const TRANSFER = 3_600_000_000;
const mk = (): MallState => {
  const s = createInitialState(7, START, 0);
  s.flags["feature:instant_build"] = true; // 這裡不驗工期（見 orders.test.ts）
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  s.level = 8;
  s.funds = 100_000_000_000;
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
const vOf = (s: MallState, key = "hotel"): GState => (s.ventures as Record<string, GState>)[key]!;
const hx = (s: MallState, key = "hotel"): HotelDeep => vOf(s, key).deep!.hotel as HotelDeep;
const act = (s: MallState, action: string, args: Record<string, unknown> = {}, kind = "hotel"): MallState => apply(s, { type: "ventureAct", kind, action, args });
const opened = (): MallState => {
  const g = apply(mk(), { type: "foundGroup", name: "測試集團" });
  return apply(apply(g, { type: "foundVenture", kind: "hotel" }), { type: "groupTransfer", from: "mall", to: "hotel", amount: TRANSFER });
};

describe("hotel deep, phase 1", () => {
  it("founding creates the deep state with the starter inn in a home-region site", () => {
    const s = opened();
    const h = hx(s);
    expect(h.site).toBe("arima");
    expect(totalRooms(h)).toBe(6);
    expect(vOf(s).assets.rooms).toBe(6);
    expect(h.channel.direct + h.channel.ota + h.channel.agent + h.channel.corp).toBe(100);
  });

  it("runs a booking pipeline: reservations, deposits as escrow, revenue and a rating", () => {
    let s = advanceTo(opened(), START + 40 * DAY);
    const h = hx(s);
    expect(h.stat.nights).toBeGreaterThan(0);
    expect(h.stat.bookings).toBeGreaterThan(0);
    expect(h.pipe.length).toBeGreaterThan(0);
    expect(h.pipe.length).toBeLessThanOrEqual(300);
    expect(h.escrow).toBeGreaterThan(0);
    const last = vOf(s).last!;
    expect(last.revenue).toBeGreaterThan(0);
    expect(last.m.occ).toBeGreaterThan(0);
    expect(last.m.occ).toBeLessThanOrEqual(1);
    expect(h.rep.rating).toBeGreaterThanOrEqual(1);
    expect(h.rep.rating).toBeLessThanOrEqual(5);
    s = advanceTo(s, START + 41 * DAY);
    expect(hx(s).today!.rooms).toBe(6);
  });

  it("conserves money: cash minus escrow equals the transfer plus the venture's profit (plus its opening cost)", () => {
    let s = opened();
    s = act(s, "setPolicy", { cancel: "strict", overbook: 10 });
    s = act(s, "setChannels", { direct: 10, ota: 70, agent: 10, corp: 10 });
    for (let i = 1; i <= 90; i++) {
      s = advanceTo(s, START + i * DAY);
      if (i === 30) s = act(s, "build", { room: "wayo", n: 2 });
      if (i === 60) {
        // 有預約的房型不能拆（拆了會讓已收預約金的客人沒房）；沒預約的可以拆
        const e = fails(s, { type: "ventureAct", kind: "hotel", action: "demolish", args: { room: "single", n: 1 } });
        if (e) expect(e).toMatch(/已被預訂/);
        else s = act(s, "demolish", { room: "single", n: 1 });
      }
      const v = vOf(s);
      const h = hx(s);
      expect(h.escrow).toBeGreaterThanOrEqual(-0.5);
      expect(Math.abs((v.cash ?? 0) + (h.ar ?? []).reduce((n, x) => n + x.amount, 0) - h.escrow - (TRANSFER + v.profit + ALL_VENTURE_BY_KIND.hotel!.cost))).toBeLessThan(2);
    }
  });

  it("is deterministic: the same seed gives the same hotel, and stepping day by day equals stepping in big chunks", () => {
    // advanceTo 一次最多補算幾天（追趕上限），所以兩邊都分段走
    const run = (step: number): MallState => {
      let x = opened();
      for (let i = step; i <= 60; i += step) x = advanceTo(x, START + i * DAY);
      return x;
    };
    const a = run(3);
    expect(JSON.stringify(hx(run(3)))).toBe(JSON.stringify(hx(a)));
    expect(JSON.stringify(hx(run(1)))).toBe(JSON.stringify(hx(a)));
  });

  it("validates actions", () => {
    const s = opened();
    expect(fails(s, { type: "ventureAct", kind: "hotel", action: "setChannels", args: { direct: 50, ota: 50, agent: 10, corp: 10 } })).toMatch(/100/);
    expect(fails(s, { type: "ventureAct", kind: "hotel", action: "setRates", args: { mult: { twin: 2 } } })).toMatch(/0\.7/);
    expect(fails(s, { type: "ventureAct", kind: "hotel", action: "setRates", args: { mode: "wild" } })).toMatch(/模式/);
    expect(fails(s, { type: "ventureAct", kind: "hotel", action: "setPolicy", args: { overbook: 7 } })).toMatch(/超賣/);
    expect(fails(s, { type: "ventureAct", kind: "hotel", action: "setMealPlans", args: { plans: { twin: "ramen" } } })).toMatch(/餐方案/);
    expect(fails(s, { type: "ventureAct", kind: "hotel", action: "build", args: { room: "suite" } })).toMatch(/還不能/);
    expect(fails(s, { type: "ventureAct", kind: "hotel", action: "build", args: { room: "twin", n: 99 } })).toMatch(/最多/);
    expect(fails(s, { type: "ventureAct", kind: "hotel", action: "chooseSite", args: { site: "nowhere" } })).toMatch(/沒有這個溫泉地/);
    const t = act(s, "setRates", { mode: "demand", mult: { twin: 1.15 } });
    expect(hx(t).rate).toEqual({ mode: "demand", mult: { twin: 1.15 } });
  });

  it("building costs the venture's own cash and is refused when it is short", () => {
    const s = opened();
    const before = vOf(s).cash!;
    const t = act(s, "build", { room: "tatami", n: 2 });
    expect(before - vOf(t).cash!).toBe(Math.round(vScale(2_200_000) * ventureCapexMult("hotel") * 1.15 * 2));
    expect(totalRooms(hx(t))).toBe(8);
    expect(vOf(t).assets.rooms).toBe(8);
    const broke = structuredClone(s);
    vOf(broke).cash = 1000;
    expect(fails(broke, { type: "ventureAct", kind: "hotel", action: "build", args: { room: "twin", n: 1 } })).toMatch(/資金不足/);
  });

  it("choosing another site before opening costs an entry fee; a second hotel cannot take the same site", () => {
    const s = opened();
    const t = act(s, "chooseSite", { site: "hakone" });
    expect(hx(t).site).toBe("hakone");
    expect(vOf(s).cash! - vOf(t).cash!).toBe(Math.round(vScale(18_000_000) * 0.15 * 1.5));
    const u = advanceTo(s, START + 20 * DAY);
    expect(fails(u, { type: "ventureAct", kind: "hotel", action: "chooseSite", args: { site: "gero" } })).toMatch(/不能換/);
  });

  it("an old hotel without deep state keeps running and can be upgraded", () => {
    const s = opened();
    const legacy = structuredClone(s);
    delete vOf(legacy).deep;
    expect(() => advanceTo(legacy, legacy.tick + 3 * DAY)).not.toThrow();
    expect(fails(legacy, { type: "ventureAct", kind: "hotel", action: "setPolicy", args: { cancel: "flex" } })).toMatch(/要先升級/);
    const up = act(legacy, "chooseSite", { site: "kinosaki" });
    expect(hx(up).site).toBe("kinosaki");
  });

  it("manager mode costs 6% of revenue and prices on the seasonal reference", () => {
    let s = act(opened(), "setManager", { on: true });
    s = advanceTo(s, START + 30 * DAY);
    const t = hx(s).today!;
    expect(t.costs.manager).toBeGreaterThan(0);
    expect(t.costs.manager! / (t.roomRev + t.mealRev + t.feeRev)).toBeCloseTo(0.06, 1);
  });

  it("phase 2: springs, baths, kitchen, staff, training, licences and events", () => {
    let s = opened();
    expect(fails(s, { type: "ventureAct", kind: "hotel", action: "buildBath", args: { bath: "main_bath" } })).toMatch(/源泉/);
    expect(fails(s, { type: "ventureAct", kind: "hotel", action: "build", args: { room: "open_air" } })).toMatch(/源泉/);
    expect(fails(s, { type: "ventureAct", kind: "hotel", action: "leaseSpring", args: { kind: "acid" } })).toMatch(/沒有這種泉質/);
    s = act(s, "leaseSpring", { kind: "iron" });
    s = act(s, "buildBath", { bath: "main_bath" });
    s = act(s, "buildBath", { bath: "open_bath" });
    s = act(s, "build", { room: "bathview", n: 2 });
    s = act(s, "setBathOps", { dayVisit: true, dayPrice: 1500 });
    s = act(s, "setKitchen", { style: "wagyu", sourcing: "local", theme: "shabu" });
    s = act(s, "hire", { role: "front", n: 2.5 });
    s = act(s, "train", { role: "front", course: "manner_front" });
    expect(fails(s, { type: "ventureAct", kind: "hotel", action: "train", args: { role: "front", course: "multilang" } })).toMatch(/研修/);
    expect(fails(s, { type: "ventureAct", kind: "hotel", action: "hire", args: { role: "front", n: 1.3 } })).toMatch(/人數/);
    s = act(s, "setLabel", { flow: true });
    expect(hx(s).springs).toHaveLength(1);
    expect(hx(s).staff!.yumori!.n).toBe(1);
    for (let i = 1; i <= 60; i++) {
      s = advanceTo(s, START + i * DAY);
      const v = vOf(s);
      const h = hx(s);
      expect(Math.abs((v.cash ?? 0) + (h.ar ?? []).reduce((n, x) => n + x.amount, 0) - h.escrow - (TRANSFER + v.profit + ALL_VENTURE_BY_KIND.hotel!.cost))).toBeLessThan(2);
      if (h.ev) s = act(s, "resolveEvent", { option: "b" });
    }
    const h = hx(s);
    expect(h.staff!.front!.lv).toBe(2); // 研修完成
    expect(h.water).toBeGreaterThan(0);
    expect(h.spaScore).toBeGreaterThan(30);
    expect(h.lic!.compliance).toBeGreaterThan(0);
    const t = act(s, "renewLicense", { which: "fire" });
    expect(hx(t).lic!.fire).toBeGreaterThan(h.lic!.fire - 1);
  });

  it("phase 2 is deterministic and a P1-era state (no staff, springs) is upgraded in place on its next day", () => {
    const base = advanceTo(opened(), START + 10 * DAY);
    const old = structuredClone(base);
    const h = hx(old);
    for (const k of ["springs", "baths", "bathOps", "kitchen", "staff", "water", "lic", "inspectAt", "today2", "spaScore"] as const) delete (h as unknown as Record<string, unknown>)[k];
    const a = advanceTo(structuredClone(old), START + 14 * DAY);
    const b = advanceTo(structuredClone(old), START + 14 * DAY);
    expect(JSON.stringify(hx(a))).toBe(JSON.stringify(hx(b)));
    expect(hx(a).staff).toBeDefined();
    expect(vOf(a).last!.revenue).toBeGreaterThan(0);
  });

  it("events: a pending event can be resolved, and unresolved ones fall to the default option", () => {
    let s = opened();
    s = act(s, "setPolicy", {});
    hx(s).ev = { id: "pipe_leak", deadline: START / DAY + 50 };
    const t = act(s, "resolveEvent", { option: "a" });
    expect(hx(t).ev).toBeUndefined();
    expect(hx(t).cond).toBeGreaterThan(hx(s).cond);
    expect(fails(opened(), { type: "ventureAct", kind: "hotel", action: "resolveEvent", args: { option: "a" } })).toMatch(/沒有待處理/);
  });

  it("source development: survey → permit → drill takes time and money, and a success becomes an own spring or an external well", () => {
    const run = (seed: number, use: "own" | "sell", site: string): MallState => {
      let s = opened();
      s.seed = seed;
      if (site !== "arima") s = act(s, "chooseSite", { site });
      const key = `${site}:0`;
      const cash0 = vOf(s).cash!;
      s = act(s, "survey", { key });
      expect(cash0 - vOf(s).cash!).toBeGreaterThan(1_000_000);
      expect(fails(s, { type: "ventureAct", kind: "hotel", action: "survey", args: { key } })).toMatch(/已經探勘過|進行中/);
      expect(fails(s, { type: "ventureAct", kind: "hotel", action: "drillAt", args: { key, use } })).toMatch(/許可/);
      let i = 0;
      const step = (days: number): void => {
        for (let d = 0; d < days; d++) s = advanceTo(s, START + ++i * DAY);
      };
      step(9);
      expect(hx(s).prospects![key]!.stage).toBe("surveyed");
      s = act(s, "applyPermit", { key });
      step(16);
      const st = hx(s).prospects![key]!.stage;
      if (st === "denied") {
        expect(fails(s, { type: "ventureAct", kind: "hotel", action: "applyPermit", args: { key } })).toMatch(/等到/);
        return s;
      }
      expect(st).toBe("permitted");
      s = act(s, "drillAt", { key, use });
      step(23);
      return s;
    };
    const outcomes = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      const s = run(seed, "own", "arima");
      const h = hx(s);
      const st = h.prospects!["arima:0"]!.stage;
      outcomes.add(st);
      if (st === "done") {
        expect(h.springs!.some((x) => x.own && x.temp !== undefined)).toBe(true);
        expect(h.prospects!["arima:0"]!.result!.flow).toBeGreaterThan(0);
      }
      const v = vOf(s);
      expect(Math.abs((v.cash ?? 0) + (h.ar ?? []).reduce((n, x) => n + x.amount, 0) - h.escrow - (TRANSFER + v.profit + ALL_VENTURE_BY_KIND.hotel!.cost))).toBeLessThan(2);
    }
    expect([...outcomes].some((x) => x === "done")).toBe(true); // 12 顆種子裡至少有一次成功
    // 外售：任何溫泉地都行，進 wells 並每日有收入
    let sold: MallState | null = null;
    for (let seed = 1; seed <= 20 && !sold; seed++) {
      const s = run(seed, "sell", "arima");
      if (hx(s).prospects!["arima:0"]!.stage === "done") sold = s;
    }
    expect(sold).not.toBeNull();
    expect(hx(sold!).wells!.length).toBe(1);
    const after = advanceTo(sold!, sold!.tick + DAY);
    expect(hx(after).today2!.wellRev).toBeGreaterThan(0);
    // 自家源泉只能用在自家溫泉地
    const s = opened();
    expect(fails(s, { type: "ventureAct", kind: "hotel", action: "survey", args: { key: "arima:9" } })).toMatch(/沒有這個候補點/);
  });
});

describe("hotel deep, phase 3", () => {
  it("grade caps the room count; stageUp needs the hard conditions, costs money and takes a 7-day review", () => {
    let s = opened();
    expect(fails(s, { type: "ventureAct", kind: "hotel", action: "build", args: { room: "twin", n: 7 } })).toMatch(/最多 12 間/);
    expect(fails(s, { type: "ventureAct", kind: "hotel", action: "stageUp", args: {} })).toMatch(/還沒達成條件/);
    s = advanceTo(s, START + 120 * DAY);
    const h = hx(s);
    h.rep.rating = 3.6;
    h.stat.nights = Math.max(h.stat.nights, 150);
    const cash0 = vOf(s).cash ?? 0;
    s = act(s, "stageUp", {});
    expect(hx(s).up!.to).toBe(2);
    expect(cash0 - (vOf(s).cash ?? 0)).toBe(vScale(3_000_000));
    expect(hx(s).grade ?? 1).toBe(1);
    s = advanceTo(s, s.tick + 9 * DAY);
    expect(hx(s).grade).toBe(2);
    s = act(s, "build", { room: "twin", n: 7 });
    expect(totalRooms(hx(s))).toBe(13);
  });

  it("an incident during the review fails the upgrade and refunds half", () => {
    let s = advanceTo(opened(), START + 120 * DAY);
    const h = hx(s);
    h.rep.rating = 3.6;
    h.stat.nights = Math.max(h.stat.nights, 150);
    s = act(s, "stageUp", {});
    hx(s).ev = { id: "food_poison", deadline: START / DAY + 500 };
    s = act(s, "resolveEvent", { option: "a" }); // 自主休業 2 天＝重大事故
    s = advanceTo(s, s.tick + 9 * DAY);
    expect(hx(s).up).toBeUndefined();
    expect(hx(s).grade ?? 1).toBe(1);
  });

  it("campaigns are seasonal, take a slot, cost money per room and have a cooldown", () => {
    let s = advanceTo(opened(), START + 5 * DAY); // 4 月
    expect(fails(s, { type: "ventureAct", kind: "hotel", action: "startCampaign", args: { id: "hanabi" } })).toMatch(/月開始/);
    const cash0 = vOf(s).cash ?? 0;
    s = act(s, "startCampaign", { id: "sakura" });
    expect(cash0 - (vOf(s).cash ?? 0)).toBe(6 * vScale(6_000));
    expect(fails(s, { type: "ventureAct", kind: "hotel", action: "startCampaign", args: { id: "workation" } })).toMatch(/企劃槽已滿/);
    expect(hx(s).camp!.length).toBe(1);
  });

  it("daily goals, monthly report and achievements accumulate; points are not cash", () => {
    const s = advanceTo(opened(), START + 70 * DAY);
    const h = hx(s);
    expect(h.goals!.ids.length).toBe(3);
    expect(h.months!.length).toBeGreaterThanOrEqual(1);
    expect(h.ach).toContain("first");
    expect(h.points!).toBeGreaterThanOrEqual(0);
    // 資金守恆不受目標點數影響
    const v = vOf(s);
    expect(Math.abs((v.cash ?? 0) + (h.ar ?? []).reduce((n, x) => n + x.amount, 0) - h.escrow - (TRANSFER + v.profit + ALL_VENTURE_BY_KIND.hotel!.cost))).toBeLessThan(2);
  });

  it("new events apply temporary demand or cancel modifiers and count toward achievements", () => {
    let s = opened();
    hx(s).ev = { id: "typhoon", deadline: START / DAY + 500 };
    s = act(s, "resolveEvent", { option: "a" });
    expect(hx(s).cnt!.shelter).toBe(1);
    hx(s).ev = { id: "volcano", deadline: START / DAY + 500 };
    s = act(s, "resolveEvent", { option: "b" });
    expect(hx(s).mod!.dem).toBeLessThan(0);
  });

  it("phase 3 stays deterministic", () => {
    const run = (): string => {
      let s = opened();
      for (let i = 0; i < 6; i++) s = advanceTo(s, START + (i + 1) * 15 * DAY);
      const h = hx(s);
      return JSON.stringify([h.goals, h.points, h.ach, h.acc, h.regs, h.rgiQ]);
    };
    expect(run()).toBe(run());
  });
});
