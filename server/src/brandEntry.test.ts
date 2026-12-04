import { afterEach, describe, expect, it } from "vitest";
import { BRAND_ENTRY, ENTRY, STARTER_QUESTS, WORLD_EPOCH_MS, entryBand, entryQuote, foodOf, type GState, type MallState } from "@coidle/shared";
import { buildApp } from "./app";
import { calm } from "./testutil";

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
  const food: GState = { since: 0, assets: {}, prices: {}, xp: {}, hist: [], log: [], profit: 0, revenue: 0, cost: 0, cash: 0, deep: { food: { brands: [{ dish: "b1", cat: "ramen", name: "麵屋甲", icon: "🍱", q: 70, sig: false, ver: 0, rarity: 60, made: 0 }], outlets: [], aw: 40 } } } as unknown as GState;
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
  it("API：成員讀得到清單", async () => {
    const a = world();
    const w = await solo(a);
    const res = await a.app.inject({ method: "GET", url: `/api/malls/${w.mall}/brand-entries`, headers: { cookie: w.u.cookie } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ enabled: true, targets: [{ mallId: w.mall }] });
  });
});
