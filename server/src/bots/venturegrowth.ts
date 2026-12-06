// 事業成長機器人：量「各事業從開辦到最高階要幾天」。設計與結論見 docs/handoff-1000day.md、docs/balance-report.md「事業成長天數」。
// 做法：不跑整座商場，只跑「事業每日結算」——商場用一條固定的「目標等級軌跡」（等級、店數、客組隨天數變）當背景，
// 事業走完整引擎（applyCommand／venturesDaily）：有現金就買資產、能研發就研發、能升階就升階、合約逐日簽。
// 資金：開辦時由集團撥「種子資金」（開辦費 × SEED_MULT），之後完全自負盈虧（不再撥款），所以量到的是「事業自己賺錢養大自己」的天數（偏保守）。
// 起算：商場開張＝第 0 天；集團成立日 FOUND_DAY（等級 ≥ 5 且天數到了才開辦事業）。
// 用法：npx tsx --tsconfig tsconfig.json server/src/bots/venturegrowth.ts [kind|all=all] [days=1500] [seeds=1]
//   環境變數：FOUND_DAY=150  SEED_MULT=4  LEVELS="130,271,527,1000"（Lv5..Lv8 的到達日）  VERBOSE=1
import {
  ALL_VENTURE_BY_KIND, GROUP_MIN_LEVEL, VENTURE_REV, specOfKey, ventureRevMult, vScale,
  type GState, type MallState,
} from "@coidle/shared";
import { applyCommand, createInitialState, type Command } from "../sim";
import { makeShop, newDayStats } from "../sim/state";
import { venturesDaily } from "../sim/ventures";
import { timeInfo } from "../sim/time";
import { POLICIES, type Ctx, type Policy } from "./growthPolicies";

const DAY = 288;
export const KINDS = Object.keys(POLICIES);
const argKind = process.argv[2] ?? "all";
const days = Number(process.argv[3] ?? 1500);
const seeds = Number(process.argv[4] ?? 1);
const FOUND_DAY = Number(process.env.FOUND_DAY ?? 150);
const SEED_MULT = Number(process.env.SEED_MULT ?? 4);
const LV = (process.env.LEVELS ?? "130,271,527,1000").split(",").map(Number); // Lv5, Lv6, Lv7, Lv8 到達日
const VERBOSE = !!process.env.VERBOSE;
// 收入係數試算：REV_ads=2.2 REV_logistics=0.8 …（只改這次執行，不寫回檔案）
for (const [k, val] of Object.entries(process.env)) if (k.startsWith("REV_") && val) VENTURE_REV[k.slice(4)] = Number(val);

/** 目標等級軌跡（勤勞機器人實測 L2 d30、L3 d57、L4 d87，之後依 Lv8＝d1000 縮放；真人約 65–75% 機器人天數） */
export function levelAt(day: number): number {
  if (day < 30) return 1;
  if (day < 57) return 2;
  if (day < 87) return 3;
  if (day < LV[0]!) return 4;
  if (day < LV[1]!) return 5;
  if (day < LV[2]!) return 6;
  if (day < LV[3]!) return 7;
  return 8;
}
// 背景商場規模（Lv4–5 取自 npm run sim 實測：L4 約 45 店／7,000–8,800 客組，L5 約 62 店／10,000 客組；Lv6 以上為外推）
const SHOPS = [0, 6, 14, 28, 45, 62, 76, 92, 110];
const GROUPS = [0, 1800, 3600, 5000, 8000, 10200, 13000, 16500, 21000];

export interface Row { kind: string; seed: number; opened: number; marks: Record<string, number>; top: number | null; avgProfit: number; cash: number; cumProfit: number; err: string }

function mkState(seed: number): MallState {
  const s = createInitialState(seed * 101, 0);
  s.funds = 1e13;
  s.totalRevenue = 1e11;
  s.level = 8;
  s.ventures = {};
  s.shops = [makeShop(s, "ramen", "拉麵一", 0), makeShop(s, "claw", "夾娃娃機", 1), makeShop(s, "anime_goods", "動漫周邊", 2)];
  s.group = { name: "成長機器人集團", foundedTick: 0, treasury: 1e13 };
  return s;
}

export function runKind(kind: string, seed: number): Row {
  const pol: Policy = POLICIES[kind]!;
  const def = ALL_VENTURE_BY_KIND[kind]!;
  const s = mkState(seed);
  const row: Row = { kind, seed, opened: -1, marks: {}, top: null, avgProfit: 0, cash: 0, cumProfit: 0, err: "" };
  const key = kind;
  const get = (): GState => (s.ventures as Record<string, GState>)[key]!;
  let cur = s;
  const ctx: Ctx = {
    get s() { return cur; },
    key, day: 0,
    do: (c) => {
      const r = applyCommand(cur, c, { id: "bot", name: "機器人" });
      if (r.ok) { cur = r.state; return true; }
      if (VERBOSE) console.log(`   ✗ d${ctx.day} ${c.type}:${"action" in c ? c.action : ""} ${r.error}`);
      return false;
    },
    v: () => (cur.ventures as Record<string, GState>)[key]!,
    cash: () => (cur.ventures as Record<string, GState>)[key]?.cash ?? 0,
    level: () => cur.level,
  } as Ctx;
  const mark = (name: string, d: number) => { if (row.marks[name] === undefined) row.marks[name] = d; };
  for (let day = 0; day < days; day++) {
    ctx.day = day;
    cur.level = levelAt(day);
    const t = timeInfo(day * DAY + 100);
    cur.tick = t.tick;
    cur.today = newDayStats(t.day, { localRep: cur.localRep, touristHeat: cur.touristHeat });
    cur.today.groups = GROUPS[cur.level]!;
    // 開辦
    if (row.opened < 0 && day >= FOUND_DAY && cur.level >= Math.max(GROUP_MIN_LEVEL, def.minLevel)) {
      cur.funds = 1e13;
      if (ctx.do({ type: "foundVenture", kind } as Command)) {
        row.opened = day;
        (cur.ventures as Record<string, GState>)[key]!.cash = def.cost * SEED_MULT;
        pol.init?.(ctx);
      } else { row.err = "開辦失敗"; }
    }
    if (row.opened >= 0) {
      try { pol.step(ctx, mark); } catch (e) { row.err = `policy:${(e as Error).message}`; if (VERBOSE) console.log((e as Error).stack); break; }
      if (VERBOSE && day % 100 === 0) console.log(`  [d${day} L${cur.level}] 現金 ${M(ctx.cash())} ${pol.info?.(ctx) ?? ""}`);
      if (cur.ventures && (cur.ventures as Record<string, GState>)[key]!.profit >= 0 && day > row.opened) mark("回本", day - row.opened);
      const r = pol.top(ctx);
      if (r && row.top === null) row.top = day;
    }
    const time = timeInfo(day * DAY + 280);
    const real = cur.shops;
    cur.shops = Array.from({ length: SHOPS[cur.level]! }, (_, i) => real[i % real.length]!); // 只給店數與業態（事業只讀這兩樣）
    try { venturesDaily(cur, time); } catch (e) { row.err = `daily:${(e as Error).message}`; if (VERBOSE) console.log((e as Error).stack); cur.shops = real; break; }
    cur.shops = real;
    if (row.top !== null && day > row.top + 30) break;
  }
  if (row.opened >= 0) row.err += ` ${pol.info?.(ctx) ?? ""}`;
  const v = row.opened >= 0 ? (cur.ventures as Record<string, GState>)[key] : undefined;
  if (v) {
    const h = v.hist.slice(-30);
    row.avgProfit = h.length ? h.reduce((t, x) => t + (x.revenue - x.cost), 0) / h.length : 0;
    row.cash = v.cash ?? 0;
    row.cumProfit = v.profit;
  }
  return row;
}

const M = (n: number) => `${(n / 1e6).toFixed(1)}M`;
if (process.argv[1]?.includes("venturegrowth")) {
  const kinds = argKind === "all" ? KINDS : argKind.split(",");
  console.log(`成長機器人：FOUND_DAY=${FOUND_DAY} SEED_MULT=${SEED_MULT} 等級軌跡 Lv5/6/7/8＝d${LV.join("/")}（${days} 天上限）收入係數已含`);
  for (const kind of kinds) {
    if (!POLICIES[kind]) { console.log(`沒有 ${kind} 的策略`); continue; }
    for (let sd = 1; sd <= seeds; sd++) {
      const r = runKind(kind, sd);
      const marks = Object.entries(r.marks).map(([k, d]) => `${k}:d${d}`).join(" ");
      console.log(`${kind.padEnd(10)} 開辦d${r.opened} 到頂${r.top === null ? "（未到）" : `d${r.top}`} 近30日淨利/日 ${M(r.avgProfit)} 累計 ${M(r.cumProfit)} 現金 ${M(r.cash)} ${r.err ? "⚠" + r.err : ""}\n    ${marks}`);
    }
  }
}
void specOfKey; void ventureRevMult; void vScale;
