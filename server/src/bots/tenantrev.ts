import { TICKS_PER_DAY, baselineRevenue, type MallState, type Tenant } from "@coidle/shared";
import { runBot } from "./bots";
import { makeShop } from "../sim/state";
import { applyTenantToShop } from "../sim/leasing";

/** 量一組業態（最多 6 間）的租戶店「實際營收 ÷ 基準營收」：Lv.3、知名度 55、滿意度 90，全招商，取最後 10 天均值。 */
export function measureTenantRev(cats: string[], days = 24, seed = 101): Record<string, number> {
  const setup = (s: MallState): void => {
    s.level = 3;
    s.shops.length = 0;
    for (const sl of s.slots) sl.shopId = null;
    cats.forEach((c, k) => {
      const slot = s.slots[k]!;
      const shop = makeShop(s, c, c, slot.id);
      const t: Tenant = { brand: `T${k}`, quality: 0.65, fame: 55, rent: 1000, commission: 0.11, startTick: 0, endTick: 9999 * TICKS_PER_DAY, lockEndTick: 0, satisfaction: 90, lowDays: 0 };
      applyTenantToShop(shop, t);
      s.shops.push(shop);
      slot.shopId = shop.id;
    });
  };
  const r = runBot("diligent", seed, days, { sampleEvery: 1, mutate: setup, features: { expand: false, lease: false, tech: false, promo: false, research: false, regulars: false, refresh: true, upkeep: true } });
  const reps = r.final.reports.slice(-10);
  const out: Record<string, number> = {};
  for (const c of cats) {
    let rev = 0;
    let n = 0;
    for (const rep of reps) for (const sh of rep.shops) if (sh.category === c) { rev += sh.revenue; n++; }
    out[c] = n > 0 ? rev / n / baselineRevenue(c) : 0;
  }
  return out;
}
