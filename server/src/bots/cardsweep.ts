// 私鐵交通卡的平衡掃描：純函式，用 spec.day 跑一年（持卡比例從 0 開始自然爬升）。
// 用法：npx tsx --tsconfig tsconfig.json server/src/bots/cardsweep.ts [店數=20] [等級=9]
// 看的是：櫃台數 × 折扣檔位 × 編成（運能）的一年淨利，相對「沒有交通卡」的增量與櫃台回收天數。
// 目標：加蓋 1–2 座櫃台＋中檔，私鐵日利潤提升 ≤10%；最高檔折扣不是最優；運能吃緊時折扣純虧。
import { ventureRevMult } from "@coidle/shared";
import { CARD, CARD_TRANSIT, FIN, cardDay, cardOf, SPECS, summarizeWeatherDay, weatherAt, type GCtx, type GState, type WeatherKind } from "@coidle/shared";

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

function year(trains: number, counters: number, tier: 0 | 1 | 2, partners?: { finance?: boolean; tech?: boolean }): number {
  const v: GState = {
    since: 0,
    assets: { tracks: 4, stations: 5, trains, ...(counters ? { counter: counters } : {}) },
    prices: { fare: 1 },
    xp: {},
    hist: [],
    profit: 0,
    deep: { rail: { service: 2, contract: 0, ...(counters ? { card: { tier, share: 0, ...(partners ? { interop: 1 } : {}) } } : {}) } },
  };
  let net = 0;
  for (let d = 0; d < 365; d++) {
    const day = START_DAY + d;
    const r = spec.day(v, { day, shops, level, groups: 5000, weather: weatherOf(day), ...(partners ? { railCardPartners: partners } : {}) });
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

// ───── 點數互通（私鐵端）：夥伴＝金融／科技，檔位 1、6 編成 ─────
console.log("== 互通：私鐵一年淨利（6 編成、檔位 1；夥伴的結算款另算在金融端）");
const b6 = year(6, 0, 1);
for (const counters of [1, 2, 3]) {
  const none = year(6, counters, 1);
  const f = year(6, counters, 1, { finance: true });
  const both = year(6, counters, 1, { finance: true, tech: true });
  console.log(`  櫃台${counters}  無互通 ${(none / 1e6).toFixed(1)}M (${(((none - b6) / b6) * 100).toFixed(1)}%)  金融互通 ${(f / 1e6).toFixed(1)}M (${(((f - b6) / b6) * 100).toFixed(1)}%)  金融＋科技 ${(both / 1e6).toFixed(1)}M (${(((both - b6) / b6) * 100).toFixed(1)}%)`);
}

// ───── 點數互通（金融端）：穩態一天的收支，卡友滿載、中檔／高檔 ─────
console.log("\n== 互通：金融集團卡穩態日損益（卡友滿載；railShare＝0.5；含結算給私鐵）");
for (const centers of [1, 3]) {
  for (const tier of [1, 2] as const) {
    const row = (on: 0 | 1) => {
      const v = { assets: { center: centers }, deep: { finance: { reserve: FIN.reserveBase * 5, card: { tier, holders: centers * CARD.holdersPerCenter, liab: 0, issued: 0, redeemed: 0, expired: 0, mallGroups: 3500, interop: on, railShare: on ? 0.5 : 0 } } } };
      let profit = 0;
      let paid = 0;
      for (let d = 0; d < 60; d++) {
        const k = cardDay(v, START_DAY + d);
        profit += k.revenue * ventureRevMult("finance") - k.cost;
        paid += cardOf(v).railPaid ?? 0;
      }
      return { profit: profit / 60, paid: paid / 60, holders: cardOf(v).holders };
    };
    const a = row(0);
    const b = row(1);
    console.log(`  中心${centers} 檔位${tier}  無互通 日利潤 ${(a.profit / 1e3).toFixed(0)}K  互通 ${(b.profit / 1e3).toFixed(0)}K（其中結算給私鐵 ${(b.paid / 1e3).toFixed(0)}K/日）  差 ${(((b.profit - a.profit) / Math.max(1, Math.abs(a.profit))) * 100).toFixed(1)}%`);
  }
}
void CARD_TRANSIT;
