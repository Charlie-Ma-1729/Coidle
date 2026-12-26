// 馬券的「方式」（通常／ながし／マルチ／ボックス／フォーメーション）：選了哪些號碼 → 買哪些組合。
import { BET_TYPES, betKey, expand, type BetType } from "@coidle/shared";

export interface Column {
  label: string;
  /** 只能選一個（軸、通常投票的每一格） */
  single: boolean;
}
export interface Method {
  id: string;
  label: string;
  columns: Column[];
  build: (sel: number[][]) => number[][];
}

const uniq = (t: BetType, combos: number[][]): number[][] => [...new Map(combos.map((c) => [betKey(t, c), c])).values()];

export function methodsFor(t: BetType): Method[] {
  const { picks, ordered } = BET_TYPES[t];
  const unit = t === "bracket" ? "枠" : "頭";
  const slot = (i: number): string => (ordered ? `${i + 1}着` : `${i + 1}${unit === "枠" ? "枠目" : "頭目"}`);
  const slots = Array.from({ length: picks }, (_, i) => i);
  const columns = (sel: number[][]) => slots.map((i) => sel[i] ?? []);

  if (picks === 1) return [{ id: "normal", label: "通常", columns: [{ label: "馬番", single: false }], build: (s) => expand(t, [s[0] ?? []]) }];

  const out: Method[] = [{ id: "normal", label: "通常", columns: slots.map((i) => ({ label: slot(i), single: true })), build: (s) => expand(t, columns(s)) }];
  const partner: Column = { label: "相手", single: false };

  // 軸 1 頭的ながし：著順有分的券種，軸可以放在任一著
  for (const pos of ordered ? slots : [0]) {
    out.push({
      id: `axis1-${pos}`,
      label: ordered ? `${pos + 1}着ながし` : picks === 3 ? "軸1頭ながし" : "ながし",
      columns: [{ label: ordered ? `軸（${pos + 1}着）` : "軸", single: true }, partner],
      build: (s) => expand(t, slots.map((i) => (i === pos ? (s[0] ?? []) : (s[1] ?? [])))),
    });
  }
  const axes: Column[] = [{ label: "軸1", single: true }, { label: "軸2", single: true }, partner];
  // 軸固定要出現、順序不限（マルチ、3連複軸2頭）
  const withAxes = (axis: number[], others: number[]): number[][] => {
    const all = [...new Set([...axis, ...others])];
    return expand(t, slots.map(() => all)).filter((c) => axis.every((a) => c.includes(a)));
  };
  if (picks === 3 && !ordered) {
    out.push({ id: "axis2", label: "軸2頭ながし", columns: axes, build: (s) => (s[0]?.length && s[1]?.length && s[0][0] !== s[1][0] ? withAxes([s[0][0]!, s[1][0]!], s[2] ?? []) : []) });
  }
  if (ordered) {
    out.push({ id: "multi1", label: picks === 3 ? "軸1頭マルチ" : "マルチ", columns: [{ label: "軸", single: true }, partner], build: (s) => (s[0]?.length ? uniq(t, withAxes(s[0], s[1] ?? [])) : []) });
    if (picks === 3) {
      out.push({ id: "multi2", label: "軸2頭マルチ", columns: axes, build: (s) => (s[0]?.length && s[1]?.length && s[0][0] !== s[1][0] ? withAxes([s[0][0]!, s[1][0]!], s[2] ?? []) : []) });
    }
  }
  out.push({ id: "box", label: "ボックス", columns: [{ label: unit === "枠" ? "枠番" : "馬番", single: false }], build: (s) => expand(t, slots.map(() => s[0] ?? [])) });
  out.push({ id: "formation", label: "フォーメーション", columns: slots.map((i) => ({ label: slot(i), single: false })), build: (s) => expand(t, columns(s)) });
  return out;
}

/** 枠連的同枠組合，只有那一枠有兩匹以上才買得到 */
export const sellable = (t: BetType, combos: number[][], horsesIn: (waku: number) => number): number[][] =>
  t === "bracket" ? combos.filter((c) => c[0] !== c[1] || horsesIn(c[0]!) >= 2) : combos;
