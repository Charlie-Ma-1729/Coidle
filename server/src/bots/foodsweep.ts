// 外食・食品（food）平衡掃描：純函式，用 foodDay 跑 3 年。
// 用法：npx tsx --tsconfig tsconfig.json server/src/bots/foodsweep.ts
// 看：(1) 規模單調上升、起步回收天數；(2) 一座工廠專供一個品牌約 30 天掉一級稀有度；(3) 把最好的配方做到爛（高產量單一品牌）不是最優，分攤到多個品牌較好；
//     (4) 展店不是越多越好（稀釋、供貨跟不上、口碑）；(5) 品管、加班、價格。sweep 直接呼叫每日函式，要自己乘 ventureRevMult（別雙重乘）。
import { FOOD, FOOD_SPEC, vScale, SPECS, STATIONS, foodDay, foodOf, outletCostOf, startRarity, ventureRevMult, type FoodBrand, type GState } from "@coidle/shared";

const START = Math.floor(Date.UTC(2027, 3, 1) / 86_400_000);
const DAYS = 1080;
const spec = SPECS.food ?? FOOD_SPEC;
const cost = (id: "plant" | "shelf" | "outlet") => spec.assets.find((a) => a.id === id)!.cost;
const pick = (tier: string, n: number) => STATIONS.filter((s) => s.tier === tier && s.type !== "air").slice(0, n);

interface Plan {
  name: string;
  plants: number;
  shelves: number;
  outlets?: { tier: string; n: number }[];
  brands?: { q: number; sig: boolean; ver: number; n?: number }[];
  run?: 0 | 1 | 2;
  qa?: 0 | 1 | 2;
  mkt?: 0 | 1 | 2;
  price?: number;
  link?: number;
  rooms?: number;
  /** 外部通路合約（到期自動續簽、每次付簽約金；cold＝有冷鏈倉庫） */
  contracts?: string[];
  cold?: number;
}

function run(p: Plan) {
  const outletStations = (p.outlets ?? []).flatMap((o) => pick(o.tier, o.n));
  const invest = spec.cost + p.plants * cost("plant") + p.shelves * cost("shelf") + outletStations.reduce((a, st) => a + outletCostOf(cost("outlet"), st), 0);
  const v = { since: 0, assets: { plant: p.plants, shelf: p.shelves, outlet: outletStations.length }, prices: { brand: p.price ?? 1 }, xp: {}, hist: [], profit: 0, deep: { food: {} } } as unknown as GState;
  v.focus = p.plants + p.shelves > 0 ? "brand" : "chain";
  const d = foodOf(v);
  d.brands = (p.brands ?? [{ q: 70, sig: true, ver: 0 }]).map(
    (b, i): FoodBrand => ({ dish: `d${i}`, name: `品牌${i}`, icon: "🍱", q: b.q, sig: b.sig, ver: b.ver, rarity: startRarity(b.q, b.sig, b.ver), made: 0 }),
  );
  d.outlets = outletStations.map((st) => ({ st: st.id, day: START }));
  d.run = p.run ?? 1;
  d.qa = p.qa ?? 1;
  d.mkt = p.mkt ?? 0;
  d.rep = 50;
  d.aw = 15;
  d.link = p.link ?? 6;
  d.synRooms = p.rooms ?? 0;
  d.synCold = p.cold ?? 0;
  const ends: Record<string, number> = {};
  d.hist = [];
  const years = [0, 0, 0];
  let cum = -invest;
  let payback = -1;
  let rar0 = 0;
  let rar30 = 0;
  let rarEnd = 0;
  let fill = 0;
  for (let i = 0; i < DAYS; i++) {
    for (const chn of p.contracts ?? []) {
      if ((ends[chn] ?? -1) <= START + i) {
        ends[chn] = START + i + FOOD.channels[chn]!.term;
        cum -= vScale(FOOD.channels[chn]!.fee);
      }
    }
    d.contracts = (p.contracts ?? []).map((chain) => ({ chain, end: ends[chain]! }));
    const r = foodDay(v, { day: START + i, shops: 20, level: 8, groups: 5000, railStations: {} });
    const net = r.revenue * ventureRevMult("food") - r.cost;
    years[Math.floor(i / 360)]! += net;
    cum += net;
    if (payback < 0 && cum >= 0) payback = i;
    const rar = d.brands!.reduce((a, b) => a + b.rarity, 0) / Math.max(1, d.brands!.length);
    if (i === 0) rar0 = rar;
    if (i === 29) rar30 = rar;
    if (i === DAYS - 1) rarEnd = rar;
    if (i >= 720) fill += d.fill ?? 0;
  }
  return { invest, perDay: years[2]! / 360, y1: years[0]! / 360, payback, rar0, rar30, rarEnd, fill: fill / (DAYS - 720) };
}

const M = (x: number) => (x / 1e6).toFixed(2).padStart(8);
const show = (p: Plan) => {
  const r = run(p);
  console.log(
    p.name.padEnd(34),
    `投入${M(r.invest)}M`,
    `日利潤(年1)${M(r.y1)}M`,
    `(年3)${M(r.perDay)}M`,
    `回收${r.payback < 0 ? "  >1080" : String(r.payback).padStart(7)}天`,
    `稀有度 ${r.rar0.toFixed(0)}→d30 ${r.rar30.toFixed(0)}→末 ${r.rarEnd.toFixed(0)}`,
    `外食滿足${(r.fill * 100).toFixed(0)}%`,
  );
};

console.log(`收入係數 food=${ventureRevMult("food")}；工廠 ${FOOD.plantCap} 份/日`);
console.log("\n=== 規模（1 品牌、品管 1、商場 6 間食品店）===");
show({ name: "起步：1 工廠＋1 櫃位", plants: 1, shelves: 1 });
show({ name: "1 工廠＋2 櫃位", plants: 1, shelves: 2 });
show({ name: "2 工廠＋3 櫃位", plants: 2, shelves: 3 });
show({ name: "3 工廠＋3 櫃位", plants: 3, shelves: 3 });
show({ name: "9 工廠＋9 櫃位（滿）", plants: 9, shelves: 9 });
console.log("\n=== 外食分店（1 工廠＋1 櫃位 起，中站）===");
for (const n of [0, 2, 4, 8, 12]) show({ name: `1 工廠＋1 櫃位＋${n} 間中站分店`, plants: 1, shelves: 1, outlets: n ? [{ tier: "m", n }] : [] });
for (const n of [4, 8, 12]) show({ name: `3 工廠＋3 櫃位＋${n} 間中站分店`, plants: 3, shelves: 3, outlets: [{ tier: "m", n }] });
show({ name: "3 工廠＋3 櫃位＋4 特大站＋4 小站", plants: 3, shelves: 3, outlets: [{ tier: "xl", n: 4 }, { tier: "s", n: 4 }] });
console.log("\n=== 稀有度：把最好的配方做到爛 vs 分攤（3 工廠＋3 櫃位）===");
show({ name: "1 個品牌（品質 85 招牌 ×2 精進）", plants: 3, shelves: 3, brands: [{ q: 85, sig: true, ver: 2 }] });
show({ name: "3 個品牌（品質 70 招牌 ×3）", plants: 3, shelves: 3, brands: [{ q: 70, sig: true, ver: 0 }, { q: 70, sig: true, ver: 0 }, { q: 70, sig: true, ver: 0 }] });
show({ name: "1 工廠專供 1 品牌（對照 30 天掉一級）", plants: 1, shelves: 3, brands: [{ q: 75, sig: true, ver: 0 }] });
console.log("\n=== 旋鈕（3 工廠＋3 櫃位＋4 中站分店）===");
const base: Plan = { name: "", plants: 3, shelves: 3, outlets: [{ tier: "m", n: 4 }] };
for (const qa of [0, 1, 2] as const) show({ ...base, name: `品管 ${qa}`, qa });
for (const r of [1, 2] as const) show({ ...base, name: `生產強度 ${r}`, run: r });
for (const mkt of [0, 1, 2] as const) show({ ...base, name: `行銷 ${mkt}`, mkt });
for (const price of [0.85, 1, 1.1, 1.2, 1.35]) show({ ...base, name: `價格 ×${price}`, price });
show({ ...base, name: "有旅館供貨（客房）", rooms: 20 });
show({ ...base, name: "商場 0 間食品店", link: 0 });
show({ ...base, name: "商場 20 間食品店", link: 20 });

console.log("\n=== 外部通路合約（3 工廠＋3 櫃位＋4 中站分店；到期續簽；知名度要夠才簽得到，這裡直接視為有）===");
show({ ...base, name: "無合約" });
show({ ...base, name: "便利商店", contracts: ["cvs"] });
show({ ...base, name: "便利商店＋海外（稀有度會被掏空）", contracts: ["cvs", "export"] });
show({ ...base, name: "電商宅配（冷鏈）", contracts: ["ec"], cold: 1 });
show({ ...base, plants: 2, name: "2 工廠＋便利商店（產能吃緊，違約金）", contracts: ["cvs"] });
show({ ...base, plants: 6, name: "6 工廠＋便利商店＋電商", contracts: ["cvs", "ec"], cold: 1 });
