import { blockAt, residentByKey, timeInfo } from "@coidle/shared";
import { afterEach, describe, expect, it } from "vitest";
import { TICKS_PER_DAY, WORLD_EPOCH_MS } from "@coidle/shared";
import { buildApp } from "./app";
import { LEVY_DATES, LEVY_TARGETS } from "./special/levy";
import { calm } from "./testutil";

// 特案：追徵開辦規費的時程、帳單、凍結與強制清算。

const opened: ReturnType<typeof buildApp>[] = [];
const saved = [...LEVY_TARGETS];
const dates = { ...LEVY_DATES };
afterEach(async () => {
  LEVY_TARGETS.splice(0, LEVY_TARGETS.length, ...saved);
  Object.assign(LEVY_DATES, dates);
  while (opened.length) await opened.pop()!.app.close();
});

describe("founding fee levy", () => {
  it("posts, bills, freezes payouts and liquidates a mall that cannot pay", async () => {
    const clock = { t: WORLD_EPOCH_MS + 86_400_000 };
    const a = buildApp({ config: { dbPath: ":memory:" }, now: () => clock.t });
    opened.push(a);
    const res = await a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username: "debtor", password: "password123", displayName: "debtor" } });
    const cookie = `coidle_sid=${res.cookies.find((x) => x.name === "coidle_sid")!.value}`;
    const uid = (await a.app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).json().user.id as number;
    const { mallId } = a.service.createMall(uid, "欠費店");
    calm(a.service, mallId);
    const other = a.service.createMall(uid, "路過店").mallId;
    calm(a.service, other);
    const start = a.service.serverTick();
    LEVY_TARGETS.splice(0, LEVY_TARGETS.length, { mallId, owner: "debtor", amount: 500_000_000 }, { mallId: other, owner: "debtor", amount: 1 });
    const bystander = a.service.createMall(uid, "無關店").mallId;
    calm(a.service, bystander);
    Object.assign(LEVY_DATES, { news: start + TICKS_PER_DAY, due: start + 10 * TICKS_PER_DAY });
    const news = () => (a.service.community.db as unknown as { db: { prepare(q: string): { all(): { text: string }[] } } }).db.prepare("SELECT text FROM social_posts WHERE kind = 'news'").all().map((x) => x.text);
    const run = (ms: number) => {
      clock.t += ms;
      a.service.tickAll();
    };
    run(1000);
    expect(news().some((t) => t.startsWith("【風聲】"))).toBe(true);
    const replies = () => (a.service.community.db as unknown as { db: { prepare(q: string): { get(): { n: number } } } }).db.prepare("SELECT COUNT(*) AS n FROM social_posts WHERE kind = 'reply'").get().n;
    const first = replies();
    expect(first).toBeGreaterThanOrEqual(3);
    run(1000);
    expect(replies()).toBe(first);
    for (const r of (a.service.community.db as unknown as { db: { prepare(q: string): { all(): { key: string; at: number }[] } } }).db.prepare("SELECT author_key AS key, visible_at AS at FROM social_posts WHERE id IN (WITH RECURSIVE t(id) AS (SELECT id FROM social_posts WHERE kind = 'news' AND text LIKE '【風聲】%' UNION SELECT c.id FROM social_posts c JOIN t ON c.reply_to = t.id) SELECT id FROM t) AND kind = 'reply'").all()) {
      const t = timeInfo(a.service.repo.serverTick(r.at));
      expect(blockAt(residentByKey(r.key)!, t.day, t.hour)).not.toBeNull();
    }
    expect(() => a.service.leaveMall(mallId, uid)).toThrow(/追徵/);
    expect(() => a.service.deleteAccount(uid)).toThrow(/追徵/);
    expect(a.service.sync(mallId).tax.bills.some((b) => b.kind === "founding_levy")).toBe(false);
    run(4 * 3_600_000 + 60_000); // 一個遊戲日
    expect(news().some((t) => t.startsWith("【獨家】"))).toBe(true);
    run(3 * 60_000);
    expect(a.service.sync(mallId).tax.bills.find((b) => b.kind === "founding_levy")?.amount).toBe(500_000_000);
    expect(() => a.service.buybackShares(mallId, uid, 1)).toThrow(/追徵/);
    a.service.dissolveMall(bystander);
    a.service.dissolveMall(other);
    run(1000);
    expect(news().some((t) => t.startsWith("【追蹤】追徵期間傳出商場歇業") && t.includes("「路過店」") && !t.includes("無關店"))).toBe(true);
    for (let i = 0; i < 14; i++) run(4 * 3_600_000);
    expect(news().some((t) => t.includes("「欠費店」共 1 座"))).toBe(true);
    for (const head of ["【追蹤】規費追徵函", "【追蹤】追徵繳納期限", "【快訊】追徵期限屆滿　1 座"]) expect(news().some((t) => t.startsWith(head))).toBe(true);
    const s = a.service.sync(mallId);
    expect(s.tax.bills.some((b) => b.kind === "founding_levy")).toBe(false);
    expect(s.insolvency?.stage === "bankrupt" || s.insolvency?.stage === "closed" || (s.generation ?? 1) > 1).toBe(true);
  });
});
