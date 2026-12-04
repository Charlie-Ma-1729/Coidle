import { afterEach, describe, expect, it } from "vitest";
import { STARTER_QUESTS, TALENT_MEDIA, WORLD_EPOCH_MS, nearbyEventMult, type GState, type MallState } from "@coidle/shared";
import { buildApp } from "./app";
import { calm } from "./testutil";
import { resolveChoice } from "./sim/events";
import { createRng } from "./sim/rng";
import { MEDIA_DAY_MS } from "./world/media";
import { makeShop } from "./sim/state";

// 藝人作品首發：申請、商場主同意、宣傳費、需求加成、分成。

const clock = { t: WORLD_EPOCH_MS + 86_400_000 };
const opened: ReturnType<typeof buildApp>[] = [];
afterEach(async () => {
  TALENT_MEDIA.enabled = false;
  while (opened.length) await opened.pop()!.app.close();
});

async function world() {
  TALENT_MEDIA.enabled = true;
  clock.t = WORLD_EPOCH_MS + 86_400_000;
  const a = buildApp({ config: { dbPath: ":memory:" }, now: () => clock.t });
  opened.push(a);
  const res = await a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username: "alice", password: "password123", displayName: "alice" } });
  const cookie = `coidle_sid=${res.cookies.find((x) => x.name === "coidle_sid")!.value}`;
  const uid = (await a.app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).json().user.id as number;
  const mall = a.service.createMall(uid, "甲商場").mallId;
  calm(a.service, mall);
  const cache = (a.service as unknown as { cache: Map<number, MallState> }).cache;
  const s = structuredClone(a.service.sync(mall));
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  const talent: GState = { since: 0, assets: {}, prices: {}, xp: {}, hist: [], log: [], profit: 0, revenue: 0, cost: 0, cash: 100_000_000, deep: { talent: { artists: [], works: [{ id: 1, job: "album", artist: "singer-001", pay: 1_000_000, pop: 50, made: 1e9 }] } } } as unknown as GState;
  (s as { ventures?: unknown }).ventures = { talent };
  s.shops.push(makeShop(s, "vinyl", "黑膠行", 5));
  cache.set(mall, s);
  return { a, uid, mall, cache };
}
const venture = (s: MallState) => (s.ventures as unknown as Record<string, GState>).talent!;

describe("作品首發", () => {
  it("同意後付宣傳費、加需求、逐日發分成，期滿進上架期", async () => {
    const { a, uid, mall } = await world();
    const svc = a.service.media;
    expect(() => svc.offer(mall, uid, "talent", 1, "goods", mall)).toThrow(/不能/);
    const id = svc.offer(mall, uid, "talent", 1, "record", mall);
    expect(() => svc.offer(mall, uid, "talent", 1, "record", mall)).toThrow(/回覆/);
    const before = venture(a.service.sync(mall)).cash!;
    svc.accept(mall, uid, id);
    const fee = svc.list(mall).deals[0]!.fee;
    let s = a.service.sync(mall);
    expect(venture(s).cash).toBe(before - fee);
    expect(svc.list(mall).works).toHaveLength(0);
    expect(s.modifiers.filter((m) => m.kind === "demand" && m.tag === "media")).toMatchObject([{ category: "vinyl", mult: 1.25 }]);
    clock.t += MEDIA_DAY_MS * 5;
    svc.tick();
    s = a.service.sync(mall);
    expect(s.modifiers.filter((m) => m.kind === "demand" && m.tag === "media")).toHaveLength(1);
    const mid = svc.list(mall).deals[0]!;
    expect(mid).toMatchObject({ status: "live", day: 5 });
    expect(mid.earned).toBeGreaterThan(0);
    svc.tick();
    expect(svc.list(mall).deals[0]!.earned).toBe(mid.earned);
    clock.t += MEDIA_DAY_MS * 20;
    svc.tick();
    expect(svc.list(mall).deals[0]).toMatchObject({ status: "done", day: 10 });
    expect(venture(a.service.sync(mall)).profit).toBe(svc.list(mall).deals[0]!.earned - fee);
  });
  it("同意後跳出簽售會事件；大型宣傳付活動費、加成更高；沒回應＝照常舉辦", async () => {
    const { a, uid, mall, cache } = await world();
    const svc = a.service.media;
    svc.accept(mall, uid, svc.offer(mall, uid, "talent", 1, "record", mall));
    const s = structuredClone(a.service.sync(mall));
    const p = s.pending.find((x) => x.defId === "media_signing")!;
    expect(p).toBeTruthy();
    svc.tick();
    const funds = s.funds;
    resolveChoice(s, p.uid, "big", createRng(1));
    expect(s.funds).toBe(funds - TALENT_MEDIA.eventCost);
    cache.set(mall, s);
    svc.tick();
    expect(a.service.sync(mall).modifiers.find((m) => m.kind === "demand" && m.tag === "media")).toMatchObject({ mult: 1.375 });
    expect(Object.values(a.service.nearby.active()).map((x) => x.kind)).toEqual(["media_signing_big"]);
    expect(nearbyEventMult("media_signing_big", "local", 1)).toBeCloseTo(0.94);
    expect(nearbyEventMult("media_signing", "local", 1)).toBeCloseTo(0.97);
  });
  it("首發後別人的商場可以上架：加成減半、分成遞減入帳、下架後不能再上、期滿結束", async () => {
    const { a, uid, mall, cache } = await world();
    const svc = a.service.media;
    const id = svc.offer(mall, uid, "talent", 1, "record", mall);
    svc.accept(mall, uid, id);
    expect(() => svc.shelve(mall, uid, id)).toThrow(/上架期/);
    const res = await a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username: "bob", password: "password123", displayName: "bob" } });
    const cookie = `coidle_sid=${res.cookies.find((x) => x.name === "coidle_sid")!.value}`;
    const bob = (await a.app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).json().user.id as number;
    const B = a.service.createMall(bob, "乙商場").mallId;
    calm(a.service, B);
    clock.t += MEDIA_DAY_MS * 10;
    svc.tick();
    expect(() => svc.shelve(B, bob, id)).toThrow(/沒有對應/);
    const s = structuredClone(a.service.sync(B));
    s.shops.push(makeShop(s, "vinyl", "唱片行", 5));
    s.totalRevenue = Math.max(1, s.totalRevenue);
    cache.set(B, s);
    svc.shelve(B, bob, id);
    expect(a.service.sync(B).modifiers.find((m) => m.kind === "demand" && m.tag === "media")).toMatchObject({ mult: 1.125 });
    const before = svc.list(mall).deals[0]!.earned;
    clock.t += MEDIA_DAY_MS * 3;
    svc.tick();
    expect(svc.list(mall).deals[0]!.earned).toBeGreaterThan(before);
    expect(svc.list(B).shelf[0]).toMatchObject({ listed: true, daysLeft: 12 });
    svc.unshelve(B, bob, id);
    expect(a.service.sync(B).modifiers.filter((m) => m.kind === "demand" && m.tag === "media")).toHaveLength(0);
    expect(() => svc.shelve(B, bob, id)).toThrow(/過了|上架過/);
    clock.t += MEDIA_DAY_MS * 20;
    svc.tick();
    expect(svc.list(mall).deals[0]!.status).toBe("done");
    expect(svc.list(B).shelf).toHaveLength(0);
  });
  it("婉拒與逾期不收費；沒有對應的店不能申請", async () => {
    const { a, uid, mall, cache } = await world();
    const svc = a.service.media;
    const id = svc.offer(mall, uid, "talent", 1, "record", mall);
    svc.decline(mall, uid, id);
    expect(venture(a.service.sync(mall)).cash).toBe(100_000_000);
    const id2 = svc.offer(mall, uid, "talent", 1, "record", mall);
    clock.t += TALENT_MEDIA.offerMs + 1;
    expect(() => svc.accept(mall, uid, id2)).toThrow(/結束/);
    const s = structuredClone(a.service.sync(mall));
    s.shops = s.shops.filter((x) => x.category !== "vinyl");
    cache.set(mall, s);
    expect(() => svc.offer(mall, uid, "talent", 1, "record", mall)).toThrow(/沒有對應/);
  });
});
