import { afterEach, describe, expect, it } from "vitest";
import { COMMISSION_BY_KIND, GROUP_MIN_REVENUE, STARTER_QUESTS, WORLD_EPOCH_MS, commissionRange, dayOfTick, jointOpenOn, type GState, type JointTender, type MallState } from "@coidle/shared";
import { buildApp } from "./app";
import { applyCommand } from "./sim";
import { calm } from "./testutil";

// 集團之間的往來（D3）：事業間委託（發包方每天付款、承包事業收款與履約成本，零和）、集團間聯合投標（兩邊各付保證金、開標結果一致）。

const DAY = 86_400_000;
const GAME_DAY = DAY / 6; // 真實 4 小時＝1 遊戲日
const clock = { t: WORLD_EPOCH_MS + 60 * DAY };
const opened: ReturnType<typeof buildApp>[] = [];
afterEach(async () => {
  while (opened.length) await opened.pop()!.app.close();
});
type App = ReturnType<typeof buildApp>;
const cacheOf = (a: App) => (a.service as unknown as { cache: Map<number, MallState> }).cache;
const ventsOf = (a: App, m: number) => a.service.sync(m).ventures as Record<string, GState>;
const tre = (a: App, m: number) => a.service.sync(m).group!.treasury!;

async function reg(a: App, username: string) {
  const res = await a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username, password: "password123", displayName: username } });
  const cookie = `coidle_sid=${res.cookies.find((x) => x.name === "coidle_sid")!.value}`;
  const me = (await a.app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).json();
  return me.user.id as number;
}

/** 兩座友好的商場，各有集團；甲開 kindA、乙開 kindB（有營運紀錄、入札等級 A、現金充足） */
async function setup(kindA: string, kindB: string) {
  clock.t = WORLD_EPOCH_MS + 60 * DAY;
  const a = buildApp({ config: { dbPath: ":memory:" }, now: () => clock.t });
  opened.push(a);
  const u1 = await reg(a, "alice");
  const u2 = await reg(a, "bob");
  const m1 = a.service.createMall(u1, "甲商場").mallId;
  const m2 = a.service.createMall(u2, "乙商場").mallId;
  calm(a.service, m1, m2);
  for (const [id, name, kind] of [[m1, "甲集團", kindA], [m2, "乙集團", kindB]] as const) {
    let s = structuredClone(a.service.sync(id));
    for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
    s.level = 8;
    s.funds = 50_000_000_000;
    s.totalRevenue = GROUP_MIN_REVENUE + 1;
    for (const c of [{ type: "foundGroup", name }, { type: "foundVenture", kind }] as const) {
      const r = applyCommand(s, c);
      if (!r.ok) throw new Error(r.error);
      s = r.state;
    }
    s.group!.treasury = 50_000_000_000;
    const v = (s.ventures as Record<string, GState>)[kind]!;
    v.cash = 5_000_000_000;
    v.since = dayOfTick(s.tick) - 40;
    const day = dayOfTick(s.tick);
    v.hist = Array.from({ length: 10 }, (_, i) => ({ day: day - 10 + i, revenue: 100_000_000, cost: 70_000_000, m: {} }));
    v.tn = { bids: {}, contracts: [], done: { osaka: 12, hyogo: 12, kyoto: 12, nara: 12, wakayama: 12 }, breach: 0, recent: [] };
    // 商場本身的日報：委託市價用它算
    s.reports = Array.from({ length: 7 }, (_, i) => ({ day: day - 7 + i, date: "", revenue: 20_000_000, rentIncome: 0, purchases: 0, fixed: 0, repairs: 0, profit: 0, groups: 0, units: 0, walkouts: 0, avgSat: {}, shops: [], localRep: { start: 0, end: 0 }, touristHeat: { start: 0, end: 0 }, events: [], headline: "", notes: [] })) as unknown as MallState["reports"];
    cacheOf(a).set(id, s);
  }
  const now = clock.t;
  for (let i = 0; i < 20; i++) {
    a.repo.addAlliance(`m:${m1}`, `m:${m2}`, "ended", now - i * DAY - 1000, now, now - i * DAY - 1000, now - i * DAY);
    a.repo.addTrade(now - i * DAY - 500, m1, m2, "funds", 10_000);
  }
  return { a, m1, m2 };
}

describe("事業間委託", () => {
  it("發包 → 承包：每天付款、款進承包事業營收、履約成本照收款比例；錢零和", async () => {
    const { a, m1, m2 } = await setup("hotel", "logistics");
    const range = commissionRange("logistics", 20_000_000);
    const rate = range.market;
    expect(rate).toBeGreaterThan(0);
    // 價格要在市價 60%–140%
    expect(() => a.service.deals.proposeCommission(m1, `m:${m2}`, "logistics", Math.round(range.max * 1.5), 10)).toThrow(/每日委託款/);
    const d = a.service.deals.proposeCommission(m1, `m:${m2}`, "logistics", rate, 10);
    expect(d.status).toBe("pending");
    expect(() => a.service.deals.respond(m2, d.id, true, "hotel")).toThrow(); // 種類不對
    const ok = a.service.deals.respond(m2, d.id, true, "logistics");
    expect(ok.status).toBe("active");
    const out = a.service.sync(m1).group!.cmOut![0]!;
    expect(out.rate).toBe(rate);
    expect(ventsOf(a, m2).logistics!.cmIn!.deals[0]!.cost).toBeLessThan(rate); // 履約成本低於收款（有日常毛利）
    const t0 = tre(a, m1);
    const cash0 = ventsOf(a, m2).logistics!.cash!;
    clock.t += 5 * GAME_DAY;
    a.service.sync(m1);
    a.service.sync(m2);
    for (let i = 0; i < 3; i++) {
      a.service.deals.tick(); // 取走付款通知、寄給承包方
      a.service.sync(m2);
    }
    clock.t += 1 * GAME_DAY;
    a.service.deals.tick();
    const paid = a.service.sync(m1).group!.cmOut![0]!.paid;
    expect(paid).toBeGreaterThan(0);
    expect(t0 - tre(a, m1)).toBe(paid); // 發包方集團庫少的就是付出去的
    const v2 = ventsOf(a, m2).logistics!;
    const earned = v2.cmIn!.deals[0]!.earned; // 已收進來的
    expect(earned).toBeGreaterThan(0);
    expect(earned).toBeLessThanOrEqual(paid);
    expect(v2.hist.some((h) => h.revenue >= rate)).toBe(true); // 收到的款併進了當天營收
    void cash0;
  });

  it("發包方好處：進貨運費下降（有上限）；結束後立刻停止付款", async () => {
    const { a, m1, m2 } = await setup("hotel", "logistics");
    const rate = commissionRange("logistics", 20_000_000).market;
    const d = a.service.deals.proposeCommission(m1, `m:${m2}`, "logistics", rate, 10);
    a.service.deals.respond(m2, d.id, true, "logistics");
    expect(COMMISSION_BY_KIND.logistics!.fx.purchaseMult).toBeLessThan(1);
    const end = a.service.deals.cancel(m1, d.id);
    expect(end.status).toBe("cancelled");
    expect(a.service.sync(m1).group!.cmOut).toBeUndefined();
    expect(ventsOf(a, m2).logistics!.cmIn?.deals ?? []).toHaveLength(0);
  });

  it("門檻：自己不能對自己、集團庫不夠、只有被邀請方能回覆、承包中的事業不能撤退", async () => {
    const { a, m1, m2 } = await setup("hotel", "logistics");
    const rate = commissionRange("logistics", 20_000_000).market;
    expect(() => a.service.deals.proposeCommission(m1, `m:${m1}`, "logistics", rate, 10)).toThrow();
    const s = structuredClone(a.service.sync(m1));
    s.group!.treasury = rate * 2;
    cacheOf(a).set(m1, s);
    expect(() => a.service.deals.proposeCommission(m1, `m:${m2}`, "logistics", rate, 10)).toThrow(/集團庫/);
    s.group!.treasury = 50_000_000_000;
    cacheOf(a).set(m1, s);
    const d = a.service.deals.proposeCommission(m1, `m:${m2}`, "logistics", rate, 10);
    expect(() => a.service.deals.respond(m1, d.id, true, "logistics")).toThrow(/被邀請/);
    a.service.deals.respond(m2, d.id, true, "logistics");
    const r = applyCommand(a.service.sync(m2), { type: "withdrawVenture", kind: "logistics" });
    expect(r.ok).toBe(false);
  });
});

describe("集團間聯合投標", () => {
  /** 找一份現在可以邀請夥伴的共同企業體標案（必要時把伺服器時間往後撥幾天） */
  function findJoint(a: App): JointTender {
    for (let i = 0; i < 20; i++) {
      const day = dayOfTick(a.service.serverTick());
      const t = jointOpenOn(day).find((x) => x.closes >= day + 2 && x.announced <= day);
      if (t) return t;
      clock.t += GAME_DAY;
      a.service.sync(1);
    }
    throw new Error("找不到共同企業體標案");
  }
  async function joint() {
    // 先用任意兩種事業開場，找到標案之後再決定要哪兩種（不同種類、都在 tender.kinds 裡）
    const probe = await setup("logistics", "ads");
    const tender = findJoint(probe.a);
    await probe.a.app.close();
    opened.pop();
    const [kindA, kindB] = tender.kinds.filter((k) => k !== "logistics"); // 物流有自己的入札等級掛鉤，測試避開它
    const t = await setup(kindA!, kindB!);
    clock.t = WORLD_EPOCH_MS + 60 * DAY; // 重新開始時，同一份標案還在
    return { ...t, tender, kindA: kindA!, kindB: kindB! };
  }

  it("邀請 → 接受：兩邊各付自己的保證金、各記一份共同投標；撤標雙方各被沒收 20%", async () => {
    const t = await joint();
    const { a, m1, m2, tender, kindA, kindB } = t;
    // 標案在重建的世界裡可能還沒公告：把時間撥到它還開著的日子
    const day = dayOfTick(a.service.serverTick());
    if (tender.announced > day || tender.closes < day + 1) clock.t += (Math.max(tender.announced, day) - day) * GAME_DAY;
    const price = Math.round(tender.budget * 0.85);
    const d = a.service.deals.proposeJoint(m1, `m:${m2}`, tender.id, price, kindA, 50);
    const cashA = ventsOf(a, m1)[kindA]!.cash!;
    const cashB = ventsOf(a, m2)[kindB]!.cash!;
    const ok = a.service.deals.respond(m2, d.id, true, kindB);
    expect(ok.status).toBe("active");
    const bidA = a.service.sync(m1).group!.tj!.bids[tender.id]!;
    const bidB = a.service.sync(m2).group!.tj!.bids[tender.id]!;
    expect(bidA.shares).toEqual({ [kindA]: 0.5 });
    expect(bidB.shares).toEqual({ [kindB]: 0.5 });
    expect(bidA.quality).toBe(bidB.quality); // 兩邊用同一份評分快照
    expect(bidA.credit).toBe(bidB.credit);
    expect(bidA.nonce).toBe(bidB.nonce);
    expect(cashA - ventsOf(a, m1)[kindA]!.cash!).toBe(bidA.deposits[kindA]);
    expect(cashB - ventsOf(a, m2)[kindB]!.cash!).toBe(bidB.deposits[kindB]);
    // 單方面撤標會被擋（要用往來的撤回）
    const w = applyCommand(a.service.sync(m1), { type: "tenderWithdraw", kind: "joint", tenderId: tender.id });
    expect(w.ok).toBe(false);
    const c = a.service.deals.cancel(m2, d.id);
    expect(c.status).toBe("cancelled");
    expect(a.service.sync(m1).group!.tj!.bids[tender.id]).toBeUndefined();
    expect(a.service.sync(m2).group!.tj!.bids[tender.id]).toBeUndefined();
    const lostA = cashA - ventsOf(a, m1)[kindA]!.cash!;
    expect(lostA).toBe(Math.round(bidA.deposits[kindA]! * 0.2));
  });

  it("開標：兩邊算出同一個結果（都得標或都沒得標），得標時各簽自己那份", async () => {
    const t = await joint();
    const { a, m1, m2, tender, kindA, kindB } = t;
    const day = dayOfTick(a.service.serverTick());
    if (tender.announced > day || tender.closes < day + 1) clock.t += (Math.max(tender.announced, day) - day) * GAME_DAY;
    const d = a.service.deals.proposeJoint(m1, `m:${m2}`, tender.id, Math.round(tender.budget * 0.8), kindA, 60);
    a.service.deals.respond(m2, d.id, true, kindB);
    clock.t += 8 * GAME_DAY;
    a.service.sync(m1);
    a.service.sync(m2);
    const res = (m: number, k: string) => ventsOf(a, m)[k]!.tn!.recent.find((x) => x.tenderId === tender.id);
    const ra = res(m1, kindA);
    const rb = res(m2, kindB);
    expect(ra).toBeTruthy();
    expect(rb).toBeTruthy();
    expect(ra!.won).toBe(rb!.won);
    const ca = ventsOf(a, m1)[kindA]!.tn!.contracts.filter((c) => c.tenderId === tender.id);
    const cb = ventsOf(a, m2)[kindB]!.tn!.contracts.filter((c) => c.tenderId === tender.id);
    expect(ca.length).toBe(ra!.won ? 1 : 0);
    expect(cb.length).toBe(rb!.won ? 1 : 0);
    if (ra!.won) expect(ca[0]!.price + cb[0]!.price).toBeLessThanOrEqual(Math.round(tender.budget * 0.8) + 1); // 兩份加起來＝全案報價
  });
});
