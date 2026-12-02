// 研發管線蒙地卡羅：N 個種子，每個跑 1080 天，策略＝全程繼續／全加碼；看淨利（營收−成本）相對投入的報酬與變異。
import { RND, TOPICS, TOPIC_BY_ID, newProject, phaseCost, rndAdvance, rndDay, startPhase, vScale, ventureRevMult, type RndState } from "@coidle/shared";

const DAYS = 1080;
const START = 20000;
function trial(seed: number, labs: number, filter: (t: (typeof TOPICS)[number]) => boolean, boost: boolean, clinical: number, qc: number) {
  const r: RndState = { seq: 0, projects: [], products: [], failed: 0, sunk: 0 };
  let spent = 0;
  let net = 0;
  let k = 0;
  const pool = TOPICS.filter(filter);
  for (let i = 0; i < DAYS; i++) {
    const day = START + i;
    rndAdvance(r, day);
    for (const p of r.projects) {
      if (p.state === "gate") {
        const c = startPhase(p, day, boost, clinical);
        spent += c;
        net -= c;
      }
    }
    while (r.projects.length < labs) {
      const taken = new Set([...r.projects.map((p) => p.topic), ...r.products.map((p) => p.topic)]);
      const free = pool.filter((t) => !taken.has(t.id));
      if (!free.length) break;
      const t = free[(seed * 7 + k++) % free.length]!;
      const { cost } = newProject(r, t, day, seed, clinical);
      spent += cost;
      net -= cost;
    }
    const o = rndDay(r, day, 1.2, 0.3, 1, qc);
    net += vScale(o.rev) * ventureRevMult("pharma") - vScale(o.cogs) - vScale(o.recallCost) - labs * RND.labDay;
    if (o.rev === 0 && r.products.length === 0) continue;
  }
  const upkeep = labs * RND.labDay * DAYS;
  return { net, spent, upkeep, products: r.products.length, failed: r.failed };
}

function stat(name: string, labs: number, filter: (t: (typeof TOPICS)[number]) => boolean, boost: boolean, clinical = 0, qc = 0) {
  const N = 400;
  const nets: number[] = [];
  let spent = 0;
  let prods = 0;
  for (let s = 1; s <= N; s++) {
    const r = trial(s * 101, labs, filter, boost, clinical, qc);
    nets.push(r.net);
    spent += r.spent;
    prods += r.products;
  }
  const mean = nets.reduce((a, b) => a + b, 0) / N;
  const sd = Math.sqrt(nets.reduce((a, b) => a + (b - mean) ** 2, 0) / N);
  const neg = nets.filter((x) => x < 0).length / N;
  const lab = labs * (RND.assetCost * 12);
  console.log(name.padEnd(30), `平均淨利${(mean / 1e6).toFixed(0).padStart(7)}M`, `標準差${(sd / 1e6).toFixed(0).padStart(6)}M`, `虧損機率${(neg * 100).toFixed(0)}%`, `研發投入${(spent / N / 1e6).toFixed(0).padStart(6)}M`, `上市${(prods / N).toFixed(2)}`, `淨利/(投入+研究所)${(mean / (spent / N + lab)).toFixed(2)}`);
}
console.log("=== 3 年、1 條線、全程繼續 ===");
for (const [n, f] of [["穩健題", (t: any) => t.tier === "safe"], ["中等題", (t: any) => t.tier === "mid"], ["豪賭題", (t: any) => t.tier === "moon"], ["器材", (t: any) => t.tier === "device"], ["全部混合", () => true]] as const) stat(n, 1, f as any, false);
console.log("=== 加碼、治驗協力、品管 ===");
stat("中等題 加碼", 1, (t) => t.tier === "mid", true);
stat("中等題 商場 5 間診所/牙科", 1, (t) => t.tier === "mid", false, 5);
stat("豪賭題 商場 5 間", 1, (t) => t.tier === "moon", false, 5);
stat("混合 品管 2", 1, () => true, false, 0, 2);
console.log("=== 3 條線 ===");
stat("3 條混合", 3, () => true, false);
stat("3 條混合 商場 5 間＋品管 1", 3, () => true, false, 5, 1);
stat("3 條豪賭", 3, (t) => t.tier === "moon", false);
