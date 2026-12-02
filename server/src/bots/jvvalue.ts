// 合資清算的深度價值比例檢查（見 docs/venture-jv.md）。用法：npx tsx --tsconfig tsconfig.json server/src/bots/jvvalue.ts
import { ALL_VENTURE_BY_KIND, SPECS, JV, jvAssetValue, jvDeepValue, jvLiquidation, jvCapitalSplit, jvNet, vScale, type GState } from "@coidle/shared";
const f = (n: number) => `${(n / 1e6).toFixed(0)}M`;
const g = (kind: string, assets: Record<string, number>, deep: Record<string, unknown>): GState => ({ since: 0, assets, prices: {}, xp: {}, hist: [], profit: 0, deep }) as unknown as GState;
const cases: [string, Record<string, number>, Record<string, unknown>][] = [
  ["food", { plant: 3, shelf: 3, outlet: 4 }, { food: { brands: [0, 1, 2].map((i) => ({ dish: "d" + i, name: "x", icon: "", q: 80, sig: true, ver: 1, rarity: 70, made: 80_000 })) } }],
  ["food", { plant: 3, shelf: 3 }, { food: { brands: [0, 1, 2].map((i) => ({ dish: "d" + i, name: "x", icon: "", q: 80, sig: true, ver: 1, rarity: 90, made: 0 })) } }],
  ["tech", { fc: 2, locker: 2, hub: 1, tower: 3, wifi: 2, buy: 2 }, { tech: { users: 28_500 } }],
  ["pharma", { store: 5, clinic: 2, depot: 1, lab: 3 }, { pharma: { rnd: { products: [{}, {}] } } }],
  ["talent", {}, { talent: { artists: Array.from({ length: 6 }, () => ({ pop: 50, pot: 80 })) } }],
];
console.log("種類  開辦費  設施清算價  深度價值  深度/（設施+開辦）  夥伴30%清算（現金0）");
for (const [k, a, d] of cases) {
  const v = g(k, a, d);
  const asset = jvAssetValue(SPECS[k]!.assets, a);
  const dv = jvDeepValue(k, v);
  const cost = ALL_VENTURE_BY_KIND[k]!.cost;
  console.log(k.padEnd(7), f(cost).padStart(7), f(asset).padStart(8), f(dv).padStart(8), (dv / Math.max(1, asset + cost)).toFixed(2).padStart(8), f(jvLiquidation(0, asset + dv, 0.3, 0)));
}
