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

const KINDS = ["logistics", "ads", "hotel", "energy"] as const;
const STARTER_ASSETS: Record<string, Record<string, number>> = { logistics: { trucks: 6 }, ads: { screens: 6 } };

export function ventureLab(input: MallState, days: number): LabResult {
  const notes: string[] = [];
  const n = Math.max(1, Math.min(LAB_MAX_DAYS, Math.floor(days)));
  const end = input.tick;
  let s = structuredClone(input);
  s.tick = end - n * DAY;
  if (s.meta) s.meta.startTick = Math.min(s.meta.startTick, s.tick);
  s.level = Math.max(s.level, 9);
  s.funds = Math.max(s.funds, 3_000_000_000);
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
  if (s.group.treasury !== undefined) step({ type: "groupTransfer", from: "mall", to: "treasury", amount: 1_200_000_000 });
  for (const kind of KINDS) {
    if (!(s.ventures as Record<string, GState> | undefined)?.[kind]) step({ type: "foundVenture", kind });
    if (!(s.ventures as Record<string, GState> | undefined)?.[kind]) continue;
    if (s.group.treasury !== undefined) step({ type: "groupTransfer", from: "treasury", to: kind, amount: 250_000_000 });
    const assets = STARTER_ASSETS[kind];
    if (assets) step({ type: "ventureOps", kind, assets });
  }
  // 電力：選一個場址、蓋幾座太陽能
  if ((s.ventures as Record<string, GState> | undefined)?.energy) {
    if (step({ type: "ventureAct", kind: "energy", action: "siteApply", args: { pool: "s_koga" } })) step({ type: "ventureAct", kind: "energy", action: "unitBuild", args: { site: "s_koga", type: "solar", n: 4 } });
  }

  for (let d = 0; d < n; d++) {
    // 廣告：每天把名單上的第一位廣告主簽下來（簽不起就略過）
    const ads = (s.ventures as Record<string, GState> | undefined)?.ads;
    const leads = (ads?.deep?.ads as { leads?: { id: string; want?: Record<string, number> }[] } | undefined)?.leads ?? [];
    if (leads[0] && (d % 3 === 0)) {
      const want = leads[0].want?.screens ?? 1;
      step({ type: "ventureAct", kind: "ads", action: "sign", args: { leadId: leads[0].id, alloc: { screens: Math.max(1, Math.min(want, 3)) } } });
    }
    s = advanceTo(s, Math.min(end, s.tick + DAY));
  }
  if (s.tick < end) s = advanceTo(s, end);
  return { state: s, notes: notes.slice(0, 20) };
}
