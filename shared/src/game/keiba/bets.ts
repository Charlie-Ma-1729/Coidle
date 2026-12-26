// 馬券：券種、返還率、買法展開、中獎判定、彩池賠率（系統投注用 Harville 機率）。
export type BetType = "win" | "place" | "bracket" | "quinella" | "wide" | "exacta" | "trio" | "trifecta";

export const BET_TYPES: Record<BetType, { label: string; rate: number; picks: number; ordered: boolean }> = {
  win: { label: "単勝", rate: 0.8, picks: 1, ordered: false },
  place: { label: "複勝", rate: 0.8, picks: 1, ordered: false },
  bracket: { label: "枠連", rate: 0.775, picks: 2, ordered: false },
  quinella: { label: "馬連", rate: 0.775, picks: 2, ordered: false },
  wide: { label: "ワイド", rate: 0.775, picks: 2, ordered: false },
  exacta: { label: "馬単", rate: 0.75, picks: 2, ordered: true },
  trio: { label: "3連複", rate: 0.75, picks: 3, ordered: false },
  trifecta: { label: "3連単", rate: 0.725, picks: 3, ordered: true },
};

export const BET_LIMIT = { unit: 100, perRace: 10_000_000, perDay: 50_000_000, maxCombos: 500, systemPool: 20_000_000 } as const;

const ordered = (t: BetType) => BET_TYPES[t].ordered;
export const betKey = (t: BetType, c: number[]): string => (ordered(t) ? c : [...c].sort((a, b) => a - b)).join("-");

/** 每一欄選了哪些號碼 → 所有組合（フォーメーション；ボックス＝每欄都一樣；流し＝第一欄是軸） */
export function expand(t: BetType, columns: number[][]): number[][] {
  const n = BET_TYPES[t].picks;
  const out = new Map<string, number[]>();
  const walk = (i: number, acc: number[]) => {
    if (i === n) {
      out.set(betKey(t, acc), ordered(t) ? [...acc] : [...acc].sort((a, b) => a - b));
      return;
    }
    for (const x of columns[i] ?? []) {
      // 枠連可以同枠
      if (t !== "bracket" && acc.includes(x)) continue;
      walk(i + 1, [...acc, x]);
    }
  };
  walk(0, []);
  return [...out.values()];
}

/** 複勝、ワイド看前幾名：8 匹以上前三名，少於 8 匹前兩名 */
export const placeCount = (runners: number): number => (runners >= 8 ? 3 : 2);

export function isWinner(t: BetType, c: number[], order: number[], wakuOf: (no: number) => number): boolean {
  const [a, b, d] = order as [number, number, number];
  const top = order.slice(0, placeCount(order.length));
  switch (t) {
    case "win": return c[0] === a;
    case "place": return top.includes(c[0]!);
    case "bracket": return betKey(t, c) === betKey(t, [wakuOf(a), wakuOf(b)]);
    case "quinella": return betKey(t, c) === betKey(t, [a, b]);
    case "wide": return order.slice(0, 3).includes(c[0]!) && order.slice(0, 3).includes(c[1]!) && c[0] !== c[1];
    case "exacta": return c[0] === a && c[1] === b;
    case "trio": return betKey(t, c) === betKey(t, [a, b, d]);
    case "trifecta": return c[0] === a && c[1] === b && c[2] === d;
  }
}

/** 依序前幾名剛好是 seq 的機率（Harville） */
const seqProb = (p: number[], seq: number[]): number => {
  let rest = 1;
  let out = 1;
  for (const no of seq) {
    out *= p[no - 1]! / Math.max(1e-9, rest);
    rest -= p[no - 1]!;
  }
  return out;
};

/** 這個組合中獎的機率 */
export function comboProb(t: BetType, c: number[], p: number[], wakuOf: (no: number) => number): number {
  const all = p.map((_, i) => i + 1);
  if (t === "win") return p[c[0]! - 1]!;
  if (t === "exacta" || t === "trifecta") return seqProb(p, c);
  if (t === "quinella") return seqProb(p, c) + seqProb(p, [c[1]!, c[0]!]);
  const need = t === "place" ? placeCount(p.length) : t === "wide" || t === "trio" ? 3 : 2;
  let sum = 0;
  const walk = (acc: number[]) => {
    if (acc.length === need) {
      const hit = t === "bracket" ? betKey(t, [wakuOf(acc[0]!), wakuOf(acc[1]!)]) === betKey(t, c) : c.every((x) => acc.includes(x));
      if (hit) sum += seqProb(p, acc);
      return;
    }
    for (const x of all) if (!acc.includes(x)) walk([...acc, x]);
  };
  walk([]);
  return sum;
}

/**
 * 彩池制賠率：(總額 × 返還率) ÷ 押中的金額；複勝與ワイド的彩池分給各中獎組合。
 * pool＝這個券種的玩家總額，on＝玩家押在這個組合的金額。
 */
export function oddsOf(t: BetType, prob: number, pool: number, on: number, runners: number): number {
  if (prob <= 0) return 0;
  const winners = t === "place" ? placeCount(runners) : t === "wide" ? 3 : 1;
  const total = BET_LIMIT.systemPool + pool;
  const staked = (BET_LIMIT.systemPool * prob) / winners + on;
  const odds = (total * BET_TYPES[t].rate) / winners / staked;
  return Math.max(1.1, Math.floor(odds * 10) / 10);
}
