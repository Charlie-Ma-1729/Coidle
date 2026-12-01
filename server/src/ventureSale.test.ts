import { afterEach, describe, expect, it } from "vitest";
import { GROUP_MIN_REVENUE, SALE, STARTER_QUESTS, WORLD_EPOCH_MS, salePriceRange, type GState, type MallState } from "@coidle/shared";
import { buildApp } from "./app";
import { applyCommand } from "./sim";
import { valueOfVenture } from "./world/ventureSale";
import { calm } from "./testutil";

// 事業出售：價款與現金在兩個集團庫之間搬、總量不變；事業整個搬到買方；門檻與價格範圍。

const DAY = 86_400_000;
const clock = { t: WORLD_EPOCH_MS + 60 * DAY };
const opened: ReturnType<typeof buildApp>[] = [];
afterEach(async () => {
  while (opened.length) await opened.pop()!.app.close();
});
type App = ReturnType<typeof buildApp>;
const cacheOf = (a: App) => (a.service as unknown as { cache: Map<number, MallState> }).cache;
const tre = (a: App, m: number) => a.service.sync(m).group!.treasury!;
const ventsOf = (a: App, m: number) => a.service.sync(m).ventures as Record<string, GState>;

async function reg(a: App, username: string) {
  const res = await a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username, password: "password123", displayName: username } });
  const cookie = `coidle_sid=${res.cookies.find((x) => x.name === "coidle_sid")!.value}`;
  const me = (await a.app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).json();
  return me.user.id as number;
}

async function setup(opts: { friendly?: boolean } = {}) {
  clock.t = WORLD_EPOCH_MS + 60 * DAY;
  const a = buildApp({ config: { dbPath: ":memory:" }, now: () => clock.t });
  opened.push(a);
  const u1 = await reg(a, "alice");
  const u2 = await reg(a, "bob");
  const m1 = a.service.createMall(u1, "甲商場").mallId;
  const m2 = a.service.createMall(u2, "乙商場").mallId;
  calm(a.service, m1, m2);
  for (const [id, name] of [[m1, "甲集團"], [m2, "乙集團"]] as const) {
    let s = structuredClone(a.service.sync(id));
    for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
    s.level = 8;
    s.funds = 50_000_000_000;
    s.totalRevenue = GROUP_MIN_REVENUE + 1;
    const r = applyCommand(s, { type: "foundGroup", name });
    if (!r.ok) throw new Error(r.error);
    s = r.state;
    s.group!.treasury = 50_000_000_000;
    cacheOf(a).set(id, s);
  }
  // 賣方開一個物流事業、買資產、注入現金，並把開辦日往前推
  let s = structuredClone(a.service.sync(m1));
  const steps = [
    { type: "foundVenture", kind: "logistics" },
    { type: "groupTransfer", from: "treasury", to: "logistics", amount: 1_000_000_000 },
    { type: "ventureOps", kind: "logistics", assets: { trucks: 4 } },
  ] as const;
  for (const c of steps) {
    const r = applyCommand(s, c);
    if (!r.ok) throw new Error(r.error);
    s = r.state;
  }
  (s.ventures as Record<string, GState>).logistics!.since = Math.floor(s.tick / 288) - 40;
  cacheOf(a).set(m1, s);
  if (opts.friendly !== false) {
    const now = clock.t;
    for (let i = 0; i < 20; i++) {
      a.repo.addAlliance(`m:${m1}`, `m:${m2}`, "ended", now - i * DAY - 1000, now, now - i * DAY - 1000, now - i * DAY);
      a.repo.addTrade(now - i * DAY - 500, m1, m2, "funds", 10_000);
    }
  }
  return { a, m1, m2 };
}

describe("事業出售", () => {
  it("成交：價款與現金守恆，事業整個搬到買方（累計損益＝−成交價、歸零現金、清掉標案與考核）", async () => {
    const t = await setup();
    const v0 = ventsOf(t.a, t.m1).logistics!;
    const value = valueOfVenture(v0, "logistics");
    const { min } = salePriceRange(value);
    const cash = Math.round(v0.cash ?? 0);
    const price = Math.max(min, Math.round(value));
    const sumBefore = tre(t.a, t.m1) + tre(t.a, t.m2) + cash;
    const d = t.a.service.sales.propose(t.m1, `m:${t.m2}`, "logistics", price);
    expect(d.status).toBe("pending");
    const done = t.a.service.sales.respond(t.m2, d.id, true);
    expect(done.status).toBe("done");
    expect(ventsOf(t.a, t.m1).logistics).toBeUndefined();
    const moved = ventsOf(t.a, t.m2).logistics!;
    expect(moved).toBeDefined();
    expect(moved.cash).toBe(0);
    expect(moved.profit).toBe(-price);
    expect(moved.assets).toEqual(v0.assets);
    expect(moved.tn).toBeUndefined();
    // 守恆：兩個集團庫的總和（＋賣方取回的事業現金）不變
    expect(tre(t.a, t.m1) + tre(t.a, t.m2)).toBe(sumBefore);
    expect(tre(t.a, t.m2)).toBe(50_000_000_000 - price);
  });

  it("價格要在估值 60%–140%；婉拒與撤回不動任何東西；逾時失效", async () => {
    const t = await setup();
    const value = valueOfVenture(ventsOf(t.a, t.m1).logistics!, "logistics");
    const r = salePriceRange(value);
    expect(() => t.a.service.sales.propose(t.m1, `m:${t.m2}`, "logistics", r.min - 1)).toThrow(/成交價/);
    expect(() => t.a.service.sales.propose(t.m1, `m:${t.m2}`, "logistics", r.max + 1)).toThrow(/成交價/);
    const a0 = tre(t.a, t.m1);
    const d = t.a.service.sales.propose(t.m1, `m:${t.m2}`, "logistics", r.max);
    expect(() => t.a.service.sales.propose(t.m1, `m:${t.m2}`, "logistics", r.max)).toThrow(/已經有一份/);
    expect(t.a.service.sales.respond(t.m2, d.id, false).status).toBe("declined");
    const d2 = t.a.service.sales.propose(t.m1, `m:${t.m2}`, "logistics", r.min);
    expect(() => t.a.service.sales.cancel(t.m2, d2.id)).toThrow();
    expect(t.a.service.sales.cancel(t.m1, d2.id).status).toBe("cancelled");
    const d3 = t.a.service.sales.propose(t.m1, `m:${t.m2}`, "logistics", r.min);
    clock.t += SALE.inviteMs + 1000;
    t.a.service.sales.tick();
    expect(t.a.repo.saleById(d3.id)!.status).toBe("expired");
    expect(tre(t.a, t.m1)).toBe(a0);
    expect(ventsOf(t.a, t.m1).logistics).toBeDefined();
  });

  it("門檻：關係不夠、關係企業、合資中、標案在身、剛開辦、買方集團庫不夠都不能成交", async () => {
    const cold = await setup({ friendly: false });
    expect(() => cold.a.service.sales.propose(cold.m1, `m:${cold.m2}`, "logistics", 1)).toThrow(/關係/);
    const t = await setup();
    const value = valueOfVenture(ventsOf(t.a, t.m1).logistics!, "logistics");
    const price = Math.round(value);
    const mutate = (fn: (v: GState) => void) => {
      const s = structuredClone(t.a.service.sync(t.m1));
      fn((s.ventures as Record<string, GState>).logistics!);
      cacheOf(t.a).set(t.m1, s);
    };
    mutate((v) => (v.jv = { dealId: 1, partner: 9, partnerName: "x", share: 0.3, capital: 1, total: 3, hwm: 0, lastPay: 0, paidOut: 0, outbox: [], rel: 70 }));
    expect(() => t.a.service.sales.propose(t.m1, `m:${t.m2}`, "logistics", price)).toThrow(/合資/);
    mutate((v) => delete v.jv);
    mutate((v) => (v.tn = { bids: { x: {} as never }, contracts: [], done: {}, breach: 0, recent: [] }));
    expect(() => t.a.service.sales.propose(t.m1, `m:${t.m2}`, "logistics", price)).toThrow(/標案/);
    mutate((v) => delete v.tn);
    mutate((v) => (v.since += 30));
    expect(() => t.a.service.sales.propose(t.m1, `m:${t.m2}`, "logistics", price)).toThrow(/開辦要滿/);
    mutate((v) => (v.since -= 30));
    const d = t.a.service.sales.propose(t.m1, `m:${t.m2}`, "logistics", price);
    const s2 = structuredClone(t.a.service.sync(t.m2));
    s2.group!.treasury = 1000;
    cacheOf(t.a).set(t.m2, s2);
    expect(() => t.a.service.sales.respond(t.m2, d.id, true)).toThrow(/集團庫不夠/);
    expect(ventsOf(t.a, t.m1).logistics).toBeDefined();
    expect(tre(t.a, t.m2)).toBe(1000);
  });
});
