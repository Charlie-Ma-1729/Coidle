import { describe, expect, it } from "vitest";
import {
  STARTER_QUESTS,
  BRANDS,
  CATEGORIES,
  INITIAL_SHOPS,
  brandByName,
  brandsOfCategory,
  CANDIDATE_MAX,
  CANDIDATE_TTL,
  CATEGORY_BY_ID,
  FITOUT_TICKS,
  TECHS,
  TECH_BY_ID,
  TICKS_PER_DAY,
  baselineRevenue,
  leaseEnabled,
  marketRent,
  inviteFee,
  passiveLeaseEnabled,
  OPEN_PLAN_FLAG,
  techBlocker,
  techFx,
  techSlots,
  type MallState,
  type TenantCandidate,
} from "@coidle/shared";
import { advanceTo, applyCommand, createInitialState, migrateState, stepTick, type Command } from "./sim";
import { leasingDaily, leasingTick } from "./sim/leasing";
import { dailyOverhead, dailyWages } from "./sim/tax";
import { techDaily } from "./sim/tech";

const START = (Date.UTC(2027, 3, 1) - 9 * 3_600_000) / 300_000;
const mk = (seed = 7, level = 1): MallState => {
  const s = createInitialState(seed, START, 0);
  s.level = level;
  s.funds = 100_000_000; // 科技與營運都要花錢，測試給足資金
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0; // 新手任務獎金不干擾金額檢查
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
const done = (s: MallState, ...ids: string[]): MallState => {
  const c = structuredClone(s);
  c.tech.done.push(...ids);
  return c;
};

/** 舊存檔的自行出租店（「改為出租」指令已移除） */
function ownLease(s: MallState, id: string, rent?: number): MallState {
  const out = structuredClone(s);
  const shop = out.shops.find((x) => x.id === id)!;
  shop.mode = "lease";
  if (rent !== undefined) shop.rent = rent;
  shop.tenant = { brand: shop.name, quality: 0.65, fame: 30, rent: shop.rent, commission: shop.commission, startTick: out.tick, endTick: out.tick + 60 * TICKS_PER_DAY, satisfaction: 60, lowDays: 0, own: true };
  return out;
}

describe("tech tree data", () => {
  it("ids are unique, prerequisites exist and there are no cycles; every tech has a price, a time and a description", () => {
    expect(new Set(TECHS.map((t) => t.id)).size).toBe(TECHS.length);
    for (const t of TECHS) {
      for (const r of t.requires) expect(TECH_BY_ID[r], `${t.id}→${r}`).toBeDefined();
      expect(t.cost).toBeGreaterThan(0);
      expect(t.ticks).toBeGreaterThan(0);
      expect(t.effectText.length).toBeGreaterThan(3);
      const seen = new Set<string>();
      const walk = (id: string) => {
        expect(seen.has(id), `cycle at ${id}`).toBe(false);
        seen.add(id);
        TECH_BY_ID[id]!.requires.forEach(walk);
        seen.delete(id);
      };
      walk(t.id);
    }
  });

  it("effects combine: multipliers multiply, bonuses add, traffic maps stack, empty is neutral", () => {
    const none = techFx([]);
    expect(none.wageMult).toBe(1);
    expect(none.traffic).toEqual({});
    const fx = techFx(["t_bms", "t_solar"]);
    expect(fx.overheadMult).toBeCloseTo(0.85 * 0.8, 6);
    expect(fx.dailyIdx.touristHeat).toBeCloseTo(0.05, 6);
    const guide = techFx(["t_app", "t_ar"]);
    expect(guide.traffic.tourist).toBeCloseTo(1.06 * 1.06, 6);
    expect(guide.traffic.all).toBeCloseTo(1.03, 6);
    expect(techFx(["t_ai"]).autoRefresh).toBe(true);
    expect(techFx(["t_data"]).forecast).toBe(true);
    expect(techFx([]).memberCard).toBe(false);
    expect(techFx(["t_member"]).memberCard).toBe(true);
  });

  it("new techs hang off existing ones and stay within the four branches", () => {
    const need: Record<string, string[]> = {
      t_crm: ["t_member", "t_data"],
      t_voice: ["t_ar"],
      t_iot: ["t_robot"],
      t_digital_twin: ["t_iot", "t_data"],
      t_ev: ["t_bms"],
      t_storage: ["t_solar"],
      t_epos: ["t_portal"],
      t_popup: ["t_portal"],
    };
    for (const [id, req] of Object.entries(need)) expect(TECH_BY_ID[id]!.requires.sort(), id).toEqual([...req].sort());
    expect(TECH_BY_ID["t_coupon"]).toBeDefined();
    expect(TECH_BY_ID["t_roster"]!.requires).toEqual(["t_checkout"]);
  });
});

describe("researching technology", () => {
  it("checks level, prerequisites, funds and lab slots", () => {
    const s = mk(7, 1);
    expect(fails(s, { type: "startTech", id: "nope" })).toContain("找不到");
    expect(fails(s, { type: "startTech", id: "t_ar" })).toContain("Lv.3");
    const s3 = mk(7, 3);
    expect(fails(s3, { type: "startTech", id: "t_ar" })).toContain("智慧導覽");
    expect(fails({ ...s, funds: 100 }, { type: "startTech", id: "t_app" })).toBe("資金不足");
    const a = apply(s, { type: "startTech", id: "t_app" });
    expect(a.funds).toBe(s.funds - TECH_BY_ID["t_app"]!.cost);
    expect(fails(a, { type: "startTech", id: "t_bms" })).toContain("Lv.2");
    expect(fails(apply(mk(7, 2), { type: "startTech", id: "t_bms" }), { type: "startTech", id: "t_robot" })).toContain("忙");
    expect(techSlots(5)).toBe(2);
    const rich = mk(7, 5);
    const lv5 = apply(rich, { type: "startTech", id: "t_bms" });
    expect(fails(lv5, { type: "startTech", id: "t_robot" })).toBeNull();
    expect(fails(a, { type: "startTech", id: "t_app" })).toContain("研發中");
  });

  it("runs offline, completes after its time, and cancelling refunds half", () => {
    const s = apply(mk(7, 1), { type: "startTech", id: "t_app" });
    const before = advanceTo(s, s.tick + TECH_BY_ID["t_app"]!.ticks - 2);
    expect(before.tech.done).toEqual([]);
    const after = advanceTo(s, s.tick + TECH_BY_ID["t_app"]!.ticks + 2);
    expect(after.tech.done).toEqual(["t_app"]);
    expect(after.tech.jobs).toEqual([]);
    expect(techBlocker(after, TECH_BY_ID["t_app"]!)).toBe("已經研發完成");
    const c = apply(s, { type: "cancelTech", id: "t_app" });
    expect(c.tech.jobs).toEqual([]);
    expect(c.funds).toBe(s.funds + Math.round(TECH_BY_ID["t_app"]!.cost * 0.5));
  });

  it("technology really changes the numbers: wages, overhead, traffic, capacity and breakdowns", () => {
    const base = mk(7, 5);
    expect(dailyWages(done(base, "t_checkout"))).toBeCloseTo(dailyWages(base) * 0.85, 4);
    expect(dailyOverhead(done(base, "t_bms", "t_solar"))).toBeCloseTo(dailyOverhead(base) * 0.85 * 0.8, 4);
    const groups = (s: MallState) => advanceTo(s, s.tick + 6 * TICKS_PER_DAY).reports.reduce((a, r) => a + r.groups, 0);
    expect(groups(done(base, "t_app", "t_member", "t_ar"))).toBeGreaterThan(groups(base));
    const sat = (s: MallState) => {
      const x = advanceTo(s, s.tick + 10 * TICKS_PER_DAY);
      return (x.localRep + x.touristHeat) / 2;
    };
    expect(sat(done(base, "t_data", "t_robot"))).toBeGreaterThanOrEqual(sat(base) - 2); // 隨機事件會讓兩條路徑各自走偏一點，容許小幅誤差
  });

  it("the AI assistant refreshes tired menus and prepares for inspections without pausing the clock", () => {
    const s = done(mk(7, 4), "t_ai");
    s.shops.forEach((x) => (x.freshness = 30));
    const fundsBefore = s.funds;
    techDaily(s);
    expect(s.shops.every((x) => x.freshness > 30)).toBe(true);
    expect(s.funds).toBeLessThan(fundsBefore);

    let paused = 0;
    let prepared = 0;
    for (let seed = 1; seed < 30; seed++) {
      const t = done(createInitialState(seed, START), "t_ai");
      t.cleanliness = 20; // 沒有 AI 副手時這種狀況會讓時鐘暫停等人
      t.equipment = 20;
      t.inspections.nextAt = { hygiene: t.tick, fire: t.tick + 10_000_000 };
      const halted = stepTick(t, { nobodyPresent: true });
      if (halted) paused++;
      if (t.inspections.pending.some((p) => p.prep !== null)) prepared++;
    }
    expect(paused).toBe(0);
    expect(prepared).toBeGreaterThan(0);
  });

  it("the sustainability techs lift popularity every day", () => {
    const s = done(mk(7, 5), "t_solar", "t_esg");
    s.localRep = 50;
    s.touristHeat = 50;
    techDaily(s);
    expect(s.touristHeat).toBeCloseTo(50.13, 2);
    expect(s.localRep).toBeCloseTo(50.08, 2);
  });
});

describe("leasing: finding tenants", () => {
  it("opens at level 3 (or by flag), and not before", () => {
    expect(leaseEnabled({ flags: {}, level: 1 })).toBe(true);
    expect(passiveLeaseEnabled({ flags: {}, level: 2 })).toBe(false);
    expect(passiveLeaseEnabled({ flags: {}, level: 3 })).toBe(true);
    expect(leaseEnabled({ flags: {}, level: 3 })).toBe(true);
    expect(leaseEnabled({ flags: { "feature:lease": true }, level: 1 })).toBe(true);
    const s = advanceTo(mk(7, 2), START + 20 * TICKS_PER_DAY);
    expect(s.leasing.candidates).toEqual([]);
  });

  it("brands show up over time with sensible offers; the list is capped and offers expire", () => {
    let s = advanceTo(mk(7, 3), START + 14 * TICKS_PER_DAY);
    expect(s.leasing.candidates.length).toBeGreaterThan(0);
    expect(s.leasing.candidates.length).toBeLessThanOrEqual(CANDIDATE_MAX);
    for (const c of s.leasing.candidates) {
      const cat = CATEGORY_BY_ID[c.category]!;
      expect(c.rent).toBeGreaterThan(marketRent(c.category) * 0.7);
      expect(c.rent).toBeLessThan(marketRent(c.category) * 1.4);
      expect(c.quality).toBeGreaterThanOrEqual(0.5);
      expect(c.quality).toBeLessThanOrEqual(0.95);
      expect(c.expireTick - c.createdTick).toBe(CANDIDATE_TTL);
      expect(s.slots.some((x) => x.zone === cat.zone && !x.shopId)).toBe(true);
    }
    const names = s.leasing.candidates.map((c) => c.brand);
    expect(new Set(names).size).toBe(names.length);
    s.flags["feature:lease"] = false;
    s.level = 1;
    s = advanceTo(s, s.tick + 10 * TICKS_PER_DAY);
    expect(s.leasing.log.length).toBeGreaterThan(0);
  });
});

function withCandidate(over: Partial<TenantCandidate> = {}): { s: MallState; c: TenantCandidate } {
  const s = mk(7, 3);
  const c: TenantCandidate = {
    id: "tc900",
    brand: "七福食堂",
    category: "udon",
    quality: 0.8,
    fame: 60,
    rent: marketRent("udon"),
    commission: 0.1,
    termDays: 30,
    eagerness: 0.9,
    createdTick: s.tick,
    expireTick: s.tick + CANDIDATE_TTL,
    countered: false,
    ...over,
  };
  s.leasing.candidates.push(c);
  s.slots.forEach((x) => {
    if (x.zone === "b1" && x.shopId === null) x.shopId = null;
  });
  return { s, c };
}

describe("leasing: signing and living with tenants", () => {
  it("signing fits out the shop for free and opens it under the brand, rented out", () => {
    const { s, c } = withCandidate();
    const t1 = apply(s, { type: "signTenant", candidateId: c.id });
    expect(t1.funds).toBe(s.funds); // 裝修費用由租戶出
    expect(t1.leasing.candidates).toEqual([]);
    expect(t1.builds[0]!.tenant?.brand).toBe("七福食堂");
    const t2 = advanceTo(t1, t1.tick + FITOUT_TICKS + 2);
    const shop = t2.shops.find((x) => x.name === "七福食堂")!;
    expect(shop.mode).toBe("lease");
    expect(shop.tenant?.rent).toBe(c.rent);
    expect(shop.stock).toBe(0);
    expect(fails(t1, { type: "signTenant", candidateId: c.id })).toContain("不在洽談名單");
    expect(fails(s, { type: "signTenant", candidateId: c.id, slot: 9999 })).toContain("沒有空店面");
  });

  it("the landlord earns rent plus a commission, and pays no wages or stock for a tenant", () => {
    const { s, c } = withCandidate();
    let t = apply(s, { type: "signTenant", candidateId: c.id });
    t = advanceTo(t, t.tick + FITOUT_TICKS + 2);
    const wagesWith = dailyWages(t);
    const direct = structuredClone(t);
    direct.shops.find((x) => x.name === "七福食堂")!.mode = "direct";
    expect(wagesWith).toBeLessThan(dailyWages(direct));
    const before = t.tax.history.length;
    const f0 = t.funds;
    const after = advanceTo(t, t.tick + 5 * TICKS_PER_DAY);
    const shop = after.shops.find((x) => x.name === "七福食堂")!;
    expect(after.funds).toBeGreaterThan(f0);
    expect(after.totalRevenue).toBeGreaterThan(t.totalRevenue);
    expect(shop.tenant!.satisfaction).toBeGreaterThan(30);
    expect(before).toBeLessThanOrEqual(after.tax.history.length);
  });

  it("counter-offers: only once; a keen brand usually accepts a small raise, a tepid one walks away from a big one", () => {
    const { s, c } = withCandidate({ eagerness: 0.95 });
    expect(fails(s, { type: "counterTenant", candidateId: c.id, rentMult: 5 })).toContain("無效");
    let accepted = 0;
    for (let i = 0; i < 40; i++) {
      const t = structuredClone(s);
      t.tick += i * 7;
      const r = apply(t, { type: "counterTenant", candidateId: c.id, rentMult: 1.1 });
      if (r.leasing.candidates[0]?.rent === Math.round((c.rent * 1.1) / 100) * 100) accepted++;
    }
    expect(accepted).toBeGreaterThan(28);
    const once = apply(s, { type: "counterTenant", candidateId: c.id, rentMult: 1.1 });
    if (once.leasing.candidates.length) expect(fails(once, { type: "counterTenant", candidateId: c.id, rentMult: 1.1 })).toContain("只能還一次");

    const tepid = withCandidate({ eagerness: 0.3 });
    let walked = 0;
    for (let i = 0; i < 40; i++) {
      const t = structuredClone(tepid.s);
      t.tick += i * 7;
      if (apply(t, { type: "counterTenant", candidateId: tepid.c.id, rentMult: 1.3 }).leasing.candidates.length === 0) walked++;
    }
    expect(walked).toBeGreaterThan(25);
  });

  it("an unhappy tenant (crushing rent) moves out within days, leaving the slot free and a dent in reputation", () => {
    const { s, c } = withCandidate({ rent: baselineRevenue("udon") * 3, commission: 0.12 });
    let t = apply(s, { type: "signTenant", candidateId: c.id });
    t = advanceTo(t, t.tick + FITOUT_TICKS + 2);
    expect(t.shops.some((x) => x.name === c.brand)).toBe(true);
    t = advanceTo(t, t.tick + 30 * TICKS_PER_DAY);
    expect(t.shops.some((x) => x.name === c.brand)).toBe(false);
    expect(t.leasing.log.some((l) => l.text.includes("撤櫃"))).toBe(true);
    expect(t.slots.filter((x) => x.zone === "b1" && !x.shopId).length).toBeGreaterThan(0);
  });

  it("lease end: a renewal is offered; renew extends, release empties the shop, ignoring it auto-renews a happy tenant", () => {
    const { s, c } = withCandidate({ termDays: 30 });
    let t = apply(s, { type: "signTenant", candidateId: c.id });
    t = advanceTo(t, t.tick + FITOUT_TICKS + 2 + 31 * TICKS_PER_DAY);
    expect(t.leasing.renewals.length + t.shops.filter((x) => x.name === c.brand && x.tenant!.endTick > t.tick).length).toBeGreaterThan(0);
    if (t.leasing.renewals.length === 0) return; // 已經自動續約（滿意度高）
    const r = t.leasing.renewals[0]!;
    const renewed = apply(t, { type: "resolveRenewal", uid: r.uid, action: "renew" });
    const shop = renewed.shops.find((x) => x.name === c.brand)!;
    expect(shop.tenant!.endTick).toBeGreaterThan(renewed.tick + 50 * TICKS_PER_DAY);
    expect(shop.tenant!.rent).toBe(r.rent);
    const released = apply(t, { type: "resolveRenewal", uid: r.uid, action: "release" });
    expect(released.shops.some((x) => x.name === c.brand)).toBe(false);
    const ignored = advanceTo(t, t.tick + 3 * TICKS_PER_DAY);
    expect(ignored.shops.find((x) => x.name === c.brand)?.tenant!.endTick ?? 0).toBeGreaterThan(t.tick);
  });

  it("asking a content tenant for more rent works; a lukewarm one leaves", () => {
    const { s, c } = withCandidate({ termDays: 30 });
    let t = apply(s, { type: "signTenant", candidateId: c.id });
    t = advanceTo(t, t.tick + FITOUT_TICKS + 2 + 29 * TICKS_PER_DAY);
    t.shops.find((x) => x.name === c.brand)!.tenant!.satisfaction = 90;
    t.shops.find((x) => x.name === c.brand)!.tenant!.endTick = t.tick - 1;
    t.leasing.renewals = [{ uid: "rn1", shopId: t.shops.find((x) => x.name === c.brand)!.id, brand: c.brand, rent: 20_000, termDays: 60, deadlineTick: t.tick + 500 }];
    const up = apply(t, { type: "resolveRenewal", uid: "rn1", action: "raise" });
    expect(up.shops.find((x) => x.name === c.brand)!.tenant!.rent).toBe(22_000);
    t.shops.find((x) => x.name === c.brand)!.tenant!.satisfaction = 50;
    const gone = apply(t, { type: "resolveRenewal", uid: "rn1", action: "raise" });
    expect(gone.shops.some((x) => x.name === c.brand)).toBe(false);
  });

  it("a contracted tenant upgrades its own shop when overcrowded (landlord can't, and doesn't pay)", () => {
    const { s, c } = withCandidate({ termDays: 60 });
    let t = apply(s, { type: "signTenant", candidateId: c.id });
    t = advanceTo(t, t.tick + FITOUT_TICKS + 2);
    const shop = t.shops.find((x) => x.name === c.brand)!;
    expect(fails(t, { type: "upgradeShop", shopId: shop.id })).toContain("租戶自己升級");
    const rent0 = shop.tenant!.rent;
    const funds0 = t.funds;
    shop.tenant!.satisfaction = 80;
    shop.tenant!.overDays = 2;
    shop.day.groups = 40;
    shop.day.lost = 20; // 流失比例 33%
    leasingDaily(t);
    const task = t.builds.find((b) => b.kind === "upgrade" && b.shopId === shop.id);
    expect(task).toBeTruthy();
    expect(task!.cost).toBe(0);
    expect(t.funds).toBe(funds0);
    expect(shop.tenant!.rent).toBeGreaterThan(rent0);
    // 不會重複升級
    shop.day.groups = 40;
    shop.day.lost = 20;
    shop.tenant!.overDays = 5;
    leasingDaily(t);
    expect(t.builds.filter((b) => b.kind === "upgrade" && b.shopId === shop.id)).toHaveLength(1);
  });

  it("a shop you rent out yourself also upgrades by the tenant when overcrowded; you can't upgrade it unless you take it back", () => {
    const t = mk(7, 3);
    const shop = t.shops[0]!;
    const out = ownLease(t, shop.id);
    const sh = out.shops.find((x) => x.id === shop.id)!;
    expect(sh.tenant!.own).toBe(true);
    expect(fails(out, { type: "upgradeShop", shopId: sh.id })).toContain("租戶自己升級");
    const funds0 = out.funds;
    const rent0 = sh.rent;
    sh.tenant!.overDays = 2;
    sh.day.groups = 40;
    sh.day.lost = 300;
    leasingDaily(out);
    const task = out.builds.find((b) => b.kind === "upgrade" && b.shopId === sh.id);
    expect(task).toBeTruthy();
    expect(out.funds).toBe(funds0);
    expect(sh.rent).toBeGreaterThan(rent0);
    expect(sh.tenant!.rent).toBe(sh.rent);
  });

  it("big-shop tenants: invite for 2 cells needs the open-plan flag, costs and rents more, and merges the neighbouring cell on signing", () => {
    const s = mk(7, 6);
    s.leasing.candidates = [];
    expect(fails(s, { type: "inviteTenant", category: "gym", span: 2 })).toContain("大店尚未開放");
    s.flags[OPEN_PLAN_FLAG] = true;
    expect(fails(s, { type: "inviteTenant", category: "ramen", span: 2 })).toContain("不能開這個大小");
    const fee = inviteFee("gym", 2);
    expect(fee).toBeGreaterThan(inviteFee("gym"));
    let t = apply(s, { type: "inviteTenant", category: "gym", span: 2 });
    expect(s.funds - t.funds).toBe(fee);
    t = advanceTo(t, t.tick + 3 * TICKS_PER_DAY);
    const c = t.leasing.candidates.find((x) => x.category === "gym")!;
    expect(c.span).toBe(2);
    expect(c.rent).toBeGreaterThan(marketRent("gym") * 1.5);
    const before = t.slots.filter((x) => x.span === 0).length;
    t = apply(t, { type: "signTenant", candidateId: c.id });
    expect(t.slots.filter((x) => x.span === 0).length).toBe(before + 1);
    expect(t.slots.some((x) => x.span === 2)).toBe(true);
    t = advanceTo(t, t.tick + FITOUT_TICKS + 2);
    expect(t.shops.find((x) => x.name === c.brand)!.span).toBe(2);
  });

  it("terminating early costs 30% of the remaining rent", () => {
    const { s, c } = withCandidate({ termDays: 60 });
    let t = apply(s, { type: "signTenant", candidateId: c.id });
    t = advanceTo(t, t.tick + FITOUT_TICKS + 2);
    const locked = t.shops.find((x) => x.name === c.brand)!;
    // 鎖定期內（租期 60 天 → 15 天）不能解約
    expect(fails(t, { type: "terminateLease", shopId: locked.id })).toContain("鎖定期");
    t = advanceTo(t, locked.tenant!.lockEndTick! + 1);
    t.funds = 100_000_000; // 鎖定期間的租金與營運不影響這裡的金額檢查
    const shop = t.shops.find((x) => x.name === c.brand)!;
    const remaining = Math.ceil((shop.tenant!.endTick - t.tick) / TICKS_PER_DAY) * shop.tenant!.rent;
    const r = apply(t, { type: "terminateLease", shopId: shop.id });
    expect(t.funds - r.funds).toBe(Math.round(remaining * 0.3));
    expect(r.shops.some((x) => x.id === shop.id)).toBe(false);
    expect(fails({ ...t, funds: 0 }, { type: "terminateLease", shopId: shop.id })).toContain("資金不足");
    expect(fails(t, { type: "terminateLease", shopId: t.shops[0]!.id })).toContain("不是出租");
  });

  it("signing sets a lock period of a quarter of the term (at least 5 days)", () => {
    for (const [term, days] of [[30, 8], [60, 15], [90, 23]] as const) {
      const { s, c } = withCandidate({ termDays: term });
      const t = apply(s, { type: "signTenant", candidateId: c.id });
      const b = t.builds.find((x) => x.tenant)!;
      expect(b.tenant!.lockEndTick).toBe(b.completeTick + days * TICKS_PER_DAY);
    }
  });

  it("inviting a tenant: pays a fee, the brand replies after ~1.5 days as a candidate; limits apply", () => {
    const s = mk(7, 3);
    s.leasing.candidates = [];
    const fee = inviteFee("udon");
    expect(fee).toBeGreaterThan(0);
    let t = apply(s, { type: "inviteTenant", category: "udon" });
    expect(s.funds - t.funds).toBe(fee);
    expect(t.leasing.invites).toHaveLength(1);
    expect(fails(t, { type: "inviteTenant", category: "udon" })).toContain("已經發出");
    expect(fails({ ...t, funds: 0 }, { type: "inviteTenant", category: "ramen" })).toContain("資金不足");
    t = apply(t, { type: "inviteTenant", category: "ramen" });
    // 邀約數量沒有上限：第三個也能發
    t = apply(t, { type: "inviteTenant", category: "takoyaki" });
    t = advanceTo(t, t.tick + 3 * TICKS_PER_DAY);
    expect(t.leasing.invites ?? []).toHaveLength(0);
    const got = t.leasing.candidates.filter((c) => c.invited);
    expect([...new Set(got.map((c) => c.category))].sort()).toEqual(["ramen", "takoyaki", "udon"]);
    // Lv.1–2 也能邀約，但洽談費 ×1.5、品牌不會主動上門
    const early = mk(7, 2);
    const e = apply(early, { type: "inviteTenant", category: "udon" });
    expect(early.funds - e.funds).toBe(inviteFee("udon", 1, 2));
    expect(inviteFee("udon", 1, 2)).toBeGreaterThan(inviteFee("udon"));
  });

  it("區域的店面都租掉或蓋滿後，邀約立刻取消並退費", () => {
    const s = mk(7, 3);
    s.leasing.candidates = [];
    s.leasing.nextAt = Number.MAX_SAFE_INTEGER;
    const t = apply(s, { type: "inviteTenant", category: "udon" });
    const fee = t.leasing.invites![0]!.fee;
    const zone = CATEGORY_BY_ID.udon!.zone;
    for (const x of t.slots) if (x.zone === zone && !x.shopId) x.shopId = "taken";
    const before = t.funds;
    leasingTick(t);
    expect(t.leasing.invites).toHaveLength(0);
    expect(t.funds).toBe(before + fee);
  });

  it("an invite's reply can arrive at any moment (not only at the deadline), but never later than the deadline", () => {
    const arrivals: number[] = [];
    for (let seed = 1; seed <= 12; seed++) {
      const s = mk(seed, 3);
      s.leasing.candidates = [];
      s.leasing.nextAt = Number.MAX_SAFE_INTEGER; // 只看邀約，不看被動上門
      const t = apply(s, { type: "inviteTenant", category: "udon" });
      const start = t.tick;
      let at = -1;
      for (let i = 1; i <= 1.5 * TICKS_PER_DAY + 2; i++) {
        stepTick(t);
        if ((t.leasing.invites ?? []).length === 0) {
          at = t.tick - start;
          break;
        }
      }
      expect(at).toBeGreaterThan(0);
      expect(at).toBeLessThanOrEqual(Math.round(1.5 * TICKS_PER_DAY));
      arrivals.push(at);
    }
    expect(arrivals.some((a) => a < 1.4 * TICKS_PER_DAY)).toBe(true); // 有提早招到的
    expect(new Set(arrivals).size).toBeGreaterThan(3); // 不是全擠在同一刻
  });

  it("direct shops can be renamed and closed; leased ones cannot", () => {
    const s = mk(7, 1);
    const shop = s.shops[0]!;
    const other = s.shops[1]!;
    const r = apply(s, { type: "renameShop", shopId: shop.id, name: "  我的   小店 " });
    expect(r.shops[0]!.name).toBe("我的 小店");
    expect(fails(s, { type: "renameShop", shopId: shop.id, name: "" })).toContain("店名");
    expect(fails(s, { type: "renameShop", shopId: shop.id, name: "一二三四五六七八九十一二三" })).toContain("店名");
    expect(fails(s, { type: "renameShop", shopId: shop.id, name: other.name })).toContain("同名");
    const c = apply(s, { type: "closeShop", shopId: shop.id });
    expect(c.shops.some((x) => x.id === shop.id)).toBe(false);
    expect(c.slots[shop.slot]!.shopId).toBeNull();
    expect(fails({ ...s, shops: [shop] }, { type: "closeShop", shopId: shop.id })).toContain("至少");
    const t = mk(7, 3);
    const leased = ownLease(t, t.shops[0]!.id);
    expect(fails(leased, { type: "closeShop", shopId: t.shops[0]!.id })).toContain("出租");
    expect(fails(leased, { type: "renameShop", shopId: t.shops[0]!.id, name: "新名" })).toContain("租戶");
  });

  it("brand catalog is consistent and starter shops are catalog brands", () => {
    const names = BRANDS.map((x) => x.name);
    expect(new Set(names).size).toBe(names.length);
    expect(new Set(BRANDS.map((x) => x.id)).size).toBe(BRANDS.length);
    for (const x of BRANDS) {
      expect(CATEGORY_BY_ID[x.category], x.id).toBeDefined();
      expect([...x.name].length).toBeLessThanOrEqual(12);
      expect(x.quality).toBeGreaterThanOrEqual(0.5);
      expect(x.quality).toBeLessThanOrEqual(0.95);
    }
    for (const sh of INITIAL_SHOPS) expect(brandByName(sh.name)?.category, sh.name).toBe(sh.category);
    // 每個（非設施）業態至少 4 個品牌、三種定位都有
    for (const c of CATEGORIES.filter((x) => !x.facility)) {
      const bs = brandsOfCategory(c.id);
      expect(bs.length, c.id).toBeGreaterThanOrEqual(4);
      for (const t of ["budget", "standard", "premium"]) expect(bs.some((x) => x.tier === t), `${c.id}/${t}`).toBe(true);
    }
  });

  it("tenant candidates draw from the brand catalog and never duplicate a shop in the mall", () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      let s = mk(seed, 3);
      s = advanceTo(s, s.tick + 12 * TICKS_PER_DAY);
      for (const c of s.leasing.candidates) {
        const def = brandByName(c.brand);
        if (def) {
          seen.add(c.brand);
          expect(def.category).toBe(c.category);
          expect(c.fame).toBe(def.fame);
        }
        expect(s.shops.some((x) => x.name === c.brand)).toBe(false);
      }
    }
    expect(seen.size).toBeGreaterThan(0);
  });

  it("a new shop can be named when built", () => {
    const s = mk(7, 1);
    const free = s.slots.find((x) => !x.shopId)!;
    const cat = s.shops[0]!.category === "udon" ? "curry" : "udon";
    expect(fails(s, { type: "buildShop", slot: free.id, category: cat, name: s.shops[0]!.name })).toContain("同名");
    let t = apply(s, { type: "buildShop", slot: free.id, category: cat, name: "新手食堂" });
    t = advanceTo(t, t.tick + 400);
    expect(t.shops.some((x) => x.name === "新手食堂")).toBe(true);
  });

  it("自行出租已移除；舊的自行出租店可以收回自營", () => {
    const s = mk(7, 3);
    const shop = s.shops[0]!;
        expect(fails(s, { type: "setLease", shopId: shop.id, enabled: true })).toContain("已取消");
    const r = ownLease(s, shop.id, 10_000);
    const l = r.shops[0]!;
    expect(l.mode).toBe("lease");
    expect(l.tenant?.brand).toBe(shop.name);
    expect(l.rent).toBe(10_000);
    const back = apply(r, { type: "setLease", shopId: shop.id, enabled: false });
    expect(back.shops[0]!.mode).toBe("direct");
    expect(back.shops[0]!.tenant).toBeNull();
  });
});

describe("determinism and migration", () => {
  it("catch-up equals tick-by-tick with tech researching and tenants arriving", () => {
    let base = apply(mk(11, 3), { type: "startTech", id: "t_app" });
    base = advanceTo(base, base.tick + 2 * TICKS_PER_DAY);
    const a = advanceTo(base, base.tick + 8 * TICKS_PER_DAY);
    let b = base;
    for (let i = 0; i < 8 * 6; i++) b = advanceTo(b, b.tick + 48);
    expect(b.leasing).toEqual(a.leasing);
    expect(b.tech).toEqual(a.tech);
    expect(b.funds).toBeCloseTo(a.funds, 2);
  });

  it("migrates v8 to v9 with empty tech and leasing, and clears the old 'lease off' flag", () => {
    const v8 = JSON.parse(JSON.stringify(mk())) as Record<string, unknown> & { shops: Record<string, unknown>[]; flags: Record<string, boolean> };
    v8.version = 8;
    delete v8.tech;
    delete v8.leasing;
    for (const sh of v8.shops) delete sh.tenant;
    v8.flags["feature:lease"] = false;
    const m = migrateState(v8, 0);
    expect(m.version).toBe(13);
    expect(m.tech).toEqual({ done: [], jobs: [] });
    expect(m.leasing.candidates).toEqual([]);
    expect(m.shops.every((x) => x.tenant === null)).toBe(true);
    expect(m.flags["feature:lease"]).toBeUndefined();
  });
});

describe("招商小請求", () => {
  it("不理會沒有影響；答應付錢、滿意度加 8", () => {
    for (let seed = 1; seed < 40; seed++) {
      const s = createInitialState(seed, START, 0);
      s.level = 3;
      s.funds = 100_000_000;
      s.leasing.candidates = [{ id: "tc1", brand: "測試屋", category: "ramen", quality: 0.7, fame: 50, rent: 10_000, commission: 0.1, termDays: 60, eagerness: 0.5, createdTick: s.tick, expireTick: s.tick + 999, countered: false }];
      const r = applyCommand(s, { type: "signTenant", candidateId: "tc1" });
      if (!r.ok) continue;
      const ask = r.state.leasing.asks?.[0];
      if (!ask) continue;
      const y = applyCommand(r.state, { type: "resolveTenantAsk", id: ask.id, accept: true });
      expect(y.ok).toBe(true);
      if (!y.ok) return;
      expect(y.state.funds).toBe(r.state.funds - 20_000);
      expect(y.state.builds.find((b) => b.tenant)!.tenant!.satisfaction).toBe(68);
      expect(y.state.leasing.asks).toEqual([]);
      return;
    }
    throw new Error("沒有任何種子簽得出帶請求的租約");
  });
});
