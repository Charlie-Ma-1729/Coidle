import { afterEach, describe, expect, it } from "vitest";
import { SITE_ANNOUNCE_MS, SITE_TRIAL_STATION, STATIONS, WORLD_EPOCH_MS, autoPickStation, npcOccupancy, stationCapacity, type MallState } from "@coidle/shared";
import { buildApp } from "./app";

// 商場位置指派（階段 7.5c）：容量不超賣、自動分配決定性、公告期、沙盒試用站

const DAY = 86_400_000;
const clock = { t: WORLD_EPOCH_MS + 60 * DAY };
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
    expect(() => a.service.chooseSite(m1, u1.id, "tokyo")).toThrow(/已經有位置/);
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
