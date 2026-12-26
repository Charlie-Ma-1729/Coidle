// 納稅信用（docs/government-tenders.md 第五節）：滯納、逃稅會影響政府標案的信用分與投標資格。
import { AUCTION } from "./licenses";

export interface TaxRec {
  /** 開始記錄的遊戲日 */
  since: number;
  /** 最近一次滯納、被查到逃稅的遊戲日 */
  late?: number;
  evade?: number;
}

export interface TaxRank {
  label: "優良申告法人" | "普通" | "注意" | "不良";
  bonus: number;
  /** 不能投 L 級案 */
  noLarge: boolean;
}

const Q = AUCTION.quarterDays;

export function taxRank(rec: TaxRec | undefined, day: number): TaxRank {
  const within = (d: number | undefined, quarters: number): boolean => d !== undefined && day - d < quarters * Q;
  if (within(rec?.evade, 2)) return { label: "不良", bonus: -20, noLarge: true };
  if (within(rec?.late, 2)) return { label: "注意", bonus: -8, noLarge: false };
  if (rec && day - rec.since >= 4 * Q && !within(rec.late, 4) && !within(rec.evade, 4)) return { label: "優良申告法人", bonus: 8, noLarge: false };
  return { label: "普通", bonus: 0, noLarge: false };
}

/** 集團本部看旗下商場最差的紀錄 */
export function mergeTaxRec(recs: (TaxRec | undefined)[]): TaxRec | undefined {
  const have = recs.filter((r): r is TaxRec => !!r);
  if (!have.length) return undefined;
  const latest = (key: "late" | "evade") => have.reduce<number | undefined>((a, r) => (r[key] !== undefined && (a === undefined || r[key]! > a) ? r[key] : a), undefined);
  const out: TaxRec = { since: Math.min(...have.map((r) => r.since)) };
  const late = latest("late");
  const evade = latest("evade");
  if (late !== undefined) out.late = late;
  if (evade !== undefined) out.evade = evade;
  return out;
}
