// 指數基金（ETF，階段 9.3）：把 40 檔虛構股等額買一籃、放著不動。年費 0.5% 直接從淨值扣掉（不付給任何人＝離開遊戲）。
// 只含 40 檔；只開放個人持有（公司資金不能買，所以不影響持股上限、大量持有揭露與關係人認定）。
import { roundTick } from "../tickSize";
import { STOCK_GROUPS, dividendPerShare, stockGroupOf, type StockGroup } from "./stocks";

export const ETF_FEE_RATE = 0.005;
/** 基準淨值：成分股都在基準價、還沒扣費用時一口 1,000 圓 */
export const ETF_BASE = 1_000;

export interface EtfDef {
  /** e:<id> */
  key: string;
  name: string;
  blurb: string;
  members: StockGroup[];
}

export const ETFS: EtfDef[] = [
  { key: "e:all", name: "大和全市場指數基金", blurb: "40 家全部等額持有。年費 0.5% 從淨值扣；成分股配息時照比例分配。", members: STOCK_GROUPS },
  { key: "e:def", name: "大和防禦股指數基金", blurb: "只持有防禦型的公司，起伏小、配息多。年費 0.5% 從淨值扣。", members: STOCK_GROUPS.filter((g) => g.kind === "defensive") },
];

export const etfOf = (key: string): EtfDef | undefined => ETFS.find((e) => e.key === key);

/** 個股或基金的顯示名稱 */
export const instrumentName = (key: string): string | undefined => stockGroupOf(key)?.name ?? etfOf(key)?.name;

/** 淨值：各成分股「現價／基準價」的平均 × 1,000 × 費用折減（years＝從股市開張起的遊戲年數） */
export function etfPrice(def: EtfDef, priceOf: (key: string) => number, years: number): number {
  const rel = def.members.reduce((a, g) => a + priceOf(g.key) / g.base, 0) / def.members.length;
  return roundTick(ETF_BASE * rel * Math.pow(1 - ETF_FEE_RATE, years));
}

/** 成分股 g 配息時，一口基金分到多少圓（可能不到 1 圓，乘上口數後才取整） */
export function etfDividendPerUnit(def: EtfDef, g: StockGroup): number {
  if (!def.members.includes(g)) return 0;
  return (ETF_BASE / def.members.length / g.base) * dividendPerShare(g);
}
