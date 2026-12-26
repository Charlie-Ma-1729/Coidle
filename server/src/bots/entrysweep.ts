// 用法：npx tsx --tsconfig tsconfig.json server/src/bots/entrysweep.ts [天數] [商場等級]
// 事業品牌進駐（店面與設施營運商）的收支：每個業態在三組知名度／品質下，事業端日淨利、回收天數、商場端收入；
// 設施另跑「商場自營」對照。簽約條件取行情、不含還價。
import { FACILITY_BY_KIND, entryFacilityFitout, entryFacilityQuote, entryFitout, entryQuality, entryQuote, facilityBaselineRevenue, isFacilityEntry, type MallState } from "@coidle/shared";
import { openChainStore } from "../sim/chainStore";
import { runBot } from "./bots";

const days = Number(process.argv[2] ?? 45);
const level = Number(process.argv[3] ?? 8);
const seeds = [101, 202];
const TIERS: [number, number][] = [[20, 55], [60, 75], [90, 90]];
const SHOPS = ["ramen", "takoyaki", "kissaten", "sushi", "yakiniku", "drugstore", "cosmetics", "clinic", "print_shop", "cram_school", "mobile_shop", "electronics", "luggage", "travel_agency", "convenience", "bank_branch", "insurance_shop", "ev_charging"];
const ONLY = process.argv[4]?.split(",");
const FACILITIES: [string, number[]][] = [["hotel", [1, 3]], ["capsule_hotel", [1, 3]], ["conference", [1, 3]], ["event_space", [1, 3]]];
const features = { expand: false, lease: false, tech: false, promo: false, research: false, regulars: false, refresh: true, upkeep: true };
const k = (x: number) => `${Math.round(x / 1000)}k`;

function setup(s: MallState, units: number, cat: string): void {
  s.level = level;
  s.flags["feature:lease"] = true;
  if (units > 0) s.facilities = [{ kind: cat, units }];
}

function run(cat: string, units: number, fame: number, q: number): { net: number; revenue: number; take: number; fitout: number; alive: number; note: string } {
  let net = 0;
  let revenue = 0;
  let take = 0;
  let n = 0;
  let alive = 0;
  let note = "";
  let fitout = 0;
  for (const seed of seeds) {
    let opened = false;
    runBot("diligent", seed, days, {
      sampleEvery: 1,
      features,
      mutate: (s) => {
        setup(s, units, cat);
        const fac = isFacilityEntry(cat);
        const quote = fac ? entryFacilityQuote(facilityBaselineRevenue(s, FACILITY_BY_KIND[cat]!), fame) : entryQuote(cat, fame);
        fitout = fac ? entryFacilityFitout(cat, units) : entryFitout(cat);
        const err = openChainStore(s, { chain: { entry: 1, owner: 1, vkey: "x", brand: cat }, name: "測試品牌", cat, ...quote, termDays: 360, quality: entryQuality(q), fame });
        if (err) note = err;
        else opened = true;
      },
      dailyHook: (s) => {
        for (const x of s.leasing.chainOutbox ?? []) {
          net += x.revenue - x.cost - x.rent - x.commission;
          revenue += x.revenue;
          take += x.rent + x.commission;
          n++;
        }
        delete s.leasing.chainOutbox;
        return s;
      },
    });
    if (opened) alive++;
  }
  const d = Math.max(1, n);
  return { net: net / d, revenue: revenue / d, take: take / d, fitout, alive: n / (days * seeds.length), note };
}

/** 商場自營同一座設施的日均淨利（營收－成本） */
function self(cat: string, units: number): number {
  let sum = 0;
  let n = 0;
  for (const seed of seeds) {
    const r = runBot("diligent", seed, days, { sampleEvery: 1, features, mutate: (s) => setup(s, units, cat) });
    for (const rep of r.final.reports.slice(-Math.floor(days / 2))) {
      const f = rep.facilities?.find((x) => x.kind === cat);
      if (!f) continue;
      sum += f.revenue - f.cost;
      n++;
    }
  }
  return sum / Math.max(1, n);
}

console.log(`Lv.${level}，${days} 天、${seeds.length} 種子；知名度/品質 ${TIERS.map((t) => t.join("/")).join("、")}`);
const line = (label: string, cat: string, units: number) => {
  const rs = TIERS.map(([f, q]) => run(cat, units, f, q));
  if (rs[0]!.note) return console.log(`${label}：${rs[0]!.note}`);
  const payback = rs.map((r) => (r.net > 0 ? Math.round(r.fitout / r.net) : "—"));
  console.log(
    `${label}｜開辦 ${k(rs[0]!.fitout)}｜事業日淨利 ${rs.map((r) => k(r.net)).join("／")}｜回收天 ${payback.join("／")}｜營業額 ${rs.map((r) => k(r.revenue)).join("／")}｜商場收 ${rs.map((r) => k(r.take)).join("／")}｜有結算天比例 ${rs.map((r) => r.alive.toFixed(2)).join("／")}${units ? `｜商場自營淨利 ${k(self(cat, units))}` : ""}`,
  );
};
for (const c of ONLY ?? SHOPS) line(c, c, 0);
if (!ONLY) for (const [c, us] of FACILITIES) for (const u of us) line(`${c} ×${u}`, c, u);
