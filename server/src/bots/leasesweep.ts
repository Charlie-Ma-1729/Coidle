// 用法：npx tsx --tsconfig tsconfig.json server/src/bots/leasesweep.ts [天數] [商場等級] [知名度]
// 招商 vs 自營對照：同一組 6 間業態，分別「全自營／3 自營＋3 招商／全招商」，其餘功能全關（店面固定），
// 看最後一半天數的日均淨利（含租金收入、扣進貨與固定開銷）。
// 目標（2026-12-02 改）：單店招商毛利率與自營差 30% 以內（自營÷招商 ≤ 1.43），再加品牌帶客。
import { CATEGORY_BY_ID, TICKS_PER_DAY, marketRent, baselineRevenue, type MallState, type Tenant } from "@coidle/shared";
import { runBot } from "./bots";
import { makeShop } from "../sim/state";
import { applyTenantToShop } from "../sim/leasing";

const days = Number(process.argv[2] ?? 40);
const level = Number(process.argv[3] ?? 3);
const fame = Number(process.argv[4] ?? 55);
const seeds = [101, 202, 303, 404];
const keep = Math.max(8, Math.floor(days / 2));

const SETS: Record<string, string[]> = {
  低毛利: ["grocery", "takoyaki", "kushikatsu", "ramen", "convenience", "udon"],
  中毛利: ["sushi", "yakiniku", "izakaya", "hotpot", "tonkatsu", "teppanyaki"],
  高毛利: ["yoga", "dental", "cram_school", "photo_studio", "nail", "luggage"],
  混合: ["ramen", "shoes", "karaoke", "yoga", "sushi", "kissaten"],
};

/** leaseMask[i]＝true 表示第 i 間招商 */
function setup(s: MallState, cats: string[], leaseMask: boolean[]): void {
  s.level = level;
  const keepSlots = s.slots.slice(0, cats.length);
  s.shops.length = 0;
  for (const sl of s.slots) sl.shopId = null;
  cats.forEach((c, i) => {
    const slot = keepSlots[i];
    if (!slot) return;
    const shop = makeShop(s, c, c, slot.id);
    if (leaseMask[i]) {
      const t: Tenant = {
        brand: `租戶${i}`,
        quality: 0.65,
        fame,
        rent: Math.round((marketRent(c) * (1.15 - 0.35 * (fame / 100))) / 100) * 100,
        commission: 0.11,
        startTick: 0,
        endTick: 9999 * TICKS_PER_DAY,
        lockEndTick: 0,
        satisfaction: 60,
        lowDays: 0,
      };
      applyTenantToShop(shop, t);
    }
    s.shops.push(shop);
    slot.shopId = shop.id;
  });
}

function run(cats: string[], mask: boolean[]): { profit: number; vacated: number } {
  let profit = 0;
  let n = 0;
  let vacated = 0;
  for (const seed of seeds) {
    const r = runBot("diligent", seed, days, {
      sampleEvery: 1,
      mutate: (s) => setup(s, cats, mask),
      features: { expand: false, lease: false, tech: false, promo: false, research: false, regulars: false, refresh: true, upkeep: true },
    });
    for (const rep of r.final.reports.slice(-keep)) {
      profit += rep.profit;
      n++;
    }
    vacated += mask.filter(Boolean).length - r.final.shops.filter((x) => x.mode === "lease" && x.tenant).length;
  }
  return { profit: profit / n, vacated };
}

const M = (x: number) => (x / 1e6).toFixed(2) + "M";
console.log(`Lv.${level}，租戶知名度 ${fame}，${days} 天（取最後 ${keep} 天日均淨利），${seeds.length} 個種子`);
function tenantRevRatio(cats: string[]): number {
  let rev = 0, base = 0;
  for (const seed of seeds.slice(0, 2)) {
    const r = runBot("diligent", seed, days, { sampleEvery: 1, mutate: (s) => setup(s, cats, cats.map(() => true)), features: { expand: false, lease: false, tech: false, promo: false, research: false, regulars: false, refresh: true, upkeep: true } });
    for (const rep of r.final.reports.slice(-keep)) for (const sh of rep.shops) { rev += sh.revenue; base += baselineRevenue(sh.category); }
  }
  return rev / base;
}
let sumD = 0;
let sumMix = 0;
let sumL = 0;
for (const [name, cats] of Object.entries(SETS)) {
  const cash = cats.map((c) => {
    const x = CATEGORY_BY_ID[c];
    return x ? 1 : 0;
  });
  if (cash.some((v) => !v)) {
    console.log(`${name}：有業態不存在，略過`);
    continue;
  }
  const d = run(cats, cats.map(() => false));
  const mix = run(cats, cats.map((_, i) => i % 2 === 1));
  const l = run(cats, cats.map(() => true));
  sumD += d.profit;
  sumMix += mix.profit;
  sumL += l.profit;
  const mid = (d.profit + l.profit) / 2;
  const rr = tenantRevRatio(cats);
  console.log(
    `【${name}】全自營 ${M(d.profit)}｜混搭 ${M(mix.profit)}（線性中點 ${M(mid)}，帶客紅利 ${M(mix.profit - mid)}）｜全招商 ${M(l.profit)}（撤櫃 ${l.vacated}，租戶營收/基準 ${rr.toFixed(2)}）｜自營÷招商 ${(d.profit / l.profit).toFixed(2)}`,
  );
}
console.log(`\n合計：全自營 ${M(sumD)}｜混搭 ${M(sumMix)}｜全招商 ${M(sumL)}｜自營÷招商 ${(sumD / sumL).toFixed(2)}（目標：單店招商≥自營 7 成，即 ≤1.43）`);
