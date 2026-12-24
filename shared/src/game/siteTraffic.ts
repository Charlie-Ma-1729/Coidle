// 每個車站的人流時段不一樣：依車站類型改變一天的客流曲線，各站再有一點自己的起伏。
// 只搬動「幾點來」：預設營業時間（10–22）內外各自的總量不變，客人總數與客群比例都和原本一樣。
import { PERSONAS } from "./data";
import type { Station, StationType } from "./site/stations";
import type { PersonaDef } from "./types";

export const SITE_CURVE = { enabled: true };

/** 早（5–10）、午（11–13）、下午（14–16）、傍晚（17–20）、夜（21–4） */
type Shape = [number, number, number, number, number];
const WORK: Record<StationType, Shape> = {
  biz: [1.35, 1.4, 0.7, 1.2, 0.85],
  shop: [0.7, 1, 1.3, 1.1, 1.05],
  tour: [1.1, 1.3, 1.3, 0.75, 0.7],
  res: [1.3, 0.8, 0.85, 1.35, 0.85],
  air: [1.4, 0.95, 0.9, 0.9, 1.45],
  retro: [1, 1.2, 1.25, 0.8, 0.65],
  campus: [0.75, 1.4, 1.15, 1.05, 1.35],
};
/** 假日和平日差很多的類型另外寫 */
const OFF: Partial<Record<StationType, Shape>> = {
  biz: [0.75, 1.1, 1.3, 0.85, 0.75],
  res: [1, 1.2, 1.15, 0.9, 0.85],
  campus: [0.8, 1.1, 1.2, 1, 0.9],
};
const band = (h: number): number => (h >= 5 && h < 11 ? 0 : h >= 11 && h < 14 ? 1 : h >= 14 && h < 17 ? 2 : h >= 17 && h < 21 ? 3 : 4);
const inDay = (h: number): boolean => h >= 10 && h < 22;

/** 同類型的站也各有一點差別（±12%，固定不變） */
function jitter(id: string, b: number): number {
  let h = 2166136261;
  for (const c of `${id}#${b}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return 0.88 + ((h >>> 7) % 25) / 100;
}

const cache = new Map<string, number[]>();

/** 這個客群在這個車站、平日或假日的 24 小時分布 */
export function hourShares(p: PersonaDef | (typeof PERSONAS)[number], offDay: boolean, station?: Station): readonly number[] {
  const base = offDay ? p.weekendHourShare : p.hourShare;
  if (!station || !SITE_CURVE.enabled) return base;
  const key = `${p.id}|${offDay ? 1 : 0}|${station.id}`;
  let out = cache.get(key);
  if (!out) {
    const shape = (offDay ? OFF[station.type] : undefined) ?? WORK[station.type];
    const raw = base.map((v, h) => v * shape[band(h)]! * jitter(station.id, band(h)));
    const sum = (list: readonly number[], day: boolean) => list.reduce((a, v, h) => (inDay(h) === day ? a + v : a), 0);
    const k = [sum(raw, false) ? sum(base, false) / sum(raw, false) : 1, sum(raw, true) ? sum(base, true) / sum(raw, true) : 1];
    out = raw.map((v, h) => v * k[inDay(h) ? 1 : 0]!);
    cache.set(key, out);
  }
  return out;
}
