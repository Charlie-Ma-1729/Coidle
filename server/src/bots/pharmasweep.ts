// 藥妝・醫療（pharma）平衡掃描：純函式，用 pharmaDay 跑 3 年（含流感／花粉訊號），比「小／中／滿配」與備貨策略。
// 用法：npx tsx --tsconfig tsconfig.json server/src/bots/pharmasweep.ts [氣候區=kt]
// 看：(1) 日利潤隨規模單調上升（滿配不比半配差）；(2) 起步組合回收天數；(3) lazy（固定備貨 3 天）vs diligent（跟著昨天訊號調）差距不要大到必須盯；
//     (4) 全壓價格／全壓庫存不是最優。sweep 直接呼叫每日函式，要自己乘 ventureRevMult（別雙重乘）。
import { PH, PHARMA_SPEC, SPECS, summarizeWeatherDay, ventureRevMult, weatherAt, fluIndex, pharmaDay, pharmaOf, type GCtx, type GState, type WeatherKind } from "@coidle/shared";

let zone = process.argv[2] ?? "kt";
const START = Math.floor(Date.UTC(2027, 3, 1) / 86_400_000);
const DAYS = 1080;
const spec = SPECS.pharma ?? PHARMA_SPEC;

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

interface Plan {
  name: string;
  stores: number;
  clinics: number;
  depots: number;
  doctors?: number;
  price?: number;
  policy?: "fixed" | "diligent";
  cover?: number;
  loyalty?: 0 | 1 | 2;
  link?: number;
  focus?: string;
}

function run(p: Plan): { invest: number; perDay: number; y1: number; y3: number; payback: number; fill: number; spoil: number; lost: number } {
  const assetCost = (id: "store" | "clinic" | "depot") => spec.assets.find((a) => a.id === id)!.cost;
  const invest = spec.cost + p.stores * assetCost("store") + p.clinics * assetCost("clinic") + p.depots * assetCost("depot") + (p.clinics ? PH.licenseFee : 0);
  const v = { since: 0, assets: { store: p.stores, clinic: p.clinics, depot: p.depots }, prices: { retail: p.price ?? 1 }, xp: {}, hist: [], profit: 0, deep: { pharma: {} } } as unknown as GState;
  v.focus = p.focus ?? (p.stores > 0 ? "drug" : "clinic");
  const d = pharmaOf(v);
  d.zone = zone as never;
  d.lic = { state: p.clinics ? "ok" : "none" };
  d.doctors = p.doctors ?? 0;
  d.loyalty = p.loyalty ?? 0;
  d.link = p.link ?? 0;
  d.cover = { cold: p.cover ?? 3, allergy: p.cover ?? 3, cosme: p.cover ?? 3, daily: p.cover ?? 3 };
  const years = [0, 0, 0];
  let cum = -invest;
  let payback = -1;
  let fill = 0;
  let spoil = 0;
  let lost = 0;
  for (let i = 0; i < DAYS; i++) {
    const day = START + i;
    if (p.policy === "diligent") {
      // 看「昨天以前已發生」的訊號調備貨：流感／花粉比一週前高就拉長備貨，退潮就縮短
      const sig = d.sig ?? [];
      const last = sig[sig.length - 1];
      const old = sig[Math.max(0, sig.length - 7)];
      if (last && old) {
        const cov = (rise: number) => Math.max(2, Math.min(7, Math.round(3 + rise * 3)));
        d.cover!.cold = cov(last.flu - old.flu);
        d.cover!.allergy = cov(last.pollen - old.pollen + (last.pollen > 0.5 ? 0.3 : 0));
      }
    }
    const r = pharmaDay(v, { day, shops: 20, level: 8, groups: 5000, weather: weatherOf(day) });
    const net = r.revenue * ventureRevMult("pharma") - r.cost;
    years[Math.floor(i / 360)]! += net;
    cum += net;
    if (payback < 0 && cum >= 0) payback = i;
    if (i >= 360) {
      fill += r.m.fill ?? 0;
      spoil += r.m.spoil ?? 0;
      lost += r.m.lostYen ?? 0;
    }
  }
  return { invest, perDay: years[2]! / 360, y1: years[0]!, y3: years[2]!, payback, fill: fill / (DAYS - 360), spoil: spoil / (DAYS - 360), lost: lost / (DAYS - 360) };
}

const M = (x: number) => (x / 1e6).toFixed(2).padStart(8);
const show = (p: Plan) => {
  const r = run(p);
  console.log(
    p.name.padEnd(34),
    `投入${M(r.invest)}M`,
    `日利潤(年3)${M(r.perDay)}M`,
    `回收${r.payback < 0 ? "  >1080" : String(r.payback).padStart(7)}天`,
    `滿足率${(r.fill * 100).toFixed(0)}%`,
    `過期/日${M(r.spoil)}M`,
    `缺貨/日${M(r.lost)}M`,
  );
};

console.log(`氣候區 ${zone}（${fluIndex(START, zone).toFixed(2)} 為起始日流感指數）`);
console.log("\n=== 規模（備貨 3 天、價格 ×1）===");
for (const [name, stores, clinics, depots] of [
  ["起步：2 店", 2, 0, 0],
  ["起步：2 店＋1 診所", 2, 1, 0],
  ["中：4 店＋1 診所＋1 倉", 4, 1, 1],
  ["中：6 店＋2 診所＋1 倉", 6, 2, 1],
  ["大：9 店＋4 診所＋2 倉", 9, 4, 2],
  ["滿：12 店＋9 診所＋6 倉", 12, 9, 6],
] as const)
  show({ name, stores, clinics, depots, doctors: 0 });
console.log("\n=== 起步 2 店＋1 診所：備貨天數與策略 ===");
for (const cover of [0, 1, 2, 3, 5, 8]) show({ name: `固定備貨 ${cover} 天`, stores: 2, clinics: 1, depots: 0, cover });
show({ name: "diligent（跟著昨天的訊號調）", stores: 2, clinics: 1, depots: 0, policy: "diligent" });
show({ name: "診所專攻（focus=clinic）", stores: 2, clinics: 1, depots: 0, focus: "clinic" });
show({ name: "diligent＋配送倉", stores: 2, clinics: 1, depots: 1, policy: "diligent" });
console.log("\n=== 價格倍率（4 店＋1 診所）===");
for (const price of [0.85, 1, 1.1, 1.2, 1.35]) show({ name: `價格 ×${price}`, stores: 4, clinics: 1, depots: 0, price });
console.log("\n=== 會員點數、加聘醫師、商場連動 ===");
for (const loyalty of [0, 1, 2] as const) show({ name: `會員點數 ${loyalty} 級`, stores: 4, clinics: 1, depots: 0, loyalty });
show({ name: "4 店＋3 診所，不加醫師", stores: 4, clinics: 3, depots: 0, doctors: 0 });
show({ name: "4 店＋3 診所，加聘 3 位醫師", stores: 4, clinics: 3, depots: 0, doctors: 3 });
show({ name: "4 店＋1 診所，商場連動 0 間", stores: 4, clinics: 1, depots: 0, link: 0 });
show({ name: "4 店＋1 診所，商場連動 4 間", stores: 4, clinics: 1, depots: 0, link: 4 });
console.log("\n=== 各氣候區（起步 2 店＋1 診所，diligent）===");
for (const z of ["hk", "th", "kt", "hs", "tk", "ks", "cs", "ky"]) {
  zone = z;
  show({ name: `氣候區 ${z}`, stores: 2, clinics: 1, depots: 0, policy: "diligent" });
}
