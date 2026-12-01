// 廣告媒體深度事業第一期的平衡掃描：同一座商場（機器人先經營 N 天），各種策略各開一間廣告事業跑 M 天，比較回收與日淨利。
// 用法：npx tsx --tsconfig tsconfig.json server/src/bots/adssweep.ts [暖機天數=120] [跑天數=240] [種子數=2]
// 在 Windows 鏡像環境執行（見 CLAUDE.md「環境陷阱」）。結論寫進 docs/venture-ads.md「平衡紀錄」。
import { GROUP_MIN_REVENUE, type GState, type MallState } from "@coidle/shared";
import { AD_EVENT_BY_ID, PLACEMENTS, boardCount, isImageObjective, placementMax, type AdsDeep, type AdsPlacementId } from "../../../shared/src/game/deep/adsData";
import { adsOf } from "../sim/deep/ads";
import { advanceTo, applyCommand, type Command } from "../sim";
import { runBot } from "./bots";

const DAY = 288;
const warm = Number(process.argv[2] ?? 120);
const days = Number(process.argv[3] ?? 240);
const seeds = Number(process.argv[4] ?? 2);

const tryApply = (s: MallState, c: Command): MallState => {
  const r = applyCommand(s, c);
  return r.ok ? r.state : s;
};
const vOf = (s: MallState): GState => (s.ventures as Record<string, GState>).ads!;
const aOf = (s: MallState): AdsDeep => adsOf(vOf(s)) as AdsDeep;
const act = (s: MallState, action: string, args: Record<string, unknown>): MallState => tryApply(s, { type: "ventureAct", kind: "ads", action, args });

type Boards = Partial<Record<AdsPlacementId, number>>;
interface Strategy {
  name: string;
  /** 目標版位配置（依階段逐步買）；沒有列＝不買 */
  boards: (stage: number, level: number) => Boards;
  rate: number;
  studio: number;
  sign: boolean;
  cpm?: boolean;
  /** 第二期：剩餘聯播、黃金檔競標、素材來源與審稿 */
  remnant?: boolean;
  auction?: boolean;
  src?: "client" | "studio";
  review?: "none" | "basic" | "strict";
  /** 事件選擇：default＝採預設（不處理）、best＝挑第一個不虧的選項 */
  events?: "default" | "first";
  /** 第三期：依序研發技術 */
  tech?: string[];
  /** 階段 5 ③：同集團有一間海風線私鐵（4 區間 5 站 6 編成，直接蓋好）；railcar＝掛幾面車廂看板 */
  rail?: boolean;
}
const mid = (st: number, l: number): Boards => ({ screens: 10, elevator: 3, foodcourt: 3, escalator: st >= 2 ? 2 : 0, directory: st >= 2 ? 2 : 0, entrance: st >= 4 ? 1 : 0, atrium: st >= 4 && l >= 8 ? 1 : 0 });
const STRATS: Strategy[] = [
  { name: "idle", boards: () => ({ screens: 8 }), rate: 1, studio: 0, sign: false },
  { name: "balanced", boards: mid, rate: 1.2, studio: 1, sign: true, cpm: true },
  { name: "balanced-flat", boards: mid, rate: 1.2, studio: 1, sign: true },
  { name: "p2-full", boards: mid, rate: 1.2, studio: 1, sign: true, cpm: true, remnant: true, auction: true, src: "studio", review: "basic", events: "first" },
  { name: "p2-noreview", boards: mid, rate: 1.2, studio: 1, sign: true, cpm: true, remnant: true, auction: true, src: "client", review: "none", events: "default" },
  { name: "p2-strict", boards: mid, rate: 1.2, studio: 1, sign: true, cpm: true, remnant: true, auction: true, src: "studio", review: "strict", events: "first" },
  { name: "bal+rail0", boards: mid, rate: 1.2, studio: 1, sign: true, cpm: true, rail: true },
  { name: "bal+railcar2", boards: (st, l) => ({ ...mid(st, l), railcar: st >= 3 ? 2 : 0 }), rate: 1.2, studio: 1, sign: true, cpm: true, rail: true },
  { name: "bal+railcar4", boards: (st, l) => ({ ...mid(st, l), railcar: st >= 3 ? 4 : 0 }), rate: 1.2, studio: 1, sign: true, cpm: true, rail: true },
  { name: "p3-grow", boards: mid, rate: 1.2, studio: 1, sign: true, cpm: true, remnant: true, auction: true, src: "studio", review: "basic", events: "first", tech: ["led_hi", "cms", "sensor", "lowpower", "autodim", "dco", "qr", "attrib", "privacy", "programmatic", "ar", "network"] },
  { name: "greedy-1.0", boards: (_st, l) => ({ screens: 16, elevator: placementMax("elevator", l), foodcourt: placementMax("foodcourt", l) }), rate: 1, studio: 1, sign: true },
  { name: "overbuild", boards: (_st, l) => Object.fromEntries(PLACEMENTS.map((p) => [p.id, p.id === "screens" ? 24 : placementMax(p.id, l)])) as Boards, rate: 1.2, studio: 2, sign: true },
  { name: "entrance-only", boards: (st) => ({ screens: 2, entrance: st >= 4 ? 2 : 0 }), rate: 1.2, studio: 1, sign: true },
  { name: "kiosk-only", boards: (st) => ({ screens: 2, kiosk: st >= 3 ? 6 : 0 }), rate: 1.2, studio: 0, sign: true },
  { name: "rate1.5", boards: () => ({ screens: 10, elevator: 3, foodcourt: 3 }), rate: 1.5, studio: 1, sign: true },
];

function policy(s: MallState, st: Strategy): MallState {
  let t = s;
  if (aOf(t).stage < 5) t = act(t, "advance", {});
  if (st.tech && !aOf(t).research) {
    const nextTech = st.tech.find((id) => !aOf(t).tech?.includes(id));
    if (nextTech) t = act(t, "research", { id: nextTech });
  }
  const want = st.boards(aOf(t).stage, t.level);
  const assets = { ...vOf(t).assets };
  const screens = Math.min(want.screens ?? 0, placementMax("screens", t.level));
  let changed = false;
  if (screens > (assets.screens ?? 0)) {
    assets.screens = screens;
    changed = true;
  }
  if ((assets.studio ?? 0) < st.studio) {
    assets.studio = st.studio;
    changed = true;
  }
  if (changed) t = tryApply(t, { type: "ventureOps", kind: "ads", assets });
  for (const p of PLACEMENTS) {
    if (p.id === "screens") continue;
    const n = Math.min(want[p.id] ?? 0, placementMax(p.id, t.level));
    if (n > (aOf(t).boards[p.id] ?? 0)) t = act(t, "setBoard", { type: p.id, n });
  }
  for (const p of PLACEMENTS) if (aOf(t).rate[p.id] !== st.rate) t = act(t, "rate", { type: p.id, mult: st.rate });
  if (!st.sign) return t;
  const today = Math.floor(t.tick / DAY);
  for (const lead of [...aOf(t).leads]) {
    const cur = aOf(t);
    const alloc: Boards = {};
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
    t = act(t, "sign", { leadId: lead.id, alloc, billing: st.cpm && cur.stage >= 3 ? "cpm" : "flat", src: st.src ?? "client", review: st.review ?? "none", creative: "anim15" });
  }
  for (const c of aOf(t).contracts) if (!c.renewed && today >= c.endDay - 3) t = act(t, "renew", { contractId: c.id, mode: "renew" });
  if (st.remnant && aOf(t).stage >= 3 && !aOf(t).policy?.remnant?.on) t = act(t, "policy", { remnant: { on: true, floor: 0.4 } });
  if (st.auction && today % 7 === 0) {
    for (const id of ["entrance", "atrium"] as const) if (boardCount(aOf(t), vOf(t).assets, id) > 0) t = act(t, "auction", { type: id, day: today + 6, n: 1, reserve: 0 });
  }
  const ev = aOf(t).event;
  if (ev && st.events === "first") t = act(t, "resolveEvent", { option: AD_EVENT_BY_ID[ev.id]!.options[0]!.id });
  return t;
}

const fmt = (n: number): string => `${(n / 1e6).toFixed(1)}M`;
const k = (n: number): string => `${(n / 1e3).toFixed(0)}k`;

for (let seed = 1; seed <= seeds; seed++) {
  const base = runBot("diligent", seed * 101, warm, { sampleEvery: warm }).final;
  console.log(`\n=== seed ${seed * 101}：暖機 ${warm} 天後 Lv.${base.level}、店 ${base.shops.length}、資金 ${fmt(base.funds)} ===`);
  console.log("策略            日淨利(近30天)  日收入  日成本  累計淨損益  回收天數  曝光/日  階段  口碑  結案數  滿意度  技術 成就 目標");
  for (const st of STRATS.filter((x) => !process.env.ONLY || process.env.ONLY.split(",").includes(x.name))) {
    let s = structuredClone(base);
    s.level = Math.max(s.level, 8);
    s.funds = Math.max(s.funds, 36_000_000_000);
    s.totalRevenue = Math.max(s.totalRevenue, GROUP_MIN_REVENUE + 1);
    s = tryApply(s, { type: "foundGroup", name: "掃描集團" });
    s = tryApply(s, { type: "foundVenture", kind: "ads" });
    if (!s.ventures?.ads) {
      console.log(`${st.name}: 開辦失敗`);
      continue;
    }
    s = tryApply(s, { type: "groupTransfer", from: "mall", to: "ads", amount: 9_600_000_000 });
    if (st.rail) {
      s = tryApply(s, { type: "foundVenture", kind: "rail" });
      const rv = (s.ventures as Record<string, GState>).rail!;
      rv.assets = { tracks: 4, stations: 5, trains: 6 };
      rv.deep = { rail: { line: "umikaze", segs: 4, nodes: ["umikaze.0", "umikaze.1", "umikaze.2", "umikaze.3", "umikaze.4"], service: 2, contract: 0, queue: [] } };
      rv.cash = 1_200_000_000;
    }
    for (let d = 0; d < days; d++) {
      s = policy(s, st);
      s = advanceTo(s, s.tick + DAY);
    }
    const v = vOf(s);
    const a = aOf(s);
    const last = v.hist.slice(-30);
    const avg = (f: (h: (typeof last)[number]) => number): number => last.reduce((n, h) => n + f(h), 0) / Math.max(1, last.length);
    const rev = avg((h) => h.revenue);
    const cost = avg((h) => h.cost);
    const net = rev - cost;
    const sats = a.closed.map((c) => c.sat);
    const railNote = st.rail ? `  鐵路協同收入 ${fmt(((s.ventures as Record<string, GState>).rail!.deep?.rail as { earned?: { ads?: number } } | undefined)?.earned?.ads ?? 0)}` : "";
    const avgSat = sats.length ? sats.reduce((x, y) => x + y, 0) / sats.length : 0;
    // v.profit 是含開辦費與建置的累計淨損益；負值＝還沒回本，回收天數用「已投入 ÷ 日淨利」估
    const invested = net > 0 ? Math.max(0, net * days - v.profit) : 0;
    console.log(
      `${st.name.padEnd(14)} ${k(net).padStart(10)} ${k(rev).padStart(8)} ${k(cost).padStart(7)} ${fmt(v.profit).padStart(10)}  ${net > 0 ? Math.round(invested / net).toString().padStart(6) : "   ∞"}  ${Math.round(avg((h) => h.m.imp ?? 0)).toLocaleString("en-US").padStart(9)}   M${a.stage}  ${a.rep.toFixed(1).padStart(5)}  ${String(a.closed.length).padStart(5)}  ${avgSat.toFixed(0).padStart(5)}  技${String(a.tech?.length ?? 0).padStart(2)} 成${String(Object.keys(a.ach ?? {}).length).padStart(2)} 目${String(a.st?.goalsDone ?? 0).padStart(3)}${railNote}`,
    );
  }
}
