import { afterEach, describe, expect, it } from "vitest";
import { INITIAL_FUNDS, NEW_MALL, WORLD_EPOCH_MS, type MallState } from "@coidle/shared";
import { buildApp } from "./app";
import { calm } from "./testutil";

// 新商場（未達 Lv3）的限制：防止用免費商場刷給主帳號。

const opened: ReturnType<typeof buildApp>[] = [];
afterEach(async () => {
  while (opened.length) await opened.pop()!.app.close();
});
function make() {
  const b = buildApp({ config: { dbPath: ":memory:" }, now: () => WORLD_EPOCH_MS + 86_400_000 });
  opened.push(b);
  return b;
}
type App = ReturnType<typeof make>;
async function reg(a: App, username: string) {
  const res = await a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username, password: "password123", displayName: username } });
  const cookie = `coidle_sid=${res.cookies.find((x) => x.name === "coidle_sid")!.value}`;
  const me = (await a.app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).json();
  return { cookie, id: me.user.id as number };
}
const setLevel = (a: App, mallId: number, level: number) => {
  const cache = (a.service as unknown as { cache: Map<number, MallState> }).cache;
  cache.set(mallId, { ...structuredClone(a.service.sync(mallId)), level });
};
/** main 有自己的商場；alt 開一座新的免費商場 */
async function world(a: App) {
  const main = await reg(a, "main");
  const alt = await reg(a, "alt");
  const own = a.service.createMall(main.id, "主商場").mallId;
  const free = a.service.createMall(alt.id, "小號商場");
  calm(a.service, own, free.mallId);
  return { main, alt, own, id: free.mallId, code: free.inviteCode };
}
const join = (a: App, cookie: string, code: string, invest?: boolean) => a.app.inject({ method: "POST", url: "/api/malls/join", headers: { cookie }, payload: { code, invest } });

describe("new mall limits", () => {
  it("makes someone who already has a mall pay to join, after confirming", async () => {
    const a = make();
    const w = await world(a);
    expect((await join(a, w.main.cookie, w.code, true)).statusCode).toBe(402);
    a.repo.addCash(w.main.id, INITIAL_FUNDS + 100);
    expect((await join(a, w.main.cookie, w.code)).statusCode).toBe(428);
    expect(a.repo.member(w.id, w.main.id)).toBeUndefined();
    expect((await join(a, w.main.cookie, w.code, true)).statusCode).toBe(200);
    expect(a.repo.sharesOf(w.id, w.main.id)).toBeGreaterThan(0);
    expect(a.repo.walletOf(w.main.id)).toBeLessThan(INITIAL_FUNDS);
  });

  it("lets a player without a mall join with the one-time grant", async () => {
    const a = make();
    const w = await world(a);
    const friend = await reg(a, "friend");
    expect((await join(a, friend.cookie, w.code)).statusCode).toBe(200);
  });

  it("asks nothing once the mall reaches the level", async () => {
    const a = make();
    const w = await world(a);
    setLevel(a, w.id, NEW_MALL.untilLevel);
    expect((await join(a, w.main.cookie, w.code)).statusCode).toBe(200);
  });

  it("blocks free share transfers and handing over the founder title", async () => {
    const a = make();
    const w = await world(a);
    a.repo.addCash(w.main.id, INITIAL_FUNDS);
    await join(a, w.main.cookie, w.code, true);
    expect(() => a.service.transferShares(w.id, w.alt.id, w.main.id, 100)).toThrow(/無償轉讓/);
    expect(() => a.service.transferOwner(w.id, w.alt.id, w.main.id)).toThrow(/轉讓創辦人/);
  });

  it("dissolves the mall when its founder deletes the account, refunding what others paid", async () => {
    const a = make();
    const w = await world(a);
    a.repo.addCash(w.main.id, INITIAL_FUNDS);
    await join(a, w.main.cookie, w.code, true);
    const paid = INITIAL_FUNDS - a.repo.walletOf(w.main.id);
    a.service.deleteAccount(w.alt.id);
    expect(a.repo.mallById(w.id)).toBeUndefined();
    const wallet = a.repo.walletOf(w.main.id);
    expect(wallet).toBeGreaterThan(INITIAL_FUNDS - paid);
    expect(wallet).toBeLessThanOrEqual(INITIAL_FUNDS);
  });

  it("takes back the starting grant when a member deletes the account, at any level", async () => {
    const a = make();
    const w = await world(a);
    setLevel(a, w.own, 5);
    const sock = await reg(a, "sock");
    await join(a, sock.cookie, a.repo.mallById(w.own)!.invite_code);
    const before = a.service.sync(w.own).funds;
    const granted = a.service.sync(w.own).grants![sock.id]!;
    a.service.deleteAccount(sock.id);
    expect(a.service.sync(w.own).funds).toBe(before - granted);
    expect(a.repo.sharesOf(w.own, w.main.id)).toBe(a.repo.totalSharesOf(w.own));
  });
});
