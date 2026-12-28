// 政府案件與財政情境。用法：npx tsx --tsconfig tsconfig.json server/src/bots/govsweep.ts [天數] [種子數]
import { AUCTION, CASE_BY_ID, CONSUMPTION_STANDARD, GOV_CASES, LICENSE_GOODS, CATEGORY_BY_ID, POLICIES, dayOfTick, licenseProfit, npcBid, quarterPolicies, reservePrice, taxPortion, h32, type CaseDef, type FiscalBand, type GovFx } from "@coidle/shared";
import { runBot } from "./bots";

const days = Number(process.argv[2] ?? 150);
const seeds = Number(process.argv[3] ?? 2);
const fmt = (n: number) => (Math.abs(n) >= 1e8 ? `${(n / 1e8).toFixed(2)}億` : `${Math.round(n / 1e4)}萬`);
const afterTax = (n: number) => n - taxPortion(n, CONSUMPTION_STANDARD);

/** 只有一個玩家出價時的 2 家 NPC：要贏得出多少（2000 個種子平均） */
const toBeat = (estimate: number) => {
  const reserve = reservePrice([estimate], false);
  let sum = 0;
  for (let i = 0; i < 2000; i++) sum += Math.max(npcBid(reserve, h32(i, 1)), npcBid(reserve, h32(i, 2)));
  return Math.round(sum / 2000);
};

console.log("== 有收入的案件（扣消費稅、法人稅前）");
const sample = ["fc0", "fc4", "fc9", "rd1", "rd3", "rd7"];
for (const id of sample) {
  const c: CaseDef = CASE_BY_ID[id]!;
  const estimate = c.invest ? afterTax(c.revenue! * (c.days - c.buildDays!)) - c.invest : (afterTax(c.revenue!) - (c.cost ?? 0)) * c.days;
  const price = toBeat(estimate);
  console.log(`${c.name}（${c.tier}）預估 ${fmt(estimate)}　要贏約 ${fmt(price)}　剩 ${fmt(estimate - price)}`);
}

console.log("\n== 特許商品（一季毛利／要贏約）：一天 40、100、200 組");
for (const good of LICENSE_GOODS.filter((g) => ["tobacco", "fugu", "crab", "sneaker"].includes(g.id))) {
  console.log(good.name, [40, 100, 200].map((n) => { const p = licenseProfit(good, CATEGORY_BY_ID[good.category]!.refPrice, n); return `${fmt(p)}／${fmt(toBeat(p))}`; }).join("　"));
}

console.log("\n== 來客型案件：有拿到 vs 沒拿到（整段期間累計利潤差）");
for (const id of ["nm0_0", "sp1_0_0"]) {
  const c = GOV_CASES.find((x) => x.id === id)!;
  for (let seed = 1; seed <= seeds; seed++) {
    const total = (withCase: boolean) => {
      let sum = 0;
      runBot("diligent", seed * 101, days, {
        dailyHook: (s, d) => {
          if (d >= days - 30 - 1) sum += s.reports.at(-1)?.profit ?? 0;
          if (withCase && d === days - 30) s.govCases = [{ id, from: dayOfTick(s.tick), until: dayOfTick(s.tick) + c.days - 1 }];
          return s;
        },
      });
      return sum;
    };
    console.log(`${c.name} seed=${seed * 101}　30 天多賺 ${fmt(total(true) - total(false))}`);
  }
}

console.log("\n== 財政情境（每季套同一種狀況的政策）到達等級的日子");
for (const band of ["deficit", "normal", "surplus"] as FiscalBand[]) {
  for (let seed = 1; seed <= seeds; seed++) {
    const r = runBot("diligent", seed * 101, days, {
      dailyHook: (s, d) => {
        if (d % AUCTION.quarterDays !== 0) return s;
        const from = dayOfTick(s.tick);
        s.govFx = quarterPolicies(band, d / AUCTION.quarterDays + seed).flatMap((id): GovFx[] => {
          const p = POLICIES[id];
          return p.traffic ? [{ id, from, until: from + p.days! - 1, traffic: p.traffic }] : [];
        });
        return s;
      },
    });
    console.log(`${band.padEnd(8)} seed=${seed * 101}　${r.levelDays.map((d, lv) => (d === undefined ? "" : `L${lv}=d${d}`)).filter(Boolean).join(" ")}`);
  }
}
