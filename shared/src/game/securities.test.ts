import { describe, expect, it } from "vitest";
import { nextTenderState, tenderEventsFrom, isTenderTerminal, type TenderEvent, type TenderState, CORPORATE_FEE_RATE } from "./ma";
import { BURN, Ledger, TOB_ANNOUNCE_COST_RATE, allocate, escrowAccount, ipoSubscribe, payout, squeezeOut, tobReserve, tobSettle, type Account, type Move, type Order, type TobEnd, type TobTerms } from "./securities";

// 階段 6 的資金守恆（docs/group-ma.md §4.7、docs/equity.md 原則 4）：
// 全服總資金（錢包＋商場現金＋託管）在任何階段、任何結局都只會因手續費、稅與公告成本變少。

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
const ri = (r: () => number, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));

const sumOf = (ms: Move[], pred: (m: Move) => boolean) => ms.filter(pred).reduce((a, m) => a + m.amount, 0);

function scenario(r: () => number) {
  const holders = ri(r, 1, 8);
  const price = ri(r, 50, 5_000) / (r() < 0.5 ? 1 : 3); // 含小數價，檢驗零頭
  const maxShares = ri(r, 10, 5_000);
  const t: TobTerms = {
    offerId: `T${ri(r, 1, 999)}`,
    bidder: "m:1",
    price,
    maxShares,
    minShares: Math.max(1, Math.floor(maxShares * (0.1 + r() * 0.8))),
    kind: r() < 0.5 ? "friendly" : "hostile",
  };
  const orders: Order[] = Array.from({ length: holders }, (_, i) => ({ acct: `${r() < 0.5 ? "w" : "m"}:h${i}`, shares: ri(r, 0, Math.ceil((maxShares * 1.6) / holders)) }));
  return { t, orders };
}

function fund(t: TobTerms, orders: Order[]): Ledger {
  const init: Record<Account, number> = { [t.bidder]: 10_000_000_000 };
  for (const o of orders) init[o.acct] = 1_000;
  return new Ledger(init);
}

describe("分配（超額應賣／超額認購）", () => {
  it("總和 = min(總量, 上限)、每人不超過自己下的量、決定性", () => {
    const r = rng(11);
    for (let i = 0; i < 3_000; i++) {
      const orders: Order[] = Array.from({ length: ri(r, 1, 9) }, (_, k) => ({ acct: `w:${k}`, shares: ri(r, 0, 5_000) }));
      const cap = ri(r, 0, 12_000);
      const a = allocate(orders, cap);
      const total = orders.reduce((s, o) => s + o.shares, 0);
      expect([...a.values()].reduce((s, n) => s + n, 0), `case ${i}`).toBe(Math.min(total, cap));
      for (const o of orders) expect(a.get(o.acct) ?? 0).toBeLessThanOrEqual(o.shares);
      expect([...allocate(orders, cap)]).toEqual([...a]);
    }
  });
});

describe("TOB 結算守恆", () => {
  it("任何結局：全服總資金只因手續費與公告成本減少，託管歸零", () => {
    const r = rng(20261201);
    const ends: TobEnd[] = ["succeeded", "failed", "withdrawn", "blocked"];
    for (let i = 0; i < 4_000; i++) {
      const { t, orders } = scenario(r);
      const led = fund(t, orders);
      const before = led.total();
      expect(led.apply(`${t.offerId}:reserve`, tobReserve(t).moves)).toBe(true);
      expect(led.total()).toBe(before); // 託管只是搬家
      const end = ends[ri(r, 0, 3)]!;
      const s = tobSettle(t, end, end === "succeeded" ? orders : []);
      expect(led.apply(`${t.offerId}:settle`, s.moves), `case ${i}`).toBe(true);
      expect(led.get(escrowAccount(t.offerId)), `case ${i} ${s.outcome}`).toBe(0);
      expect(led.total() + led.burned, `case ${i}`).toBe(before);
      // 離開遊戲的只有手續費與公告成本
      const burn = sumOf(s.moves, (m) => m.to === BURN);
      const reserved = tobReserve(t).total;
      expect(burn).toBeLessThanOrEqual(Math.ceil(reserved * 0.02));
      if (s.outcome === "succeeded") {
        const paid = sumOf(s.moves, (m) => m.why === "tob_pay");
        expect(burn).toBe(Math.ceil(paid * CORPORATE_FEE_RATE));
        // 成立：總收股數 ≤ 上限，且每位賣方拿到的 ≤ 自己應賣的
        const got = [...s.accepted.values()].reduce((a, n) => a + n, 0);
        expect(got).toBeLessThanOrEqual(t.maxShares);
        expect(got).toBeGreaterThanOrEqual(t.minShares);
        for (const o of orders) expect(s.accepted.get(o.acct) ?? 0).toBeLessThanOrEqual(o.shares);
      }
    }
  });

  it("沒達最低股數的「成立」自動變失敗；友好失敗不扣成本、敵意只扣預扣本金的 0.5%", () => {
    const t: TobTerms = { offerId: "A", bidder: "m:1", price: 1_000, maxShares: 1_000, minShares: 500, kind: "hostile" };
    const orders: Order[] = [{ acct: "w:a", shares: 499 }];
    const led = new Ledger({ "m:1": 10_000_000, "w:a": 0 });
    const before = led.total();
    led.apply("A:r", tobReserve(t).moves);
    const s = tobSettle(t, "succeeded", orders);
    expect(s.outcome).toBe("failed");
    expect(s.accepted.size).toBe(0);
    led.apply("A:s", s.moves);
    expect(before - led.total()).toBe(Math.ceil(1_000 * 1_000 * TOB_ANNOUNCE_COST_RATE));
    expect(led.get("w:a")).toBe(0);

    const f = { ...t, offerId: "B", kind: "friendly" as const };
    const led2 = new Ledger({ "m:1": 10_000_000 });
    led2.apply("B:r", tobReserve(f).moves);
    led2.apply("B:s", tobSettle(f, "withdrawn").moves);
    expect(led2.get("m:1")).toBe(10_000_000);
    expect(led2.burned).toBe(0);
  });

  it("反壟斷不准：敵意也不扣任何成本", () => {
    const t: TobTerms = { offerId: "C", bidder: "m:1", price: 777, maxShares: 321, minShares: 100, kind: "hostile" };
    const led = new Ledger({ "m:1": 5_000_000 });
    led.apply("C:r", tobReserve(t).moves);
    led.apply("C:s", tobSettle(t, "blocked").moves);
    expect(led.get("m:1")).toBe(5_000_000);
    expect(led.burned).toBe(0);
  });

  it("冪等：同一組結算重複送達不會重複移動資金", () => {
    const r = rng(5);
    for (let i = 0; i < 300; i++) {
      const { t, orders } = scenario(r);
      const led = fund(t, orders);
      led.apply(`${t.offerId}:r`, tobReserve(t).moves);
      const s = tobSettle(t, "succeeded", orders);
      expect(led.apply(`${t.offerId}:s`, s.moves)).toBe(true);
      const snap = [led.total(), led.burned, led.get(t.bidder)];
      expect(led.apply(`${t.offerId}:s`, s.moves)).toBe(false);
      expect(led.apply(`${t.offerId}:r`, tobReserve(t).moves)).toBe(false);
      expect([led.total(), led.burned, led.get(t.bidder)]).toEqual(snap);
    }
  });

  it("現金不足時整組作廢，沒有任何資金移動", () => {
    const t: TobTerms = { offerId: "D", bidder: "m:1", price: 1_000, maxShares: 1_000, minShares: 1, kind: "friendly" };
    const led = new Ledger({ "m:1": 100 });
    expect(led.apply("D:r", tobReserve(t).moves)).toBe(false);
    expect(led.get("m:1")).toBe(100);
    expect(led.get(escrowAccount("D"))).toBe(0);
  });

  it("擠出：價格 = 收購價、零股向下取整、少數股東拿到不低於 floor(價×股)；總資金只減手續費", () => {
    const r = rng(77);
    for (let i = 0; i < 1_500; i++) {
      const price = ri(r, 10, 9_000) / 3;
      const t: TobTerms = { offerId: `S${i}`, bidder: "m:1", price, maxShares: 1, minShares: 1, kind: "hostile" };
      const minority: Order[] = Array.from({ length: ri(r, 1, 6) }, (_, k) => ({ acct: `w:m${k}`, shares: ri(r, 0, 3_000) }));
      const led = new Ledger({ "m:1": 1e10, ...Object.fromEntries(minority.map((o) => [o.acct, 0])) });
      const before = led.total();
      const moves = squeezeOut(t, minority);
      expect(led.apply(`S${i}`, moves)).toBe(true);
      expect(led.total() + led.burned).toBe(before);
      for (const o of minority) expect(led.get(o.acct)).toBe(Math.floor(o.shares * price) > 0 ? Math.floor(Math.floor(o.shares) * price) : 0);
      const paid = sumOf(moves, (m) => m.why === "squeeze_pay");
      expect(led.burned).toBe(Math.ceil(paid * CORPORATE_FEE_RATE));
    }
  });

  it("狀態機：任何走法到終結狀態，託管都能結清；終結後沒有事件、成立後不能撤回", () => {
    const r = rng(314);
    const endOf: Partial<Record<TenderState, TobEnd>> = { failed: "failed", withdrawn: "withdrawn", blocked: "blocked", completed: "succeeded" };
    let sawComplete = 0;
    for (let i = 0; i < 2_000; i++) {
      const { t, orders } = scenario(r);
      const led = fund(t, orders);
      const before = led.total();
      led.apply(`${t.offerId}:r`, tobReserve(t).moves);
      let st: TenderState = "announced";
      let steps = 0;
      while (!isTenderTerminal(st) && steps++ < 30) {
        const evs = tenderEventsFrom(st);
        // 成立後不能撤回
        if (st === "succeeded" || st === "squeezing") expect(evs).not.toContain("withdraw");
        const ev: TenderEvent = evs[ri(r, 0, evs.length - 1)]!;
        const nx = nextTenderState(st, ev);
        expect(nx).not.toBeNull();
        st = nx!;
      }
      if (!isTenderTerminal(st)) continue; // 在 open 一直 extend：服務層有次數上限，這裡不算
      expect(tenderEventsFrom(st)).toEqual([]);
      const s = tobSettle(t, endOf[st]!, orders);
      if (st === "completed") sawComplete++;
      expect(led.apply(`${t.offerId}:s`, s.moves)).toBe(true);
      expect(led.get(escrowAccount(t.offerId))).toBe(0);
      expect(led.total() + led.burned).toBe(before);
    }
    expect(sawComplete).toBeGreaterThan(0);
  });
});

describe("IPO 認購守恆", () => {
  it("投資人付的 = 發行方收的 + 手續費；超額按比例；配到的股數不超過釋出量", () => {
    const r = rng(42);
    for (let i = 0; i < 3_000; i++) {
      const price = ri(r, 100, 20_000) / (r() < 0.5 ? 1 : 7);
      const offered = ri(r, 10, 8_000);
      const orders: Order[] = Array.from({ length: ri(r, 1, 8) }, (_, k) => ({ acct: `w:i${k}`, shares: ri(r, 0, 6_000) }));
      const init: Record<Account, number> = { "m:9": 0 };
      for (const o of orders) init[o.acct] = 1e12;
      const led = new Ledger(init);
      const before = led.total();
      const { allocated, moves } = ipoSubscribe({ issuer: "m:9", price, offered }, orders);
      expect(led.apply(`ipo${i}`, moves), `case ${i}`).toBe(true);
      expect(led.total() + led.burned).toBe(before);
      const got = [...allocated.values()].reduce((a, n) => a + n, 0);
      expect(got).toBeLessThanOrEqual(offered);
      expect(led.get("m:9")).toBe(sumOf(moves, (m) => m.why === "ipo_proceeds"));
      expect(led.burned).toBe(sumOf(moves, (m) => m.why === "ipo_fee"));
      // 沒有人用比公開價更低的價拿到股份
      for (const [acct, n] of allocated) {
        expect(init[acct]! - led.get(acct)).toBeGreaterThanOrEqual(Math.ceil(n * price));
      }
    }
  });
});

describe("股利／REIT 租金分配守恆", () => {
  it("分出去 + 稅 + 留在發行方的零頭 = 原本的池；庫藏股不分；稅離開遊戲", () => {
    const r = rng(9);
    for (let i = 0; i < 3_000; i++) {
      const total = ri(r, 1_000, 200_000);
      const treasury = ri(r, 0, Math.floor(total * 0.3));
      const outstanding = total - treasury;
      const k = ri(r, 1, 7);
      const holders: Order[] = [];
      let left = outstanding;
      for (let h = 0; h < k; h++) {
        const n = h === k - 1 ? left : Math.floor(left * r() * 0.8);
        holders.push({ acct: `w:h${h}`, shares: n });
        left -= n;
      }
      const pool = ri(r, 1, 5_000_000_000);
      const led = new Ledger({ "m:5": pool, ...Object.fromEntries(holders.map((h) => [h.acct, 0])) });
      const before = led.total();
      const moves = payout("m:5", pool, total, holders);
      expect(led.apply(`div${i}`, moves)).toBe(true);
      expect(led.total() + led.burned).toBe(before);
      const out = sumOf(moves, (m) => m.from === "m:5");
      expect(out).toBeLessThanOrEqual(pool);
      expect(led.get("m:5")).toBe(pool - out);
      // 庫藏股那份留在發行方：最多只發出 outstanding/total
      expect(out).toBeLessThanOrEqual(Math.floor((pool * outstanding) / total) + holders.length);
    }
  });

  it("沒有持股人、池為 0、總股數為 0 都不移動任何資金", () => {
    expect(payout("m:1", 100, 1000, [])).toEqual([]);
    expect(payout("m:1", 0, 1000, [{ acct: "w:a", shares: 10 }])).toEqual([]);
    expect(payout("m:1", 100, 0, [{ acct: "w:a", shares: 10 }])).toEqual([]);
  });
});

describe("跨流程套利：怎麼繞都不賺", () => {
  it("商場 A 發行 → 玩家認購 → 玩家收股利 → 玩家被 TOB 收走：玩家淨額不會超過 發行方淨資產份額 + 溢價", () => {
    // 玩家付出 IPO 股款＋手續費，持股期間拿到稅後股利，最後以收購價賣出（再扣手續費由收購方負擔）。
    // 全程只有「發行方 → 玩家」「收購方 → 玩家」兩條外部資金來源，且各自在 Ledger 內守恆；
    // 這裡確認三段一起跑時，全服總資金仍只減不增。
    const r = rng(1234);
    for (let i = 0; i < 500; i++) {
      const price = ri(r, 100, 3_000);
      const offered = ri(r, 100, 2_000);
      const led = new Ledger({ "w:p": 1e12, "m:issuer": 1e9, "m:bidder": 1e12, "w:q": 1e12 });
      const before = led.total();
      const ipo = ipoSubscribe({ issuer: "m:issuer", price, offered }, [{ acct: "w:p", shares: offered }]);
      expect(led.apply(`ipo${i}`, ipo.moves)).toBe(true);
      const mine = ipo.allocated.get("w:p") ?? 0;
      expect(led.apply(`div${i}`, payout("m:issuer", ri(r, 1, 1_000_000), offered, [{ acct: "w:p", shares: mine }]))).toBe(true);
      const t: TobTerms = { offerId: `X${i}`, bidder: "m:bidder", price: price * (1 + r() * 0.4), maxShares: mine, minShares: 1, kind: "hostile" };
      expect(led.apply(`r${i}`, tobReserve(t).moves)).toBe(true);
      expect(led.apply(`s${i}`, tobSettle(t, "succeeded", [{ acct: "w:p", shares: mine }]).moves)).toBe(true);
      expect(led.total() + led.burned).toBe(before);
      expect(led.total()).toBeLessThanOrEqual(before);
      expect(led.get(escrowAccount(t.offerId))).toBe(0);
    }
  });
});
