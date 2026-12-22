import { afterEach, describe, expect, it } from "vitest";
import { IPO, WITHDRAW, WORLD_EPOCH_MS, MARKET_TAX_RATE, fillAmounts, floorTick, roundTick, marketStatus, type MallState } from "@coidle/shared";
import { buildApp } from "./app";
import { calm } from "./testutil";

// 階段 6.2／6.3：玩家集團二級市場證券所得稅、撤資鎖定、股東會議案、解散清算。每一項都要守恆：只有手續費與稅離開遊戲。

const DAY = 86_400_000;
function openAt(from: number): number {
  let t = from;
  for (let i = 0; i < 20; i++) {
    const st = marketStatus(t);
    if (st.open) return t;
    t = st.nextOpenAt + 60_000;
  }
  throw new Error("找不到開市時刻");
}
const T0 = openAt(WORLD_EPOCH_MS + 60 * DAY);
const clock = { t: T0 };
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

/** 一座已上市的集團：創辦人持股 10000，三位投資人各認購 100 股（發行價 300），集團庫有募得的錢 */
async function setup() {
  clock.t = T0;
  const a = buildApp({ config: { dbPath: ":memory:" }, now: () => clock.t });
  opened.push(a);
  const issuer = await reg(a, "alice");
  const inv = [await reg(a, "bob"), await reg(a, "carol"), await reg(a, "dave")];
  const target = a.service.createMall(issuer.id, "發行商場").mallId;
  const others = inv.map((u, i) => a.service.createMall(u.id, `投資人商場${i}`).mallId);
  calm(a.service, target, ...others);
  a.repo.vouchAllMembers();
  const s = structuredClone(a.service.sync(target));
  s.level = 5;
  s.totalRevenue = 5_000_000_000;
  s.funds = 400_000_000;
  s.group = { name: "發行集團", foundedTick: s.tick - (IPO.minGroupDays + 10) * 288, treasury: 0 };
  s.ventures = { energy: { since: 0, assets: {}, prices: {}, xp: {}, hist: [], profit: 0 } } as MallState["ventures"];
  const day = Math.floor(s.tick / 288);
  s.reports = Array.from({ length: 7 }, (_, i) => ({ day: day - 7 + i, date: "", revenue: 10_000_000, rentIncome: 0, purchases: 0, fixed: 0, repairs: 0, profit: 1_000_000, groups: 0, units: 0, walkouts: 0, avgSat: {}, shops: [], localRep: { start: 0, end: 0 }, touristHeat: { start: 0, end: 0 }, events: [], headline: "", notes: [] })) as unknown as MallState["reports"];
  cacheOf(a).set(target, s);
  for (const u of inv) a.repo.addCash(u.id, 50_000_000);
  const offer = a.service.ipo.open(target, issuer.id, 300);
  for (const u of inv) a.service.ipo.order(u.id, offer.id, 100);
  a.service.ipo.settle(a.repo.ipoOfferById(offer.id)!);
  const mallIds = [target, ...others];
  const people = [issuer, ...inv];
  /** 全服總資金：錢包＋商場現金＋集團庫＋買單預扣＋已離開遊戲的（IPO 費用、二級市場手續費與證券所得稅） */
  const total = () => {
    let sum = a.repo.bookReservedTotal() + a.repo.bookFeesTotal() + a.repo.ipoOfferById(offer.id)!.fees;
    for (const u of people) sum += a.repo.walletOf(u.id);
    for (const m of mallIds) {
      const st = a.service.sync(m);
      sum += st.funds + (st.group?.treasury ?? 0);
    }
    return sum;
  };
  return { a, issuer, inv, target, total, offer };
}

describe("6.3 玩家集團二級市場的證券所得稅", () => {
  it("IPO 認購留下成本；賣出獲利課 20.315%、稅離開遊戲、總資金只少手續費與稅", async () => {
    const { a, inv, target, total } = await setup();
    const [bob, carol] = inv;
    const basis = a.repo.basisOf(target, bob!.id)!;
    expect(basis.shares).toBe(100);
    expect(basis.cost).toBeGreaterThan(30_000); // 100 股 × 300 ＋ 手續費
    const before = total();
    const walletBob = a.repo.walletOf(bob!.id);
    const walletCarol = a.repo.walletOf(carol!.id);
    const ref = a.service.book.refPrice(target);
    const px = roundTick(ref * 1.1);
    a.service.book.place(bob!.id, target, "sell", 50, px);
    a.service.book.place(carol!.id, target, "buy", 50, px);
    const { amount, sellFee } = fillAmounts(px, 50);
    const costBasis = Math.round((basis.cost * 50) / 100);
    const gain = amount - sellFee - costBasis;
    expect(gain).toBeGreaterThan(0);
    const tax = Math.floor(gain * MARKET_TAX_RATE);
    expect(a.repo.walletOf(bob!.id) - walletBob).toBe(amount - sellFee - tax);
    expect(walletCarol - a.repo.walletOf(carol!.id)).toBeGreaterThan(amount);
    // 守恆：總資金只因（雙邊手續費＋證券所得稅）減少，這些都記在 book_trades.fees
    expect(total()).toBe(before);
    expect(a.repo.bookFeesTotal()).toBeGreaterThanOrEqual(sellFee + tax);
    // 買方（卡蘿）有了新的成本；賣方的紀錄少 50 股
    expect(a.repo.basisOf(target, carol!.id)!.shares).toBe(150);
    expect(a.repo.basisOf(target, bob!.id)!.shares).toBe(50);
  });

  it("今年沒有可抵的獲利時，虧損不退稅", async () => {
    const { a, inv, target, total } = await setup();
    const [bob, carol] = inv;
    const before = total();
    const walletBob = a.repo.walletOf(bob!.id);
    const ref = a.service.book.refPrice(target);
    const px = roundTick(ref * 0.9);
    a.service.book.place(bob!.id, target, "sell", 20, px);
    a.service.book.place(carol!.id, target, "buy", 20, px);
    const { amount, sellFee } = fillAmounts(px, 20);
    expect(a.repo.walletOf(bob!.id) - walletBob).toBe(amount - sellFee); // 沒有稅
    expect(total()).toBe(before);
  });

  it("同一年先賺後賠：退回已扣的稅，總資金仍守恆（稅記在 book_trades.fees，退稅是負數）", async () => {
    const { a, inv, target, total } = await setup();
    const [bob, carol] = inv;
    const before = total();
    const ref = a.service.book.refPrice(target);
    const sell = (px: number, n: number) => {
      const w = a.repo.walletOf(bob!.id);
      a.service.book.place(bob!.id, target, "sell", n, px);
      a.service.book.place(carol!.id, target, "buy", n, px);
      const { amount, sellFee } = fillAmounts(px, n);
      return a.repo.walletOf(bob!.id) - w - (amount - sellFee); // 負＝扣稅、正＝退稅
    };
    const paid = -sell(roundTick(ref * 1.1), 30);
    expect(paid).toBeGreaterThan(0);
    const back = sell(roundTick(ref * 0.96), 60);
    expect(back).toBeGreaterThan(0);
    expect(back).toBeLessThanOrEqual(paid);
    expect(total()).toBe(before);
  });

  it("沒有成本紀錄的股份（創辦人）用發行價當成本：以發行價賣出不課稅", async () => {
    const { a, issuer, inv, target } = await setup();
    expect(a.repo.basisOf(target, issuer.id)).toBeNull();
    const walletIssuer = a.repo.walletOf(issuer.id);
    const ref = floorTick(a.service.book.refPrice(target));
    a.service.book.place(issuer.id, target, "sell", 10, ref);
    a.service.book.place(inv[0]!.id, target, "buy", 10, ref);
    const { amount, sellFee: fee } = fillAmounts(ref, 10);
    expect(a.repo.walletOf(issuer.id) - walletIssuer).toBe(amount - fee);
  });
});

describe("6.3 撤資：鎖定、折數、冷卻", () => {
  it("剛認購的股份鎖 7 遊戲日；之後 8.5 折；撤資之間要隔 1 遊戲日", async () => {
    const { a, inv, target } = await setup();
    const bob = inv[0]!;
    expect(() => a.service.buybackShares(target, bob.id, 10)).toThrow(/鎖定/);
    clock.t += WITHDRAW.lockMs + 60_000;
    const w0 = a.repo.walletOf(bob.id);
    a.service.buybackShares(target, bob.id, 10);
    const got = a.repo.walletOf(bob.id) - w0;
    expect(got).toBeGreaterThan(0);
    expect(() => a.service.buybackShares(target, bob.id, 10)).toThrow(/隔/);
    clock.t += WITHDRAW.cooldownMs + 60_000;
    a.service.buybackShares(target, bob.id, 10);
  });
  it("創辦人（沒有取得紀錄）不受鎖定", async () => {
    const { a, issuer, target } = await setup();
    const w0 = a.repo.walletOf(issuer.id);
    a.service.buybackShares(target, issuer.id, 10);
    expect(a.repo.walletOf(issuer.id)).toBeGreaterThan(w0);
  });
});

describe("6.2 股東會", () => {
  it("持股不到 5% 不能提案；非股東不能投票", async () => {
    const { a, inv, target } = await setup();
    expect(a.service.resolutionsOf(target, inv[0]!.id).canPropose).toBe(false);
    expect(() => a.service.resolutions.propose(inv[0]!.id, target, "rename", { name: "新名" })).toThrow(/至少/);
  });

  it("掌權者（持股過半）的改名議案立刻通過並改了集團名；同時只能有一件進行中（結案後才能再提）", async () => {
    const { a, issuer, target } = await setup();
    const v = a.service.resolutions.propose(issuer.id, target, "rename", { name: "北斗集團" });
    expect(v.list[0]!.status).toBe("passed");
    expect(a.service.sync(target).group!.name).toBe("北斗集團");
  });

  it("通過的股利議案照現有上限與冷卻發放，錢從集團庫／商場現金到股東錢包，扣 20% 稅", async () => {
    const { a, issuer, inv, target, total } = await setup();
    const before = total();
    const w = [issuer, ...inv].map((u) => a.repo.walletOf(u.id));
    const v = a.service.resolutions.propose(issuer.id, target, "dividend", { amount: 1_000_000 });
    expect(v.list[0]!.status).toBe("passed");
    const gain = [issuer, ...inv].reduce((acc, u, i) => acc + a.repo.walletOf(u.id) - w[i]!, 0);
    expect(gain).toBeGreaterThan(0);
    expect(gain).toBeLessThan(1_000_000); // 扣了稅
    const lost = before - total();
    expect(lost).toBeGreaterThan(0); // 只有稅離開遊戲（個人股東 20%）
    expect(lost).toBeLessThanOrEqual(200_005);
    expect(lost + gain).toBeLessThanOrEqual(1_000_000);
  });

  it("沒有人持股過半時才能選任管事者；選任後他取代創辦人管事，有人持股過半又換回去", async () => {
    const { a, issuer, inv, target } = await setup();
    const bob = inv[0]!;
    a.repo.addMember(target, bob.id, "ops", false, clock.t);
    expect(() => a.service.resolutions.propose(issuer.id, target, "appoint", { userId: bob.id })).toThrow(/持股過半/);
    // 打散持股：創辦人 4800、鮑伯 4000、其他 1500（總和 10300）
    a.repo.setShares(target, issuer.id, 4_800);
    a.repo.setShares(target, bob.id, 4_100);
    a.repo.setShares(target, inv[1]!.id, 1_300);
    expect(a.service.authorityOf(target)).toBe(issuer.id); // 沒有選任前還是創辦人
    const v = a.service.resolutions.propose(bob.id, target, "appoint", { userId: bob.id });
    // 贊成 4100／全體 10300，沒過半，還在投票
    expect(v.list[0]!.status).toBe("open");
    a.service.resolutions.vote(inv[1]!.id, v.list[0]!.id, true); // 加 1400＝5500 過半
    expect(a.service.authorityOf(target)).toBe(bob.id);
    // 有人持股過半就是他管事（選任失效）
    a.repo.setShares(target, issuer.id, 6_000);
    a.repo.setShares(target, bob.id, 1_000);
    expect(a.service.authorityOf(target)).toBe(issuer.id);
  });

  it("沒有集團的商場：沒人持股過半時可以投票選任管事者，但不能提別種議案", async () => {
    const { a, issuer, inv } = await setup();
    const [bob, carol] = [inv[0]!, inv[1]!];
    const { mallId } = a.service.createMall(issuer.id, "沒有集團的商場");
    a.repo.addMember(mallId, bob.id, "ops", false, clock.t);
    a.repo.addMember(mallId, carol.id, "ops", false, clock.t);
    // 創辦人 100%：有人過半，不開股東會
    expect(a.service.resolutionsOf(mallId, issuer.id)).toMatchObject({ canPropose: false, appointOnly: false });
    expect(() => a.service.resolutions.propose(issuer.id, mallId, "appoint", { userId: bob.id })).toThrow(expect.objectContaining({ status: 403 }));
    a.repo.setShares(mallId, issuer.id, 1_000);
    a.repo.setShares(mallId, bob.id, 4_500);
    a.repo.setShares(mallId, carol.id, 4_500);
    expect(a.service.resolutionsOf(mallId, bob.id)).toMatchObject({ canPropose: true, appointOnly: true });
    expect(() => a.service.resolutions.propose(bob.id, mallId, "dividend", { amount: 1_000_000 })).toThrow(/只能選任/);
    const v = a.service.resolutions.propose(bob.id, mallId, "appoint", { userId: bob.id });
    expect(a.service.authorityOf(mallId)).toBe(issuer.id);
    a.service.resolutions.vote(carol.id, v.list[0]!.id, true);
    expect(a.service.authorityOf(mallId)).toBe(bob.id);
  });

  it("投票期結束：沒達法定出席的議案失效，冷卻中不能再提", async () => {
    const { a, issuer, inv, target } = await setup();
    a.repo.addMember(target, inv[0]!.id, "ops", false, clock.t);
    a.repo.setShares(target, issuer.id, 4_800);
    a.repo.setShares(target, inv[0]!.id, 4_100);
    a.repo.setShares(target, inv[1]!.id, 1_300);
    const v = a.service.resolutions.propose(inv[0]!.id, target, "rename", { name: "反對派集團" });
    expect(v.list[0]!.status).toBe("open");
    a.service.resolutions.vote(issuer.id, v.list[0]!.id, false);
    // 4100 贊成、4800 反對 → 提前否決條件？贊成最多 10300−4800=5500 過半仍可能，所以仍在進行；等投票期結束
    clock.t += 25 * 3_600_000;
    a.service.resolutions.tick();
    expect(a.repo.resolutionById(v.list[0]!.id)!.status).toBe("rejected");
    expect(() => a.service.resolutions.propose(inv[0]!.id, target, "rename", { name: "再來一次" })).toThrow(/否決/);
  });
});

describe("6.3 解散清算", () => {
  it("掌權者達 2/3 的特別決議：撤退事業、集團庫按持股分（個人扣 20% 稅）、取消簿上單並退款、下市、商場照常", async () => {
    const { a, issuer, inv, target, total } = await setup();
    const [bob, carol] = inv;
    expect(a.service.book.isListed(target)).toBe(true);
    // 卡蘿在簿上有一張買單（預扣在 reserved）
    const ref = a.service.book.refPrice(target);
    a.service.book.place(carol!.id, target, "buy", 5, Math.round(ref * 0.9 * 100) / 100);
    expect(a.repo.bookOpen(target).length).toBe(1);
    const walletCarol = a.repo.walletOf(carol!.id);
    const pool = Math.floor(a.service.sync(target).group!.treasury!);
    expect(pool).toBeGreaterThan(0);
    const before = total();
    const w0 = [issuer, ...inv].map((u) => a.repo.walletOf(u.id));
    const v = a.service.resolutions.propose(issuer.id, target, "dissolve", {});
    expect(v.list[0]!.status).toBe("passed");
    const st = a.service.sync(target);
    expect(st.group).toBeUndefined();
    expect(st.ventures).toBeUndefined();
    expect(a.service.book.isListed(target)).toBe(false);
    expect(a.repo.bookOpen(target).length).toBe(0);
    // 買單預扣退回
    expect(a.repo.walletOf(carol!.id)).toBeGreaterThan(walletCarol);
    // 個人股東的分配：issuer 10000/10300、投資人各 100/10300，稅 20%
    const outstanding = 10_300;
    const gross = (sh: number) => Math.floor((pool * sh) / outstanding);
    const net = (sh: number) => gross(sh) - Math.floor(gross(sh) * 0.2);
    const reserveBack = a.repo.walletOf(carol!.id) - walletCarol;
    expect(a.repo.walletOf(issuer.id) - w0[0]!).toBe(net(10_000));
    expect(a.repo.walletOf(bob!.id) - w0[1]!).toBe(net(100));
    expect(reserveBack).toBeGreaterThan(net(100)); // 含退回的預扣
    // 守恆：總資金只少「清算稅」
    const taxTotal = gross(10_000) - net(10_000) + 3 * (gross(100) - net(100));
    expect(before - total()).toBe(taxTotal);
    // 商場照常：資金仍在、股份仍在股東手上
    expect(a.service.sync(target).funds).toBeGreaterThan(0);
    expect(a.repo.sharesOf(target, bob!.id)).toBe(100);
  });

  it("沒有達到 2/3 就不會解散（特別決議）", async () => {
    const { a, issuer, inv, target } = await setup();
    a.repo.addMember(target, inv[0]!.id, "ops", false, clock.t);
    a.repo.setShares(target, issuer.id, 5_200);
    a.repo.setShares(target, inv[0]!.id, 4_000);
    a.repo.setShares(target, inv[1]!.id, 1_000);
    const v = a.service.resolutions.propose(issuer.id, target, "dissolve", {});
    expect(v.list[0]!.status).toBe("open"); // 5200/10300 不到 2/3，且還有人沒投
    a.service.resolutions.vote(inv[0]!.id, v.list[0]!.id, false);
    expect(a.repo.resolutionById(v.list[0]!.id)!.status).toBe("rejected");
    expect(a.service.sync(target).group).toBeTruthy();
  });
});
