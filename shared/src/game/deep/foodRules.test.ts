import { describe, expect, it } from "vitest";
import type { GState } from "../ventureKit";
import { FOOD, foodDay, foodOf, foodSupplyMult, ingIndex, initFood, outletCostOf, qualityMult, rarityMult, rarityTierName, recallScore, startRarity, type FoodBrand } from "./foodRules";
import { STATIONS } from "../site/stations";

const D0 = Math.floor(Date.UTC(2027, 3, 1) / 86_400_000);
const brand = (q = 70, sig = true, ver = 0, i = 0): FoodBrand => ({ dish: `d${i}`, name: `品牌${i}`, icon: "🍱", q, sig, ver, rarity: startRarity(q, sig, ver), made: 0 });
const mk = (assets: Record<string, number>, patch: Partial<ReturnType<typeof foodOf>> = {}, price = 1): GState => {
  const v = { since: 0, assets, prices: { brand: price }, xp: {}, hist: [], profit: 0, deep: { food: {} } } as unknown as GState;
  v.focus = "brand";
  initFood(v);
  Object.assign(foodOf(v), patch);
  return v;
};
const ctx = (day: number) => ({ day, shops: 10, level: 8, groups: 1000 });
const mid = STATIONS.filter((s) => s.tier === "m" && s.type !== "air");
const outletsAt = (n: number, day = D0 - 100) => mid.slice(0, n).map((s) => ({ st: s.id, day }));

describe("外食・食品：品牌與稀有度", () => {
  it("沒有任何設施或沒有品牌：營收 0、不生產；有品牌＋工廠＋櫃位才有收入", () => {
    expect(foodDay(mk({}), ctx(D0))).toMatchObject({ revenue: 0, cost: 0 });
    expect(foodDay(mk({ plant: 1, shelf: 1 }), ctx(D0)).revenue).toBe(0);
    const ok = foodDay(mk({ plant: 1, shelf: 1 }, { brands: [brand()] }), ctx(D0));
    expect(ok.m.produced).toBeGreaterThan(0);
    expect(ok.revenue).toBeGreaterThan(0);
  });
  it("產量不超過工廠產能；停產＝0；加班 ×1.25", () => {
    const full = foodDay(mk({ plant: 1, shelf: 3 }, { brands: [brand()], aw: 90, rep: 100 }), ctx(D0));
    expect(full.m.produced).toBeLessThanOrEqual(FOOD.plantCap);
    expect(foodDay(mk({ plant: 1, shelf: 3 }, { brands: [brand()], run: 0 }), ctx(D0)).m.produced).toBe(0);
    const ot = foodDay(mk({ plant: 1, shelf: 3 }, { brands: [brand()], run: 2, aw: 90, rep: 100 }), ctx(D0));
    expect(ot.m.produced).toBeLessThanOrEqual(FOOD.plantCap * 1.25 + 1);
  });
  it("一座工廠專供一個品牌（產能被吃滿）：30 天稀有度約掉一級；多座同品牌掉得更快；分給多個品牌掉得慢", () => {
    const drop = (assets: Record<string, number>, brands: FoodBrand[]) => {
      const v = mk(assets, { brands, aw: 100, rep: 100 });
      const r0 = brands[0]!.rarity;
      for (let i = 0; i < 30; i++) foodDay(v, ctx(D0 + i));
      return r0 - foodOf(v).brands![0]!.rarity;
    };
    const one = drop({ plant: 1, shelf: 3 }, [brand()]);
    expect(one).toBeGreaterThan(15);
    expect(one).toBeLessThan(23);
    expect(drop({ plant: 3, shelf: 3 }, [brand()])).toBeGreaterThan(one);
    expect(drop({ plant: 1, shelf: 3 }, [brand(70, true, 0, 0), brand(70, true, 0, 1), brand(70, true, 0, 2)])).toBeLessThan(one);
  });
  it("稀有度越低價值越低；起始稀有度吃品質、招牌、精進；有下限", () => {
    expect(rarityMult(100)).toBeGreaterThan(rarityMult(50));
    expect(qualityMult(90)).toBeGreaterThan(qualityMult(50));
    expect(startRarity(80, true, 2)).toBeGreaterThan(startRarity(80, false, 0));
    expect(startRarity(100, true, 3)).toBe(100);
    const v = mk({ plant: 3, shelf: 3 }, { brands: [brand()], aw: 100, rep: 100 });
    for (let i = 0; i < 400; i++) foodDay(v, ctx(D0 + i));
    expect(foodOf(v).brands![0]!.rarity).toBeGreaterThanOrEqual(FOOD.rarityFloor);
    expect(rarityTierName(85)).toBe("傳說");
    expect(rarityTierName(10)).toBe("普通");
  });
  it("把最好的配方做到爛：沒有補稀有度的話，三年內日利潤明顯下滑", () => {
    const v = mk({ plant: 3, shelf: 3 }, { brands: [brand(85, true, 2)] });
    let y1 = 0;
    let y3 = 0;
    for (let i = 0; i < 1080; i++) {
      const r = foodDay(v, ctx(D0 + i));
      if (i < 360) y1 += r.revenue - r.cost;
      if (i >= 720) y3 += r.revenue - r.cost;
    }
    expect(y3).toBeLessThan(y1 * 0.9);
  });
});

describe("外食・食品：外食連鎖", () => {
  it("沒有品牌分店不營業；有品牌才有外食營收；停產（供貨不足）時滿足率與營收下降", () => {
    expect(foodDay(mk({ plant: 1, outlet: 2 }, { outlets: outletsAt(2) }), ctx(D0)).m.outletRev).toBe(0);
    const ok = foodDay(mk({ plant: 1, outlet: 2 }, { brands: [brand()], outlets: outletsAt(2) }), ctx(D0));
    expect(ok.m.outletRev).toBeGreaterThan(0);
    expect(ok.m.fill).toBeCloseTo(1);
    const stopped = foodDay(mk({ plant: 1, outlet: 12 }, { brands: [brand()], outlets: outletsAt(12), run: 0 }), ctx(D0));
    expect(stopped.m.fill).toBe(0);
    expect(stopped.m.outletRev).toBeLessThan(ok.m.outletRev! * 12 / 2);
  });
  it("分店越多，每間營收越被稀釋；開幕後有爬坡期；分店單價依站分級", () => {
    const per = (n: number) => foodDay(mk({ plant: 9, outlet: n }, { brands: [brand()], outlets: outletsAt(n) }), ctx(D0)).m.outletRev! / n;
    expect(per(8)).toBeLessThan(per(1));
    const fresh = foodDay(mk({ plant: 9, outlet: 1 }, { brands: [brand()], outlets: outletsAt(1, D0) }), ctx(D0)).m.outletRev!;
    expect(fresh).toBeLessThan(per(1));
    const xl = STATIONS.find((s) => s.tier === "xl")!;
    const sm = STATIONS.find((s) => s.tier === "s")!;
    expect(outletCostOf(1000, xl)).toBeGreaterThan(outletCostOf(1000, sm));
  });
});

describe("外食・食品：外部通路合約", () => {
  const day = D0;
  const withC = (chains: string[], assets: Record<string, number> = { plant: 2, shelf: 1 }) =>
    mk(assets, { brands: [brand()], aw: 90, rep: 80, outlets: assets.outlet ? outletsAt(assets.outlet) : [], contracts: chains.map((chain) => ({ chain, end: day + 60 })) });
  it("簽約的通路優先於櫃位拿貨並帶來營收；到期自動移除", () => {
    const base = foodDay(withC([]), ctx(day));
    const withCvs = foodDay(withC(["cvs"]), ctx(day));
    expect(withCvs.m.produced).toBeGreaterThan(base.m.produced!);
    expect(withCvs.revenue).toBeGreaterThan(base.revenue);
    const v = withC(["cvs"]);
    foodDay(v, ctx(day + 61));
    expect(foodOf(v).contracts).toHaveLength(0);
  });
  it("品牌稀有度低於通路門檻（海外通路 ≥60）：暫停收貨，沒有收入也不賠違約金", () => {
    const v = withC(["export"]);
    foodOf(v).brands![0]!.rarity = 30;
    foodDay(v, ctx(day));
    expect(foodOf(v).toContracts).toBe(0);
    expect(foodOf(v).contractFill).toBe(1);
    const w = withC(["export"]);
    foodOf(w).brands![0]!.rarity = 90;
    foodDay(w, ctx(day));
    expect(foodOf(w).toContracts).toBeGreaterThan(0);
  });
  it("產能不夠時合約缺貨：賠違約金、口碑下降、滿足率 < 1", () => {
    const a = withC(["cvs", "export", "ec"], { plant: 1, shelf: 0, outlet: 6 });
    const out = foodDay(a, ctx(day));
    expect(foodOf(a).contractFill).toBeLessThan(1);
    const noC = foodDay(withC([], { plant: 1, shelf: 0, outlet: 6 }), ctx(day));
    expect(out.cost).toBeGreaterThan(noC.cost);
    const b = withC(["cvs", "export", "ec"], { plant: 1, shelf: 0, outlet: 6 });
    for (let i = 0; i < 30; i++) foodDay(b, ctx(day + i));
    const c = withC([], { plant: 1, shelf: 0, outlet: 6 });
    for (let i = 0; i < 30; i++) foodDay(c, ctx(day + i));
    expect(foodOf(b).rep!).toBeLessThan(foodOf(c).rep!);
  });
});

describe("外食・食品：商場供貨、召回與行情", () => {
  it("供貨給自家商場：有品牌且商場有食品店才打折；折扣金額由事業負擔 70% 並在每日結算入成本、歸零", () => {
    expect(foodSupplyMult(undefined, true)).toBe(1);
    expect(foodSupplyMult({ mallOn: true }, false)).toBe(1);
    expect(foodSupplyMult({ mallOn: true }, true)).toBeCloseTo(1 - FOOD.mallDiscount);
    const v = mk({ plant: 1, shelf: 1 }, { brands: [brand()], link: 5, supplySaved: 100_000 });
    const base = foodDay(mk({ plant: 1, shelf: 1 }, { brands: [brand()], link: 5, supplySaved: 0 }), ctx(D0));
    const withSaved = foodDay(v, ctx(D0));
    expect(withSaved.cost - base.cost).toBeCloseTo(100_000 * FOOD.supplyBear, -1);
    expect(foodOf(v).supplySaved).toBe(0);
    expect(foodOf(v).mallOn).toBe(true);
  });
  it("召回風險分數：品管、加班、冷鏈倉庫", () => {
    const sc = (p: Partial<ReturnType<typeof foodOf>>) => recallScore(mk({}, p));
    expect(sc({ qa: 0 })).toBe(2);
    expect(sc({ qa: 0, run: 2 })).toBe(3);
    expect(sc({ qa: 0, synCold: 2 })).toBe(1);
    expect(sc({ qa: 1 })).toBe(1);
    expect(sc({ qa: 1, run: 2 })).toBe(2);
    expect(sc({ qa: 2, run: 2 })).toBe(0);
  });
  it("原料行情在 ±10% 內；所在區域倍率會改成本", () => {
    for (let d = 0; d < 200; d++) expect(Math.abs(ingIndex(D0 + d) - 1)).toBeLessThanOrEqual(FOOD.ingWave + 1e-9);
    const cost = (site: number) => foodDay(mk({ plant: 1, shelf: 3 }, { brands: [brand()], ingSite: site, aw: 90, rep: 100 }), ctx(D0)).cost;
    expect(cost(1.05)).toBeGreaterThan(cost(0.95));
  });
  it("跨事業接點：電子看板讓知名度成長更快；價格在 ×1 附近最好", () => {
    const aw = (ads: number) => {
      const v = mk({ plant: 1, shelf: 2 }, { brands: [brand()], synAds: ads });
      for (let i = 0; i < 30; i++) foodDay(v, ctx(D0 + i));
      return foodOf(v).aw!;
    };
    expect(aw(2)).toBeGreaterThan(aw(0));
    const net = (price: number) => {
      const v = mk({ plant: 2, shelf: 3 }, { brands: [brand()], outlets: outletsAt(3) }, price);
      let t = 0;
      for (let i = 0; i < 90; i++) {
        const r = foodDay(v, ctx(D0 + i));
        t += r.revenue - r.cost;
      }
      return t;
    };
    expect(net(1)).toBeGreaterThan(net(0.8));
    expect(net(1)).toBeGreaterThan(net(1.4));
  });
});
