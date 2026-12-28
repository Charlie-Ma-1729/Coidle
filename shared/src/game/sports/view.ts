// 伺服器給畫面的聯賽資料（不含素質與不滿數字）。
import type { Sport } from "./data";
import type { MatchOut } from "./match";

export interface SportsPlayerView {
  id: number;
  name: string;
  age: number;
  pos: string;
  ovr: number;
  note: string;
  foreign?: boolean;
  salary: number;
  years: number;
  hurtDays?: number;
  unhappy?: boolean;
  apps: number;
  stat: number;
  /** 簽約金、轉隊行情 */
  fee?: number;
}
export interface SportsClubView {
  id: number;
  name: string;
  pref: string;
  tier: number;
  strength: number;
  fame: number;
  player: boolean;
  w: number;
  l: number;
  d: number;
  pts: number;
  diff: number;
  price?: number;
}
export interface SportsMatchView {
  id: number;
  day: number;
  label: string;
  home: number;
  away: number;
  homeName: string;
  awayName: string;
  gate: number;
  out: MatchOut;
}
export interface SportsMyClub extends SportsClubView {
  style: string;
  ticket: number;
  fac: Record<string, number>;
  capacity: number;
  lastGate: number;
  wagesDay: number;
  upkeepDay: number;
  mediaDay: number;
  titles: string[];
  wish: number[];
  roster: SportsPlayerView[];
}
export interface SportsView {
  sport: Sport;
  day: number;
  season: number;
  stageText: string;
  club: SportsMyClub | null;
  /** 不能收購或創立的原因 */
  joinBlock: string | null;
  clubs: SportsClubView[];
  others: { club: number; roster: SportsPlayerView[] } | null;
  free: SportsPlayerView[];
  draft: SportsPlayerView[];
  offers: { id: number; from: string; player: string; fee: number }[];
  challenges: { club: number; name: string }[];
  news: { day: number; text: string; big?: boolean; mine?: boolean }[];
  matches: SportsMatchView[];
  series: string[];
}
