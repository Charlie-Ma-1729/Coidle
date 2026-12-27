// 集團借款與合併財報（docs/reality-overhaul-plan.md §4.2）。純函式；金額不寫死規模，授信看集團自己的資料。
import { ventureAssetValue } from "./jvValue";
import type { GState } from "./ventureKit";
import type { GroupState } from "./ventures";

export type GroupLoanKind = "working" | "capex" | "project";
export const GROUP_LOANS: Record<GroupLoanKind, { name: string; termDays: number; rate: number; blurb: string }> = {
  working: { name: "週轉融資", termDays: 60, rate: 0.0007, blurb: "補短期缺口，兩個月還清。" },
  capex: { name: "設備長期貸款", termDays: 360, rate: 0.00045, blurb: "買設備、擴點用，一年攤還。" },
  project: { name: "建設專案融資", termDays: 720, rate: 0.00035, blurb: "重資本建設用，兩年攤還、利率最低。" },
};
export interface GroupLoan {
  id: number;
  kind: GroupLoanKind;
  principal: number;
  left: number;
  since: number;
}
export const GROUP_FIN = {
  /** 授信：事業資產回收價值的幾成＋幾天的平均日獲利 */
  assetRatio: 0.6,
  profitDays: 60,
  /** 還不出來幾天後進入重整 */
  restructureAfter: 30,
  /** 重整後幾天不能借 */
  banDays: 360,
  fireSale: 0.5,
  minLoan: 1_000_000,
} as const;

type Fin = { ventures?: object; group?: GroupState };
const vList = (s: Fin): [string, GState][] => Object.entries(s.ventures ?? {}).filter((e): e is [string, GState] => !!e[1]);

export const groupDebt = (g: GroupState | undefined): number => (g?.loans ?? []).reduce((n, l) => n + l.left, 0);
/** 一天要還多少（本金＋利息） */
export const groupLoanDue = (l: GroupLoan): number => Math.min(l.left, Math.ceil(l.principal / GROUP_LOANS[l.kind].termDays)) + Math.round(l.left * GROUP_LOANS[l.kind].rate);

export interface VentureLine {
  key: string;
  name: string;
  cash: number;
  assets: number;
  revenue: number;
  cost: number;
}
/** 合併報表：近 days 天各事業損益、資產負債、授信額度 */
export function groupReport(s: Fin, days = 30): { lines: VentureLine[]; revenue: number; cost: number; net: number; daily: number[]; cash: number; assets: number; debt: number; worth: number; limit: number; available: number; runway: number | null } {
  const daily = new Array<number>(days).fill(0);
  const lines = vList(s).map(([key, v]) => {
    const hist = (v.hist ?? []).slice(-days);
    hist.forEach((d, i) => (daily[days - hist.length + i]! += d.revenue - d.cost));
    return { key, name: v.name ?? key, cash: v.cash ?? 0, assets: ventureAssetValue(key, v), revenue: hist.reduce((n, d) => n + d.revenue, 0), cost: hist.reduce((n, d) => n + d.cost, 0) };
  });
  const sum = (f: (l: VentureLine) => number): number => lines.reduce((n, l) => n + f(l), 0);
  const revenue = sum((l) => l.revenue);
  const cost = sum((l) => l.cost);
  const cash = (s.group?.treasury ?? 0) + sum((l) => l.cash);
  const assets = sum((l) => l.assets);
  const debt = groupDebt(s.group);
  const span = Math.max(1, Math.min(days, Math.max(0, ...vList(s).map(([, v]) => v.hist?.length ?? 0))));
  const avg = (revenue - cost) / span;
  const limit = Math.round(assets * GROUP_FIN.assetRatio + Math.max(0, avg) * GROUP_FIN.profitDays);
  return { lines, revenue, cost, net: revenue - cost, daily, cash, assets, debt, worth: cash + assets - debt, limit, available: Math.max(0, limit - debt), runway: avg < 0 ? Math.max(0, Math.floor(cash / -avg)) : null };
}
