import { afterEach, describe, expect, it } from "vitest";
import { DORMANT_DAYS, ESCROW_EXPIRE_DAYS, GROUP_HOLDING, HOLDING, STARTER_QUESTS, WORLD_EPOCH_MS, type MallState } from "@coidle/shared";
import { buildApp } from "./app";
import { calm } from "./testutil";
import { NEW_MALL as newMallRules } from "@coidle/shared";

newMallRules.untilLevel = 0; // 這個檔案測的是一般股權規則；新商場限制見 newMall.test.ts

// 長期未上線股東的股利託管（docs/group-inactive-holders.md 第一期）。錢不能憑空增加或消失：
// 公司付出 gross ＝ 活躍者稅後＋稅（離開遊戲）＋託管；領取＝託管 − 稅；逾期＝整筆退回公司。

const DAY = 86_400_000;
const clock = { t: WORLD_EPOCH_MS + 400 * DAY };
const opened: ReturnType<typeof buildApp>[] = [];
afterEach(async () => {
  GROUP_HOLDING.enabled = false;
  while (opened.length) await opened.pop()!.app.close();
});
function make() {
  clock.t = WORLD_EPOCH_MS + 400 * DAY;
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
function setMall(a: App, id: number, patch: Partial<MallState>) {
  const cache = (a.service as unknown as { cache: Map<number, MallState> }).cache;
  const s = Object.assign(structuredClone(a.service.sync(id)), patch);
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  cache.set(id, s);
}
const seen = (a: App, userId: number, at: number) => a.repo.db.prepare("UPDATE users SET last_seen_at = ? WHERE id = ?").run(at, userId);
const funds = (a: App, id: number) => Math.round(a.service.sync(id).funds);

async function mallWorld(a: App) {
  const alice = await reg(a, "alice");
  const bob = await reg(a, "bob");
  const A = a.service.createMall(alice.id, "甲商場");
  calm(a.service, A.mallId);
  setMall(a, A.mallId, { funds: 10_000_000 });
  a.service.joinMall(A.inviteCode, bob.id, "ops", 8);
  a.repo.vouchAllMembers();
  a.service.transferShares(A.mallId, alice.id, bob.id, 2500);
  return { alice, bob, A: A.mallId, code: A.inviteCode };
}

describe("商場股利：休眠股東進託管", () => {
  it("活躍者照舊拿稅後；休眠者的稅前進託管、不扣稅；公司付出 = 錢包 + 稅 + 託管", async () => {
    const a = make();
    const w = await mallWorld(a);
    seen(a, w.alice.id, clock.t);
    seen(a, w.bob.id, clock.t - DORMANT_DAYS * DAY);
    const before = funds(a, w.A);
    const r = a.service.declareDividend(w.A, w.alice.id, 1_000_000);
    expect(r.paid).toBe(1_000_000);
    expect(r.tax).toBe(150_000); // 只有 alice 的 75 萬扣 20%
    expect(a.repo.walletOf(w.alice.id)).toBe(600_000);
    expect(a.repo.walletOf(w.bob.id)).toBe(0);
    expect(a.service.escrowOf(w.bob.id)).toMatchObject([{ gross: 250_000, scope: `m:${w.A}` }]);
    expect(before - funds(a, w.A)).toBe(1_000_000);
    expect(a.repo.walletOf(w.alice.id) + r.tax + 250_000).toBe(1_000_000);
  });

  it("沒到 10 天照常進錢包", async () => {
    const a = make();
    const w = await mallWorld(a);
    seen(a, w.alice.id, clock.t);
    seen(a, w.bob.id, clock.t - (DORMANT_DAYS - 1) * DAY);
    a.service.declareDividend(w.A, w.alice.id, 1_000_000);
    expect(a.repo.walletOf(w.bob.id)).toBe(200_000);
    expect(a.service.escrowOf(w.bob.id)).toEqual([]);
  });

  it("回來領取：扣 20% 稅、進錢包、託管清空、不能重複領", async () => {
    const a = make();
    const w = await mallWorld(a);
    seen(a, w.bob.id, clock.t - 20 * DAY);
    a.service.declareDividend(w.A, w.alice.id, 1_000_000);
    const r = a.service.claimEscrow(w.bob.id);
    expect(r).toEqual({ net: 200_000, tax: 50_000, count: 1 });
    expect(a.repo.walletOf(w.bob.id)).toBe(200_000);
    expect(a.service.claimEscrow(w.bob.id).count).toBe(0);
  });

  it("逾期 180 天沒領：整筆退回商場，等於沒發", async () => {
    const a = make();
    const w = await mallWorld(a);
    seen(a, w.bob.id, clock.t - 20 * DAY);
    a.service.declareDividend(w.A, w.alice.id, 1_000_000);
    const afterPay = funds(a, w.A);
    a.repo.db.prepare("UPDATE dividend_escrow SET created_at = created_at - ?").run(ESCROW_EXPIRE_DAYS * DAY);
    const r = a.service.claimEscrow(w.bob.id);
    expect(r.count).toBe(0);
    expect(a.repo.walletOf(w.bob.id)).toBe(0);
    expect(funds(a, w.A) - afterPay).toBe(250_000);
    expect(a.service.escrowOf(w.bob.id)).toEqual([]);
  });
});

describe("集團股利：休眠股東進託管", () => {
  it("集團庫付出 = 錢包 + 稅 + 託管；領取與逾期同商場", async () => {
    GROUP_HOLDING.enabled = true;
    const a = make();
    const alice = await reg(a, "alice");
    const bob = await reg(a, "bob");
    const A = a.service.createMall(alice.id, "甲商場").mallId;
    const B = a.service.createMall(bob.id, "乙商場").mallId;
    calm(a.service, A, B);
    setMall(a, A, { funds: 900_000_000, level: HOLDING.minLevel, totalRevenue: HOLDING.minRevenue });
    setMall(a, B, { funds: 300_000_000 });
    a.repo.vouchAllMembers();
    a.repo.addCash(alice.id, HOLDING.fee);
    a.repo.addCash(bob.id, HOLDING.fee);
    const h = a.service.holding;
    const app = h.createApp(alice.id, "測試集團", [bob.id]);
    h.setContributions(app, alice.id, [{ mallId: A, shares: 10_000 }]);
    h.setContributions(app, bob.id, [{ mallId: B, shares: 10_000 }]);
    h.confirm(app, alice.id);
    const id = h.confirm(app, bob.id)!;
    (h as unknown as { host: { addCash: (id: number, n: number) => void } }).host.addCash(id, 100_000_000);
    const cash = () => h.view(id, alice.id).cash;
    seen(a, alice.id, clock.t);
    seen(a, bob.id, clock.t - 30 * DAY);
    const c0 = cash();
    const w0 = a.repo.walletOf(alice.id) + a.repo.walletOf(bob.id);
    const d = h.declareDividend(id, alice.id, 1_000_000);
    const esc = a.service.escrowOf(bob.id).reduce((x, e) => x + e.gross, 0);
    expect(esc).toBeGreaterThan(0);

    expect(c0 - cash()).toBe(1_000_000);
    expect(a.repo.walletOf(alice.id) + a.repo.walletOf(bob.id) - w0 + d.tax + esc).toBe(1_000_000);
    const r = a.service.claimEscrow(bob.id);
    expect(r.net + r.tax).toBe(esc);
    // 逾期：再發一次、放過期限
    a.service.claimEscrow(bob.id);
    clock.t += 3 * DAY;
    seen(a, alice.id, clock.t);
    seen(a, bob.id, clock.t - 30 * DAY);
    h.declareDividend(id, alice.id, 1_000_000);
    const esc2 = a.service.escrowOf(bob.id).reduce((x, e) => x + e.gross, 0);
    a.repo.db.prepare("UPDATE dividend_escrow SET created_at = created_at - ?").run(ESCROW_EXPIRE_DAYS * DAY);
    const c1 = cash();
    expect(a.service.claimEscrow(bob.id).count).toBe(0);
    expect(cash() - c1).toBe(esc2);
  });
});

describe("休眠股優先承接（商場）", () => {
  it("承接者付全額估值、價款進賣方託管；每日 10%、累計 50%；賣方回來才能領", async () => {
    const a = make();
    const w = await mallWorld(a); // alice 7500、bob 2500
    const carol = await reg(a, "carol");
    a.service.joinMall(w.code, carol.id, "ops", 8);
    a.repo.vouchAllMembers();
    a.repo.addCash(carol.id, 100_000_000);
    seen(a, carol.id, clock.t);
    a.repo.db.prepare("UPDATE memberships SET last_active_at = ? WHERE user_id = ? AND mall_id = ?").run(clock.t, carol.id, w.A);
    // 賣方還沒休眠：不行
    seen(a, w.bob.id, clock.t - 3 * DAY);
    expect(() => a.service.takeOverDormant(w.A, carol.id, w.bob.id, 10)).toThrow(/長期未上線/);
    seen(a, w.bob.id, clock.t - 11 * DAY);
    const info = a.service.takeoverInfo(w.A, w.bob.id, carol.id);
    expect(info).toMatchObject({ dormant: true, room: 250 });
    expect(() => a.service.takeOverDormant(w.A, carol.id, w.bob.id, 251)).toThrow(/一次最多/);
    const before = a.repo.walletOf(carol.id);
    const r = a.service.takeOverDormant(w.A, carol.id, w.bob.id, 250);
    expect(before - a.repo.walletOf(carol.id)).toBe(r.paid);
    expect(a.repo.sharesOf(w.A, w.bob.id)).toBe(2250);
    expect(a.repo.sharesOf(w.A, carol.id)).toBe(250);
    // 價款進託管（全額，不扣稅），錢不會憑空增加
    const esc = a.service.escrowOf(w.bob.id);
    expect(esc).toMatchObject([{ kind: "sale", gross: r.paid }]);
    expect(a.repo.walletOf(w.bob.id)).toBe(0);
    // 同一天再買不行；隔天可以，累計到 50% 為止
    expect(() => a.service.takeOverDormant(w.A, carol.id, w.bob.id, 1)).toThrow(/沒有可承接|一次最多/);
    for (let d = 0; d < 4; d++) {
      clock.t += DAY + 1000;
      seen(a, carol.id, clock.t);
      a.repo.db.prepare("UPDATE memberships SET last_active_at = ? WHERE user_id = ? AND mall_id = ?").run(clock.t, carol.id, w.A);
      a.service.takeOverDormant(w.A, carol.id, w.bob.id, 250);
    }
    expect(a.repo.sharesOf(w.A, w.bob.id)).toBe(1250); // 留下一半
    clock.t += DAY + 1000;
    seen(a, carol.id, clock.t);
    a.repo.db.prepare("UPDATE memberships SET last_active_at = ? WHERE user_id = ? AND mall_id = ?").run(clock.t, carol.id, w.A);
    expect(() => a.service.takeOverDormant(w.A, carol.id, w.bob.id, 1)).toThrow();
    // 賣方回來：領到全額（託管不逾期、無稅）
    const total = a.service.escrowOf(w.bob.id).reduce((x, e) => x + e.gross, 0);
    seen(a, w.bob.id, clock.t);
    expect(a.service.claimEscrow(w.bob.id)).toMatchObject({ net: total, tax: 0, count: 5 });
    expect(a.repo.walletOf(w.bob.id)).toBe(total);
    // 賣方回來之後，額度重算（不是休眠者了，不能再承接）
    expect(() => a.service.takeOverDormant(w.A, carol.id, w.bob.id, 1)).toThrow(/長期未上線/);
  });

  it("沒有近期營運指令的人不能承接", async () => {
    const a = make();
    const w = await mallWorld(a);
    seen(a, w.bob.id, clock.t - 20 * DAY);
    a.repo.db.prepare("UPDATE memberships SET last_active_at = ? WHERE user_id = ? AND mall_id = ?").run(clock.t - 30 * DAY, w.alice.id, w.A);
    expect(() => a.service.takeOverDormant(w.A, w.alice.id, w.bob.id, 10)).toThrow(/營運指令/);
  });
});

describe("掌權者休眠：集團代行與承接", () => {
  async function group(a: App) {
    GROUP_HOLDING.enabled = true;
    const alice = await reg(a, "alice");
    const bob = await reg(a, "bob");
    const A = a.service.createMall(alice.id, "甲商場").mallId;
    const B = a.service.createMall(bob.id, "乙商場").mallId;
    calm(a.service, A, B);
    setMall(a, A, { funds: 900_000_000, level: HOLDING.minLevel, totalRevenue: HOLDING.minRevenue });
    setMall(a, B, { funds: 450_000_000 });
    a.repo.vouchAllMembers();
    a.repo.addCash(alice.id, HOLDING.fee);
    a.repo.addCash(bob.id, HOLDING.fee);
    const h = a.service.holding;
    const app = h.createApp(alice.id, "測試集團", [bob.id]);
    h.setContributions(app, alice.id, [{ mallId: A, shares: 10_000 }]);
    h.setContributions(app, bob.id, [{ mallId: B, shares: 10_000 }]);
    h.confirm(app, alice.id);
    const id = h.confirm(app, bob.id)!;
    (h as unknown as { host: { addCash: (id: number, n: number) => void } }).host.addCash(id, 100_000_000);
    return { alice, bob, id, h };
  }

  it("掌權者活躍時，別人不能代行；休眠 10 天後活躍股東可發股利，休眠者那份進託管", async () => {
    const a = make();
    const { alice, bob, id, h } = await group(a);
    const ctrl = h.controllerOf(id)!;
    const other = ctrl === alice.id ? bob.id : alice.id;
    seen(a, ctrl, clock.t);
    seen(a, other, clock.t);
    expect(h.proxyOf(id)).toBeNull();
    expect(() => h.declareDividend(id, other, 1_000_000)).toThrow(/掌權者/);
    seen(a, ctrl, clock.t - 12 * DAY);
    expect(h.proxyOf(id)).toBe(other);
    const w0 = a.repo.walletOf(ctrl);
    const r = h.declareDividend(id, other, 1_000_000);
    expect(r.paid).toBe(1_000_000);
    expect(a.repo.walletOf(ctrl)).toBe(w0); // 休眠的掌權者沒有拿到錢包款
    expect(a.service.escrowOf(ctrl).length).toBe(1);
    // 掌權者以外的事（設定授權）代行者仍不能做
    expect(() => h.setPerm(id, other, ctrl, null)).toThrow(/掌權者/);
    // 掌權者回來：代行立即消失
    seen(a, ctrl, clock.t);
    expect(h.proxyOf(id)).toBeNull();
  });

  it("承接集團股份：照估值付、進託管、受 10% 單日上限", async () => {
    const a = make();
    const { alice, bob, id, h } = await group(a);
    seen(a, alice.id, clock.t - 15 * DAY);
    seen(a, bob.id, clock.t);
    a.repo.addCash(bob.id, 500_000_000);
    const hold = h.db.holder(id, alice.id)!.shares;
    const info = h.takeoverInfo(id, alice.id, bob.id);
    expect(info.dormant).toBe(true);
    expect(info.room).toBe(Math.floor(hold / 10));
    expect(() => h.takeOverDormant(id, bob.id, alice.id, info.room + 1)).toThrow(/一次最多/);
    const w0 = a.repo.walletOf(bob.id);
    const r = h.takeOverDormant(id, bob.id, alice.id, info.room);
    expect(w0 - a.repo.walletOf(bob.id)).toBe(r.paid);
    expect(h.db.holder(id, alice.id)!.shares).toBe(hold - info.room);
    expect(a.service.escrowOf(alice.id)).toMatchObject([{ kind: "sale", gross: r.paid }]);
  });
});

describe("成員名單標示控制人休眠", () => {
  it("控制人離線 ≥ 10 天：標 dormant，創辦人／選任者標 acting；回來就恢復", async () => {
    const a = make();
    const w = await mallWorld(a); // alice 75% 控制人＋創辦人
    a.service.transferShares(w.A, w.alice.id, w.bob.id, 3000); // alice 45%、bob 55% → bob 是實際控制人
    a.repo.vouchAllMembers();
    seen(a, w.alice.id, clock.t);
    seen(a, w.bob.id, clock.t - 12 * DAY);
    const dormant = a.service.members(w.A);
    expect(dormant.find((m) => m.userId === w.bob.id)).toMatchObject({ isController: true, dormant: true });
    expect(dormant.find((m) => m.userId === w.alice.id)).toMatchObject({ acting: true });
    seen(a, w.bob.id, clock.t);
    const back = a.service.members(w.A);
    expect(back.some((m) => m.dormant || m.acting)).toBe(false);
  });
});

describe("掌權者離線：現有股東免核准直接注資", () => {
  it("商場：管事的人離線 ≥ 3 天、額度內直接成交；超額度、或沒離線夠久就變成申請（7 天有效）", async () => {
    const a = make();
    const w = await mallWorld(a); // alice 75% 管事、bob 25%
    a.repo.addCash(w.bob.id, 5_000_000_000);
    seen(a, w.alice.id, clock.t - 2 * DAY);
    expect(a.service.capitalDirectRoom(w.A, w.bob.id)).toBeNull();
    expect(a.service.requestCapital(w.A, w.bob.id, 1_000_000).applied).toBe(false);
    expect(a.service.capitalRequests(w.A)[0]!.expiresAt - clock.t).toBeGreaterThan(6 * DAY);
    seen(a, w.alice.id, clock.t - 3 * DAY);
    const room = a.service.capitalDirectRoom(w.A, w.bob.id)!;
    expect(room).toBeGreaterThan(0);
    const w0 = a.repo.walletOf(w.bob.id);
    const f0 = funds(a, w.A);
    const r = a.service.requestCapital(w.A, w.bob.id, room);
    expect(r.applied).toBe(true);
    expect(r.shares).toBeGreaterThan(0);
    // 錢守恆：錢包少的 = 商場多的
    expect(w0 - a.repo.walletOf(w.bob.id)).toBe(funds(a, w.A) - f0);
    // 今天的額度用完，再投就變申請
    expect(a.service.capitalDirectRoom(w.A, w.bob.id)).toBeLessThan(1_000_000);
    expect(a.service.requestCapital(w.A, w.bob.id, 1_000_000).applied).toBe(false);
  });

  it("集團：掌權者離線 ≥ 3 天，現有股東額度內注資直接成交、錢進集團庫；超額度仍是申請", async () => {
    const a = make();
    const alice = await reg(a, "alice");
    const bob = await reg(a, "bob");
    GROUP_HOLDING.enabled = true;
    const A = a.service.createMall(alice.id, "甲商場").mallId;
    const B = a.service.createMall(bob.id, "乙商場").mallId;
    calm(a.service, A, B);
    setMall(a, A, { funds: 900_000_000, level: HOLDING.minLevel, totalRevenue: HOLDING.minRevenue });
    setMall(a, B, { funds: 450_000_000 });
    a.repo.vouchAllMembers();
    a.repo.addCash(alice.id, HOLDING.fee);
    a.repo.addCash(bob.id, HOLDING.fee);
    const h = a.service.holding;
    const app = h.createApp(alice.id, "測試集團", [bob.id]);
    h.setContributions(app, alice.id, [{ mallId: A, shares: 10_000 }]);
    h.setContributions(app, bob.id, [{ mallId: B, shares: 10_000 }]);
    h.confirm(app, alice.id);
    const id = h.confirm(app, bob.id)!;
    const ctrl = h.controllerOf(id)!;
    const other = ctrl === alice.id ? bob.id : alice.id;
    a.repo.addCash(other, 50_000_000_000);
    seen(a, other, clock.t);
    seen(a, ctrl, clock.t - 2 * DAY);
    expect(h.capitalDirectInfo(id, other)).toBeNull();
    h.requestCapital(id, other, 1_000_000);
    expect(h.requests(id, other).length).toBe(1);
    expect(h.requests(id, other)[0]!.expiresAt - clock.t).toBeGreaterThan(6 * DAY);
    seen(a, ctrl, clock.t - 3 * DAY);
    const room = h.capitalDirectInfo(id, other)!.room;
    expect(room).toBeGreaterThan(0);
    const w0 = a.repo.walletOf(other);
    h.requestCapital(id, other, Math.min(room, 1_000_000));
    expect(w0 - a.repo.walletOf(other)).toBeGreaterThan(0);
    // 超過額度 → 仍是待核准申請，錢包不動
    const w1 = a.repo.walletOf(other);
    h.requestCapital(id, other, room * 2);
    expect(a.repo.walletOf(other)).toBe(w1);
    expect(h.requests(id, other).length).toBe(2);
  });
});

describe("休眠者的表決權與管事權（商場）", () => {
  it("休眠股不計入股東會分母；休眠的實際控制人讓位給股東會選任者，回來就恢復", async () => {
    const a = make();
    const w = await mallWorld(a); // alice 7500（實際控制人）、bob 2500
    seen(a, w.alice.id, clock.t);
    seen(a, w.bob.id, clock.t);
    const res = (a.service as unknown as { resolutions: { eligible(id: number): number } }).resolutions;
    expect(res.eligible(w.A)).toBe(10_000);
    seen(a, w.bob.id, clock.t - 12 * DAY);
    expect(res.eligible(w.A)).toBe(7_500);
    // 選任 bob 為管事者；alice 活躍時仍是她管事，休眠時換成 bob，回來又是她
    a.repo.setExec(w.A, w.bob.id, clock.t);
    expect(a.service.authorityOf(w.A)).toBe(w.alice.id);
    seen(a, w.bob.id, clock.t);
    seen(a, w.alice.id, clock.t - 12 * DAY);
    expect(a.service.authorityOf(w.A)).toBe(w.bob.id);
    seen(a, w.alice.id, clock.t);
    expect(a.service.authorityOf(w.A)).toBe(w.alice.id);
  });
});

describe("7 天未上線提醒", () => {
  it("對持股的玩家送一次（含商場名），同一次離線不重送；活躍或已休眠的不送", async () => {
    const a = make();
    const w = await mallWorld(a);
    const sent: { cat: string; userId?: number; title: string }[] = [];
    (a.service as unknown as { notifier: unknown }).notifier = { notifyAlerts: (_m: number, list: typeof sent) => sent.push(...list) };
    const remind = () => (a.service as unknown as { remindDormant(): void }).remindDormant();
    seen(a, w.alice.id, clock.t);
    seen(a, w.bob.id, clock.t - 8 * DAY);
    remind();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ cat: "dormancy", userId: w.bob.id });
    expect(sent[0]!.title).toContain("【");
    remind();
    expect(sent).toHaveLength(1);
    seen(a, w.bob.id, clock.t - 11 * DAY); // 已經休眠：不再提醒
    remind();
    expect(sent).toHaveLength(1);
  });
});
