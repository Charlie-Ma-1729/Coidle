// 業界公會（D3）：同一種事業的集團自願加入，公開同業排行。純展示、不新增任何資金路徑；
// 加入＝集團同意公開「集團名、該事業名、近 7 日平均日利潤」。規格見 docs/group-interaction.md。
import type { GState } from "./ventureKit";
import type { GroupState } from "./ventures";

export const GUILD = {
  /** 排行看近幾天 */
  window: 7,
  /** 至少要有幾天紀錄才上榜 */
  minDays: 3,
  /** 榜上最多列幾名 */
  top: 10,
};

export interface GuildEntry {
  /** 名次（1 起） */
  rank: number;
  group: string;
  venture: string;
  /** 近 7 日平均日利潤 */
  avgProfit: number;
  /** 是不是自己 */
  mine?: boolean;
}

export interface GuildBoard {
  kind: string;
  /** 加入公會的集團數（含沒上榜的） */
  members: number;
  entries: GuildEntry[];
  /** 自己有沒有加入 */
  joined: boolean;
}

/** 一個事業近 N 日的平均日利潤；紀錄不足回 null */
export function avgProfit(v: GState): number | null {
  const h = (v.hist ?? []).slice(-GUILD.window);
  if (h.length < GUILD.minDays) return null;
  return Math.round(h.reduce((a, d) => a + d.revenue - d.cost, 0) / h.length);
}

/** 某集團在某種事業上的成績（取該種類下利潤最高的那一間）；沒開或紀錄不足回 null */
export function guildScore(g: GroupState | undefined, ventures: Record<string, GState> | undefined, kind: string): { venture: string; avgProfit: number } | null {
  if (!g || !g.guild) return null;
  let best: { venture: string; avgProfit: number } | null = null;
  for (const [key, v] of Object.entries(ventures ?? {})) {
    if (key.split("#")[0] !== kind) continue;
    const p = avgProfit(v);
    if (p === null) continue;
    if (!best || p > best.avgProfit) best = { venture: v.name ?? key, avgProfit: p };
  }
  return best;
}

/** 排名：利潤高者在前，同分依集團名排（穩定）。 */
export function rankGuild(rows: { group: string; venture: string; avgProfit: number; mine?: boolean }[]): GuildEntry[] {
  return [...rows]
    .sort((a, b) => b.avgProfit - a.avgProfit || a.group.localeCompare(b.group))
    .slice(0, GUILD.top)
    .map((r, i) => ({ ...r, rank: i + 1 }));
}
