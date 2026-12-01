import { afterEach, describe, expect, it } from "vitest";
import { REIT, TICKS_PER_DAY, WORLD_EPOCH_MS, corporateCost, mallBookValue, reitDailyRent, reitPayout, type MallState } from "@coidle/shared";
import { buildApp } from "./app";
import { reitDaily } from "./sim/reit";
import { calm } from "./testutil";

// 商場 REIT（售後租回）：認購、每日租金（在途）、發放（扣稅）、贖回；全服資金只因手續費與租金稅減少，在途租金算在遊戲內。

const DAY = 86_400_000;
const clock = { t: WORLD_EPOCH_MS + 60 * DAY };
const opened: ReturnType<typeof buildApp>[] = [];
afterEach(async () => {
  while (opened.length) await opened.pop()!.app.close();
});
type App = ReturnType<typeof buildApp>;
const cacheOf = (a: App) => (a.service as unknown as { cache: Map<number, MallState> }).cache;

async function reg(a: App, username: string) {
  const res = await a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username, password: "password123", displayName: username } });
  const cookie = `coidle_sid=${res.cookies.find((x) => x.name === "coidle_sid")!.value}`;
  const me = (await a.app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).json();
  return { id: me.user.id as number, cookie };
}

async function setup() {
  clock.t = WORLD_EPOCH_MS + 60 * DAY;
  const a = buildApp({ config: { dbPath: ":memory:" }, now: () => clock.t });
  opened.push(a);
  const owner = await reg(a, "alice");
  const inv = [await reg(a, "bob"), await reg(a, "carol")];
  const target = a.service.createMall(owner.id, "目標商場").mallId;
  const others = inv.map((u, i) => a.service.createMall(u.id, `其他商場${i}`).mallId);
  calm(a.service, target, ...others);
  a.repo.vouchAllMembers();
  const s = structuredClone(a.service.sync(target));
  s.funds = 500_000_000;
  // 店面價值要夠大：把店的等級拉高
  for (const sh of s.shops) sh.level = 5;
  cacheOf(a).set(target, s);
  for (const u of inv) a.repo.addCash(u.id, 500_000_000);
  const users = [owner, ...inv];
  const mallIds = [target, ...others];
  /** 全服資金：錢包 ＋ 商場現金 ＋ 在途租金（離開遊戲的由測試自己算） */
  const total = () => {
    let sum = 0;
    for (const u of users) sum += a.repo.walletOf(u.id);
    for (const m of mallIds) sum += a.service.sync(m).funds + (a.service.sync(m).reit?.unpaid ?? 0);
    return sum;
  };
  return { a, owner, inv, target, total };
}

describe("REIT（售後租回）", () => {
  it("認購 → 每日租金 → 發放扣稅 → 贖回：全服資金只少手續費與租金稅", async () => {
    const { a, owner, inv, target, total } = await setup();
    const before = total();
    const max = a.service.reit.view(target).maxOffer ?? 0;
    expect(max).toBeGreaterThan(10);
    const n = 20;
    expect(max).toBeGreaterThanOrEqual(n);
    a.service.reit.offer(target, owner.id, n);
    expect(() => a.service.reit.buy(owner.id, target, 1)).toThrow(); // 自家成員不能認購
    const half = 8;
    const other = 8;
    a.service.reit.buy(inv[0]!.id, target, half);
    a.service.reit.buy(inv[1]!.id, target, other);
    const fees = corporateCost(half, REIT.unitPrice).fee + corporateCost(other, REIT.unitPrice).fee;
    expect(total()).toBe(before - fees);
    expect(a.service.sync(target).reit).toMatchObject({ units: half + other, offered: n - half - other });
    // 兩天租金（直接呼叫每日函式，模擬端只認狀態）
    const s = cacheOf(a).get(target)!;
    reitDaily(s);
    reitDaily(s);
    const rent = reitDailyRent(s.reit) * 2;
    expect(s.reit!.unpaid).toBe(rent);
    expect(total()).toBe(before - fees); // 在途租金仍算遊戲內
    const w0 = inv.map((u) => a.repo.walletOf(u.id));
    const paid = a.service.reit.payout(target);
    const exp = reitPayout(rent, [{ userId: inv[0]!.id, units: half }, { userId: inv[1]!.id, units: other }]);
    expect(paid).toBe(exp.paid);
    inv.forEach((u, i) => expect(a.repo.walletOf(u.id) - w0[i]!).toBe(exp.rows[i]!.net));
    const tax = exp.rows.reduce((x, r) => x + r.tax, 0);
    expect(total()).toBe(before - fees - tax);
    // 贖回：原價，商場現金付
    a.service.reit.redeem(target, owner.id);
    expect(a.service.sync(target).reit).toMatchObject({ units: 0, unpaid: 0 });
    expect(a.repo.reitHolders(target)).toEqual([]);
    expect(total()).toBe(before - fees - tax);
  });

  it("估值：賣出店面換來現金，商場估值不因認購而憑空變大", async () => {
    const { a, owner, inv, target } = await setup();
    const v0 = mallBookValue(a.service.sync(target));
    a.service.reit.offer(target, owner.id, 10);
    a.service.reit.buy(inv[0]!.id, target, 4);
    const v1 = mallBookValue(a.service.sync(target));
    expect(v1).toBeLessThanOrEqual(v0 + 1);
  });

  it("持有上限、重複開放上限與沒有現金贖回的檢查", async () => {
    const { a, owner, inv, target } = await setup();
    const max = a.service.reit.view(target).maxOffer ?? 0;
    expect(() => a.service.reit.offer(target, owner.id, max + 1)).toThrow();
    a.service.reit.offer(target, owner.id, 10);
    expect(() => a.service.reit.buy(inv[0]!.id, target, 5)).toThrow(/最多持有/); // 40% × 10 = 4
    a.service.reit.buy(inv[0]!.id, target, 4);
    const s = cacheOf(a).get(target)!;
    s.funds = 0;
    expect(() => a.service.reit.redeem(target, owner.id)).toThrow(/現金不夠/);
  });

  it("定價審查：租金率要在公平區間，已有口數在外不能改；持股 20% 以上的關聯人不能認購", async () => {
    const { a, owner, inv, target } = await setup();
    expect(() => a.service.reit.offer(target, owner.id, 10, 0.01)).toThrow(/公平區間/);
    a.service.reit.offer(target, owner.id, 10, 0.0009);
    expect(a.service.reit.view(target).yield).toBe(0.0009);
    expect(() => a.service.reit.offer(target, owner.id, 5, 0.001)).toThrow(/不能改/);
    a.repo.setShares(target, inv[1]!.id, 100_000);
    expect(() => a.service.reit.buy(inv[1]!.id, target, 1)).toThrow(/關聯人/);
    a.service.reit.buy(inv[0]!.id, target, 4);
  });

  it("欠租：付不出就累積欠繳加違約金、連續超過 7 天違約，持有人可強制贖回；補錢後先補欠租", async () => {
    const { a, owner, inv, target, total } = await setup();
    a.service.reit.offer(target, owner.id, 10);
    a.service.reit.buy(inv[0]!.id, target, 4);
    const before = total();
    const s = cacheOf(a).get(target)!;
    s.funds = 0;
    for (let i = 0; i < 8; i++) reitDaily(s);
    expect(s.reit!.arrears).toBeGreaterThan(reitDailyRent(s.reit) * 8);
    expect(s.reit!.streak).toBe(8);
    expect(() => a.service.reit.offer(target, owner.id, 1)).toThrow(/違約/);
    expect(() => a.service.reit.forceRedeem(target, inv[0]!.id)).toThrow(/現金不夠/);
    s.funds = 500_000_000;
    const t0 = total();
    reitDaily(s); // 有錢了：一次補清
    expect(s.reit!.arrears).toBe(0);
    expect(s.reit!.streak).toBe(0);
    expect(total()).toBe(t0); // 欠租補付只是現金 → 在途
    s.funds = 0;
    for (let i = 0; i < 8; i++) reitDaily(s);
    s.funds = 500_000_000;
    const w = a.repo.walletOf(inv[0]!.id);
    a.service.reit.forceRedeem(target, inv[0]!.id);
    expect(a.repo.walletOf(inv[0]!.id)).toBeGreaterThan(w + 4 * REIT.unitPrice);
    expect(a.service.sync(target).reit).toMatchObject({ units: 0, arrears: 0, unpaid: 0 });
    expect(total()).toBeLessThanOrEqual(before);
  });

  it("租約到期：商場有現金就自動贖回；逾期租金 ×1.5", async () => {
    const { a, owner, inv, target } = await setup();
    a.service.reit.offer(target, owner.id, 10);
    a.service.reit.buy(inv[0]!.id, target, 4);
    const s = cacheOf(a).get(target)!;
    const end = s.reit!.leaseEnd!;
    expect(end).toBe(s.tick + REIT.termDays * TICKS_PER_DAY);
    expect(reitDailyRent(s.reit, end)).toBe(Math.floor(4 * REIT.unitPrice * REIT.dailyYield * REIT.holdoverMult));
    s.tick = end;
    a.service.reit.tick();
    expect(a.service.sync(target).reit!.units).toBe(0);
  });

  it("二級市場：掛賣、買進，手續費離開遊戲、口數搬家，總資金只少雙邊手續費", async () => {
    const { a, owner, inv, target, total } = await setup();
    a.service.reit.offer(target, owner.id, 10);
    a.service.reit.buy(inv[0]!.id, target, 4);
    const before = total();
    expect(() => a.service.reit.ask(inv[0]!.id, target, 5, REIT.unitPrice)).toThrow();
    expect(() => a.service.reit.ask(inv[0]!.id, target, 2, 1)).toThrow(/50%/);
    const v = a.service.reit.ask(inv[0]!.id, target, 3, Math.round(REIT.unitPrice * 1.1));
    const askId = v.asks[0]!.id;
    expect(() => a.service.reit.buyAsk(owner.id, askId, 1)).toThrow(); // 自家成員
    a.service.reit.buyAsk(inv[1]!.id, askId, 2);
    const amount = 2 * Math.round(REIT.unitPrice * 1.1);
    const fee = Math.ceil(amount * REIT.tradeFee);
    expect(a.repo.reitUnitsOf(target, inv[0]!.id)).toBe(2);
    expect(a.repo.reitUnitsOf(target, inv[1]!.id)).toBe(2);
    expect(total()).toBe(before - 2 * fee);
    expect(a.service.reit.view(target).asks[0]!.units).toBe(1);
  });
});
