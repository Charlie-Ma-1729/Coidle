import { afterEach, describe, expect, it } from "vitest";
import { CORP_BOOK, IPO, WORLD_EPOCH_MS, ceilTick, fillAmounts, floorTick, marketStatus, roundTick, type MallState } from "@coidle/shared";
import { buildApp } from "./app";
import { calm } from "./testutil";
import { NEW_MALL as newMallRules } from "@coidle/shared";

newMallRules.untilLevel = 0; // 這個檔案測的是一般股權規則；新商場限制見 newMall.test.ts

// 公司資金買賣玩家集團股份（docs/group-ma.md §10）：公允價帶、不買自己／關係人、10%／40%／每日額度、
// 成交守恆（錢包＋公司現金＋預扣＋手續費）、流通股不變、股利分給公司股東、保守估值。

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

/** 一座已上市的集團（alice）、三位投資人（bob、carol、dave）各持有 100 股；bob 的商場有 5 億現金當公司帳戶 */
async function setup() {
  clock.t = T0;
  const a = buildApp({ config: { dbPath: ":memory:" }, now: () => clock.t });
  opened.push(a);
  const issuer = await reg(a, "alice");
  const inv = [await reg(a, "bob"), await reg(a, "carol"), await reg(a, "dave")];
  const target = a.service.createMall(issuer.id, "發行商場").mallId;
  const made = inv.map((u, i) => a.service.createMall(u.id, `投資人商場${i}`));
  const others = made.map((m) => m.mallId);
  calm(a.service, target, ...others);
  a.repo.vouchAllMembers();
  const s = structuredClone(a.service.sync(target));
  s.level = 5;
  s.totalRevenue = 5_000_000_000;
  s.funds = 400_000_000;
  s.group = { name: "發行集團", foundedTick: s.tick - (IPO.minGroupDays + 10) * 288, treasury: 0 };
  s.ventures = { energy: { since: 0, assets: {}, prices: {}, xp: {}, hist: [], profit: 0 } } as MallState["ventures"]; // 旗下除商場外再有一個事業
  const day = Math.floor(s.tick / 288);
  s.reports = Array.from({ length: 7 }, (_, i) => ({ day: day - 7 + i, date: "", revenue: 10_000_000, rentIncome: 0, purchases: 0, fixed: 0, repairs: 0, profit: 1_000_000, groups: 0, units: 0, walkouts: 0, avgSat: {}, shops: [], localRep: { start: 0, end: 0 }, touristHeat: { start: 0, end: 0 }, events: [], headline: "", notes: [] })) as unknown as MallState["reports"];
  cacheOf(a).set(target, s);
  const bobMall = others[0]!;
  const sb = structuredClone(a.service.sync(bobMall));
  sb.funds = 500_000_000;
  cacheOf(a).set(bobMall, sb);
  for (const u of inv) a.repo.addCash(u.id, 50_000_000);
  const offer = a.service.ipo.open(target, issuer.id, 300);
  for (const u of inv) a.service.ipo.order(u.id, offer.id, 100);
  a.service.ipo.settle(a.repo.ipoOfferById(offer.id)!);
  const mallIds = [target, ...others];
  const rawFair = () => (a.service as unknown as { fairOf(id: number): { price: number; outstanding: number } }).fairOf(target);
  /** 公允價就近對齊呼値（限價單的價格要落在呼値上） */
  const fair = () => ({ ...rawFair(), price: roundTick(rawFair().price) });
  /** 全服總資金：錢包＋商場現金（含集團庫）＋買單預扣（個人與公司）＋已離開遊戲的手續費 */
  const total = () => {
    let sum = a.repo.bookReservedTotal() + a.repo.bookFeesTotal() + a.repo.ipoOfferById(offer.id)!.fees;
    for (const u of [issuer, ...inv]) sum += a.repo.walletOf(u.id);
    for (const m of mallIds) {
      const st = a.service.sync(m);
      sum += st.funds + (st.group?.treasury ?? 0);
    }
    return sum;
  };
  const funds = (id: number) => a.service.sync(id).funds;
  return { a, issuer, inv, target, bobMall, others, made, total, fair, rawFair, funds };
}

const outstandingOf = (a: App, id: number) => a.repo.totalSharesOf(id) - a.repo.treasuryOf(id);

describe("公司資金買賣玩家集團", () => {
  it("公司向個人買進：持倉、公司現金、流通股數不變、總資金只少手續費", async () => {
    const { a, inv, target, bobMall, total, fair, funds } = await setup();
    const [bob, carol] = inv;
    const price = fair().price;
    const before = total();
    const out = outstandingOf(a, target);
    const f0 = funds(bobMall);
    const wCarol = a.repo.walletOf(carol!.id);
    a.service.book.place(carol!.id, target, "sell", 40, price);
    a.service.book.place(bob!.id, target, "buy", 40, price, bobMall);
    const fa = fillAmounts(price, 40);
    expect(a.repo.mallPositionOf(bobMall, `m:${target}`)).toEqual({ shares: 40, costTotal: fa.amount + fa.buyFee });
    expect(a.repo.sharesOf(target, carol!.id)).toBe(60);
    expect(a.repo.walletOf(carol!.id) - wCarol).toBe(fa.amount - fa.sellFee);
    expect(f0 - funds(bobMall)).toBe(fa.amount + fa.buyFee); // 預扣多的已退回，只花股款加手續費
    expect(outstandingOf(a, target)).toBe(out); // 流通股數不因公司持股改變
    expect(a.repo.bookReservedTotal()).toBe(0);
    expect(total()).toBe(before);
    // 持股市價淨值進了估值（保守價）
    expect(a.service.sync(bobMall).holdMark ?? 0).toBeGreaterThan(0);
    // 成交紀錄帶公司那一方
    const last = a.repo.bookTradesSince(target, 0).at(-1)!;
    expect(last.shares).toBe(40);
  });

  it("擋下：不買自己、價格超出公允價帶、休市、每日額度、10% 上限、不是管事的人、測試商場", async () => {
    const { a, inv, target, bobMall, issuer, fair } = await setup();
    const [bob, carol] = inv;
    const fp = fair().price;
    // 不買自己集團（發行人用自己商場的公司資金）
    expect(() => a.service.book.place(issuer.id, target, "buy", 1, fp, target)).toThrow(/自己集團/);
    // 不是這座商場管事的人
    expect(() => a.service.book.place(carol!.id, target, "buy", 1, fp, bobMall)).toThrow();
    // 價格超出公允價帶（買單太高、賣單太低）
    a.service.book.place(carol!.id, target, "sell", 5, roundTick(fp * 1.1));
    expect(() => a.service.book.place(bob!.id, target, "buy", 1, ceilTick(fp * 1.06), bobMall)).toThrow(/公允價/);
    // 每日額度：公司現金 5 億的 2% ＝ 1000 萬；買 300 股 × 約 3.8 萬 ＞ 1000 萬
    expect(() => a.service.book.place(bob!.id, target, "buy", 300, fp, bobMall)).toThrow(/每個遊戲日/);
    // 10% 上限：流通股約 1 萬股 → 最多約 1000 股（額度先擋，改成直接用 corporateCap 的訊息驗：把現金調到 1000 億讓額度不是瓶頸）
    const sb = structuredClone(a.service.sync(bobMall));
    sb.funds = 100_000_000_000;
    cacheOf(a).set(bobMall, sb);
    expect(() => a.service.book.place(bob!.id, target, "buy", 1_100, fp, bobMall)).toThrow(/10%/);
    // 測試商場不能做
    a.repo.setSandbox(bobMall, true);
    expect(() => a.service.book.place(bob!.id, target, "buy", 1, fp, bobMall)).toThrow(/測試商場/);
    a.repo.setSandbox(bobMall, false);
    // 休市：公司資金只能在開市中下單
    clock.t = marketStatus(clock.t).nextCloseAt! + 60_000;
    expect(marketStatus(clock.t).open).toBe(false);
    expect(() => a.service.book.place(bob!.id, target, "buy", 1, fp, bobMall)).toThrow(/開市/);
  });

  it("撮合略過關係人：成員、離開者的個人單不和這家公司的單成交", async () => {
    const { a, inv, target, bobMall, made, fair } = await setup();
    const [bob, carol, dave] = inv;
    // carol 加入 bob 的商場 → 她是 bobMall 的關係人
    a.service.joinMall(made[0]!.inviteCode, carol!.id, "ops", 8);
    const price = fair().price;
    a.service.book.place(carol!.id, target, "sell", 20, price);
    a.service.book.place(bob!.id, target, "buy", 20, price, bobMall); // 想吃 carol 的賣單，但她是關係人 → 不成交
    expect(a.repo.mallPositionOf(bobMall, `m:${target}`).shares).toBe(0);
    expect(a.repo.sharesOf(target, carol!.id)).toBe(100);
    // 非關係人 dave 的賣單可以成交（bob 的買單還掛著，dave 掛賣就被吃）
    a.service.book.place(dave!.id, target, "sell", 20, price);
    expect(a.repo.mallPositionOf(bobMall, `m:${target}`).shares).toBe(20);
    expect(a.repo.sharesOf(target, dave!.id)).toBe(80);
  });

  it("取消公司買單：預扣退回公司現金；公司賣給個人：持倉歸零、損益進今天的投資損益", async () => {
    const { a, inv, target, bobMall, total, fair, funds } = await setup();
    const [bob, carol, dave] = inv;
    const fp = fair().price;
    const before = total();
    const f0 = funds(bobMall);
    // 低價掛買不成交 → 預扣
    const low = roundTick(fp * 0.9);
    const v = a.service.book.place(bob!.id, target, "buy", 10, low, bobMall);
    const mine = v.mine!.find((o) => o.ownerMall === bobMall)!;
    expect(f0 - funds(bobMall)).toBeGreaterThan(0);
    a.service.book.cancel(bob!.id, mine.id);
    expect(funds(bobMall)).toBe(f0);
    expect(total()).toBe(before);
    // 買 30 股再賣 30 股給 dave
    a.service.book.place(carol!.id, target, "sell", 30, fp);
    a.service.book.place(bob!.id, target, "buy", 30, fp, bobMall);
    expect(a.repo.mallPositionOf(bobMall, `m:${target}`).shares).toBe(30);
    a.service.book.place(bob!.id, target, "sell", 30, fp, bobMall);
    a.service.book.place(dave!.id, target, "buy", 30, fp);
    expect(a.repo.mallPositionOf(bobMall, `m:${target}`).shares).toBe(0);
    expect(a.repo.sharesOf(target, dave!.id)).toBe(130);
    expect(a.service.sync(bobMall).today.invest ?? 0).toBeLessThan(0); // 兩邊手續費 → 小虧
    expect(a.repo.bookReservedTotal()).toBe(0);
    expect(total()).toBe(before);
  });

  it("股利：公司股東那一份進公司現金（益金不算入），個人與公司合計不超過宣布金額", async () => {
    const { a, inv, issuer, target, bobMall, fair, funds } = await setup();
    const [bob, carol] = inv;
    const fp = fair().price;
    a.service.book.place(carol!.id, target, "sell", 100, fp);
    a.service.book.place(bob!.id, target, "buy", 100, fp, bobMall);
    const total = outstandingOf(a, target);
    const f0 = funds(bobMall);
    const pool = a.service.sync(target).funds + (a.service.sync(target).group?.treasury ?? 0);
    const r = a.service.declareDividend(target, issuer.id, 1_000_000);
    const corpGross = Math.floor((1_000_000 * 100) / total);
    expect(funds(bobMall) - f0).toBe(corpGross);
    expect(r.paid).toBeLessThanOrEqual(1_000_000);
    const after = a.service.sync(target).funds + (a.service.sync(target).group?.treasury ?? 0);
    expect(pool - after).toBe(r.paid);
    const st = a.service.sync(bobMall);
    expect(st.today.invest ?? 0).toBeGreaterThanOrEqual(corpGross);
    expect(st.today.investExempt ?? 0).toBeGreaterThan(0);
    expect(a.service.holdings(target).corporate?.[0]).toMatchObject({ mallId: bobMall, shares: 100 });
  });

  it("保守估值：持股市價用成交價與公允價較低者，拉抬成交價不會墊高公司估值", async () => {
    const { a, inv, target, bobMall, fair, rawFair } = await setup();
    const [bob, carol] = inv;
    const fp = fair().price;
    // 公司以公允價買 50 股；之後把最近成交價拉到 +12%（個人之間成交）
    a.service.book.place(carol!.id, target, "sell", 50, fp);
    a.service.book.place(bob!.id, target, "buy", 50, fp, bobMall);
    const hi = roundTick(fp * 1.12);
    a.service.book.place(carol!.id, target, "sell", 5, hi);
    a.service.book.place(inv[2]!.id, target, "buy", 5, hi);
    expect(a.repo.lastBookPrice(target)).toBe(hi);
    const mark = (a.service as unknown as { groupMarkPrice(id: number): number }).groupMarkPrice(target);
    expect(mark).toBeLessThanOrEqual(rawFair().price + 0.01);
    expect(CORP_BOOK.fairBandPct).toBe(0.05);
    expect(a.service.sync(bobMall).holdMark ?? 0).toBeGreaterThan(0);
  });
});

describe("串通抽錢的最壞情境", () => {
  it("夥伴賣給公司再買回：每一輪只漏約 9% 名目金額、每日額度擋在 2% 現金、總資金仍守恆，比走股利慢得多", async () => {
    const { a, inv, target, bobMall, total, fair, rawFair, funds } = await setup();
    const [bob, carol] = inv;
    const fp = fair().price;
    const buyPx = floorTick(rawFair().price * 1.05); // 公司買單的最高限價
    const sellPx = ceilTick(rawFair().price * 0.95); // 公司賣單的最低限價
    const n = 100;
    const before = total();
    const f0 = funds(bobMall);
    const w0 = a.repo.walletOf(carol!.id);
    let rounds = 0;
    let blocked = "";
    for (let i = 0; i < 20; i++) {
      try {
        a.service.book.place(carol!.id, target, "sell", n, buyPx); // 夥伴以最高價賣給公司
        a.service.book.place(bob!.id, target, "buy", n, buyPx, bobMall);
      } catch (e) {
        blocked = (e as Error).message;
        // 賣單可能已掛出：取消它，以免影響後面的對帳
        for (const o of a.service.book.view(target, carol!.id).mine ?? []) a.service.book.cancel(carol!.id, o.id);
        break;
      }
      a.service.book.place(bob!.id, target, "sell", n, sellPx, bobMall); // 公司以最低價賣回給夥伴
      a.service.book.place(carol!.id, target, "buy", n, sellPx);
      rounds++;
    }
    // 額度擋住了：公司現金 5 億的 2% ＝ 1000 萬，每輪買進約 380 萬 → 最多 2 輪
    expect(rounds).toBeGreaterThan(0);
    expect(rounds).toBeLessThanOrEqual(Math.ceil((f0 * CORP_BOOK.dailyPct) / (buyPx * n)));
    expect(blocked).toMatch(/每個遊戲日/);
    const leaked = a.repo.walletOf(carol!.id) - w0; // 夥伴多拿到的錢
    const companyLoss = f0 - funds(bobMall);
    const notional = buyPx * n * rounds;
    // 每輪漏出 ≈ (買價 − 賣價) − 四筆手續費；理論值約 9% 名目
    expect(leaked).toBeGreaterThan(0);
    expect(leaked / notional).toBeLessThan(0.1);
    expect(companyLoss).toBeGreaterThanOrEqual(leaked); // 公司少的比夥伴多拿的多（差額是離開遊戲的手續費）
    expect(leaked / f0).toBeLessThan(CORP_BOOK.dailyPct * 0.2); // 一個額度視窗最多漏公司現金的 0.4%
    expect(total()).toBe(before); // 總資金守恆（手續費計入 bookFeesTotal）
    expect(a.repo.mallPositionOf(bobMall, `m:${target}`).shares).toBe(0); // 兩邊都平倉，沒有殘留
  });
});
