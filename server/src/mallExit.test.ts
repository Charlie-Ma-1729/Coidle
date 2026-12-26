import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { EXIT, SITE_FEATURE, STARTER_QUESTS, TICKS_PER_DAY, WORLD_EPOCH_MS, goodwillValue, npcBuyBid, type MallState } from "@coidle/shared";
import { buildApp } from "./app";
import { stepTick } from "./sim/step";

// 休館、營業權讓渡、撤店退租
const DAY = 86_400_000;
const clock = { t: WORLD_EPOCH_MS + DAY };
const opened: ReturnType<typeof buildApp>[] = [];
beforeAll(() => void (SITE_FEATURE.enabled = true));
afterEach(async () => {
  while (opened.length) await opened.pop()!.app.close();
});
function make() {
  clock.t = WORLD_EPOCH_MS + DAY;
  const a = buildApp({ config: { dbPath: ":memory:" }, now: () => clock.t });
  opened.push(a);
  const user = (name: string) => a.repo.createUser(name, name, "x", clock.t);
  const alice = user("alice");
  const bob = user("bob");
  const mallId = a.service.createMall(alice, "甲商場").mallId;
  const set = (fn: (s: MallState) => void) => {
    const s = structuredClone(a.service.sync(mallId));
    fn(s);
    (a.service as unknown as { cache: Map<number, MallState> }).cache.set(mallId, s);
  };
  set((s) => {
    for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
    s.funds = 1e9;
    s.site = { station: "tokyo", since: s.tick };
    s.profitHist = Array(90).fill(3_000_000);
  });
  /** 假裝開幕很久了 */
  const age = () => a.repo.db.prepare("UPDATE malls SET created_at = 0 WHERE id = ?").run(mallId);
  const pass = () => void ((a.service as unknown as { equityBlockerOf: () => null }).equityBlockerOf = () => null);
  return { a, alice, bob, mallId, set, age, pass };
}

describe("休館", () => {
  it("休館中沒有客人、只付維持費；滿 30 天才能重開", () => {
    const { a, alice, mallId } = make();
    a.service.exit.startRecess(mallId, alice, true);
    const s = structuredClone(a.service.sync(mallId));
    const funds = s.funds;
    for (let i = 0; i < 2 * TICKS_PER_DAY; i++) stepTick(s);
    expect(s.today.groups).toBe(0);
    expect(funds - s.funds).toBeGreaterThan(0);
    expect(s.reports.at(-1)!.revenue).toBe(0);
    expect(() => a.service.exit.reopen(mallId, alice)).toThrow(/至少/);
  });
  it("準備期滿自動重開", () => {
    const { a, alice, mallId, set } = make();
    a.service.exit.startRecess(mallId, alice, false);
    set((s) => void (s.recess!.since -= EXIT.recessMinDays * TICKS_PER_DAY));
    a.service.exit.reopen(mallId, alice);
    const s = structuredClone(a.service.sync(mallId));
    for (let i = 0; i <= EXIT.reopenDays * TICKS_PER_DAY; i++) stepTick(s);
    expect(s.recess).toBeUndefined();
  });
});

describe("營業權讓渡", () => {
  it("開幕未滿 180 天、開價超出範圍都不行", () => {
    const { a, alice, mallId, age } = make();
    const v = goodwillValue(a.service.sync(mallId));
    expect(() => a.service.exit.list(mallId, alice, v, false)).toThrow(/180/);
    age();
    expect(() => a.service.exit.list(mallId, alice, v * 2, false)).toThrow(/開價/);
  });
  it("玩家受讓：賣方拿到款項、買方拿到商場與股份", () => {
    const { a, alice, bob, mallId, age, pass } = make();
    age();
    const v = goodwillValue(a.service.sync(mallId));
    a.service.exit.list(mallId, alice, v, false);
    a.repo.addCash(bob, 1e10);
    expect(() => a.service.exit.offer(bob, mallId, v, null)).toThrow(); // 新帳號過不了股權交易門檻
    pass();
    a.service.exit.offer(bob, mallId, v, null);
    const offer = a.service.exit.view(mallId).listing!.offers.find((o) => o.from === "bob")!;
    const before = a.repo.walletOf(alice);
    a.service.exit.accept(mallId, alice, offer.id);
    expect(a.repo.walletOf(alice)).toBeGreaterThan(before);
    expect(a.repo.member(mallId, alice)).toBeUndefined();
    expect(a.repo.sharesOf(mallId, bob)).toBeGreaterThan(0);
    expect(a.repo.walletOf(bob)).toBeLessThan(1e10);
    expect(a.service.exit.market()).toEqual([]);
  });
  it("集團受讓：集團庫付款、商場併入集團", () => {
    const { a, alice, bob, mallId, age, pass } = make();
    age();
    pass();
    const v = goodwillValue(a.service.sync(mallId));
    a.service.exit.list(mallId, alice, v, false);
    let treasury = 1e10;
    const added: number[] = [];
    const host = (a.service.exit as unknown as { host: Record<string, unknown> }).host;
    Object.assign(host, {
      controllerOf: () => bob,
      groupTreasury: () => treasury,
      addGroupTreasury: (_g: number, d: number) => void (treasury += d),
      addGroupMall: (_g: number, id: number) => void added.push(id),
    });
    a.service.exit.offer(bob, mallId, v, 7);
    const offer = a.service.exit.view(mallId).listing!.offers.find((o) => o.price === v)!;
    a.service.exit.accept(mallId, alice, offer.id);
    expect(treasury).toBeLessThan(1e10 - v);
    expect(added).toEqual([mallId]);
  });
  it("NPC 成交：原主人拿到錢、商場留在原站沒有玩家成員", () => {
    const { a, alice, mallId, age, pass } = make();
    age();
    pass();
    a.service.exit.list(mallId, alice, goodwillValue(a.service.sync(mallId)), false);
    a.repo.db.prepare("UPDATE mall_offers SET visible_tick = 0").run();
    const offer = a.service.exit.view(mallId).listing!.offers[0]!;
    a.service.exit.accept(mallId, alice, offer.id);
    expect(a.repo.member(mallId, alice)).toBeUndefined();
    expect(a.repo.mallById(mallId)).toBeDefined();
    expect(a.repo.siteOf(mallId)).toBeDefined();
    a.service.tickAll();
  });
  it("股東會通過後才撤店", () => {
    const { a, alice, bob, mallId, set, pass } = make();
    pass();
    a.repo.addMember(mallId, bob, "gm", false, clock.t);
    const total = a.repo.sharesOf(mallId, alice);
    a.repo.setShares(mallId, alice, Math.ceil(total * 0.6));
    a.repo.setShares(mallId, bob, total - Math.ceil(total * 0.6));
    set((s) => void (s.funds = 1e9));
    a.service.resolutions.propose(alice, mallId, "exit", { op: "close" });
    expect(a.repo.mallById(mallId)).toBeDefined(); // 60% 不到三分之二
    a.service.resolutions.vote(bob, a.repo.openResolutions(mallId)[0]!.id, true);
    expect(a.repo.mallById(mallId)).toBeUndefined();
    expect(a.repo.walletOf(bob)).toBeGreaterThan(0);
  });
  it("NPC：賺錢的大站會出價、幾天後才看得到；虧損沒人要", () => {
    const { a, alice, mallId, set, age } = make();
    age();
    const s = a.service.sync(mallId);
    expect(npcBuyBid(s, [0.9, 0, 0.5])!.price).toBeGreaterThan(goodwillValue(s) * 0.8);
    a.service.exit.list(mallId, alice, goodwillValue(s), false);
    expect(a.service.exit.view(mallId).listing!.offers).toEqual([]);
    set((m) => void (m.profitHist = Array(90).fill(-1)));
    expect(npcBuyBid(a.service.sync(mallId), [0.9, 0, 0.5])).toBeNull();
  });
});

describe("撤店退租", () => {
  it("錢分給股東、商場消失", () => {
    const { a, alice, mallId, pass } = make();
    expect(() => a.service.exit.close(mallId, alice)).toThrow(); // 新帳號不能把起始資金撤店變現
    pass();
    const before = a.repo.walletOf(alice);
    const net = a.service.exit.close(mallId, alice);
    expect(net).toBeGreaterThan(0);
    expect(a.repo.walletOf(alice)).toBeGreaterThan(before);
    expect(a.repo.mallById(mallId)).toBeUndefined();
  });
  it("付不起原狀回復就不能撤；多位股東要走股東會", () => {
    const { a, alice, bob, mallId, set, pass } = make();
    pass();
    set((s) => void (s.funds = -1e12));
    expect(() => a.service.exit.close(mallId, alice)).toThrow(/還差/);
    a.repo.addMember(mallId, bob, "gm", false, clock.t);
    a.repo.setShares(mallId, bob, 100);
    expect(() => a.service.exit.close(mallId, alice)).toThrow(/股東會/);
  });
});
