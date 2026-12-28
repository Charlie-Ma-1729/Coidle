// 選手：決定性生成、年齡、薪資、成長與引退。
import { dayOfYmd, ymdOfDay } from "../calendar";
import { vScale } from "../economy";
import { BB_POS, FOREIGN, MEI, SEI, type Sport } from "./data";

export interface Player {
  id: number;
  name: string;
  /** 生日（遊戲日序） */
  born: number;
  pos: string;
  /** 目前實力 1–99 */
  ovr: number;
  /** 素質上限（畫面只給球探評語） */
  pot: number;
  foreign?: boolean;
  /** 年薪（遊戲幣） */
  salary: number;
  /** 合約剩幾季；FA 年資 */
  years: number;
  service: number;
  /** 受傷到哪一天 */
  hurt?: number;
  /** 看不到的不滿 0–100 */
  grudge?: number;
  /** 本季出賽、得分相關（打者＝全壘打、投手＝勝投；足球＝進球） */
  apps?: number;
  stat?: number;
  /** 育成選手（不能上一軍、不占支配下名額） */
  dev?: boolean;
  /** 放到二軍／板凳練（不上場但會長） */
  farm?: boolean;
  /** 大學・社會人出身（FA 年資少一年） */
  col?: boolean;
  /** 租借中：原球隊 */
  loanFrom?: number;
  /** 宣告 FA 時的原球隊 */
  fa?: number;
  /** 近況 -4～+4 */
  form?: number;
}

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const mix = (...n: number[]): number => n.reduce((h, x) => Math.imul(h ^ (x | 0), 0x5bd1e995) ^ (h >>> 13), 0x1234abcd) >>> 0;
const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n));

export const ageOf = (p: Pick<Player, "born">, day: number): number => {
  const a = ymdOfDay(p.born);
  const b = ymdOfDay(day);
  return b.y - a.y - (b.m < a.m || (b.m === a.m && b.d < a.d) ? 1 : 0);
};

/** 年薪：實力越高指數成長 */
export const salaryOf = (sport: Sport, ovr: number): number => Math.round(vScale(sport === "baseball" ? 500_000 : 300_000) * Math.pow(1.065, ovr - 30));

/** level＝這個級別的平均實力 */
export function genPlayer(sport: Sport, id: number, seed: number, day: number, level: number, opts: { pos?: string; age?: number; foreign?: boolean } = {}): Player {
  const r = rng(mix(seed, id, 77));
  const age = opts.age ?? 18 + Math.floor(Math.pow(r(), 1.3) * 17);
  const y = ymdOfDay(day).y - age;
  const born = dayOfYmd(y - 1, 1 + Math.floor(r() * 12), 1 + Math.floor(r() * 28));
  const foreign = opts.foreign ?? r() < 0.08;
  const pos = opts.pos ?? pickPos(sport, r());
  const young = Math.max(0, 25 - age);
  const ovr = Math.round(clamp(level + (r() - 0.5) * 24 - young * 2.2 + (foreign ? 6 : 0), 15, 92));
  const pot = Math.round(clamp(ovr + young * 3 * r() + r() * 8, ovr, 97));
  const name = foreign ? FOREIGN[Math.floor(r() * FOREIGN.length)]! : `${SEI[Math.floor(r() * SEI.length)]} ${MEI[Math.floor(r() * MEI.length)]}`;
  return { id, name, born, pos, ovr, pot, ...(foreign ? { foreign: true } : {}), salary: salaryOf(sport, ovr), years: 1 + Math.floor(r() * 3), service: Math.max(0, age - 22) };
}

function pickPos(sport: Sport, u: number): string {
  if (sport === "baseball") return u < 0.45 ? "投" : BB_POS[1 + Math.floor(((u - 0.45) / 0.55) * 6)]!;
  return u < 0.11 ? "門" : u < 0.45 ? "衛" : u < 0.77 ? "中" : "鋒";
}

/** 一支隊的起始名單：位置配好 */
export function genRoster(sport: Sport, nextId: () => number, seed: number, day: number, level: number): Player[] {
  const plan = sport === "baseball" ? "投投投投投投投投投投投投捕捕捕一一二二三三游游外外外外外".split("") : "門門門衛衛衛衛衛衛衛中中中中中中中鋒鋒鋒鋒鋒".split("");
  return plan.map((pos) => genPlayer(sport, nextId(), seed, day, level, { pos }));
}

/** 一季過去：年輕的往素質長、老的往下掉（練習場、防護團隊各加成） */
export function growSeason(sport: Sport, p: Player, day: number, seed: number, training: number, medical: number): void {
  const r = rng(mix(seed, p.id, ymdOfDay(day).y));
  const age = ageOf(p, day);
  // 二軍與育成選手靠練習場累積；出賽的人看上場數
  const play = p.farm || p.dev ? clamp(0.45 + 0.08 * training, 0, 1) : clamp((p.apps ?? 0) / (sport === "baseball" ? 80 : 25), 0, 1);
  if (age < 27) p.ovr += Math.round((p.pot - p.ovr) * (0.12 + 0.18 * play + 0.03 * training) * (0.6 + r() * 0.8));
  else if (age < 31) p.ovr += Math.round((r() - 0.45) * 4);
  else p.ovr -= Math.round((age - 30) * (0.7 + r()) * (1 - 0.15 * medical));
  p.ovr = clamp(p.ovr, 10, 97);
  p.service += 1;
  p.apps = 0;
  p.stat = 0;
}

/** 引退判定 */
export function retires(sport: Sport, p: Player, day: number, seed: number): boolean {
  const age = ageOf(p, day);
  const from = sport === "baseball" ? 33 : 32;
  if (age < from) return false;
  return rng(mix(seed, p.id, ymdOfDay(day).y, 5))() < (age - from + 1) * 0.11 + (p.ovr < 45 ? 0.3 : 0);
}

/** 球探眼中的評語；scout 越高越接近真正素質 */
export function scoutNote(p: Player, scout: number): string {
  const seen = p.pot + (((mix(p.id, 3) % 21) - 10) * (5 - Math.min(5, scout))) / 5;
  return seen >= 85 ? "怪物級素質" : seen >= 72 ? "主力級素質" : seen >= 58 ? "可以培養" : "天花板有限";
}
