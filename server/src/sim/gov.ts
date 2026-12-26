// 政府案件的每日結算：設施與委託的收支、再開發完工後的收益、事業特許的利潤加成。
import { CASE_BY_ID, CONSUMPTION_STANDARD, taxPortion, type MallState } from "@coidle/shared";
import { credit } from "./wallet";

export function govDaily(s: MallState, day: number): void {
  for (const held of s.govCases ?? []) {
    const c = CASE_BY_ID[held.id];
    if (!c || day < held.from || day > held.until) continue;
    if (c.revenue && !(c.buildDays && day < held.from + c.buildDays)) {
      const cost = c.cost ?? 0;
      s.funds += c.revenue - cost;
      s.today.revenue += c.revenue;
      s.totalRevenue += c.revenue;
      s.today.fixed += cost;
      s.today.outTax += taxPortion(c.revenue, CONSUMPTION_STANDARD);
      held.earned = (held.earned ?? 0) + c.revenue - cost;
    }
    if (!c.bonus) continue;
    for (const [key, v] of Object.entries(s.ventures ?? {}) as [string, { last?: { revenue: number; cost: number }; profit: number } | undefined][]) {
      if (!v?.last || !c.needs?.some((k) => k === key.split("#")[0])) continue;
      const extra = Math.round(Math.max(0, v.last.revenue - v.last.cost) * c.bonus);
      if (!extra) continue;
      credit(s, v as never, extra);
      s.today.revenue += extra;
      s.totalRevenue += extra;
      s.today.outTax += taxPortion(extra, CONSUMPTION_STANDARD);
      v.profit += extra;
      held.earned = (held.earned ?? 0) + extra;
      break;
    }
  }
}
