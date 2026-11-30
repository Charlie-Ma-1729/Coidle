// 不動產地圖的純邏輯（可測）：各縣地價水準（choropleth）、持有地的圖釘、同集團私鐵的車站與路線。
// 畫面在 EstateMap.tsx；規則見 shared/src/game/estate.ts（縣別行情與私鐵連動）。
import { GEO_PREF_BY_ID, PREF_IDS, RAIL_NODE_BY_ID, landIndex, parseRailNode, prefLand, railBonus, railNetOf, type EstateLot, type GState, type PrefId, type RailStationsByPref } from "@coidle/shared";
import type { GeoLink, GeoPin } from "../../ui/geomap/types";

/** 地價水準色階的範圍（×0.5～×2.2；東京約 ×1.9 配上 ±15% 指數） */
export const LAND_DOMAIN: [number, number] = [0.5, 2.2];

/** 各縣現在的地價水準＝縣別水準 × 該縣今天的地價指數 */
export function landValues(day: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of PREF_IDS) out[p] = Math.round(prefLand(p) * landIndex(day, p) * 100) / 100;
  return out;
}

/** 一縣的持有狀況：幾塊、其中幾棟完工、幾件施工 */
export function holdingsOf(lots: EstateLot[]): Record<string, { n: number; built: number; building: number }> {
  const out: Record<string, { n: number; built: number; building: number }> = {};
  for (const l of lots) {
    if (!l.pref) continue;
    const h = (out[l.pref] ??= { n: 0, built: 0, building: 0 });
    h.n++;
    if (l.building) h.built++;
    else if (l.build) h.building++;
  }
  return out;
}

/** 持有地圖釘：每縣一個（縣廳位置），金＝有完工建物、橘＝施工中、灰＝只有空地 */
export function lotPins(lots: EstateLot[], sel: PrefId | null): GeoPin[] {
  return Object.entries(holdingsOf(lots)).map(([pref, h]) => {
    const p = GEO_PREF_BY_ID[pref as PrefId];
    return {
      id: `lot:${pref}`,
      lon: p.lon,
      lat: p.lat,
      icon: "house",
      color: h.built ? 0xe0b44a : h.building ? 0xff9a3d : 0x9aa3b2,
      label: `${p.short} ${h.n}塊`,
      sub: h.building ? `施工 ${h.building}` : undefined,
      size: Math.min(1.8, 1 + 0.12 * h.n),
      priority: sel === pref ? 100 : 10 + h.n,
      labelAlways: sel === pref,
    };
  });
}

/** 同集團私鐵：營運中的車站（圖釘）與相鄰車站之間的連線（跑著列車） */
export function railLayer(ventures: Record<string, GState | undefined> | undefined): { pins: GeoPin[]; links: GeoLink[] } {
  const pins: GeoPin[] = [];
  const links: GeoLink[] = [];
  for (const [key, v] of Object.entries(ventures ?? {})) {
    if (!v || key.split("#")[0] !== "rail") continue;
    const ids = railNetOf(v)
      .stations.map((id) => ({ id, idx: parseRailNode(id)?.idx ?? 0 }))
      .sort((a, b) => a.idx - b.idx)
      .map((x) => x.id)
      .filter((id) => RAIL_NODE_BY_ID[id]);
    ids.forEach((id, i) => {
      const n = RAIL_NODE_BY_ID[id]!;
      pins.push({ id: `st:${id}`, lon: n.lon, lat: n.lat, icon: "station", color: 0x4fd1c5, size: 0.7, label: n.name, priority: 1 });
      if (i > 0) links.push({ id: `rl:${ids[i - 1]}:${id}`, from: `st:${ids[i - 1]}`, to: `st:${id}`, state: "ok", color: 0x4fd1c5, mover: "train", flow: 0.4, both: true });
    });
  }
  return { pins, links };
}

export interface PrefInfo {
  pref: PrefId;
  land: number;
  index: number;
  value: number;
  stations: number;
  bonus: { front: number; town: number; suburb: number };
  holding: { n: number; built: number; building: number };
}

/** 選到的縣的資訊（買地前看行情用） */
export function prefInfo(pref: PrefId, day: number, lots: EstateLot[], rail: RailStationsByPref): PrefInfo {
  const index = landIndex(day, pref);
  return {
    pref,
    land: prefLand(pref),
    index,
    value: Math.round(prefLand(pref) * index * 100) / 100,
    stations: rail[pref] ?? 0,
    bonus: { front: railBonus({ district: "front", pref }, rail), town: railBonus({ district: "town", pref }, rail), suburb: 0 },
    holding: holdingsOf(lots)[pref] ?? { n: 0, built: 0, building: 0 },
  };
}
