import { calendarFor, ymdOfDay } from "./calendar";
import { isTaiwanSite } from "./taiwan";
import { conceptTraffic } from "./concept";
import { PERSONAS } from "./data";
import { PROMO_BY_ID } from "./promotions";
import { parkingTrafficMult } from "./facilities";
import { tenantTrafficMult } from "./lease";
import { effMembers, memberTrafficMult } from "./members";
import { coopMult } from "./rivals";
import { siteMix, siteOf, siteTraffic, stationZone } from "./site/site";
import { regionTraffic } from "./site/regionCalendar";
import { zoneTouristSeason } from "./site/zones";
import { techFx, techTrafficMult } from "./tech";
import { dayOfTick, timeInfo, mallTime } from "./time";
import type { MallState, PersonaId, PublicMallState } from "./types";
import { ventureFx } from "./ventureKit";
import { weatherNow, weatherTraffic } from "./weather";

/** 這位客人類型的活動客流倍率（疲勞會讓加成的部分打折） */
export function promoTraffic(s: Pick<MallState, "promos">, persona: PersonaId): number {
  let m = 1;
  for (const a of s.promos.active) {
    const def = PROMO_BY_ID[a.defId];
    if (!def) continue;
    const mult = def.traffic[persona] ?? def.traffic.all ?? 1;
    m *= 1 + (mult - 1) * a.factor;
  }
  return m;
}

export interface TrafficFactor {
  label: string;
  mult: number;
}

/**
 * 這個客群「現在」的來客倍率拆解，和引擎算客流用的是同一組加成（見 sim/step.ts runCustomers，
 * 有測試比對）；不含每天的隨機起伏與附帶效益多帶來的客人。
 */
export function trafficFactors(s: PublicMallState, persona: PersonaId): TrafficFactor[] {
  const p = PERSONAS.find((x) => x.id === persona)!;
  const index = p.index === "localRep" ? s.localRep : p.index === "touristHeat" ? s.touristHeat : (s.localRep + s.touristHeat) / 2;
  const diversity = new Set(s.shops.map((x) => x.category)).size;
  const day = dayOfTick(s.tick);

  let events = 1;
  for (const m of s.modifiers) {
    if (m.kind === "traffic" && m.endTick > s.tick && (m.persona === "all" || m.persona === persona)) events *= m.mult;
  }
  const st = siteOf(s.site);
  const site = st ? siteTraffic(st) * siteMix(st)[persona] * (persona === "tourist" ? zoneTouristSeason(stationZone(st), ymdOfDay(day).m) : 1) * regionTraffic(day, stationZone(st), persona) : 1;
  let venture = 1;
  if (s.ventures || s.groupVentures) {
    const f = ventureFx(s);
    venture = (persona === "tourist" ? f.touristTraffic : persona === "local" ? f.localTraffic : 1) * f.stationTraffic;
  }
  const brands = tenantTrafficMult(s.shops.flatMap((x) => (x.mode === "lease" && x.tenant && !x.tenant.own && x.tenant.startTick <= s.tick ? [{ fame: x.tenant.fame, satisfaction: x.tenant.satisfaction, span: x.span }] : [])));

  return [
    { label: p.index === "localRep" ? "在地口碑" : p.index === "touristHeat" ? "觀光熱度" : "口碑與熱度", mult: 0.4 + 1.2 * (index / 100) },
    { label: "業態多樣", mult: Math.min(2.2, Math.max(0.6, 0.6 + 0.08 * diversity + techFx(s.tech.done).diversityBonus)) },
    { label: "車站位置", mult: site },
    { label: "經營方向", mult: conceptTraffic(s.concept?.id, persona) },
    { label: "天氣", mult: weatherTraffic(weatherNow(s), persona) },
    { label: "節假日", mult: calendarFor(day, isTaiwanSite(s.site)).traffic[persona] },
    { label: "事件", mult: events },
    { label: "行銷活動", mult: promoTraffic(s, persona) },
    { label: "聯名導客", mult: coopMult(s) },
    { label: "會員", mult: memberTrafficMult(effMembers(s.members, s.tick)) },
    { label: "科技", mult: techTrafficMult(s.tech.done, persona) },
    { label: "停車場", mult: parkingTrafficMult(s, persona) },
    { label: "招商品牌", mult: brands },
    { label: "旗下事業", mult: venture },
  ];
}

export function trafficTotal(s: PublicMallState, persona: PersonaId): number {
  return trafficFactors(s, persona).reduce((a, f) => a * f.mult, 1);
}

/** 依目前條件估計今天各客群占來客的比例（0–1，合計 1） */
export function trafficShares(s: PublicMallState): Record<PersonaId, number> {
  const offDay = mallTime(s.site, s.tick).offDay;
  const raw = PERSONAS.map((p) => {
    const hours = offDay ? p.weekendHourShare : p.hourShare;
    const day = hours.reduce((a, b) => a + b, 0);
    return [p.id, p.dailyBase * (offDay ? p.weekendMult : 1) * day * trafficTotal(s, p.id)] as const;
  });
  const sum = raw.reduce((a, [, v]) => a + v, 0) || 1;
  return Object.fromEntries(raw.map(([id, v]) => [id, v / sum])) as Record<PersonaId, number>;
}
