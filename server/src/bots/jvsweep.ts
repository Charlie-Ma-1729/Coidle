// 合資事業（JV）與集團層決策工具的平衡檢查：純函式、不跑完整模擬。
// 用法：npx tsx --tsconfig tsconfig.json server/src/bots/jvsweep.ts
// 看的是：(1) 夥伴的年報酬率與「自己獨資同金額」比較（合資不能是必投：夥伴 ≤ 獨資）；(2) 經營者的報酬率不能比獨資高；
//         (3) 事業出售 1.4× 估值的「溢價搬錢」每次最多多少；(4) 業績考核的目標對各事業合理經營的安全邊際。
import { ALL_VENTURE_BY_KIND, JV, REVIEW, SALE, jvCapitalSplit, jvLiquidation, jvNet, jvPayout, reviewTarget, salePriceRange, ventureValue } from "@coidle/shared";

// 一年淨利（ventsweep2 的代表組合，單位：元）與投入（開辦費＋資產）
const CASES = [
  { name: "物流 trucks8 cold1", cost: ALL_VENTURE_BY_KIND.logistics!.cost, invest: 56.6e6, yearNet: 48e6, assetShare: 0.7 },
  { name: "廣告 screens8 studio1", cost: ALL_VENTURE_BY_KIND.ads!.cost, invest: 30.4e6, yearNet: 65.4e6, assetShare: 0.6 },
  { name: "飯店 rooms32 onsen2", cost: ALL_VENTURE_BY_KIND.hotel!.cost, invest: 82.2e6, yearNet: 136.8e6, assetShare: 0.75 },
  { name: "電力 solar11", cost: ALL_VENTURE_BY_KIND.energy!.cost, invest: 59e6, yearNet: 74.3e6, assetShare: 0.7 },
];
const f = (n: number) => `${(n / 1e6).toFixed(1)}M`;
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

console.log("== (1)(2) 合資 360 天：夥伴／經營者 與 獨資同金額 的報酬率（含清算；現金不夠分的部分留到下次）");
console.log("事業                    夥伴%  總出資    夥伴淨收益  夥伴ROI  獨資ROI  經營者ROI  經營者獨資ROI");
for (const c of CASES) {
  for (const share of [0.2, 0.3, 0.5]) {
    const total = Math.round(c.invest * 2); // 總出資＝投入的兩倍（留現金周轉）
    const split = jvCapitalSplit(total, Math.round(share * 100));
    // 事業：開辦後累計損益從 −開辦費起算；每天賺 yearNet/360；資產價值＝資產投入 × 回收比例 0.6
    let cash = total - c.cost - (c.invest - c.cost);
    let profit = -c.cost - (c.invest - c.cost);
    const jv = { share, hwm: profit, lastPay: 0 };
    let paid = 0;
    for (let day = 1; day <= 360; day++) {
      const net = c.yearNet / 360;
      cash += net;
      profit += net;
      const r = jvPayout({ profit, cash }, jv, day);
      if (r) {
        cash -= r.gross;
        paid += r.gross;
        jv.hwm = r.hwm;
        jv.lastPay = r.lastPay;
      }
    }
    const assets = (c.invest - c.cost) * 0.6;
    const liq = jvLiquidation(cash, assets, share, paid);
    const partnerGet = jvNet(paid) + jvNet(liq);
    const partnerRoi = (partnerGet - split.partner) / split.partner;
    const soloRoi = (c.yearNet + assets + (total - c.invest) - total) / total; // 獨資同金額：賺到的利潤＋資產＋剩現金 − 本金
    const opGet = cash + assets - liq; // 清算後經營者拿到的剩餘（已分配與清算都是夥伴毛額，手續費不歸經營者）
    const opRoi = (opGet - split.operator) / split.operator;
    console.log(`${c.name.padEnd(22)} ${String(Math.round(share * 100)).padStart(4)}%  ${f(total).padStart(7)}  ${f(partnerGet - split.partner).padStart(9)}  ${pct(partnerRoi).padStart(7)}  ${pct(soloRoi).padStart(7)}  ${pct(opRoi).padStart(8)}  ${pct(soloRoi).padStart(10)}`);
  }
}

console.log("\n== (3) 事業出售：成交價上限（估值 1.4×）相對估值的最大溢價，與買方回收");
for (const c of CASES) {
  const value = ventureValue((c.invest - c.cost) * 0.6, c.yearNet / 360);
  const r = salePriceRange(value);
  console.log(`${c.name.padEnd(22)} 估值 ${f(value).padStart(7)}  價格 ${f(r.min)}–${f(r.max)}  最大溢價 ${f(r.max - value)}  買方以 ${f(r.max)} 買入的回收天數 ${Math.round(r.max / (c.yearNet / 360))}`);
}

console.log("\n== (4) 業績考核：目標＝開辦費 × " + pct(REVIEW.targetPct) + "／" + REVIEW.periodDays + " 天；合理經營的季營運淨利 ÷ 目標");
for (const c of CASES) {
  const q = c.yearNet / 4;
  console.log(`${c.name.padEnd(22)} 季營運淨利 ${f(q).padStart(7)}  目標 ${f(reviewTarget(c.cost)).padStart(6)}  安全邊際 ${(q / reviewTarget(c.cost)).toFixed(1)}×`);
}
console.log(`\n常數：JV 手續費 ${pct(JV.fee)}、分配週期 ${JV.payoutDays} 天；出售價限 ${SALE.minMult}–${SALE.maxMult}×估值、至少開辦 ${SALE.minAgeDays} 天。`);
