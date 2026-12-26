// 階段 7.5b/c 補：區域日曆標籤（櫻花前線由南向北、滑雪季、夏祭、楓葉、雪祭）。
// 全國假日仍由 calendar.ts 管；這裡只加「這個氣候區今天有什麼在地活動」與它對各客群的客流倍率。
// 沒有位置（zone 為 undefined）＝沒有區域活動、倍率全 1，和 7.5 之前相同。純函式、只看遊戲日。
import { calendarDay } from "../calendar";
import type { PersonaId } from "../types";
import type { SiteZoneId } from "./zones";

export interface RegionEvent {
  id: string;
  name: string;
  icon: string;
  note: string;
  traffic: Partial<Record<PersonaId, number>>;
}

interface Def extends RegionEvent {
  /** 各區的期間（月, 日, 月, 日，含頭尾）；沒列的區沒有這個活動 */
  span: Partial<Record<SiteZoneId, [number, number, number, number]>>;
}

const DEFS: Def[] = [
  {
    id: "sakura", name: "櫻花前線", icon: "🌸", note: "賞花客湧進來，觀光客與情侶變多",
    traffic: { tourist: 1.2, couple: 1.12, local: 1.05 },
    // 由南向北：九州最早、北海道最晚
    span: { ok: [1, 18, 2, 10], kf: [5, 10, 5, 25], ky: [3, 22, 4, 2], cs: [3, 26, 4, 6], ks: [3, 28, 4, 8], tk: [3, 29, 4, 9], kt: [3, 30, 4, 10], hs: [4, 8, 4, 20], th: [4, 14, 4, 26], hk: [4, 28, 5, 9] },
  },
  {
    id: "ski", name: "滑雪季", icon: "⛷️", note: "雪場人潮帶動周邊住宿與餐飲",
    traffic: { tourist: 1.15, couple: 1.08, family: 1.08 },
    span: { kf: [12, 1, 3, 31], hk: [12, 15, 3, 15], th: [12, 20, 3, 10], hs: [12, 20, 3, 10] },
  },
  {
    id: "snow_fest", name: "雪祭", icon: "❄️", note: "冬季大型活動，觀光客大增",
    traffic: { tourist: 1.25, couple: 1.1, family: 1.1 },
    span: { kf: [2, 5, 2, 12], hk: [2, 4, 2, 11], th: [2, 10, 2, 14], hs: [2, 14, 2, 18] },
  },
  {
    id: "summer_fest", name: "夏祭", icon: "🏮", note: "夜裡的祭典與煙火，在地客與家庭出門",
    traffic: { local: 1.1, family: 1.15, couple: 1.12, tourist: 1.08 },
    span: { ok: [8, 10, 8, 25], kf: [7, 25, 8, 5], ny: [7, 1, 7, 15], ks: [7, 14, 7, 25], tk: [7, 18, 7, 29], kt: [7, 20, 8, 5], hs: [8, 1, 8, 8], th: [8, 2, 8, 7], hk: [7, 25, 8, 8], cs: [8, 1, 8, 16], ky: [7, 10, 7, 20] },
  },
  {
    id: "maple", name: "楓葉季", icon: "🍁", note: "賞楓的觀光客變多",
    traffic: { tourist: 1.15, couple: 1.08 },
    span: { kf: [9, 20, 10, 10], hk: [10, 5, 10, 25], th: [10, 15, 11, 5], hs: [10, 20, 11, 10], kt: [11, 15, 12, 5], tk: [11, 15, 12, 5], ks: [11, 15, 12, 5], cs: [11, 12, 12, 2], ky: [11, 20, 12, 8] },
  },
  // 台灣照學校的寒暑假（國定假日由 taiwan.ts 管）
  {
    id: "tw_winter", name: "寒假", icon: "🎒", note: "學生放寒假，白天出門的學生與家庭變多",
    traffic: { student: 1.15, family: 1.05 },
    span: { tn: [1, 21, 2, 10], ts: [1, 21, 2, 10] },
  },
  {
    id: "tw_summer", name: "暑假", icon: "🌞", note: "學生放暑假，白天出門的學生與家庭變多",
    traffic: { student: 1.18, family: 1.08 },
    span: { tn: [7, 1, 8, 31], ts: [7, 1, 8, 31] },
  },
  {
    id: "sea_open", name: "開海", icon: "🏖️", note: "海水浴場開放，觀光客與情侶變多",
    traffic: { tourist: 1.2, couple: 1.1 },
    span: { ok: [3, 20, 4, 15] },
  },
  {
    id: "dive", name: "潛水旺季", icon: "🤿", note: "乾季海況好，潛水客上岸就找吃的",
    traffic: { tourist: 1.15, couple: 1.08 },
    span: { ny: [12, 1, 4, 30] },
  },
];

const inSpan = (m: number, d: number, [m1, d1, m2, d2]: [number, number, number, number]): boolean => {
  const v = m * 100 + d;
  const a = m1 * 100 + d1;
  const b = m2 * 100 + d2;
  return a <= b ? v >= a && v <= b : v >= a || v <= b;
};

const cache = new Map<string, RegionEvent[]>();

/** 這個氣候區在這一天的在地活動（可能多個；沒位置＝空） */
export function regionEvents(day: number, zone: SiteZoneId | undefined): RegionEvent[] {
  if (!zone) return [];
  const key = `${zone}:${day}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const c = calendarDay(day);
  const out = DEFS.filter((e) => e.span[zone] && inSpan(c.m, c.d, e.span[zone]!)).map(({ id, name, icon, note, traffic }) => ({ id, name, icon, note, traffic }));
  if (cache.size > 20_000) cache.clear();
  cache.set(key, out);
  return out;
}

/** 在地活動對某客群的客流倍率（多個活動相乘，上限 ×1.35） */
export function regionTraffic(day: number, zone: SiteZoneId | undefined, persona: PersonaId): number {
  let m = 1;
  for (const e of regionEvents(day, zone)) m *= e.traffic[persona] ?? 1;
  return Math.min(1.35, m);
}

/** 給畫面的短標籤：「🌸 櫻花前線・❄️ 雪祭」；沒有活動回 null */
export const regionLabel = (day: number, zone: SiteZoneId | undefined): string | null => {
  const ev = regionEvents(day, zone);
  return ev.length ? ev.map((e) => `${e.icon} ${e.name}`).join("・") : null;
};

/** 觀光熱度起點：觀光站高、機場與商務站略高於一般、住宅站低（INDEX_START＝50 為一般） */
export const START_HEAT_BY_TYPE: Record<string, number> = { tour: 58, air: 54, retro: 54, biz: 50, shop: 52, campus: 48, res: 46 };
