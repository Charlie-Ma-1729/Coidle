import { ventureCapexMult } from "../economy";
import "../testDurations";
import { describe, expect, it } from "vitest";
import { powerPrice } from "../ventureSpecs";
import { RANK_UP, bidSet, certSell, energyDaily, ppaQuote, ppaSign, rankUp, initEnergyDeep, siteApply, unitBuild, unitSell, gridApply, setRoute, fitPriceNow, type EnergyEnv } from "./energyCore";
import { SITES, BRANDS } from "./energyPool";
import { priceCurves, worldEps, genHourly } from "./energyPrice";
import { BALANCE } from "./energyTypes";
import { WORLD_ENTITIES, validateRegistry, worldEntity } from "../world/entities";

const START = Math.floor(Date.UTC(2027, 3, 1) / 86_400_000);
const SALT = 0xabc123;

function walletEnv(cash0: number, seed = 1, salt = SALT): EnergyEnv & { cashNow: () => number } {
  let cash = cash0;
  return { seed, salt, cash: () => cash, pay: (n) => void (cash -= n), credit: (n) => void (cash += n), cashNow: () => cash };
}

describe("電力價格（逐小時）", () => {
  it("24 小時均價 ≈ powerPrice × (1+ε)（取下限前）；長期 ε 期望值 ≈ 0", () => {
    let epsSum = 0;
    for (let d = START; d < START + 360; d++) {
      const pc = priceCurves(d, SALT);
      const mean = pc.spot.reduce((p, x) => p + x, 0) / 24;
      const want = powerPrice(d) * (1 + pc.eps);
      expect(Math.abs(mean / want - 1)).toBeLessThan(0.03);
      expect(Math.min(...pc.spot)).toBeGreaterThanOrEqual(1);
      expect(Math.abs(pc.eps)).toBeLessThanOrEqual(BALANCE.epsAmp + 1e-9);
      epsSum += pc.eps;
    }
    expect(Math.abs(epsSum / 360)).toBeLessThan(0.005);
  });
  it("世界鹽不同，價格就不同（client 沒有鹽，算不出真實價）；同鹽同日完全相同", () => {
    const a = priceCurves(START + 10, 1);
    const b = priceCurves(START + 10, 2);
    expect(a.spot).not.toEqual(b.spot);
    expect(priceCurves(START + 10, 1)).toEqual(a);
    expect(worldEps(START + 10, 1)).toBe(a.eps);
  });
  it("傍晚尖峰高於午間低谷", () => {
    let evening = 0;
    let noon = 0;
    for (let d = START; d < START + 120; d++) {
      const pc = priceCurves(d, SALT);
      evening += pc.da[18]!;
      noon += pc.da[12]!;
    }
    expect(evening).toBeGreaterThan(noon);
  });
});

describe("發電", () => {
  const site = SITES.find((s) => s.id === "s_koga")!;
  it("太陽能夜間為 0、白天為正；颱風天風力停機", () => {
    const a = genHourly("solar", 4, START + 40, { seed: 1, site, age: 0, degrade: 0, out: 1 });
    expect(a[0]).toBe(0);
    expect(a.reduce((p, x) => p + x, 0)).toBeGreaterThan(0);
    const wind = SITES.find((s) => s.id === "s_kirigamine")!;
    let stormDays = 0;
    for (let d = START; d < START + 360; d++) {
      const w = genHourly("wind", 4, d, { seed: 1, site: wind, age: 0, degrade: 0, out: 1 });
      if (w.every((x) => x === 0)) stormDays++;
    }
    expect(stormDays).toBeGreaterThan(0);
  });
  it("劣化：運轉越久發得越少", () => {
    const sumOf = (age: number) => genHourly("solar", 4, START + 40, { seed: 1, site, age, degrade: 0.01, out: 1 }).reduce((p, x) => p + x, 0);
    expect(sumOf(360)).toBeLessThan(sumOf(0));
  });
});

describe("核心動作與每日結算", () => {
  const setup = (cash: number) => ({ env: walletEnv(cash), e: { ...initEnergyDeep(), noEvents: true } });
  it("開辦的狀態可序列化，沒有場址也能結算", () => {
    const { env, e } = setup(1e9);
    expect(JSON.parse(JSON.stringify(e))).toEqual(e);
    const d = energyDaily(e, env, START);
    expect(d.revenue).toBe(0);
    expect(d.genTotal).toBe(0);
  });
  it("決定性：存檔再讀回來繼續，與不中斷結果完全相同", () => {
    const build = () => {
      const { env, e } = setup(1e9);
      e.rank = 3;
      expect(siteApply(e, env, { pool: "s_koga" }, START)).toBeNull();
      expect(unitBuild(e, env, { site: "s_koga", type: "solar", n: 6 }, START)).toBeNull();
      expect(gridApply(e, env, { site: "s_koga", tier: 1, firm: false }, START)).toBeNull();
      return { env, e };
    };
    const a = build();
    for (let d = START; d < START + 120; d++) energyDaily(a.e, a.env, d);
    const b = build();
    let bs = b.e;
    for (let d = START; d < START + 60; d++) energyDaily(bs, b.env, d);
    bs = JSON.parse(JSON.stringify(bs));
    for (let d = START + 60; d < START + 120; d++) energyDaily(bs, b.env, d);
    expect(JSON.parse(JSON.stringify(bs))).toEqual(JSON.parse(JSON.stringify(a.e)));
  });
  it("資金守恆：現金變化 ＝ 開工款 + Σ(營收 − 現金成本 − 之後付的里程碑)", () => {
    const { env, e } = setup(1e10);
    e.rank = 3;
    const start = env.cashNow();
    siteApply(e, env, { pool: "s_koga" }, START);
    unitBuild(e, env, { site: "s_koga", type: "solar", n: 6 }, START);
    const upfront = start - env.cashNow();
    let flow = 0;
    for (let d = START; d < START + 200; d++) {
      const day = energyDaily(e, env, d); // 里程碑付款已在 energyDaily 裡直接 pay
      flow += day.revenue - day.cashCost; // 營收與成本由呼叫端（server）入帳
      env.credit(day.revenue - day.cashCost);
    }
    const u = e.sites[0]!.units[0]!;
    expect(e.sites[0]!.builds.length).toBe(0);
    // 總資本支出（土地 + 機組）= 開始現金 − 結束現金 + 營運淨額
    const capexTotal = start - env.cashNow() + flow;
    expect(capexTotal).toBeCloseTo(SITES.find((s) => s.id === "s_koga")!.land + u.capex, 3);
    expect(upfront).toBeGreaterThan(0);
  });
  it("現金不足就停工（不取消、不透支）：里程碑付不出來，工期順延", () => {
    const { env, e } = setup(1_200_000_000);
    e.rank = 3;
    siteApply(e, env, { pool: "s_koga" }, START);
    expect(unitBuild(e, env, { site: "s_koga", type: "solar", n: 8 }, START)).toBeNull();
    env.pay(env.cashNow()); // 把現金抽乾
    for (let d = START; d < START + 30; d++) energyDaily(e, env, d);
    expect(e.sites[0]!.units.length).toBe(0);
    expect(e.sites[0]!.builds[0]!.stalled).toBeGreaterThan(0);
    expect(env.cashNow()).toBe(0);
    env.credit(1e9);
    for (let d = START + 30; d < START + 80; d++) energyDaily(e, env, d);
    expect(e.sites[0]!.units.length).toBe(1);
  });
  it("規則檢查：槽位、rank、廠牌、重複場址", () => {
    const { env, e } = setup(1e10);
    expect(siteApply(e, env, { pool: "s_koga" }, START)).toBeNull();
    expect(siteApply(e, env, { pool: "s_koga" }, START)).toMatch(/已經/);
    expect(siteApply(e, env, { pool: "s_kitashio" }, START)).toMatch(/最多/); // rank 0：1 個場址
    expect(unitBuild(e, env, { site: "s_koga", type: "wind", n: 1 }, START)).toMatch(/不能蓋|rank/);
    expect(unitBuild(e, env, { site: "s_koga", type: "solar", n: 5 }, START)).toMatch(/rank 0/);
    expect(unitBuild(e, env, { site: "s_koga", type: "solar", n: 2, brand: "co:volt_cube" }, START)).toMatch(/廠牌/);
    expect(unitBuild(e, env, { site: "nope", type: "solar", n: 1 }, START)).toMatch(/沒有這個場址/);
    expect(unitBuild(e, env, { site: "s_koga", type: "solar", n: 1.5 }, START)).toMatch(/數量/);
  });
  it("地熱探勘成敗在申請時決定（同鹽同結果），失敗的場址蓋不了地熱", () => {
    const outcomes = new Set<boolean>();
    for (let salt = 1; salt < 40; salt++) {
      const env = walletEnv(1e10, 1, salt);
      const e = { ...initEnergyDeep(), noEvents: true };
      e.rank = 5;
      siteApply(e, env, { pool: "s_jigoku" }, START);
      const ok = e.sites[0]!.geoOk!;
      outcomes.add(ok);
      const err = unitBuild(e, env, { site: "s_jigoku", type: "geo", n: 1 }, START + 80);
      expect(err === null).toBe(ok);
    }
    expect(outcomes.size).toBe(2);
  });
  it("FIT：價格鎖定 360 天；期間不能換；現行價每季遞減有地板", () => {
    const { env, e } = setup(1e10);
    e.rank = 3;
    siteApply(e, env, { pool: "s_koga" }, START);
    unitBuild(e, env, { site: "s_koga", type: "solar", n: 4 }, START);
    expect(setRoute(e, { site: "s_koga", route: "fit" }, START)).toBeNull();
    expect(setRoute(e, { site: "s_koga", route: "fit" }, START + 5)).toMatch(/FIT/);
    let fit = 0;
    for (let d = START; d < START + 40; d++) fit += energyDaily(e, env, d).sold.fit;
    expect(fit).toBeGreaterThan(0);
    expect(fitPriceNow("solar", START + 800)).toBeLessThan(fitPriceNow("solar", START));
    expect(fitPriceNow("solar", START + 99999)).toBeGreaterThanOrEqual(BALANCE.fit.solar * BALANCE.fitFloor - 1e-9);
  });
  it("賣出只退一部分，來回沒有套利", () => {
    const { env, e } = setup(1e10);
    e.rank = 3;
    siteApply(e, env, { pool: "s_koga" }, START);
    unitBuild(e, env, { site: "s_koga", type: "solar", n: 4 }, START);
    for (let d = START; d < START + 20; d++) energyDaily(e, env, d);
    const before = env.cashNow();
    expect(unitSell(e, env, { site: "s_koga", type: "solar", n: 2 })).toBeNull();
    const refund = env.cashNow() - before;
    expect(refund).toBeGreaterThan(0);
    expect(refund).toBeLessThanOrEqual(BALANCE.unit.solar.capex * ventureCapexMult("energy") * 2 * BALANCE.refund + 1);
  });
});

describe("世界登記簿（廠牌企業）", () => {
  it("廠牌的企業都在登記簿，且登記簿通過健檢", () => {
    for (const b of BRANDS) expect(worldEntity(b.entity), b.entity).toBeDefined();
    expect(validateRegistry(WORLD_ENTITIES)).toEqual([]);
  });
});

describe("第二期：PPA、FIP、日前競標、証書、升級", () => {
  const ready = (rank = 4) => {
    const env = walletEnv(1e10);
    const e = { ...initEnergyDeep(), noEvents: true };
    e.rank = rank;
    siteApply(e, env, { pool: "s_koga" }, START);
    unitBuild(e, env, { site: "s_koga", type: "solar", n: 8 }, START);
    gridApply(e, env, { site: "s_koga", tier: 1, firm: false }, START);
    for (let d = START; d < START + 30; d++) energyDaily(e, env, d);
    return { env, e };
  };
  it("PPA：規則檢查（rank、占比、期間、重複），報價在公平價附近", () => {
    const { e } = ready();
    const d = START + 30;
    expect(ppaSign(e, { site: "s_koga", buyer: "nope", share: 0.3, term: 360 }, d)).toMatch(/買家/);
    expect(ppaSign(e, { site: "s_koga", buyer: "g:hokurei_rail", share: 0.95, term: 360 }, d)).toMatch(/占比/);
    expect(ppaSign(e, { site: "s_koga", buyer: "g:hokurei_rail", share: 0.3, term: 10 }, d)).toMatch(/期間/);
    expect(ppaSign(e, { site: "s_koga", buyer: "g:hokurei_rail", share: 0.3, term: 360 }, d)).toBeNull();
    expect(ppaSign(e, { site: "s_koga", buyer: "g:hokurei_rail", share: 0.3, term: 360 }, d)).toMatch(/已有合約/);
    expect(ppaSign(e, { site: "s_koga", buyer: "co:shirasagi_univ", share: 0.6, term: 360 }, d)).toMatch(/超過上限/);
    const q = ppaQuote("g:hokurei_rail", e.sites[0]!, d, 360)!;
    expect(q).toBeGreaterThan(14);
    expect(q).toBeLessThan(22);
    expect(e.contracts![0]!.price).toBe(q);
    const low = { ...initEnergyDeep(), noEvents: true };
    expect(low.rank).toBe(0);
  });
  it("PPA 到期後自動移除；有 PPA 的日子營收分項有 ppa", () => {
    const { env, e } = ready();
    ppaSign(e, { site: "s_koga", buyer: "g:hokurei_rail", share: 0.5, term: 180 }, START + 30);
    const day = energyDaily(e, env, START + 31);
    expect(day.rev!.ppa).toBeGreaterThan(0);
    expect(day.sold.ppa!).toBeGreaterThan(0);
    for (let d = START + 32; d < START + 30 + 181; d++) energyDaily(e, env, d);
    expect(e.contracts).toEqual([]);
  });
  it("FIP：需要 rank 3，期間鎖定；日前競標與証書需要 rank 3", () => {
    const low = ready(2);
    expect(setRoute(low.e, { site: "s_koga", route: "fip" }, START + 30)).toMatch(/rank 3/);
    expect(bidSet(low.e, { share: 0.5 })).toMatch(/rank 3/);
    expect(certSell(low.e, low.env, {}, START)).toMatch(/rank 3/);
    const hi = ready(4);
    expect(setRoute(hi.e, { site: "s_koga", route: "fip" }, START + 30)).toBeNull();
    expect(setRoute(hi.e, { site: "s_koga", route: "market" }, START + 31)).toMatch(/期間/);
    expect(bidSet(hi.e, { share: 1.5 })).toMatch(/比例/);
    expect(bidSet(hi.e, { share: 0.5, floor: 10 })).toBeNull();
  });
  it("証書：發電會累積，賣出換現金，賣完歸零", () => {
    const { env, e } = ready();
    expect(e.certs!.held).toBeGreaterThan(0);
    const before = env.cashNow();
    const held = e.certs!.held;
    expect(certSell(e, env, { qty: "all" }, START + 30)).toBeNull();
    expect(env.cashNow()).toBeGreaterThan(before);
    expect(e.certs!.held).toBe(0);
    expect(e.certs!.sold).toBeCloseTo(held, 6);
    expect(certSell(e, env, { qty: 5 }, START + 30)).toMatch(/沒有那麼多/);
  });
  it("升級資格：條件、費用與最高階", () => {
    const env = walletEnv(1e10);
    const e = { ...initEnergyDeep(), noEvents: true };
    expect(rankUp(e, env, START)).toMatch(/條件未達/);
    e.stats.genKWh = 200_000;
    e.rep = 25;
    const cash = env.cashNow();
    expect(rankUp(e, env, START)).toBeNull();
    expect(e.rank).toBe(1);
    expect(cash - env.cashNow()).toBe(RANK_UP[0]!.cost);
    e.rank = RANK_UP.length;
    expect(rankUp(e, env, START)).toMatch(/最高/);
  });
});
