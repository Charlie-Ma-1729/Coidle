import { afterEach, describe, expect, it } from "vitest";
import { BOOK, IPO, WORLD_EPOCH_MS, fillAmounts, marketStatus, matchOrder, priceBand, buyReserve, crossesOwn, roundTick, tickOf, floorTick, type BookOrder, type MallState } from "@coidle/shared";
import { buildApp } from "./app";
import { calm } from "./testutil";

// 玩家商場二級市場：每筆成交都是一位玩家付、另一位玩家收，只有兩邊手續費離開遊戲。

const DAY = 86_400_000;
/** 第一個開市中的時刻（從第 60 天往後找）；限價簿只在股市開市時成交 */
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

function rng(seed: number) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x / 0x1_0000_0000;
  };
}

async function reg(a: App, username: string) {
  const res = await a.app.inject({ method: "POST", url: "/api/auth/register", payload: { username, password: "password123", displayName: username } });
  const cookie = `coidle_sid=${res.cookies.find((x) => x.name === "coidle_sid")!.value}`;
  const me = (await a.app.inject({ method: "GET", url: "/api/me", headers: { cookie } })).json();
  return { id: me.user.id as number, cookie };
}

/** 一座已上市的商場：三位投資人各認購 100 股，現金 50M */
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
  s.totalRevenue = 2_000_000_000;
  s.funds = 400_000_000;
  s.group = { name: "發行集團", foundedTick: s.tick - (IPO.minGroupDays + 10) * 288, treasury: 0 }; // 上市主體是集團：募到的錢進集團庫
  s.ventures = { energy: { since: 0, assets: {}, prices: {}, xp: {}, hist: [], profit: 0 } } as MallState["ventures"]; // 旗下除商場外再有一個事業
  const day = Math.floor(s.tick / 288);
  s.reports = Array.from({ length: 7 }, (_, i) => ({ day: day - 7 + i, date: "", revenue: 10_000_000, rentIncome: 0, purchases: 0, fixed: 0, repairs: 0, profit: 1_000_000, groups: 0, units: 0, walkouts: 0, avgSat: {}, shops: [], localRep: { start: 0, end: 0 }, touristHeat: { start: 0, end: 0 }, events: [], headline: "", notes: [] })) as unknown as MallState["reports"];
  cacheOf(a).set(target, s);
  for (const u of inv) a.repo.addCash(u.id, 50_000_000);
  const offer = a.service.ipo.open(target, issuer.id, 300);
  for (const u of inv) a.service.ipo.order(u.id, offer.id, 100);
  a.service.ipo.settle(a.repo.ipoOfferById(offer.id)!);
  const mallIds = [target, ...others];
  /** 全服總資金：錢包＋商場現金＋買單預扣＋已離開遊戲的手續費（IPO＋二級市場） */
  const total = () => {
    let sum = a.repo.bookReservedTotal() + a.repo.bookFeesTotal() + a.repo.ipoOfferById(offer.id)!.fees;
    for (const u of [issuer, ...inv]) sum += a.repo.walletOf(u.id);
    for (const m of mallIds) {
      const st = a.service.sync(m);
      sum += st.funds + (st.group?.treasury ?? 0);
    }
    return sum;
  };
  return { a, issuer, inv, target, total, ref: roundTick(a.service.book.refPrice(target)) };
}

describe("撮合規則（純函式）", () => {
  const o = (id: number, userId: number, side: "buy" | "sell", price: number, remaining: number): BookOrder => ({ id, userId, side, price, remaining });
  it("價格優先、時間優先；成交價是掛單價；不吃自己的單", () => {
    const book = [o(1, 1, "sell", 105, 10), o(2, 2, "sell", 100, 10), o(3, 3, "sell", 100, 10), o(4, 9, "sell", 99, 50)];
    const r = matchOrder({ side: "buy", price: 105, remaining: 25, userId: 9 }, book);
    expect(r.fills).toEqual([
      { restingId: 2, price: 100, shares: 10 },
      { restingId: 3, price: 100, shares: 10 },
      { restingId: 1, price: 105, shares: 5 },
    ]);
    expect(r.left).toBe(0);
    expect(matchOrder({ side: "buy", price: 99, remaining: 5, userId: 7 }, book).fills.map((f) => f.restingId)).toEqual([4]);
    expect(matchOrder({ side: "sell", price: 120, remaining: 5, userId: 7 }, [o(5, 1, "buy", 100, 9)]).fills).toEqual([]);
    expect(crossesOwn({ side: "buy", price: 100, userId: 9 }, book)).toBe(true);
    expect(crossesOwn({ side: "buy", price: 98, userId: 9 }, book)).toBe(false);
  });
  it("預扣永遠夠付任何拆法的成交", () => {
    const r = rng(3);
    for (let i = 0; i < 5_000; i++) {
      const limit = Math.round((1 + r() * 5_000) * 100) / 100;
      const n = 1 + Math.floor(r() * 400);
      const pieces: number[] = [];
      let left = n;
      while (left > 0) {
        const k = 1 + Math.floor(r() * left);
        pieces.push(k);
        left -= k;
      }
      let spend = 0;
      for (const k of pieces) {
        const p = Math.round(limit * (0.9 + r() * 0.1) * 100) / 100;
        const a = fillAmounts(Math.min(p, limit), k);
        spend += a.amount + a.buyFee;
      }
      expect(spend, `${limit} x ${n}`).toBeLessThanOrEqual(buyReserve(limit, n));
    }
  });
});

describe("二級市場（含錢包與持股）", () => {
  it("一筆成交：賣方收股款扣手續費、買方付股款加手續費、股份移轉、總資金只少手續費", async () => {
    const { a, inv, target, total, ref } = await setup();
    expect(ref).toBeGreaterThan(0);
    const before = total();
    const [bob, carol] = inv;
    const price = roundTick(ref);
    a.service.book.place(bob!.id, target, "sell", 40, price);
    expect(total()).toBe(before);
    const wBob = a.repo.walletOf(bob!.id);
    const wCarol = a.repo.walletOf(carol!.id);
    a.service.book.place(carol!.id, target, "buy", 40, price);
    const f = fillAmounts(price, 40);
    expect(a.repo.walletOf(bob!.id) - wBob).toBe(f.amount - f.sellFee);
    expect(wCarol - a.repo.walletOf(carol!.id)).toBe(f.amount + f.buyFee);
    expect(a.repo.sharesOf(target, bob!.id)).toBe(60);
    expect(a.repo.sharesOf(target, carol!.id)).toBe(140);
    expect(total()).toBe(before);
    expect(a.repo.bookFeesTotal()).toBe(f.buyFee + f.sellFee);
    expect(a.repo.bookReservedTotal()).toBe(0);
    expect(a.service.book.refPrice(target)).toBe(price); // 參考價跟著最近成交
  });

  it("買單用更高的限價：照掛單價成交、多預扣的退回；取消退回剩下的預扣", async () => {
    const { a, inv, target, total, ref } = await setup();
    const before = total();
    const [bob, carol, dave] = inv;
    const ask = roundTick(ref * 1.02);
    const bidHigh = roundTick(ref * 1.08);
    a.service.book.place(bob!.id, target, "sell", 30, ask);
    a.service.book.place(dave!.id, target, "buy", 50, bidHigh); // 先吃 30，剩 20 掛著
    expect(a.repo.sharesOf(target, dave!.id)).toBe(130);
    const v = a.service.book.view(target, dave!.id);
    expect(v.mine).toHaveLength(1);
    expect(v.mine![0]!.remaining).toBe(20);
    expect(total()).toBe(before);
    a.service.book.cancel(dave!.id, v.mine![0]!.id);
    expect(a.repo.bookReservedTotal()).toBe(0);
    expect(total()).toBe(before);
    void carol;
  });


  it("休市只掛單不成交；開盤後 tick 才撮合，成交價是先掛的那張", async () => {
    const { a, inv, target, ref } = await setup();
    const [bob, carol] = inv;
    const wallets = () => a.repo.walletOf(bob!.id) + a.repo.walletOf(carol!.id);
    const before = wallets();
    const close = marketStatus(clock.t).nextCloseAt!;
    clock.t = close + 60_000; // 收盤後
    expect(marketStatus(clock.t).open).toBe(false);
    a.service.book.place(bob!.id, target, "sell", 40, ref);
    const v = a.service.book.place(carol!.id, target, "buy", 40, ref + tickOf(ref)); // 價格交叉，但休市不成交
    expect(v.marketOpen).toBe(false);
    expect(v.tier).toBe("グロース");
    expect(a.repo.sharesOf(target, bob!.id)).toBe(100);
    expect(a.repo.sharesOf(target, carol!.id)).toBe(100);
    a.service.book.tick(); // 休市中 tick 不動作
    expect(a.repo.sharesOf(target, carol!.id)).toBe(100);
    clock.t = marketStatus(clock.t).nextOpenAt + 60_000; // 下一次開盤
    expect(marketStatus(clock.t).open).toBe(true);
    a.service.book.tick();
    expect(a.repo.sharesOf(target, bob!.id)).toBe(60);
    expect(a.repo.sharesOf(target, carol!.id)).toBe(140);
    expect(a.service.book.view(target).last).toBe(ref); // 先掛的是賣單，成交價是賣單的價格
    expect(a.repo.bookReservedTotal()).toBe(0);
    expect(wallets() + a.repo.bookFeesTotal()).toBe(before); // 兩人錢包合計只少了離開遊戲的手續費
  });

  it("參考價是前一交易日收盤；限價區間 ±15%", async () => {
    const { a, inv, target, ref } = await setup();
    const [bob, carol] = inv;
    a.service.book.place(bob!.id, target, "sell", 10, ref);
    a.service.book.place(carol!.id, target, "buy", 10, ref); // 今天成交一筆
    clock.t = marketStatus(marketStatus(clock.t).nextOpenAt + 60_000).open ? marketStatus(clock.t).nextOpenAt + 60_000 : clock.t;
    const band = priceBand(a.service.book.refPrice(target));
    expect(band.max).toBe(floorTick(a.service.book.refPrice(target) * 1.15));
    expect(BOOK.bandPct).toBe(0.15);
  });

  it("走勢：1d 每筆成交一點、1m 每個遊戲日一根 OHLC；沒上市的不給", async () => {
    const { a, inv, target, ref } = await setup();
    const [bob, carol] = inv;
    a.service.book.place(bob!.id, target, "sell", 10, ref);
    a.service.book.place(carol!.id, target, "buy", 10, ref);
    a.service.book.place(bob!.id, target, "sell", 10, ref + tickOf(ref));
    a.service.book.place(carol!.id, target, "buy", 10, ref + tickOf(ref));
    const d1 = a.service.book.history(target, "1d");
    expect(d1.kind).toBe("intraday");
    expect(d1.points.map((p) => p.price)).toEqual([ref, ref + tickOf(ref)]);
    const m1 = a.service.book.history(target, "1m");
    expect(m1.kind).toBe("daily");
    expect(m1.points).toHaveLength(1);
    expect(m1.points[0]).toMatchObject({ open: ref, high: ref + tickOf(ref), low: ref, price: ref + tickOf(ref) });
    expect(() => a.service.book.history(99999, "1d")).toThrow(/還沒有上市/);
  });

  it("擋下：未上市、限價超出區間、自己對自己、超賣、錢包不夠、掛單過多、別人的單不能取消", async () => {
    const { a, inv, target, ref } = await setup();
    const [bob, carol] = inv;
    const band = priceBand(a.service.book.refPrice(target)); // 用伺服器自己的參考價：測試的 ref 取過呼値，可能和它差一檔
    expect(() => a.service.book.place(bob!.id, 99999, "buy", 1, ref)).toThrow();
    expect(() => a.service.book.place(bob!.id, target, "buy", 1, band.max + tickOf(band.max))).toThrow(/參考價/);
    expect(() => a.service.book.place(bob!.id, target, "sell", 101, ref)).toThrow(/可賣的股數/);
    a.service.book.place(bob!.id, target, "sell", 60, ref);
    expect(() => a.service.book.place(bob!.id, target, "sell", 41, ref)).toThrow(/可賣的股數/); // 已掛賣 60，只剩 40
    expect(() => a.service.book.place(bob!.id, target, "buy", 1, ref)).toThrow(/自己的掛單/);
    a.repo.addCash(carol!.id, -a.repo.walletOf(carol!.id));
    expect(() => a.service.book.place(carol!.id, target, "buy", 5, ref)).toThrow(/錢包不夠/);
    const o = a.service.book.view(target, bob!.id).mine![0]!;
    expect(() => a.service.book.cancel(carol!.id, o.id)).toThrow();
    for (let i = 0; i < BOOK.maxOpenPerMall - 1; i++) a.service.book.place(bob!.id, target, "sell", 1, ref);
    expect(() => a.service.book.place(bob!.id, target, "sell", 1, ref)).toThrow(/最多同時掛/);
  });

  it("隨機交易：三位投資人亂掛亂撤，每一步資金守恆、持股總數不變、預扣對得起來、錢包不為負", async () => {
    const { a, issuer, inv, target, total, ref } = await setup();
    const before = total();
    const r = rng(20261202);
    const sharesAll = () => inv.reduce((s, u) => s + a.repo.sharesOf(target, u.id), 0) + a.repo.sharesOf(target, issuer.id);
    const sharesStart = sharesAll();
    let trades = 0;
    for (let i = 0; i < 400; i++) {
      const u = inv[Math.floor(r() * inv.length)]!;
      const band = priceBand(a.service.book.refPrice(target));
      try {
        if (r() < 0.2) {
          const mine = a.service.book.view(target, u.id).mine ?? [];
          if (mine.length > 0) a.service.book.cancel(u.id, mine[Math.floor(r() * mine.length)]!.id);
        } else {
          const side = r() < 0.5 ? "buy" : "sell";
          const price = Math.round((band.min + r() * (band.max - band.min)) * 100) / 100;
          a.service.book.place(u.id, target, side, 1 + Math.floor(r() * 60), price);
        }
      } catch {
        // 被規則擋下（超賣、自己對自己、掛單過多…）：不該有任何資金移動
      }
      expect(total(), `step ${i}`).toBe(before);
      expect(sharesAll(), `step ${i}`).toBe(sharesStart);
      for (const x of inv) expect(a.repo.walletOf(x.id)).toBeGreaterThanOrEqual(0);
      // 買單的預扣不得為負、賣單不預扣
      for (const o of a.repo.bookOpen(target)) {
        expect(o.reserved).toBeGreaterThanOrEqual(0);
        if (o.side === "sell") expect(o.reserved).toBe(0);
      }
    }
    trades = a.repo.bookVolume(target, 0);
    expect(trades).toBeGreaterThan(0);
    // 全部取消後：預扣歸零、總資金不變
    for (const u of inv) for (const o of a.service.book.view(target, u.id).mine ?? []) a.service.book.cancel(u.id, o.id);
    expect(a.repo.bookReservedTotal()).toBe(0);
    expect(total()).toBe(before);
    void ref;
  });
});
