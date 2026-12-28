// 直播就是比賽發生的當下：一支球隊當天的戰績、球員成績、球界消息與比賽收入，等它那場播完才公開。
// 聯賽世界照舊在遊戲日開始時算完（轉播要用），這裡存算之前的樣子，播完前對外給舊的。
import { airHours, type Sport } from "../../../shared/src/game/sports/data";
import type { Club, Effect, SportsWorld } from "../../../shared/src/game/sports/world";
import type { Player } from "../../../shared/src/game/sports/players";

type ClubResult = Pick<Club, "tier" | "st" | "fame" | "titles" | "lastGate" | "streak" | "books"> & { players: Record<number, Pick<Player, "apps" | "stat" | "hurt">> };
export interface Veil {
  day: number;
  /** 還沒播完的球隊；end 是它最晚一場的結束時間（遊戲時間的幾點） */
  clubs: Record<number, ClubResult & { end: number }>;
  /** 季後賽戰況、場次數：整個項目都播完才更新 */
  league: SportsWorld["bb"] | SportsWorld["sc"];
  /** 播完才入帳的收支與訊息 */
  held: Effect[];
}
export type StoredWorld = SportsWorld & { veil?: Partial<Record<Sport, Veil>> };

const squad = (c: Club): Player[] => [...c.roster, ...(c.youth ?? [])];

export function snapshot(w: SportsWorld, sport: Sport): { clubs: Record<number, ClubResult>; league: Veil["league"] } {
  const clubs: Record<number, ClubResult> = {};
  for (const c of w.clubs) {
    if (c.sport !== sport) continue;
    const players: ClubResult["players"] = {};
    for (const p of squad(c)) players[p.id] = { apps: p.apps, stat: p.stat, hurt: p.hurt };
    clubs[c.id] = { ...structuredClone({ tier: c.tier, st: c.st, fame: c.fame, titles: c.titles, lastGate: c.lastGate, streak: c.streak, books: c.books }), players };
  }
  return { clubs, league: structuredClone(sport === "baseball" ? w.bb : w.sc) };
}

/** 算完今天之後：有比賽的球隊蓋起來 */
export function veilFor(w: SportsWorld, sport: Sport, before: ReturnType<typeof snapshot>, held: Effect[]): Veil | null {
  const clubs: Veil["clubs"] = {};
  for (const m of w.today ?? []) {
    const end = airHours(sport, w.day, m.home)[1];
    for (const id of [m.home, m.away]) {
      const old = before.clubs[id];
      if (old) clubs[id] = { ...old, end: Math.max(end, clubs[id]?.end ?? 0) };
    }
  }
  return Object.keys(clubs).length ? { day: w.day, clubs, league: before.league, held } : null;
}

/** 對外看到的世界：還沒播完的項目換回算之前的結果。名單、監督、票價這些玩家自己改的照現況。 */
export function publicWorld(w: StoredWorld): SportsWorld {
  const veils = Object.entries(w.veil ?? {}) as [Sport, Veil][];
  if (!veils.length) return w;
  const out = structuredClone(w);
  for (const [sport, v] of veils) {
    const hidden = new Set(Object.keys(v.clubs).map(Number));
    for (const c of out.clubs) {
      const old = v.clubs[c.id];
      if (!old) continue;
      const { players, end: _end, ...result } = structuredClone(old);
      Object.assign(c, result);
      for (const p of squad(c)) Object.assign(p, players[p.id]);
    }
    if (sport === "baseball") out.bb = v.league as SportsWorld["bb"];
    else out.sc = v.league as SportsWorld["sc"];
    out.news = out.news.filter((n) => !(n.sport === sport && n.day === v.day && (!n.clubs.length || n.clubs.some((id) => hidden.has(id)))));
    out.recent = out.recent.filter((m) => !(m.sport === sport && m.day === v.day && hidden.has(m.home)));
  }
  return out;
}
