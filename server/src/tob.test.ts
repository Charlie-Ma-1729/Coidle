import { afterEach, describe, expect, it } from "vitest";
import { IPO, TOB, TOB_ANNOUNCE_COST_RATE, WORLD_EPOCH_MS, corporateCost, invTaxStep, mergedShare, type MallState } from "@coidle/shared";
import { buildApp } from "./app";
import { calm } from "./testutil";

// 公開收購（TOB）：託管、按比例收、失敗／撤回的成本、友好需同意、擠出、鎖股與內線禁止期；全服資金只因手續費與公告成本減少。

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

/** 賣方課稅（今年第一筆）：股款 − 認購成本 */
const saleTax = (pay: number, basis: number) => invTaxStep({ net: 0, withheld: 0 }, pay - basis).tax;

/** 已上市商場：創辦人 alice 持 10,000 股，bob／carol／dave 各 100 股（IPO 認購）；收購方 eve 有 5B 錢包 */
async function setup() {
  clock.t = WORLD_EPOCH_MS + 60 * DAY;
  const a = buildApp({ config: { dbPath: ":memory:" }, now: () => clock.t });
  opened.push(a);
  const issuer = await reg(a, "alice");
  const inv = [await reg(a, "bob"), await reg(a, "carol"), await reg(a, "dave")];
  const eve = await reg(a, "eve");
  const target = a.service.createMall(issuer.id, "目標商場").mallId;
  const others = [...inv, eve].map((u, i) => a.service.createMall(u.id, `其他商場${i}`).mallId);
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
  a.repo.addCash(eve.id, 5_000_000_000);
  const offer = a.service.ipo.open(target, issuer.id, 300);
  for (const u of inv) a.service.ipo.order(u.id, offer.id, 100);
  a.service.ipo.settle(a.repo.ipoOfferById(offer.id)!);
  const mallIds = [target, ...others];
  const users = [issuer, ...inv, eve];
  const ipoFees = a.repo.ipoOfferById(offer.id)!.fees;
  /** 全服總資金：錢包＋商場現金＋託管＋手續費與公告成本（離開遊戲的） */
  const total = () => {
    let sum = a.repo.tobEscrowTotal() + a.repo.tobFeesTotal() + a.repo.bookReservedTotal() + a.repo.bookFeesTotal() + ipoFees;
    for (const u of users) sum += a.repo.walletOf(u.id);
    for (const m of mallIds) {
      const st = a.service.sync(m);
      sum += st.funds + (st.group?.treasury ?? 0);
    }
    return sum;
  };
  const ref = a.service.book.refPrice(target);
  const price = (premium: number) => Math.round(ref * (1 + premium) * 100) / 100;
  return { a, issuer, inv, eve, target, total, ref, price };
}

const sharesAll = (a: App, target: number, us: { id: number }[]) => us.reduce((s, u) => s + a.repo.sharesOf(target, u.id), 0);

describe("公開收購（TOB）", () => {
  it("敵意收購成立：託管預扣 → 按應賣股數收 → 賣方收股款、手續費離開遊戲、多的退回；總資金守恆", async () => {
    const { a, issuer, inv, eve, target, total, price } = await setup();
    const before = total();
    const p = price(0.2);
    const tob = a.service.tob.create(eve.id, target, "hostile", p, 400, 250);
    expect(a.repo.walletOf(eve.id)).toBe(5_000_000_000 - corporateCost(400, p).total);
    expect(total()).toBe(before); // 託管只是搬家
    const row = () => a.repo.tobById(tob.id)!;
    a.service.tob.advance(row(), row().opens_at); // 公告期滿 → open
    expect(row().status).toBe("open");
    inv.forEach((u) => a.service.tob.tender(u.id, tob.id, 100));
    expect(a.service.tob.list(inv[0]!.id)[0]!.tendered).toBe(300);
    const w0 = inv.map((u) => a.repo.walletOf(u.id));
    const taxes = inv.map((u) => saleTax(Math.floor(100 * p), a.repo.basisOf(target, u.id)!.cost));
    a.service.tob.advance(row(), row().closes_at);
    expect(row().status).toBe("completed");
    expect(row().bought).toBe(300);
    inv.forEach((u, i) => {
      expect(a.repo.sharesOf(target, u.id)).toBe(0);
      expect(taxes[i]!).toBeGreaterThan(0);
      expect(a.repo.walletOf(u.id) - w0[i]!).toBe(Math.floor(100 * p) - taxes[i]!);
    });
    expect(a.repo.sharesOf(target, eve.id)).toBe(300);
    expect(a.repo.tobEscrowTotal()).toBe(0);
    expect(total()).toBe(before);
    const paid = 3 * Math.floor(100 * p);
    expect(row().fees).toBe(Math.ceil(paid * 0.005) + taxes.reduce((x, y) => x + y, 0));
    expect(sharesAll(a, target, [issuer, ...inv, eve])).toBe(10_300);
  });

  it("沒達最低收購股數：失敗、託管退回；敵意扣預扣本金 0.5% 的公告成本、友好不扣", async () => {
    const { a, inv, eve, target, total, price } = await setup();
    const before = total();
    const p = price(0.15);
    const t1 = a.service.tob.create(eve.id, target, "hostile", p, 400, 350);
    const row = () => a.repo.tobById(t1.id)!;
    a.service.tob.advance(row(), row().opens_at);
    a.service.tob.tender(inv[0]!.id, t1.id, 100);
    a.service.tob.advance(row(), row().closes_at);
    expect(row().status).toBe("failed");
    expect(a.repo.sharesOf(target, inv[0]!.id)).toBe(100);
    expect(a.repo.sharesOf(target, eve.id)).toBe(0);
    const cost = Math.ceil(Math.ceil(400 * p) * TOB_ANNOUNCE_COST_RATE);
    expect(row().fees).toBe(cost);
    expect(total()).toBe(before);
    expect(a.repo.walletOf(eve.id)).toBe(5_000_000_000 - cost);

    // 撤回：友好不扣
    const t2 = a.service.tob.create(eve.id, target, "friendly", price(0.1), 200, 100);
    const w = a.repo.walletOf(eve.id);
    a.service.tob.withdraw(eve.id, t2.id);
    expect(a.repo.walletOf(eve.id)).toBe(w + corporateCost(200, price(0.1)).total);
    expect(a.repo.tobById(t2.id)!.fees).toBe(0);
    expect(a.repo.tobById(t2.id)!.status).toBe("withdrawn");
    expect(total()).toBe(before);
  });

  it("友好收購：公告期內目標商場管事的人沒同意就撤回、全額退回；同意後才進入收購期間", async () => {
    const { a, issuer, inv, eve, target, total, price } = await setup();
    const before = total();
    const t1 = a.service.tob.create(eve.id, target, "friendly", price(0.1), 200, 100);
    expect(() => a.service.tob.accept(inv[0]!.id, t1.id)).toThrow(/管事的人/);
    const row = () => a.repo.tobById(t1.id)!;
    a.service.tob.advance(row(), row().opens_at);
    expect(row().status).toBe("withdrawn");
    expect(row().fees).toBe(0);
    expect(total()).toBe(before);
    expect(a.repo.walletOf(eve.id)).toBe(5_000_000_000);

    const t2 = a.service.tob.create(eve.id, target, "friendly", price(0.1), 200, 100);
    // 友好邀請期間，目標方內部人不能出脫自家股票（掛賣、私下轉讓都擋）
    expect(() => a.service.book.place(issuer.id, target, "sell", 1, a.service.book.refPrice(target))).toThrow(/友好公開收購/);
    expect(() => a.service.offerShares(target, issuer.id, inv[0]!.id, 1)).toThrow(/友好公開收購/);
    a.service.tob.accept(issuer.id, t2.id);
    const row2 = () => a.repo.tobById(t2.id)!;
    a.service.tob.advance(row2(), row2().opens_at);
    expect(row2().status).toBe("open");
  });

  it("持股達 90% 擠出：少數股東按收購價被買走，總資金只減手續費", async () => {
    const { a, issuer, inv, eve, target, total, price } = await setup();
    const before = total();
    const p = price(0.25);
    const tob = a.service.tob.create(eve.id, target, "hostile", p, 10_300, 10_000);
    const row = () => a.repo.tobById(tob.id)!;
    a.service.tob.advance(row(), row().opens_at);
    a.service.tob.tender(issuer.id, tob.id, 10_000);
    a.service.tob.tender(inv[0]!.id, tob.id, 100);
    a.service.tob.tender(inv[1]!.id, tob.id, 100); // dave 沒應賣
    const dave0 = a.repo.walletOf(inv[2]!.id);
    const daveTax = saleTax(Math.floor(100 * p), a.repo.basisOf(target, inv[2]!.id)!.cost);
    a.service.tob.advance(row(), row().closes_at);
    expect(row().status).toBe("completed");
    expect(a.repo.sharesOf(target, inv[2]!.id)).toBe(0); // 被擠出
    expect(a.repo.walletOf(inv[2]!.id) - dave0).toBe(Math.floor(100 * p) - daveTax);
    // 大量持有揭露：收購方跨過 5%、創辦人跌破 5%
    const reports = a.repo.disclosuresSince(0, clock.t * 2).filter((d) => d.company === `m:${target}`);
    expect(reports.some((d) => d.holder === "eve" && d.kind === "cross")).toBe(true);
    expect(reports.some((d) => d.holder === "alice" && d.kind === "drop")).toBe(true);
    expect(a.repo.sharesOf(target, eve.id)).toBe(10_300);
    expect(row().bought).toBe(10_300);
    expect(total()).toBe(before);
    expect(a.repo.tobEscrowTotal()).toBe(0);
  });

  it("超額應賣：按上限比例收，總資金守恆；沒被收的股份仍在原持有人手上", async () => {
    const { a, inv, eve, target, total, price } = await setup();
    const before = total();
    const p = price(0.3);
    const tob = a.service.tob.create(eve.id, target, "hostile", p, 150, 100);
    const row = () => a.repo.tobById(tob.id)!;
    a.service.tob.advance(row(), row().opens_at);
    inv.forEach((u) => a.service.tob.tender(u.id, tob.id, 100)); // 300 > 150
    a.service.tob.advance(row(), row().closes_at);
    expect(row().status).toBe("completed");
    expect(row().bought).toBe(150);
    expect(inv.map((u) => a.repo.sharesOf(target, u.id)).reduce((x, y) => x + y, 0)).toBe(150);
    expect(a.repo.sharesOf(target, eve.id)).toBe(150);
    expect(total()).toBe(before);
  });

  it("擋下與鎖股：溢價不在範圍、同時只能一檔、錢包不夠、應賣的股不能再掛賣、收購期間收購方不能買賣、33.4% 只能走收購", async () => {
    const { a, issuer, inv, eve, target, price } = await setup();
    expect(() => a.service.tob.create(eve.id, target, "hostile", price(0.05), 100, 50)).toThrow(/溢價/);
    expect(() => a.service.tob.create(eve.id, target, "hostile", price(0.5), 100, 50)).toThrow(/溢價/);
    expect(() => a.service.tob.create(eve.id, target, "hostile", price(0.2), 100, 200)).toThrow(/最低收購股數/);
    expect(() => a.service.tob.create(eve.id, 99999, "hostile", price(0.2), 100, 50)).toThrow();
    const tob = a.service.tob.create(eve.id, target, "hostile", price(0.2), 200, 100);
    expect(() => a.service.tob.create(inv[0]!.id, target, "hostile", price(0.2), 100, 50)).toThrow(/已經有一檔/);
    const row = () => a.repo.tobById(tob.id)!;
    expect(() => a.service.tob.tender(inv[0]!.id, tob.id, 10)).toThrow(/不在收購期間/); // 還在公告期
    a.service.tob.advance(row(), row().opens_at);
    // 掛賣中的股不能應賣；應賣的股不能掛賣
    a.service.book.place(inv[1]!.id, target, "sell", 60, a.service.book.refPrice(target));
    expect(() => a.service.tob.tender(inv[1]!.id, tob.id, 100)).toThrow(/可應賣/);
    a.service.tob.tender(inv[0]!.id, tob.id, 100);
    expect(() => a.service.book.place(inv[0]!.id, target, "sell", 1, a.service.book.refPrice(target))).toThrow(/可賣的股數/);
    expect(() => a.service.tob.tender(eve.id, tob.id, 1)).toThrow(/收購方/);
    // 應賣的股不能私下轉走
    expect(() => a.service.offerShares(target, inv[0]!.id, issuer.id, 1)).toThrow(/已經應賣/);
    // 內線禁止期
    expect(() => a.service.book.place(eve.id, target, "buy", 1, a.service.book.refPrice(target))).toThrow(/收購期間/);
    // 錢包不夠
    a.repo.addCash(inv[2]!.id, -a.repo.walletOf(inv[2]!.id) + 1_000);
    expect(() => a.service.tob.create(inv[2]!.id, target, "hostile", price(0.2), 100, 50)).toThrow();
    // 33.4%：二級市場不能一路買上去（創辦人持股本來就過半，用 bob 試）
    void issuer;
  });

  it("持股超過 33.4% 不能在二級市場或認購買上去", async () => {
    const { a, inv, target } = await setup();
    const ref = a.service.book.refPrice(target);
    // bob 想買 4,000 股（> 33.4% × 10,300 ≈ 3,440）
    a.repo.addCash(inv[0]!.id, 5_000_000_000);
    expect(() => a.service.book.place(inv[0]!.id, target, "buy", 3_500, ref)).toThrow(/33\.4%/);
  });

  it("時程常數：公告期 1 遊戲日、收購期 7 遊戲日（真實時間）", () => {
    expect(TOB.announceMs).toBe(4 * 3_600_000);
    expect(TOB.openMs).toBe(28 * 3_600_000);
  });

  it("提價補預扣、延長最多兩次；總資金守恆", async () => {
    const { a, eve, target, total, price } = await setup();
    const before = total();
    const tob = a.service.tob.create(eve.id, target, "hostile", price(0.2), 400, 250);
    const row = () => a.repo.tobById(tob.id)!;
    expect(() => a.service.tob.extend(eve.id, tob.id)).toThrow(/收購期間/);
    expect(() => a.service.tob.raise(eve.id, tob.id, price(0.15))).toThrow(/高於/);
    expect(() => a.service.tob.raise(eve.id, tob.id, price(0.6))).toThrow(/不超過/);
    a.service.tob.raise(eve.id, tob.id, price(0.3));
    expect(row().escrow).toBe(corporateCost(400, price(0.3)).total);
    expect(total()).toBe(before);
    a.service.tob.advance(row(), row().opens_at);
    const end = row().closes_at;
    a.service.tob.extend(eve.id, tob.id);
    a.service.tob.extend(eve.id, tob.id);
    expect(row().closes_at).toBe(end + 2 * TOB.extendMs);
    expect(() => a.service.tob.extend(eve.id, tob.id)).toThrow(/最多/);
    a.service.tob.advance(row(), row().closes_at); // 沒人應賣 → 失敗退回
    expect(row().status).toBe("failed");
    expect(row().escrow).toBe(0);
    expect(total()).toBe(before);
  });

  it("毒藥丸：收購方以外的股東配股、只能發動一次、費用離開遊戲", async () => {
    const { a, issuer, inv, eve, target, total, price } = await setup();
    const tob = a.service.tob.create(eve.id, target, "hostile", price(0.2), 400, 250);
    const before = total();
    const shares0 = a.repo.totalSharesOf(target);
    expect(() => a.service.tob.pill(inv[0]!.id, tob.id)).toThrow(/管事/);
    const cost = a.service.tob.list(issuer.id)[0]!.pillCost!;
    expect(cost).toBeGreaterThan(0);
    a.service.tob.pill(issuer.id, tob.id);
    expect(a.repo.sharesOf(target, inv[0]!.id)).toBe(125);
    expect(a.repo.sharesOf(target, eve.id)).toBe(0);
    expect(a.repo.totalSharesOf(target)).toBe(shares0 + 75 + 2500);
    expect(total()).toBe(before);
    expect(() => a.service.tob.pill(issuer.id, tob.id)).toThrow(/發動過/);
  });

  it("白衣騎士：敵意收購中別人可出更高價的友好收購；同一股只能應賣一檔", async () => {
    const { a, inv, eve, target, total, price } = await setup();
    const knight = inv[0]!;
    a.repo.addCash(knight.id, 5_000_000_000);
    const before = total();
    const bad = a.service.tob.create(eve.id, target, "hostile", price(0.2), 400, 100);
    expect(() => a.service.tob.create(knight.id, target, "friendly", price(0.1), 100, 50)).toThrow(/高於/);
    const good = a.service.tob.create(knight.id, target, "friendly", price(0.3), 100, 50);
    a.repo.setTob(good.id, { status: "open" });
    a.service.tob.advance(a.repo.tobById(bad.id)!, a.repo.tobById(bad.id)!.opens_at);
    a.service.tob.tender(inv[1]!.id, bad.id, 60);
    expect(() => a.service.tob.tender(inv[1]!.id, good.id, 50)).toThrow(/只有 40/);
    a.service.tob.tender(inv[1]!.id, good.id, 40);
    expect(total()).toBe(before);
  });

  it("反壟斷：市占超過 35% 先審查；超過 50% 不准、全額退回", async () => {
    const { a, eve, target, total, price } = await setup();
    const before = total();
    const host = (a.service as unknown as { tob: { host: { marketShare: () => number } } }).tob.host;
    let share = 0.4;
    host.marketShare = () => share;
    const run = () => {
      const tob = a.service.tob.create(eve.id, target, "hostile", price(0.2), 400, 250);
      const row = () => a.repo.tobById(tob.id)!;
      a.service.tob.advance(row(), row().opens_at);
      expect(row().status).toBe("antitrust_review");
      a.service.tob.advance(row(), row().opens_at);
      return row;
    };
    const ok = run();
    expect(ok().status).toBe("open");
    a.service.tob.advance(ok(), ok().closes_at);
    const w0 = a.repo.walletOf(eve.id);
    const mid = total();
    share = 0.6;
    const no = run();
    expect(no().status).toBe("blocked");
    expect(a.repo.walletOf(eve.id)).toBe(w0);
    expect(total()).toBe(mid);
    expect(total()).toBe(before);
  });

  it("市占只算收購方原本就有同業商場的業態", () => {
    const e = [
      { key: "m:1", topCategory: "拉麵", revenue30: 40 },
      { key: "m:2", topCategory: "拉麵", revenue30: 20 },
      { key: "n:1", topCategory: "拉麵", revenue30: 40 },
    ];
    expect(mergedShare(e, ["m:2"], ["m:1"])).toBeCloseTo(0.6);
    expect(mergedShare(e, [], ["m:1"])).toBe(0);
  });
});
