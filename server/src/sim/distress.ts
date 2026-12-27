// 事業沒錢的後果（docs/reality-overhaul-plan.md §4.1）：資金吃緊 → 欠薪 → 停業 → 清算。
// 只看分配制事業（有自己的現金）。現金回到 0 以上立刻解除；清算沿用撤退流程、資產打對折，缺口由集團庫認列。
import { DISTRESS, distressStage, type GState, type MallState } from "@coidle/shared";
import { addLog } from "./state";
import { withdrawVenture } from "./groupReview";

const money = (n: number): string => `¥${Math.round(n).toLocaleString("en-US")}`;

export function distressDaily(s: MallState, day: number): void {
  if (!s.group || !s.ventures) return;
  // 上線時本來就欠錢的事業多給寬限（第一次跑的那天）
  const g = s.group as { distressFrom?: number };
  g.distressFrom ??= day;
  for (const [key, v] of Object.entries(s.ventures as Record<string, GState | undefined>)) {
    if (!v || v.cash === undefined) continue;
    const name = v.name ?? key;
    if (v.cash >= 0) {
      if (v.distress) {
        if (distressStage(v, day) >= 2) addLog(s, "info", `✅ 事業「${name}」補上了缺口，恢復正常營運。`);
        delete v.distress;
      }
      continue;
    }
    if (!v.distress) {
      v.distress = { since: g.distressFrom === day ? day + DISTRESS.grace : day, told: 0 };
    }
    const stage = distressStage(v, day);
    if (stage > (v.distress.told ?? 0)) {
      v.distress.told = stage;
      const debt = money(-v.cash);
      if (stage === 1) addLog(s, "info", `⚠️ 事業「${name}」資金吃緊（缺 ${debt}）：不能再投資。${DISTRESS.unpaidAfter} 天內沒補上會欠薪。`);
      if (stage === 2) addLog(s, "info", `🪧 事業「${name}」欠薪（缺 ${debt}）：士氣低落、營收 ×${DISTRESS.unpaidRevenue}。${DISTRESS.closeAfter - DISTRESS.unpaidAfter} 天內沒補上會停業。`);
      if (stage === 3) addLog(s, "info", `🚧 事業「${name}」停業（缺 ${debt}）：沒有營收。${DISTRESS.liquidateAfter - DISTRESS.closeAfter} 天內沒補上會清算。`);
    }
    if (stage >= 2) {
      for (const a of (v.deep?.talent as { artists?: { morale: number; loyalty: number }[] } | undefined)?.artists ?? []) {
        a.morale = Math.max(0, a.morale - 2);
        a.loyalty = Math.max(0, a.loyalty - 1);
      }
    }
    if (stage >= 4) {
      // 合資、標案在身等撤退不了的情況，維持停業
      const err = withdrawVenture(s, key, DISTRESS.fireSale);
      if (!err) addLog(s, "info", `🏚️ 事業「${name}」清算：資產折價變賣，缺口由集團庫認列。`);
    }
  }
}
