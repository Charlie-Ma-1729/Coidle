// 大型設施的客群：各設施吸引哪些人（業態的 demand），地區、口碑、促銷、會員、停車場讓這些人變多變少。
import {
  CATEGORY_BY_ID,
  FACILITY_BY_KIND,
  PERSONAS,
  calendarFor,
  isTaiwanSite,
  conceptTraffic,
  dayOfTick,
  memberTrafficMult,
  parkingTrafficMult,
  siteOf,
  siteTraffic,
  weatherNow,
  weatherTraffic,
  type MallState,
  type PersonaDef,
  type PersonaId,
} from "@coidle/shared";
import { promoTraffic } from "./promos";
import { trafficMult } from "./state";

/** 口碑／觀光熱度對這個客群來客的倍率（指數 50＝1） */
export function indexFactor(s: MallState, p: PersonaDef): number {
  const x = p.index === "localRep" ? s.localRep : p.index === "touristHeat" ? s.touristHeat : (s.localRep + s.touristHeat) / 2;
  return 0.4 + 1.2 * (x / 100);
}

/** 設施一次要花時間，受地區影響只算一半力道（開根號），再夾在八成到一成二之間，避免整體收入大漲大跌 */
// siteKeep：站的大小（人流級距）對設施只保留一部分指數，大小站差距比店面小
export const FACILITY_CROWD = { siteKeep: 0.5, exp: 0.5, min: 0.8, max: 1.2 } as const;

/**
 * 設施的客群倍率與組成。全國平均（沒有位置、口碑與熱度 50、沒活動）＝1。
 * 天氣、節日、商場定位對設施的影響已經算在業態需求（demandMult）裡，這裡要除掉避免重複。
 */
export function facilityCrowd(s: MallState, kind: string): { mult: number; shares: Partial<Record<PersonaId, number>> } {
  const demand = CATEGORY_BY_ID[FACILITY_BY_KIND[kind]?.legacyCategory ?? ""]?.demand ?? {};
  const day = dayOfTick(s.tick);
  const weather = weatherNow(s);
  const tierCut = Math.pow(siteTraffic(siteOf(s.site)), 1 - FACILITY_CROWD.siteKeep);
  let base = 0;
  let sum = 0;
  const parts: [PersonaId, number][] = [];
  for (const p of PERSONAS) {
    const w = (demand[p.id] ?? 0) * p.dailyBase;
    if (w <= 0) continue;
    const counted = weatherTraffic(weather, p.id) * calendarFor(day, isTaiwanSite(s.site)).traffic[p.id] * conceptTraffic(s.concept?.id, p.id);
    const m = (trafficMult(s, p.id, s.tick) / (counted || 1) / tierCut) * indexFactor(s, p) * promoTraffic(s, p.id) * parkingTrafficMult(s, p.id);
    base += w;
    sum += w * m;
    parts.push([p.id, w * m]);
  }
  if (base <= 0 || sum <= 0) return { mult: 1, shares: {} };
  return {
    mult: Math.min(FACILITY_CROWD.max, Math.max(FACILITY_CROWD.min, Math.pow(sum / base, FACILITY_CROWD.exp))),
    shares: Object.fromEntries(parts.map(([id, v]) => [id, v / sum])),
  };
}
