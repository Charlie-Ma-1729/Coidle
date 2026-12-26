// 台灣商場的稅與假日（docs/map-expansion.md）。金額一律是日圓：台幣門檻用固定匯率換算。
// 稅率依 2026 年的制度簡化，僅供遊戲使用。
import type { SiteZoneId } from "./site/zones";
import { stationById } from "./site/stations";

/** 1 新台幣換多少日圓（固定值） */
export const TWD_JPY = 4.8;

export const isTaiwanSite = (site?: { station: string }): boolean => stationById(site?.station)?.pref === "taiwan";

export const TW_TAX = {
  /** 營業稅 5%，每兩個月申報（1、3、5、7、9、11 月） */
  vat: 0.05,
  /** 營利事業所得稅 20%；課稅所得 12 萬台幣以下免徵，超過者最多課超過部分的一半 */
  corpRate: 0.2,
  corpExemptTwd: 120_000,
  /** 房屋稅（5 月，營業用）與地價稅（11 月）：課稅現值約評價額的一半 */
  houseRate: 0.03,
  landRate: 0.01,
  assessedRatio: 0.5,
  /** 雇主負擔：勞保、健保、勞退 6% */
  social: 0.196,
  /** 年終獎金：1 個月，1 月發 */
  yearEndMonths: 1,
} as const;

/** 遊戲內帳上的日本式消費稅額（以 10% 計）換成台灣營業稅額的倍率 */
export const TW_VAT_SCALE = (TW_TAX.vat / (1 + TW_TAX.vat)) / (0.1 / 1.1);

export function taiwanCorporateTax(income: number): number {
  const exempt = TW_TAX.corpExemptTwd * TWD_JPY;
  const i = Math.max(0, Math.round(income));
  return i <= exempt ? 0 : Math.round(Math.min(i * TW_TAX.corpRate, (i - exempt) / 2));
}

/** 農曆節日的國曆日期（月*100+日）：[春節初一, 端午, 中秋] */
const LUNAR: Record<number, [number, number, number]> = {
  2026: [217, 619, 925], 2027: [206, 609, 915], 2028: [126, 528, 1003], 2029: [213, 616, 922], 2030: [203, 605, 912], 2031: [123, 624, 1001],
  2032: [211, 612, 919], 2033: [131, 601, 908], 2034: [219, 620, 927], 2035: [208, 610, 916], 2036: [128, 530, 1004], 2037: [215, 618, 924],
  2038: [204, 607, 913], 2039: [124, 527, 1002], 2040: [212, 614, 920], 2041: [201, 603, 910], 2042: [122, 622, 928], 2043: [210, 611, 917],
  2044: [130, 531, 1005], 2045: [217, 619, 925], 2046: [206, 608, 915], 2047: [126, 529, 1004], 2048: [214, 615, 922], 2049: [202, 604, 911], 2050: [123, 623, 930],
};

const DAY_MS = 86_400_000;
const md = (ms: number) => (new Date(ms).getUTCMonth() + 1) * 100 + new Date(ms).getUTCDate();

/** 這一天本身的國定假日名稱（不含補假） */
function baseHoliday(day: number): string | null {
  const ms = day * DAY_MS;
  const y = new Date(ms).getUTCFullYear();
  const k = md(ms);
  const fixed: Record<number, string> = { 101: "開國紀念日", 228: "和平紀念日", 404: "兒童節", 405: "清明節", 501: "勞動節", 928: "教師節", 1010: "國慶日", 1025: "台灣光復節", 1225: "行憲紀念日" };
  if (fixed[k]) return fixed[k]!;
  const lunar = LUNAR[y];
  if (!lunar) return null;
  const [newYear, dragon, moon] = lunar;
  // 小年夜、除夕、初一到初三
  const names = ["小年夜", "除夕", "春節", "春節初二", "春節初三"];
  for (let off = -2; off <= 2; off++) if (md(ms - off * DAY_MS) === newYear) return names[off + 2]!;
  if (k === dragon) return "端午節";
  if (k === moon) return "中秋節";
  return null;
}

/** 台灣的假日名稱（含週末假日的補假）；不是假日回傳 null */
export function taiwanHoliday(day: number): string | null {
  const own = baseHoliday(day);
  if (own) return own;
  const dow = (day + 4) % 7;
  // 週六的假日前一天（週五）補、週日的後一天（週一）補
  if (dow === 5 && baseHoliday(day + 1)) return "補假";
  if (dow === 1 && baseHoliday(day - 1)) return "補假";
  return null;
}

export const taiwanOffDay = (day: number): boolean => {
  const dow = (day + 4) % 7;
  return dow === 0 || dow === 6 || taiwanHoliday(day) !== null;
};

export const TAIWAN_ZONES: SiteZoneId[] = ["tn", "ts"];
