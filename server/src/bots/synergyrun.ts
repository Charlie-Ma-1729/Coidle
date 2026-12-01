// 階段 5 驗收：私鐵＋不動產＋商場的整體機器人驗證。
// 問題：「放置型玩家（lazy）靠私鐵／不動產變成最優？」「照顧型（diligent）有沒有比放置多賺？」「事業有沒有害到商場？」
// 做法：同種子、同商場策略，跑 4 個臂（只有商場／＋私鐵／＋不動產／＋兩者），事業一律由 hook 依「放置」或「照顧」兩種政策蓋出來。
//   放置政策：達標就一次蓋滿（私鐵 4 區間 5 站 6 編成、不動產 4 塊地：駅前商辦×2＋住宅街住宅×2，全在大阪），之後不調價、不簽約、不處理事件。
//   照顧政策：同樣蓋滿，另外租金 ×1.06、簽商場連動契約（不動產標準級）、私鐵簽站前導流契約（標準級）。
// 比的是「總資產」＝商場現金＋集團庫＋各事業現金（不含建物殘值，保守）；另列事業累計損益（已扣工程款）。
// 用法：npx tsx --tsconfig tsconfig.json server/src/bots/synergyrun.ts [天數=480] [種子數=2] [商場策略=lazy,diligent]
import { applyCommand, type Command } from "../sim";
import { RAIL_LINE_BY_ID, buildCostOf, lotCostOf, GROUP_FEE, VENTURE, GROUP_MIN_LEVEL, GROUP_MIN_REVENUE, assetOf, lotsOf, railOf, type GState, type MallState } from "@coidle/shared";
import { runBot, type BotKind } from "./bots";

const days = Number(process.argv[2] ?? 480);
const seeds = Number(process.argv[3] ?? 2);
const kinds = (process.argv[4] ?? "lazy,diligent").split(",") as BotKind[];
const M = (n: number): string => `${(n / 1e6).toFixed(1)}M`;

type Policy = "lazy" | "care";
type Arm = { name: string; rail: boolean; estate: boolean; policy: Policy };
const ARMS: Arm[] = [
  { name: "只有商場", rail: false, estate: false, policy: "lazy" },
  { name: "＋私鐵（放置）", rail: true, estate: false, policy: "lazy" },
  { name: "＋私鐵（照顧）", rail: true, estate: false, policy: "care" },
  { name: "＋不動產（放置）", rail: false, estate: true, policy: "lazy" },
  { name: "＋不動產（照顧）", rail: false, estate: true, policy: "care" },
  { name: "＋兩者（放置）", rail: true, estate: true, policy: "lazy" },
  { name: "＋兩者（照顧）", rail: true, estate: true, policy: "care" },
];

const seenErr = new Set<string>();
const try1 = (s: MallState, c: Command): MallState => {
  const r = applyCommand(s, c, { id: "bot", name: "機器人" });
  if (!r.ok && process.env.DEBUG_SYN) {
    const k = `${c.type}:${"action" in c ? c.action : ""}:${r.error}`;
    if (!seenErr.has(k)) { seenErr.add(k); console.log("  ✗", k); }
  }
  return r.ok ? r.state : s;
};
const venture = (s: MallState, key: string): GState | undefined => (s.ventures as Record<string, GState | undefined> | undefined)?.[key];

/** 目標資金：事業現金低於需求就從商場撥（商場要留 1.5 倍緩衝，不然不撥） */
function fund(s: MallState, key: string, need: number): MallState {
  const v = venture(s, key);
  if (!v) return s;
  const have = v.cash ?? 0;
  if (have >= need * 0.3 || s.funds < need * 1.5) return s;
  return try1(s, { type: "groupTransfer", from: "mall", to: key, amount: need - have });
}

interface Log { foundDay: number; railDone: number; estateDone: number; snapProfit: number; snapDay: number }
function hookOf(arm: Arm, log: Log) {
  return (s0: MallState, day: number): MallState => {
    let s = s0;
    if (day === days - 180) { log.snapDay = day; log.snapProfit = (venture(s, "rail")?.profit ?? 0) + (venture(s, "estate")?.profit ?? 0); }
    if (!arm.rail && !arm.estate) return s;
    if (!s.group) {
      if (s.level >= GROUP_MIN_LEVEL && s.totalRevenue >= GROUP_MIN_REVENUE && s.funds > GROUP_FEE * 6) {
        s = try1(s, { type: "foundGroup", name: "機器人集團" });
        if (s.group) log.foundDay = day;
      }
      return s;
    }
    if (arm.rail) {
      if (!venture(s, "rail") && s.funds > 250e6 * VENTURE.scale) s = try1(s, { type: "foundVenture", kind: "rail" });
      s = fund(s, "rail", 130e6 * VENTURE.scale);
      const v = venture(s, "rail");
      if (v && !railOf(v).line) {
        // 營業許可在伺服器登記（RailLineService）；機器人直接取得湖東線（許可費 ¥8M，從事業現金付）
        const rd = (v.deep ??= {}) as Record<string, unknown>;
        rd.rail = { ...(rd.rail as object | undefined), line: "kotou", segs: 0, nodes: [], service: 2, contract: 0 };
        v.cash = (v.cash ?? 0) - RAIL_LINE_BY_ID.kotou!.license;
        v.profit -= RAIL_LINE_BY_ID.kotou!.license;
      }
      if (v) {
        const q = railOf(v).queue ?? [];
        const want: [string, number][] = [["tracks", 4], ["stations", 5], ["trains", 6]];
        for (const [asset, n] of want) {
          const have = assetOf(v, asset) + q.filter((x) => x.asset === asset).length;
          if (have < n) s = try1(s, { type: "ventureAct", kind: "rail", action: "build", args: { asset } });
        }
        if (arm.policy === "care" && (railOf(venture(s, "rail")!).contract ?? 0) === 0) s = try1(s, { type: "ventureAct", kind: "rail", action: "setContract", args: { tier: 1 } });
        if (assetOf(venture(s, "rail")!, "tracks") >= 4 && assetOf(venture(s, "rail")!, "trains") >= 6) log.railDone ||= day;
      }
    }
    if (arm.estate) {
      if (!venture(s, "estate") && s.level >= 7 && s.funds > 320e6 * VENTURE.scale) s = try1(s, { type: "foundVenture", kind: "estate" });
      s = fund(s, "estate", 230e6 * VENTURE.scale);
      const v = venture(s, "estate");
      if (v) {
        const plan: { district: string; kind: string }[] = [{ district: "front", kind: "office" }, { district: "front", kind: "office" }, { district: "town", kind: "housing" }, { district: "town", kind: "housing" }];
        const lots = lotsOf(v);
        if (lots.length < plan.length) s = try1(s, { type: "ventureAct", kind: "estate", action: "buyLot", args: { district: plan[lots.length]!.district, pref: "osaka" } });
        const cur = lotsOf(venture(s, "estate")!);
        cur.forEach((l, i) => {
          if (!l.building && !l.build) s = try1(s, { type: "ventureAct", kind: "estate", action: "build", args: { lot: l.id, kind: plan[i]!.kind } });
        });
        if (arm.policy === "care") {
          const vv = venture(s, "estate")!;
          if ((vv.prices.rent ?? 1) !== 1.06) s = try1(s, { type: "ventureOps", kind: "estate", prices: { rent: 1.06 } });
          if (((vv.deep?.estate as { tieUp?: number } | undefined)?.tieUp ?? 0) === 0) s = try1(s, { type: "ventureAct", kind: "estate", action: "setTieUp", args: { tier: 1 } });
        }
        if (cur.length >= 4 && cur.every((l) => l.building)) log.estateDone ||= day;
      }
    }
    return s;
  };
}

/** 建物與設備的帳面價值（造價 ×0.8，折舊與出清折價的粗估） */
function book(s: MallState): number {
  let b = 0;
  const r = venture(s, "rail");
  if (r) b += (assetOf(r, "tracks") * 6e6 + assetOf(r, "stations") * 3e6 + assetOf(r, "trains") * 5e6) * VENTURE.scale * 0.8;
  const e = venture(s, "estate");
  if (e) for (const l of lotsOf(e)) b += (lotCostOf(l.district, l.pref) + (l.building ? buildCostOf(l.building, l.pref) : 0)) * 0.8;
  return b;
}
function wealth(s: MallState): number {
  let w = s.funds + (s.group?.treasury ?? 0);
  for (const v of Object.values((s.ventures ?? {}) as Record<string, GState | undefined>)) w += v?.cash ?? 0;
  return w;
}

for (const kind of kinds) {
  console.log(`\n=== 商場策略 ${kind}（${days} 天，${seeds} 個種子平均）===`);
  console.log("臂".padEnd(16), "總資產".padStart(9), "＋帳面".padStart(9), "相對只商場".padStart(10), "商場現金".padStart(9), "私鐵損益".padStart(9), "不動產損益".padStart(10), "商場日營收", " 集團日", " 完工日(鐵/產)");
  let baseline = 0;
  const only = process.env.ARMS?.split(",").map(Number);
  for (const [ai, arm] of ARMS.entries()) {
    if (only && !only.includes(ai) && ai !== 0) continue;
    let w = 0, wb = 0, mall = 0, rail = 0, est = 0, rev = 0, fd = 0, rd = 0, ed = 0, yieldSum = 0, yieldN = 0;
    for (let seed = 1; seed <= seeds; seed++) {
      const log: Log = { foundDay: -1, railDone: 0, estateDone: 0, snapProfit: 0, snapDay: -1 };
      const r = runBot(kind, seed * 101, days, { sampleEvery: days, dailyHook: hookOf(arm, log), features: { facility: false } });
      w += wealth(r.final);
      wb += wealth(r.final) + book(r.final);
      {
        const prof = (venture(r.final, "rail")?.profit ?? 0) + (venture(r.final, "estate")?.profit ?? 0);
        const inv = book(r.final) / 0.8;
        if (inv > 0 && log.snapDay >= 0) { yieldSum += ((prof - log.snapProfit) * 2) / inv; yieldN++; }
      }
      mall += r.final.funds;
      rail += venture(r.final, "rail")?.profit ?? 0;
      est += venture(r.final, "estate")?.profit ?? 0;
      rev += r.samples[r.samples.length - 1]?.revenue ?? 0;
      fd += log.foundDay;
      rd += log.railDone;
      ed += log.estateDone;
    }
    const n = seeds;
    if (arm.name === "只有商場") baseline = wb / n;
    console.log(arm.name.padEnd(16), M(w / n).padStart(9), M(wb / n).padStart(9), `${(((wb / n - baseline) / 1e6)).toFixed(1)}M`.padStart(10), M(mall / n).padStart(9), M(rail / n).padStart(9), M(est / n).padStart(10), M(rev / n).padStart(10), String(Math.round(fd / n)).padStart(5), ` ${Math.round(rd / n)}/${Math.round(ed / n)}`, yieldN ? `  末180天年化 ${((yieldSum / yieldN) * 100).toFixed(0)}%` : "");
  }
}
