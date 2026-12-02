import { describe, expect, it } from "vitest";
import { GEO_POWER_AREAS } from "../geo/prefectures";
import { energyDaily, initEnergyDeep, setDest, siteApply, unitBuild, type EnergyEnv } from "./energyCore";
import { DEST_COOLDOWN, LINKS, POWER_AREA_IDS, TIER_RULES, areaOfSite, deliverAdjust, distTier, entryFeeOf, gridDay, pathBetween, prefOfSite, wheelingFee } from "./energyGrid";
import { SITES, SITE_BY_ID } from "./energyPool";

const START = Math.floor(Date.UTC(2027, 3, 1) / 86_400_000);
const mkEnv = (cash0 = 1e10): EnergyEnv & { now: () => number } => {
  let cash = cash0;
  return { seed: 1, salt: 5, cash: () => cash, pay: (n) => void (cash -= n), credit: (n) => void (cash += n), now: () => cash };
};

describe("全日本電網", () => {
  it("區域電價修正在 ±8% 內，需求加權平均 = 1（每一天）", () => {
    for (let d = START; d < START + 400; d++) {
      const g = gridDay(d);
      let w = 0;
      let s = 0;
      for (const id of POWER_AREA_IDS) {
        const a = g.areas[id];
        expect(a.priceK).toBeGreaterThanOrEqual(0.92 - 1e-9);
        expect(a.priceK).toBeLessThanOrEqual(1.08 + 1e-9);
        w += a.demand;
        s += a.demand * a.priceK;
      }
      expect(Math.abs(s / w - 1)).toBeLessThan(0.01);
    }
  });
  it("決定性，且酷暑日東京缺電比平常嚴重；有颱風與跳機警示的日子存在", () => {
    expect(gridDay(START + 50)).toEqual(gridDay(START + 50));
    let hot = 0;
    let normal = 0;
    let nh = 0;
    let nn = 0;
    const kinds = new Set<string>();
    for (let d = START; d < START + 720; d++) {
      const g = gridDay(d);
      for (const a of g.alerts) kinds.add(a.kind);
      if (g.alerts.some((a) => a.kind === "peak" && a.area === "tokyo")) {
        hot += g.areas.tokyo.gap;
        nh++;
      } else {
        normal += g.areas.tokyo.gap;
        nn++;
      }
    }
    expect(nh).toBeGreaterThan(0);
    expect(hot / nh).toBeGreaterThan(normal / nn);
    expect(kinds.has("typhoon")).toBe(true);
    expect(kinds.has("trip")).toBe(true);
  });
  it("連系線：除沖繩外全部連通；東京到中部經過周波數變換站，容量最小", () => {
    for (const a of POWER_AREA_IDS) for (const b of POWER_AREA_IDS) {
      if (a === "okinawa" || b === "okinawa") continue;
      expect(pathBetween(a, b), `${a}-${b}`).not.toBeNull();
    }
    expect(pathBetween("okinawa", "kansai")).toBeNull();
    const fc = LINKS.filter((l) => l.fc);
    expect(fc.length).toBe(1);
    expect(fc[0]!.cap).toBe(Math.min(...LINKS.map((l) => l.cap)));
    // 跨 50／60Hz 的線只有變換站
    const hz = (id: string) => GEO_POWER_AREAS.find((a) => a.id === id)!.hz;
    for (const l of LINKS) expect(hz(l.a) !== hz(l.b)).toBe(!!l.fc);
    expect(wheelingFee(pathBetween("tohoku", "chubu")!)).toBeGreaterThan(wheelingFee(pathBetween("tohoku", "tokyo")!) + 0.7);
  });
  it("送電：受連系線剩餘容量限制，先到先得；容量用完就送不出去", () => {
    const g = gridDay(START + 10);
    const used = new Map<string, number>();
    const a = deliverAdjust("tokyo", "chubu", g, 1000, 20000, 1000, used);
    expect(a.frac).toBe(1);
    const b = deliverAdjust("tokyo", "chubu", g, 1000, 20000, 1000, used);
    expect(b.frac).toBeLessThan(0.3); // 變換站只有 1200
    expect(deliverAdjust("tokyo", "chubu", g, 1000, 20000, 1000, used).frac).toBe(0);
    expect(deliverAdjust("kansai", "kansai", g, 1000, 20000, 1000, new Map()).frac).toBe(0);
  });
  it("距離分級單調：進入成本、工期與運維加成隨 tier 遞增；既有場址都在近畿（miyagi 的 s_jigoku 除外）", () => {
    for (let t = 1; t < 4; t++) {
      expect(TIER_RULES[t]!.cost).toBeGreaterThan(TIER_RULES[t - 1]!.cost);
      expect(TIER_RULES[t]!.days).toBeGreaterThan(TIER_RULES[t - 1]!.days);
      expect(TIER_RULES[t]!.opex).toBeGreaterThan(TIER_RULES[t - 1]!.opex);
      expect(TIER_RULES[t]!.rank).toBeGreaterThanOrEqual(TIER_RULES[t - 1]!.rank);
    }
    expect(distTier("osaka")).toBe(0);
    expect(distTier("aichi")).toBe(1);
    expect(distTier("shizuoka")).toBe(1);
    expect(distTier("tokyo")).toBe(2);
    expect(distTier("hokkaido")).toBe(3);
    expect(entryFeeOf("osaka")).toBe(0);
    expect(entryFeeOf("hokkaido")).toBeGreaterThan(entryFeeOf("aichi"));
    for (const s of SITES) if (s.id !== "s_jigoku" && !["s_tomakomai", "s_aomori", "s_niigata", "s_shizuoka", "s_oita", "s_miyazaki", "s_chiba_roof", "s_chiba_field", "s_ibaraki", "s_aichi_roof", "s_fukuoka_field", "s_hiroshima_field"].includes(s.id)) expect(distTier(prefOfSite(s)), s.id).toBe(0);
    expect(areaOfSite(SITE_BY_ID.s_koga!)).toBe("kansai");
    expect(areaOfSite(SITE_BY_ID.s_oita!)).toBe("kyushu");
  });
  it("遠地開場址：要 rank、付進入費（每縣一次）、土地費與許可期加成", () => {
    const env = mkEnv();
    const e = { ...initEnergyDeep(), noEvents: true };
    e.rank = 1;
    expect(siteApply(e, env, { pool: "s_shizuoka" }, START)).toMatch(/rank/); // 靜岡 tier 1 → rank 2
    e.rank = 2;
    const c0 = env.now();
    expect(siteApply(e, env, { pool: "s_shizuoka" }, START)).toBeNull();
    const paid = c0 - env.now();
    const def = SITE_BY_ID.s_shizuoka!;
    expect(paid).toBe(Math.round(def.land * TIER_RULES[1]!.cost) + entryFeeOf("shizuoka"));
    expect(e.sites[0]!.permit.doneDay).toBe(START + def.permitDays + TIER_RULES[1]!.days);
    expect(e.prefs).toContain("shizuoka");
  });
  it("跨區送電：需要 rank 3、不能送到同區與離島、30 天才能改一次、容量限制下的收入調整有上限", () => {
    const env = mkEnv();
    const e = { ...initEnergyDeep(), noEvents: true };
    e.rank = 2;
    siteApply(e, env, { pool: "s_koga" }, START);
    expect(setDest(e, { site: "s_koga", area: "tokyo" }, START)).toMatch(/rank 3/);
    e.rank = 3;
    expect(setDest(e, { site: "s_koga", area: "kansai" }, START)).toMatch(/本來就/);
    expect(setDest(e, { site: "s_koga", area: "okinawa" }, START)).toMatch(/連系線/);
    expect(setDest(e, { site: "s_koga", area: "mars" }, START)).toMatch(/沒有這個/);
    expect(setDest(e, { site: "s_koga", area: "chubu" }, START)).toBeNull();
    expect(setDest(e, { site: "s_koga", area: "chugoku" }, START + 5)).toMatch(/只能改一次/);
    expect(setDest(e, { site: "s_koga", area: null }, START + DEST_COOLDOWN)).toBeNull();
    expect(e.sites[0]!.dest).toBeUndefined();
  });
  it("送電的長期期望：相對在地賣，最多小賺（≤ +6%），遠路與周波數變換會賠（不是必賺）", () => {
    const build = (dest?: string) => {
      const env = mkEnv();
      const e = { ...initEnergyDeep(), noEvents: true };
      e.rank = 3;
      siteApply(e, env, { pool: "s_koga" }, START);
      unitBuild(e, env, { site: "s_koga", type: "solar", n: 8 }, START);
      if (dest) setDest(e, { site: "s_koga", area: dest }, START);
      let net = 0;
      for (let d = START; d < START + 360; d++) {
        const day = energyDaily(e, env, d);
        if (d >= START + 30) net += day.revenue;
      }
      return net;
    };
    const base = build();
    for (const to of ["chubu", "tokyo", "kyushu", "hokuriku"]) {
      const r = build(to) / base - 1;
      console.log(to, (r * 100).toFixed(1));
      expect(r, to).toBeLessThan(0.06);
      expect(r, to).toBeGreaterThan(-0.3);
    }
  });

  it("起步區在商場附近（非近畿）：近的免進入費、遠的才貴；近畿與沒有位置沿用舊分級", () => {
    expect(distTier("chiba", "tokyo")).toBe(0);
    expect(entryFeeOf("chiba", "tokyo")).toBe(0);
    expect(distTier("osaka", "tokyo")).toBe(2);
    expect(entryFeeOf("osaka", "tokyo")).toBeGreaterThan(0);
    expect(distTier("hokkaido", "fukuoka")).toBe(3);
    // 近畿起步＝舊表（與沒給 home 相同）
    expect(distTier("tokyo", "osaka")).toBe(distTier("tokyo"));
    expect(distTier("wakayama", undefined)).toBe(0);
  });
});
