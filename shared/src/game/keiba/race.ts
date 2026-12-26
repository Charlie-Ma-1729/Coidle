// 賽馬的唯一來源（docs/horse-racing.md）：出馬表、整場時間膽、名次。
// 伺服器結算、轉播畫面、賽馬場事業場景都呼叫這裡；同樣的出馬表＋賽果種子，一定是同一場比賽。
import { h32 } from "../tender";

export type RunStyle = "nige" | "senko" | "sashi" | "oikomi";
export const STYLE_LABEL: Record<RunStyle, string> = { nige: "領放", senko: "先行", sashi: "後追", oikomi: "末段衝刺" };
/** 前半段的速度傾向：正值一開始快，負值後段追 */
const STYLE_BIAS: Record<RunStyle, number> = { nige: 0.013, senko: 0.006, sashi: -0.004, oikomi: -0.012 };

export type Surface = "turf" | "dirt";
export const WAKU_COLORS = ["#ffffff", "#1c1c1c", "#d7263d", "#1f5fc4", "#f2c400", "#1f8a4c", "#f07f1c", "#ef7fa8"] as const;
export const COATS = ["#7a4a2b", "#9c5a2c", "#4a2e22", "#2b211d", "#b9b4ae", "#c58a4a"] as const;

export interface Runner {
  no: number;
  /** 框號 1–8 */
  waku: number;
  name: string;
  jockey: string;
  sexAge: string;
  load: number;
  weight: number;
  weightDiff: number;
  style: RunStyle;
  coat: number;
  /** 近三走名次（新的在前） */
  form: number[];
  /** 記者預想印 */
  mark: "◎" | "○" | "▲" | "△" | "";
  /** 名冊裡的馬（伺服器編的出馬表才有） */
  horse?: number;
  trainer?: string;
  sire?: string;
  dam?: string;
  damsire?: string;
  /** [出賽, 1 名, 2 名, 3 名]，只算到這場之前 */
  record?: [number, number, number, number];
}
/** 能力只有伺服器和（截止後的）時間膽需要 */
export interface RatedRunner extends Runner {
  ability: number;
}

export const rnd01 = (a: number, b: number): number => h32(a, b) / 4294967296;
export const strHash = (s: string): number => [...s].reduce((a, c) => h32(a, c.charCodeAt(0)), 0x5eed);

const HEAD = ["サクラ", "ミヤビ", "アオゾラ", "ハヤテ", "コガネ", "ツキノ", "シロガネ", "カゼノ", "ユキノ", "ホシゾラ", "ナニワ", "エドノ", "アカツキ", "ソヨカゼ", "イナズマ", "ウミノ"];
const TAIL = ["ドリーム", "オー", "プリンス", "ランナー", "ヒビキ", "マーチ", "ジェット", "コマチ", "テイオー", "スター", "ロード", "メロディ", "ソルジャー", "フラッシュ", "ブルーム", "タイクーン"];
export const JOCKEYS = ["佐藤 蓮", "高橋 直樹", "伊藤 彩花", "渡辺 剛", "中村 拓真", "小林 美咲", "加藤 悠", "吉田 健太", "山口 翔", "松本 結衣", "井上 大地", "木村 隼人", "林 菜々子", "清水 陸", "森 一輝", "阿部 凛"];

export function runners(raceId: string, count: number): RatedRunner[] {
  const seed = strHash(raceId);
  const used = new Set<string>();
  const list: RatedRunner[] = Array.from({ length: count }, (_, i) => {
    const k = h32(seed, i + 1);
    let name = "";
    for (let n = 0; !name || used.has(name); n++) name = HEAD[h32(k, 1 + n) % HEAD.length]! + TAIL[h32(k, 101 + n) % TAIL.length]!;
    used.add(name);
    const ability = rnd01(k, 2);
    const style = (["nige", "senko", "sashi", "oikomi"] as const)[h32(k, 3) % 4]!;
    const form = [0, 1, 2].map((n) => Math.max(1, Math.min(16, Math.round(1 + (1 - ability) * 9 + (rnd01(k, 20 + n) - 0.5) * 6))));
    const no = i + 1;
    // 8 框：超過 8 匹時，後面的框各兩匹
    const extra = Math.max(0, count - 8);
    const singles = 8 - extra;
    const waku = count <= 8 ? no : no <= singles ? no : singles + Math.ceil((no - singles) / 2);
    return {
      no, waku, name, ability, style, form,
      jockey: JOCKEYS[h32(k, 4) % JOCKEYS.length]!,
      sexAge: `${h32(k, 5) % 3 === 0 ? "牝" : "牡"}${3 + (h32(k, 6) % 4)}`,
      load: 54 + (h32(k, 7) % 5),
      weight: 430 + (h32(k, 8) % 100),
      weightDiff: (h32(k, 9) % 21) - 10,
      coat: h32(k, 10) % COATS.length,
      mark: "",
    };
  });
  const byGuess = [...list].sort((a, b) => b.ability + rnd01(seed, 500 + b.no) * 0.25 - (a.ability + rnd01(seed, 500 + a.no) * 0.25));
  (["◎", "○", "▲", "△", "△"] as const).forEach((m, i) => byGuess[i] && (byGuess[i]!.mark = m));
  return list;
}

export const publicRunner = ({ ability: _ability, ...r }: RatedRunner): Runner => r;

/** 勝率（賠率的系統投注與預想用） */
export function winProbs(list: RatedRunner[]): number[] {
  const w = list.map((r) => Math.exp(r.ability * 3.2));
  const total = w.reduce((a, b) => a + b, 0);
  return w.map((x) => x / total);
}

export interface Timeline {
  distance: number;
  /** 每匹的完賽秒數（含出閘延遲），索引＝馬號-1 */
  finish: number[];
  delay: number[];
  /** 依名次排列的馬號 */
  order: number[];
  /** 全馬衝線的秒數 */
  duration: number;
  seed: number;
  styles: RunStyle[];
}

export function timeline(list: RatedRunner[], distance: number, surface: Surface, going: number, seed: number): Timeline {
  const base = distance / (surface === "turf" ? 16.7 : 16.1) + going * 0.6;
  const delay = list.map((r) => (rnd01(seed, 300 + r.no) < 0.06 ? 0.7 + rnd01(seed, 400 + r.no) : rnd01(seed, 400 + r.no) * 0.25));
  const finish = list.map((r, i) => {
    const day = (rnd01(seed, r.no) + rnd01(seed, 100 + r.no) + rnd01(seed, 200 + r.no) - 1.5) * 0.02;
    return base * (1 - (r.ability - 0.5) * 0.018 + day) + delay[i]!;
  });
  // 完全同時間極少見，用馬號拉開 1ms 讓名次唯一
  finish.forEach((t, i) => (finish[i] = Math.round(t * 1000 + i) / 1000));
  const order = list.map((r) => r.no).sort((a, b) => finish[a - 1]! - finish[b - 1]!);
  return { distance, finish, delay, order, duration: Math.max(...finish), seed, styles: list.map((r) => r.style) };
}

/** 第 t 秒某匹馬跑了多少公尺（衝線後繼續緩步往前） */
export function metersAt(tl: Timeline, no: number, t: number): number {
  const i = no - 1;
  const run = t - tl.delay[i]!;
  if (run <= 0) return 0;
  const total = tl.finish[i]! - tl.delay[i]!;
  const u = run / total;
  if (u >= 1) {
    const after = run - total;
    const v = tl.distance / total;
    return tl.distance + v * 6 * (1 - Math.exp(-after / 6));
  }
  // 端點為 0 的起伏，讓位置交錯但起終點與完賽時間不變
  const bias = STYLE_BIAS[tl.styles[i]!];
  const wave = 0.0025 * Math.sin(Math.PI * u) * Math.sin(u * 9 + rnd01(tl.seed, 700 + no) * 6.28);
  return tl.distance * (u + bias * Math.sin(Math.PI * u) + wave);
}

/** 離內欄的橫向位置（0＝貼內欄，單位約 1.6 公尺一格） */
export function laneAt(tl: Timeline, no: number, t: number): number {
  const gate = (no - 1) * 0.85;
  const pref = 0.3 + rnd01(tl.seed, 800 + no) * 3.2 + (tl.styles[no - 1] === "oikomi" ? 1.5 : 0);
  const k = Math.min(1, Math.max(0, t / 14));
  const sway = Math.sin(t * 0.21 + no * 2.1) * 0.35;
  return Math.max(0, gate + (pref - gate) * k + sway * k);
}

/**
 * 所有馬在第 t 秒的橫向位置（索引＝馬號-1），前後太近的會往外讓開，畫面上才不會疊在一起。
 * 誰在內側整場固定，所以位置隨時間是連續的，不會左右亂跳。只影響畫面，不影響名次。
 */
export function lanesAt(tl: Timeline, t: number): number[] {
  const lanes = tl.styles.map((_, i) => laneAt(tl, i + 1, t));
  const meters = tl.styles.map((_, i) => metersAt(tl, i + 1, t));
  const k = Math.min(1, Math.max(0, (t - 1) / 4));
  if (k === 0) return lanes;
  const inner = tl.styles.map((_, i) => i).sort((a, b) => laneAt(tl, a + 1, 60) - laneAt(tl, b + 1, 60) || a - b);
  inner.forEach((i, rank) => {
    for (const j of inner.slice(0, rank)) {
      const near = Math.min(1, Math.max(0, (3.8 - Math.abs(meters[i]! - meters[j]!)) / 1));
      if (near > 0) lanes[i] = Math.max(lanes[i]!, lanes[i]! + (lanes[j]! + 0.95 - lanes[i]!) * near * k);
    }
  });
  return lanes;
}

/** 第 t 秒的排名（馬號，領先在前） */
export function standingsAt(tl: Timeline, t: number): number[] {
  const done = tl.order.filter((no) => tl.finish[no - 1]! <= t);
  const rest = tl.order.filter((no) => tl.finish[no - 1]! > t).sort((a, b) => metersAt(tl, b, t) - metersAt(tl, a, t));
  return [...done, ...rest];
}
