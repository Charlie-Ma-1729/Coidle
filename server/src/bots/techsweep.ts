// 科技・電商支付（tech）平衡掃描：純函式，用 techDay 跑 3 年，比「小／中／滿配」與各種方案。
// 用法：npx tsx --tsconfig tsconfig.json server/src/bots/techsweep.ts
// 看：(1) 日利潤隨規模單調上升（滿配不比半配差）；(2) 起步回收天數；(3) 點數、配送費、促銷、價格全壓不是最優；(4) 資安與取貨櫃站的取捨。
// sweep 直接呼叫每日函式，要自己乘 ventureRevMult（別雙重乘）。
import { TECH, TECH_SPEC, SPECS, techDay, techOf, ventureRevMult, type GState } from "@coidle/shared";

const START = Math.floor(Date.UTC(2027, 3, 1) / 86_400_000);
const DAYS = 1080;
const spec = SPECS.tech ?? TECH_SPEC;

interface Plan {
  name: string;
  fc: number;
  lockers: number;
  hubs: number;
  price?: number;
  points?: 0 | 1 | 2 | 3;
  ship?: 0 | 1 | 2;
  promo?: 0 | 1 | 2;
  sec?: 0 | 1 | 2;
  push?: 0 | 1 | 2;
  link?: number;
  focus?: string;
  tower?: number;
  wifi?: number;
  buy?: number;
  ana?: 0 | 1 | 2;
}

function run(p: Plan) {
  const cost = (id: "fc" | "locker" | "hub" | "tower" | "wifi" | "buy") => spec.assets.find((a) => a.id === id)!.cost;
  const invest = spec.cost + p.fc * cost("fc") + p.lockers * cost("locker") + p.hubs * cost("hub") + (p.tower ?? 0) * cost("tower") + (p.wifi ?? 0) * cost("wifi") + (p.buy ?? 0) * cost("buy");
  const v = { since: 0, assets: { fc: p.fc, locker: p.lockers, hub: p.hubs, tower: p.tower ?? 0, wifi: p.wifi ?? 0, buy: p.buy ?? 0 }, prices: { ec: p.price ?? 1 }, xp: {}, hist: [], profit: 0, deep: { tech: {} } } as unknown as GState;
  v.focus = p.focus ?? (p.fc > 0 ? "ec" : "pay");
  v.focus = p.focus ?? (p.fc > 0 ? "ec" : p.hubs > 0 ? "pay" : (p.tower ?? 0) + (p.wifi ?? 0) > 0 ? "net" : "supply");
  const d = techOf(v);
  d.link = p.link ?? 10;
  d.points = p.points ?? 0;
  d.ship = p.ship ?? 1;
  d.promo = p.promo ?? 0;
  d.sec = p.sec ?? 0;
  d.push = p.push ?? 1;
  d.ana = p.ana ?? 0;
  d.mallGroups = 4000;
  const years = [0, 0, 0];
  let cum = -invest;
  let payback = -1;
  let users = 0;
  let late = 0;
  let merch = 0;
  for (let i = 0; i < DAYS; i++) {
    const r = techDay(v, { day: START + i, shops: 20, level: 8, groups: 5000 });
    const net = r.revenue * ventureRevMult("tech") - r.cost;
    years[Math.floor(i / 360)]! += net;
    cum += net;
    if (payback < 0 && cum >= 0) payback = i;
    if (i >= 720) {
      users += r.m.users ?? 0;
      late += r.m.late ?? 0;
      merch += r.m.merchants ?? 0;
    }
  }
  const n = DAYS - 720;
  return { invest, perDay: years[2]! / 360, y1: years[0]! / 360, payback, users: users / n, late: late / n, merch: merch / n };
}

const M = (x: number) => (x / 1e6).toFixed(2).padStart(8);
const show = (p: Plan) => {
  const r = run(p);
  console.log(
    p.name.padEnd(30),
    `投入${M(r.invest)}M`,
    `日利潤(年1)${M(r.y1)}M`,
    `(年3)${M(r.perDay)}M`,
    `回收${r.payback < 0 ? "  >1080" : String(r.payback).padStart(7)}天`,
    `會員${Math.round(r.users).toString().padStart(7)}`,
    `晚到${(r.late * 100).toFixed(0)}%`,
    `加盟${Math.round(r.merch).toString().padStart(5)}`,
  );
};

console.log(`收入係數 tech=${ventureRevMult("tech")}；物流中心 ${TECH.fcCap} 單/日`);
console.log("\n=== 規模（點數 0、配送費 1、促銷 0、開拓 1、商場 10 間店）===");
for (const [name, fc, lockers, hubs] of [
  ["起步：1 中心", 1, 0, 0],
  ["起步：1 中心＋1 櫃＋1 支付", 1, 1, 1],
  ["中：2 中心＋2 櫃＋1 支付", 2, 2, 1],
  ["中：3 中心＋3 櫃＋2 支付", 3, 3, 2],
  ["大：6 中心＋6 櫃＋4 支付", 6, 6, 4],
  ["滿：9 中心＋9 櫃＋6 支付", 9, 9, 6],
] as const)
  show({ name, fc, lockers, hubs });
console.log("\n=== 只做一條線（3 中心＋3 櫃＋2 支付規模）===");
show({ name: "只電商（3 中心＋3 櫃）", fc: 3, lockers: 3, hubs: 0, focus: "ec" });
show({ name: "只支付（0 中心，6 營運中心）", fc: 0, lockers: 0, hubs: 6, focus: "pay" });
show({ name: "兩條，專攻電商", fc: 3, lockers: 3, hubs: 2, focus: "ec" });
show({ name: "兩條，專攻支付", fc: 3, lockers: 3, hubs: 2, focus: "pay" });
console.log("\n=== 起步（1 中心＋1 櫃＋1 支付）：價格 ===");
for (const price of [0.85, 1, 1.1, 1.2, 1.35]) show({ name: `價格 ×${price}`, fc: 1, lockers: 1, hubs: 1, price });
console.log("\n=== 中配（3 中心＋3 櫃＋2 支付）：點數、配送費、促銷、資安、開拓 ===");
for (const points of [0, 1, 2, 3] as const) show({ name: `點數 ${points} 級`, fc: 3, lockers: 3, hubs: 2, points });
for (const ship of [0, 1, 2] as const) show({ name: `配送費方案 ${ship}`, fc: 3, lockers: 3, hubs: 2, ship });
for (const promo of [0, 1, 2] as const) show({ name: `促銷 ${promo} 級`, fc: 3, lockers: 3, hubs: 2, promo });
for (const sec of [0, 1, 2] as const) show({ name: `資安 ${sec} 級`, fc: 3, lockers: 3, hubs: 2, sec });
for (const push of [0, 1, 2] as const) show({ name: `開拓團隊 ${push} 級`, fc: 3, lockers: 3, hubs: 2, push });
console.log("\n=== 商場連動：商場店數 0／10／30（3 中心＋3 櫃＋2 支付）===");
for (const link of [0, 10, 30]) show({ name: `商場 ${link} 間店`, fc: 3, lockers: 3, hubs: 2, link });

console.log("\n=== 7.3b 通信（單獨一條線；商場 10 間店）===");
for (const [name, tower, wifi, ana] of [
  ["1 基地台", 1, 0, 0],
  ["3 基地台", 3, 0, 0],
  ["6 基地台", 6, 0, 0],
  ["1 館內網路", 0, 1, 0],
  ["3 館內網路", 0, 3, 0],
  ["3 館內網路＋基本分析", 0, 3, 1],
  ["3 館內網路＋進階分析", 0, 3, 2],
  ["6 基地台＋3 網路＋進階分析", 6, 3, 2],
] as const)
  show({ name, fc: 0, lockers: 0, hubs: 0, tower, wifi, ana });
console.log("\n=== 7.3c 採購中心（元件貿易本身；折扣見下）===");
for (const buy of [1, 2, 4, 6]) show({ name: `${buy} 採購中心`, fc: 0, lockers: 0, hubs: 0, buy });
console.log("\n=== 7.3c 折扣值不值得：商場整棵科技樹研發費 vs 採購中心投入 ===");
(async () => {
  const { TECHS } = await import("@coidle/shared");
  const { procureDiscount } = await import("@coidle/shared");
  const tree = TECHS.reduce((a, x) => a + x.cost, 0);
  const buyCost = spec.assets.find((a) => a.id === "buy")!.cost;
  for (const n of [1, 2, 3, 4, 5, 6]) {
    const saved = tree * procureDiscount(n);
    console.log(`${n} 座：折 ${(procureDiscount(n) * 100).toFixed(1)}%，整棵科技樹省 ${(saved / 1e6).toFixed(0)}M，投入 ${((n * buyCost) / 1e6).toFixed(0)}M＋開辦，省/投入 ${(saved / (n * buyCost)).toFixed(2)}`);
  }
})();
