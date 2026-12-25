import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { finBizGateOf, ventureBookValue, FOUNDING_COST, GROUP_HOLDING, foundingFee, HOLDING, IPO, STARTER_QUESTS, STATIONS, WORLD_EPOCH_MS, hqRent, type MallState } from "@coidle/shared";
import { buildApp } from "./app";
import { calm } from "./testutil";

// 集團控股公司第 3 期：事業與集團庫在「集團本部」；本部讀過半商場合計，過半商場吃事業的好處。

const DAY = 86_400_000;
const clock = { t: WORLD_EPOCH_MS + DAY };
const opened: ReturnType<typeof buildApp>[] = [];
beforeEach(() => {
  GROUP_HOLDING.enabled = true;
});
afterEach(async () => {
  GROUP_HOLDING.enabled = false;
  while (opened.length) await opened.pop()!.app.close();
});

function set(a: ReturnType<typeof buildApp>, id: number, patch: Partial<MallState>) {
  const cache = (a.service as unknown as { cache: Map<number, MallState> }).cache;
  const s = Object.assign(structuredClone(a.service.sync(id)), patch);
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  cache.set(id, s);
}

async function world() {
  clock.t = WORLD_EPOCH_MS + DAY;
  const a = buildApp({ config: { dbPath: ":memory:" }, now: () => clock.t });
  opened.push(a);
  const res = await a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username: "alice", password: "password123", displayName: "alice" } });
  const cookie = `coidle_sid=${res.cookies.find((x) => x.name === "coidle_sid")!.value}`;
  const uid = (await a.app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).json().user.id as number;
  const A = a.service.createMall(uid, "甲商場").mallId;
  calm(a.service, A);
  set(a, A, { funds: 900_000_000, level: HOLDING.minLevel, totalRevenue: HOLDING.minRevenue });
  a.repo.vouchAllMembers();
  a.repo.addCash(uid, HOLDING.fee + 8_000_000_000);
  const h = a.service.holding;
  const app = h.createApp(uid, "測試集團", []);
  h.setContributions(app, uid, [{ mallId: A, shares: 10_000 }]);
  const gid = h.confirm(app, uid)!;
  const hq = a.repo.hqOfGroup(gid)!;
  const run = (cmd: object) => a.service.runCommand(hq, { id: uid, displayName: "alice" }, cmd as never);
  return { a, uid, A, gid, hq, run };
}

describe("集團本部", () => {
  it("成立時開本部：不進商場清單、讀過半商場合計、不能做商場的事", async () => {
    const { a, uid, A, hq, run } = await world();
    const s = a.service.sync(hq);
    expect(s.hq?.malls).toBe(1);
    expect(s.level).toBe(HOLDING.minLevel);
    expect(s.shops.length).toBe(a.service.sync(A).shops.length);
    expect(a.repo.mallsOfUser(uid).map((m) => m.id)).toEqual([A]);
    expect(a.service.authorityOf(hq)).toBe(uid);
    expect(run({ type: "setHours", open: 10, close: 22 }).ok).toBe(false);
    expect(() => a.service.leaveMall(hq, uid)).toThrow(/集團本部/);
  });

  it("注資進集團庫、撥款開事業、事業日結；沒有開客人與固定開銷", async () => {
    const { a, uid, gid, hq, run } = await world();
    a.service.holding.requestCapital(gid, uid, 3_000_000_000);
    const cash = a.service.holding.view(gid, uid).cash; // 注資按整數股計價，零頭留在錢包
    expect(cash).toBeGreaterThan(2_999_000_000);
    expect(cash + a.repo.walletOf(uid)).toBe(8_000_000_000);
    const r = run({ type: "foundVenture", kind: "staffing" });
    expect(r.ok ? "" : r.error).toBe("");
    const spent = cash - a.service.sync(hq).group!.treasury!;
    expect(spent).toBeGreaterThan(0);
    expect(a.service.sync(hq).funds).toBe(0);
    clock.t += DAY;
    const s = a.service.sync(hq);
    expect(s.reports.length).toBeGreaterThan(0);
    expect(s.funds).toBe(0);
    expect(s.today.groups).toBe(0);
    const [g] = a.service.adminVentures();
    expect(g).toMatchObject({ groupId: gid, group: "測試集團", malls: 1 });
    expect(g!.ventures.map((v) => v.key)).toEqual(["staffing"]);
  });

  it("本部沒有客人：事業日結讀過半商場的來客與天氣；不良紀錄擋金融業門檻", async () => {
    const { a, A, hq } = await world();
    a.service.sync(A);
    clock.t += DAY;
    const mall = a.service.sync(A);
    const last = mall.reports.at(-1)!;
    expect(last.groupsByPersona).toBeDefined();
    const h = a.service.sync(hq);
    expect(h.hq!.crowd!.groups).toBe(last.groups);
    expect(h.hq!.crowd!.weather).toEqual(last.weather);
    expect(h.hq!.gate).toEqual([]);
    clock.t += DAY;
    const next = a.service.sync(hq);
    expect(next.reports.at(-1)!.groups).toBeGreaterThan(0);
    expect(next.reports.at(-1)!.weather).toBeDefined();
    set(a, A, { finance: { loans: [], history: [], score: 60, nextId: 1, troubleTick: a.service.sync(A).tick } as never });
    const gated = a.service.sync(hq);
    expect(gated.hq!.gate!.join()).toContain("「甲商場」");
    expect(finBizGateOf(gated).join()).toContain("逾期");
  });

  it("本部買賣持股 100% 商場的地：地記在商場上、錢守恆、重新同步不會被蓋掉", async () => {
    const { a, uid, A, gid, hq, run } = await world();
    a.service.holding.requestCapital(gid, uid, 6_000_000_000);
    set(a, A, { site: { station: STATIONS[0]!.id, since: 0 }, level: 8 });
    a.service.sync(hq);
    const found = run({ type: "foundVenture", kind: "estate" });
    expect(found.ok ? "" : found.error).toBe("");
    const act = (action: string, args: object = {}) => run({ type: "ventureAct", kind: "estate", action, args });
    const funded = run({ type: "groupTransfer", from: "treasury", to: "estate", amount: Math.floor(a.service.sync(hq).group!.treasury!) });
    expect(funded.ok ? "" : funded.error).toBe("");
    expect(act("buyMallLand").ok).toBe(false);
    const before = a.service.sync(hq).ventures!.estate!.cash!;
    const bought = act("buyMallLand", { mallId: A });
    expect(bought.ok ? "" : bought.error).toBe("");
    const price = a.service.sync(A).site!.landPrice!;
    expect(a.service.sync(A).site!.owned).toBe(true);
    expect(before - a.service.sync(hq).ventures!.estate!.cash!).toBe(price);
    expect(act("buyMallLand", { mallId: A }).ok).toBe(false);
    expect(act("sellMallLand", { mallId: A }).ok).toBe(true);
    expect(a.service.sync(A).site!.owned).toBeUndefined();
  });

  it("集團估值含事業：把集團庫撥去開事業，估值不會憑空少掉整筆錢；點數負債要扣", async () => {
    const { a, uid, gid, hq, run } = await world();
    a.service.holding.requestCapital(gid, uid, 3_000_000_000);
    const before = a.service.holding.valueOf(gid);
    expect(run({ type: "foundVenture", kind: "staffing" }).ok).toBe(true);
    expect(run({ type: "groupTransfer", from: "treasury", to: "staffing", amount: 500_000_000 }).ok).toBe(true);
    const v = a.service.sync(hq).ventures!.staffing!;
    const spent = before - a.service.holding.valueOf(gid);
    expect(spent).toBeLessThan(500_000_000);
    expect(ventureBookValue(v as never, "staffing")).toBe(500_000_000);
    const fin = { cash: 100, assets: {}, deep: { finance: { reserve: 50, card: { liab: 30 } } } };
    expect(ventureBookValue(fin as never, "finance")).toBe(70);
  });

  it("沒有過半商場：不能開新事業；商場拿不到事業快照", async () => {
    const { a, uid, A, gid, hq, run } = await world();
    a.service.holding.requestCapital(gid, uid, 3_000_000_000);
    expect(run({ type: "foundVenture", kind: "staffing" }).ok).toBe(true);
    expect(Object.keys(a.service.sync(A).groupVentures ?? {})).toEqual(["staffing"]);
    a.repo.db.prepare("DELETE FROM hgroup_malls WHERE group_id = ?").run(gid);
    expect(a.service.sync(hq).hq?.malls).toBe(0);
    expect(a.service.sync(hq).ventures?.staffing).toBeDefined();
    const r = run({ type: "foundVenture", kind: "logistics" });
    expect(r.ok ? "" : r.error).toContain("沒有持股過半的商場");
    expect(a.service.sync(A).groupVentures).toBeUndefined();
  });

  it("總部：自動放在旗下商場的縣、換月扣地租、沒有商場的縣要重選、只能選有商場的縣", async () => {
    const { a, uid, A, gid, hq, run } = await world();
    a.service.holding.requestCapital(gid, uid, 3_000_000_000);
    set(a, A, { site: { station: STATIONS[0]!.id, since: 0 } });
    const s = a.service.sync(hq);
    const pref = STATIONS[0]!.pref;
    expect(s.hq?.pref).toBe(pref);
    expect(() => a.service.setHqPref(gid, uid, "nowhere")).toThrow(/沒有商場/);
    const before = a.service.sync(hq).group!.treasury!;
    clock.t += 9 * DAY; // 4 小時一個遊戲日：約 54 遊戲日，一定換過月
    const after = a.service.sync(hq).group!.treasury!;
    expect(after).toBeLessThanOrEqual(before - hqRent(pref));
    set(a, A, { site: undefined });
    expect(a.service.sync(hq).hq?.needPref).toBe(true);
    const r = run({ type: "foundVenture", kind: "logistics" });
    expect(r.ok ? "" : r.error).toContain("重選總部");
  });

  it("本部在世界裡代表集團：關係看旗下商場、指向旗下商場的事業往來改指本部、不能做商場的事", async () => {
    const { a, uid, A, hq } = await world();
    const B = a.service.createMall(uid, "路人商場").mallId;
    expect(() => a.service.assertInWorld(hq)).not.toThrow();
    expect(() => a.service.assertNotHq(hq)).toThrow(/商場的事/);
    expect(a.service.groupTarget(`m:${A}`)).toBe(`m:${hq}`);
    expect(a.service.groupTarget(`m:${B}`)).toBe(`m:${B}`);
    expect(a.service.relations.value(`m:${hq}`, `m:${B}`)).toBe(a.service.relations.value(`m:${A}`, `m:${B}`));
  });

  it("合併申報：持股 100% 商場的損益認到本部（只認一次），本部不重複付商場的薪資與固定資產稅", async () => {
    const { a, A, hq } = await world();
    a.service.sync(A);
    expect(a.service.sync(A).consolidated).toBe(true);
    clock.t += 3 * DAY;
    const mall = a.service.sync(A);
    expect(mall.consolidatedProfit).toBeDefined();
    const h = a.service.sync(hq);
    expect(h.hq!.taxSeen![A]).toBe(mall.consolidatedProfit);
    const fy = h.tax.fy.profit;
    expect(a.service.sync(hq).tax.fy.profit).toBe(fy);
    expect(h.tax.monthPayroll).toBe(0);
    expect(h.tax.bills.filter((b) => b.kind === "property" || b.kind === "site_rent")).toEqual([]);
    expect(h.funds).toBe(0);
  });

  it("集團上市：發行的是集團股份，股款進集團庫；旗下商場不能自己發行；集團股份不能走商場股權操作", async () => {
    const { a, uid, A, gid, hq, run } = await world();
    a.service.holding.requestCapital(gid, uid, 3_000_000_000);
    expect(run({ type: "foundVenture", kind: "staffing" }).ok).toBe(true);
    expect(() => a.service.ipo.open(A, uid, 500)).toThrow(/由集團發行/);
    expect(() => a.service.declareDividend(hq, uid, 1000)).toThrow(/集團/);
    const bob = await a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username: "bob", password: "password123", displayName: "bob" } });
    const bobId = a.repo.userByName("bob")!.id;
    expect(bob.statusCode).toBe(200);
    calm(a.service, a.service.createMall(bobId, "鮑伯商場").mallId);
    a.repo.vouchAllMembers();
    a.repo.addCash(bobId, 10_000_000_000);
    const s = structuredClone(a.service.sync(hq));
    s.group!.foundedTick = s.tick - 40 * 288;
    const day = s.today.day;
    s.reports = Array.from({ length: 7 }, (_, i) => ({ day: day - 7 + i, profit: 1_000_000_000 })) as never;
    (a.service as unknown as { cache: Map<number, MallState> }).cache.set(hq, s);
    const total = a.service.holding.view(gid, uid).total; // 注資已經增發過
    const offer = a.service.ipo.open(hq, uid, 500);
    a.service.ipo.order(bobId, offer.id, 200);
    const cash = a.service.holding.view(gid, uid).cash;
    clock.t += IPO.windowMs + 1;
    a.service.ipo.tick();
    const v = a.service.holding.view(gid, uid);
    expect(v.holders.find((x) => x.userId === bobId)?.shares).toBe(200);
    expect(v.total).toBe(total + 200);
    expect(v.cash).toBeGreaterThan(cash);
    expect(() => a.service.holding.buyback(gid, bobId, 10)).toThrow(/鎖定期/);
  });

  it("本部不能被股東會解散；本部與集團持股商場不能被管理操作刪掉或轉測試；持股人刪帳號整批擋下", async () => {
    const { a, uid, A, hq } = await world();
    expect(() => a.service.resolutions.propose(uid, hq, "dissolve", {})).toThrow(/個人財務/);
    expect(() => a.service.dissolveMall(hq)).toThrow(/不能解散/);
    expect(() => a.service.dissolveMall(A)).toThrow(/不能解散/);
    expect(() => a.service.adminMakeSandbox(uid, A)).toThrow(/不能轉成測試商場/);
    expect(() => a.service.adminDeleteUser(uid)).toThrow(/集團股份/);
    expect(a.service.holding.groupsOfUser(uid).length).toBe(1);
  });

  it("町聲個人帳號的身分改標自己掌權的集團", async () => {
    const { a, uid, gid, hq } = await world();
    const me = a.service.community.account({ userId: uid, mallId: hq }, `u:${uid}`);
    expect(me.person?.owns).toBe(a.service.holding.db.group(gid)!.name);
  });

  it("名錄：集團持股過半的商場標上集團名稱", async () => {
    const { a, A, gid } = await world();
    clock.t += 120_000;
    a.service.sync(A);
    const entry = a.service.world.view().entries.find((e) => e.key === `m:${A}`);
    expect(entry?.group).toBe(a.service.holding.db.group(gid)!.name);
  });

  it("股權表帶出集團持股與掌權者，成員名單的實際控制人跟著集團走", async () => {
    const { a, uid, A, gid } = await world();
    const g = a.service.holdings(A).holdingGroups!.find((x) => x.groupId === gid)!;
    expect(g.controller).toBe("alice");
    expect(a.service.members(A).find((m) => m.userId === uid)!.isController).toBe(true);
  });

  it("用集團庫開新商場：空商場、集團持股 100%、費用遞增，不佔個人開辦座數；非掌權者或庫不夠就整筆不動", async () => {
    const { a, uid, gid, hq } = await world();
    expect(() => a.service.openGroupMall(gid, uid, "二號店")).toThrow(/集團庫不夠|車站/);
    a.service.holding.requestCapital(gid, uid, 3_000_000_000);
    const before = a.service.holding.view(gid, uid).cash;
    const personal = a.repo.mallsFounded(uid);
    const station = STATIONS[0]!.id;
    expect(() => a.service.openGroupMall(gid, uid + 999, "別人", station)).toThrow(/掌權者/);
    const seen: number[] = [];
    const off = a.service.subscribe((_id, m) => void (m.type === "state" && m.mallId === hq && seen.push((m.state as MallState).hq?.malls ?? 0)));
    const { mallId } = a.service.openGroupMall(gid, uid, "二號店", station);
    off();
    expect(seen.at(-1)).toBe(2);
    const v = a.service.holding.view(gid, uid);
    expect(v.cash).toBe(before - foundingFee(1));
    expect(v.malls.find((m) => m.mallId === mallId)).toMatchObject({ pct: 100, controlled: true });
    expect(a.service.sync(mallId).funds).toBe(FOUNDING_COST);
    expect(a.service.sync(mallId).shops).toEqual([]);
    expect(a.repo.sharesOf(mallId, uid)).toBe(0);
    expect(a.repo.mallsFounded(uid)).toBe(personal);
    expect(a.service.authorityOf(mallId)).toBe(uid);
    expect(a.service.sync(hq).hq?.openNo).toBe(2);
    expect(a.service.sync(hq).hq?.malls).toBe(2);
  });

  it("100% 子公司上繳／撥入：錢守恆；要留帳單與借款、虧損不能上繳、非掌權者不行", async () => {
    const { a, uid, A, gid, hq } = await world();
    const total = () => Math.round(a.service.sync(A).funds + a.service.holding.view(gid, uid).cash);
    const start = total();
    const funds = Math.floor(a.service.sync(A).funds);
    a.service.transferGroupFunds(gid, uid, A, "up", 100_000_000);
    expect(total()).toBe(start);
    expect(Math.floor(a.service.sync(A).funds)).toBe(funds - 100_000_000);
    a.service.transferGroupFunds(gid, uid, A, "down", 40_000_000);
    expect(total()).toBe(start);
    expect(a.service.sync(hq).hq?.wholly?.[0]).toMatchObject({ id: A, loss: false });
    expect(() => a.service.transferGroupFunds(gid, uid + 999, A, "up", 1)).toThrow(/掌權者/);
    expect(() => a.service.transferGroupFunds(gid, uid, A, "down", 10_000_000_000)).toThrow(/集團庫不夠/);
    const s = structuredClone(a.service.sync(A));
    s.finance = { ...(s.finance ?? { loans: [], history: [], score: 60, nextId: 1 }), loans: [{ id: "L1", outstanding: Math.floor(s.funds) } as never] } as never;
    (a.service as unknown as { cache: Map<number, MallState> }).cache.set(A, s);
    expect(() => a.service.transferGroupFunds(gid, uid, A, "up", 1)).toThrow(/最多只能上繳 0/);
    set(a, A, { finance: undefined, consolidatedProfit: -1 });
    expect(() => a.service.transferGroupFunds(gid, uid, A, "up", 1)).toThrow(/虧損/);
  });
});
