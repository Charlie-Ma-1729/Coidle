// 電力第三批的平衡掃描：維護、避險、容量拍賣、事件、研發的期望值與波動。
// 用法：npx tsx --tsconfig tsconfig.json server/src/bots/energysweep3.ts [salts=8] [days=540]
import { energyDaily, hedgeOpen, maintDo, capBid, setDispatch, researchStart, eventPick } from "../../../shared/src/game/deep/energyCore";
import type { EnergyDeep } from "../../../shared/src/game/deep/energyTypes";
import { EVENTS, TECHS } from "../../../shared/src/game/deep/energyExt";
import { build, START_DAY, type Cfg } from "./energysweep";

export interface Out {
  net: number;
  cv: number;
  rev: number;
}
type Hook = (e: EnergyDeep, env: ReturnType<typeof build>["env"], day: number, i: number) => void;

export function runWith(cfg: Cfg, seed: number, salt: number, days: number, opt: { events?: boolean; maint?: boolean; hook?: Hook; pickBest?: Record<string, string> }): Out {
  const { e, env } = build(cfg, seed, salt);
  e.noEvents = !opt.events;
  const from = Math.floor(days / 2);
  const d: number[] = [];
  let sum = 0;
  let revSum = 0;
  for (let i = 0; i < days; i++) {
    const day = START_DAY + i;
    if (opt.maint) for (const s of e.sites) if ((s.wear ?? 0) >= 0.3) maintDo(e, env, { site: s.id, depth: "small" }, day);
    for (const sc of cfg.sites) if (sc.battery && e.sites.find((x) => x.id === sc.pool)?.battery?.mode === "idle" && sc.battery.mode !== "idle") setDispatch(e, { site: sc.pool, mode: sc.battery.mode, curtailBelow: sc.battery.curtailBelow ?? 40 });
    opt.hook?.(e, env, day, i);
    if (e.ev && opt.pickBest?.[e.ev.id]) eventPick(e, env, { opt: opt.pickBest[e.ev.id] }, day);
    const x = energyDaily(e, env, day);
    if (i >= from) {
      const n = x.revenue - x.cashCost;
      d.push(n);
      sum += n;
      revSum += x.revenue;
    }
  }
  const mean = sum / d.length;
  const sd = Math.sqrt(d.reduce((p, v) => p + (v - mean) ** 2, 0) / d.length);
  return { net: mean, cv: sd / Math.abs(mean || 1), rev: revSum / d.length };
}
const mean = (a: number[]): number => a.reduce((p, c) => p + c, 0) / a.length;
const avg = (cfg: Cfg, salts: number, days: number, opt: Parameters<typeof runWith>[4]): Out => {
  const rs: Out[] = [];
  for (let k = 1; k <= salts; k++) rs.push(runWith(cfg, k * 7919, 0xabc000 + k * 131, days, opt));
  return { net: mean(rs.map((r) => r.net)), cv: mean(rs.map((r) => r.cv)), rev: mean(rs.map((r) => r.rev)) };
};

const BASE: Cfg = { label: "solar×8 koga t1 + bio×2 satoyama", rank: 5, sites: [{ pool: "s_koga", units: [{ type: "solar", n: 8 }], tier: 1, battery: { n: 4, mode: "arb", curtailBelow: 40 } }, { pool: "s_satoyama", units: [{ type: "bio", n: 2 }, { type: "solar", n: 2 }], tier: 1 }] };

if (process.argv[1]?.endsWith("energysweep3.ts")) {
  const salts = Number(process.argv[2] ?? 8);
  const days = Number(process.argv[3] ?? 540);
  const pct = (a: number, b: number): string => `${(((a - b) / Math.abs(b)) * 100).toFixed(1)}%`;
  const nomaint = avg(BASE, salts, days, {});
  const maint = avg(BASE, salts, days, { maint: true });
  console.log(`維護：不維護 ${Math.round(nomaint.net)}／日，認真維護 ${Math.round(maint.net)}／日（${pct(maint.net, nomaint.net)}）`);
  // 避險：名目量 = 日發電的 50%，swap 7 天一輪
  const hedge = (kind: "swap" | "collar"): Hook => (e, env, day, i) => {
    if (i > 40 && i % 7 === 0 && (e.hedges ?? []).length === 0) hedgeOpen(e, env, { kind, notional: Math.floor((e.gen7 ? e.gen7.reduce((p, c) => p + c, 0) / e.gen7.length : 0) * 0.5), tenor: 7 }, day);
  };
  for (const k of ["swap", "collar"] as const) {
    const r = avg(BASE, salts, days, { maint: true, hook: hedge(k) });
    console.log(`避險 ${k}：淨利 ${Math.round(r.net)}／日（${pct(r.net, maint.net)}），CV ${maint.cv.toFixed(3)} → ${r.cv.toFixed(3)}`);
  }
  // 容量拍賣：每季第 3 天報 1000 kW、報價 8
  const cap: Hook = (e, env, day, i) => {
    if (i % 90 === 3 && i > 30) capBid(e, env, { kw: 1000, price: 8 }, day);
  };
  const rc = avg(BASE, salts, days, { maint: true, hook: cap });
  console.log(`容量拍賣：淨利 ${Math.round(rc.net)}／日（${pct(rc.net, maint.net)}）`);
  // 事件：全部走預設；與全部選「最佳固定選項」（a）比
  const ev = avg(BASE, salts, days, { maint: true, events: true });
  console.log(`事件（預設選項）：淨利 ${Math.round(ev.net)}／日（${pct(ev.net, maint.net)}）`);
  for (const o of ["a", "b", "c"]) {
    const pick: Record<string, string> = {};
    for (const d of EVENTS) if (d.opts.some((x) => x.id === o)) pick[d.id] = o;
    const r = avg(BASE, salts, days, { maint: true, events: true, pickBest: pick });
    console.log(`事件（全選 ${o}）：淨利 ${Math.round(r.net)}／日（${pct(r.net, maint.net)}）`);
  }
  // 研發：做完全部可做的
  const tech: Hook = (e, env, day) => {
    if (e.tech?.cur) return;
    for (const t of TECHS) if (!(e.tech?.done ?? []).includes(t.id) && researchStart(e, env, { id: t.id }, day) === null) break;
  };
  const rt = avg(BASE, salts, days, { maint: true, hook: tech });
  console.log(`研發全做：淨利 ${Math.round(rt.net)}／日（${pct(rt.net, maint.net)}；研發費用在 capex 帳，未計入）`);
}
