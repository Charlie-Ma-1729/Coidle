// 電力深度事業的平衡掃描（純函式，不需要整座商場）。設計見 docs/venture-energy.md 第 6 節。
// 用法：npx tsx --tsconfig tsconfig.json server/src/bots/energysweep.ts [種子數=8] [天數=540]
// 每組配置：先一次付清資本支出（不受資金限制），跑 N 天，看穩定期（後半段）的日淨利、報酬率與回收天數。
import { ventureRevMult } from "@coidle/shared";
import { energyDaily, initEnergyDeep, siteApply, unitBuild, gridApply, setDispatch, setRoute, energyAssets, ppaSign, bidSet, certSell, maintDo, type EnergyEnv } from "../../../shared/src/game/deep/energyCore";
import type { BatteryMode, EnergyDeep, GenType, Route } from "../../../shared/src/game/deep/energyTypes";
import { priceCurves } from "../../../shared/src/game/deep/energyPrice";

export const START_DAY = Math.floor(Date.UTC(2027, 3, 1) / 86_400_000);

export interface SiteCfg {
  pool: string;
  units?: { type: GenType; n: number; brand?: string }[];
  tier?: 0 | 1 | 2 | 3;
  firm?: boolean;
  battery?: { n: number; mode: BatteryMode; brand?: string; curtailBelow?: number };
  route?: Route;
}
export interface Cfg {
  label: string;
  rank: number;
  sites: SiteCfg[];
  /** 不做任何調度與選擇（蓄電閒置、市場價）：用來量「放置」 */
  idle?: boolean;
  /** 每天呼叫（要等機組完工才能做的事：簽 PPA、競標、賣証書） */
  later?: (e: EnergyDeep, env: EnergyEnv, day: number) => void;
}

export interface Result {
  label: string;
  capex: number;
  net: number; // 穩定期日淨利（現金基礎，不含折舊）
  revenue: number;
  cv: number; // 日營收變異係數
  payback: number; // 資本支出 ÷ 日淨利（天）
  roi: number; // 日淨利 ÷ 資本支出
  capture: number; // 捕獲價 ÷ 均價
  curtailPct: number;
  daily: number[];
}

function makeEnv(seed: number, salt: number, ledger: { paid: number }): EnergyEnv {
  return { seed, salt, cash: () => 1e12, pay: (n) => void (ledger.paid += n), credit: (n) => void (ledger.paid -= n) };
}

export function build(cfg: Cfg, seed: number, salt: number): { e: EnergyDeep; env: EnergyEnv; ledger: { paid: number } } {
  const ledger = { paid: 0 };
  const env = makeEnv(seed, salt, ledger);
  const e = initEnergyDeep();
  e.rank = cfg.rank;
  e.noEvents = true;
  const day = START_DAY;
  for (const sc of cfg.sites) {
    // 規模上限由 rank 決定；掃描時放寬以便比較單一場址
    const err0 = siteApply(e, env, { pool: sc.pool }, day);
    if (err0) {
      // 場址數受 rank 限制：掃描用，直接放寬
      throw new Error(`${cfg.label}: ${err0}`);
    }
    const id = sc.pool;
    for (const u of sc.units ?? []) {
      const err = unitBuild(e, env, { site: id, type: u.type, n: u.n, brand: u.brand }, day);
      if (err) throw new Error(`${cfg.label}: ${err}`);
    }
    if (sc.battery) {
      const err = unitBuild(e, env, { site: id, type: "battery", n: sc.battery.n, brand: sc.battery.brand }, day);
      if (err) throw new Error(`${cfg.label}: ${err}`);
    }
    if (sc.tier !== undefined && (sc.tier > 0 || sc.firm)) {
      const err = gridApply(e, env, { site: id, tier: sc.tier, firm: sc.firm === true }, day);
      if (err) throw new Error(`${cfg.label}: ${err}`);
    }
    if (sc.route) setRoute(e, { site: id, route: sc.route }, day);
  }
  return { e, env, ledger };
}

export function run(cfg: Cfg, seed: number, salt: number, days = 540, hook?: (e: EnergyDeep, env: EnergyEnv, day: number) => void): Result {
  const { e, env, ledger } = build(cfg, seed, salt);
  const daily: number[] = [];
  let spotSum = 0;
  let outSum = 0;
  let revSum = 0;
  let genSum = 0;
  let curSum = 0;
  let stable = 0;
  let certRev = 0;
  const from = Math.floor(days / 2);
  for (let i = 0; i < days; i++) {
    const day = START_DAY + i;
    // 蓄電要等工程完成才存在；完成後一次設定調度模式（idle 配置不設，維持預設的閒置）
    if (!cfg.idle) for (const sc of cfg.sites) if (sc.battery && e.sites.find((x) => x.id === sc.pool)?.battery?.mode === "idle" && sc.battery.mode !== "idle") setDispatch(e, { site: sc.pool, mode: sc.battery.mode, curtailBelow: sc.battery.curtailBelow ?? 40 });
    // 認真經營：磨耗 ≥ 30% 就小修（idle 配置不維護）
    if (!cfg.idle) for (const s of e.sites) if ((s.wear ?? 0) >= 0.3) maintDo(e, env, { site: s.id, depth: "small" }, day);
    cfg.later?.(e, env, day);
    hook?.(e, env, day);
    const d = energyDaily(e, env, day);
    if (i >= from) {
      const rev = d.revenue * ventureRevMult("energy"); // 事業收入係數（economy.ts）
      daily.push(rev - d.cashCost);
      certRev += 0;
      stable += rev - d.cashCost;
      revSum += rev;
      const out = d.hours.reduce((p, h) => p + h.out, 0);
      outSum += out;
      spotSum += priceCurves(day, env.salt).spot.reduce((p, x) => p + x, 0) / 24;
      genSum += d.genTotal;
      curSum += d.curtailed;
    }
  }
  const n = days - from;
  const net = stable / n;
  const capex = ledger.paid;
  const revs = daily;
  const mean = revs.reduce((p, x) => p + x, 0) / revs.length;
  const sd = Math.sqrt(revs.reduce((p, x) => p + (x - mean) ** 2, 0) / revs.length);
  void energyAssets;
  return {
    label: cfg.label,
    capex,
    net,
    revenue: revSum / n,
    cv: mean !== 0 ? sd / Math.abs(mean) : 0,
    payback: net > 0 ? capex / net : Infinity,
    roi: capex > 0 ? net / capex : 0,
    capture: spotSum > 0 && outSum > 0 ? revSum / outSum / (spotSum / n) : 0,
    curtailPct: genSum > 0 ? curSum / (genSum + curSum * 0) : 0,
    daily,
  };
}

/** 平均多個種子（世界鹽固定，種子只影響發電雜訊；天氣由日期決定） */
export function avg(cfg: Cfg, seeds: number, days: number, salt = 0xabc123): Result {
  const rs: Result[] = [];
  for (let s = 1; s <= seeds; s++) rs.push(run(cfg, s * 7919, salt, days));
  const m = (f: (r: Result) => number): number => rs.reduce((p, r) => p + f(r), 0) / rs.length;
  return { label: cfg.label, capex: m((r) => r.capex), net: m((r) => r.net), revenue: m((r) => r.revenue), cv: m((r) => r.cv), payback: m((r) => r.payback), roi: m((r) => r.roi), capture: m((r) => r.capture), curtailPct: m((r) => r.curtailPct), daily: rs[0]!.daily };
}

/** 單一電源的代表性配置（各自配上合理的併網等級） */
export const MONO: Cfg[] = [
  { label: "solar×8 @koga tier2", rank: 3, sites: [{ pool: "s_koga", units: [{ type: "solar", n: 8 }], tier: 2 }] },
  { label: "solar×8 @koga tier1", rank: 3, sites: [{ pool: "s_koga", units: [{ type: "solar", n: 8 }], tier: 1 }] },
  { label: "solar×4 @kitashio tier0", rank: 3, sites: [{ pool: "s_kitashio", units: [{ type: "solar", n: 4 }] }] },
  { label: "wind×6 @kirigamine tier2", rank: 3, sites: [{ pool: "s_kirigamine", units: [{ type: "wind", n: 6 }], tier: 2 }] },
  { label: "wind×5 @shiomi tier2", rank: 3, sites: [{ pool: "s_shiomi", units: [{ type: "wind", n: 5 }], tier: 2 }] },
  { label: "hydro×3 @aomizu tier1", rank: 3, sites: [{ pool: "s_aomizu", units: [{ type: "hydro", n: 3 }], tier: 1 }] },
  { label: "geo×2 @yunohana tier2 (rank5)", rank: 5, sites: [{ pool: "s_yunohana", units: [{ type: "geo", n: 2 }], tier: 2 }] },
  { label: "bio×3 @sugi tier1", rank: 3, sites: [{ pool: "s_sugi", units: [{ type: "bio", n: 3 }], tier: 1 }] },
];

const fmt = (n: number, d = 0): string => (Number.isFinite(n) ? n.toLocaleString("en-US", { maximumFractionDigits: d }) : "∞");

if (process.argv[1]?.endsWith("energysweep.ts")) {
  const seeds = Number(process.argv[2] ?? 8);
  const days = Number(process.argv[3] ?? 540);
  console.log(`# 電力深度事業掃描：${seeds} 種子 × ${days} 天（後半段穩定期）`);
  console.log("配置 | 資本支出 | 日淨利 | 日營收 | 報酬率%/日 | 回收天數 | 營收CV | 捕獲價/均價 | 棄電%");
  for (const c of MONO) {
    const r = avg(c, seeds, days);
    console.log(`${r.label} | ${fmt(r.capex)} | ${fmt(r.net)} | ${fmt(r.revenue)} | ${(r.roi * 100).toFixed(3)} | ${fmt(r.payback)} | ${r.cv.toFixed(2)} | ${r.capture.toFixed(2)} | ${(r.curtailPct * 100).toFixed(1)}`);
  }
}

// ───────── 策略比較（放置 vs 認真、蓄電、FIT）：node 直接跑 `strategies` ─────────
export const STRATEGIES: Cfg[] = [
  { label: "idle: solar×8 koga tier0 market（不升級、不調度）", rank: 3, sites: [{ pool: "s_koga", units: [{ type: "solar", n: 8 }] }] },
  { label: "diligent: solar×8 koga tier1 firm", rank: 3, sites: [{ pool: "s_koga", units: [{ type: "solar", n: 8 }], tier: 1, firm: true }] },
  { label: "diligent: +battery×2 arb", rank: 3, sites: [{ pool: "s_koga", units: [{ type: "solar", n: 8 }], tier: 1, firm: true, battery: { n: 2, mode: "arb", curtailBelow: 40 } }] },
  { label: "diligent: +battery×2 shift", rank: 3, sites: [{ pool: "s_koga", units: [{ type: "solar", n: 8 }], tier: 1, firm: true, battery: { n: 2, mode: "shift", curtailBelow: 14 } }] },
  { label: "idle battery×2 (mode idle)", rank: 3, idle: true, sites: [{ pool: "s_koga", units: [{ type: "solar", n: 8 }], tier: 1, firm: true, battery: { n: 2, mode: "idle" } }] },
  { label: "solar×8 tier1 FIT", rank: 3, sites: [{ pool: "s_koga", units: [{ type: "solar", n: 8 }], tier: 1, route: "fit" }] },
  { label: "solar×8 tier1 market non-firm", rank: 3, sites: [{ pool: "s_koga", units: [{ type: "solar", n: 8 }], tier: 1 }] },
  { label: "brand yoen×8", rank: 3, sites: [{ pool: "s_koga", units: [{ type: "solar", n: 8, brand: "co:yoen_solar" }], tier: 1 }] },
  { label: "brand mirai×8", rank: 3, sites: [{ pool: "s_koga", units: [{ type: "solar", n: 8, brand: "co:mirai_panel" }], tier: 1 }] },
  { label: "offshore wind×4 tier2 (rank5)", rank: 5, sites: [{ pool: "s_offshore", units: [{ type: "wind", n: 4 }], tier: 2 }] },
];
if (process.argv[1]?.endsWith("energysweep.ts") && process.argv[4] === "strategies") {
  console.log("# 策略比較");
  for (const c of STRATEGIES) {
    const r = avg(c, Number(process.argv[2] ?? 8), Number(process.argv[3] ?? 540));
    console.log(`${r.label} | 資本 ${fmt(r.capex)} | 日淨利 ${fmt(r.net)} | 報酬 ${(r.roi * 100).toFixed(3)}%/日 | 回收 ${fmt(r.payback)} 天 | 捕獲 ${r.capture.toFixed(2)} | CV ${r.cv.toFixed(2)} | 棄電 ${(r.curtailPct * 100).toFixed(1)}%`);
  }
}

// ───────── 第二期：PPA、FIP、日前競標、証書 ─────────
const base8 = { pool: "s_koga", units: [{ type: "solar" as const, n: 8 }], tier: 1 as const };
const later = (f: (e: EnergyDeep, env: EnergyEnv, day: number) => void): Cfg["later"] => f;
export const P2: Cfg[] = [
  { label: "P2 基準：solar×8 tier1 市場", rank: 4, sites: [base8] },
  { label: "P2 PPA 50%（鐵道 A 級）", rank: 4, sites: [base8], later: later((e, _env, day) => { if (!e.contracts?.length && e.sites[0]!.units.length) ppaSign(e, { site: "s_koga", buyer: "g:hokurei_rail", share: 0.5, term: 360 }, day); }) },
  { label: "P2 PPA 80%（兩份）", rank: 4, sites: [base8], later: later((e, _env, day) => { if (!e.contracts?.length && e.sites[0]!.units.length) { ppaSign(e, { site: "s_koga", buyer: "g:hokurei_rail", share: 0.4, term: 360 }, day); ppaSign(e, { site: "s_koga", buyer: "co:shirasagi_univ", share: 0.4, term: 360 }, day); } }) },
  { label: "P2 FIP", rank: 4, sites: [{ ...base8, route: "fip" }] },
  { label: "P2 FIT", rank: 4, sites: [{ ...base8, route: "fit" }] },
  { label: "P2 日前競標 80%", rank: 4, sites: [base8], later: later((e) => { if (!e.bid) bidSet(e, { share: 0.8, floor: 0 }); }) },
  { label: "P2 賣証書", rank: 4, sites: [base8], later: later((e, env, day) => { certSell(e, env, { qty: "all" }, day); }) },
];
if (process.argv[1]?.endsWith("energysweep.ts") && process.argv[4] === "p2") {
  console.log("# 第二期：合約與市場工具");
  for (const c of P2) {
    const rs: Result[] = [];
    for (let s = 1; s <= Number(process.argv[2] ?? 8); s++) rs.push(run(c, s * 7919, 0xabc123 + s, Number(process.argv[3] ?? 540)));
    const m = (f: (r: Result) => number): number => rs.reduce((p, r) => p + f(r), 0) / rs.length;
    const sd = (f: (r: Result) => number): number => { const mu = m(f); return Math.sqrt(rs.reduce((p, r) => p + (f(r) - mu) ** 2, 0) / rs.length); };
    console.log(`${c.label} | 日淨利 ${fmt(m((r) => r.net))}（跨鹽 σ ${fmt(sd((r) => r.net))}） | 營收CV ${m((r) => r.cv).toFixed(3)} | 報酬 ${(m((r) => r.roi) * 100).toFixed(3)}%`);
  }
}
