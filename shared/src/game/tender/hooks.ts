// 各事業自己的入札資格掛鉤：通用的 gradeFor 是「各府縣的履約實績」，但物流本來就有自己的入札資格（A–D、按區域審查升降，見 docs/venture-logistics.md §I）。
// 有掛鉤的事業，投標時以事業自己的等級為準（取代通用等級，不是疊加），畫面也顯示同一個等級，避免兩套資格互相矛盾。
import { qualOf } from "../deep/logisticsQual";
import type { LogisticsExt } from "../deep/logisticsTypes";
import type { GState } from "../ventureKit";
import type { TenderGrade } from "./index";

/** 標案目前只有近畿五府縣，物流的區域是「近畿」；之後有別的府縣再擴充這張表 */
const PREF_ZONE: Record<string, string> = { osaka: "kinki", hyogo: "kinki", kyoto: "kinki", nara: "kinki", wakayama: "kinki" };

/** 事業自己的入札等級；沒有掛鉤（或舊物流事業還沒切換深度版）回傳 undefined，走通用 gradeFor */
export function ventureGradeHook(key: string, v: Pick<GState, "deep">): ((pref: string) => TenderGrade | undefined) | undefined {
  if (key.split("#")[0] !== "logistics") return undefined;
  const ext = v.deep?.logistics as LogisticsExt | undefined;
  if (!ext) return undefined;
  return (pref) => {
    const zone = PREF_ZONE[pref];
    return zone ? qualOf(ext, zone).grade : undefined;
  };
}
