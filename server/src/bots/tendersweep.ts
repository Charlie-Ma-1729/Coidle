// 政府標案（T1）的平衡掃描：同一個商場、同一個種子，比較「不投標」與幾種投標策略的事業現金差。
// 用法：npx tsx --tsconfig tsconfig.json server/src/bots/tendersweep.ts [天數=180] [種子數=4] [事業 logistics,ads,hotel,energy]
// 看的是：標案多賺多少（相對不投標）、占事業營收多少、得標率、違約、入札資格進度；
// 目標：標案是「小幅穩定的加成」，不是最優解——照顧型玩家投標只多賺不到 6% 營收，且壓價搶標（×0.72）不會比合理報價賺更多。
import { GROUP_MIN_REVENUE, STARTER_QUESTS, TENDER, dayOfTick, openOn, type GState, type MallState } from "@coidle/shared";
import { PLACEMENTS, boardCount, isImageObjective, placementMax, type AdsDeep } from "../../../shared/src/game/deep/adsData";
import { advanceTo, applyCommand, createInitialState, type Command } from "../sim";
import { adsOf } from "../sim/deep/ads";
import { STRATEGIES, build } from "./energysweep";

const DAYS = Number(process.argv[2] ?? 180);
const SEEDS = Number(process.argv[3] ?? 4);
const KINDS = (process.argv[4] ?? "logistics,ads,hotel,energy").split(",");
const START = (Date.UTC(2027, 3, 1) - 9 * 3_600_000) / 300_000;
const DAY = 288;

const BIG: Record<string, Record<string, number>> = {
  logistics: { trucks: 8, cold: 1 },
  ads: { screens: 8, studio: 1 },
  hotel: { rooms: 32, onsen: 1 },
  energy: { solar: 8, battery: 2, ppa: 1 },
};

const ap = (s: MallState, c: Command): MallState => {
  const r = applyCommand(s, c);
  if (!r.ok) throw new Error(`${c.type}: ${r.error}`);
  return r.state;
};

/** 廣告要有版位、簽到客戶合約才會有營收：照 adssweep 的「balanced」策略每天跑一次（有標案與沒標案兩邊完全相同） */
function adsPolicy(s: MallState): MallState {
  const tryAct = (t: MallState, c: Command): MallState => {
    const r = applyCommand(t, c);
    return r.ok ? r.state : t;
  };
  const vOf = (t: MallState): GState => (t.ventures as Record<string, GState>).ads!;
  const aOf = (t: MallState): AdsDeep => adsOf(vOf(t)) as AdsDeep;
  const act = (t: MallState, action: string, args: Record<string, unknown>): MallState => tryAct(t, { type: "ventureAct", kind: "ads", action, args });
  let t = s;
  if (!adsOf(vOf(t))) return t;
  if (aOf(t).stage < 5) t = act(t, "advance", {});
  const want: Record<string, number> = { elevator: 3, foodcourt: 3, escalator: aOf(t).stage >= 2 ? 2 : 0, directory: aOf(t).stage >= 2 ? 2 : 0, entrance: aOf(t).stage >= 4 ? 1 : 0 };
  const assets = { ...vOf(t).assets, screens: Math.min(10, placementMax("screens", t.level)), studio: 1 };
  t = tryAct(t, { type: "ventureOps", kind: "ads", assets });
  for (const p of PLACEMENTS) {
    if (p.id === "screens") continue;
    const n = Math.min(want[p.id] ?? 0, placementMax(p.id, t.level));
    if (n > (aOf(t).boards[p.id] ?? 0)) t = act(t, "setBoard", { type: p.id, n });
  }
  for (const p of PLACEMENTS) if (aOf(t).rate[p.id] !== 1.2) t = act(t, "rate", { type: p.id, mult: 1.2 });
  const today = Math.floor(t.tick / DAY);
  for (const lead of [...aOf(t).leads]) {
    const cur = aOf(t);
    const alloc: Record<string, number> = {};
    let left = Object.values(lead.want).reduce((n, x) => n + (x ?? 0), 0);
    const order = PLACEMENTS.map((p) => p.id).sort((x, y) => (lead.want[y] ?? 0) - (lead.want[x] ?? 0));
    for (const id of order) {
      if (left <= 0) break;
      const used = cur.contracts.reduce((n, c) => n + (c.alloc[id] ?? 0), 0);
      const n = Math.min(left, Math.max(0, boardCount(cur, vOf(t).assets, id) - used));
      if (n > 0) {
        alloc[id] = n;
        left -= n;
      }
    }
    if (Object.keys(alloc).length === 0) continue;
    if (isImageObjective(lead.objective) && (vOf(t).assets.studio ?? 0) === 0) continue;
    t = act(t, "sign", { leadId: lead.id, alloc, billing: "flat", src: "client", review: "none", creative: "anim15" });
  }
  for (const c of aOf(t).contracts) if (!c.renewed && today >= c.endDay - 3) t = act(t, "renew", { contractId: c.id, mode: "renew" });
  return t;
}
const tickPolicy = (s: MallState, kind: string): MallState => (kind === "ads" ? adsPolicy(s) : s);

function setup(seed: number, kind: string): MallState {
  let s = createInitialState(seed, START, 0);
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  s.level = 8;
  s.funds = 8_000_000_000;
  s.totalRevenue = GROUP_MIN_REVENUE + 1;
  s = ap(s, { type: "foundGroup", name: "掃描集團" });
  s = ap(s, { type: "foundVenture", kind });
  s = ap(s, { type: "groupTransfer", from: "mall", to: kind, amount: 3_000_000_000 }); // 放大後（×12）資產單價高，起手資金要夠
  if (kind === "energy") {
    // 電力要有場址與機組才有營收：用 energysweep 的「solar×8 tier1 firm」起手（直接放進狀態，不扣建置費）
    const c = structuredClone(s);
    const v = (c.ventures as Record<string, GState>)[kind]!;
    v.assets = { ...BIG[kind] };
    v.deep = { ...(v.deep ?? {}), energy: build(STRATEGIES[1]!, seed, 0xabc123).e };
    s = c;
  } else {
    s = ap(s, { type: "ventureOps", kind, assets: BIG[kind]! });
  }
  for (let i = 0; i < 10; i++) s = advanceTo(tickPolicy(s, kind), s.tick + DAY); // 先跑 10 天累積營運紀錄
  return s;
}

interface Policy {
  label: string;
  /** 報價占預算上限的比例；null＝不投標 */
  ratio: number | null;
}
const POLICIES: Policy[] = [
  { label: "不投標", ratio: null },
  { label: "壓價×0.72", ratio: 0.72 },
  { label: "×0.80", ratio: 0.8 },
  { label: "×0.85", ratio: 0.85 },
  { label: "×0.90", ratio: 0.9 },
  { label: "保守×0.95", ratio: 0.95 },
];

interface Result {
  cash: number;
  ventureRev: number;
  tenderRev: number;
  /** 合約的會計淨利（Σ每日 報價−履約成本，不含罰款與連鎖雜訊） */
  net: number;
  bids: number;
  signed: number;
  breach: number;
  done: number;
}

function run(seed: number, kind: string, p: Policy): Result {
  let s = setup(seed, kind);
  const cash0 = (s.ventures as Record<string, GState>)[kind]!.cash!;
  const rev0 = s.totalRevenue;
  let ventureRev = 0;
  let net = 0;
  const bids = new Set<string>();
  const signed = new Set<string>();
  for (let i = 0; i < DAYS; i++) {
    if (p.ratio !== null) {
      const day = dayOfTick(s.tick);
      for (const t of openOn(day, kind)) {
        const v = (s.ventures as Record<string, GState>)[kind]!;
        if (v.tn?.bids[t.id]) continue;
        const price = Math.max(Math.ceil(t.budget * TENDER.floorRatio), Math.round(t.budget * p.ratio));
        const r = applyCommand(s, { type: "tenderBid", kind, tenderId: t.id, price });
        if (r.ok) {
          s = r.state;
          bids.add(t.id);
        }
      }
    }
    const d0 = dayOfTick(s.tick);
    for (const c of (s.ventures as Record<string, GState>)[kind]!.tn?.contracts ?? []) if (c.start <= d0 && c.end >= d0) net += c.price - c.cost;
    s = advanceTo(tickPolicy(s, kind), s.tick + DAY);
    const v = (s.ventures as Record<string, GState>)[kind]!;
    for (const c of v.tn?.contracts ?? []) signed.add(c.tenderId);
    for (const r of v.tn?.recent ?? []) if (r.won && r.winner === undefined) signed.add(r.tenderId);
    if (v.last) ventureRev += v.last.revenue;
  }
  const v = (s.ventures as Record<string, GState>)[kind]!;
  const book = v.tn;
  return {
    cash: v.cash! - cash0,
    ventureRev,
    tenderRev: s.totalRevenue - rev0, // 之後會減去 baseline 的同一欄
    net,
    bids: bids.size,
    signed: signed.size,
    breach: book?.breach ?? 0,
    done: Object.values(book?.done ?? {}).reduce((a, b) => a + b, 0),
  };
}

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const fmt = (n: number) => `${Math.round(n / 1000).toLocaleString("en-US")}k`;
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

console.log(`標案平衡掃描：${DAYS} 天、${SEEDS} 個種子；Δ＝相對「不投標」的事業現金差`);
for (const kind of KINDS) {
  const rows: Record<string, Result[]> = {};
  for (let seed = 1; seed <= SEEDS; seed++) for (const p of POLICIES) (rows[p.label] ??= []).push(run(seed, kind, p));
  const base = rows["不投標"]!;
  console.log(`\n【${kind}】不投標：事業現金 ${fmt(avg(base.map((r) => r.cash)))}、事業營收 ${fmt(avg(base.map((r) => r.ventureRev)))}`);
  console.log("策略         合約淨利(占營收)   實測Δ現金   標案營收(占營收)   投標 得標率  履約完成  違約");
  for (const p of POLICIES.slice(1)) {
    const rs = rows[p.label]!;
    const d = rs.map((r, i) => r.cash - base[i]!.cash);
    const tr = rs.map((r, i) => r.tenderRev - base[i]!.tenderRev);
    const share = avg(tr) / Math.max(1, avg(base.map((r) => r.ventureRev)));
    const rev = Math.max(1, avg(base.map((r) => r.ventureRev)));
    const bidsN = avg(rs.map((r) => r.bids));
    console.log(`${p.label.padEnd(10)} ${fmt(avg(rs.map((r) => r.net))).padStart(8)} (${pct(avg(rs.map((r) => r.net)) / rev).padStart(6)})  ${fmt(avg(d)).padStart(8)}  ${fmt(avg(tr)).padStart(8)} (${pct(share).padStart(6)})  ${bidsN.toFixed(0).padStart(4)} ${pct(bidsN > 0 ? avg(rs.map((r) => r.signed)) / bidsN : 0).padStart(6)}  ${avg(rs.map((r) => r.done)).toFixed(1).padStart(5)}  ${avg(rs.map((r) => r.breach)).toFixed(2)}`);
  }
}
