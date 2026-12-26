import { describe, expect, it } from "vitest";
import { AUCTION_AFTER, FOAL_DAYS, auctionPrice, keibaDay, keibaOf, shopBuildCost, stallionFee, type GState, type MallState, ISSUES, rollIssues, vScale } from "@coidle/shared";
import { keibaSim } from "./keiba";

const make = () => {
  const s = { funds: 100_000_000_000, today: { fixed: 0 } } as unknown as MallState;
  const v = { assets: { course: 1, stand: 4, farm: 2, stable: 3 }, prices: {}, profit: 0, deep: {} } as unknown as GState;
  keibaSim.act!(s, v, "keiba", "site", { pref: "埼玉県", name: "葦原", days: 78 }, 20000);
  return { s, v };
};
const act = (x: ReturnType<typeof make>, action: string, args: Record<string, unknown>, day = 20000) => keibaSim.act!(x.s, x.v, "keiba", action, args, day);

describe("賽馬事業的經營動作", () => {
  it("攤位：開店、升級、定價、撤店；非餐飲不能開", () => {
    const x = make();
    expect(act(x, "shop", { slot: 0, op: "open", category: "electronics" })).toBeTruthy();
    expect(act(x, "shop", { slot: 0, op: "open", category: "grocery" })).toBeNull();
    expect(x.s.funds).toBe(100_000_000_000 - shopBuildCost());
    expect(act(x, "shop", { slot: 0, op: "upgrade" })).toBeNull();
    expect(act(x, "price", { slot: 0, price: 0 })).toBeTruthy();
    expect(act(x, "restock", { slot: 0, qty: 7 })).toBeTruthy();
    expect(act(x, "restock", { slot: 0, qty: 100 })).toBeNull();
    expect(keibaOf(x.v).shops![0]!.stock).toBe(100);
    const withShop = keibaDay(x.v, 20000).revenue;
    expect(act(x, "shop", { slot: 0, op: "close" })).toBeNull();
    expect(keibaDay(x.v, 20000).revenue).toBeLessThan(withShop);
  });

  it("改版前開的攤位（沒有庫存欄位）也能定價和進貨", () => {
    const x = make();
    (x.v.deep as { keiba: { shops: unknown[] } }).keiba.shops = [{ slot: 0, category: "ramen", level: 1, mode: "direct", price: 1 }];
    expect(act(x, "price", { slot: 0, price: 1000 })).toBeNull();
    expect(act(x, "restock", { slot: 0, qty: 100 })).toBeNull();
    expect(keibaOf(x.v).shops![0]).toMatchObject({ price: 1000, stock: 100 });
  });

  it("開賽日狀況：付錢處理後消失；沒處理的到結算扣收入", () => {
    const x = make();
    const d = keibaOf(x.v);
    d.site!.days = 364;
    const issues = rollIssues(x.v, 20000);
    expect(issues.length).toBeGreaterThanOrEqual(2);
    (x.v.deep as { keiba: { issues: unknown } }).keiba.issues = issues;
    expect(act(x, "issue", { id: issues[0]!.id, option: "nope" })).toBeTruthy();
    const before = x.s.funds;
    const o = ISSUES[issues[0]!.kind].options[0]!;
    expect(act(x, "issue", { id: issues[0]!.id, option: o.id })).toBeNull();
    expect(before - x.s.funds).toBe(vScale(o.cost));
    expect(keibaOf(x.v).issues).toHaveLength(issues.length - 1);
  });

  it("配種受母馬數限制；成長完才能拍賣或寄養，之後交給名冊登記", () => {
    const x = make();
    expect(act(x, "breed", { stallion: "kurogane" })).toBeNull();
    expect(act(x, "breed", { stallion: "aozora" })).toBeNull();
    expect(act(x, "breed", { stallion: "aozora" })).toBeTruthy();
    const [a, b] = keibaOf(x.v).foals!;
    expect(a!.dam).not.toBe(b!.dam);
    expect(act(x, "foal", { id: a!.id, to: "auction" })).toBeTruthy();
    const before = x.s.funds;
    expect(act(x, "foal", { id: a!.id, to: "auction" }, 20000 + FOAL_DAYS)).toBeNull();
    expect(x.s.funds - before).toBe(auctionPrice(a!));
    expect(act(x, "foal", { id: b!.id, to: "keep" }, 20000 + FOAL_DAYS)).toBeNull();
    expect(keibaOf(x.v).outbox).toHaveLength(2);
    expect(keibaOf(x.v).homebred).toBe(1);
  });

  it("放著不管會自動拍賣；拍賣價不會遠高於配種費", () => {
    const x = make();
    act(x, "breed", { stallion: "tenma" });
    const f = keibaOf(x.v).foals![0]!;
    keibaSim.daily!(x.s, x.v, "keiba", { day: f.ready + AUCTION_AFTER } as never, { m: {} } as never);
    expect(keibaOf(x.v).foals).toHaveLength(0);
    expect(auctionPrice({ stallion: "tenma", quality: 1 })).toBeLessThanOrEqual(stallionFee("tenma") * 1.6);
  });

  it("停車與接駁不夠時，想來的人進不來", () => {
    const x = make();
    x.v.assets.stand = 15;
    const raceDay = Array.from({ length: 30 }, (_, i) => 20000 + i).find((d) => keibaDay(x.v, d).m.raceDay)!;
    const few = keibaDay(x.v, raceDay).m.crowd!;
    x.v.assets.parking = 12;
    x.v.assets.shuttle = 15;
    expect(few).toBe(6000);
    expect(keibaDay(x.v, raceDay).m.crowd!).toBeGreaterThan(few);
  });
});
