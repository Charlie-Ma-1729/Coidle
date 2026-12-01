// 事業協同（階段 5 ③）：私鐵 × 廣告（車廂看板）、私鐵 × 飯店（旅客套票）。
// 錢的流向一律「付款方記成本、鐵路記營收」：付款方當天扣、鐵路下一次結算時入帳（暫存在 rail.inbox），
// 所以集團內的總現金不變、只是改記帳；守恆測試在 server/src/synergy.test.ts。
// 設計見 docs/venture-synergy.md。
import { GEO_PREFECTURES, type PrefId } from "./geo/prefectures";
import { railStationsByPref, type RailStationsByPref } from "./estate";
import { SITES } from "./deep/hotelData";
import type { GState } from "./ventureKit";

export const SYN = {
  /** 旅客套票：同縣每座車站讓休閒客的訂房需求 +1.5%，最多 +9% */
  pkgPerStation: 0.015,
  pkgCap: 0.09,
  /** 飯店付給鐵路：休閒客房費的 2%（套票分潤） */
  pkgFeeRate: 0.02,
  /** 鐵路的休閒載客：每間有開套票的同縣飯店 +4%，最多算 2 間 */
  pkgRailLift: 0.04,
  pkgRailMax: 2,
  /** 車廂看板：廣告事業付給鐵路的版位租金＝每面「名目廣告收入」（曝光×CPM）的 20%；曝光少（載客少）就付得少，不會讓小線的看板變成虧本生意 */
  carRentRate: 0.2,
} as const;

const PREF_BY_ZH: Record<string, PrefId> = Object.fromEntries(GEO_PREFECTURES.map((p) => [p.zh, p.id]));

/** 飯店所在的縣（溫泉地 → PrefId；沒有對應回 undefined） */
export const hotelPref = (site: string | undefined): PrefId | undefined => {
  const def = (SITES as Record<string, { pref: string } | undefined>)[site ?? ""];
  return def ? PREF_BY_ZH[def.pref] : undefined;
};

/** 套票帶來的休閒客需求倍率（≥1） */
export const pkgBoost = (stations: number): number => 1 + Math.min(SYN.pkgCap, SYN.pkgPerStation * Math.max(0, stations));

export interface RailSummary {
  /** 全集團營運中的車站數 */
  stations: number;
  /** 昨日各私鐵載客合計 */
  riders: number;
  byPref: RailStationsByPref;
  /** 有開套票、且同縣有車站的飯店數 */
  pkgHotels: number;
}

type Ventures = Record<string, GState | undefined> | undefined;
const kindOf = (key: string): string => key.split("#")[0]!;

/** 一次掃過集團的事業，算出協同需要的鐵路資訊（純函式） */
export function railSummary(ventures: Ventures): RailSummary {
  const byPref = railStationsByPref(ventures);
  let stations = 0;
  let riders = 0;
  let pkgHotels = 0;
  for (const p of Object.values(byPref)) stations += p ?? 0;
  for (const [key, v] of Object.entries(ventures ?? {})) {
    if (!v) continue;
    const k = kindOf(key);
    if (k === "rail") riders += v.last?.m.riders ?? 0;
    else if (k === "hotel") {
      const h = v.deep?.hotel as { pkg?: boolean; site?: string } | undefined;
      const pref = hotelPref(h?.site);
      if (h?.pkg && pref && (byPref[pref] ?? 0) > 0) pkgHotels++;
    }
  }
  return { stations, riders, byPref, pkgHotels };
}

/** 鐵路休閒客的套票加成倍率（≥1） */
export const railPkgLift = (pkgHotels: number): number => 1 + SYN.pkgRailLift * Math.min(SYN.pkgRailMax, Math.max(0, pkgHotels));
