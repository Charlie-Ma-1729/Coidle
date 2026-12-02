// 金融業（finance）平衡掃描：純函式，用 financeDay＋cardDay 跑 3 年，比分行數、發卡中心數與還元方案。
// 用法：npx tsx --tsconfig tsconfig.json server/src/bots/financesweep.ts
// 看：(1) 日利潤隨規模單調上升；(2) 起步回收天數（目標 150–250 遊戲日、滿規模日利潤 ≈ L5 商場 6M/日的 120–200%）；
// (3) 還元率 3 檔不是最優、2 檔客流加成換不回成本才合理；(4) 準備金不足就停發。
// sweep 直接呼叫每日函式，要自己乘 ventureRevMult（別雙重乘）。
import { CARD, FIN, SPECS, cardDay, cardFx, cardOf, financeDay, reserveOf, ventureRevMult, type GState } from "@coidle/shared";

const START = Math.floor(Date.UTC(2027, 3, 1) / 86_400_000);
const DAYS = 1080;
const spec = SPECS.finance!;

interface Plan {
  name: string;
  branches: number;
  centers: number;
  tier: 0 | 1 | 2 | 3;
  reserve?: number;
  groups?: number;
  brokers?: number;
}

function run(p: Plan) {
  const cost = (id: string) => spec.assets.find((a) => a.id === id)!.cost;
  const reserve = p.reserve ?? FIN.reserveBase;
  const brokers = p.brokers ?? 0;
  const invest = spec.cost + p.branches * cost("branch") + p.centers * cost("center") + brokers * cost("broker");
  const v = { since: 0, assets: { branch: p.branches, center: p.centers, broker: brokers }, prices: { fee: 1 }, xp: {}, hist: [], profit: 0, deep: { finance: { reserve } } } as unknown as GState;
  v.focus = "retail";
  const c = cardOf(v);
  c.tier = p.tier;
  c.mallGroups = p.groups ?? 3500;
  const years = [0, 0, 0];
  let cum = -invest;
  let payback = -1;
  let holders = 0;
  let traffic = 1;
  for (let i = 0; i < DAYS; i++) {
    const day = START + i;
    const b = financeDay(v, { day, shops: 20, level: 8, groups: p.groups ?? 3500 });
    const k = cardDay(v, day);
    const net = (b.revenue + k.revenue) * ventureRevMult("finance") - b.cost - k.cost;
    years[Math.floor(i / 360)]! += net;
    cum += net;
    if (payback < 0 && cum >= 0) payback = i;
    if (i === DAYS - 1) {
      holders = c.holders;
      traffic = cardFx(v).stationTraffic ?? 1;
    }
  }
  const day3 = years[2]! / 360;
  console.log(
    `${p.name.padEnd(26)} 投入 ${(invest / 1e6).toFixed(0).padStart(5)}M  年3日利潤 ${(day3 / 1e6).toFixed(2).padStart(6)}M  回收 ${payback < 0 ? "未回收" : payback + "天"}  卡友 ${Math.round(holders)}  負債 ${(c.liab / 1e6).toFixed(0)}M/${(reserveOf(v) * CARD.liabMult / 1e6).toFixed(0)}M  客流 ×${traffic.toFixed(4)}`,
  );
}

console.log(`收入係數 finance=${ventureRevMult("finance")}；準備金 ${(FIN.reserveBase / 1e6).toFixed(0)}M（不計入投入，鎖定不消耗）`);
run({ name: "只有 2 分行", branches: 2, centers: 0, tier: 0 });
run({ name: "5 分行", branches: 5, centers: 0, tier: 0 });
for (const tier of [0, 1, 2, 3] as const) run({ name: `5 分行＋1 中心 方案${tier}`, branches: 5, centers: 1, tier });
for (const tier of [0, 1, 2, 3] as const) run({ name: `5 分行＋3 中心 方案${tier}`, branches: 5, centers: 3, tier });
run({ name: "6 分行＋3 中心 方案1（滿配）", branches: 6, centers: 3, tier: 1 });
run({ name: "滿配 方案2", branches: 6, centers: 3, tier: 2 });
run({ name: "滿配 方案1 準備金 1×", branches: 6, centers: 3, tier: 1, reserve: FIN.reserveBase });
run({ name: "滿配 方案2 準備金 0.5×（停發）", branches: 6, centers: 3, tier: 2, reserve: FIN.reserveBase * 0.5 });
for (const b of [1, 2, 3, 4, 6]) run({ name: `只有 ${b} 營業所`, branches: 0, centers: 0, tier: 0, brokers: b });
run({ name: "6 分行＋3 中心＋3 營業所", branches: 6, centers: 3, tier: 2, brokers: 3 });
run({ name: "6 分行＋3 中心＋6 營業所", branches: 6, centers: 3, tier: 2, brokers: 6 });
run({ name: "滿配 方案2 準備金 3×", branches: 6, centers: 3, tier: 2, reserve: FIN.reserveBase * 3 });
