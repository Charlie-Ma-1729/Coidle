import { afterEach, describe, expect, it } from "vitest";
import { findBrandWord, makeDisplayName, makeGroupName, makeMallName, NPC_CONVERTED, NPC_MALLS, VIRTUAL, WORLD_EPOCH_MS, makePersona, mulberry, nextVisitAt, publicKey } from "@coidle/shared";
import { buildApp } from "./app";
import { COMPETE_NEWBIE_MS, type MallState } from "@coidle/shared";
import { calm } from "./testutil";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const clock = { t: WORLD_EPOCH_MS + 5 * DAY };
const opened: ReturnType<typeof buildApp>[] = [];
afterEach(async () => {
  NPC_CONVERTED.clear();
  while (opened.length) await opened.pop()!.app.close();
});
function make() {
  clock.t = WORLD_EPOCH_MS + 5 * DAY;
  const b = buildApp({ config: { dbPath: ":memory:" }, now: () => clock.t });
  opened.push(b);
  return b;
}

describe("virtual players: accounts and malls are real", () => {
  it("cannot log in, has a real mall in the public directory and is excluded from player stats", async () => {
    const a = make();
    const userId = a.service.virtual.addManual({ policy: "diligent", displayName: "ゆうき", mallName: "潮見廣場2" });
    const u = a.repo.userById(userId)!;
    expect(u.role).toBe("virtual");
    const login = await a.app.inject({ method: "POST", url: "/api/auth/login", payload: { username: u.username, password: "password123" } });
    expect(login.statusCode).toBe(401);
    const mallId = a.repo.virtualMallIds(userId)[0]!;
    expect(a.repo.isVirtualMall(mallId)).toBe(true);
    const e = a.service.world.publicEntries().find((x) => x.key === `m:${mallId}`)!;
    expect(e).toBeTruthy();
    expect(e.kind).toBe("player");
    expect(e.name).toBe("潮見廣場2");
    expect(a.repo.countPlayers()).toBe(0);
    expect(JSON.stringify(a.service.world.view())).not.toMatch(/virtual|NPC|"npc"/);
  });

  it("a visit really plays the mall through the command path", async () => {
    const a = make();
    const userId = a.service.virtual.addManual({ policy: "diligent" });
    const mallId = a.repo.virtualMallIds(userId)[0]!;
    calm(a.service, mallId);
    const before = a.service.sync(mallId).shops.length;
    clock.t += 3 * HOUR;
    const r = a.service.virtual.visit(userId);
    expect(r.malls).toBe(1);
    expect(r.commands).toBeGreaterThan(0);
    expect(a.service.sync(mallId).shops.length).toBeGreaterThanOrEqual(before);
    expect(a.repo.lastSeenOf(userId)).toBe(clock.t);
    expect(a.repo.virtualActions(5, userId).some((x) => x.action === "visit")).toBe(true);
  });

  it("does not write balance data for virtual malls", async () => {
    const a = make();
    const userId = a.service.virtual.addManual({ policy: "diligent" });
    const mallId = a.repo.virtualMallIds(userId)[0]!;
    for (let i = 0; i < 4; i++) {
      clock.t += 6 * HOUR;
      a.service.virtual.visit(userId);
    }
    expect(a.repo.lastBalanceDay(mallId)).toBe(-1); // 沒有任何平衡數據
  });
});

describe("virtual players: caps and settings", () => {
  it("enforces the player cap and clamps settings", () => {
    const a = make();
    const v = a.service.virtual;
    expect(v.settings()).toMatchObject({ maxPlayers: VIRTUAL.maxPlayers, joinPerDay: VIRTUAL.joinPerDay });
    v.setSettings({ maxPlayers: 2, joinPerDay: 999 });
    expect(v.settings()).toMatchObject({ maxPlayers: 2, joinPerDay: VIRTUAL.joinPerDayMax });
    v.setSettings({ maxPlayers: 9999 });
    expect(v.settings().maxPlayers).toBe(VIRTUAL.hardMax);
    v.setSettings({ maxPlayers: 2 });
    v.addManual({});
    v.addManual({});
    expect(() => v.addManual({})).toThrow(/上限/);
    v.setSettings({ maxPlayers: 3 });
    expect(() => v.addManual({})).not.toThrow();
  });

  it("auto join respects the daily cap (and manual adds do not count)", () => {
    const a = make();
    const v = a.service.virtual;
    v.rng = () => 0; // 每次抽籤都中
    v.setSettings({ maxPlayers: 30, joinPerDay: 2 });
    for (let i = 0; i < 12; i++) {
      v.tick();
      clock.t += 30_000;
    }
    const autos = a.repo.virtualRows().filter((r) => r.source === "auto");
    expect(autos.length).toBe(2);
    v.addManual({});
    expect(a.repo.virtualRows().filter((r) => r.source === "auto").length).toBe(2);
    v.setSettings({ joinPerDay: 0 });
    clock.t += 2 * DAY;
    for (let i = 0; i < 6; i++) v.tick();
    expect(a.repo.virtualRows().filter((r) => r.source === "auto").length).toBe(2);
  });

  it("the master switch pauses every visit", () => {
    const a = make();
    const v = a.service.virtual;
    const id = v.addManual({ policy: "diligent" });
    v.setSettings({ enabled: false });
    clock.t += 2 * DAY;
    v.tick();
    expect(a.repo.virtualActions(10, id).some((x) => x.action === "visit")).toBe(false);
  });
});

describe("virtual players: legacy NPC conversion", () => {
  it("turns the 8 old NPC malls into real malls with the same names and hides the old ones", () => {
    const a = make();
    const v = a.service.virtual;
    v.autoStart = true;
    v.legacyDays = [1, 2];
    v.starterDays = 1;
    v.setSettings({ joinPerDay: 0 });
    for (let i = 0; i < 40 && v.pending().length + a.repo.virtualRows().length < 10; i++) v.tick();
    for (let i = 0; i < 60 && v.pending().length > 0; i++) v.tick();
    const rows = a.repo.virtualRows();
    expect(rows.length).toBe(10);
    expect(rows.filter((r) => r.legacy_npc).length).toBe(NPC_MALLS.length);
    const names = a.service.world.publicEntries().map((e) => e.name);
    for (const n of NPC_MALLS) {
      expect(names.filter((x) => x === n.name).length).toBe(1); // 舊的被隱藏，只剩真實商場
      expect(NPC_CONVERTED.has(n.id)).toBe(true);
    }
    const keys = a.service.world.publicEntries().map((e) => e.key);
    expect(keys.some((k) => /^m:90\d\d$/.test(k))).toBe(false);
    expect(publicKey("m:1")).toBe("m:1");
  });

  it("rebuilds already-converted legacy malls once, keeping account and mall ids", () => {
    const a = make();
    const v = a.service.virtual;
    v.autoStart = true;
    v.legacyDays = [1, 2];
    v.starterDays = 1;
    v.setSettings({ joinPerDay: 0 });
    for (let i = 0; i < 100 && (v.pending().length > 0 || a.repo.virtualRows().length < 10); i++) v.tick();
    const before = a.repo.virtualRows().filter((r) => r.legacy_npc).map((r) => ({ id: r.user_id, mall: a.repo.virtualMallIds(r.user_id)[0] }));
    expect(before.length).toBe(NPC_MALLS.length);
    v.legacyDays = [3, 3];
    (v as unknown as { starterChecked: boolean }).starterChecked = false;
    for (let i = 0; i < 100 && (v.pending().length > 0 || !a.repo.getMeta(`virtual:legacyRebuilt:${NPC_MALLS[0]!.id}`)); i++) v.tick();
    for (let i = 0; i < 100 && v.pending().length > 0; i++) v.tick();
    const after = a.repo.virtualRows().filter((r) => r.legacy_npc).map((r) => ({ id: r.user_id, mall: a.repo.virtualMallIds(r.user_id)[0] }));
    expect(after).toEqual(before);
    for (const n of NPC_MALLS) expect(a.repo.getMeta(`virtual:legacyRebuilt:${n.id}`)).toBeTruthy();
    expect(a.repo.virtualRows().length).toBe(10);
  });
});

describe("virtual players: clocks keep running", () => {
  it("a visit un-pauses a stuck mall and turns off pause-on-events", () => {
    const a = make();
    const v = a.service.virtual;
    const id = v.addManual({ policy: "diligent" });
    const mallId = a.repo.virtualMallIds(id)[0]!;
    const s = structuredClone(a.service.sync(mallId));
    s.clock.pauseOnEvents = true;
    s.clock.holds.manual = true;
    a.service.installState(mallId, s);
    expect(a.service.sync(mallId).clock.holds.manual).toBe(true);
    v.visit(id);
    const after = a.service.sync(mallId).clock;
    expect(after.holds.manual).toBe(false);
    expect(after.pauseOnEvents).toBe(false);
  });
});

describe("virtual players: personas", () => {
  it("personas are varied and next visits are in the future", () => {
    const rnd = mulberry(7);
    const kinds = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const p = makePersona(rnd);
      kinds.add(p.policy);
      expect(p.maxMalls).toBeGreaterThanOrEqual(1);
      expect(p.maxMalls).toBeLessThanOrEqual(VIRTUAL.maxMallsHard);
      const at = nextVisitAt(p, WORLD_EPOCH_MS, rnd);
      expect(at).toBeGreaterThan(WORLD_EPOCH_MS);
      expect(at).toBeLessThan(WORLD_EPOCH_MS + 5 * DAY);
    }
    expect(kinds.size).toBe(4);
  });
});

describe("virtual players: social actions through the same rules as players", () => {
  const cacheOf = (a: ReturnType<typeof make>) => (a.service as unknown as { cache: Map<number, MallState> }).cache;
  async function realMall(a: ReturnType<typeof make>, name: string) {
    const res = await a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username: name, password: "password123", displayName: name } });
    expect(res.statusCode).toBe(200);
    const id = a.repo.userByName(name)!.id;
    const { mallId } = a.service.createMall(id, `${name}的商場`);
    calm(a.service, mallId);
    const s = structuredClone(a.service.sync(mallId));
    s.funds = 20_000_000;
    cacheOf(a).set(mallId, s);
    return { id, mallId };
  }

  it("a virtual player acts on real malls (poach, invite…) and the action goes through the public APIs", async () => {
    const a = make();
    const real = await realMall(a, "p1");
    const vId = a.service.virtual.addManual({ policy: "diligent" });
    const vMall = a.repo.virtualMallIds(vId)[0]!;
    calm(a.service, vMall);
    const s = structuredClone(a.service.sync(vMall));
    s.funds = 20_000_000;
    cacheOf(a).set(vMall, s);
    clock.t += COMPETE_NEWBIE_MS + HOUR;
    a.service.sync(real.mallId);
    a.service.sync(vMall);
    const persona = { ...JSON.parse(a.repo.virtualRows()[0]!.persona_json), policy: "diligent" as const, visitsPerDay: 3 };
    let n = 0;
    for (let i = 0; i < 40 && n === 0; i++) {
      a.service.virtual.social.act(vId, vMall, persona, 3, i % 2 === 0 ? () => 0 : () => 0.5 + i / 100);
      n = a.repo.virtualActions(20, vId).filter((x) => ["poach", "propose", "joint", "rescue", "end"].includes(x.action)).length;
      clock.t += HOUR;
    }
    expect(n).toBeGreaterThan(0);
    // 對真人而言，這就是一座普通商場出手：搶客收到 poach_hit 信，邀請收到聯名邀請
    const done = a.repo.virtualActions(20, vId).map((x) => x.action);
    if (done.includes("poach")) {
      const mails = a.repo.db.prepare("SELECT kind FROM mall_mailbox WHERE to_mall = ?").all(real.mallId) as { kind: string }[];
      expect(mails.some((m) => m.kind === "poach_hit")).toBe(true);
    }
    if (done.includes("propose")) expect(a.service.alliances.list(real.mallId).some((v) => v.status === "pending" && v.direction === "in")).toBe(true);
  });

  it("answers alliance invites like the old NPCs (score gap and personality)", async () => {
    const a = make();
    const real = await realMall(a, "p2");
    const vId = a.service.virtual.addManual({ policy: "diligent" });
    const vMall = a.repo.virtualMallIds(vId)[0]!;
    clock.t += COMPETE_NEWBIE_MS + HOUR;
    a.service.sync(real.mallId);
    a.service.sync(vMall);
    a.service.alliances.propose(real.mallId, `m:${vMall}`);
    expect(a.service.alliances.list(vMall).some((v) => v.status === "pending" && v.direction === "in")).toBe(true);
    let answered = false;
    for (let i = 0; i < 12 && !answered; i++) {
      a.service.virtual.visit(vId);
      answered = !a.service.alliances.list(vMall).some((v) => v.status === "pending");
      clock.t += HOUR;
    }
    expect(answered).toBe(true);
  });

  it("react() reads new attacks and gifts without errors and moves its cursors", async () => {
    const a = make();
    const real = await realMall(a, "p3");
    const vId = a.service.virtual.addManual({ policy: "diligent" });
    const vMall = a.repo.virtualMallIds(vId)[0]!;
    clock.t += COMPETE_NEWBIE_MS + HOUR;
    a.service.sync(real.mallId);
    a.service.sync(vMall);
    a.service.trade.sendFunds(real.mallId, `m:${vMall}`, 100_000);
    a.service.virtual.social.react();
    expect(Number(a.repo.getMeta("virtual_trade_last") ?? 0)).toBeGreaterThan(0);
    clock.t += 6 * HOUR;
    expect(() => a.service.virtual.social.react()).not.toThrow();
  });
});

describe("virtual players: retention tracker", () => {
  it("falls back to defaults with few real players, calibrates from real lifespans when enough", () => {
    const a = make();
    expect(a.service.virtual.retention().calibrated).toBe(false);
    const ins = a.repo.db.prepare("INSERT INTO users (username, username_lc, display_name, pass_hash, created_at, last_seen_at, role) VALUES (?, ?, ?, 'x', ?, ?, 'player')");
    const DAYMS = 86_400_000;
    for (let i = 0; i < 30; i++) {
      // 前 12 位只玩 3 天就離開，其餘持續上線
      const created = clock.t - 40 * DAYMS;
      ins.run(`r${i}`, `r${i}`, `r${i}`, created, i < 12 ? created + 3 * DAYMS : clock.t - DAYMS);
    }
    clock.t += 11 * 60_000;
    const r = a.service.virtual.retention();
    expect(r.calibrated).toBe(true);
    expect(r.churned).toBe(12);
    expect(r.active).toBe(18);
    expect(r.medianDays).toBe(3);
    const rnd = mulberry(5);
    const lifes = Array.from({ length: 200 }, () => makePersona(rnd, { lifespanPool: r.pool }).lifespanDays);
    expect(new Set(lifes)).toEqual(new Set([0, 3]));
  });
});

describe("virtual players: stock investing", () => {
  it("buys listed stocks with idle wallet cash within 10% per day, through the same market API", () => {
    const a = make();
    const vId = a.service.virtual.addManual({ policy: "diligent", malls: 1 });
    a.repo.addCash(vId, 50_000_000);
    a.service.market.list(vId); // 記下 v2 價格序列的起點，之後才有「已上市」
    clock.t += 30 * HOUR;
    let opened = false;
    for (let i = 0; i < 12 * 24 * 10 && !opened; i++) {
      clock.t += 5 * 60_000;
      opened = a.service.market.status().open;
    }
    expect(opened).toBe(true);
    for (let i = 0; i < 30; i++) a.service.virtual.visit(vId);
    const pos = a.repo.positionsOfUser(vId);
    expect(pos.length).toBeGreaterThan(0);
    const spent = pos.reduce((s, p) => s + p.costTotal, 0);
    expect(spent).toBeLessThanOrEqual(50_000_000 * VIRTUAL.buyCapShare * 1.05);
  });
});

describe("virtual players: no leaks in what players can read", () => {
  it("player-facing endpoints never mention virtual/NPC/legacy, even after the virtual player acted", async () => {
    const a = make();
    const reg = await a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username: "leak1", password: "password123", displayName: "leak1" } });
    const c = reg.cookies.find((x) => x.name === "coidle_sid")!;
    const headers = { cookie: `coidle_sid=${c.value}` };
    const uid = a.repo.userByName("leak1")!.id;
    const { mallId } = a.service.createMall(uid, "洩漏測試商場");
    const vId = a.service.virtual.addManual({ policy: "diligent", displayName: "ゆうき", mallName: "潮見廣場2", malls: 2 });
    const vMall = a.repo.virtualMallIds(vId)[0]!;
    clock.t += COMPETE_NEWBIE_MS + HOUR;
    a.service.sync(mallId);
    a.service.virtual.visit(vId);
    a.service.alliances.propose(mallId, `m:${vMall}`).length;
    const urls = ["/api/world", "/api/groups", "/api/market", "/api/market/news", "/api/book", "/api/ipo", "/api/reit", "/api/tob", "/api/sites", "/api/me", "/api/me/equity", "/api/me/wealth", "/api/me/corporate",
      `/api/malls/${mallId}`, `/api/malls/${mallId}/state`, `/api/malls/${mallId}/activity`, `/api/malls/${mallId}/world/alliances`, `/api/malls/${mallId}/world/relations`, `/api/malls/${mallId}/world/deals`, `/api/malls/${mallId}/world/rail-lines`,
      `/api/malls/${mallId}/brand-entries`, `/api/malls/${mallId}/holdings`, `/api/malls/${mallId}/shares/offers`, `/api/malls/${mallId}/world/jv`, `/api/malls/${mallId}/world/sales`, `/api/malls/${mallId}/media`];
    const bad: string[] = [];
    for (const u of urls) {
      const r = await a.app.inject({ method: "GET", url: u, headers });
      const body = r.body;
      if (/virtual|"npc"|NPC|legacy|"n:/i.test(body)) bad.push(`${u} → ${(body.match(/.{30}(virtual|"npc"|NPC|legacy|"n:).{30}/i) ?? [body.slice(0, 80)])[0]}`);
    }
    expect(bad).toEqual([]);
    // 直接用玩家身分去讀虛擬商場的內部資料：和讀任何別人的商場一樣被擋
    for (const u of [`/api/malls/${vMall}/state`, `/api/malls/${vMall}/finance`, `/api/malls/${vMall}/perms`]) {
      const r = await a.app.inject({ method: "GET", url: u, headers });
      expect([401, 403, 404]).toContain(r.statusCode);
    }
  });
});

describe("virtual players: name pools", () => {
  it("are varied, short, and free of real brand words", () => {
    const rnd = mulberry(99);
    const d = new Set<string>(), m = new Set<string>(), g = new Set<string>();
    for (let i = 0; i < 6000; i++) {
      d.add(makeDisplayName(rnd));
      m.add(makeMallName(rnd));
      g.add(makeGroupName(rnd));
    }
    expect(d.size).toBeGreaterThan(1200);
    expect(m.size).toBeGreaterThan(1500);
    expect(g.size).toBeGreaterThan(300);
    for (const n of [...d, ...m, ...g]) {
      expect(n.length).toBeGreaterThanOrEqual(2);
      expect(n.length).toBeLessThanOrEqual(14);
    }
    // 品牌詞表命中的只占極少數（控制器另外會把命中的重抽）
    const hit = [...d, ...m, ...g].filter((n) => findBrandWord(n)).length;
    expect(hit / (d.size + m.size + g.size)).toBeLessThan(0.02);
  });
});

describe("virtual players: group ventures and downtime catch-up", () => {
  it("founds a solo group when rich enough, then opens ventures and keeps running them", () => {
    const a = make();
    const vId = a.service.virtual.addManual({ policy: "diligent", malls: 1 });
    const persona = { ...JSON.parse(a.repo.virtualRows()[0]!.persona_json), wantsGroup: true, lifespanDays: 0 };
    a.repo.setVirtualPersona(vId, persona);
    const mall = a.repo.virtualMallIds(vId)[0]!;
    const s = structuredClone(a.service.sync(mall));
    s.level = 6;
    s.funds = 200_000_000_000;
    s.totalRevenue = 20_000_000_000;
    (a.service as unknown as { cache: Map<number, MallState> }).cache.set(mall, s);
    a.service.installState(mall, s);
    a.repo.addCash(vId, 5_000_000_000);
    for (let i = 0; i < 60; i++) {
      clock.t += 6 * HOUR;
      a.service.virtual.visit(vId);
    }
    const acts = a.repo.virtualActions(200, vId).map((x) => x.action + ":" + x.detail);
    expect(acts.some((x) => x.startsWith("group:"))).toBe(true);
    expect(acts.filter((x) => x.startsWith("venture:開辦")).length).toBeGreaterThan(0);
  }, 240_000);

  it("after a day of downtime, due players drain at most maxPerTick per tick", () => {
    const a = make();
    for (let i = 0; i < 20; i++) a.service.virtual.addManual({ policy: "lazy", malls: 1 });
    clock.t += 24 * HOUR;
    const before = a.repo.virtualActionCount(0);
    a.service.virtual.tick();
    const visits = a.repo.virtualActions(500).filter((x) => x.action === "visit").length;
    expect(visits).toBeLessThanOrEqual(VIRTUAL.maxPerTick);
    expect(a.repo.virtualActionCount(0)).toBeGreaterThanOrEqual(before);
    let ticks = 1;
    while (a.repo.virtualActions(2000).filter((x) => x.action === "visit").length < 20 && ticks < 10) {
      a.service.virtual.tick();
      ticks++;
    }
    expect(ticks).toBeLessThanOrEqual(5);
  });
});
