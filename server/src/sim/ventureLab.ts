import { GROUP_MIN_REVENUE, STARTER_QUESTS, type GState, type MallState } from "@coidle/shared";
import { advanceTo } from "./advance";
import { applyCommand } from "./commands";
import type { Command } from "./commands";

// 事業實驗室（只給 Overseer 的測試商場用）：把商場時間往回撥 N 天，開集團與四個事業、撥款、買好起步資產，
// 再一天一天模擬回「現在」，讓事業頁一打開就有報表、歷史與內容可以看。純函式：狀態進、狀態出，不碰時鐘與資料庫。
// 任何一步被規則擋下就略過（回報在 notes 裡），不會中斷。

const DAY = 288;
export const LAB_MAX_DAYS = 120;

export interface LabResult {
  state: MallState;
  notes: string[];
}

const KINDS = ["logistics", "ads", "hotel", "energy", "talent", "staffing", "food", "pharma", "tech", "finance", "estate", "rail"] as const;
const STARTER_ASSETS: Record<string, Record<string, number>> = { logistics: { trucks: 6 }, ads: { screens: 6 }, finance: { branch: 3, center: 2, broker: 2 } };

export function ventureLab(input: MallState, days: number): LabResult {
  const notes: string[] = [];
  const n = Math.max(1, Math.min(LAB_MAX_DAYS, Math.floor(days)));
  const end = input.tick;
  let s = structuredClone(input);
  s.tick = end - n * DAY;
  if (s.meta) s.meta.startTick = Math.min(s.meta.startTick, s.tick);
  s.level = Math.max(s.level, 9);
  s.funds = Math.max(s.funds, 60_000_000_000);
  s.totalRevenue = Math.max(s.totalRevenue, GROUP_MIN_REVENUE + 1);
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] ??= 0;

  const step = (c: Command): boolean => {
    const r = applyCommand(s, c);
    if (r.ok) {
      s = r.state;
      return true;
    }
    notes.push(`${c.type}${"kind" in c ? `(${String((c as { kind?: string }).kind)})` : ""}：${r.error}`);
    return false;
  };

  if (!s.group) step({ type: "foundGroup", name: "實驗集團" });
  if (!s.group) return { state: input, notes: [...notes, "沒辦法設立集團，維持原狀"] };
  if (s.group.treasury !== undefined) step({ type: "groupTransfer", from: "mall", to: "treasury", amount: 44_000_000_000 });
  for (const kind of KINDS) {
    if (!(s.ventures as Record<string, GState> | undefined)?.[kind]) step({ type: "foundVenture", kind });
    if (!(s.ventures as Record<string, GState> | undefined)?.[kind]) continue;
    if (s.group.treasury !== undefined) step({ type: "groupTransfer", from: "treasury", to: kind, amount: 4_000_000_000 });
    const assets = STARTER_ASSETS[kind];
    if (assets) step({ type: "ventureOps", kind, assets });
  }
  // 電力：直接給 rank 5 的資格（實驗室專用），布置多種電源的場址（太陽能、風力、小水力、生質、蓄電池、遠地的靜岡太陽能），讓各種畫面都有真實資料
  const energy = (s.ventures as Record<string, GState> | undefined)?.energy;
  if (energy) {
    if (s.group?.treasury !== undefined) step({ type: "groupTransfer", from: "mall", to: "treasury", amount: 12_000_000_000 });
    if (s.group?.treasury !== undefined) step({ type: "groupTransfer", from: "treasury", to: "energy", amount: 12_000_000_000 });
    const deepE = (s.ventures as Record<string, GState>).energy!.deep?.energy as { rank: number; rep: number } | undefined;
    if (deepE) {
      deepE.rank = 5;
      deepE.rep = 60;
    }
    const act = (action: string, args: Record<string, unknown>): boolean => step({ type: "ventureAct", kind: "energy", action, args });
    const plan: [string, string, number][] = [["s_koga", "solar", 8], ["s_kirigamine", "wind", 4], ["s_aomizu", "hydro", 2], ["s_sugi", "bio", 2], ["s_shizuoka", "solar", 6]];
    for (const [pool, type, num] of plan) {
      if (act("siteApply", { pool })) {
        act("unitBuild", { site: pool, type, n: num });
        act("gridApply", { site: pool, tier: 1, firm: false });
      }
    }
    act("unitBuild", { site: "s_koga", type: "battery", n: 2 });
    act("setRoute", { site: "s_koga", route: "fit" });
  }

  // 食品、藥妝、科技：先蓋幾座設施，房間裡才有東西
  const builds: [string, string, number][] = [["food", "plant", 2], ["food", "shelf", 3], ["pharma", "store", 3], ["pharma", "clinic", 1], ["pharma", "depot", 1], ["pharma", "lab", 2], ["tech", "fc", 2], ["tech", "locker", 6], ["tech", "hub", 2], ["tech", "tower", 3]];
  for (const [kind, asset, num] of builds) if ((s.ventures as Record<string, GState> | undefined)?.[kind]) step({ type: "ventureAct", kind, action: "build", args: { asset, n: num } });

  if ((s.ventures as Record<string, unknown> | undefined)?.staffing) step({ type: "staffingOps", workers: 6, classes: 3 });

  for (let d = 0; d < n; d++) {
    // 廣告：每天把名單上的第一位廣告主簽下來（簽不起就略過）
    const ads = (s.ventures as Record<string, GState> | undefined)?.ads;
    const leads = (ads?.deep?.ads as { leads?: { id: string; want?: Record<string, number> }[] } | undefined)?.leads ?? [];
    if (leads[0] && (d % 3 === 0)) {
      const want = leads[0].want?.screens ?? 1;
      step({ type: "ventureAct", kind: "ads", action: "sign", args: { leadId: leads[0].id, alloc: { screens: Math.max(1, Math.min(want, 3)) } } });
    }
    if (d === 2) step({ type: "ventureAct", kind: "energy", action: "researchStart", args: { id: "r_pv_eff" } });
    if (d === Math.min(35, n - 1)) {
      step({ type: "ventureAct", kind: "energy", action: "maintDo", args: { site: "s_koga", depth: "small" } });
      step({ type: "ventureAct", kind: "energy", action: "localDeal", args: { site: "s_kirigamine", offer: "hearing" } });
      step({ type: "ventureAct", kind: "energy", action: "hedgeOpen", args: { kind: "swap", notional: 3000, tenor: 14 } });
    }
    if (d === Math.min(25, n - 1)) {
      step({ type: "ventureAct", kind: "energy", action: "setDispatch", args: { site: "s_koga", mode: "arb" } });
      step({ type: "ventureAct", kind: "energy", action: "setDest", args: { site: "s_shizuoka", area: "kansai" } });
    }
    s = advanceTo(s, Math.min(end, s.tick + DAY));
  }
  if (s.tick < end) s = advanceTo(s, end);
  // 電力：實驗室結束時放一個待處理事件，讓事件卡有真實畫面可看（其他時候由每日 8% 的抽籤決定）
  const labE = (s.ventures as Record<string, GState> | undefined)?.energy?.deep?.energy as { ev?: { id: string; day: number; deadline: number }; last?: { day: number } } | undefined;
  if (labE && !labE.ev && labE.last) labE.ev = { id: "heat", day: labE.last.day + 1, deadline: labE.last.day + 3 };
  return { state: s, notes: notes.slice(0, 20) };
}
