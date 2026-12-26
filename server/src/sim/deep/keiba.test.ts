import { describe, expect, it } from "vitest";
import { AUCTION_AFTER, FOAL_DAYS, auctionPrice, keibaDay, keibaOf, shopBuildCost, stallionFee, type GState, type MallState, ISSUES, rollIssues, vScale, VENUE_FOODS, stallDay } from "@coidle/shared";
import { keibaSim } from "./keiba";

const make = () => {
  const s = { funds: 100_000_000_000, today: { fixed: 0 } } as unknown as MallState;
  const v = { assets: { course: 1, stand: 4, farm: 2, stable: 3 }, prices: {}, profit: 0, deep: {} } as unknown as GState;
  keibaSim.act!(s, v, "keiba", "site", { pref: "埼玉県", name: "葦原", days: 78 }, 20000);
  return { s, v };
};
const act = (x: ReturnType<typeof make>, action: string, args: Record<string, unknown>, day = 20000) => keibaSim.act!(x.s, x.v, "keiba", action, args, day);

describe("賽馬事業的經營動作", () => {
  it("攤位一律招商；集團有同業態的自有品牌可以進駐，收入變多", () => {
    const x = make();
    const cat = VENUE_FOODS[0]!.id;
    expect(act(x, "shop", { slot: 0, op: "open", category: cat, mode: "direct" })).toBeNull();
    expect(keibaOf(x.v).shops![0]!.mode).toBe("lease");
    expect(act(x, "brand", { slot: 0, key: "food", brand: "d1" })).toBeTruthy();
    const all = keibaOf(x.v).shops!;
    const rent = stallDay(all[0]!, all, 20_000).revenue;
    ((x.s as unknown as { ventures?: Record<string, unknown> }).ventures ??= {}).food = { assets: {}, deep: { food: { brands: [{ dish: "d1", cat, name: "自家味", icon: "x", q: 60, sig: false, ver: 1, rarity: 50, made: 0 }] } } };
    expect(act(x, "brand", { slot: 0, key: "food", brand: "d1" })).toBeNull();
    const own = keibaOf(x.v).shops!;
    expect(own[0]!.brand?.name).toBe("自家味");
    expect(stallDay(own[0]!, own, 20_000).revenue).toBeGreaterThan(rent);
  });

  it("改版前開的自營攤位讀取時改成招商", () => {
    const x = make();
    (x.v.deep as { keiba: { shops: unknown } }).keiba.shops = [{ slot: 0, category: VENUE_FOODS[0]!.id, level: 1, mode: "direct", price: 1 }];
    const shop = keibaOf(x.v).shops![0]!;
    expect(shop.mode).toBe("lease");
    expect(shop.price).toBe(VENUE_FOODS[0]!.refPrice);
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
