import { afterEach, describe, expect, it } from "vitest";
import { BRAND_ENTRY, ENTRY, GROUP_HOLDING, HOLDING, STARTER_QUESTS, WORLD_EPOCH_MS, entryBand, entryFacilityQuote, entryQuote, facilityFloors, foodOf, type GState, type MallState } from "@coidle/shared";
import { buildApp } from "./app";
import { calm } from "./testutil";
import { applyCommand, createInitialState } from "./sim";
import { applyChainSettle, drainChainNotes } from "./sim/chainStore";
import { facilityDaily } from "./sim/facilities";

// 自有品牌進駐：資格（集團持股）、行情 ±30%、輪流議價、隨時離桌、冷卻與逾期。

const clock = { t: WORLD_EPOCH_MS + 86_400_000 };
const opened: ReturnType<typeof buildApp>[] = [];
afterEach(async () => {
  BRAND_ENTRY.enabled = false;
  while (opened.length) await opened.pop()!.app.close();
});

function world() {
  BRAND_ENTRY.enabled = true;
  clock.t = WORLD_EPOCH_MS + 86_400_000;
  const a = buildApp({ config: { dbPath: ":memory:" }, now: () => clock.t });
  opened.push(a);
  return a;
}
type App = ReturnType<typeof world>;

async function reg(a: App, username: string) {
  const res = await a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username, password: "password123", displayName: username } });
  const cookie = `coidle_sid=${res.cookies.find((x) => x.name === "coidle_sid")!.value}`;
  const me = (await a.app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).json();
  return { cookie, id: me.user.id as number };
}

/** 沒有集團的玩家：食品事業掛在自己的商場上，可以進駐自己 */
async function solo(a: App) {
  const u = await reg(a, "alice");
  const mall = a.service.createMall(u.id, "甲商場").mallId;
  calm(a.service, mall);
  const cache = (a.service as unknown as { cache: Map<number, MallState> }).cache;
  const s = structuredClone(a.service.sync(mall));
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  const food: GState = { since: 0, assets: {}, prices: {}, xp: {}, hist: [], log: [], profit: 0, revenue: 0, cost: 0, cash: 50_000_000, deep: { food: { brands: [{ dish: "b1", cat: "ramen", name: "麵屋甲", icon: "🍱", q: 70, sig: false, ver: 0, rarity: 60, made: 0 }], outlets: [], aw: 40 } } } as unknown as GState;
  (s as { ventures?: unknown }).ventures = { food };
  cache.set(mall, s);
  expect(foodOf(food).brands).toHaveLength(1);
  const other = await reg(a, "bob");
  const B = a.service.createMall(other.id, "乙商場").mallId;
  return { u, mall, other, B };
}

const quote = entryQuote("ramen", 40);
const terms = { rent: quote.rent, commission: quote.commission, termDays: 60 };

describe("自有品牌進駐：議價", () => {
  it("總開關關閉時一律拒絕", async () => {
    const a = world();
    const w = await solo(a);
    BRAND_ENTRY.enabled = false;
    expect(() => a.service.brandEntries.propose(w.mall, w.u.id, "food", "b1", w.mall, terms)).toThrow(/開放/);
    expect(a.service.brandEntries.list(w.mall).enabled).toBe(false);
  });
  it("沒持股的商場不能申請；出價超過 ±30% 擋下；只有經營者能出價", async () => {
    const a = world();
    const w = await solo(a);
    const svc = a.service.brandEntries;
    expect(() => svc.propose(w.mall, w.u.id, "food", "b1", w.B, terms)).toThrow(/股份/);
    const band = entryBand(quote);
    expect(() => svc.propose(w.mall, w.u.id, "food", "b1", w.mall, { ...terms, rent: band.rent[1] + 100 })).toThrow(/30%/);
    expect(() => svc.propose(w.mall, w.u.id, "food", "b1", w.mall, { ...terms, commission: 0.2 })).toThrow(/抽成/);
    expect(() => svc.propose(w.mall, w.other.id, "food", "b1", w.mall, terms)).toThrow();
    expect(() => svc.propose(w.mall, w.u.id, "food", "nope", w.mall, terms)).toThrow(/找不到/);
  });
  it("輪流還價、接受；重複申請擋下", async () => {
    const a = world();
    const w = await solo(a);
    const svc = a.service.brandEntries;
    const id = svc.propose(w.mall, w.u.id, "food", "b1", w.mall, terms);
    expect(() => svc.propose(w.mall, w.u.id, "food", "b1", w.mall, terms)).toThrow(/已經在談/);
    expect(svc.list(w.mall).entries[0]).toMatchObject({ turn: "mall", status: "open" });
    svc.counter(w.mall, w.u.id, id, { ...terms, rent: entryBand(quote).rent[1] });
    expect(svc.list(w.mall).entries[0]!.turn).toBe("brand");
    svc.accept(w.mall, w.u.id, id);
    expect(svc.list(w.mall).entries[0]).toMatchObject({ status: "agreed", offer: { rent: entryBand(quote).rent[1] } });
    expect(() => svc.leave(w.mall, w.u.id, id)).toThrow(/結束/);
  });
  it("不限輪次，期限從提出申請起算、還價不延長", async () => {
    const a = world();
    const w = await solo(a);
    const svc = a.service.brandEntries;
    const id = svc.propose(w.mall, w.u.id, "food", "b1", w.mall, terms);
    const due = svc.list(w.mall).entries[0]!.expiresAt;
    for (let i = 0; i < 8; i++) {
      clock.t += 3_600_000;
      svc.counter(w.mall, w.u.id, id, terms);
    }
    expect(svc.list(w.mall).entries[0]).toMatchObject({ status: "open", expiresAt: due });
    clock.t = due + 1;
    expect(() => svc.accept(w.mall, w.u.id, id)).toThrow(/結束/);
  });
  it("隨時離桌、冷卻、逾期作廢", async () => {
    const a = world();
    const w = await solo(a);
    const svc = a.service.brandEntries;
    const id = svc.propose(w.mall, w.u.id, "food", "b1", w.mall, terms);
    svc.leave(w.mall, w.u.id, id);
    expect(() => svc.propose(w.mall, w.u.id, "food", "b1", w.mall, terms)).toThrow(/過一天/);
    clock.t += ENTRY.cooldownMs + 1;
    svc.propose(w.mall, w.u.id, "food", "b1", w.mall, terms);
    clock.t += ENTRY.ttlMs + 1;
    expect(svc.list(w.mall).entries[0]!.status).toBe("expired");
  });
  it("集團的品牌：商場端看得到來自哪個集團", async () => {
    GROUP_HOLDING.enabled = true;
    try {
      const a = world();
      const w = await solo(a);
      const cache = (a.service as unknown as { cache: Map<number, MallState> }).cache;
      cache.set(w.mall, { ...structuredClone(a.service.sync(w.mall)), funds: 900_000_000, level: HOLDING.minLevel, totalRevenue: HOLDING.minRevenue });
      const food = structuredClone((a.service.sync(w.mall).ventures as Record<string, GState>).food!);
      a.repo.vouchAllMembers();
      a.repo.addCash(w.u.id, HOLDING.fee);
      a.repo.addCash(w.other.id, HOLDING.fee);
      const h = a.service.holding;
      const app = h.createApp(w.u.id, "朝日", [w.other.id]);
      h.setContributions(app, w.u.id, [{ mallId: w.mall, shares: 10_000 }]);
      h.setContributions(app, w.other.id, [{ mallId: w.B, shares: 10_000 }]);
      h.confirm(app, w.u.id);
      const gid = h.confirm(app, w.other.id)!;
      let hq = 0;
      for (let id = 1; id < 20 && !hq; id++) if (a.repo.groupOfHq(id) === gid) hq = id;
      cache.set(hq, { ...structuredClone(a.service.sync(hq)), ventures: { food } } as MallState);
      const boss = h.controllerOf(gid)!;
      a.service.brandEntries.propose(hq, boss, "food", "b1", w.mall, terms);
      expect(a.service.brandEntries.list(w.mall).entries[0]).toMatchObject({ groupName: "朝日", side: "mall" });
    } finally {
      GROUP_HOLDING.enabled = false;
    }
  });
  it("API：成員讀得到清單", async () => {
    const a = world();
    const w = await solo(a);
    const res = await a.app.inject({ method: "GET", url: `/api/malls/${w.mall}/brand-entries`, headers: { cookie: w.u.cookie } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ enabled: true, targets: [{ mallId: w.mall }] });
  });
});

describe("自有品牌進駐：開店與金流", () => {
  type Cache = { cache: Map<number, MallState> };
  const raw = (a: App, id: number) => (a.service as unknown as Cache).cache.get(id)!;
  const food = (a: App, id: number) => (a.service.sync(id).ventures as Record<string, GState>).food!;
  async function open(a: App) {
    const w = await solo(a);
    const s = raw(a, w.mall);
    s.level = Math.max(s.level, 3);
    s.funds = 1_000_000_000;
    s.flags["feature:lease"] = true;
    for (const sh of [...s.shops].slice(0, 2)) {
      s.slots[sh.slot]!.shopId = null;
      s.shops = s.shops.filter((x) => x.id !== sh.id);
    }
    food(a, w.mall).cash = 50_000_000;
    const id = a.service.brandEntries.propose(w.mall, w.u.id, "food", "b1", w.mall, terms);
    a.service.brandEntries.accept(w.mall, w.u.id, id);
    return { ...w, id };
  }
  it("接受後開始裝修、事業記下進駐店；不能停掉品牌", async () => {
    const a = world();
    const w = await open(a);
    expect(raw(a, w.mall).builds.some((b) => b.tenant?.chain?.entry === w.id)).toBe(true);
    expect(foodOf(food(a, w.mall)).stores).toMatchObject([{ entry: w.id, brand: "b1" }]);
    const r = applyCommand(a.service.sync(w.mall), { type: "ventureAct", kind: "food", action: "retireBrand", args: { dish: "b1" } });
    expect(r.ok).toBe(false);
  });
  it("結算守恆：品牌方現金變化＝營業額−成本−租金−抽成", () => {
    const s = createInitialState(7, 6_000_000, 0);
    (s as { ventures?: unknown }).ventures = { food: { since: 0, assets: {}, prices: {}, xp: {}, hist: [], log: [], profit: 0, revenue: 0, cost: 0, cash: 1000, deep: { food: { brands: [], outlets: [], stores: [{ entry: 1, mall: 1, mallName: "甲", brand: "b1" }] } } } };
    applyChainSettle(s, { entry: 1, owner: 1, vkey: "food", brand: "b1", revenue: 900, units: 3, cost: 300, rent: 500, commission: 99 });
    const v = (s.ventures as Record<string, GState>).food!;
    expect(v.cash).toBe(1001);
    expect(v.profit).toBe(1);
    expect(foodOf(v).stores![0]).toMatchObject({ units: 3, revenue: 900, net: 1 });
  });
  it("開幕後每天結算寄到品牌方；店被收掉後申請結束", async () => {
    const a = world();
    const w = await open(a);
    for (let i = 0; i < 4; i++) {
      clock.t += 4 * 3_600_000;
      a.service.sync(w.mall);
      a.service.brandEntries.tick();
    }
    expect(a.service.sync(w.mall).shops.some((x) => x.tenant?.chain?.entry === w.id)).toBe(true);
    expect(foodOf(food(a, w.mall)).stores![0]!.revenue).toBeDefined();
    const s = raw(a, w.mall);
    s.shops = s.shops.filter((x) => x.tenant?.chain?.entry !== w.id);
    a.service.brandEntries.tick();
    expect(a.service.brandEntries.list(w.mall).entries[0]!.status).toBe("ended");
    expect(foodOf(food(a, w.mall)).stores).toEqual([]);
  });
});

describe("自有品牌進駐：其他事業", () => {
  const pharmaState = (): GState => ({ since: 0, assets: { store: 1, clinic: 0 }, prices: {}, xp: {}, hist: [], log: [], profit: 0, revenue: 0, cost: 0, cash: 50_000_000, deep: { pharma: { rep: 70 } } }) as unknown as GState;
  async function setup(a: App) {
    const w = await solo(a);
    const cache = (a.service as unknown as { cache: Map<number, MallState> }).cache;
    const s = cache.get(w.mall)!;
    s.level = 11;
    (s.ventures as Record<string, GState>).pharma = pharmaState();
    (s.ventures as Record<string, GState>).tech = { ...pharmaState(), assets: { locker: 1 }, deep: { tech: { rep: 60, users: 4000 } } } as GState;
    return w;
  }
  const t = (cat: string) => ({ ...entryQuote(cat, 55), termDays: 60 });
  it("要先取名；知名度與品質跟著事業；不能開事業不做的業態", async () => {
    const a = world();
    const w = await setup(a);
    const svc = a.service.brandEntries;
    const opts = svc.list(w.mall).options.filter((o) => o.vkey === "pharma");
    expect(opts.map((o) => o.cat)).toEqual(["drugstore", "cosmetics", "clinic"]);
    expect(opts[0]).toMatchObject({ name: "", q: 70, max: 1 });
    expect(opts[2]).toMatchObject({ max: 0 });
    expect(() => svc.propose(w.mall, w.u.id, "pharma", "drugstore", w.mall, t("drugstore"))).toThrow(/找不到/);
    expect(() => svc.nameBrand(w.mall, w.u.id, "pharma", "ramen", "甲")).toThrow();
    expect(() => svc.nameBrand(w.mall, w.other.id, "pharma", "drugstore", "甲藥妝")).toThrow();
    svc.nameBrand(w.mall, w.u.id, "pharma", "clinic", "甲診所");
    expect(() => svc.propose(w.mall, w.u.id, "pharma", "clinic", w.mall, t("clinic"))).toThrow(/規模/);
  });
  it("科技門市：手機通訊行，上限＝取貨櫃站數的一半", async () => {
    const a = world();
    const w = await setup(a);
    const svc = a.service.brandEntries;
    svc.nameBrand(w.mall, w.u.id, "tech", "mobile_shop", "甲通訊");
    expect(svc.list(w.mall).options.find((o) => o.vkey === "tech")).toMatchObject({ cat: "mobile_shop", name: "甲通訊", max: 1 });
  });
  it("自己的商場可以照行情直接招自己的品牌，開在指定的空格", async () => {
    const a = world();
    const w = await setup(a);
    const svc = a.service.brandEntries;
    svc.nameBrand(w.mall, w.u.id, "tech", "mobile_shop", "甲通訊");
    const b = svc.ownBrands(w.mall, w.u.id).find((x) => x.cat === "mobile_shop")!;
    expect(b).toMatchObject({ owner: w.mall, name: "甲通訊", here: false });
    expect(svc.ownBrands(w.mall, w.other.id)).toEqual([]);
    const s = (a.service as unknown as { cache: Map<number, MallState> }).cache.get(w.mall)!;
    s.flags["feature:lease"] = true;
    const free = s.slots.map((x, i) => ({ x, i })).filter(({ x }) => x.zone === "biz" && !x.shopId);
    expect(free.length).toBeGreaterThan(1);
    const slot = free.at(-1)!.i;
    expect(() => svc.openOwn(w.mall, w.other.id, w.mall, "tech", "mobile_shop", slot)).toThrow();
    svc.openOwn(w.mall, w.u.id, w.mall, "tech", "mobile_shop", slot);
    const after = a.service.sync(w.mall);
    expect(after.builds.some((x) => x.slot === slot && x.category === "mobile_shop" && x.tenant?.brand === "甲通訊")).toBe(true);
    expect(svc.ownBrands(w.mall, w.u.id).find((x) => x.cat === "mobile_shop")).toMatchObject({ here: true, used: 1 });
  });
  it("能源事業的機組記在場址底下，也算充電站的上限", async () => {
    const a = world();
    const w = await setup(a);
    const s = (a.service as unknown as { cache: Map<number, MallState> }).cache.get(w.mall)!;
    (s.ventures as Record<string, GState>).energy = { ...pharmaState(), assets: {}, deep: { energy: { sites: [{ units: [{ n: 3 }] }] } } } as unknown as GState;
    expect(a.service.brandEntries.list(w.mall).options.find((o) => o.vkey === "energy")).toMatchObject({ cat: "ev_charging", max: 2 });
  });
});

describe("自有品牌進駐：設施營運商（飯店）", () => {
  async function hotelWorld() {
    const a = world();
    const w = await solo(a);
    const cache = (a.service as unknown as { cache: Map<number, MallState> }).cache;
    const s = structuredClone(a.service.sync(w.mall));
    const hotel = { since: 0, assets: { rooms: 60 }, prices: {}, xp: {}, hist: [], log: [], profit: 0, revenue: 0, cost: 0, cash: 100_000_000 } as unknown as GState;
    (s.ventures as unknown as Record<string, GState>).hotel = hotel;
    s.level = 11;
    s.flags["feature:lease"] = true;
    s.facilities = [{ kind: "hotel", units: 2 }];
    cache.set(w.mall, s);
    const svc = a.service.brandEntries;
    svc.nameBrand(w.mall, w.u.id, "hotel", "hotel", "月見旅館");
    return { a, w, svc, cache };
  }

  const state = (x: Awaited<ReturnType<typeof hotelWorld>>) => x.cache.get(x.w.mall)!;
  const sign = (x: Awaited<ReturnType<typeof hotelWorld>>) => {
    const f = x.svc.list(x.w.mall).targets.find((t) => t.mallId === x.w.mall)!.facility!.hotel!;
    const fame = x.svc.list(x.w.mall).options.find((o) => o.vkey === "hotel" && o.cat === "hotel")!.fame;
    const q = entryFacilityQuote(f.base!, fame);
    const id = x.svc.propose(x.w.mall, x.w.u.id, "hotel", "hotel", x.w.mall, { ...q, termDays: 60 });
    x.svc.accept(x.w.mall, x.w.u.id, id);
    return { id, q, fitout: f.fitout! };
  };

  it("接手設施：掛營運商、扣開辦費、客房層開放；已有營運商不能再申請", async () => {
    const x = await hotelWorld();
    expect(facilityFloors(state(x)).filter((f) => !f.part && f.kind === "hotel")).toHaveLength(0);
    const cash = (state(x).ventures as unknown as Record<string, GState>).hotel!.cash!;
    const { id, q, fitout } = sign(x);
    const s = state(x);
    expect(s.facilities![0]!.ops!.operator).toMatchObject({ brand: "月見旅館", rent: q.rent, commission: 0.065, chain: { entry: id, vkey: "hotel" } });
    expect((s.ventures as unknown as Record<string, GState>).hotel!.cash).toBe(cash - fitout);
    expect(facilityFloors(s).filter((f) => !f.part && f.kind === "hotel").length).toBeGreaterThan(0);
    expect(x.svc.list(x.w.mall).targets[0]!.facility!.hotel!.blocked).toMatch(/已經有營運商/);
  });

  it("日結算：商場收租金與抽成，事業付同一筆", async () => {
    const x = await hotelWorld();
    const { q } = sign(x);
    const s = state(x);
    s.facilities![0]!.today = { day: 0, viewers: 40, revenue: 1_000_000 };
    facilityDaily(s);
    expect(s.today.rentIncome).toBeGreaterThanOrEqual(q.rent);
    const [note] = drainChainNotes(s);
    expect(note).toMatchObject({ rent: q.rent, commission: 65_000, revenue: 1_000_000, units: 40 });
    const v = (s.ventures as unknown as Record<string, GState>).hotel!;
    const cash = v.cash!;
    applyChainSettle(s, note!);
    expect(v.cash).toBe(cash + note!.revenue - note!.cost - note!.rent - note!.commission);
  });

  it("到期沒續約就收回自營，不跳一般續約洽談；撤出後設施空出", async () => {
    const x = await hotelWorld();
    const { id } = sign(x);
    const s = state(x);
    const op = s.facilities![0]!.ops!.operator!;
    op.endTick = s.tick;
    facilityDaily(s);
    expect(s.facilities![0]!.ops!.operator).toBeUndefined();
    expect(s.facilities![0]!.ops!.renewal).toBeUndefined();
    x.svc.tick();
    expect(x.svc.list(x.w.mall).entries.find((e) => e.id === id)!.status).toBe("ended");
  });
});

describe("自有品牌進駐：活動場地與會議中心", () => {
  it("藝人與派遣事業接手設施；上限跟藝人數與班數", async () => {
    const a = world();
    const w = await solo(a);
    const cache = (a.service as unknown as { cache: Map<number, MallState> }).cache;
    const s = structuredClone(a.service.sync(w.mall));
    const base = { since: 0, assets: {}, prices: {}, xp: {}, hist: [], log: [], profit: 0, revenue: 0, cost: 0, cash: 100_000_000 };
    const artist = (id: string) => ({ id, area: "singer", skill: 60, pop: 50, stamina: 100, morale: 80 });
    Object.assign(s.ventures as unknown as Record<string, unknown>, {
      talent: { ...base, deep: { talent: { artists: [artist("a"), artist("b"), artist("c")] } } },
      staffing: { ...base, classes: 3, workers: 0, xp: { dispatch: 0, training: 100 } },
    });
    s.level = 11;
    s.flags["feature:lease"] = true;
    s.facilities = [{ kind: "event_space", units: 1 }, { kind: "conference", units: 1 }];
    cache.set(w.mall, s);
    const svc = a.service.brandEntries;
    for (const [vkey, cat, name] of [["talent", "event_space", "星屑舞台"], ["staffing", "conference", "研修之森"]] as const) {
      svc.nameBrand(w.mall, w.u.id, vkey, cat, name);
      const list = svc.list(w.mall);
      const o = list.options.find((x) => x.vkey === vkey && x.cat === cat)!;
      expect(o.max).toBe(1);
      const q = entryFacilityQuote(list.targets.find((t) => t.mallId === w.mall)!.facility![cat]!.base!, o.fame);
      svc.accept(w.mall, w.u.id, svc.propose(w.mall, w.u.id, vkey, cat, w.mall, { ...q, termDays: 60 }));
      expect(cache.get(w.mall)!.facilities!.find((f) => f.kind === cat)!.ops!.operator).toMatchObject({ brand: name, chain: { vkey } });
    }
  });
});
