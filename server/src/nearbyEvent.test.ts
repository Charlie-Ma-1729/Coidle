import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { NEARBY_EVENT, NEARBY_EVENTS, SITE_FEATURE, STATIONS, npcOccupancy, siteDistance, stationById, stationCapacity, WORLD_EPOCH_MS, nearbyEventMult, type MallState } from "@coidle/shared";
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

describe("nearby_event 信件", () => {
  it("只動權重內的客群、幅度不超過 maxCut、依距離係數縮放", () => {
    const s = createInitialState(1, 1000, 0);
    applyMail(s, { id: 1, kind: "nearby_event", payload: { kind: "price_war", c: 1, who: "某商場" } });
    const mods = trafficMods(s);
    expect(mods.length).toBe(Object.keys(NEARBY_EVENTS.price_war.weight).length);
    const local = mods.find((m) => m.persona === "local")!;
    expect(local.mult).toBeCloseTo(1 - NEARBY_EVENT.maxCut, 6);
    expect(mods.find((m) => m.persona === "tourist")).toBeUndefined();
    expect(Math.min(...mods.map((m) => m.mult))).toBeGreaterThanOrEqual(1 - NEARBY_EVENT.maxCut - 1e-9);
    expect(s.world.notices[0]!.text).toContain("某商場");
    const s2 = createInitialState(1, 1000, 0);
    applyMail(s2, { id: 1, kind: "nearby_event", payload: { kind: "price_war", c: 0.5, who: "某商場" } });
    expect(trafficMods(s2).find((m) => m.persona === "local")!.mult).toBeCloseTo(nearbyEventMult("price_war", "local", 0.5), 6);
  });

  it("影響期間不疊加；不認得的種類與 c=0 都忽略；c 超過 1 夾成 1", () => {
    const s = createInitialState(1, 1000, 0);
    applyMail(s, { id: 1, kind: "nearby_event", payload: { kind: "price_war", c: 5, who: "甲" } });
    const n = trafficMods(s).length;
    expect(trafficMods(s).find((m) => m.persona === "local")!.mult).toBeCloseTo(1 - NEARBY_EVENT.maxCut, 6);
    applyMail(s, { id: 2, kind: "nearby_event", payload: { kind: "food_fest", c: 1, who: "乙" } });
    expect(trafficMods(s).length).toBe(n); // 還在影響期間
    const t = createInitialState(1, 1000, 0);
    applyMail(t, { id: 1, kind: "nearby_event", payload: { kind: "nope", c: 1 } });
    applyMail(t, { id: 2, kind: "nearby_event", payload: { kind: "price_war", c: 0 } });
    expect(trafficMods(t)).toHaveLength(0);
  });

  it("影響期間過了就可以再受影響", () => {
    const s = createInitialState(1, 1000, 0);
    applyMail(s, { id: 1, kind: "nearby_event", payload: { kind: "price_war", c: 1, who: "甲" } });
    s.tick += NEARBY_EVENTS.price_war.ticks + 1;
    s.modifiers = [];
    applyMail(s, { id: 2, kind: "nearby_event", payload: { kind: "tourist_blitz", c: 1, who: "乙" } });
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
    const n = a.service.nearby.hold(`m:${m1}`, "甲", "price_war");
    expect(n).toBe(1);
    expect(trafficMods(a.service.sync(m2)).length).toBeGreaterThan(b2);
    expect(trafficMods(a.service.sync(m1)).length).toBe(b1);
    expect(trafficMods(a.service.sync(m3)).length).toBe(b3);
    const pub = a.service.nearby.publicActive();
    expect(pub[`m:${m1}`]?.kind).toBe("price_war");
    // 還在辦的時候不重複觸發
    expect(a.service.nearby.hold(`m:${m1}`, "甲", "food_fest")).toBe(0);
    clock.t += 2 * DAY;
    expect(a.service.nearby.publicActive()[`m:${m1}`]).toBeUndefined();
  });

  it("真人商場開促銷會觸發，同一座商場有冷卻", async () => {
    const a = setup();
    const [u1, u2] = [await reg(a, "alice"), await reg(a, "bob")];
    const m1 = a.service.createMall(u1.id, "甲").mallId;
    const m2 = a.service.createMall(u2.id, "乙").mallId;
    a.service.chooseSite(m1, u1.id, "tokyo");
    a.service.chooseSite(m2, u2.id, "tokyo");
    clock.t += 61_000;
    expect(a.service.nearby.fromPlayerPromo(m1, "甲", "price_war")).toBe(1);
    clock.t += 3 * DAY; // 活動已結束，但對外觸發仍要過冷卻（這裡已超過）
    expect(a.service.nearby.fromPlayerPromo(m1, "甲", "grand_opening")).toBe(1);
    expect(a.service.nearby.fromPlayerPromo(m1, "甲", "food_fest")).toBe(0); // 還在辦＋冷卻
  });
});
