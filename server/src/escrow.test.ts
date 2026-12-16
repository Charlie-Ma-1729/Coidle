import { afterEach, describe, expect, it } from "vitest";
import { DORMANT_DAYS, ESCROW_EXPIRE_DAYS, GROUP_HOLDING, HOLDING, STARTER_QUESTS, WORLD_EPOCH_MS, type MallState } from "@coidle/shared";
import { buildApp } from "./app";
import { calm } from "./testutil";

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
  return { alice, bob, A: A.mallId };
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
