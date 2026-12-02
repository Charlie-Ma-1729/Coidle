// 各事業自己的入札資格掛鉤：通用的 gradeFor 是「各府縣的履約實績」，但物流本來就有自己的入札資格（A–D、按區域審查升降，見 docs/venture-logistics.md §I）。
// 有掛鉤的事業，投標時以事業自己的等級為準（取代通用等級，不是疊加），畫面也顯示同一個等級，避免兩套資格互相矛盾。
import { ZONE_BY_ID } from "../deep/logisticsData";
import { qualOf } from "../deep/logisticsQual";
import { GEO_PREF_BY_ID, type PrefId } from "../geo/prefectures";
import type { LogisticsExt } from "../deep/logisticsTypes";
import type { GState } from "../ventureKit";
import type { TenderGrade } from "./index";

/** 發案方所在縣 → 物流的區域（全國各縣；2026-12 起標案有地方發案方，物流的入札資格依區域審查） */
const PREF_ZONE = (pref: string): string | undefined => {
  if (pref === "okinawa") return "kyushu"; // 物流的「九州沖繩」
  const r = GEO_PREF_BY_ID[pref as PrefId]?.region;
  return r && ZONE_BY_ID[r] ? r : undefined;
};

/** 事業自己的入札等級；沒有掛鉤（或舊物流事業還沒切換深度版）回傳 undefined，走通用 gradeFor */
export function ventureGradeHook(key: string, v: Pick<GState, "deep">): ((pref: string) => TenderGrade | undefined) | undefined {
  if (key.split("#")[0] !== "logistics") return undefined;
  const ext = v.deep?.logistics as LogisticsExt | undefined;
  if (!ext) return undefined;
  return (pref) => {
    const zone = PREF_ZONE(pref);
    return zone ? qualOf(ext, zone).grade : undefined;
  };
}
