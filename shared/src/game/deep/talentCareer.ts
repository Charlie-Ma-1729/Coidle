// 藝人的生涯：身分階梯（研修生→預かり→準所屬→正所屬）、運氣（紅不紅）、ランク（出演料）、作品與續作。
// 純函式、決定性；金額一律 vScale。不 import talentRules 的值（避免循環），型別除外。
import { vScale } from "../economy";

export type CareerStage = "trainee" | "junior" | "associate" | "regular";
export const STAGE_NAME: Record<CareerStage, string> = { trainee: "研修生", junior: "預かり", associate: "準所屬", regular: "正所屬" };

export const CAREER = {
  /** 每週檔期格 */
  slots: 10,
  /** 上課占的格數 */
  lessonLoad: 3,
  /** 研修生、預かり各要待滿幾天才考核（合計約 360 天出道） */
  stageDays: { trainee: 180, junior: 180 },
  /** 考核要的實力 */
  stageSkill: { trainee: 28, junior: 42 },
  /** 沒過的話延長幾天再考 */
  retryDays: 60,
  /** 出道後這麼久、或演過這麼多作品，升正所屬 */
  regularDays: 360,
  regularDone: 10,
  /** 平日自然成長（研修生每天上基礎課；其他人靠實戰） */
  trainGrow: 0.11,
  juniorGrow: 0.05,
  /** 研修生繳給養成班的學費（每日）；預かり／準所屬以上的底薪 */
  tuitionDay: vScale(2_500),
  stipendDay: { trainee: 0, junior: vScale(1_500), associate: vScale(2_500), regular: vScale(3_500) } as Record<CareerStage, number>,
  /** 出演料分給藝人的比例（剩下是事務所抽成） */
  defaultSplit: 0.6,
  minSplit: 0.4,
  maxSplit: 0.75,
  /** 出道後幾天內是新人ランク（固定低價） */
  newRankDays: 360,
  newRankMult: 0.7,
} as const;

/** 穩定雜湊 0–1（和 talentRules.tHash 同演算法） */
export function cHash(a: number, b: number): number {
  let h = (a ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (b >>> 0), 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * 「星運」0.3–1.8：隱藏、簽約後固定（看種子與人）。乘在爆紅機率上——實力再好也可能一直紅不起來。
 * 中位數約 0.9，少數人特別有觀眾緣。
 */
export function starOf(seed: number, idHash: number): number {
  const u = cHash(seed ^ idHash, 77);
  return 0.3 + u * u * 1.5 + (u > 0.95 ? 0.3 : 0);
}

export type HitLevel = 0 | 1 | 2 | 3;
export const HIT_NAME = ["沒什麼水花", "平穩", "話題作", "大爆紅"] as const;
/** 作品的反響：品質越好越容易叫座，但大爆紅主要看運氣 */
export function hitRoll(u: number, q: number, star: number): HitLevel {
  const qk = Math.max(0.4, 1 + (q - 1) * 1.5);
  const mega = 0.015 * star * qk;
  const hit = 0.11 * star * qk;
  const flop = Math.min(0.6, 0.32 / qk);
  if (u < mega) return 3;
  if (u < mega + hit) return 2;
  if (u > 1 - flop) return 0;
  return 1;
}
/** 反響對人氣的基本增幅（再乘案子本身的分量與人氣衰減） */
export const HIT_POP = [0, 0.5, 3, 9] as const;
/** 續作機率 */
export const SEQUEL_P = [0.03, 0.22, 0.65, 0.9] as const;

/** 成長：沒有固定上限。素質（pot）只影響學得快慢；越接近 100 越慢 */
export function skillGain(base: number, skill: number, pot: number): number {
  const speed = 0.45 + pot / 100;
  const room = Math.max(0, 100 - skill) / 100;
  return base * speed * Math.pow(room, 1.3) * 1.6;
}

/** ランク倍率（出演料）：出道一年內固定新人價，之後依演過的作品與人氣往上 */
export function rankMult(a: { debut?: number; done?: number; pop: number }, day: number): number {
  if (a.debut !== undefined && day - a.debut < CAREER.newRankDays) return CAREER.newRankMult;
  return 1 + Math.min(0.8, (a.done ?? 0) / 60) + Math.max(0, a.pop - 50) / 100;
}
export const rankLabel = (a: { debut?: number; done?: number; pop: number }, day: number): string => {
  if (a.debut === undefined) return "未出道";
  if (day - a.debut < CAREER.newRankDays) return "新人ランク";
  const m = rankMult(a, day);
  return m >= 1.8 ? "ノーランク" : m >= 1.45 ? "上位ランク" : m >= 1.2 ? "中堅ランク" : "一般ランク";
};

/** 沒有階段欄位的舊存檔藝人：依實力、人氣、資歷直接歸到新制 */
export function inferStage(a: { skill: number; pop: number; done?: number }): CareerStage {
  if (a.pop >= 40 || (a.done ?? 0) >= CAREER.regularDone) return "regular";
  if (a.skill >= CAREER.stageSkill.junior || a.pop >= 18 || (a.done ?? 0) >= 2) return "associate";
  if (a.skill >= CAREER.stageSkill.trainee) return "junior";
  return "trainee";
}

/** 一部還活著的作品：之後可能續作、遊戲追加收錄 */
export interface TalentShow {
  id: number;
  artist: string;
  job: string;
  title: string;
  hit: HitLevel;
  season: number;
  /** 下次可能回頭找人的日子；沒有＝結束了 */
  next?: number;
  /** 遊戲：營運到哪天（到了就停服） */
  until?: number;
}

/** 虛構作品名 */
const HEAD = ["星屑の", "放課後", "蒼空の", "異界", "黄昏の", "春風", "鋼鉄の", "月光", "七色の", "帰り道の", "境界の", "真夜中の"];
const TAIL = ["レコンキスタ", "クロニクル", "食堂日誌", "アンサンブル", "迷宮譚", "トレイル", "コンチェルト", "戦記", "ダイアリー", "観測所", "ランナー", "の約束"];
export const titleOf = (h: number): string => HEAD[h % HEAD.length]! + TAIL[Math.floor(h / 13) % TAIL.length]!;
