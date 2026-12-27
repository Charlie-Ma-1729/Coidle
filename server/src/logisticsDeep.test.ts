import "../../shared/src/game/testDurations";
import { describe, expect, it } from "vitest";
import { GROUP_MIN_REVENUE, STARTER_QUESTS, type GState, type MallState, vScale, ventureCapexMult } from "@coidle/shared";
import { advanceTo, applyCommand, createInitialState, type Command } from "./sim";
import { lgOf } from "./sim/deep/logistics";

const START = (Date.UTC(2027, 3, 1) - 9 * 3_600_000) / 300_000;
const DAY = 288;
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
const failsAct = (s: MallState, action: string, args: Record<string, unknown> = {}): string | null => {
  const r = applyCommand(s, { type: "ventureAct", kind: "logistics", action, args });
  return r.ok ? null : r.error;
};
const vOf = (s: MallState, key = "logistics"): GState => (s.ventures as Record<string, GState>)[key]!;
const act = (s: MallState, action: string, args: Record<string, unknown> = {}): MallState => apply(s, { type: "ventureAct", kind: "logistics", action, args });
const opened = (): MallState => {
  const g = apply(mk(), { type: "foundGroup", name: "測試集團" });
  return apply(apply(g, { type: "foundVenture", kind: "logistics" }), { type: "groupTransfer", from: "mall", to: "logistics", amount: 3_600_000_000 });
};

describe("logistics deep venture (phase 1)", () => {
  it("a new venture gets the dispatch system; buying and selling go through the venture's own wallet", () => {
    let s = opened();
    expect(lgOf(vOf(s))).toBeDefined();
    const cash0 = vOf(s).cash!;
    const funds0 = s.funds;
    s = act(s, "fleet", { id: "trucks", n: 4 });
    s = act(s, "fleet", { id: "reefer", n: 2 });
    expect(vOf(s).assets.trucks).toBe(4);
    expect(lgOf(vOf(s))!.fleet.reefer).toBe(2);
    expect(vOf(s).cash).toBe(cash0 - (4 * vScale(2_400_000) + 2 * vScale(3_600_000)) * ventureCapexMult("logistics"));
    expect(s.funds).toBe(funds0);
    const sold = act(s, "fleet", { id: "reefer", n: 1 });
    expect(vOf(sold).cash!).toBeGreaterThan(vOf(s).cash!);
    expect(vOf(sold).cash!).toBeLessThan(vOf(s).cash! + vScale(3_600_000) * 0.5);
  });

  it("refuses bad input, locked things and overspending", () => {
    const s = act(opened(), "fleet", { id: "trucks", n: 2 });
    expect(failsAct(s, "fleet", { id: "trailer", n: 1 })).toMatch(/許可/);
    expect(failsAct(s, "fleet", { id: "van", n: -1 })).toMatch(/數量/);
    expect(failsAct(s, "fleet", { id: "van", n: 999 })).toMatch(/最多/);
    expect(failsAct(s, "route", { id: "r_city", open: true })).toMatch(/營業所|許可/);
    expect(failsAct(s, "route", { id: "rk_osaka", price: 3 })).toMatch(/倍率/);
    expect(failsAct(s, "policy", { hedge: 5 })).toMatch(/避險/);
    const poor = structuredClone(s);
    vOf(poor).cash = 1000;
    expect(failsAct(poor, "fleet", { id: "trucks", n: 9 })).toMatch(/資金不足/);
  });

  it("opening a route charges its fee once, from the venture's cash", () => {
    const s = opened();
    const c0 = vOf(s).cash!;
    const t = act(s, "route", { id: "rk_hanshin", open: true });
    expect(vOf(t).cash).toBe(c0 - vScale(150_000));
    expect(lgOf(vOf(t))!.routes.rk_hanshin!.open).toBe(true);
    const u = act(t, "route", { id: "rk_hanshin", open: true });
    expect(vOf(u).cash).toBe(vOf(t).cash);
  });

  it("runs days deterministically and earns revenue from outside", () => {
    let s = opened();
    s = act(s, "fleet", { id: "trucks", n: 6 });
    s = act(s, "fleet", { id: "reefer", n: 2 });
    s = act(s, "route", { id: "rk_hanshin", open: true });
    const a = advanceTo(structuredClone(s), START + 10 * DAY);
    const b = advanceTo(structuredClone(s), START + 10 * DAY);
    expect(vOf(a).hist).toEqual(vOf(b).hist);
    expect(lgOf(vOf(a))).toEqual(lgOf(vOf(b)));
    const last = vOf(a).last!;
    expect(last.revenue).toBeGreaterThan(0);
    expect(last.m.ontime).toBeGreaterThan(0.5);
    expect(lgOf(vOf(a))!.trips).toBeGreaterThan(0);
  });

  it("catching up in one go equals stepping day by day", () => {
    let s = opened();
    s = act(s, "fleet", { id: "trucks", n: 4 });
    const one = advanceTo(structuredClone(s), START + 6 * DAY);
    let step = structuredClone(s);
    for (let d = 1; d <= 6; d++) step = advanceTo(step, START + d * DAY);
    expect(vOf(one).hist).toEqual(vOf(step).hist);
  });

  it("an old venture without deep state keeps the old formula until upgraded", () => {
    const s = act(opened(), "fleet", { id: "trucks", n: 4 });
    const old = structuredClone(s);
    delete vOf(old).deep;
    const oldDays = advanceTo(structuredClone(old), START + 3 * DAY);
    expect(vOf(oldDays).deep).toBeUndefined();
    expect(vOf(oldDays).last!.revenue).toBeGreaterThan(0);
    expect(failsAct(old, "fleet", { id: "van", n: 1 })).toMatch(/升級/);
    const up = act(old, "upgrade");
    expect(lgOf(vOf(up))).toBeDefined();
    expect(vOf(up).assets.trucks).toBe(4);
    expect(failsAct(up, "upgrade")).toMatch(/已經/);
    expect(() => advanceTo(up, START + 3 * DAY)).not.toThrow();
  });

  it("the venture's cash moves only by its own profit (no other path in or out)", () => {
    let s = opened();
    s = act(s, "fleet", { id: "trucks", n: 6 });
    const after = advanceTo(structuredClone(s), START + 5 * DAY);
    expect(vOf(after).cash! - vOf(s).cash!).toBeCloseTo(vOf(after).profit - vOf(s).profit, 0);
  });

  it("an event can be resolved with an option, and an ignored one falls to its default", () => {
    let s = opened();
    s = act(s, "fleet", { id: "trucks", n: 6 });
    lgOf(vOf(s))!.ev = { id: "cargo_claim", deadline: Math.floor(START / DAY) + 100 };
    const t = act(s, "event", { option: "pay" });
    expect(lgOf(vOf(t))!.ev).toBeUndefined();
    expect(failsAct(t, "event", { option: "pay" })).toMatch(/沒有待處理/);
    const ignored = structuredClone(s);
    lgOf(vOf(ignored))!.ev = { id: "cargo_claim", deadline: 0 };
    const after = advanceTo(ignored, START + 2 * DAY);
    expect(lgOf(vOf(after))!.ev?.id).not.toBe("cargo_claim");
  });

  it("zone management: bases cost money and need permits; hub, priority and permit applications work", () => {
    let s = opened();
    const c0 = vOf(s).cash!;
    expect(failsAct(s, "base", { region: "kanto" })).toMatch(/許可 P4/);
    expect(failsAct(s, "base", { region: "chugoku" })).toMatch(/沒有可跑/);
    s = act(s, "base", { region: "chubu" });
    expect(vOf(s).cash).toBe(c0 - vScale(3_000_000));
    expect(lgOf(vOf(s))!.bases).toEqual(["kinki", "chubu"]);
    expect(lgOf(vOf(s))!.qual!.chubu!.grade).toBe("D");
    expect(failsAct(s, "base", { region: "chubu" })).toMatch(/已經/);
    s = act(s, "route", { id: "r_karuizawa", open: true });
    expect(failsAct(s, "base", { region: "chubu", close: true })).toMatch(/路線|重心/);
    s = act(s, "hub", { region: "chubu" });
    expect(lgOf(vOf(s))!.region).toBe("chubu");
    expect(failsAct(s, "hub", { region: "kanto" })).toMatch(/營業所/);
    s = act(s, "zone", { region: "kinki", priority: 1.3 });
    expect(lgOf(vOf(s))!.zonePri!.kinki).toBe(1.3);
    expect(failsAct(s, "zone", { region: "kinki", priority: 3 })).toMatch(/優先度/);
    // 許可：一階一階，要付費、等天數
    expect(failsAct(s, "permit", { to: 5 })).toMatch(/一階/);
    const c1 = vOf(s).cash!;
    vOf(s).xp = { ...vOf(s).xp, freight: 100, storage: 100 };
    s = act(s, "permit", { to: 4 });
    expect(vOf(s).cash).toBe(c1 - vScale(12_000_000));
    expect(failsAct(s, "permit", { to: 5 })).toMatch(/一階|申請中/);
    const done = advanceTo(structuredClone(s), START + 7 * DAY);
    expect(lgOf(vOf(done))!.permit).toBe(4);
    expect(lgOf(vOf(done))!.permitUntil).toBeUndefined();
    const t = act(done, "base", { region: "kanto" });
    expect(lgOf(vOf(t))!.bases).toContain("kanto");
  });

  it("a regional route with a base earns from regional shippers", () => {
    let s = opened();
    vOf(s).xp = { ...vOf(s).xp, freight: 100, storage: 100 };
    s = act(s, "permit", { to: 4 });
    s = advanceTo(s, START + 7 * DAY);
    s = act(s, "base", { region: "kanto" });
    s = act(s, "fleet", { id: "trucks", n: 16 });
    s = act(s, "fleet", { id: "van", n: 8 });
    s = act(s, "route", { id: "r_city", open: true });
    s = act(s, "route", { id: "r_tama", open: true });
    const after = advanceTo(s, START + 12 * DAY);
    const routes = lgOf(vOf(after))!.today!.routes;
    expect(routes.r_city?.p ?? 0).toBeGreaterThan(0);
  });
});

describe("logistics base fleets and qualification (phase 3)", () => {
  it("dispatch moves vehicles between bases for a fee, with travel days; stationing is switched on by the first dispatch", () => {
    let s = opened();
    vOf(s).xp = { ...vOf(s).xp, freight: 100, storage: 100 };
    s = act(s, "permit", { to: 4 });
    s = advanceTo(s, START + 7 * DAY);
    s = act(s, "base", { region: "kanto" });
    s = act(s, "fleet", { id: "trucks", n: 4 });
    s = act(s, "fleet", { id: "van", n: 3 });
    expect(lgOf(vOf(s))!.home).toBeUndefined();
    expect(failsAct(s, "dispatch", { id: "van", from: "kinki", to: "tohoku", n: 1 })).toMatch(/營業所/);
    expect(failsAct(s, "dispatch", { id: "van", from: "kinki", to: "kinki", n: 1 })).toMatch(/同一個/);
    expect(failsAct(s, "dispatch", { id: "van", from: "kinki", to: "kanto", n: 9 })).toMatch(/只有/);
    const c0 = vOf(s).cash!;
    s = act(s, "dispatch", { id: "van", from: "kinki", to: "kanto", n: 2 });
    expect(vOf(s).cash!).toBeLessThan(c0);
    const st = lgOf(vOf(s))!;
    expect(st.moving).toHaveLength(1);
    expect(st.moving![0]!.n).toBe(2);
    // 途中的車不能再調、也不算在營運重心
    expect(failsAct(s, "dispatch", { id: "van", from: "kinki", to: "kanto", n: 2 })).toMatch(/只有/);
    // 還有車常駐／在路上時不能關營業所
    expect(failsAct(s, "base", { region: "kanto", close: true })).toMatch(/常駐|路線/);
    const after = advanceTo(structuredClone(s), START + 14 * DAY);
    const st2 = lgOf(vOf(after))!;
    expect(st2.moving).toHaveLength(0);
    expect(st2.home!.kanto!.van).toBe(2);
    // 改營運重心時，車不會跟著搬家
    const hub = act(after, "hub", { region: "kanto" });
    const st3 = lgOf(vOf(hub))!;
    expect(st3.home!.kinki!.trucks).toBe(4);
    expect(st3.home!.kanto!.van).toBe(2);
  });

  it("a day of the venture records qualification per base and trips by region", () => {
    let s = opened();
    s = act(s, "fleet", { id: "trucks", n: 6 });
    const after = advanceTo(s, START + 30 * DAY);
    const q = lgOf(vOf(after))!.qual!.kinki!;
    expect(q.trips).toBeGreaterThan(0);
    expect(["D", "C", "B", "A"]).toContain(q.grade);
    expect(q.pts).toBeGreaterThan(0);
  });
});

describe("logistics growth line (phase 4): tech, permits, contracts, outsourcing", () => {
  it("permit P4 needs freight experience; later steps need techs, holding time and no accidents", () => {
    let s = opened();
    expect(failsAct(s, "permit", { to: 4 })).toMatch(/專精/);
    vOf(s).xp = { freight: 40, storage: 0 };
    s = act(s, "permit", { to: 4 });
    s = advanceTo(s, START + 7 * DAY);
    lgOf(vOf(s))!.rep = 90;
    expect(failsAct(s, "permit", { to: 5 })).toMatch(/專精/);
    const st = lgOf(vOf(s))!;
    st.permit = 6;
    st.permitAt = Math.floor(START / DAY) + 5;
    vOf(s).xp = { freight: 400, storage: 400 };
    st.trips = 30_000;
    st.rep = 90;
    s.level = 10;
    expect(failsAct(s, "permit", { to: 7 })).toMatch(/技術/);
    st.tech = ["recorder", "eco", "ev", "wms", "gps", "portal"];
    s = act(s, "permit", { to: 7 });
    expect(lgOf(vOf(s))!.permitUntil!.to).toBe(7);
  });

  it("researching a tech costs money and days, one at a time, and applies when done", () => {
    let s = opened();
    const c0 = vOf(s).cash!;
    expect(failsAct(s, "tech", { id: "nope" })).toMatch(/沒有/);
    expect(failsAct(s, "tech", { id: "autowh" })).toMatch(/P7/);
    s = act(s, "tech", { id: "gps" });
    expect(vOf(s).cash!).toBe(c0 - vScale(4_000_000));
    expect(failsAct(s, "tech", { id: "wms" })).toMatch(/研發中/);
    const done = advanceTo(s, START + 6 * DAY);
    expect(lgOf(vOf(done))!.tech).toContain("gps");
    expect(failsAct(done, "tech", { id: "gps" })).toMatch(/已經/);
    expect(() => act(done, "tech", { id: "wms" })).not.toThrow();
  });

  it("long contracts guarantee trips at a fixed price, cap by permit and penalize shortfalls", () => {
    let s = opened();
    s = act(s, "fleet", { id: "trucks", n: 6 });
    s = act(s, "fleet", { id: "van", n: 4 });
    s = act(s, "route", { id: "rk_hanshin", open: true });
    s = advanceTo(s, START + 30 * DAY);
    const st = lgOf(vOf(s))!;
    st.rep = 80;
    s = act(s, "fleet", { id: "reefer", n: 3 });
    s = act(s, "route", { id: "rk_kyoto", open: true });
    s = act(s, "contract", { op: "sign", id: "sup:sea_asaichi|rk_osaka", days: 30 });
    expect(failsAct(s, "contract", { op: "sign", id: "sup:sea_asaichi|rk_osaka", days: 30 })).toMatch(/已經/);
    s = act(s, "contract", { op: "sign", id: "sup:meat_maru|rk_osaka", days: 60 });
    s = act(s, "contract", { op: "sign", id: "sup:prod_market|rk_kyoto", days: 60 });
    expect(lgOf(vOf(s))!.contracts).toHaveLength(3);
    expect(failsAct(s, "contract", { op: "sign", id: "sup:prod_market|rk_osaka", days: 60 })).toMatch(/已滿/);
    const c1 = vOf(s).cash!;
    s = act(s, "contract", { op: "renew", id: "sup:meat_maru|rk_osaka", days: 30 });
    expect(lgOf(vOf(s))!.contracts!.find((x) => x.id === "sup:meat_maru|rk_osaka")!.until - lgOf(vOf(s))!.contracts![1]!.since).toBe(90);
    const cut = act(s, "contract", { op: "cut", id: "sup:prod_market|rk_kyoto" });
    expect(vOf(cut).cash!).toBeLessThan(c1);
    expect(lgOf(vOf(cut))!.contracts).toHaveLength(2);
    const run = advanceTo(s, START + 40 * DAY);
    expect(lgOf(vOf(run))!.contracts!.length).toBeLessThanOrEqual(3);
    expect(vOf(run).last!.revenue).toBeGreaterThan(0);
    expect(failsAct(s, "contract", { op: "sign", id: "nobody|rk_osaka", days: 30 })).toMatch(/沒有這份/);
    expect(failsAct(s, "contract", { op: "sign", id: "x", days: 7 })).toMatch(/30／60／90/);
    expect(failsAct(s, "contract", { op: "renew", id: "x", days: 30 })).toMatch(/沒有這份/);
  });

  it("outsourcing needs P6", () => {
    const s = opened();
    expect(failsAct(s, "policy", { outsource: 0.5 })).toMatch(/P6/);
    expect(failsAct(s, "policy", { outsource: 2 })).toMatch(/0–1/);
  });
});
