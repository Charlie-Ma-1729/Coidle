// 馬票的「方式」（一般／拖腳／全位置／複式／陣式）：選了哪些號碼 → 買哪些組合。
import { BET_TYPES, betKey, expand, type BetType } from "@coidle/shared";

export interface Column {
  label: string;
  /** 只能選一個（膽、一般投注的每一格） */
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
  const unit = t === "bracket" ? "框" : "頭";
  const slot = (i: number): string => (ordered ? `${i + 1}名` : `${i + 1}${unit === "框" ? "框目" : "頭目"}`);
  const slots = Array.from({ length: picks }, (_, i) => i);
  const columns = (sel: number[][]) => slots.map((i) => sel[i] ?? []);

  if (picks === 1) return [{ id: "normal", label: "一般", columns: [{ label: "馬號", single: false }], build: (s) => expand(t, [s[0] ?? []]) }];

  const out: Method[] = [{ id: "normal", label: "一般", columns: slots.map((i) => ({ label: slot(i), single: true })), build: (s) => expand(t, columns(s)) }];
  const partner: Column = { label: "配腳", single: false };

  // 膽 1 頭的拖腳：著順有分的券種，膽可以放在任一著
  for (const pos of ordered ? slots : [0]) {
    out.push({
      id: `axis1-${pos}`,
      label: ordered ? `${pos + 1}名拖腳` : picks === 3 ? "單膽拖腳" : "拖腳",
      columns: [{ label: ordered ? `膽（${pos + 1}名）` : "膽", single: true }, partner],
      build: (s) => expand(t, slots.map((i) => (i === pos ? (s[0] ?? []) : (s[1] ?? [])))),
    });
  }
  const axes: Column[] = [{ label: "膽1", single: true }, { label: "膽2", single: true }, partner];
  // 膽固定要出現、順序不限（全位置、三連複雙膽）
  const withAxes = (axis: number[], others: number[]): number[][] => {
    const all = [...new Set([...axis, ...others])];
    return expand(t, slots.map(() => all)).filter((c) => axis.every((a) => c.includes(a)));
  };
  if (picks === 3 && !ordered) {
    out.push({ id: "axis2", label: "雙膽拖腳", columns: axes, build: (s) => (s[0]?.length && s[1]?.length && s[0][0] !== s[1][0] ? withAxes([s[0][0]!, s[1][0]!], s[2] ?? []) : []) });
  }
  if (ordered) {
    out.push({ id: "multi1", label: picks === 3 ? "單膽全位置" : "全位置", columns: [{ label: "膽", single: true }, partner], build: (s) => (s[0]?.length ? uniq(t, withAxes(s[0], s[1] ?? [])) : []) });
    if (picks === 3) {
      out.push({ id: "multi2", label: "雙膽全位置", columns: axes, build: (s) => (s[0]?.length && s[1]?.length && s[0][0] !== s[1][0] ? withAxes([s[0][0]!, s[1][0]!], s[2] ?? []) : []) });
    }
  }
  out.push({ id: "box", label: "複式", columns: [{ label: unit === "框" ? "框號" : "馬號", single: false }], build: (s) => expand(t, slots.map(() => s[0] ?? [])) });
  out.push({ id: "formation", label: "陣式", columns: slots.map((i) => ({ label: slot(i), single: false })), build: (s) => expand(t, columns(s)) });
  return out;
}

/** 框連的同框組合，只有那一框有兩匹以上才買得到 */
export const sellable = (t: BetType, combos: number[][], horsesIn: (waku: number) => number): number[][] =>
  t === "bracket" ? combos.filter((c) => c[0] !== c[1] || horsesIn(c[0]!) >= 2) : combos;
