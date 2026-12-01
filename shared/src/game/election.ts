// 選舉日程（D2 選舉案，見 docs/fiction-world.md §二、docs/group-interaction.md）：政黨與候選人都不出現，只有「日程」。
// 全是真實日期的純函式（遊戲日＝真實日期，見 calendar.ts）：同一天全服看到同一份，不存狀態、不遷移。
// 日程參考日本習慣：統一地方選（每 4 年 4 月、前後半相隔兩週）、參議院通常選（每 3 年 7 月）、
// 眾議院選（任期中解散，時間由世界種子決定，避開 4 月與 7 月）、補選（每年兩次）；投票日一律星期日。
import { dayOfYmd, ymdOfDay } from "./calendar";

export type ElectionKind = "local_a" | "local_b" | "upper" | "lower" | "by";

export interface Election {
  /** `E<投票日>` */
  id: string;
  kind: ElectionKind;
  name: string;
  /** 短名（標案名稱用） */
  short: string;
  /** 投票日（星期日）與公示日（選舉運動開始） */
  vote: number;
  notice: number;
  /** 選舉運動天數（公示到投票前一天） */
  campaign: number;
  /** 規模：標案預算的倍率 */
  scale: number;
}

const WORLD = 0x5e1ec7;
function h(a: number, b: number): number {
  let x = (a ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (b >>> 0), 0x85ebca6b) >>> 0;
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35) >>> 0;
  x ^= x >>> 16;
  return x >>> 0;
}

/** 某年某月的第 n 個星期日（遊戲日序） */
function nthSunday(y: number, m: number, n: number): number {
  const first = dayOfYmd(y, m, 1);
  const dow = ymdOfDay(first).dow;
  return first + ((7 - dow) % 7) + (n - 1) * 7;
}

const mk = (kind: ElectionKind, name: string, short: string, vote: number, campaign: number, scale: number): Election => ({ id: `E${vote}`, kind, name, short, vote, notice: vote - campaign, campaign, scale });

/** 眾議院解散：每 4 年一個任期（2025 起），在任期的第 2–4 年、5／6／9／10／11 月的某個星期日投票（避開 4 月與 7 月） */
export function lowerHouseYear(term: number): { year: number; month: number; nth: number } {
  const year = 2025 + term * 4 + 1 + (h(WORLD, term * 3 + 1) % 3);
  const month = [5, 6, 9, 10, 11][h(WORLD, term * 3 + 2) % 5]!;
  return { year, month, nth: 1 + (h(WORLD, term * 3 + 3) % 4) };
}

/** 一整年的選舉（依投票日排序） */
export function electionsInYear(y: number): Election[] {
  const out: Election[] = [];
  if (y >= 2027 && (y - 2027) % 4 === 0) {
    const a = nthSunday(y, 4, 2);
    out.push(mk("local_a", `第${(y - 2027) / 4 + 21}回統一地方選挙（前半）`, "統一地方選（前半）", a, 17, 1.3));
    out.push(mk("local_b", `第${(y - 2027) / 4 + 21}回統一地方選挙（後半）`, "統一地方選（後半）", a + 14, 7, 1.1));
  }
  if (y >= 2025 && (y - 2025) % 3 === 0) out.push(mk("upper", `第${Math.floor((y - 2025) / 3) + 27}回参議院議員通常選挙`, "参議院選", nthSunday(y, 7, 3), 17, 1.5));
  const term = Math.floor((y - 2025) / 4);
  if (y >= 2025) {
    const lo = lowerHouseYear(term);
    if (lo.year === y) out.push(mk("lower", `第${term + 51}回衆議院議員総選挙`, "衆議院選", nthSunday(y, lo.month, lo.nth), 12, 1.5));
  }
  // 補選：每年兩次（1／2／5／6／9／10／11／12 月裡的兩個不同月份）
  const months = [1, 2, 5, 6, 9, 10, 11, 12];
  const m1 = months[h(WORLD ^ y, 11) % months.length]!;
  let m2 = months[h(WORLD ^ y, 12) % months.length]!;
  if (m2 === m1) m2 = months[(months.indexOf(m1) + 3) % months.length]!;
  for (const [i, m] of [m1, m2].entries()) {
    const vote = nthSunday(y, m, 1 + (h(WORLD ^ y, 20 + i) % 4));
    if (!out.some((e) => e.vote === vote)) out.push(mk("by", "補欠選挙", "補選", vote, 5, 0.7));
  }
  return out.sort((a, b) => a.vote - b.vote);
}

/** 這一天前後各一年的選舉（依投票日排序、去重） */
export function electionsAround(day: number): Election[] {
  const y = ymdOfDay(day).y;
  const all = [y - 1, y, y + 1].flatMap(electionsInYear);
  return all.sort((a, b) => a.vote - b.vote);
}

/** 今天起（含）還沒投票的選舉，最近的在前 */
export function upcomingElections(day: number, n = 4): Election[] {
  return electionsAround(day).filter((e) => e.vote >= day).slice(0, n);
}

/** 今天正在選舉運動期間（公示日起到投票日當天）的選舉 */
export function campaignOn(day: number): Election | undefined {
  return electionsAround(day).find((e) => e.notice <= day && day <= e.vote);
}

/** 這一天公示的選舉（選舉案標案在公示日公告） */
export function noticedOn(day: number): Election[] {
  return electionsAround(day).filter((e) => e.notice === day);
}

export function electionById(id: string): Election | undefined {
  const m = /^E(\d+)$/.exec(id);
  if (!m) return undefined;
  return electionsAround(Number(m[1])).find((e) => e.id === id);
}
