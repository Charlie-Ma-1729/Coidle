// 鬧場強度：同一座商場比較「沒事／沒人管／馬上報警／鬧大才報警」一個遊戲日＋隔日的損失
//   npx tsx --tsconfig tsconfig.json server/src/bots/rowdysim.ts
import { ROWDY, WORLD_EPOCH_MS, type MallState, type RowdyScale } from "@coidle/shared";
import { createInitialState } from "../sim/state";
import { stepTick } from "../sim/step";
import { callPolice, startRowdy } from "../sim/rowdy";

type Plan = "none" | "ignore" | "early" | "late";
const start = Math.floor(WORLD_EPOCH_MS / 300_000) + 288 * 3 + 288 / 4;

function run(seed: number, plan: Plan, scale: RowdyScale) {
  const s: MallState = createInitialState(seed, start);
  s.level = 3;
  s.funds = 500_000_000;
  for (let i = 0; i < 288; i++) stepTick(s);
  let revenue = 0;
  const clean0 = s.cleanliness;
  const rep0 = s.localRep;
  let repair = 0;
  if (plan !== "none") startRowdy(s, { id: 1, scale, c: 1, gang: false });
  let minClean = s.cleanliness;
  for (let i = 0; i < 288 * 2; i++) {
    if (plan === "early" && i === 1) callPolice(s);
    if (plan === "late" && i === ROWDY.escalateTicks) callPolice(s);
    const day = s.today.day;
    const before = s.today.revenue;
    const r0 = s.rowdy?.closed?.length ?? 0;
    const funds = s.funds;
    stepTick(s);
    if (!r0 && (s.rowdy?.closed?.length ?? 0) > 0) repair += Math.round(ROWDY.burst.repair * s.level * (s.rowdy!.power ?? 0));
    void funds;
    revenue += s.today.day === day ? s.today.revenue - before : s.today.revenue;
    minClean = Math.min(minClean, s.cleanliness);
  }
  return { revenue, repair, clean: clean0 - minClean, rep: rep0 - s.localRep };
}

const seeds = [11, 22, 33, 44, 55, 66];
for (const scale of [1, 2, 3] as const) {
  const sum = (plan: Plan) => seeds.map((n) => run(n, plan, scale)).reduce((a, r) => ({ revenue: a.revenue + r.revenue / seeds.length, clean: a.clean + r.clean / seeds.length, rep: a.rep + r.rep / seeds.length, repair: a.repair + r.repair / seeds.length }), { revenue: 0, clean: 0, rep: 0, repair: 0 });
  const base = sum("none");
  console.log(`規模 ${scale}`);
  for (const plan of ["ignore", "early", "late"] as const) {
    const r = sum(plan);
    console.log(`  ${plan.padEnd(7)} 兩日營收 ${((r.revenue / base.revenue - 1) * 100).toFixed(1)}%　清潔最多 -${(r.clean - base.clean).toFixed(1)}　口碑 -${(r.rep - base.rep).toFixed(1)}　修理費 ¥${Math.round(r.repair).toLocaleString("en-US")}　兩日營收約 ¥${Math.round(base.revenue).toLocaleString("en-US")}`);
  }
}
