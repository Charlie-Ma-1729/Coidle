// 用法：npx tsx --tsconfig tsconfig.json server/src/bots/directrevsweep.ts
// 量每個業態「自營一級店實際營收 ÷ 基準營收」，填進 shared/lease.ts 的 DIRECT_REV_RATIO（招商頁「比一比」用）。
// 條件和 tenantrevsweep 一致：Lv.3、每 6 間一組、種子 101、24 天取後 10 天。改了需求、價格或容量後要重跑。
import { CATEGORIES, baselineRevenue, type MallState } from "@coidle/shared";
import { runBot } from "./bots";
import { makeShop } from "../sim/state";

const all = CATEGORIES.filter((c) => !c.facility).map((c) => c.id);
const out: string[] = [];
for (let i = 0; i < all.length; i += 6) {
  const cats = all.slice(i, i + 6);
  const r = runBot("diligent", 101, 24, {
    sampleEvery: 1,
    features: { expand: false, lease: false, tech: false, promo: false, research: false, regulars: false, refresh: true, upkeep: true },
    mutate: (s: MallState) => {
      s.level = 3;
      s.shops.length = 0;
      for (const sl of s.slots) sl.shopId = null;
      cats.forEach((c, k) => {
        const slot = s.slots[k]!;
        const shop = makeShop(s, c, c, slot.id);
        s.shops.push(shop);
        slot.shopId = shop.id;
      });
    },
  });
  const reps = r.final.reports.slice(-10);
  for (const c of cats) {
    let rev = 0;
    let n = 0;
    for (const rep of reps) for (const sh of rep.shops) if (sh.category === c) { rev += sh.revenue; n++; }
    out.push(`${c}: ${(n > 0 ? rev / n / baselineRevenue(c) : 0).toFixed(2)}`);
  }
}
for (let i = 0; i < out.length; i += 6) console.log(`  ${out.slice(i, i + 6).join(", ")},`);
