// 科技事業的海外品牌代理（docs/reality-overhaul-plan.md §12）：爭取代理權、每季決定進貨量、年度達標才續約。
// 品牌全部虛構。純函式、決定性。
import { vScale } from "./economy";

export interface AgencyBrand {
  id: string;
  name: string;
  what: string;
  /** 越高越難拿、越賺 */
  tier: 1 | 2 | 3;
}
export const AGENCY_BRANDS: AgencyBrand[] = [
  { id: "kobold", name: "Kobold", what: "藍牙耳機", tier: 1 },
  { id: "pinecrest", name: "Pinecrest", what: "北歐小家電", tier: 1 },
  { id: "luma", name: "Lumaro", what: "智慧手錶", tier: 2 },
  { id: "verdi", name: "Verdiq", what: "掃地機器人", tier: 2 },
  { id: "nova", name: "Novaphone", what: "智慧型手機", tier: 3 },
  { id: "orbit", name: "Orbit", what: "遊戲掌機", tier: 3 },
];
export const AGENCY = {
  /** 代理權簽約金、每天正常銷售額（依層級） */
  fee: [0, vScale(20_000_000), vScale(60_000_000), vScale(150_000_000)],
  daily: [0, vScale(600_000), vScale(1_500_000), vScale(3_500_000)],
  margin: 0.2,
  quarter: 90,
  /** 年度目標＝正常銷售額 × 360 × 這個比例 */
  target: 0.95,
  holding: 0.001,
  /** 三種進貨量（正常需求的倍數） */
  levels: { low: 0.8, mid: 1, high: 1.25 },
  /** 層級 2 以上要先成功續約幾次 */
  need: [0, 0, 1, 2],
  max: 2,
} as const;
export type AgencyLevel = keyof typeof AGENCY.levels;
export const AGENCY_LEVEL_NAME: Record<AgencyLevel, string> = { low: "保守進貨", mid: "標準進貨", high: "積極進貨" };

export interface AgencyDeal {
  brand: string;
  since: number;
  level: AgencyLevel;
  /** 庫存（以零售價計） */
  stock: number;
  /** 本合約年度已賣（零售價） */
  sold: number;
  /** 缺貨少賣的（零售價） */
  missed: number;
  /** 下一次進貨日 */
  next: number;
}
export interface AgencyState {
  deals?: AgencyDeal[];
  /** 成功續約次數（解鎖高層級） */
  wins?: number;
}

export const brandById = (id: string): AgencyBrand | undefined => AGENCY_BRANDS.find((b) => b.id === id);
export const agencyTarget = (tier: number): number => Math.round(AGENCY.daily[tier]! * 360 * AGENCY.target);

export function agencySignBlocker(a: AgencyState | undefined, id: string): string | null {
  const b = brandById(id);
  if (!b) return "沒有這個品牌";
  if ((a?.deals ?? []).some((d) => d.brand === id)) return "已經在代理了";
  if ((a?.deals?.length ?? 0) >= AGENCY.max) return `最多同時代理 ${AGENCY.max} 個品牌`;
  if ((a?.wins ?? 0) < AGENCY.need[b.tier]!) return `要先成功續約 ${AGENCY.need[b.tier]} 次，原廠才肯談`;
  return null;
}

export const newDeal = (brand: string, day: number): AgencyDeal => ({ brand, since: day, level: "mid", stock: 0, sold: 0, missed: 0, next: day });

export interface AgencyDay {
  /** 今天進貨要付的錢 */
  buy: number;
  /** 今天賣出的營收 */
  revenue: number;
  /** 庫存持有成本 */
  cost: number;
  logs: string[];
}

/** 一天：到進貨日就照選定的量進貨；需求跟季節走；滿一年驗收目標 */
export function agencyDaily(a: AgencyState, day: number, busy: number, opts: { logistics: boolean; shops: number; noise: (k: number) => number }): AgencyDay {
  const out: AgencyDay = { buy: 0, revenue: 0, cost: 0, logs: [] };
  const margin = AGENCY.margin + (opts.logistics ? 0.03 : 0);
  const reach = 0.95 + Math.min(0.1, opts.shops / 200);
  a.deals ??= [];
  for (const [i, d] of [...a.deals].entries()) {
    const b = brandById(d.brand)!;
    const base = AGENCY.daily[b.tier]!;
    if (day >= d.next) {
      // 進貨量看的是「平常」需求，忙季要靠積極進貨才吃得下
      const want = Math.round(base * AGENCY.quarter * AGENCY.levels[d.level]);
      const add = Math.max(0, want - d.stock);
      d.stock += add;
      out.buy += Math.round(add * (1 - margin));
      d.next = day + AGENCY.quarter;
    }
    const demand = Math.round(base * busy * reach * (0.8 + 0.4 * opts.noise(i)));
    const sell = Math.min(demand, d.stock);
    d.stock -= sell;
    d.sold += sell;
    d.missed += demand - sell;
    out.revenue += sell;
    out.cost += Math.round(d.stock * (1 - margin) * AGENCY.holding);
    if (day - d.since >= 360) {
      const goal = agencyTarget(b.tier);
      if (d.sold >= goal) {
        a.wins = (a.wins ?? 0) + 1;
        out.logs.push(`🤝 ${b.name}（${b.what}）年度目標達成，原廠續約一年。`);
        d.since = day;
        d.sold = 0;
        d.missed = 0;
      } else {
        // 失去代理權：庫存半價出清
        out.revenue += Math.round(d.stock * (1 - margin) * 0.5);
        out.logs.push(`💔 ${b.name} 年度目標只達成 ${Math.round((d.sold / goal) * 100)}%，代理權被收回，庫存半價出清。`);
        a.deals = a.deals.filter((x) => x !== d);
      }
    }
  }
  return out;
}
