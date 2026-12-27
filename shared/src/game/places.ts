// 分店選址（docs/reality-overhaul-plan.md §15.2）：藥妝、診所、分行、營業所、取貨櫃開在哪一站。
// 大站客人多、開辦費高、租金吃掉一部分；小站便宜、投資報酬反而高。同一種據點一站一間。
import { FOOD } from "./deep/foodRules";
import { STATIONS, stationById, type Station } from "./site/stations";

export const PLACE_ASSETS = ["store", "clinic", "branch", "broker", "locker"] as const;
export const isPlaceAsset = (id: string): boolean => (PLACE_ASSETS as readonly string[]).includes(id);

export const PLACE_TIER: Record<Station["tier"], { name: string; cost: number; flow: number; rent: number }> = {
  xl: { name: "特大站", cost: 1.5, flow: 1.3, rent: 0.15 },
  l: { name: "大站", cost: 1.2, flow: 1.12, rent: 0.06 },
  m: { name: "中站", cost: 1, flow: 1, rent: 0 },
  s: { name: "小站", cost: 0.8, flow: 0.82, rent: -0.08 },
  xs: { name: "迷你站", cost: 0.65, flow: 0.66, rent: -0.13 },
};

export const placeCost = (base: number, station: string | undefined): number => Math.round(base * (PLACE_TIER[stationById(station)?.tier ?? "m"].cost));
/** 這一站對營收的增減（扣掉租金）：沒選站＝0 */
export function placeEffect(station: string | undefined): number {
  const st = stationById(station);
  if (!st) return 0;
  const t = PLACE_TIER[st.tier];
  return Math.round((t.flow * FOOD.typeFlow[st.type] - t.rent - 1) * 1000) / 1000;
}
type Placed = { assets?: Record<string, number>; places?: Record<string, string[]> };
/** 整個事業：所有營業中據點的平均 */
export function placesFx(v: Placed): number {
  let sum = 0;
  let n = 0;
  for (const asset of PLACE_ASSETS) {
    const count = v.assets?.[asset] ?? 0;
    for (let i = 0; i < count; i++) sum += placeEffect(v.places?.[asset]?.[i]);
    n += count;
  }
  return n ? sum / n : 0;
}
/** 這種據點還能開的站 */
export const freeStations = (v: Placed, asset: string): Station[] => STATIONS.filter((s) => !v.places?.[asset]?.includes(s.id));
