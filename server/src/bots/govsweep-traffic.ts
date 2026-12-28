// 來客型案件多種子比較。用法：npx tsx --tsconfig tsconfig.json server/src/bots/govsweep-traffic.ts [案件id] [種子數] [觀察天數]
import { CASE_BY_ID, dayOfTick } from "@coidle/shared";
import { runBot } from "./bots";

const id = process.argv[2] ?? "nm0_0";
const seeds = Number(process.argv[3] ?? 8);
const window = Number(process.argv[4] ?? 90);
const days = 60 + window + 1;
const c = CASE_BY_ID[id]!;
const diffs: number[] = [];
const bases: number[] = [];
for (let seed = 1; seed <= seeds; seed++) {
  const total = (withCase: boolean) => {
    let profit = 0;
    let revenue = 0;
    runBot("diligent", seed * 101, days, {
      dailyHook: (s, d) => {
        if (d >= days - window) {
          profit += s.reports.at(-1)?.profit ?? 0;
          revenue += s.reports.at(-1)?.revenue ?? 0;
        }
        if (withCase && d === 60) s.govCases = [{ id, from: dayOfTick(s.tick), until: dayOfTick(s.tick) + c.days - 1 }];
        return s;
      },
    });
    return { profit, revenue };
  };
  const base = total(false);
  const got = total(true);
  diffs.push(got.profit - base.profit);
  bases.push(base.revenue);
  const mean = diffs.reduce((a, x) => a + x, 0) / diffs.length;
  console.log(`seed=${seed * 101}　利潤差 ${Math.round((got.profit - base.profit) / 1e4)}萬　營收差 ${((got.revenue / base.revenue - 1) * 100).toFixed(1)}%　累計平均 ${Math.round(mean / 1e4)}萬`);
}
const estimate = (bases.reduce((a, x) => a + x, 0) / bases.length) * ((c.traffic ?? 1) - 1) * 0.3;
console.log(`${c.name}：${window} 天平均利潤差 ${Math.round(diffs.reduce((a, x) => a + x, 0) / diffs.length / 1e4)}萬；公式預估 ${Math.round(estimate / 1e4)}萬；為正的種子 ${diffs.filter((x) => x > 0).length}/${diffs.length}`);
