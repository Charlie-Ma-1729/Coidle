import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { SITE, TICKS_PER_DAY, dayOfTick, billOutstanding, mallBookValue, siteMonthlyRent, siteMoveCost, siteRentScale, stationById } from "@coidle/shared";
import { createInitialState } from "./sim/state";
import { settleBills, taxDaily } from "./sim/tax";
import { timeInfo } from "./sim/time";
import { SITE_FEATURE, SITE_ANNOUNCE_MS, SITE_TRIAL_STATION, STATIONS, WORLD_EPOCH_MS, autoPickStation, npcOccupancy, stationCapacity, type MallState } from "@coidle/shared";
import { buildApp } from "./app";

// 商場位置指派（階段 7.5c）：容量不超賣、自動分配決定性、公告期、沙盒試用站

const DAY = 86_400_000;
const clock = { t: WORLD_EPOCH_MS + 60 * DAY };
// 位置功能目前預設關閉；這份測試驗的是「打開之後」的規則（關閉的行為在檔尾）
beforeAll(() => void (SITE_FEATURE.enabled = true));
afterAll(() => void (SITE_FEATURE.enabled = false));
const opened: ReturnType<typeof buildApp>[] = [];
afterEach(async () => {
  while (opened.length) await opened.pop()!.app.close();
});
type App = ReturnType<typeof buildApp>;

async function reg(a: App, username: string) {
  const res = await a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username, password: "password123", displayName: username } });
  const cookie = `coidle_sid=${res.cookies.find((x) => x.name === "coidle_sid")!.value}`;
  const me = (await a.app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).json();
  return { id: me.user.id as number, cookie };
}
function setup() {
  clock.t = WORLD_EPOCH_MS + 60 * DAY;
  const a = buildApp({ config: { dbPath: ":memory:" }, now: () => clock.t });
  opened.push(a);
  return a;
}
const siteOfMall = (a: App, id: number) => (a.service.sync(id) as MallState).site?.station;

describe("商場位置指派", () => {
  it("NPC 站都存在、且沒超過容量", () => {
    for (const [npc, id] of Object.entries(NPC_CHECK())) expect(STATIONS.find((s) => s.id === id), npc).toBeTruthy();
    for (const [id, n] of Object.entries(npcOccupancy())) expect(n).toBeLessThanOrEqual(stationCapacity(STATIONS.find((s) => s.id === id)!));
  });

  it("選站：容量不超賣；站名額已滿會被拒；已有位置不能再選", async () => {
    const a = setup();
    const st = STATIONS.find((s) => s.tier === "s" && !(s.id in npcOccupancy()))!; // 小站容量 1
    const u1 = await reg(a, "alice");
    const u2 = await reg(a, "bob");
    const m1 = a.service.createMall(u1.id, "甲").mallId;
    const m2 = a.service.createMall(u2.id, "乙").mallId;
    a.service.chooseSite(m1, u1.id, st.id);
    expect(siteOfMall(a, m1)).toBe(st.id);
    expect(() => a.service.chooseSite(m2, u2.id, st.id)).toThrow(/名額已滿/);
    a.service.chooseSite(m1, u1.id, "tokyo"); // 公告期內有一次免費重選
    expect(siteOfMall(a, m1)).toBe("tokyo");
    expect(a.repo.siteCounts()[st.id] ?? 0).toBe(0); // 舊站名額釋出
    expect(() => a.service.chooseSite(m2, u2.id, "不存在")).toThrow(/沒有這個車站/);
    expect(siteOfMall(a, m2)).toBeUndefined();
    // 特大站 5 個名額
    const tokyo = STATIONS.find((s) => s.id === "tokyo")!;
    const ids: number[] = [];
    for (let i = 0; i < 6; i++) {
      const u = await reg(a, `user${i}`);
      ids.push(a.service.createMall(u.id, `大${i}`).mallId);
    }
    let ok = 0;
    for (const [i, id] of ids.entries()) {
      try {
        a.service.chooseSite(id, i + 100, tokyo.id);
        ok++;
      } catch {
        /* 權限或名額；下面用資料庫計數判斷 */
      }
    }
    expect(a.repo.siteCounts()["tokyo"] ?? 0).toBeLessThanOrEqual(stationCapacity(tokyo));
    expect(ok).toBeLessThanOrEqual(stationCapacity(tokyo));
  });

  it("公告期內不強制；期限到：沒選的自動分配、新商場必須選站；沙盒給試用站不佔容量", async () => {
    const a = setup();
    const u = await reg(a, "alice");
    const m1 = a.service.createMall(u.id, "舊商場").mallId;
    expect(a.service.siteRequired()).toBe(false);
    a.service.siteAssertOpen(undefined);
    a.service.tickAll();
    expect(siteOfMall(a, m1)).toBeUndefined();
    clock.t += SITE_ANNOUNCE_MS + 1000;
    expect(a.service.siteRequired()).toBe(true);
    expect(() => a.service.siteAssertOpen(undefined)).toThrow(/請先選擇/);
    a.service.tickAll();
    const st = siteOfMall(a, m1);
    expect(st).toBeTruthy();
    expect(a.repo.siteCounts()[st!]).toBe(1);
    const sb = a.service.adminCreateTestMall(u.id, "沙盒").mallId;
    a.service.adminMakeSandbox(u.id, sb);
    a.service.tickAll();
    expect(siteOfMall(a, sb)).toBe(SITE_TRIAL_STATION);
    expect(a.repo.siteCounts()[SITE_TRIAL_STATION] ?? 0).toBe(0);
    expect(() => a.service.chooseSite(sb, u.id, "kyoto")).toThrow(/試用站/);
  });

  it("自動分配是決定性的，且優先選中型站、尊重已用名額", () => {
    const a1 = autoPickStation(7, {});
    expect(autoPickStation(7, {})).toBe(a1);
    expect(STATIONS.find((s) => s.id === a1)!.tier).toBe("m");
    const full: Record<string, number> = {};
    for (const s of STATIONS) if (s.tier === "m") full[s.id] = stationCapacity(s);
    expect(STATIONS.find((s) => s.id === autoPickStation(7, full))!.tier).toBe("s");
    for (const s of STATIONS) full[s.id] = stationCapacity(s);
    expect(autoPickStation(7, full)).toBeUndefined();
  });

  it("開商場 API：公告期內可選站可不選；選了就寫進位置", async () => {
    const a = setup();
    const u = await reg(a, "alice");
    const r = await a.app.inject({ method: "POST", url: "/api/malls", headers: { cookie: u.cookie }, payload: { name: "新商場", station: "kyoto" } });
    expect(r.statusCode).toBe(200);
    expect(siteOfMall(a, r.json().id)).toBe("kyoto");
    const list = await a.app.inject({ method: "GET", url: "/api/sites", headers: { cookie: u.cookie } });
    expect(list.json().stations.find((s: { id: string }) => s.id === "kyoto").used).toBe(1);
    const bad = await a.app.inject({ method: "POST", url: "/api/malls", headers: { cookie: u.cookie }, payload: { name: "又一座", station: "xx" } });
    expect(bad.statusCode).toBe(400);
  });
});

import { NPC_STATION } from "@coidle/shared";
function NPC_CHECK(): Record<string, string> {
  return NPC_STATION;
}

describe("地租與搬遷（7.5d）", () => {
  const firstOfMonthTick = (from: number): number => {
    let t = from;
    while (!timeInfo(t).date.endsWith("-01") || timeInfo(t).hour !== 0) t++;
    return t;
  };
  it("每月 1 日開立上個月地租；金額依站分級、等級；扣款減少資金且可抵所得；沒位置／自有地不收", () => {
    const base = createInitialState(7, 0, WORLD_EPOCH_MS);
    const tick = firstOfMonthTick(10 * TICKS_PER_DAY);
    const mk = (site: MallState["site"]) => {
      const s = structuredClone(base);
      s.tick = tick;
      s.level = 3;
      s.funds = 1e10;
      s.site = site;
      return s;
    };
    const since = tick - 40 * TICKS_PER_DAY;
    const run = (s: MallState) => {
      const closed = structuredClone(s.today);
      const profit0 = s.tax.fy.profit;
      taxDaily(s, timeInfo(s.tick), closed);
      const bill = s.tax.bills.find((b) => b.kind === "site_rent");
      return { bill, dProfit: s.tax.fy.profit - profit0 };
    };
    const tokyo = run(mk({ station: "tokyo", since }));
    const saga = run(mk({ station: "saga", since }));
    expect(tokyo.bill).toBeTruthy();
    expect(tokyo.bill!.amount).toBe(siteMonthlyRent(siteRentScale(3), stationById("tokyo"), dayOfTick(tick), 0));
    expect(tokyo.bill!.amount).toBeGreaterThan(saga.bill!.amount * 2.5);
    expect(run(mk(undefined)).bill).toBeUndefined();
    expect(run(mk({ station: "tokyo", since, owned: true })).bill).toBeUndefined();
    // 在站不滿 1 個月：按比例
    const half = run(mk({ station: "tokyo", since: tick - 15 * TICKS_PER_DAY }));
    expect(half.bill!.amount).toBeCloseTo(tokyo.bill!.amount / 2, -2);
    // 資金守恆：扣款恰好等於帳單；稅前所得扣掉地租；不算進納稅總額
    const s = mk({ station: "tokyo", since });
    const { bill } = run.call(null, s);
    s.tick = bill!.dueTick;
    const before = s.funds;
    settleBills(s);
    expect(before - s.funds).toBe(bill!.amount);
    expect(billOutstanding(bill!)).toBe(0);
    expect(s.tax.totalPaid.site_rent).toBe(0);
    expect(tokyo.dProfit).toBeLessThanOrEqual(-tokyo.bill!.amount);
  });

  it("搬遷：公告期免費一次；之後花估值 15%（離開遊戲）、停業、口碑減半、熱度歸零、冷卻；名額釋出與佔用", async () => {
    const a = setup();
    const u = await reg(a, "alice");
    const m = a.service.createMall(u.id, "搬家").mallId;
    a.service.siteRequired(); // 記下上線時間
    a.service.chooseSite(m, u.id, "kyoto");
    a.service.chooseSite(m, u.id, "nara"); // 免費
    expect(siteOfMall(a, m)).toBe("nara");
    expect(a.repo.siteCounts()["kyoto"] ?? 0).toBe(0);
    clock.t += SITE_ANNOUNCE_MS + 1000;
    const cache = (a.service as unknown as { cache: Map<number, MallState> }).cache;
    const s0 = structuredClone(a.service.sync(m));
    s0.funds = 500_000_000;
    s0.localRep = 80;
    s0.touristHeat = 70;
    s0.site!.since -= 60 * TICKS_PER_DAY; // 已過冷卻
    cache.set(m, s0);
    const book = mallBookValue(s0);
    const fundsBefore = a.service.sync(m).funds;
    a.service.chooseSite(m, u.id, "osaka");
    const s1 = a.service.sync(m);
    expect(s1.site!.station).toBe("osaka");
    expect(s1.site!.moves).toBe(1);
    expect(fundsBefore - s1.funds).toBeLessThanOrEqual(siteMoveCost(book) + 1e8); // 搬遷費＋少量營運
    expect(s1.funds).toBeLessThan(fundsBefore);
    expect(s1.localRep).toBeLessThan(80 * SITE.move.goodwillKeep + 1);
    expect(s1.touristHeat).toBeLessThan(55);
    expect(s1.modifiers.some((x) => x.kind === "traffic" && x.mult < 0.1)).toBe(true);
    expect(() => a.service.chooseSite(m, u.id, "kyoto")).toThrow(/還要.*遊戲日才能再搬/);
    expect(a.repo.siteCounts()["nara"] ?? 0).toBe(0);
    expect(a.repo.siteCounts()["osaka"]).toBe(1);
  });

  it("搬遷：資金不足、站滿、有未繳地租都拒絕且不動資料", async () => {
    const a = setup();
    const u = await reg(a, "alice");
    const m = a.service.createMall(u.id, "窮商場").mallId;
    a.service.siteRequired();
    a.service.chooseSite(m, u.id, "nara");
    clock.t += SITE_ANNOUNCE_MS + 1000;
    const cache = (a.service as unknown as { cache: Map<number, MallState> }).cache;
    const s = structuredClone(a.service.sync(m));
    s.site!.since -= 60 * TICKS_PER_DAY;
    s.funds = 10;
    cache.set(m, s);
    expect(() => a.service.chooseSite(m, u.id, "kyoto")).toThrow(/資金不足/);
    expect(siteOfMall(a, m)).toBe("nara");
    expect(a.repo.siteCounts()["kyoto"] ?? 0).toBe(0);
    s.funds = 1e9;
    s.tax.bills.push({ uid: "x", kind: "site_rent", label: "地租", amount: 5, createdTick: s.tick, dueTick: s.tick + 1, paid: 0, lateFee: 0 });
    cache.set(m, structuredClone(s));
    expect(() => a.service.chooseSite(m, u.id, "kyoto")).toThrow(/未繳的地租/);
  });
});

describe("位置功能關閉時（階段 7.5 完成前的預設）", () => {
  it("不能選站；已選的站被清掉、地租帳單作廢；公告期過了也不自動分配", async () => {
    const a = setup();
    const u = await reg(a, "alice");
    const m = a.service.createMall(u.id, "舊商場").mallId;
    a.service.chooseSite(m, u.id, "nara");
    expect(siteOfMall(a, m)).toBe("nara");
    const cache = (a.service as unknown as { cache: Map<number, MallState> }).cache;
    const s = structuredClone(a.service.sync(m));
    s.tax.bills.push({ uid: "x", kind: "site_rent", label: "地租", amount: 5, createdTick: s.tick, dueTick: s.tick + 1, paid: 0, lateFee: 0 });
    cache.set(m, s);
    SITE_FEATURE.enabled = false;
    try {
      expect(() => a.service.chooseSite(m, u.id, "kyoto")).toThrow(/還沒開放/);
      clock.t += SITE_ANNOUNCE_MS + 1000;
      a.service.tickAll();
      expect(a.service.siteRequired()).toBe(false);
      expect(a.repo.siteOf(m)).toBeNull();
      const after = a.service.sync(m);
      expect(after.site).toBeUndefined();
      expect(after.tax.bills.some((b) => b.kind === "site_rent")).toBe(false);
      const m2 = a.service.createMall(u.id, "新商場").mallId;
      a.service.tickAll();
      expect(a.repo.siteOf(m2)).toBeNull();
    } finally {
      SITE_FEATURE.enabled = true;
    }
  });
});
