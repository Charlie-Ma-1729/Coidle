import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { NEARBY_EVENT, PROMO_BY_ID, SITE_FEATURE, STATIONS, npcOccupancy, siteDistance, stationById, stationCapacity, WORLD_EPOCH_MS, nearbyEventMult, type MallState } from "@coidle/shared";
import { buildApp } from "./app";
import { createInitialState } from "./sim";
import { applyMail } from "./sim/mail";

// 附近商場辦活動：信件套用（有界、不疊加）、服務依距離寄信、進行中的活動對外顯示
const DAY = 86_400_000;
const clock = { t: WORLD_EPOCH_MS + 60 * DAY };
beforeAll(() => void (SITE_FEATURE.enabled = true));
afterAll(() => void (SITE_FEATURE.enabled = false));
const opened: ReturnType<typeof buildApp>[] = [];
afterEach(async () => {
  while (opened.length) await opened.pop()!.app.close();
});
type App = ReturnType<typeof buildApp>;
function setup() {
  clock.t = WORLD_EPOCH_MS + 60 * DAY;
  const a = buildApp({ config: { dbPath: ":memory:" }, now: () => clock.t });
  opened.push(a);
  return a;
}
async function reg(a: App, username: string) {
  const res = await a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username, password: "password123", displayName: username } });
  const cookie = `coidle_sid=${res.cookies.find((x) => x.name === "coidle_sid")!.value}`;
  const me = (await a.app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).json();
  return { id: me.user.id as number, cookie };
}
const trafficMods = (s: MallState) => s.modifiers.filter((m) => m.kind === "traffic") as unknown as { persona: string; mult: number; endTick: number }[];

const mail = (s: MallState, id: number, payload: Record<string, unknown>) => applyMail(s, { id, kind: "nearby_event", payload });

describe("nearby_event 信件", () => {
  it("照實際活動內容：吸引誰就吸走誰、拉力與距離與疲勞都有縮放、不超過 maxCut", () => {
    const s = createInitialState(1, 1000, 0);
    mail(s, 1, { defId: "ads", c: 1, who: "某商場" }); // 觀光廣告只拉觀光客
    const mods = trafficMods(s);
    expect(mods.map((m) => m.persona)).toEqual(["tourist"]);
    expect(mods[0]!.mult).toBeCloseTo(nearbyEventMult("ads", "tourist", 1), 6);
    expect(mods[0]!.mult).toBeGreaterThanOrEqual(1 - NEARBY_EVENT.maxCut - 1e-9);
    expect(s.world.notices[0]!.text).toContain("觀光廣告投放");
    expect(nearbyEventMult("anniversary", "local", 1)).toBeCloseTo(1 - NEARBY_EVENT.maxCut, 6);
    expect(nearbyEventMult("tasting", "local", 1)).toBeGreaterThan(nearbyEventMult("bogo", "local", 1));
    const s2 = createInitialState(1, 1000, 0);
    mail(s2, 1, { defId: "ads", c: 0.5, factor: 0.5, ticks: 100, who: "某商場" });
    expect(trafficMods(s2)[0]!.mult).toBeCloseTo(nearbyEventMult("ads", "tourist", 0.5, 0.5), 6);
    expect(trafficMods(s2)[0]!.endTick).toBe(s2.tick + 100);
  });

  it("影響期間不疊加；不認得的活動與 c=0 都忽略；c、時間超過上限就夾住", () => {
    const s = createInitialState(1, 1000, 0);
    mail(s, 1, { defId: "bogo", c: 5, ticks: 9999, who: "甲" });
    const n = trafficMods(s).length;
    expect(trafficMods(s)[0]!.mult).toBeGreaterThanOrEqual(1 - NEARBY_EVENT.maxCut - 1e-9);
    expect(trafficMods(s)[0]!.endTick).toBe(s.tick + PROMO_BY_ID.bogo!.durationTicks);
    mail(s, 2, { defId: "anniversary", c: 1, who: "乙" });
    expect(trafficMods(s).length).toBe(n); // 還在影響期間
    const t = createInitialState(1, 1000, 0);
    mail(t, 1, { defId: "constructor", c: 1 });
    mail(t, 2, { defId: "bogo", c: 0 });
    expect(trafficMods(t)).toHaveLength(0);
  });

  it("影響期間過了就可以再受影響", () => {
    const s = createInitialState(1, 1000, 0);
    mail(s, 1, { defId: "bogo", c: 1, who: "甲" });
    s.tick += PROMO_BY_ID.bogo!.durationTicks + 1;
    s.modifiers = [];
    mail(s, 2, { defId: "ads", c: 1, who: "乙" });
    expect(trafficMods(s).find((m) => m.persona === "tourist")).toBeTruthy();
  });
});

describe("附近商場活動服務", () => {
  it("近的商場收到影響、自己與太遠的不受影響；活動對外顯示並在結束後消失", async () => {
    const a = setup();
    const [u1, u2, u3] = [await reg(a, "alice"), await reg(a, "bob"), await reg(a, "carol")];
    const m1 = a.service.createMall(u1.id, "甲").mallId;
    const m2 = a.service.createMall(u2.id, "乙").mallId;
    const m3 = a.service.createMall(u3.id, "丙").mallId;
    a.service.chooseSite(m1, u1.id, "tokyo");
    a.service.chooseSite(m2, u2.id, "tokyo"); // 同站
    const tokyo = stationById("tokyo")!;
    const far = STATIONS.find((x) => siteDistance(tokyo, x) === "far" && stationCapacity(x) > (npcOccupancy()[x.id] ?? 0))!;
    a.service.chooseSite(m3, u3.id, far.id); // 遠
    clock.t += 61_000;
    const before = (id: number) => trafficMods(a.service.sync(id)).length;
    const [b1, b2, b3] = [before(m1), before(m2), before(m3)];
    const n = a.service.nearby.hold(`m:${m1}`, "甲", { defId: "bogo" });
    expect(n).toBe(1);
    expect(trafficMods(a.service.sync(m2)).length).toBeGreaterThan(b2);
    expect(trafficMods(a.service.sync(m1)).length).toBe(b1);
    expect(trafficMods(a.service.sync(m3)).length).toBe(b3);
    const pub = a.service.nearby.publicActive();
    expect(pub[`m:${m1}`]?.kind).toBe("bogo");
    clock.t += 2 * DAY;
    expect(a.service.nearby.publicActive()[`m:${m1}`]).toBeUndefined();
  });

  it("真人商場的每一檔活動只對外送一次，排程到之後才開始的也算", async () => {
    const a = setup();
    const [u1, u2] = [await reg(a, "alice"), await reg(a, "bob")];
    const m1 = a.service.createMall(u1.id, "甲").mallId;
    const m2 = a.service.createMall(u2.id, "乙").mallId;
    a.service.chooseSite(m1, u1.id, "tokyo");
    a.service.chooseSite(m2, u2.id, "tokyo");
    clock.t += 61_000;
    const promo = { uid: "pr1", defId: "ads", startTick: 0, endTick: 500, factor: 1, groups: 0, revenue: 0 };
    const s = { tick: 100, promos: { ...createInitialState(1, 1000, 0).promos, active: [promo] } };
    expect(a.service.nearby.fromPlayer(m1, "甲", s)).toBe(1);
    expect(a.service.nearby.fromPlayer(m1, "甲", s)).toBe(0);
    expect(a.service.nearby.fromPlayer(m1, "甲", { ...s, promos: { ...s.promos, active: [promo, { ...promo, uid: "pr2", defId: "bogo" }] } })).toBe(1);
  });
});
