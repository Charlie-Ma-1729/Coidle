import { afterEach, describe, expect, it } from "vitest";
import { IPO, WORLD_EPOCH_MS, corporateCost, ipoInvestorCap, ipoIssuerFee, type MallState } from "@coidle/shared";
import { buildApp } from "./app";
import { calm } from "./testutil";

// 玩家商場 IPO（一級市場）的資金守恆：錢包＋商場現金＋認購預扣＋手續費（離開遊戲）在任何階段都等於開始時的總額。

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
  const issuer = await reg(a, "alice");
  const inv = [await reg(a, "bob"), await reg(a, "carol"), await reg(a, "dave")];
  const target = a.service.createMall(issuer.id, "發行商場").mallId;
  const others = inv.map((u, i) => a.service.createMall(u.id, `投資人商場${i}`).mallId);
  calm(a.service, target, ...others);
  a.repo.vouchAllMembers();
  // 讓發行商場符合資格：等級、累計營業額、近 7 日都賺錢
  const s = structuredClone(a.service.sync(target));
  s.level = 5;
  s.totalRevenue = 2_000_000_000;
  s.funds = 400_000_000;
  s.group = { name: "發行集團", foundedTick: s.tick - (IPO.minGroupDays + 10) * 288, treasury: 0 }; // 上市主體是集團：分配制集團，募到的錢進集團庫（已設立滿 30 遊戲日）
  s.ventures = { energy: { since: 0, assets: {}, prices: {}, xp: {}, hist: [], profit: 0 } } as MallState["ventures"]; // 旗下除商場外再有一個事業
  const day = Math.floor(s.tick / 288);
  s.reports = Array.from({ length: 7 }, (_, i) => ({ day: day - 7 + i, date: "", revenue: 10_000_000, rentIncome: 0, purchases: 0, fixed: 0, repairs: 0, profit: 1_000_000, groups: 0, units: 0, walkouts: 0, avgSat: {}, shops: [], localRep: { start: 0, end: 0 }, touristHeat: { start: 0, end: 0 }, events: [], headline: "", notes: [] })) as unknown as MallState["reports"];
  cacheOf(a).set(target, s);
  for (const u of inv) a.repo.addCash(u.id, 50_000_000);
  const mallIds = [target, ...others];
  /** 全服總資金：所有錢包＋所有商場現金＋認購預扣（手續費離開遊戲，另外算） */
  const total = () => {
    let sum = a.repo.ipoReservedTotal();
    for (const u of [issuer, ...inv]) sum += a.repo.walletOf(u.id);
    for (const m of mallIds) {
      const st = a.service.sync(m);
      sum += st.funds + (st.group?.treasury ?? 0);
    }
    return sum;
  };
  return { a, issuer, inv, target, total };
}

describe("玩家商場 IPO（一級市場）", () => {
  it("開一檔 → 超額認購 → 按比例配售：總資金只因手續費變少，股數與持股對得起來", async () => {
    const { a, issuer, inv, target, total } = await setup();
    const before = total();
    const sharesBefore = a.repo.totalSharesOf(target);
    const offer = a.service.ipo.open(target, issuer.id, 300);
    expect(offer.price).toBeGreaterThan(0);
    expect(offer.cap).toBe(ipoInvestorCap(300));
    expect(total()).toBe(before);

    const asks = [120, 120, 100]; // 340 > 300：超額
    inv.forEach((u, i) => a.service.ipo.order(u.id, offer.id, asks[i]!));
    expect(total()).toBe(before); // 預扣只是搬家
    expect(a.service.ipo.list(inv[0]!.id)[0]!.ordered).toBe(340);

    const row = a.repo.ipoOfferById(offer.id)!;
    a.service.ipo.settle(row);

    const done = a.repo.ipoOfferById(offer.id)!;
    expect(done.status).toBe("done");
    expect(done.sold).toBe(300);
    expect(a.repo.ipoReservedTotal()).toBe(0);
    expect(a.repo.ipoOrdersOf(offer.id)).toHaveLength(0);
    expect(total() + done.fees).toBe(before);
    // fees = 各投資人配到的股款 × 0.5%（進位）＋ 發行人的發行費（募得金額 × 5%）
    const held = inv.map((u) => a.repo.sharesOf(target, u.id));
    expect(held.reduce((x, y) => x + y, 0)).toBe(300);
    expect(done.fees).toBe(held.reduce((acc, n) => acc + corporateCost(n, offer.price).fee, 0) + ipoIssuerFee(done.raised!));
    expect(done.fees).toBeGreaterThan(ipoIssuerFee(done.raised!));
    expect(done.raised).toBe(held.reduce((acc, n) => acc + corporateCost(n, offer.price).amount, 0));
    // 持股總和 + 庫藏股 = 已發行（新發 300 股）
    const holders = a.repo.holdingsOfMall(target).reduce((x, h) => x + h.shares, 0);
    expect(holders + a.repo.treasuryOf(target)).toBe(a.repo.totalSharesOf(target));
    expect(a.repo.totalSharesOf(target)).toBe(sharesBefore + 300);
    // 配售不偏袒：配到的不超過下單量
    held.forEach((n, i) => expect(n).toBeLessThanOrEqual(asks[i]!));
  });

  it("沒超額：照下單量配、多預扣的（含小數進位）退回；撤回與取消全額退款", async () => {
    const { a, issuer, inv, target, total } = await setup();
    const before = total();
    const offer = a.service.ipo.open(target, issuer.id, 300);
    a.service.ipo.order(inv[0]!.id, offer.id, 50);
    a.service.ipo.order(inv[0]!.id, offer.id, 60); // 改單：舊預扣先退回
    expect(total()).toBe(before);
    a.service.ipo.order(inv[1]!.id, offer.id, 40);
    a.service.ipo.withdraw(inv[1]!.id, offer.id);
    expect(a.repo.walletOf(inv[1]!.id)).toBe(50_000_000);
    a.service.ipo.settle(a.repo.ipoOfferById(offer.id)!);
    const done = a.repo.ipoOfferById(offer.id)!;
    expect(a.repo.sharesOf(target, inv[0]!.id)).toBe(60);
    expect(total() + done.fees).toBe(before);

    // 取消：全額退
    const s2 = setup();
    const t2 = await s2;
    const b2 = t2.total();
    const o2 = t2.a.service.ipo.open(t2.target, t2.issuer.id, 100);
    t2.a.service.ipo.order(t2.inv[0]!.id, o2.id, 30);
    t2.a.service.ipo.cancel(t2.target, t2.issuer.id, o2.id);
    expect(t2.total()).toBe(b2);
    expect(t2.a.repo.ipoOfferById(o2.id)!.status).toBe("cancelled");
  });

  it("冪等：同一檔結算兩次不會重複配售；沒有人認購就失敗、不動任何錢", async () => {
    const { a, issuer, inv, target, total } = await setup();
    const before = total();
    const offer = a.service.ipo.open(target, issuer.id, 100);
    a.service.ipo.order(inv[0]!.id, offer.id, 40);
    a.service.ipo.settle(a.repo.ipoOfferById(offer.id)!);
    expect(total() + a.repo.ipoOfferById(offer.id)!.fees).toBe(before);
    // 之後時間往前走、商場自己會營運，所以只比錢包與股數
    const walletSum = () => inv.reduce((x, u) => x + a.repo.walletOf(u.id), 0) + a.repo.ipoReservedTotal();
    const snap = [walletSum(), a.repo.sharesOf(target, inv[0]!.id), a.repo.totalSharesOf(target)];
    a.service.ipo.tick(); // 已結束的不會再被撿起來
    clock.t += IPO.windowMs + 1;
    a.service.ipo.tick();
    expect([walletSum(), a.repo.sharesOf(target, inv[0]!.id), a.repo.totalSharesOf(target)]).toEqual(snap);
    expect(a.repo.ipoOfferById(offer.id)!.status).toBe("done");

    // 冷卻後再開一檔、沒人認購
    clock.t += IPO.cooldownMs + 1;
    const o2 = a.service.ipo.open(target, issuer.id, 80);
    const b2 = walletSum();
    clock.t += IPO.windowMs + 1;
    a.service.ipo.settle(a.repo.ipoOfferById(o2.id)!);
    expect(a.repo.ipoOfferById(o2.id)!.status).toBe("failed");
    expect(walletSum()).toBe(b2);
  });

  it("掛牌用集團名，並帶出主力事業（只有商場時就是商場）；募到的錢進集團庫", async () => {
    const { a, issuer, inv, target } = await setup();
    const offer = a.service.ipo.open(target, issuer.id, 300);
    expect(offer.mallName).toBe("發行集團");
    expect(offer.mainBusiness).toBe("商場");
    a.service.ipo.order(inv[0]!.id, offer.id, 100);
    const funds = a.service.sync(target).funds;
    a.service.ipo.settle(a.repo.ipoOfferById(offer.id)!);
    const st = a.service.sync(target);
    expect(st.group!.treasury).toBeGreaterThan(0);
    expect(st.funds).toBe(funds);
    // 進集團庫的是「募得金額 − 發行費」
    const done = a.repo.ipoOfferById(offer.id)!;
    expect(st.group!.treasury).toBe(done.raised! - ipoIssuerFee(done.raised!));
  });

  it("擋下：內部人不能認購、超過單人上限、錢包不夠、重複開檔、冷卻、資格不足、測試商場", async () => {
    const { a, issuer, inv, target } = await setup();
    const offer = a.service.ipo.open(target, issuer.id, 300);
    expect(() => a.service.ipo.open(target, issuer.id, 100)).toThrow(/已經有一檔/);
    expect(() => a.service.ipo.order(issuer.id, offer.id, 10)).toThrow(/不能認購自己的新股/);
    expect(() => a.service.ipo.order(inv[0]!.id, offer.id, ipoInvestorCap(300) + 1)).toThrow(/單一投資人最多/);
    a.repo.addCash(inv[2]!.id, -a.repo.walletOf(inv[2]!.id));
    expect(() => a.service.ipo.order(inv[2]!.id, offer.id, 10)).toThrow(/錢包不夠/);
    expect(() => a.service.ipo.order(inv[0]!.id, offer.id, 0)).toThrow(/整數/);
    // 不是管事的人不能開／取消
    expect(() => a.service.ipo.cancel(target, inv[0]!.id, offer.id)).toThrow();
    a.service.ipo.cancel(target, issuer.id, offer.id);
    // 取消沒有成本，不算冷卻；真的發行成功之後才要隔 7 天
    const again = a.service.ipo.open(target, issuer.id, 100);
    a.service.ipo.order(inv[0]!.id, again.id, 10);
    a.service.ipo.settle(a.repo.ipoOfferById(again.id)!);
    expect(() => a.service.ipo.open(target, issuer.id, 100)).toThrow(/隔 7 天/);

    // 資格不足
    const t2 = await setup();
    const s = structuredClone(t2.a.service.sync(t2.target));
    const group = s.group;
    delete s.group; // 沒開集團：商場再大也不能發行
    cacheOf(t2.a).set(t2.target, s);
    expect(() => t2.a.service.ipo.open(t2.target, t2.issuer.id, 100)).toThrow(/設立集團/);
    s.group = group;
    expect(() => t2.a.service.ipo.open(t2.target, t2.issuer.id, 4_000)).toThrow(/最多釋出/);
    expect(() => t2.a.service.ipo.open(t2.target, t2.issuer.id, 10)).toThrow(/至少釋出/);
  });
});
