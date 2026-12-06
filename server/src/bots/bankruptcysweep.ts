// 破產機制驗證：npx tsx --tsconfig tsconfig.json server/src/bots/bankruptcysweep.ts [天數] [種子數]
// ① 各策略正常經營不該誤入破產程序（勤勞／偶爾／放著）；② 人為搞砸（第 40 天現金砸到深淵）後程序要能走完、重開。
import { runBot, type BotKind } from "./bots";
import type { MallState } from "@coidle/shared";

const days = Number(process.argv[2] ?? 150);
const seeds = Number(process.argv[3] ?? 2);
const kinds: BotKind[] = ["diligent", "periodic", "lazy", "chaotic"];

console.log("== ① 正常經營：是否誤入破產程序");
for (const kind of kinds) {
  for (let i = 1; i <= seeds; i++) {
    let worst = "none";
    const order = ["none", "warn", "rehab", "bankrupt", "closed"];
    const r = runBot(kind, i * 101, days, {
      dailyHook: (s: MallState) => {
        const st = s.insolvency?.stage ?? "none";
        if (order.indexOf(st) > order.indexOf(worst)) worst = st;
        return s;
      },
    });
    console.log(`${kind} seed=${i * 101} 最嚴重階段=${worst} broke=${r.broke}`);
  }
}

console.log("\n== ② 搞砸後的程序（lazy，第 40 天現金砸到 -3 億，之後不處理）");
for (let i = 1; i <= seeds; i++) {
  const trace: string[] = [];
  let last = "none";
  let reopenAt: number | undefined;
  runBot("lazy", i * 101, days + 60, {
    dailyHook: (s: MallState, d: number) => {
      if (d === 40) s.funds = -300_000_000;
      const st = s.insolvency?.stage ?? "none";
      if (st !== last) {
        trace.push(`d${d}:${st}`);
        last = st;
      }
      if (st === "closed" && s.insolvency?.reopenAt !== undefined) reopenAt = s.insolvency.reopenAt;
      return s;
    },
  });
  console.log(`seed=${i * 101} ${trace.join(" → ") || "（沒有進程序）"}${reopenAt !== undefined ? ` reopenAt=${reopenAt}` : ""}`);
}
