// 事業的「起步區」（2026-12-02）：以前事業都以大阪（近畿）為起步中心，往外擴張才付距離與進入成本；
// 商場可以自選車站後，起步區改成「商場附近」。沒有位置（功能關閉、舊商場）＝仍是近畿，與舊行為逐位元相同。
// 近畿五府縣的商場也沿用舊規則（舊表本來就是為它們做的）；其他地方一律用縣中心之間的實際距離算分級。
import { GEO_PREF_BY_ID, type PrefId } from "../geo/prefectures";
import { SITE_FEATURE } from "./assign";
import { stationById } from "./stations";

export const DEFAULT_HOME_PREF: PrefId = "osaka";
export const KINKI_FIVE_PREFS: readonly PrefId[] = ["osaka", "hyogo", "kyoto", "nara", "wakayama"];

/** 事業的起步縣：商場所在站的縣；沒有位置＝大阪府 */
export function homePrefOf(site?: { station: string } | undefined): PrefId {
  if (!SITE_FEATURE.enabled) return DEFAULT_HOME_PREF;
  const pref = stationById(site?.station)?.pref;
  if (pref === "karafuto") return "hokkaido";
  if (pref === "taiwan" || pref === "nanyo") return "okinawa";
  return pref ?? DEFAULT_HOME_PREF;
}

/** 起步縣是不是舊規則涵蓋的近畿（是＝全部沿用舊表） */
export const isLegacyHome = (home: PrefId | undefined): boolean => !home || (KINKI_FIVE_PREFS as readonly string[]).includes(home);

/** 私鐵地圖的區域（起步區預設看商場附近的鐵道網） */
export function homeRailRegion(site?: { station: string } | undefined): "kinki" | "kanto" | "chubu" | "kyushu" | "tohoku" | "hokkaido" | "chushikoku" | "hokuriku" | "okinawa" {
  const pref = homePrefOf(site);
  if (pref === "okinawa") return "okinawa";
  if (["niigata", "toyama", "ishikawa", "fukui"].includes(pref)) return "hokuriku";
  const r = GEO_PREF_BY_ID[pref]?.region;
  return r === "chugoku" || r === "shikoku" ? "chushikoku" : r === "kyushu" ? "kyushu" : r === "tohoku" ? "tohoku" : r === "hokkaido" ? "hokkaido" : r === "kanto" ? "kanto" : r === "chubu" ? "chubu" : "kinki";
}

/** 兩縣縣中心的直線距離（km） */
export function prefKm(a: PrefId, b: PrefId): number {
  if (a === b) return 0;
  const pa = GEO_PREF_BY_ID[a];
  const pb = GEO_PREF_BY_ID[b];
  if (!pa || !pb) return 0;
  const rad = Math.PI / 180;
  const dLat = (pb.lat - pa.lat) * rad;
  const dLon = (pb.lon - pa.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(pa.lat * rad) * Math.cos(pb.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** 距離四級（與舊的大阪原點分級同尺度）：0 約 110 km 內、1 約 330 km 內、2 約 750 km 內、3 更遠 */
export function homeTier(home: PrefId, p: PrefId): 0 | 1 | 2 | 3 {
  const km = prefKm(home, p);
  return km < 110 ? 0 : km < 330 ? 1 : km < 750 ? 2 : 3;
}

/** 連續的距離指數 0–3（旅館用；0.5 為一檔）：每 250 km 約 1 */
export function homeDistIndex(home: PrefId, p: PrefId): number {
  return Math.min(3, Math.round((prefKm(home, p) / 250) * 2) / 2);
}
