// 不動產（estate）平衡掃描：各種持有組合、租金倍率，跑 3 年看年報酬與回本。純規則（estateDay），不跑整個商場。
// 用法：npx tsx --tsconfig tsconfig.json server/src/bots/estatesweep.ts
import { ventureRevMult } from "@coidle/shared";
import { buildCostOf, estateDay, lotCostOf, type EstateBuilding, type EstateDistrict, type EstateLot, type GState, type PrefId } from "@coidle/shared";

const START = Math.floor(Date.UTC(2027, 3, 1) / 86_400_000); // 2027-04-01
const DAYS = 1080;

interface Plan {
  name: string;
  lots: { d: EstateDistrict; b: EstateBuilding; p?: PrefId }[];
  rent: number;
  /** 同集團私鐵各縣車站數 */
  rail?: Partial<Record<PrefId, number>>;
}

function simulate(p: Plan): { invest: number; y1: number; y2: number; y3: number; roi2: number; payback: number; vacancy: number; occ: number } {
  const lots: EstateLot[] = p.lots.map((x, i) => ({ id: `L${i}`, district: x.d, pref: x.p, build: { kind: x.b, start: START, due: START + (x.b === "housing" ? 40 : 55) } }));
  const invest = p.lots.reduce((s, x) => s + lotCostOf(x.d, x.p) + buildCostOf(x.b, x.p), 0);
  const v = { since: 0, assets: {}, prices: { rent: p.rent }, xp: {}, hist: [], profit: 0, deep: { estate: { lots } } } as unknown as GState;
  const years = [0, 0, 0];
  let cum = -invest;
  let payback = -1;
  let vac = 0;
  let occ = 0;
  let nOcc = 0;
  for (let i = 0; i < DAYS; i++) {
    const day = START + i;
    for (const l of lots) if (l.build && day >= l.build.due) { l.building = l.build.kind; l.since = day; delete l.build; }
    const r = estateDay(v, { day, shops: 20, level: 9, groups: 5000, railStations: p.rail });
    const net = r.revenue * ventureRevMult("estate") - (r.cost - (r.noncash ?? 0));
    years[Math.floor(i / 360)]! += net;
    cum += net;
    if (payback < 0 && cum >= 0) payback = i;
    if (i >= 360) {
      vac += r.m.vacancy ?? 0;
      const o = ((r.m.occHouse ?? 0) + (r.m.occOffice ?? 0)) / ((r.m.occHouse ? 1 : 0) + (r.m.occOffice ? 1 : 0) || 1);
      occ += o;
      nOcc++;
    }
  }
  return { invest, y1: years[0]!, y2: years[1]!, y3: years[2]!, roi2: years[1]! / invest, payback, vacancy: vac / (DAYS - 360), occ: occ / Math.max(1, nOcc) };
}

const rep = (n: number, d: EstateDistrict, b: EstateBuilding, p?: PrefId) => Array.from({ length: n }, () => ({ d, b, p }));
const plans: Plan[] = [];
for (const rent of [1.0, 1.09, 1.2]) {
  plans.push({ name: `住宅街×4 住宅`, lots: rep(4, "town", "housing"), rent });
  plans.push({ name: `駅前×4 商辦`, lots: rep(4, "front", "office"), rent });
  plans.push({ name: `駅前×4 住宅`, lots: rep(4, "front", "housing"), rent });
  plans.push({ name: `郊外×4 住宅`, lots: rep(4, "suburb", "housing"), rent });
  plans.push({ name: `郊外×4 商辦`, lots: rep(4, "suburb", "office"), rent });
  plans.push({ name: `混合 8（駅前商辦2＋駅前住宅2＋住宅街住宅4）`, lots: [...rep(2, "front", "office"), ...rep(2, "front", "housing"), ...rep(4, "town", "housing")], rent });
  plans.push({ name: `混合 12（滿持有）`, lots: [...rep(3, "front", "office"), ...rep(3, "front", "housing"), ...rep(4, "town", "housing"), ...rep(2, "suburb", "housing")], rent });
}
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
console.log("組合".padEnd(34), "租金", "投入(百萬)", "年1", "年2", "年3(百萬)", "年2報酬", "回本(天)", "空置/日(千)", "入居");
for (const p of plans) {
  const r = simulate(p);
  console.log(p.name.padEnd(34), p.rent.toFixed(2), (r.invest / 1e6).toFixed(0).padStart(6), (r.y1 / 1e6).toFixed(1).padStart(7), (r.y2 / 1e6).toFixed(1).padStart(6), (r.y3 / 1e6).toFixed(1).padStart(6), pct(r.roi2).padStart(7), String(r.payback).padStart(6), (r.vacancy / 1000).toFixed(0).padStart(6), pct(r.occ));
}

console.log("\n=== 各縣（4 塊住宅街住宅／4 塊駅前商辦，租金 ×1.05）===");
console.log("縣".padEnd(10), "組合".padEnd(10), "投入(百萬)", "年2(百萬)", "年2報酬", "入居");
for (const pref of ["tokyo", "osaka", "aichi", "fukuoka", "miyagi", "okinawa", "ishikawa", "akita"] as const) {
  for (const [name, lots] of [["住宅街住宅", rep(4, "town", "housing", pref)], ["駅前商辦", rep(4, "front", "office", pref)]] as const) {
    const r = simulate({ name, lots: [...lots], rent: 1.05 });
    console.log(pref.padEnd(10), name.padEnd(8), (r.invest / 1e6).toFixed(0).padStart(6), (r.y2 / 1e6).toFixed(1).padStart(8), pct(r.roi2).padStart(8), pct(r.occ));
  }
}
console.log("\n=== 私鐵連動（大阪、駅前×3＋住宅街×3，租金 ×1.05）===");
for (const stations of [0, 2, 5, 8]) {
  const lots = [...rep(3, "front", "office", "osaka"), ...rep(3, "town", "housing", "osaka")];
  const r = simulate({ name: "x", lots, rent: 1.05, rail: { osaka: stations } });
  console.log(`車站 ${stations} 座`.padEnd(10), "年2", (r.y2 / 1e6).toFixed(1).padStart(6), "百萬", "報酬", pct(r.roi2).padStart(6));
}
