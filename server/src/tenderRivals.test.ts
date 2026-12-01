import { afterEach, describe, expect, it } from "vitest";
import { GROUP_MIN_REVENUE, STARTER_QUESTS, WORLD_EPOCH_MS, bidNonce, dayOfTick, openBid, openOn, type GState, type MallState, type PlayerRival, type Tender, type TenderBid } from "@coidle/shared";
import { buildApp } from "./app";
import { applyCommand } from "./sim";
import { applyMail } from "./sim/mail";
import { calm } from "./testutil";

// 玩家集團互搶標案（D3）：投標時寄通知給其他玩家集團，開標時一起比分，兩邊算出同一個得標者。

const DAY = 86_400_000;
const clock = { t: WORLD_EPOCH_MS + 60 * DAY };
const opened: ReturnType<typeof buildApp>[] = [];
afterEach(async () => {
  while (opened.length) await opened.pop()!.app.close();
});
type App = ReturnType<typeof buildApp>;
const cacheOf = (a: App) => (a.service as unknown as { cache: Map<number, MallState> }).cache;
const vOf = (s: MallState): GState => (s.ventures as Record<string, GState>).logistics!;

async function reg(a: App, username: string) {
  const res = await a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username, password: "password123", displayName: username } });
  const cookie = `coidle_sid=${res.cookies.find((x) => x.name === "coidle_sid")!.value}`;
  const me = (await a.app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).json();
  return me.user.id as number;
}

async function setup() {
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
    for (const c of [
      { type: "foundGroup", name },
      { type: "foundVenture", kind: "logistics" },
    ] as const) {
      const r = applyCommand(s, c);
      if (!r.ok) throw new Error(r.error);
      s = r.state;
    }
    s.group!.treasury = 50_000_000_000;
    const v = vOf(s);
    v.cash = 5_000_000_000;
    const day = dayOfTick(s.tick);
    v.hist = Array.from({ length: 10 }, (_, i) => ({ day: day - 10 + i, revenue: 20_000_000, cost: 10_000_000, m: {} }));
    cacheOf(a).set(id, s);
  }
  return { a, m1, m2, u1, u2 };
}
const cheap = (t: Tender, r: number) => Math.ceil(t.budget * r);
const pickTender = (a: App): Tender => {
  const day = dayOfTick(a.service.serverTick());
  const t = openOn(day, "logistics").find((x) => x.minGrade === "D" && x.closes >= day + 2);
  if (!t) throw new Error("找不到能投的案子");
  return t;
};

describe("開標比分（純函式）", () => {
  const t = openOn(Math.floor(Date.UTC(2027, 3, 10) / DAY), "logistics")[0]!;
  const mk = (price: number, nonce: number): TenderBid => ({ tenderId: t.id, price, deposit: 0, quality: 60, credit: 60, at: 0, nonce });
  it("其他玩家的投標一起比；兩邊拿同一份名單，只有一邊得標（含同分）", () => {
    for (const [pa, pb] of [[0.72, 0.9], [0.9, 0.72], [0.8, 0.8], [0.95, 0.95]] as const) {
      const a = mk(Math.ceil(t.budget * pa), 111);
      const b = mk(Math.ceil(t.budget * pb), 222);
      const scoreOf = (x: TenderBid): number => openBid(t, x).playerScore;
      const asB: PlayerRival = { name: "乙", score: scoreOf(b), nonce: 222 };
      const asA: PlayerRival = { name: "甲", score: scoreOf(a), nonce: 111 };
      const wa = openBid(t, a, [asB]).playerWon;
      const wb = openBid(t, b, [asA]).playerWon;
      expect(wa && wb).toBe(false); // 不會兩邊都得標
    }
  });
  it("沒有其他玩家時結果和以前一模一樣", () => {
    const b = mk(Math.ceil(t.budget * 0.8), 5);
    expect(openBid(t, b, [])).toEqual(openBid(t, b));
  });
  it("識別碼：同一座商場對同一份標案永遠一樣，不同商場不同", () => {
    expect(bidNonce(123, "T1-logistics-0")).toBe(bidNonce(123, "T1-logistics-0"));
    expect(bidNonce(123, "T1-logistics-0")).not.toBe(bidNonce(124, "T1-logistics-0"));
  });
});

describe("tender_rival 信件", () => {
  it("記下對手、同一識別碼覆蓋、撤標移除、找不到的案子忽略", async () => {
    const { a, m1 } = await setup();
    const s = structuredClone(a.service.sync(m1));
    const t = pickTender(a);
    const mail = (p: Record<string, unknown>) => applyMail(s, { id: 1, kind: "tender_rival", payload: p });
    mail({ tenderId: t.id, name: "乙商場", score: 55.5, nonce: 9 });
    expect(s.world.tenderRivals![t.id]).toEqual([{ name: "乙商場", score: 55.5, nonce: 9 }]);
    mail({ tenderId: t.id, name: "乙商場", score: 60, nonce: 9 });
    expect(s.world.tenderRivals![t.id]).toHaveLength(1);
    expect(s.world.tenderRivals![t.id]![0]!.score).toBe(60);
    mail({ tenderId: t.id, name: "丙商場", score: 40, nonce: 10 });
    expect(s.world.tenderRivals![t.id]).toHaveLength(2);
    mail({ tenderId: t.id, nonce: 9, withdraw: true });
    expect(s.world.tenderRivals![t.id]!.map((x) => x.name)).toEqual(["丙商場"]);
    mail({ tenderId: "T1-logistics-0", name: "x", score: 1, nonce: 1 });
    expect(s.world.tenderRivals!["T1-logistics-0"]).toBeUndefined();
  });
});

describe("兩個玩家集團搶同一份標案（整合）", () => {
  it("甲投標 → 乙收到通知；乙也投標 → 甲收到；開標後最多一邊有合約、輸的一邊看到對方的名字", async () => {
    const { a, m1, m2, u1, u2 } = await setup();
    const t = pickTender(a);
    const r1 = a.service.runCommand(m1, { id: u1, displayName: "alice" }, { type: "tenderBid", kind: "logistics", tenderId: t.id, price: cheap(t, 0.95) });
    expect(r1.ok).toBe(true);
    expect(a.service.sync(m2).world.tenderRivals?.[t.id]?.map((x) => x.name)).toEqual(["甲商場"]);
    const r2 = a.service.runCommand(m2, { id: u2, displayName: "bob" }, { type: "tenderBid", kind: "logistics", tenderId: t.id, price: cheap(t, 0.72) });
    expect(r2.ok).toBe(true);
    expect(a.service.sync(m1).world.tenderRivals?.[t.id]?.map((x) => x.name)).toEqual(["乙商場"]);
    clock.t += 3 * DAY; // 走到開標之後
    const s1 = a.service.sync(m1);
    const s2 = a.service.sync(m2);
    const won = (s: MallState) => (vOf(s).tn?.contracts ?? []).filter((c) => c.tenderId === t.id).length;
    expect(won(s1) + won(s2)).toBeLessThanOrEqual(1);
    const res1 = vOf(s1).tn!.recent.find((x) => x.tenderId === t.id)!;
    const res2 = vOf(s2).tn!.recent.find((x) => x.tenderId === t.id)!;
    expect(res1).toBeTruthy();
    expect(res2).toBeTruthy();
    if (res2.won) expect(res1.winner).toBe("乙商場");
    if (res1.won) expect(res2.winner).toBe("甲商場");
  });
  it("撤標會通知對方", async () => {
    const { a, m1, m2, u1 } = await setup();
    const t = pickTender(a);
    a.service.runCommand(m1, { id: u1, displayName: "alice" }, { type: "tenderBid", kind: "logistics", tenderId: t.id, price: cheap(t, 0.9) });
    expect(a.service.sync(m2).world.tenderRivals?.[t.id]).toHaveLength(1);
    const w = a.service.runCommand(m1, { id: u1, displayName: "alice" }, { type: "tenderWithdraw", kind: "logistics", tenderId: t.id });
    expect(w.ok).toBe(true);
    expect(a.service.sync(m2).world.tenderRivals?.[t.id]).toBeUndefined();
  });
});
