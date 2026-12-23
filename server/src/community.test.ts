import { describe, expect, it } from "vitest";
import { SOCIAL, UNDERCURRENT, WORLD_EPOCH_MS } from "@coidle/shared";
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

describe("町聲", () => {
  it("官方帳號 4 小時發一則；AI 不能用時直接公開；效果走信件", async () => {
    const t = await setup();
    const rep = t.a.service.sync(t.mallId).localRep;
    expect((await t.post("posts", { text: "不好意思讓大家久等了 #道歉", type: "apology" })).statusCode).toBe(200);
    expect((await t.post("posts", { text: "再發一則", type: "talk" })).json().error).toContain("每 4 小時");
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
    const n = await c.aiBatch(async (purpose) => (purpose === "social_batch" ? { posts: [0, 1, 2, 3].map((i) => ({ i, text: i === 0 ? "去麥當勞吧" : `今天天氣真好第${i}次` })) } : { bad: [] }));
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
    t.clock.t += 3_600_000;
    const posts = c.notices(t.v);
    expect(posts.filter((p) => p.kind === "troll").every((p) => p.author.isNew)).toBe(true);
    expect(posts.filter((p) => p.kind === "troll").length).toBeGreaterThanOrEqual(6);
    expect(posts.some((p) => p.author.kind === "media" && p.quote)).toBe(true);
    expect(c.trends(t.v).map((x) => x.tag)).toContain("避雷");
  });
});
