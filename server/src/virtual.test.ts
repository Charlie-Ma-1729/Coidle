import { afterEach, describe, expect, it } from "vitest";
import { NPC_CONVERTED, NPC_MALLS, VIRTUAL, WORLD_EPOCH_MS, makePersona, mulberry, nextVisitAt, publicKey } from "@coidle/shared";
import { buildApp } from "./app";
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
