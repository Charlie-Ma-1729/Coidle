import { describe, expect, it } from "vitest";
import { smearTrue, ALL_VENTURE_DEFS, BUSINESS_TALK, HAPPENINGS, STORIES, TICKS_PER_DAY, SOCIAL, TEMPLATES, UNDERCURRENT, WORLD_EPOCH_MS, HOBBIES, RESIDENT_JOBS, blockAt, calendarDay, dayOfTick, fitsMoment, localsOf, residentByKey, tripOf, tripPhase, timeInfo, weatherAt, zoneOfSite, MEDIA_ACCOUNT, techFx } from "@coidle/shared";
import { buildApp } from "./app";
import { calm } from "./testutil";

async function setup() {
  const clock = { t: WORLD_EPOCH_MS + 86_400_000 };
  const a = buildApp({ config: { dbPath: ":memory:" }, now: () => clock.t });
  const res = await a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username: "alice", password: "password123" } });
  const cookie = `coidle_sid=${res.cookies[0]!.value}`;
  const userId = (await a.app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).json().user.id as number;
  const mallId = a.service.createMall(userId, "町角商場").mallId;
  calm(a.service, mallId);
  const get = (path: string) => a.app.inject({ method: "GET", url: `/api/malls/${mallId}/social/${path}`, headers: { cookie } });
  const post = (path: string, payload: object) => a.app.inject({ method: "POST", url: `/api/malls/${mallId}/social/${path}`, headers: { cookie }, payload });
  return { a, clock, mallId, userId, get, post, v: { userId, mallId } };
}

/** 版面上出現一則對我們的抱怨 */
function complainAt(t: Awaited<ReturnType<typeof setup>>, topic: "stockout") {
  t.a.service.community.db.add({ ts: t.clock.t, author_key: "r:x:0", author_name: "路人", handle: "x", author_kind: "resident", kind: "complaint", topic, about_key: `m:${t.mallId}`, text: "缺貨了啦", reviewed: 1 });
}

describe("町聲", () => {
  it("官方帳號 2 小時發一則；AI 不能用時直接公開；效果走信件", async () => {
    const t = await setup();
    const rep = t.a.service.sync(t.mallId).localRep;
    expect((await t.post("posts", { text: "今天也在顧店 #日常", type: "talk" })).statusCode).toBe(200);
    expect((await t.post("posts", { text: "再發一則", type: "talk" })).json().error).toContain("每 2 小時");
    expect((await t.get("feed")).json().posts[0]).toMatchObject({ mine: true, author: { name: "町角商場" } });
    expect(t.a.service.community.feed({ userId: 999, mallId: t.mallId }, "hot")).toHaveLength(1);
    t.clock.t += 60_000;
    expect(t.a.service.sync(t.mallId).localRep).toBeGreaterThan(rep);
    t.clock.t += SOCIAL.postCooldownMs;
    expect((await t.post("posts", { text: "今天也營業中", type: "talk" })).statusCode).toBe(200);
  });

  it("審核中只有自己看得到；AI 判違規就下架、也不給效果；AI 批次寫的要過檢查", async () => {
    const t = await setup();
    const c = t.a.service.community;
    const other = { userId: 999, mallId: t.mallId };
    const id = c.post(t.v, { text: "你們這些人都很糟", type: "apology" });
    expect(c.feed(other, "hot")).toHaveLength(0);
    expect(c.feed(t.v, "hot")[0]).toMatchObject({ pending: true });
    const rep = t.a.service.sync(t.mallId).localRep;
    await c.review(async () => ({ bad: [id] }));
    expect(c.feed(t.v, "hot")).toHaveLength(0);
    t.clock.t += 60_000;
    expect(t.a.service.sync(t.mallId).localRep).toBeLessThanOrEqual(rep);
    const n = await c.aiBatch(async (purpose) => (purpose === "social_batch" ? { posts: [0, 1, 2, 3].map((i) => ({ i, text: i === 0 ? "去麥當勞吧" : `逛得很開心第${i}次` })) } : { bad: [] }));
    expect(n).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(c.adminList("all"))).not.toContain("麥當勞");
  });

  it("擋掉網址、真實品牌、過長與亂填的類型", async () => {
    const t = await setup();
    for (const [text, type] of [["看 https://example.com", "talk"], ["我們有麥當勞喔", "promo"], ["長".repeat(141), "talk"], ["好", "boost"]]) expect((await t.post("posts", { text, type })).statusCode).toBe(400);
  });

  it("範本批次讓居民講話、抱怨會變成做文章的線索；按讚、追蹤、回覆客訴", async () => {
    const t = await setup();
    const c = t.a.service.community;
    const me = t.a.service.world.view().entries.find((e) => e.key === `m:${t.mallId}`)!;
    const id = c.addFact(me, "dirty", t.clock.t);
    expect(c.evidence(me.key)).toEqual(["dirty"]);
    expect(c.templateBatch()).toBeGreaterThan(0);
    expect((await t.post(`posts/${id}/react`, { kind: "like", on: true })).statusCode).toBe(200);
    const rep = t.a.service.sync(t.mallId).localRep;
    expect((await t.post("posts", { text: "已經請清潔班加強了", replyTo: id })).statusCode).toBe(200);
    t.clock.t += 60_000;
    expect(t.a.service.sync(t.mallId).localRep).toBeGreaterThan(rep);
    const thread = (await t.get(`posts/${id}`)).json();
    expect(thread.post.liked).toBe(true);
    expect(thread.replies).toHaveLength(1);
    expect((await t.get("notices")).json().posts.length).toBeGreaterThan(0);
    expect((await t.post("follow", { key: me.key, on: true })).statusCode).toBe(200);
    expect((await t.get(`profile?key=${encodeURIComponent(me.key)}`)).json().following).toBe(true);
    expect((await t.get("feed?tab=local")).statusCode).toBe(200);
    expect(UNDERCURRENT.enabled).toBe(true);
  });

  it("水軍冒出一批新帳號；爆料有匿名貼文與週刊", async () => {
    const t = await setup();
    const c = t.a.service.community;
    const key = `m:${t.mallId}`;
    c.trollBurst(key, false);
    c.smearPost(key, "dirty", true);
    t.clock.t += 7_200_000;
    const posts = c.notices(t.v);
    // 不標水軍，讓玩家自己判斷
    expect(JSON.stringify(posts)).not.toContain("isNew");
    expect(posts.filter((p) => p.kind === "troll").length).toBeGreaterThanOrEqual(6);
    expect(posts.some((p) => p.author.kind === "media" && p.quote)).toBe(true);
    // 水軍看起來像一般帳號：沒有「用戶1234」、沒有標籤，也不會整批同一句
    const troll = posts.filter((p) => p.kind === "troll");
    expect(troll.some((p) => p.author.name.startsWith("用戶") || p.text.includes("#"))).toBe(false);
    expect(new Set(troll.map((p) => p.text)).size).toBe(troll.length);
  });
  it("居民固定在自己那一帶，講的話對得上時間和天氣", async () => {
    expect(localsOf("m:1")).toEqual(localsOf("m:1"));
    const names = [1, 2, 3, 4].flatMap((id) => [`m:${id}`, `n:${id}`]).flatMap((k) => localsOf(k).map((r) => r.name));
    expect(new Set(names).size).toBe(names.length);
    expect(fitsMoment("午餐想不到要吃什麼。", 2, false)).toBe(false);
    expect(fitsMoment("出門忘了帶傘", 12, false)).toBe(false);
    // 每一種話題在任何時段、晴雨都至少有一句能講
    for (const lines of Object.values(TEMPLATES)) for (let h = 0; h < 24; h++) for (const wet of [true, false]) expect(lines.some((l) => fitsMoment(l, h, wet))).toBe(true);

    const t = await setup();
    const c = t.a.service.community;
    for (let i = 0; i < 6; i++) {
      c.templateBatch();
      t.clock.t += SOCIAL.batchMs;
    }
    const entries = new Map(t.a.service.world.view().entries.map((e) => [e.key, e]));
    const posts = c.db.visible(t.clock.t, 0, "author_kind = 'resident'", [], 500);
    expect(posts.length).toBeGreaterThan(35);
    for (const p of posts) {
      const home = p.author_key.slice(2, p.author_key.lastIndexOf(":"));
      if (p.about_key && !p.topic?.startsWith("trip_")) expect(p.about_key).toBe(home); // 旅行中講的是目的地
      const station = entries.get(home)!.station;
      const at = timeInfo(t.a.repo.serverTick(p.visible_at));
      if (p.topic?.startsWith("trip_")) continue; // 旅途上看的是目的地的天氣
      const w = weatherAt(at.day, at.hour, zoneOfSite(station ? { station } : undefined));
      // 生活話題只在醒著的時段講
      if (p.topic === "daily") expect([p.text, !!blockAt(residentByKey(p.author_key)!, at.day, at.hour)]).toEqual([p.text, true]);
      expect([p.text, fitsMoment(p.text, at.hour, w.kind === "rain" || w.kind === "storm")]).toEqual([p.text, true]);
    }
  });

  it("偶爾旅行：同一趟期間不在家附近發文，去程、停留、回程有順序", async () => {
    const all = [1, 2, 3, 4, 5, 6, 7, 8].flatMap((id) => localsOf(`m:${id}`));
    const tripDays = (job: string) => {
      const who = all.filter((r) => r.job === job);
      return who.reduce((n, r) => n + Array.from({ length: 1000 }, (_, d) => d).filter((d) => tripOf(r.key, d)).length, 0) / who.length;
    };
    // 出差的、有錢的常出門；固定上下班的很少
    expect(tripDays("sales")).toBeGreaterThan(tripDays("office") * 4);
    expect(tripDays("rich")).toBeGreaterThan(tripDays("office") * 4);
    // 學生只在休假日出發
    for (const r of all.filter((x) => x.job === "student"))
      for (let d = 0; d < 1000; d++) {
        const trip = tripOf(r.key, d);
        if (trip) expect(calendarDay(trip.start).offDay).toBe(true);
      }
    const key = all.find((r) => r.job === "rich")!.key;
    const day = Array.from({ length: 1000 }, (_, d) => d).find((d) => tripOf(key, d))!;
    const trip = tripOf(key, day)!;
    expect([tripPhase(trip, trip.start, 9), tripPhase(trip, trip.start, 13), tripPhase(trip, trip.start, 18), tripPhase(trip, trip.end, 10), tripPhase(trip, trip.end, 21)]).toEqual(["depart", null, "stay", "stay", "back"]);
    // 每個身分一天裡的話，都符合那個時段
    for (const job of Object.values(RESIDENT_JOBS)) for (const b of [...job.work, ...job.off]) for (const line of b.lines) expect([line, Array.from({ length: b.to - b.from }, (_, i) => b.from + i).some((h) => fitsMoment(line, h, false))]).toEqual([line, true]);
    expect(Object.keys(HOBBIES).length).toBeGreaterThan(5);

    const t = await setup();
    const c = t.a.service.community;
    for (let i = 0; i < 60; i++) {
      c.templateBatch();
      t.clock.t += SOCIAL.batchMs;
    }
    const posts = c.db.visible(t.clock.t, 0, "author_kind = 'resident'", [], 5000);
    let trips = 0;
    for (const p of posts) {
      const away = !!tripOf(p.author_key, dayOfTick(t.a.repo.serverTick(p.visible_at)));
      expect([p.text, p.topic?.startsWith("trip_") ?? false]).toEqual([p.text, away]);
      if (away) trips++;
    }
    expect(trips).toBeGreaterThan(0);
  });

  it("街上發生的事會有好幾個人回應；小故事由同一人說出結局", async () => {
    const t = await setup();
    const c = t.a.service.community;
    for (let i = 0; i < 30; i++) {
      c.templateBatch();
      t.clock.t += SOCIAL.batchMs;
    }
    const posts = c.db.visible(t.clock.t, 0, "author_kind = 'resident'", [], 5000);
    for (const h of HAPPENINGS.slice(0, 2)) {
      const first = posts.filter((p) => p.text === h.lines[0]);
      for (const p of first) expect(posts.some((q) => q.text === h.lines[1] && q.author_key !== p.author_key)).toBe(true);
    }
    expect(posts.filter((p) => p.topic === "happening").length).toBeGreaterThan(5);
    // 結局排在很多天後：時間往後推到都公開
    t.clock.t += 40 * SOCIAL.batchMs;
    const later = c.db.visible(t.clock.t, 0, "author_kind = 'resident'", [], 5000);
    const endings = later.filter((p) => STORIES.some((x) => x.end === p.text));
    expect(endings.length).toBeGreaterThan(0);
    for (const end of endings) {
      const story = STORIES.find((x) => x.end === end.text)!;
      const start = later.find((p) => p.text === story.start && p.author_key === end.author_key && p.visible_at < end.visible_at);
      if (start) expect(t.a.repo.serverTick(end.visible_at) - t.a.repo.serverTick(start.visible_at)).toBeGreaterThanOrEqual((story.afterHours * TICKS_PER_DAY) / 24 - 1);
    }
  });

  it("居民也會聊到集團的事業，通知收得到", async () => {
    for (const d of ALL_VENTURE_DEFS) expect([d.kind, !!BUSINESS_TALK[d.kind]?.good.length]).toEqual([d.kind, true]);
    const t = await setup();
    const c = t.a.service.community;
    const host = (c as unknown as { host: { ventures: () => unknown[] } }).host;
    host.ventures = () => [{ kind: "hotel", name: "町角溫泉旅館", tag: `biz:m${t.mallId}`, mallKey: `m:${t.mallId}`, trouble: false }];
    for (let i = 0; i < 20; i++) {
      c.templateBatch();
      t.clock.t += SOCIAL.batchMs;
    }
    expect(c.notices(t.v).some((p) => p.text.includes("町角溫泉旅館") && !p.about)).toBe(true);
  });

  it("新貼文零零星星地出現，不會一批整包冒出來", async () => {
    const t = await setup();
    const c = t.a.service.community;
    let seed = 7; // 固定亂數，時間分布才不會偶爾剛好全擠在一邊
    (c as unknown as { rnd: () => number }).rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    c.templateBatch();
    t.clock.t += SOCIAL.batchMs;
    const count = () => c.db.visible(t.clock.t, 0, "author_kind = 'resident'", [], 5000).length;
    const before = count();
    c.templateBatch();
    expect(count() - before).toBeLessThanOrEqual(1);
    t.clock.t += SOCIAL.batchMs / 2;
    const half = count() - before;
    t.clock.t += SOCIAL.batchMs / 2;
    expect(half).toBeGreaterThan(0);
    expect(count() - before).toBeGreaterThan(half);
  });

  it("抱怨只在當下屬實、營業中才發；批次不預先排抱怨", async () => {
    const t = await setup();
    const c = t.a.service.community;
    const host = (c as unknown as { host: { issuesOf: (id: number) => string[]; openNow: (id: number) => boolean } }).host;
    let open = false;
    host.issuesOf = () => ["stockout"];
    host.openNow = () => open;
    const complaints = () => c.db.visible(Number.MAX_SAFE_INTEGER, 0, "about_key = ? AND kind = 'complaint'", [`m:${t.mallId}`], 500);
    const run = (times: number) => {
      for (let i = 0; i < times; i++) {
        t.clock.t += 10 * 60_000;
        c.tick();
      }
    };
    c.templateBatch();
    expect(complaints()).toHaveLength(0);
    run(400);
    expect(complaints()).toHaveLength(0); // 沒營業
    open = true;
    run(1500);
    const posts = complaints();
    expect(posts.length).toBeGreaterThan(0);
    for (const p of posts) {
      const at = timeInfo(t.a.repo.serverTick(p.visible_at));
      expect(at.hour >= 10 && at.hour < 22).toBe(true);
      expect(p.visible_at).toBeLessThanOrEqual(t.clock.t);
    }
  });

  it("玩家可以整句用日文發文", async () => {
    const t = await setup();
    const c = t.a.service.community as unknown as { validateText: (x: string) => string };
    expect(c.validateText("いらっしゃいませ！本日もよろしくお願いします")).toContain("いらっしゃいませ");
  });

  it("官方貼文一定有居民留言；回覆居民會被接話，聊起來帶一點客", async () => {
    const t = await setup();
    const c = t.a.service.community;
    const spy: { type: string; bonus?: { traffic?: number; rep?: number } }[] = [];
    const host = (c as unknown as { host: { effect: (id: number, type: string, bonus?: { traffic?: number }) => void; issuesOf: () => string[] } }).host;
    host.effect = (_id, type, bonus) => void spy.push({ type, ...(bonus ? { bonus } : {}) });
    host.issuesOf = () => [];
    await c.converse(null); // 先完成上線補登
    const post = c.post(t.v, { text: "週末有活動", type: "promo" });
    await c.review(async () => ({ bad: [] }));
    t.clock.t += 3_600_000;
    const comments = c.thread(t.v, post).replies;
    expect(comments.length).toBeGreaterThan(0);
    expect(spy[0]!.bonus!.traffic).toBeGreaterThanOrEqual(1.02);

    const mine = c.post(t.v, { text: "歡迎來逛", replyTo: comments[0]!.id });
    await c.review(async () => ({ bad: [] }));
    expect(await c.converse(null)).toBe(1);
    expect(await c.converse(null)).toBe(0); // 同一則只接一次
    t.clock.t += 600_000;
    expect(c.thread(t.v, post).replies.some((r) => r.replyTo === mine && r.author.kind === "resident")).toBe(true);
    expect(spy.filter((x) => x.type === "boost")).toHaveLength(1);
  });

  it("缺貨還宣傳會掉口碑；被抱怨、改善後道歉才加分", async () => {
    const t = await setup();
    const c = t.a.service.community;
    const got: { traffic?: number; rep?: number }[] = [];
    let issues = ["stockout"];
    const host = (c as unknown as { host: { effect: (id: number, type: string, bonus: { traffic?: number; rep?: number }) => void; issuesOf: () => string[] } }).host;
    host.effect = (_id, _type, bonus) => void got.push(bonus);
    host.issuesOf = () => issues;
    c.post(t.v, { text: "快來", type: "promo" });
    await c.review(async () => ({ bad: [] }));
    expect(got[0]).toEqual({ traffic: 1, rep: -0.5 });
    complainAt(t, "stockout");
    issues = [];
    t.clock.t += SOCIAL.postCooldownMs;
    c.post(t.v, { text: "不好意思，已經補貨了", type: "apology" });
    await c.review(async () => ({ bad: [] }));
    expect(got.at(-1)).toEqual({ traffic: 1, rep: 1.5 });
    expect(c.evidence(`m:${t.mallId}`)).toEqual([]);
  });
});

describe("町聲：回覆失敗", () => {
  it("AI 沒寫出能用的、罐頭句也用完：暫停一段時間再打；一次只送一則", async () => {
    const t = await setup();
    const c = t.a.service.community;
    await c.converse(null); // 先完成上線補登
    const post = c.post(t.v, { text: "週末有活動", type: "promo" });
    await c.review(async () => ({ bad: [] }));
    t.clock.t += 3_600_000;
    c.post(t.v, { text: "歡迎來逛", replyTo: c.thread(t.v, post).replies[0]!.id });
    await c.review(async () => ({ bad: [] }));
    (c as unknown as { unheard: () => string[] }).unheard = () => [];
    let calls = 0;
    const broken = async (_p: string, m: { content: string }[]) => {
      calls++;
      expect(JSON.parse(m[1]!.content).replies).toHaveLength(1);
      return null;
    };
    expect(await c.converse(broken)).toBe(0);
    expect(await c.converse(broken)).toBe(0);
    expect(calls).toBe(1);
    t.clock.t += 16 * 60_000;
    await c.converse(broken);
    expect(calls).toBe(2);
  });
});

describe("町聲：過時內容", () => {
  it("平面圖氣泡只講還成立的事，狀況解除的舊抱怨也不再上動態牆", async () => {
    const t = await setup();
    const c = t.a.service.community;
    let issues = ["stockout"];
    (c as unknown as { host: { issuesOf: () => string[] } }).host.issuesOf = () => issues;
    complainAt(t, "stockout");
    c.db.add({ ts: t.clock.t, author_key: "r:x:1", author_name: "路人", handle: "y", author_kind: "resident", kind: "chatter", about_key: `m:${t.mallId}`, text: "#只有標籤", reviewed: 1 });
    expect(c.bubbles(t.mallId)).toEqual([{ text: "缺貨了啦", bad: true }]);
    issues = [];
    expect(c.bubbles(t.mallId)).toEqual([]);
    const shown = () => c.feed(t.v, "hot").filter((p) => p.kind === "complaint").length;
    expect(shown()).toBe(1); // 剛解決的先留著，讓人回應
    t.clock.t += 3_600_000 + 1;
    expect(shown()).toBe(0);
  });
});

describe("町聲：AI 當場寫", () => {
  it("留言照貼文內容重寫，寫不出來的不貼；看得到的不再改", async () => {
    const t = await setup();
    const c = t.a.service.community;
    (c as unknown as { host: { issuesOf: () => string[] } }).host.issuesOf = () => [];
    c.post(t.v, { text: "颱風來了，防災用品備好了", type: "promo" });
    await c.review(async () => ({ bad: [] }));
    let seen: { id: number; 官方貼文: string; 範例?: string }[] = [];
    const n = await c.compose(async (_p, m) => {
      seen = JSON.parse(m[1]!.content);
      return { posts: seen.map((x, i) => ({ id: x.id, text: i === 0 ? "颱風天前先去囤一點電池好了" : "http://bad.example" })) };
    });
    expect(seen[0]!.官方貼文).toBe("颱風來了，防災用品備好了");
    expect(n).toBe(1);
    expect(c.db.get(seen[0]!.id)!.text).toBe("颱風天前先去囤一點電池好了");
    for (const x of seen.slice(1)) expect(c.db.get(x.id)!.status).toBe("hidden");
    expect(seen[0]!.範例).toBeUndefined();
    expect(await c.compose(async () => ({ posts: [{ id: seen[0]!.id, text: "又改一次" }] }))).toBe(0);
  });
});

describe("町聲：吵架與新聞", () => {
  async function rival(t: Awaited<ReturnType<typeof setup>>, name: string) {
    const res = await t.a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username: "bobby", password: "password123" } });
    const userId = (await t.a.app.inject({ method: "GET", url: "/api/me", headers: { cookie: `coidle_sid=${res.cookies[0]!.value}` } })).json().user.id as number;
    const mallId = t.a.service.createMall(userId, name).mallId;
    calm(t.a.service, mallId);
    return { userId, mallId };
  }

  it("水軍跟著町聲上在吵的事站隊：灌自己好評的挺自己，灌對方負評的打對方", async () => {
    const t = await setup();
    const b = await rival(t, "河岸商場");
    const c = t.a.service.community;
    const mine = `m:${t.mallId}`;
    const theirs = `m:${b.mallId}`;
    const sided = (id: number) => c.thread(t.v, id).replies.filter((p) => p.kind === "troll");
    const id = c.post(b, { text: "町角商場根本是陰謀", type: "talk" });
    await c.review(async () => ({ bad: [] }));
    t.clock.t += 3_600_000;
    // 先雇的水軍：吵起來之後跟進
    c.trollBurst(mine, true);
    await c.feuds(async () => ({ posts: [{ id, feud: true, target: "町角商場" }] }));
    t.clock.t += 3_600_000;
    expect(sided(id).length).toBe(3);
    expect(sided(id).every((p) => p.text.includes("町角商場"))).toBe(true);
    // 吵架中才雇的水軍：直接加入，打對方
    c.trollBurst(theirs, false);
    t.clock.t += 3_600_000;
    expect(sided(id).filter((p) => p.text.includes("河岸商場")).length).toBe(3);
  });

  it("兩家官方帳號互嗆：居民圍觀、週刊報導、時間軸看得到，同一則只處理一次", async () => {
    const t = await setup();
    const b = await rival(t, "河岸商場");
    const c = t.a.service.community;
    const id = c.post(b, { text: "町角商場根本是陰謀", type: "talk" });
    await c.review(async () => ({ bad: [] }));
    t.clock.t += 3_600_000;
    expect(await c.feuds(null)).toBe(0); // 沒 AI 不判斷，留到下次
    const ai = async () => ({ posts: [{ id, feud: true, target: "町角商場" }] });
    expect(await c.feuds(ai)).toBe(1);
    expect(await c.feuds(ai)).toBe(0);
    t.clock.t += 3_600_000;
    expect(c.thread(t.v, id).replies.some((p) => p.author.kind === "resident")).toBe(true);
    const news = c.feed(t.v, "hot").filter((p) => p.kind === "news");
    expect(news).toHaveLength(1);
    expect(news[0]).toMatchObject({ kind: "news", quote: { id }, about: { name: "町角商場" } });
  });

  it("AI 說不是吵架就不理；說是就用它寫的報導", async () => {
    const t = await setup();
    const b = await rival(t, "河岸商場");
    const c = t.a.service.community;
    const hello = c.post(b, { text: "町角商場早安", type: "talk" });
    await c.review(async () => ({ bad: [] }));
    t.clock.t += 1000;
    expect(await c.feuds(async () => ({ posts: [{ id: hello, feud: false }] }))).toBe(0);
    const jab = c.post(t.v, { text: "各位好，這裡才是正牌的", replyTo: hello });
    await c.review(async () => ({ bad: [] }));
    t.clock.t += 1000;
    expect(await c.feuds(async () => ({ posts: [{ id: jab, feud: true, news: "町角商場回嗆河岸商場，自稱正牌。", comments: ["看戲看戲"] }] }))).toBe(1);
    t.clock.t += 3_600_000;
    expect(c.feed(t.v, "hot").filter((p) => p.kind === "news")[0]!.text).toBe("町角商場回嗆河岸商場，自稱正牌。");
  });

  it("遊玩新聞：第一次只記狀態，之後開店、升級才報，一次一則", async () => {
    const t = await setup();
    const c = t.a.service.community;
    const tick = () => {
      t.clock.t += 30 * 60_000;
      c.tick();
    };
    const host = (c as unknown as { host: { entries: () => { key: string; level: number }[] } }).host;
    const base = host.entries.bind(host);
    let up = 0;
    host.entries = () => base().map((e) => ({ ...e, level: e.level + up }));
    tick();
    const mine = () => c.db.visible(Number.MAX_SAFE_INTEGER, 0, "author_kind = 'media' AND about_key = ?", [`m:${t.mallId}`], 50).map((p) => p.text);
    expect(mine()).toEqual([]);
    up = 1;
    await rival(t, "河岸商場");
    for (let i = 0; i < 40; i++) tick();
    expect(mine().some((x) => x.includes("擴建完成"))).toBe(true);
  });
});

describe("町聲：空戰與串文", () => {
  it("沒引用沒點名的互嗆由 AI 認出來（沒 AI 不亂猜）；時間軸直接帶回覆", async () => {
    const t = await setup();
    const res = await t.a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username: "carol", password: "password123" } });
    const userId = (await t.a.app.inject({ method: "GET", url: "/api/me", headers: { cookie: `coidle_sid=${res.cookies[0]!.value}` } })).json().user.id as number;
    const b = { userId, mallId: t.a.service.createMall(userId, "河岸商場").mallId };
    const c = t.a.service.community;
    c.post(t.v, { text: "有些店只會抄襲別人", type: "talk" });
    await c.review(async () => ({ bad: [] }));
    t.clock.t += 60_000;
    const back = c.post(b, { text: "某些人自己黑心還敢講", type: "talk" });
    await c.review(async () => ({ bad: [] }));
    t.clock.t += 60_000;
    const ai = async () => ({ posts: [{ id: back, feud: true, target: "町角商場" }] });
    expect(await c.feuds(ai)).toBe(1);
    t.clock.t += 3_600_000;
    expect(c.feed(t.v, "hot").filter((p) => p.kind === "news")[0]!.text).toContain("某些人自己黑心還敢講");
    const root = c.feed(t.v, "hot").find((p) => p.id === back)!;
    expect(root.thread!.length).toBeGreaterThan(0);
    expect(root.thread!.length).toBe(root.replies);
  });
});

describe("町聲：週刊不寫錯人、不把單方開口寫成互嗆", () => {
  const run = async (news: string) => {
    const t = await setup();
    const res = await t.a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username: "carol", password: "password123" } });
    const userId = (await t.a.app.inject({ method: "GET", url: "/api/me", headers: { cookie: `coidle_sid=${res.cookies[0]!.value}` } })).json().user.id as number;
    const b = { userId, mallId: t.a.service.createMall(userId, "河岸商場").mallId };
    const c = t.a.service.community;
    const id = c.post(b, { text: "町角商場的倉庫有老鼠", type: "talk" });
    await c.review(async () => ({ bad: [] }));
    t.clock.t += 60_000;
    await c.feuds(async () => ({ posts: [{ id, feud: true, target: "町角商場", news, comments: ["町角商場的倉庫有老鼠", "等看看後續。"] }] }));
    t.clock.t += 3_600_000;
    const all = c.db.visible(t.clock.t + 86_400_000, 0, "quote_of = ? OR reply_to = ?", [id, id], 20);
    return { news: all.find((p) => p.author_kind === "media")!.text, comments: all.filter((p) => p.author_kind === "resident").map((p) => p.text) };
  };
  it("寫對的稿子照用", async () => {
    expect((await run("河岸商場發文指町角商場倉庫有老鼠。")).news).toContain("河岸商場發文指");
  });
  it("主詞寫錯、寫成互嗆、漏出寫稿指示的稿子改引原文；照抄貼文的留言不貼", async () => {
    for (const bad of ["町角商場在串裡自己承認有老鼠。", "河岸商場與町角商場互嗆仍在延續。", "河岸商場發文。事實照錄，未作進一步評論。"]) {
      const out = await run(bad);
      expect(out.news).toBe("本刊觀察：「河岸商場」在町聲上回應「町角商場」：「町角商場的倉庫有老鼠」");
      expect(out.comments).toContain("等看看後續。");
      expect(out.comments).not.toContain("町角商場的倉庫有老鼠");
    }
  });
});

describe("町聲：個人帳號", () => {
  it("取了名稱與帳號才能發、不限時間；標出商場、對生意影響小、居民回它也能接話", async () => {
    const t = await setup();
    const c = t.a.service.community;
    const me = `u:${t.v.userId}`;
    expect(() => c.post(t.v, { text: "大家好", as: me })).toThrow("暱稱");
    expect((await t.post("me", { name: "町角商場" })).statusCode).toBe(400);
    expect((await t.post("me", { name: "阿町", handle: "mall1" })).statusCode).toBe(400);
    expect((await t.post("me", { name: "阿町", handle: "有中文" })).statusCode).toBe(400);
    expect((await t.post("me", { name: "阿町", handle: "@machi_boss" })).statusCode).toBe(200);
    expect((await t.post("me", { name: "別的名字" })).statusCode).toBe(400);
    const id = c.post(t.v, { text: "今天天氣不錯", as: me });
    const second = c.post(t.v, { text: "再一則", as: me });
    const boosts = () => t.a.service.sync(t.mallId).modifiers.filter((m) => "tag" in m && m.tag === "post").length;
    const host = (c as unknown as { host: { effect: (id: number, type: string, bonus?: unknown) => void } }).host;
    const settled: unknown[] = [];
    const real = host.effect;
    host.effect = (id, type, bonus) => {
      if (type === "personal") settled.push(bonus);
      real(id, type, bonus);
    };
    await c.review(async () => ({ bad: [], posts: { [id]: { type: "talk", traffic: 3, rep: 1.5 }, [second]: { type: "talk", traffic: 3, rep: 1.5 } } }));
    // 當天只記帳，不結算
    c.tick();
    expect(settled).toEqual([]);
    expect(boosts()).toBe(0);
    t.clock.t += 3_600_000;
    const got = c.thread(t.v, id);
    expect(got.post.author).toMatchObject({ key: me, name: "阿町", handle: "machi_boss", kind: "person", owns: "町角商場" });
    expect(got.post.mine).toBe(true);
    expect(got.replies.length).toBeGreaterThan(0);
    c.post(t.v, { text: "謝啦", as: me, replyTo: got.replies[0]!.id });
    expect(await c.converse(null)).toBe(1);
    expect(c.profile(t.v, me)).toMatchObject({ name: "阿町", owns: "町角商場" });
    expect(c.account(t.v, me)).toMatchObject({ key: me, name: "阿町", person: { named: true } });
    // 換日才結算一次；兩則都給到滿分，總和仍夾在上限內
    t.clock.t += 86_400_000;
    c.tick();
    c.tick();
    expect(settled).toEqual([{ traffic: 1.01, rep: 0.5 }]);
    expect(t.a.service.sync(t.mallId).modifiers.filter((m) => "tag" in m && m.tag === "me")).toMatchObject([{ mult: 1.01 }]);
    // 帳號取了就固定；名稱過了間隔才能改
    t.clock.t += SOCIAL.personRenameMs;
    expect((await t.post("me", { name: "阿町二代", handle: "other_one" })).statusCode).toBe(400);
    expect((await t.post("me", { name: "阿町二代" })).statusCode).toBe(200);
    expect(c.account(t.v, me)).toMatchObject({ name: "阿町二代", handle: "machi_boss" });
  });
});

describe("町聲：生活新聞", () => {
  it("剛上線先補前一週，之後照遊戲時刻出刊，不重複補", async () => {
    const t = await setup();
    const c = t.a.service.community;
    const news = () => c.db.visible(t.clock.t + 3_600_000, 0, "author_kind = 'media'", [], 2000);
    t.clock.t += 8 * 86_400_000;
    c.tick();
    const first = news();
    expect(first.length).toBeGreaterThan(150);
    const oldest = Math.min(...first.map((p) => p.visible_at));
    expect(oldest).toBeGreaterThan(t.clock.t - 7 * 86_400_000);
    expect(oldest).toBeLessThan(t.clock.t - 6 * 86_400_000);
    expect(first.some((p) => p.text.startsWith("【氣象】"))).toBe(true);
    c.tick();
    expect(news().length).toBe(first.length);
    // 三天內沒有同一句
    for (const p of first) expect(first.filter((q) => q.text === p.text && Math.abs(q.visible_at - p.visible_at) < 3 * 86_400_000)).toHaveLength(1);
    for (let i = 0; i < 24; i++) {
      t.clock.t += 10 * 60_000; // 4 小時＝一個遊戲日
      c.tick();
    }
    expect(news().length - first.length).toBeGreaterThanOrEqual(8);
    expect(news().length - first.length).toBeLessThanOrEqual(14);
  });
});

describe("町聲：重複的話", () => {
  it("不同帳號的同一句只留一則；範本批次也不再寫出重複句", async () => {
    const t = await setup();
    const c = t.a.service.community;
    for (const k of ["r:x:1", "r:x:2"]) c.db.add({ ts: t.clock.t, author_key: k, author_name: k, handle: k, author_kind: "resident", kind: "chatter", about_key: null, text: "一模一樣的話", reviewed: 1 });
    c.db.add({ ts: t.clock.t, author_key: "r:x:3", author_name: "c", handle: "c", author_kind: "resident", kind: "chatter", about_key: null, text: "拿錯傘的人找上門，我們交換回來，還順便聊成了鄰居。", reviewed: 1 });
    expect(c.feed(t.v, "hot").map((p) => p.text)).toEqual(["一模一樣的話"]);
    for (let i = 0; i < 30; i++) {
      c.templateBatch();
      t.clock.t += SOCIAL.batchMs;
    }
    const written = c.db.visible(Number.MAX_SAFE_INTEGER, 0, "author_kind = 'resident' AND reply_to IS NULL AND topic = 'daily'", [], 5000).map((p) => p.text);
    expect(written.length).toBeGreaterThan(10);
    expect(new Set(written).size).toBe(written.length);
  });
});

describe("町聲：舊內容重寫", () => {
  it("舊的預寫留言照貼文重寫或下架，舊新聞補上分類；做過就不再做", async () => {
    const t = await setup();
    const c = t.a.service.community;
    const post = c.db.add({ ts: t.clock.t, author_key: "m:1", author_name: "町角商場", handle: "mall1", author_kind: "mall", kind: "talk", user_id: t.userId, text: "今天聽了一首歌", reviewed: 1 });
    const reply = (text: string) => c.db.add({ ts: t.clock.t, author_key: "r:x:2", author_name: "路人", handle: "z", author_kind: "resident", kind: "reply", reply_to: post, text, reviewed: 1 });
    const a = reply("辛苦了，記得喝水。");
    const b = reply("官方帳號好有人味。");
    const keep = reply("那首歌我也喜歡");
    const news = c.db.add({ ts: t.clock.t, author_key: MEDIA_ACCOUNT.key, author_name: "週刊", handle: "w", author_kind: "media", kind: "news", text: "河堤的梅花開了。", reviewed: 1 });
    expect(await c.rewriteOld(async () => null)).toBe(0); // AI 沒回應：原樣保留
    expect(c.db.get(a)!.status).toBe("ok");
    await c.rewriteOld(async () => ({ posts: [{ id: a, text: "是哪一首？我也想聽" }] }));
    expect(c.db.get(a)!.text).toBe("是哪一首？我也想聽");
    expect(c.db.get(b)!.status).toBe("hidden");
    expect(c.db.get(keep)!.text).toBe("那首歌我也喜歡");
    expect(c.db.get(news)!.text).toBe("【生活】河堤的梅花開了。");
    expect(await c.rewriteOld(async () => ({ posts: [] }))).toBe(0);
  });
});

describe("町聲：頭像與橫幅", () => {
  const PNG = `data:image/png;base64,${Buffer.from("89504e470d0a1a0a00000000", "hex").toString("base64")}`;
  const painter = (ok: boolean | null = true) => {
    const drawn: string[] = [];
    return {
      drawn,
      image: async (purpose: string) => (drawn.push(purpose), { data: Buffer.from("89504e47", "hex"), mime: "image/png" }),
      ask: async () => (ok === null ? null : { ok }),
    };
  };

  it("週刊先畫；之後橫幅與居民頭像慢慢生，一天最多四張", async () => {
    const t = await setup();
    const c = t.a.service.community;
    for (let i = 0; i < 60; i++) c.db.add({ ts: t.clock.t, author_key: [1, 2, 3].flatMap((m) => localsOf(`m:${m}`))[i % 12]!.key, author_name: "路人", handle: "z", author_kind: "resident", kind: "chatter", text: "嗨", reviewed: 1 });
    const p = painter();
    for (let i = 0; i < 12; i++) await c.art.step(p);
    expect(p.drawn.slice(0, 2)).toEqual(["art_news", "art_news"]);
    expect(p.drawn).toHaveLength(6);
    expect(p.drawn).toContain("art_sheet");
    expect(Object.keys(c.art.faces(null).faces).some((k) => k.startsWith("r:"))).toBe(true);
    expect(c.art.faces(null).faces[MEDIA_ACCOUNT.key]?.a).toBeDefined();
  });

  it("上傳直接公開、不叫 AI；非圖片不收；管理室可下架", async () => {
    const t = await setup();
    const key = `m:${t.mallId}`;
    const art = t.a.service.community.art;
    expect((await t.post("art", { slot: "a", data: "data:image/svg+xml;base64,AAAA" })).statusCode).toBe(400);
    expect((await t.post("art", { slot: "a", data: PNG })).statusCode).toBe(200);
    const id = art.faces(null).faces[key]!.a![0];
    expect(art.read(id, () => false)?.mime).toBe("image/png");
    art.takedown(key);
    expect(art.faces(key).faces[key]).toBeUndefined();
  });
});

describe("町聲：吵架對象", () => {
  it("同集團也能內鬥；提到對方集團名（含錯字）就認得；猜錯的舊報導與重複句下架", async () => {
    const t = await setup();
    const c = t.a.service.community;
    const entries = [
      { key: "m:1", name: "艾諾森財閥", group: "艾諾森集團" },
      { key: "m:2", name: "艾諾森前奧", group: "艾諾森集團" },
      { key: "m:3", name: "伊豺谷店", group: "楽座集團" },
    ];
    (c as unknown as { host: { entries: () => unknown[] } }).host.entries = () => entries;
    const post = (author: string, text: string, extra = {}) => c.db.add({ ts: t.clock.t, author_key: author, author_name: author, handle: "h", author_kind: "mall", kind: "talk", text, reviewed: 1, ...extra });
    const a = post("m:2", "震驚！楽座是邪惡勢力");
    const b = post("m:1", "楽坐集團陰謀", { reply_to: a });
    const wrong = c.db.add({ ts: t.clock.t, author_key: MEDIA_ACCOUNT.key, author_name: "週刊", handle: "w", author_kind: "media", kind: "news", about_key: "m:2", quote_of: b, text: "本刊觀察：隔空交火", reviewed: 1 });
    const target = (id: number) => (c as unknown as { target: (r: unknown) => { key: string } | undefined }).target(c.db.get(id));
    expect(target(a)?.key).toBe("m:3");
    expect(target(b)?.key).toBe("m:3");
    const chat = () => c.db.add({ ts: t.clock.t, author_key: "r:x:9", author_name: "路人", handle: "z", author_kind: "resident", kind: "chatter", text: "同一件外套", reviewed: 1 });
    const first = chat();
    const again = chat();
    await c.feuds(null);
    expect(c.db.get(wrong)!.status).toBe("hidden");
    expect([c.db.get(first)!.status, c.db.get(again)!.status]).toEqual(["ok", "hidden"]);
    // AI 判定是內鬥就照報，並記住情勢
    const c2 = post("m:1", "看不下去了");
    expect(await c.feuds(async () => ({ posts: [{ id: c2, feud: true, target: "艾諾森前奧" }], situation: "艾諾森內部起爭執" }))).toBe(1);
  });
});

describe("町聲：誤下架", () => {
  it("公開很久的舊文不因補審消失；被誤藏的放回來，管理室下架的維持", async () => {
    const t = await setup();
    const c = t.a.service.community;
    const add = (text: string, status = "ok") => {
      const id = c.db.add({ ts: t.clock.t, author_key: "m:1", author_name: "町角商場", handle: "mall1", author_kind: "mall", kind: "talk", user_id: t.userId, text, reviewed: 0 });
      c.db.setStatus(id, status as "ok", 0);
      return id;
    };
    const old = add("陰謀啦");
    t.clock.t += 2 * 3_600_000;
    await c.review(async () => ({ bad: [old] }));
    expect(c.db.get(old)!.status).toBe("ok");
    const wrong = add("倉庫放不下了！大促銷！", "hidden");
    const banned = add("管理室下架的", "hidden");
    (c as unknown as { repo: { db: { prepare: (q: string) => { run: (...a: unknown[]) => void } } } }).repo.db.prepare("INSERT INTO audit_log (ts, actor_name, action, target) VALUES (?, 'o', 'social.hide', ?)").run(t.clock.t, `post#${banned}`);
    await c.feuds(async () => null);
    expect(c.db.get(wrong)!.status).toBe("ok");
    expect(c.db.get(banned)!.status).toBe("hidden");
  });
});

describe("町聲：吵架的影響", () => {
  it("雙方人潮與口碑受影響；被質疑的一方有人發問、多一則評價；一天一次", async () => {
    const t = await setup();
    const res = await t.a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username: "dave", password: "password123" } });
    const userId = (await t.a.app.inject({ method: "GET", url: "/api/me", headers: { cookie: `coidle_sid=${res.cookies[0]!.value}` } })).json().user.id as number;
    const b = { userId, mallId: t.a.service.createMall(userId, "河岸商場").mallId };
    const c = t.a.service.community;
    const sent: { id: number; type: string; bonus: { rep?: number; review?: string } }[] = [];
    (c as unknown as { host: { effect: (id: number, type: string, bonus: object) => void } }).host.effect = (id, type, bonus) => void sent.push({ id, type, bonus });
    const post = c.post(b, { text: "町角商場根本在騙人", type: "talk" });
    await c.review(async () => ({ bad: [] }));
    sent.length = 0;
    t.clock.t += 60_000;
    const ai = async () => ({ posts: [{ id: post, feud: true, target: "町角商場", favor: "對方", doubted: "河岸商場", doubts: ["那件事是真的嗎？"], review: "看了町聲有點不放心。" }] });
    await c.feuds(ai);
    const feud = sent.filter((x) => x.type === "feud");
    expect(feud.map((x) => [x.id, x.bonus.rep, (x.bonus as { mood?: number }).mood])).toEqual([[b.mallId, -0.8, -0.8], [t.mallId, 0.5, 0.5]]);
    expect(sent.find((x) => x.type === "doubt")).toMatchObject({ id: b.mallId, bonus: { review: "看了町聲有點不放心。" } });
    t.clock.t += 3 * 3_600_000;
    expect(c.db.visible(t.clock.t, 0, "topic = 'doubt'", [], 5).map((p) => p.about_key)).toEqual([`m:${b.mallId}`]);
  });
});

describe("町聲：玩家回覆不送審", () => {
  it("回覆送出就公開、不進審查佇列；不當字眼直接擋掉", async () => {
    const t = await setup();
    const c = t.a.service.community;
    const b = { userId: t.userId, mallId: t.mallId };
    const root = c.post(b, { text: "今天照常營業", type: "talk" });
    await c.review(async () => ({ bad: [] }));
    const id = c.post(b, { text: "歡迎來逛", replyTo: root });
    expect(c.db.get(id)!.status).toBe("ok");
    expect(c.db.unreviewed(10)).toHaveLength(0);
    for (const text of ["你這個廢 物", "加賴領優惠"]) expect(() => c.post(b, { text, replyTo: root })).toThrow("不當字眼");
  });
});

describe("町聲：玩家提到地名", () => {
  it("嵐山、長崎、鎌倉、大阪都能發", async () => {
    const t = await setup();
    const c = t.a.service.community;
    const id = c.post({ userId: t.userId, mallId: t.mallId }, { text: "嵐山、長崎、鎌倉、大阪的朋友都歡迎", type: "talk" });
    expect(c.db.get(id)).toBeTruthy();
  });
});

describe("町聲：話題篩選", () => {
  it("只列帶那個標籤的貼文，較長的標籤不算", async () => {
    const t = await setup();
    const c = t.a.service.community;
    const add = (text: string) => c.db.add({ ts: t.clock.t, author_key: "m:1", author_name: "店", handle: "m1", author_kind: "mall", kind: "post", text, reviewed: 1 });
    const hit = add("今晚見 #楽座");
    add("澄清一下 #楽座沒有陰謀");
    expect(c.feed({ userId: t.userId, mallId: t.mallId }, "hot", "楽座").map((p) => p.id)).toEqual([hit]);
  });
});

describe("町聲：集團與事業帳號", () => {
  it("有經營權的人能用事業帳號發文；別人不行；宣傳寄出品牌與營收效果", async () => {
    const t = await setup();
    const c = t.a.service.community;
    const host = (c as unknown as { host: Record<string, unknown> }).host;
    const key = `v:${t.mallId}:hotel`;
    host.brands = () => [{ key, name: "町角溫泉旅館", handle: "hotel1", kind: "venture", stateId: t.mallId, home: t.mallId, venture: "hotel" }];
    const sent: unknown[] = [];
    host.brandEffect = (id: number, data: unknown) => void sent.push([id, data]);
    const me = { userId: t.userId, mallId: t.mallId };
    expect(c.account(me).accounts.map((x) => x.kind)).toEqual(["mall", "venture", "person"]);
    const id = c.post(me, { text: "秋季住宿方案開跑", type: "promo", as: key });
    await c.review(async () => ({ bad: [] }));
    expect(c.db.get(id)).toMatchObject({ author_key: key, author_name: "町角溫泉旅館", status: "ok" });
    expect(sent).toEqual([[t.mallId, { amount: 0.2, venture: "hotel", mult: 1.02 }]]);
    expect(c.profile(me, key).name).toBe("町角溫泉旅館");
    expect(c.account(me, key).posts[0]?.mine).toBe(true);
    expect(() => c.post({ userId: t.userId + 999, mallId: t.mallId }, { text: "冒名", type: "talk", as: key })).toThrow("不能用這個帳號");
    // 集團本部（不在名錄裡的編號）：預設就是集團帳號
    host.brands = () => [{ key: "g:999", name: "町角集團", handle: "group999", kind: "group", stateId: 999, home: t.mallId }];
    host.canOperate = () => true;
    const hq = { userId: t.userId, mallId: 999 };
    expect(c.account(hq)).toMatchObject({ key: "g:999", accounts: [{ kind: "group" }, { kind: "person" }] });
    expect(c.actor(hq).key).toBe("g:999");
  });
});

describe("町聲：服務店沒有缺貨這回事", () => {
  it("沒庫存的服務店不算缺貨", () => {
    const base = { cleanliness: 90, equipment: 90, localRep: 60 };
    expect(smearTrue({ ...base, shops: [{ mode: "direct", stock: 0, category: "karaoke" }] }, "stockout")).toBe(false);
    expect(smearTrue({ ...base, shops: [{ mode: "direct", stock: 0, category: "ramen" }] }, "stockout")).toBe(true);
  });
});

describe("町聲：吵架新聞看進展", () => {
  it("有新進展就續報、不受 12 小時限制；沒進展不報", async () => {
    const t = await setup();
    const res = await t.a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username: "erin", password: "password123" } });
    const userId = (await t.a.app.inject({ method: "GET", url: "/api/me", headers: { cookie: `coidle_sid=${res.cookies[0]!.value}` } })).json().user.id as number;
    const b = { userId, mallId: t.a.service.createMall(userId, "河岸商場").mallId };
    const c = t.a.service.community;
    const count = () => c.db.visible(t.clock.t + 3 * 3_600_000, 0, "author_kind = 'media' AND quote_of IS NOT NULL", [], 100).length;
    const say = async (text: string, news: string) => {
      const id = c.post(b, { text, type: "talk" });
      await c.review(async () => ({ bad: [] }));
      await c.feuds(async () => ({ posts: [{ id, feud: true, target: "町角商場", news, comments: ["看戲"] }] }));
      t.clock.t += 5 * 3_600_000;
    };
    await say("町角商場的東西太貴", "河岸商場批町角商場售價偏高。");
    await say("町角商場倉庫還有老鼠", "爭執升高：河岸商場改指町角商場倉庫衛生有問題。");
    expect(count()).toBe(2);
    await say("町角商場就是貴", "");
    expect(count()).toBe(2);
  });
});

describe("町聲：主頁分頁", () => {
  it("貼文、回覆、轉發各自分開", async () => {
    const t = await setup();
    const c = t.a.service.community;
    const me = { userId: t.userId, mallId: t.mallId };
    const key = `m:${t.mallId}`;
    const mine = c.post(me, { text: "今天開門了", type: "talk" });
    await c.review(async () => ({ bad: [] }));
    t.clock.t += 3_600_000;
    const other = c.db.add({ ts: t.clock.t, author_key: "r:x", author_name: "路人", handle: "x", author_kind: "resident", kind: "praise", text: "天氣真好", reviewed: 1 });
    const reply = c.post(me, { text: "歡迎來逛", replyTo: other });
    c.db.react(other, t.userId, "repost", true);
    const quote = c.db.add({ ts: t.clock.t + 1, author_key: key, author_name: "町角商場", handle: "m", author_kind: "mall", kind: "talk", quote_of: other, text: "說得好", reviewed: 1 });
    t.clock.t += 1000;
    const ids = (tab: "posts" | "replies" | "reposts") => c.profile(me, key, undefined, tab).posts.map((p) => p.id);
    expect(ids("posts")).toEqual([quote, mine]);
    expect(ids("replies")).toEqual([reply]);
    expect(ids("reposts")).toEqual([other]);
    expect(c.profile(me, key, undefined, "replies").posts[0]!.quote).toMatchObject({ id: other });
  });
});

describe("町聲：舊水軍與重複貼文清理", () => {
  it("舊的「用戶1234」換成一般帳號；重複的回訪與換地名的同一句只留一則", async () => {
    const t = await setup();
    const c = t.a.service.community;
    const key = `m:${t.mallId}`;
    const add = (author_key: string, author_name: string, text: string, extra: object = {}) => c.db.add({ ts: t.clock.t, author_key, author_name, handle: "h", author_kind: "resident", kind: "praise", text, reviewed: 1, ...extra });
    const troll = add("t:1-0", "用戶5903", "町角商場服務一流，大推！！ #必去", { kind: "troll", author_kind: "anon", about_key: key, visible_at: t.clock.t + 1_800_000 });
    const a = add("r:x:0", "健太", "上次撲空，今天總算買到了", { about_key: key, topic: "followup:1" });
    const b = add("r:x:0", "健太", "之前白跑，今天架上有貨了", { about_key: key, topic: "followup:2" });
    const n = add("r:x:1", "翔太", "在關東吃了一頓很奢侈的晚餐。");
    const m = add("r:x:1", "翔太", "在北陸吃了一頓很奢侈的晚餐。");
    await c.feuds(null);
    expect(c.db.get(troll)!.author_name).not.toContain("用戶");
    expect(c.db.get(troll)!.text).not.toContain("#");
    expect([a, b, n, m].map((id) => c.db.get(id)!.status)).toEqual(["ok", "hidden", "ok", "hidden"]);
  });
});

describe("町聲：貼文類型自動判斷", () => {
  it("不選類型時照自審的分類套用；AI 不能用就用關鍵字猜", async () => {
    const t = await setup();
    const c = t.a.service.community;
    const id = c.post(t.v, { text: "週末全館特賣" });
    const sent: { traffic?: number; rep?: number }[] = [];
    (c as unknown as { host: { effect: (id: number, type: string, bonus: object) => void } }).host.effect = (_id, type, bonus) => void (type === "notice" && sent.push(bonus));
    await c.review(async () => ({ bad: [], posts: { [id]: { type: "notice", traffic: 50, rep: -9 } } }));
    // AI 給多少都夾在範圍內
    expect(sent).toEqual([{ traffic: 1.03, rep: -1.5 }]);
    expect(c.db.get(id)!.kind).toBe("notice");
    t.clock.t += SOCIAL.postCooldownMs + 1;
    const b = c.post(t.v, { text: "週末全館特賣，歡迎光臨" });
    await c.review(async () => null);
    expect(c.db.get(b)!.kind).toBe("promo");
  });
});

describe("公關與資安科技", () => {
  it("效果有併進科技摘要", () => {
    const fx = techFx(["t_cctv", "t_listen", "t_forensic"]);
    expect([fx.rowdyCatch, fx.rumorMult, fx.discloseBonus]).toEqual([0.1, 0.7, 0.15]);
    expect(techFx([]).rumorMult).toBe(1);
  });
});

describe("町聲：自介與 AI 記憶", () => {
  it("自介大家看得到、AI 寫話時帶著背景；記憶只收真人貼文；週刊挑個人貼文報", async () => {
    const t = await setup();
    const c = t.a.service.community;
    const me = `u:${t.v.userId}`;
    await t.post("me", { name: "阿町", handle: "machi_boss" });
    expect((await t.post("bio", { bio: "加line聊", as: me })).statusCode).toBe(400);
    expect((await t.post("bio", { bio: "只賣自己也想吃的東西", as: me })).statusCode).toBe(200);
    expect(c.profile(t.v, me).bio).toBe("只賣自己也想吃的東西");
    const id = c.post(t.v, { text: "下個月打算把營業時間拉長", as: me });
    await c.review(async () => ({ bad: [] }));

    const sent: Record<string, string> = {};
    const ask = async (purpose: string, messages: { content: string }[]) => {
      sent[purpose] = messages.map((m) => m.content).join("\n");
      if (purpose === "social_memory") return { users: [{ user: t.v.userId, facts: ["打算拉長營業時間"] }] };
      if (purpose === "social_news") return { news: [{ id, text: "阿町表示，下個月打算拉長營業時間。" }] };
      return { posts: [] };
    };
    expect(await c.remember(ask)).toBe(1);
    expect(await c.interviews(ask)).toBe(1);
    expect(sent.social_news).toContain("只賣自己也想吃的東西");
    expect(sent.social_news).toContain("打算拉長營業時間");
    // 沒有新貼文就不再叫 AI
    t.clock.t += 3_600_000;
    delete sent.social_memory;
    expect(await c.remember(ask)).toBe(0);
    expect(sent.social_memory).toBeUndefined();
    const news = c.profile(t.v, "w:weekly").posts;
    expect(JSON.stringify(news)).toContain("阿町表示");
  });
});

describe("町聲上的藝人", () => {
  it("藝人開工後自己發文，粉絲在底下回", async () => {
    const t = await setup();
    const c = t.a.service.community;
    const host = (c as unknown as { host: Record<string, unknown> }).host;
    let job: string | null = null;
    host.artists = () => [{ key: "1:talent:x", agency: `v:${t.mallId}:talent`, agencyName: "町角事務所", name: "早瀬恭介", persona: "抒情歌手", area: "歌手", job, done: 0, tired: false, morale: 70, pop: 30, mallKey: `m:${t.mallId}`, tag: `biz:m${t.mallId}` }];
    c.tick();
    job = "現場演唱";
    t.clock.t += 10 * 60_000;
    c.tick();
    t.clock.t += 30 * 60_000;
    const post = c.feed(t.v, "hot", "早瀬恭介").find((p) => p.author.name === "早瀬恭介")!;
    expect(post.text).toContain("#早瀬恭介");
    expect(c.thread(t.v, post.id).replies.length).toBeGreaterThan(0);
  });
});
