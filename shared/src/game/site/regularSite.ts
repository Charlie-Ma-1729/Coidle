// 熟客與站點：每個車站「住著」不同的熟客。
// 規則（純函式，伺服器與畫面共用）：
//  - 沒有位置（舊商場、還沒選站）＝全部都會來，一切照舊。
//  - 已經認識的熟客（met）一律照常來——搬家了老朋友也會跟著來。
//  - 還沒遇見的熟客，能不能在這一站出現，取決於「這一站的人口組成」：
//    客群在這個站型越強勢（商務站的上班族、學園站的學生、觀光站的旅客…），該客群的熟客越可能住在這一帶。
//    同一站、同一位熟客的結果固定（不看商場），所以同站的商場名冊一樣。
import type { PersonaId, RegularDef } from "../types";
import { siteMix } from "./site";
import type { Station } from "./stations";

/** 基礎在地率：客群權重 1.0 的站，約 62% 的該客群熟客住這一帶 */
export const REGULAR_LOCAL_BASE = 0.62;
export const REGULAR_LOCAL_MIN = 0.25;
export const REGULAR_LOCAL_MAX = 0.92;

/** 某客群的熟客，在這一站的在地率（無位置＝1） */
export function regularLocalRate(persona: PersonaId, st?: Station): number {
  if (!st) return 1;
  return Math.min(REGULAR_LOCAL_MAX, Math.max(REGULAR_LOCAL_MIN, REGULAR_LOCAL_BASE * siteMix(st)[persona]));
}

/** 字串雜湊（FNV-1a）→ 0–1，固定結果 */
function unit(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

/**
 * 這位熟客會不會出現在這一站。
 * @param met 已經遇見過（met）＝一律會來
 */
export function regularLivesNear(def: Pick<RegularDef, "id" | "persona">, st: Station | undefined, met = false): boolean {
  if (!st || met) return true;
  return unit(`${def.id}@${st.id}`) < regularLocalRate(def.persona, st);
}
