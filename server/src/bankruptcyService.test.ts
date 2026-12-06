import { afterEach, describe, expect, it } from "vitest";
import { BANKRUPTCY, INITIAL_SHARES, WORLD_EPOCH_MS, type MallState } from "@coidle/shared";
import { buildApp } from "./app";
import { calm } from "./testutil";

// 破產的伺服器層：否認權追回股利、破產期間凍結股權動作、終結時股份作廢與使用者紀錄、重開出資與重發股份、再起金一次。

const HOUR = 3_600_000;
const GAME_DAY = 4 * HOUR;
const clock = { t: WORLD_EPOCH_MS + 24 * HOUR };
const opened: ReturnType<typeof buildApp>[] = [];
afterEach(async () => {
  while (opened.length) await opened.pop()!.app.close();
});
function make() {
  clock.t = WORLD_EPOCH_MS + 24 * HOUR;
  const b = buildApp({ config: { dbPath: ":memory:" }, now: () => clock.t });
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
const post = (a: App, cookie: string, url: string, payload: unknown = {}) => a.app.inject({ method: "POST", url, headers: { cookie }, payload: payload as object });
const cmd = (a: App, cookie: string, mall: number, command: unknown) => post(a, cookie, `/api/malls/${mall}/commands`, { command });

async function setup() {
  const a = make();
  const alice = await reg(a, "alice");
  const bob = await reg(a, "bob");
  const A = a.service.createMall(alice.id, "甲商場");
  calm(a.service, A.mallId);
  a.service.joinMall(A.inviteCode, bob.id, "ops", 8);
  a.repo.setShares(A.mallId, bob.id, 100);
  const cache = (a.service as unknown as { cache: Map<number, MallState> }).cache;
  const s0 = structuredClone(a.service.sync(A.mallId));
  s0.funds = 20_000_000;
  cache.set(A.mallId, s0);
  clock.t += 3 * GAME_DAY;
  a.service.sync(A.mallId);
  return { a, alice, bob, mall: A.mallId, cache };
}

/** 把商場弄成資不抵債＋支付不能（跟模擬測試一樣的設定） */
function breakIt(a: App, cache: Map<number, MallState>, mall: number) {
  const s = structuredClone(a.service.sync(mall));
  const base = { principal: 30_000_000, outstanding: 30_000_000, dailyRate: 0.002, startTick: s.tick, dueTick: s.tick + 30 * 288, termDays: 30, installment: 1_000_000, missedDays: 6, interestPaid: 0 };
  s.finance = { loans: [{ id: "L1", product: "working", lender: "tokiwa_fin", ...base }], history: [], score: 40, clearedAt: {}, insurance: 0, claims: {}, restructure: { since: s.tick, reason: "overdue", forcedShops: [], nextRoundTick: s.tick + 3 * 288 }, totalInterest: 0, totalClaimed: 0, nextId: 2 };
  s.funds = -5_000_000;
  cache.set(mall, s);
}

describe("破產的伺服器層", () => {
  it("否認權追回股利、破產期間股權動作凍結、終結時股份作廢並留下使用者紀錄", async () => {
    const { a, alice, bob, mall, cache } = await setup();
    // 破產前發股利（之後會被追回）
    a.service.declareDividend(mall, alice.id, 1_000_000);
    const aliceCash = a.repo.walletOf(alice.id);
    const bobCash = a.repo.walletOf(bob.id);
    expect(aliceCash).toBeGreaterThan(0);
    breakIt(a, cache, mall);
    const r = await cmd(a, alice.cookie, mall, { type: "fileBankruptcy" });
    expect(r.statusCode).toBe(200);
    a.service.tickAll();
    const ins = a.service.sync(mall).insolvency!;
    expect(ins.stage).toBe("bankrupt");
    expect(ins.clawDone).toBe(true);
    // 股利淨額被追回（錢包 → 財團）；總額守恆：追回的錢全部進了商場現金
    const clawed = ins.clawed ?? 0;
    expect(clawed).toBeGreaterThan(0);
    expect(a.repo.walletOf(alice.id) + a.repo.walletOf(bob.id) + clawed).toBe(aliceCash + bobCash);
    // 破產期間：股利與撤資被擋
    expect(() => a.service.declareDividend(mall, alice.id, 1_000_000)).toThrow(/破產程序進行中/);
    expect(() => a.service.buybackShares(mall, bob.id, 10)).toThrow(/破產程序進行中/);
    // 走到終結
    clock.t += 20 * GAME_DAY;
    a.service.tickAll();
    a.service.tickAll();
    const done = a.service.sync(mall).insolvency!;
    expect(done.stage).toBe("closed");
    expect(done.voided).toBe(true);
    expect(a.repo.userBankruptcy(alice.id).count).toBe(1);
    // 股份作廢：只剩創辦人名下的占位股份，bob 的股份沒了
    expect(a.repo.sharesOf(mall, bob.id)).toBe(0);
    expect(a.repo.sharesOf(mall, alice.id)).toBe(INITIAL_SHARES);
  });

  it("重開：出資託管與退回、冷卻、合計下限、重發股份、第 2 期、再起金只能用一次", async () => {
    const { a, alice, bob, mall, cache } = await setup();
    breakIt(a, cache, mall);
    await cmd(a, alice.cookie, mall, { type: "fileBankruptcy" });
    a.service.tickAll();
    clock.t += 13 * GAME_DAY;
    a.service.tickAll();
    a.service.tickAll();
    expect(a.service.sync(mall).insolvency?.stage).toBe("closed");
    const R = BANKRUPTCY.reopen;
    a.repo.addCash(alice.id, 5_000_000);
    const before = a.repo.walletOf(alice.id);
    // 出資：錢包託管
    a.service.bankruptcy.pledge(mall, alice.id, 1_500_000, false);
    expect(a.repo.walletOf(alice.id)).toBe(before - 1_500_000);
    a.service.bankruptcy.pledge(mall, alice.id, 2_000_000, false); // 改金額：先退舊的再扣新的
    expect(a.repo.walletOf(alice.id)).toBe(before - 2_000_000);
    expect(() => a.service.bankruptcy.pledge(mall, alice.id, 100, false)).toThrow(/每人出資/);
    // 冷卻還沒過
    expect(() => a.service.bankruptcy.reopen(mall, alice.id)).toThrow(/冷卻|還要/);
    a.service.bankruptcy.unpledge(mall, alice.id);
    expect(a.repo.walletOf(alice.id)).toBe(before);
    a.service.bankruptcy.pledge(mall, alice.id, R.perMax, false);
    a.service.bankruptcy.pledge(mall, bob.id, 0, true); // bob 用再起金（金額固定）
    expect(a.repo.reliefUsed(bob.id)).toBe(false); // 重開時才算用掉
    clock.t += 30 * GAME_DAY; // 冷卻 6 遊戲日已過
    a.service.sync(mall);
    const v = a.service.bankruptcy.reopen(mall, alice.id);
    expect(v.stage).toBe("none");
    const s = a.service.sync(mall);
    expect(s.generation).toBe(2);
    expect(s.insolvency).toBeUndefined();
    expect(s.funds).toBeGreaterThanOrEqual(R.perMax + R.relief);
    expect(s.shops.length).toBe(0);
    // 股份按出資比例：alice 2,000,000、bob 1,000,000
    expect(a.repo.sharesOf(mall, alice.id) + a.repo.sharesOf(mall, bob.id)).toBe(INITIAL_SHARES);
    expect(a.repo.sharesOf(mall, alice.id)).toBeGreaterThan(a.repo.sharesOf(mall, bob.id));
    expect(a.repo.reliefUsed(bob.id)).toBe(true);
    expect(a.repo.mallById(mall)!.name).toMatch(/第2期/);
    // 錢包守恆：alice 只少了出資（再起金是系統給的，不動錢包）
    expect(a.repo.walletOf(alice.id)).toBe(before - R.perMax);
  });
});
