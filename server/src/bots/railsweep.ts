// 私鐵（rail）的平衡掃描：純函式，用 railDay 跑一年。
// 用法：npx tsx --tsconfig tsconfig.json server/src/bots/railsweep.ts [店數=20] [等級=9] [商場日營收估計=1200000]
// 看的是：(1) 各種規模／班次／票價的一年淨利與回收天數——要「各組合報酬接近、沒有必選」，線拉太長邊際遞減；
//         (2) 站前導流契約：協力費 vs 商場多賺的（客流 +x% × 日營收 × 淨利率），不能是必簽；
//         (3) 班次密度太高／太低都不佔便宜。
import { ventureRevMult } from "@coidle/shared";
import { RAIL, RAIL_LINES, VENTURE, SPECS, summarizeWeatherDay, weatherAt, type GCtx, type GState, type WeatherKind } from "@coidle/shared";

const shops = Number(process.argv[2] ?? 20);
const level = Number(process.argv[3] ?? 9);
const mallRevenue = Number(process.argv[4] ?? 1_200_000);
const START_DAY = Math.floor(Date.UTC(2027, 3, 1) / 86_400_000);
const spec = SPECS.rail!;

function weatherOf(day: number): GCtx["weather"] {
  const ticks: Record<WeatherKind, number> = { clear: 0, cloudy: 0, rain: 0, storm: 0 };
  let temp = 15;
  for (let h = 9; h < 21; h++) {
    const w = weatherAt(day, h);
    ticks[w.kind] += 12;
    temp = w.temp;
  }
  return summarizeWeatherDay(ticks, temp);
}

interface Row {
  label: string;
  upfront: number;
  year: number;
  payback: number;
  util: number;
  mallGain: number;
}

function run(tracks: number, stations: number, trains: number, service: 1 | 2 | 3, contract: 0 | 1 | 2, fare: number, focus: string): Row {
  const v: GState = { since: 0, assets: { tracks, stations, trains }, prices: { fare }, xp: {}, hist: [], profit: 0, deep: { rail: { service, contract } }, ...(focus === "none" ? {} : { focus }) };
  const upfront = spec.cost + (tracks * 6e6 + stations * 3e6 + trains * 5e6) * VENTURE.scale;
  let year = 0;
  let cum = -upfront;
  let payback = -1;
  let util = 0;
  let mallGain = 0;
  for (let d = 0; d < 365; d++) {
    const day = START_DAY + d;
    const r = spec.day(v, { day, shops, level, groups: 5000, weather: weatherOf(day) });
    v.last = r;
    year += r.revenue * ventureRevMult("rail") - r.cost;
    cum += r.revenue * ventureRevMult("rail") - r.cost;
    if (payback < 0 && cum >= 0) payback = d + 1;
    util += r.m.util!;
    const f = spec.fx?.(v, level)?.stationTraffic ?? 1;
    mallGain += (f - 1) * mallRevenue * 0.35; // 商場多賺的淨利（營收 × 淨利率約 35%）
    for (const line of spec.activeLines(v)) v.xp[line] = (v.xp[line] ?? 0) + (focus === line ? 1.5 : 1);
  }
  return { label: `${tracks}區間/${stations}站/${trains}編成 班次${service} 契約${contract} ×${fare} 專攻${focus}`, upfront, year, payback, util: util / 365, mallGain };
}

const fmt = (r: Row) => `${r.label.padEnd(58)} 投入 ${(r.upfront / 1e6).toFixed(0).padStart(4)}M 淨利 ${(r.year / 1e6).toFixed(1).padStart(6)}M ROI ${((r.year / r.upfront) * 100).toFixed(0).padStart(4)}% 回收 ${r.payback < 0 ? "未回收" : r.payback + "天"} 利用 ${(r.util * 100).toFixed(0)}%${r.mallGain > 0 ? ` 商場+${(r.mallGain / 1e6).toFixed(1)}M` : ""}`;

console.log(`私鐵平衡掃描（店數 ${shops}、Lv.${level}）\n`);
console.log("== (1) 規模：區間數 × 站數＝區間+1 × 編成＝區間×1.5（班次 2、契約 0、票價 ×1、不專攻）");
for (const t of [1, 2, 3, 4, 5, 6, 8]) {
  const trains = Math.min(16, Math.round(t * 1.5));
  console.log(fmt(run(t, t + 1, trains, 2, 0, 1, "none")));
}
console.log("\n== (2) 編成多寡（4 區間 5 站）：運能不足 vs 空車燒錢");
for (const tr of [2, 3, 4, 6, 8]) console.log(fmt(run(4, 5, tr, 2, 0, 1, "none")));
console.log("\n== (3) 班次密度（4 區間 5 站 6 編成）");
for (const sv of [1, 2, 3] as const) console.log(fmt(run(4, 5, 6, sv, 0, 1, "none")));
console.log("\n== (4) 票價與專攻（4 區間 5 站 6 編成 班次 2）");
for (const fare of [0.9, 1, 1.2]) for (const f of ["none", "commuter", "leisure"]) console.log(fmt(run(4, 5, 6, 2, 0, fare, f)));
console.log("\n== (5) 站前導流契約：協力費 vs 商場多賺的淨利");
for (const c of [0, 1, 2] as const) {
  const r = run(4, 5, 6, 2, c, 1, "none");
  console.log(`${fmt(r)}  契約淨效益 ${(((r.year - run(4, 5, 6, 2, 0, 1, "none").year) + r.mallGain) / 1e6).toFixed(2)}M/年（協力費已含在淨利）`);
}

// (6) 255 條預設路線：同一套標準配置（最多 4 區間、區間+1 站、區間×1.5 編成）放在每條線上，看許可費與需求倍率造成的報酬差距。
// 好的設計：沒有「必搶」的線、也沒有「搶了就虧」的線（上市線不開放，不算）。
console.log("\n== (6) 各路線：標準配置的一年淨利（含許可費當開辦成本）");
const rows: { id: string; name: string; region: string; demand: number; license: number; roi: number; payback: number; year: number }[] = [];
for (const l of RAIL_LINES) {
  if (l.listed) continue;
  const segs = Math.min(4, l.nodes.length - 1);
  const trains = Math.max(1, Math.round(segs * 1.5));
  const v: GState = { since: 0, assets: { tracks: segs, stations: segs + 1, trains }, prices: { fare: 1 }, xp: {}, hist: [], profit: 0, deep: { rail: { line: l.id, segs, nodes: Array.from({ length: segs + 1 }, (_, i) => `${l.id}.${i}`), service: 2, contract: 0 } } };
  const upfront = spec.cost + l.license + (segs * 6e6 + (segs + 1) * 3e6 + trains * 5e6) * VENTURE.scale;
  let year = 0;
  let cum = -upfront;
  let payback = -1;
  for (let d = 0; d < 365; d++) {
    const r = spec.day(v, { day: START_DAY + d, shops, level, groups: 5000, weather: weatherOf(START_DAY + d) });
    v.last = r;
    year += r.revenue * ventureRevMult("rail") - r.cost;
    cum += r.revenue * ventureRevMult("rail") - r.cost;
    if (payback < 0 && cum >= 0) payback = d + 1;
    for (const line of spec.activeLines(v)) v.xp[line] = (v.xp[line] ?? 0) + 1;
  }
  rows.push({ id: l.id, name: l.name, region: l.region, demand: l.demand, license: l.license, roi: year / upfront, payback, year });
}
rows.sort((a, b) => b.roi - a.roi);
const q = (p: number) => rows[Math.min(rows.length - 1, Math.floor(rows.length * p))]!;
const line = (r: (typeof rows)[number]) => `${r.name.padEnd(8)} ${r.region.padEnd(8)} 需求×${r.demand.toFixed(2)} 許可${(r.license / 1e6).toFixed(0).padStart(3)}M 淨利${(r.year / 1e6).toFixed(1).padStart(6)}M ROI ${(r.roi * 100).toFixed(0).padStart(3)}% 回收 ${r.payback < 0 ? "未回收" : r.payback + "天"}`;
console.log(`共 ${rows.length} 條開放路線。ROI：最高 ${(rows[0]!.roi * 100).toFixed(0)}%／P25 ${(q(0.25).roi * 100).toFixed(0)}%／中位 ${(q(0.5).roi * 100).toFixed(0)}%／P75 ${(q(0.75).roi * 100).toFixed(0)}%／最低 ${(rows[rows.length - 1]!.roi * 100).toFixed(0)}%；虧損的線 ${rows.filter((r) => r.year <= 0).length} 條`);
console.log("最賺 5 條：");
rows.slice(0, 5).forEach((r) => console.log("  " + line(r)));
console.log("最差 5 條：");
rows.slice(-5).forEach((r) => console.log("  " + line(r)));
const byRegion = new Map<string, number[]>();
for (const r of rows) byRegion.set(r.region, [...(byRegion.get(r.region) ?? []), r.roi]);
console.log("各區域平均 ROI：" + [...byRegion].map(([k, v]) => `${k} ${((v.reduce((a, b) => a + b, 0) / v.length) * 100).toFixed(0)}%(${v.length})`).join("　"));
void RAIL;
