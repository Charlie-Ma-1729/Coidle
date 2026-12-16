// 私鐵交通卡的平衡掃描：純函式，用 spec.day 跑一年（持卡比例從 0 開始自然爬升）。
// 用法：npx tsx --tsconfig tsconfig.json server/src/bots/cardsweep.ts [店數=20] [等級=9]
// 看的是：櫃台數 × 折扣檔位 × 編成（運能）的一年淨利，相對「沒有交通卡」的增量與櫃台回收天數。
// 目標：加蓋 1–2 座櫃台＋中檔，私鐵日利潤提升 ≤10%；最高檔折扣不是最優；運能吃緊時折扣純虧。
import { ventureRevMult } from "@coidle/shared";
import { SPECS, summarizeWeatherDay, weatherAt, type GCtx, type GState, type WeatherKind } from "@coidle/shared";

const shops = Number(process.argv[2] ?? 20);
const level = Number(process.argv[3] ?? 9);
const START_DAY = Math.floor(Date.UTC(2027, 3, 1) / 86_400_000);
const spec = SPECS.rail!;
const counterDef = spec.assets.find((a) => a.id === "counter")!;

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

function year(trains: number, counters: number, tier: 0 | 1 | 2): number {
  const v: GState = {
    since: 0,
    assets: { tracks: 4, stations: 5, trains, ...(counters ? { counter: counters } : {}) },
    prices: { fare: 1 },
    xp: {},
    hist: [],
    profit: 0,
    deep: { rail: { service: 2, contract: 0, ...(counters ? { card: { tier, share: 0 } } : {}) } },
  };
  let net = 0;
  for (let d = 0; d < 365; d++) {
    const day = START_DAY + d;
    const r = spec.day(v, { day, shops, level, groups: 5000, weather: weatherOf(day) });
    v.last = r;
    net += r.revenue * ventureRevMult("rail") - r.cost;
    for (const line of spec.activeLines(v)) v.xp[line] = (v.xp[line] ?? 0) + 1;
  }
  return net;
}

console.log(`交通卡平衡掃描（店數 ${shops}、Lv.${level}；4 區間 5 站、班次 2；櫃台單價 ${(counterDef.cost / 1e6).toFixed(1)}M）\n`);
for (const trains of [3, 4, 6, 9]) {
  const b = year(trains, 0, 0);
  console.log(`== ${trains} 編成（沒有交通卡：年淨利 ${(b / 1e6).toFixed(1)}M）`);
  for (const counters of [1, 2, 3]) {
    for (const tier of [0, 1, 2] as const) {
      const n = year(trains, counters, tier);
      const gain = n - b;
      const upfront = counters * counterDef.cost;
      console.log(
        `  櫃台${counters} 檔位${tier}  年淨利 ${(n / 1e6).toFixed(1).padStart(8)}M  增量 ${(gain / 1e6).toFixed(1).padStart(7)}M (${((gain / b) * 100).toFixed(1).padStart(5)}%)  櫃台回收 ${gain > 0 ? Math.ceil((upfront / gain) * 365) + "天" : "不回收"}`,
      );
    }
  }
  console.log("");
}
