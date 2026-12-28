// 伺服器給畫面的聯賽資料（不含素質與不滿數字）。
import type { Sport } from "./data";
import type { MatchOut } from "./match";
import type { KeibaShop } from "../deep/keibaRules";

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
  dev?: boolean;
  farm?: boolean;
  loan?: boolean;
  fa?: boolean;
  form?: number;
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
  rain?: boolean;
  night?: boolean;
}
/** 轉播清單的一場（所有玩家可看）；沒播完不給比分 */
export interface SportsAirItem {
  id: number;
  day: number;
  sport: Sport;
  label: string;
  homeName: string;
  awayName: string;
  /** 開打時間（遊戲時間的幾點） */
  hour: number;
  startMs: number;
  endMs: number;
  /** 當天的焦點場次 */
  top: boolean;
  score?: [home: number, away: number];
}
export interface SportsAirList {
  nowMs: number;
  matches: SportsAirItem[];
}
/** 單場內容；開賽前沒有事件 */
export interface SportsAirMatch extends SportsMatchView {
  sport: Sport;
  startMs: number;
  endMs: number;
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
  youth: SportsPlayerView[];
  shops: KeibaShop[];
  manager: { name: string; style: string; skill: number; salary: number } | null;
  stadium: "public" | "designated" | "own";
  rent: number;
  naming: { sponsor: string; annual: number; until: number } | null;
  namingOffer: number;
  seasonTicket: boolean;
  seats: number;
  books: { cur: number; past: number[] };
  licence: string | null;
  /** 強隊的年薪行情倍率 */
  premium: number;
  /** 球隊帶給集團的好處 */
  perks: { mall: number; ventures: { kind: string; bonus: number }[]; card: boolean; talent: boolean; gain: number };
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
  offers: { id: number; from: string; player: string; fee: number; give?: string }[];
  challenges: { club: number; name: string }[];
  news: { day: number; text: string; big?: boolean; mine?: boolean }[];
  matches: SportsMatchView[];
  /** 伺服器現在時間（直播對時用） */
  nowMs: number;
  /** 自己球隊正在直播的比賽；播完才會進 matches 與戰績 */
  live?: { match: SportsMatchView; startMs: number; endMs: number };
  series: string[];
  managers: { id: number; name: string; style: string; skill: number; salary: number }[];
  /** 今天是不是主場比賽日、有沒有下雨 */
  homeToday: boolean;
  rain: boolean;
}

/** 聯盟戰績（世界→球賽） */
export interface SportsStandingRow {
  id: number;
  name: string;
  pref: string;
  /** 玩家經營的球隊 */
  player: boolean;
  w: number;
  l: number;
  d: number;
  pts: number;
  diff: number;
}
export interface SportsLeagueGroup {
  name: string;
  rows: SportsStandingRow[];
}
export interface SportsStandings {
  sport: Sport;
  season: number;
  stageText: string;
  /** 顯示的是上一季的最終成績 */
  last: boolean;
  groups: SportsLeagueGroup[];
}
export interface SportsRoster {
  id: number;
  name: string;
  pref: string;
  roster: SportsPlayerView[];
}
