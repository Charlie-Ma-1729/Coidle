// 階段 4 事業（物流、廣告、飯店、電力）的全年損益掃描：純函式，用規格的每日結算公式跑一年。
// 用法：npx tsx --tsconfig tsconfig.json server/src/bots/ventsweep2.ts [事業,…] [店數] [等級] [每日客組數]
// 看的是「回收天數」（開辦費＋資產投資 ÷ 日均淨利）與各種組合的差距：好的設計是各組合報酬接近、沒有一個必選、放置與貪多都不佔便宜。
import { SPECS, summarizeWeatherDay, weatherAt, type GCtx, type GState, type VentureSpec, type WeatherKind } from "@coidle/shared";

const kinds = (process.argv[2] ?? "logistics,ads,hotel,energy").split(",");
const shops = Number(process.argv[3] ?? 20);
const level = Number(process.argv[4] ?? 6);
const groups = Number(process.argv[5] ?? 5000);
const START_DAY = Math.floor(Date.UTC(2027, 3, 1) / 86_400_000);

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

interface Cfg {
  label: string;
  assets: Record<string, number>;
  prices: Record<string, number>;
}

function configs(spec: VentureSpec): Cfg[] {
  const grid: Record<string, Record<string, number[]>> = {
    logistics: { trucks: [4, 8, 12], cold: [0, 1, 2] },
    ads: { screens: [4, 8, 12], studio: [0, 1, 2] },
    hotel: { rooms: [16, 32, 48], onsen: [0, 1, 2] },
    energy: { solar: [4, 8, 14], battery: [0, 2, 4], ppa: [0, 2, 4] },
  };
  const g = grid[spec.kind]!;
  const ids = Object.keys(g);
  const out: Cfg[] = [];
  const rec = (i: number, cur: Record<string, number>) => {
    if (i === ids.length) {
      for (const p of spec.prices.length ? [1, 1.2] : [1]) {
        const prices = Object.fromEntries(spec.prices.map((x) => [x.id, p]));
        out.push({ label: `${ids.map((id) => `${id}${cur[id]}`).join(" ")}${spec.prices.length ? ` ×${p}` : ""}`, assets: { ...cur }, prices });
      }
      return;
    }
    for (const n of g[ids[i]!]!) rec(i + 1, { ...cur, [ids[i]!]: Math.min(n, spec.assets.find((a) => a.id === ids[i])!.max(level)) });
  };
  rec(0, {});
  return out;
}

for (const kind of kinds) {
  const spec = SPECS[kind];
  if (!spec) continue;
  const rows: { label: string; focus: string; upfront: number; year: number; payback: number }[] = [];
  for (const cfg of configs(spec)) {
    const upfront = spec.cost + spec.assets.reduce((a, x) => a + (cfg.assets[x.id] ?? 0) * x.cost, 0);
    let best: { focus: string; year: number; payback: number } | null = null;
    for (const focus of ["none", ...spec.lines.map((l) => l.id)]) {
      const v: GState = { since: 0, assets: { ...cfg.assets }, prices: { ...cfg.prices }, xp: {}, hist: [], profit: 0, ...(focus === "none" ? {} : { focus }) };
      let cum = -upfront;
      let payback = -1;
      let year = 0;
      for (let d = 0; d < 365; d++) {
        const day = START_DAY + d;
        const r = spec.day(v, { day, shops, level, groups, weather: weatherOf(day) });
        cum += r.revenue - r.cost;
        year += r.revenue - r.cost;
        if (payback < 0 && cum >= 0) payback = d + 1;
        for (const line of spec.activeLines(v)) v.xp[line] = (v.xp[line] ?? 0) + (focus === line ? 1.5 : 1);
      }
      if (!best || year > best.year) best = { focus, year, payback };
    }
    rows.push({ label: cfg.label, focus: best!.focus, upfront, year: best!.year, payback: best!.payback });
  }
  rows.sort((a, b) => (a.payback < 0 ? 9999 : a.payback) - (b.payback < 0 ? 9999 : b.payback));
  const fmt = (r: (typeof rows)[number]) => `${r.label.padEnd(34)} 專攻 ${r.focus.padEnd(10)} 投入 ${(r.upfront / 1e6).toFixed(1).padStart(5)}M  一年淨利 ${(r.year / 1e6).toFixed(1).padStart(6)}M  回收 ${r.payback < 0 ? "一年內未回收" : `${r.payback} 天`}`;
  console.log(`\n== ${spec.name}（店數 ${shops}、Lv.${level}、日客組 ${groups}）共 ${rows.length} 種組合`);
  console.log("最快回收：");
  for (const r of rows.slice(0, 4)) console.log("  " + fmt(r));
  console.log("中位：\n  " + fmt(rows[Math.floor(rows.length / 2)]!));
  console.log("最慢／虧損：");
  for (const r of rows.slice(-3)) console.log("  " + fmt(r));
  const losing = rows.filter((r) => r.year < 0).length;
  console.log(`  一年淨利為負的組合：${losing}／${rows.length}`);
}
