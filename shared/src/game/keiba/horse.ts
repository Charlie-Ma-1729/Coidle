// 馬匹名冊的規則：一匹馬的名字、血統、調教師（全部虛構），以及每個班別收哪些馬。純函式；紀錄存在伺服器。
import { COATS, rnd01, strHash, type RunStyle } from "./race";

export type HorseBase = "central" | "local";

export interface Horse {
  id: number;
  name: string;
  /** 出生的遊戲年 */
  born: number;
  sex: "牡" | "牝";
  coat: number;
  base: HorseBase;
  sire: string;
  dam: string;
  damsire: string;
  trainer: string;
  style: RunStyle;
  ability: number;
  weight: number;
}

/** [出走, 1 着, 2 着, 3 着] */
export type HorseRecord = [number, number, number, number];

export interface HorseSummary {
  id: number;
  name: string;
  sexAge: string;
  base: HorseBase;
  trainer: string;
  record: HorseRecord;
}
export interface HorseRun {
  raceId: string;
  day: number;
  venue: string;
  no: number;
  name: string;
  grade: string;
  distance: number;
  surface: "turf" | "dirt";
  going: number;
  jockey: string;
  weight: number;
  runners: number;
  finish: number;
  time: number;
}
export interface HorseProfile extends HorseSummary {
  coat: number;
  sire: string;
  dam: string;
  damsire: string;
  /** 新的在前 */
  runs: HorseRun[];
}

/** 同一匹馬兩次出賽至少隔幾個遊戲日 */
export const REST_DAYS = 6;
/** 超過這個年齡不再編班 */
export const MAX_AGE = 8;

const HEAD = ["サクラ", "ミヤビ", "アオゾラ", "ハヤテ", "コガネ", "ツキノ", "シロガネ", "カゼノ", "ユキノ", "ホシゾラ", "ナニワ", "エドノ", "アカツキ", "ソヨカゼ", "イナズマ", "ウミノ", "ミナト", "ヤマノ", "ハルカゼ", "アサヒ", "ユウヒ", "キタノ", "ミナミ", "セトノ", "モミジ", "ワカバ", "ヒカリ", "ノゾミ", "タカネ", "シオサイ", "トキノ", "カガヤキ"];
const MID = ["ノ", "アイ", "ゴー", "キング", "レディ", "グラン", "ビッグ", "ミラクル", "スマート", "ラッキー", "ダイヤ", "ソラ"];
const TAIL = ["ドリーム", "オー", "プリンス", "ランナー", "ヒビキ", "マーチ", "ジェット", "コマチ", "テイオー", "スター", "ロード", "メロディ", "ソルジャー", "フラッシュ", "ブルーム", "タイクーン", "ウイング", "ハート", "キセキ", "エース", "クイーン", "ブレイブ", "シャイン", "ワルツ"];
const SIRES = ["ヤマトノホマレ", "グランドタイフーン", "アオバノキシ", "ミッドナイトベル", "テンクウオー", "クロガネノユメ", "ゴールデンアロー", "シルバーリバー", "ホクシンテイオー", "サザンクロス", "ライジングサン", "フウリンカザン", "トウカイノカゼ", "オーシャンロード", "ハクバノオウジ", "カミナリマル"];
const DAMSIRES = ["ムサシノホシ", "オオゾラ", "キンイロノカゼ", "ダイセンプウ", "ユウキュウ", "タイヨウオー", "ホワイトピーク", "センゴクムソウ", "アカネグモ", "ミヤコノハナ"];
const DAM_HEAD = ["ハナ", "ユメ", "ツキ", "サチ", "コトリ", "アヤメ", "スミレ", "シラユリ", "ベニ", "コハル", "ミドリ", "ホタル"];
const DAM_TAIL = ["ヒメ", "コ", "ミチ", "ノマイ", "カグラ", "ザクラ", "レディ", "ノウタ"];
const TRAINERS: Record<HorseBase, string[]> = {
  central: ["大塚 誠", "青木 俊介", "藤井 和夫", "西村 恵子", "岡田 修", "長谷川 仁", "村上 洋平", "近藤 さゆり", "石川 哲也", "原田 勝", "福田 真一", "太田 千晴"],
  local: ["今井 豊", "小川 正治", "後藤 明美", "坂本 剛志", "遠藤 守", "菊地 裕太", "野村 久美", "松田 進", "上田 一郎", "丸山 香織"],
};

/** 第 n 次嘗試的名字：先用兩段，撞名多了改三段 */
export function horseName(id: number, n: number): string {
  const h = (k: number, len: number) => strHash(`name:${id}:${n}:${k}`) % len;
  return HEAD[h(1, HEAD.length)]! + (n < 6 ? "" : MID[h(2, MID.length)]!) + TAIL[h(3, TAIL.length)]!;
}

export function makeHorse(id: number, base: HorseBase, year: number, name: string, debut: boolean): Horse {
  const seed = strHash(`horse:${id}`);
  const at = <T,>(k: number, list: readonly T[]): T => list[Math.floor(rnd01(seed, k) * list.length)]!;
  return {
    id, name, base,
    born: year - (debut ? 2 : 3 + Math.floor(rnd01(seed, 1) * 3)),
    sex: rnd01(seed, 2) < 0.35 ? "牝" : "牡",
    coat: Math.floor(rnd01(seed, 3) * COATS.length),
    sire: at(4, SIRES),
    dam: at(5, DAM_HEAD) + at(6, DAM_TAIL),
    damsire: at(7, DAMSIRES),
    trainer: at(8, TRAINERS[base]),
    style: at(9, ["nige", "senko", "sashi", "oikomi"] as const),
    ability: rnd01(seed, 10),
    weight: 430 + Math.floor(rnd01(seed, 11) * 100),
  };
}

/** 這匹馬能不能出這個班：新馬只收沒跑過的，其餘按勝場數 */
export function eligible(grade: string, raceName: string, runs: number, wins: number): boolean {
  if (grade === "新馬") return runs === 0;
  if (grade === "未勝利") return runs > 0 && wins === 0;
  if (grade === "条件戦") {
    const m = /^(\d)勝クラス$/.exec(raceName);
    return m ? wins === Number(m[1]) : wins >= 1 && wins <= 3;
  }
  return wins >= 2;
}
