// NPC 集團的標案動態（D1，見 docs/group-interaction.md §一）：
// 每份標案公告時就決定了對手，開標當天（截止日）NPC 之間的結果也是 (種子, 日期) 的純函式——不需要伺服器狀態，
// 全服每個人看到同一份「業界動態」與「得標排行」。玩家的得標與否**不影響**這份動態（也不動股價）。
import { TENDER, announcedOn, isHome, scoreOf, sectorOfGroup, type Tender } from "./index";

export interface NpcResult {
  id: string;
  kind: string;
  title: string;
  issuer: string;
  /** 開標日（截止日） */
  day: number;
  winner: string;
  sector: string;
  /** 得標價（每日）與預算上限 */
  price: number;
  budget: number;
  /** 履約天數 */
  period: number;
  /** 得標者是不是本行（專長對口） */
  home: boolean;
}

/** 只有 NPC 參與時的開標：總合評価最高者得標，同分取名單排序在前者（決定性） */
export function npcResultOf(t: Tender): NpcResult | undefined {
  if (t.rivals.length === 0) return undefined;
  const ranked = t.rivals
    .map((r, i) => ({ r, i, score: scoreOf(t.weights, Math.round(t.budget * r.priceRatio), t.budget, r.quality, r.credit) }))
    .sort((a, b) => b.score - a.score || a.i - b.i);
  const w = ranked[0]!.r;
  const sector = sectorOfGroup(w.name);
  return {
    id: t.id,
    kind: t.kind,
    title: t.title,
    issuer: t.issuer.name,
    day: t.closes,
    winner: w.name,
    sector,
    price: Math.round(t.budget * w.priceRatio),
    budget: t.budget,
    period: t.period,
    home: isHome(w.name, t.kind),
  };
}

/** NPC 得標對旗下商場「在地名聲」的輕微加成：近 N 天每得標一件加 perWin、最多 cap（只動名聲顯示，不動綜合分數與營收） */
export const NPC_BUZZ = { days: 60, perWin: 0.4, cap: 3 };
export const npcBuzzOf = (wins: number): number => Math.min(NPC_BUZZ.cap, Math.round(wins * NPC_BUZZ.perWin * 10) / 10);
/** 各 NPC 集團名 → 名聲加成（只列有加成的）；(種子, 日期) 的純函式 */
export function npcGroupBuzz(day: number): Map<string, number> {
  return new Map(industryBoard(day, NPC_BUZZ.days).map((r) => [r.name, npcBuzzOf(r.wins)] as const).filter(([, b]) => b > 0));
}

/** 截止日落在 [day-days+1, day] 的標案結果，新的在前 */
export function industryFeed(day: number, days = 14, kind?: string): NpcResult[] {
  const out: NpcResult[] = [];
  for (let d = day - days - TENDER.window; d <= day - 0; d++) {
    for (const t of announcedOn(d)) {
      if (t.closes > day || t.closes < day - days + 1) continue;
      if (kind && t.kind !== kind) continue;
      const r = npcResultOf(t);
      if (r) out.push(r);
    }
  }
  return out.sort((a, b) => b.day - a.day || a.id.localeCompare(b.id));
}

export interface BoardRow {
  name: string;
  sector: string;
  wins: number;
  /** 得標合約的每日額度×履約天數合計（總額） */
  total: number;
  /** 本行得標件數 */
  home: number;
}
/** 近 N 天 NPC 集團得標排行（件數優先，同件數比總額） */
export function industryBoard(day: number, days = 60, kind?: string): BoardRow[] {
  const map = new Map<string, BoardRow>();
  for (const r of industryFeed(day, days, kind)) {
    const row = map.get(r.winner) ?? { name: r.winner, sector: r.sector, wins: 0, total: 0, home: 0 };
    row.wins++;
    row.total += r.price * r.period;
    if (r.home) row.home++;
    map.set(r.winner, row);
  }
  return [...map.values()].sort((a, b) => b.wins - a.wins || b.total - a.total || a.name.localeCompare(b.name));
}
