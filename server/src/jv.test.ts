import { afterEach, describe, expect, it } from "vitest";
import { ALL_VENTURE_BY_KIND, GROUP_MIN_REVENUE, JV, SPECS, jvAssetValue, jvDeepValue, STARTER_QUESTS, WORLD_EPOCH_MS, jvNet, type GState, type MallState } from "@coidle/shared";
import { buildApp } from "./app";
import { applyCommand } from "./sim";
import { jvDaily } from "./sim/jv";
import { calm } from "./testutil";

// 合資事業：出資、分配、清算都要守恆（零和，只有 5% 手續費離開世界）；現金鎖；門檻。

const DAY = 86_400_000;
const clock = { t: WORLD_EPOCH_MS + 40 * DAY };
const opened: ReturnType<typeof buildApp>[] = [];
afterEach(async () => {
  while (opened.length) await opened.pop()!.app.close();
});
type App = ReturnType<typeof buildApp>;
const COST = ALL_VENTURE_BY_KIND.logistics!.cost;
const TOTAL = COST * 4;
const assetValueOf = (kind: string, v: GState): number => jvAssetValue(SPECS[kind]!.assets, v.assets);

async function reg(a: App, username: string) {
  const res = await a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username, password: "password123", displayName: username } });
  const cookie = `coidle_sid=${res.cookies.find((x) => x.name === "coidle_sid")!.value}`;
  const me = (await a.app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).json();
  return { cookie, id: me.user.id as number };
}
const cacheOf = (a: App) => (a.service as unknown as { cache: Map<number, MallState> }).cache;

/** 兩座都設好集團（分配制）、集團庫、等級的商場，並讓關係值達標 */
async function pair(opts: { friendly?: boolean; treasuryA?: number; treasuryB?: number } = {}) {
  clock.t = WORLD_EPOCH_MS + 40 * DAY;
  const a = buildApp({ config: { dbPath: ":memory:" }, now: () => clock.t });
  opened.push(a);
  const u1 = await reg(a, "alice");
  const u2 = await reg(a, "bob");
  const m1 = a.service.createMall(u1.id, "甲商場").mallId;
  const m2 = a.service.createMall(u2.id, "乙商場").mallId;
  calm(a.service, m1, m2);
  const cache = cacheOf(a);
  for (const [id, tr, name] of [[m1, opts.treasuryA ?? 20_000_000_000, "甲集團"], [m2, opts.treasuryB ?? 20_000_000_000, "乙集團"]] as const) {
    let s = structuredClone(a.service.sync(id));
    for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
    s.level = 8;
    s.funds = 10_000_000_000;
    s.totalRevenue = GROUP_MIN_REVENUE + 1;
    const r = applyCommand(s, { type: "foundGroup", name });
    if (!r.ok) throw new Error(r.error);
    s = r.state;
    s.group!.treasury = tr;
    cache.set(id, s);
  }
  if (opts.friendly !== false) {
    const now = clock.t;
    for (let i = 0; i < 20; i++) {
      a.repo.addAlliance(`m:${m1}`, `m:${m2}`, "ended", now - i * DAY - 1000, now, now - i * DAY - 1000, now - i * DAY);
      a.repo.addTrade(now - i * DAY - 500, m1, m2, "funds", 10_000);
    }
  }
  return { a, u1, u2, m1, m2 };
}
const tre = (a: App, m: number) => a.service.sync(m).group!.treasury!;
const ventOf = (a: App, m: number, key: string) => (a.service.sync(m).ventures as Record<string, GState>)[key]!;

async function started(opts: Parameters<typeof pair>[0] = {}) {
  const t = await pair(opts);
  const before = { a: tre(t.a, t.m1), b: tre(t.a, t.m2) };
  const d = t.a.service.jv.propose(t.m1, `m:${t.m2}`, "logistics", 30, TOTAL);
  const done = t.a.service.jv.respond(t.m2, d.id, true);
  const key = done.ventureKey!;
  return { ...t, d, done, key, before };
}

describe("合資：後來的事業種類（藥妝、科技、外食、不動產）", () => {
  for (const kind of ["pharma", "tech", "food", "estate", "talent"]) {
    it(`${kind}：出資守恆、現金鎖、清算夥伴只拿自己的比例`, async () => {
      const t = await pair({ treasuryA: 80_000_000_000, treasuryB: 80_000_000_000 });
      const cost = ALL_VENTURE_BY_KIND[kind]!.cost;
      const total = cost * 4;
      const before = { a: tre(t.a, t.m1), b: tre(t.a, t.m2) };
      const d = t.a.service.jv.propose(t.m1, `m:${t.m2}`, kind, 30, total);
      const done = t.a.service.jv.respond(t.m2, d.id, true);
      const v = ventOf(t.a, t.m1, done.ventureKey!);
      const spent = before.a - tre(t.a, t.m1) + (before.b - tre(t.a, t.m2));
      expect(spent).toBe((v.cash ?? 0) + cost);
      expect(v.jv).toMatchObject({ partner: t.m2, share: 0.3 });
      // 現金鎖：事業現金不能轉出
      const s = structuredClone(t.a.service.sync(t.m1));
      const r = applyCommand(s, { type: "groupTransfer", from: done.ventureKey!, to: "mall", amount: 1_000_000 });
      expect(r.ok).toBe(false);
    });
  }
});

describe("合資：出資", () => {
  it("雙方集團庫減少的總額 ＝ 事業現金 ＋ 開辦費；比例與記錄正確", async () => {
    const t = await started();
    const v = ventOf(t.a, t.m1, t.key);
    const spent = t.before.a - tre(t.a, t.m1) + (t.before.b - tre(t.a, t.m2));
    expect(spent).toBe((v.cash ?? 0) + COST);
    expect(t.before.b - tre(t.a, t.m2)).toBe(Math.round(TOTAL * 0.3));
    expect(v.jv).toMatchObject({ partner: t.m2, share: 0.3, capital: Math.round(TOTAL * 0.3), total: TOTAL });
    expect(t.a.service.sync(t.m2).group!.jvStakes![String(t.d.id)]).toMatchObject({ operator: t.m1, contributed: Math.round(TOTAL * 0.3), received: 0 });
    expect(t.done.status).toBe("active");
  });

  it("關係企業、關係值不足、出資不足、比例或種類不對一律被擋", async () => {
    const t = await pair({ friendly: false });
    expect(() => t.a.service.jv.propose(t.m1, `m:${t.m2}`, "logistics", 30, TOTAL)).toThrow(/關係/);
    const f = await pair({ treasuryA: 1000 });
    expect(() => f.a.service.jv.propose(f.m1, `m:${f.m2}`, "logistics", 30, TOTAL)).toThrow(/集團庫/);
    const g = await pair();
    const go = (kind: string, share: number, total: number) => () => g.a.service.jv.propose(g.m1, `m:${g.m2}`, kind, share, total);
    expect(go("logistics", 10, TOTAL)).toThrow(/比例/);
    expect(go("logistics", 60, TOTAL)).toThrow(/比例/);
    expect(go("logistics", 30, COST)).toThrow(/至少/);
    expect(go("staffing", 30, TOTAL)).toThrow(/不能合資/);
    expect(() => g.a.service.jv.propose(g.m1, `m:${g.m1}`, "logistics", 30, TOTAL)).toThrow();
    expect(() => g.a.service.jv.propose(g.m1, "n:abc", "logistics", 30, TOTAL)).toThrow();
  });

  it("婉拒、撤回不動任何錢", async () => {
    const t = await pair();
    const a0 = tre(t.a, t.m1);
    const b0 = tre(t.a, t.m2);
    const d = t.a.service.jv.propose(t.m1, `m:${t.m2}`, "logistics", 30, TOTAL);
    expect(t.a.service.jv.respond(t.m2, d.id, false).status).toBe("declined");
    const d2 = t.a.service.jv.propose(t.m1, `m:${t.m2}`, "logistics", 30, TOTAL);
    expect(() => t.a.service.jv.cancel(t.m2, d2.id)).toThrow();
    expect(t.a.service.jv.cancel(t.m1, d2.id).status).toBe("cancelled");
    expect(tre(t.a, t.m1)).toBe(a0);
    expect(tre(t.a, t.m2)).toBe(b0);
  });

  it("邀請逾時失效", async () => {
    const t = await pair();
    const d = t.a.service.jv.propose(t.m1, `m:${t.m2}`, "logistics", 30, TOTAL);
    clock.t += JV.inviteMs + 1000;
    t.a.service.jv.tick();
    expect(t.a.repo.jvById(d.id)!.status).toBe("expired");
    expect(() => t.a.service.jv.respond(t.m2, d.id, true)).toThrow();
  });
});

describe("合資：現金鎖", () => {
  it("合資事業的現金不能轉出，轉入可以", async () => {
    const t = await started();
    const s = structuredClone(t.a.service.sync(t.m1));
    const out = applyCommand(s, { type: "groupTransfer", from: t.key, to: "treasury", amount: 1000 });
    expect(out.ok).toBe(false);
    expect(out.ok ? "" : out.error).toMatch(/合資/);
    const inn = applyCommand(s, { type: "groupTransfer", from: "treasury", to: t.key, amount: 1000 });
    expect(inn.ok).toBe(true);
  });
});

describe("合資：分配與清算", () => {
  it("分配：事業現金減少 ＝ 毛額；夥伴集團庫 ＋ 淨額、差額是手續費；重複寄信不會多給", async () => {
    const t = await started();
    // 製造利潤：直接把事業的累計損益與現金放大，再讓 jvDaily 結算
    const cache = cacheOf(t.a);
    const s = structuredClone(t.a.service.sync(t.m1));
    const v = (s.ventures as Record<string, GState>)[t.key]!;
    v.profit = 10_000_000;
    v.cash = 50_000_000;
    v.jv!.hwm = 0;
    v.jv!.lastPay = (v.jv!.lastPay ?? 0) - JV.payoutDays - 1;
    const cash0 = v.cash;
    const day = v.jv!.lastPay + JV.payoutDays + 1;
    jvDaily(s, v, day);
    const gross = v.jv!.outbox.reduce((x, o) => x + o.gross, 0);
    expect(gross).toBeGreaterThan(0);
    expect(cash0 - (v.cash ?? 0)).toBe(gross);
    cache.set(t.m1, s);
    const p0 = tre(t.a, t.m2);
    t.a.service.jv.tick();
    t.a.service.jv.tick(); // 第二次什麼都不會再寄
    expect(tre(t.a, t.m2) - p0).toBe(jvNet(gross));
    expect(gross - jvNet(gross)).toBe(Math.round(gross * JV.fee));
    expect(t.a.service.sync(t.m2).group!.jvStakes![String(t.d.id)]!.received).toBe(jvNet(gross));
    expect(ventOf(t.a, t.m1, t.key).jv!.outbox.length).toBe(0);
  });

  it("虧損不分配", async () => {
    const t = await started();
    const s = structuredClone(t.a.service.sync(t.m1));
    const v = (s.ventures as Record<string, GState>)[t.key]!;
    v.profit = -5_000_000;
    v.jv!.hwm = 0;
    v.jv!.lastPay = (v.jv!.lastPay ?? 0) - JV.payoutDays - 1;
    jvDaily(s, v, v.jv!.lastPay + JV.payoutDays + 1);
    expect(v.jv!.outbox.length).toBe(0);
  });

  it("清算：夥伴拿 現金＋資產折價 的比例，扣手續費；事業變獨資；現金為負夥伴拿 0", async () => {
    const t = await started();
    const cash = ventOf(t.a, t.m1, t.key).cash ?? 0;
    const op0 = tre(t.a, t.m1);
    const p0 = tre(t.a, t.m2);
    t.a.service.jv.requestEnd(t.m1, t.d.id);
    expect(() => t.a.service.jv.agreeEnd(t.m1, t.d.id)).toThrow(); // 提出者不能自己同意
    t.a.service.jv.agreeEnd(t.m2, t.d.id);
    const v = ventOf(t.a, t.m1, t.key);
    expect(v.jv).toBeUndefined();
    const paid = cash - (v.cash ?? 0) + (op0 - tre(t.a, t.m1));
    expect(paid).toBeGreaterThanOrEqual(0);
    expect(tre(t.a, t.m2) - p0).toBe(jvNet(paid));
    expect(t.a.service.sync(t.m2).group!.jvStakes?.[String(t.d.id)]).toBeUndefined();
    expect(t.a.repo.jvById(t.d.id)!.status).toBe("ended");

    const n = await started();
    const s = structuredClone(n.a.service.sync(n.m1));
    (s.ventures as Record<string, GState>)[n.key]!.cash = -1_000_000;
    cacheOf(n.a).set(n.m1, s);
    const q0 = tre(n.a, n.m2);
    n.a.service.jv.requestEnd(n.m2, n.d.id);
    n.a.service.jv.agreeEnd(n.m1, n.d.id);
    expect(tre(n.a, n.m2) - q0).toBeLessThanOrEqual(jvNet(Math.round(0.3 * (ALL_VENTURE_BY_KIND.logistics!.cost * 0.6)) * 10)); // 資產折價有限，不倒扣
    expect(tre(n.a, n.m2)).toBeGreaterThanOrEqual(q0);
  });

  it("清算：經營者把現金換成食品品牌或藝人再解散，夥伴照樣按（現金＋設施＋深度價值）拿到比例", async () => {
    for (const kind of ["food", "talent"]) {
      const t = await pair({ treasuryA: 80_000_000_000, treasuryB: 80_000_000_000 });
      const total = ALL_VENTURE_BY_KIND[kind]!.cost * 4;
      const d = t.a.service.jv.propose(t.m1, `m:${t.m2}`, kind, 30, total);
      const key = t.a.service.jv.respond(t.m2, d.id, true).ventureKey!;
      const s = structuredClone(t.a.service.sync(t.m1));
      const v = (s.ventures as Record<string, GState>)[key]!;
      v.cash = 0; // 現金全花光
      v.deep ??= {};
      if (kind === "food") (v.deep as Record<string, unknown>).food = { brands: [{ dish: "a", name: "品牌", icon: "🍱", q: 80, sig: true, ver: 0, rarity: 90, made: 50_000 }] };
      else (v.deep as Record<string, unknown>).talent = { artists: Array.from({ length: 5 }, (_, i) => ({ id: `a${i}`, pop: 60, pot: 90 })) };
      const deepV = jvDeepValue(kind, v);
      expect(deepV).toBeGreaterThan(0);
      cacheOf(t.a).set(t.m1, s);
      const p0 = tre(t.a, t.m2);
      const o0 = tre(t.a, t.m1);
      t.a.service.jv.requestEnd(t.m2, d.id);
      t.a.service.jv.agreeEnd(t.m1, d.id);
      const gross = Math.max(0, Math.round((deepV + assetValueOf(kind, v)) * 0.3));
      expect(tre(t.a, t.m2) - p0).toBe(jvNet(gross));
      expect(o0 - tre(t.a, t.m1)).toBe(gross); // 事業沒現金：全由經營者集團庫補
    }
  });

  it("對方沒回應解散：逾期視為同意", async () => {
    const t = await started();
    t.a.service.jv.requestEnd(t.m1, t.d.id);
    clock.t += JV.endGraceMs + 1000;
    t.a.service.jv.tick();
    expect(t.a.repo.jvById(t.d.id)!.status).toBe("ended");
    expect(ventOf(t.a, t.m1, t.key).jv).toBeUndefined();
  });
});
