import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GROUP_HOLDING, HOLDING, STARTER_QUESTS, WORLD_EPOCH_MS, WITHDRAW, exceedsHoldingCap, holdingController, splitByValue, type MallState } from "@coidle/shared";
import { buildApp } from "./app";
import { calm } from "./testutil";

// 集團控股公司第 2 期：成立（設立費分攤／商場資金／逾時退款）、加入、退出、股利、旗下商場的權限。錢不能憑空增減。

const DAY = 86_400_000;
const clock = { t: WORLD_EPOCH_MS + DAY };
const opened: ReturnType<typeof buildApp>[] = [];
beforeEach(() => {
  GROUP_HOLDING.enabled = true;
});
afterEach(async () => {
  GROUP_HOLDING.enabled = false;
  while (opened.length) await opened.pop()!.app.close();
});
function make() {
  clock.t = WORLD_EPOCH_MS + DAY;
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
function set(a: App, id: number, patch: Partial<MallState>) {
  const cache = (a.service as unknown as { cache: Map<number, MallState> }).cache;
  const s = Object.assign(structuredClone(a.service.sync(id)), patch);
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  cache.set(id, s);
}
const funds = (a: App, id: number) => Math.round(a.service.sync(id).funds);
/** 兩人各開一座商場；A 達到成立資格 */
async function world(a: App) {
  const alice = await reg(a, "alice");
  const bob = await reg(a, "bob");
  const A = a.service.createMall(alice.id, "甲商場").mallId;
  const B = a.service.createMall(bob.id, "乙商場").mallId;
  calm(a.service, A, B);
  set(a, A, { funds: 900_000_000, level: HOLDING.minLevel, totalRevenue: HOLDING.minRevenue });
  set(a, B, { funds: 300_000_000 });
  a.repo.vouchAllMembers();
  a.repo.addCash(alice.id, HOLDING.fee);
  a.repo.addCash(bob.id, HOLDING.fee);
  return { alice, bob, A, B };
}
type World = Awaited<ReturnType<typeof world>>;
/** alice、bob 各放全部持股成立；回傳集團 id */
function found(a: App, w: World) {
  const h = a.service.holding;
  const app = h.createApp(w.alice.id, "測試集團", [w.bob.id]);
  h.setContributions(app, w.alice.id, [{ mallId: w.A, shares: 10_000 }]);
  h.setContributions(app, w.bob.id, [{ mallId: w.B, shares: 10_000 }]);
  expect(h.confirm(app, w.alice.id)).toBeNull();
  return h.confirm(app, w.bob.id)!;
}

describe("純規則", () => {
  it("依價值分配、零頭給發起人", () => {
    expect(splitByValue([2, 1], 10, 0)).toEqual([7, 3]);
    expect(splitByValue([60, 40], HOLDING.fee, 0)).toEqual([360_000_000, 240_000_000]);
    expect(splitByValue([0, 0], 10)).toBeNull();
  });
  it("過半者掌權，否則發起人；掌權別的集團的人最多 50%", () => {
    expect(holdingController([{ userId: 1, shares: 40 }, { userId: 2, shares: 60 }], 100, 1)).toBe(2);
    expect(holdingController([{ userId: 1, shares: 40 }, { userId: 2, shares: 40 }], 100, 2)).toBe(2);
    expect(exceedsHoldingCap(51, 100, true)).toBe(true);
    expect(exceedsHoldingCap(50, 100, true)).toBe(false);
  });
});

describe("成立", () => {
  it("按估值分股、按股份分攤設立費，持股移進集團", async () => {
    const a = make();
    const w = await world(a);
    const id = found(a, w);
    const v = a.service.holding.view(id, w.alice.id);
    expect(v.holders.reduce((x, h) => x + h.shares, 0)).toBe(HOLDING.shares);
    expect(v.controllerId).toBe(w.alice.id);
    const paid = HOLDING.fee * 2 - a.repo.walletOf(w.alice.id) - a.repo.walletOf(w.bob.id);
    expect(paid).toBe(HOLDING.fee);
    expect(a.repo.sharesOf(w.A, w.alice.id)).toBe(0);
    expect(v.malls.map((m) => [m.mallId, m.pct, m.controlled])).toEqual([
      [w.A, 100, true],
      [w.B, 100, true],
    ]);
    // 掌權者成為旗下每座商場的管事者
    expect(a.service.authorityOf(w.B)).toBe(w.alice.id);
  });

  it("商場資金付要全體股東同意；一人獨資提了就算同意", async () => {
    const a = make();
    const w = await world(a);
    const h = a.service.holding;
    const app = h.createApp(w.alice.id, "測試集團", []);
    h.setContributions(app, w.alice.id, [{ mallId: w.A, shares: 5000 }]);
    h.setMallPay(app, w.alice.id, w.A, HOLDING.fee);
    const before = funds(a, w.A);
    const id = h.confirm(app, w.alice.id)!;
    expect(id).toBeGreaterThan(0);
    expect(funds(a, w.A)).toBe(before - HOLDING.fee);
    expect(a.repo.walletOf(w.alice.id)).toBe(HOLDING.fee);
    expect(a.repo.sharesOf(w.A, w.alice.id)).toBe(5000); // 保留一部分在個人名下
  });

  it("拒絕、逾時都全額退回預扣；改持股要重新確認", async () => {
    const a = make();
    const w = await world(a);
    const h = a.service.holding;
    const mk = () => {
      const app = h.createApp(w.alice.id, "測試集團", [w.bob.id]);
      h.setContributions(app, w.alice.id, [{ mallId: w.A, shares: 10_000 }]);
      h.setContributions(app, w.bob.id, [{ mallId: w.B, shares: 10_000 }]);
      h.confirm(app, w.alice.id);
      expect(a.repo.walletOf(w.alice.id)).toBeLessThan(HOLDING.fee);
      return app;
    };
    h.setContributions(mk(), w.bob.id, [{ mallId: w.B, shares: 100 }]);
    expect(a.repo.walletOf(w.alice.id)).toBe(HOLDING.fee);
    clock.t += HOLDING.appTtlMs + 1;
    h.tick();
    expect(h.db.apps()).toEqual([]);
    h.decline(mk(), w.bob.id);
    expect(a.repo.walletOf(w.alice.id)).toBe(HOLDING.fee);
    mk();
    clock.t += HOLDING.appTtlMs + 1;
    h.tick();
    expect(a.repo.walletOf(w.alice.id)).toBe(HOLDING.fee);
  });

  it("資格不足不能確認；總開關關閉時一律拒絕", async () => {
    const a = make();
    const w = await world(a);
    const h = a.service.holding;
    const app = h.createApp(w.bob.id, "不夠格", []);
    h.setContributions(app, w.bob.id, [{ mallId: w.B, shares: 10_000 }]);
    expect(() => h.confirm(app, w.bob.id)).toThrow(/Lv\.5/);
    GROUP_HOLDING.enabled = false;
    expect(() => h.createApp(w.alice.id, "關閉中", [])).toThrow(/還沒有開放/);
  });
});

describe("加入、退出、股利", () => {
  it("注資換股、回購、股利：錢只在錢包和集團庫之間移動（股利稅除外）", async () => {
    const a = make();
    const w = await world(a);
    const id = found(a, w);
    const h = a.service.holding;
    const carol = await reg(a, "carol");
    const C = a.service.createMall(carol.id, "丙商場").mallId;
    calm(a.service, C);
    a.repo.vouchAllMembers();
    a.repo.addCash(carol.id, 500_000_000);
    const money = () => [w.alice.id, w.bob.id, carol.id].reduce((x, u) => x + a.repo.walletOf(u), 0) + h.view(id, w.alice.id).cash;
    const start = money();
    h.requestCapital(id, carol.id, 400_000_000);
    expect(a.repo.walletOf(carol.id)).toBe(500_000_000); // 還沒核准
    h.approve(h.db.requests(id, clock.t)[0]!.id, w.alice.id, true);
    expect(money()).toBe(start);
    const shares = h.db.holder(id, carol.id)!.shares;
    expect(shares).toBeGreaterThan(0);
    expect(() => h.buyback(id, carol.id, 10)).toThrow(/鎖定期/);
    clock.t += WITHDRAW.lockMs + 1;
    expect(h.buyback(id, carol.id, 10)).toBeGreaterThan(0);
    expect(money()).toBe(start);
    const d = h.declareDividend(id, w.alice.id, 1_000_000);
    expect(money()).toBe(start - d.tax);
    expect(() => h.declareDividend(id, w.alice.id, 1_000_000)).toThrow(/冷卻/);
  });

  it("賣股給非股東要掌權者同意", async () => {
    const a = make();
    const w = await world(a);
    const id = found(a, w);
    const h = a.service.holding;
    const carol = await reg(a, "carol");
    a.service.createMall(carol.id, "丙商場");
    a.repo.vouchAllMembers();
    a.repo.addCash(carol.id, 1_000);
    const offer = h.offerSale(id, w.bob.id, carol.id, 100, 1_000);
    expect(() => h.acceptSale(offer, carol.id)).toThrow(/掌權者同意/);
    h.approve(offer, w.alice.id, true);
    h.acceptSale(offer, carol.id);
    expect(h.db.holder(id, carol.id)!.shares).toBe(100);
    expect(a.repo.walletOf(carol.id)).toBe(0);
  });

  it("商場股利：集團那份全額進集團庫", async () => {
    const a = make();
    const w = await world(a);
    const h = a.service.holding;
    const app = h.createApp(w.alice.id, "測試集團", []);
    h.setContributions(app, w.alice.id, [{ mallId: w.A, shares: 6000 }]);
    const id = h.confirm(app, w.alice.id)!;
    const before = funds(a, w.A);
    const r = a.service.declareDividend(w.A, w.alice.id, 1_000_000);
    expect(h.view(id, w.alice.id).cash).toBe(600_000);
    expect(r.paid).toBe(1_000_000);
    expect(funds(a, w.A)).toBe(before - 1_000_000);
  });

  it("持有集團股份時不能刪帳號", async () => {
    const a = make();
    const w = await world(a);
    found(a, w);
    expect(() => a.service.deleteAccount(w.bob.id)).toThrow(/集團股份/);
  });
});

describe("旗下商場的權限", () => {
  it("沒有個人股份的集團股東：沒授權只能看，授權後可操作但不能開店", async () => {
    const a = make();
    const w = await world(a);
    const id = found(a, w);
    const command = (cookie: string, cmd: object) => a.app.inject({ method: "POST", url: `/api/malls/${w.A}/commands`, headers: { cookie }, payload: { command: cmd } });
    const ops = { type: "setHours", open: 10, close: 22 };
    const denied = await command(w.bob.cookie, ops);
    expect(denied.statusCode).toBe(403);
    expect(denied.json().error).toContain("檢視權限");
    a.service.holding.setPerm(id, w.alice.id, w.bob.id, { ops: "decide", fin: "view" });
    expect((await command(w.bob.cookie, ops)).statusCode).toBe(200);
    const open = await command(w.bob.cookie, { type: "closeShop", shopId: a.service.sync(w.A).shops[0]!.id });
    expect(open.statusCode).toBe(403);
  });
});

describe("畫面用的總覽", () => {
  it("列出可放入的商場與可邀請的人；用名單邀請只能挑認識的人", async () => {
    const a = make();
    const w = await world(a);
    const before = (await a.app.inject({ method: "GET", url: "/api/groups", headers: { cookie: w.alice.cookie } })).json();
    expect(before.options.map((o: { mallId: number }) => o.mallId)).toEqual([w.A]);
    expect(before.friends).toEqual([]);
    const no = await a.app.inject({ method: "POST", url: "/api/groups/apps", headers: { cookie: w.alice.cookie }, payload: { name: "集團", inviteIds: [w.bob.id] } });
    expect(no.statusCode).toBe(404);
    found(a, w);
    const after = (await a.app.inject({ method: "GET", url: "/api/groups", headers: { cookie: w.alice.cookie } })).json();
    expect(after.options).toEqual([]);
    expect(after.friends.map((f: { userId: number }) => f.userId)).toContain(w.bob.id);
  });
});
