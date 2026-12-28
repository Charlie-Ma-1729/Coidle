// 樺太、沖繩、台灣、南洋的地區地圖：和日本地圖同一套元件，只是換掉陸地（島形取自 Natural Earth，簡化）。
import { useMemo } from "preact/hooks";
import { fitScale, invMercY, japanBounds, mercY, stationLonLat } from "@coidle/shared";
import type { SiteStation } from "../api";
import { GeoMapView } from "../ui/geomap/GeoMapView";
import type { GeoPin } from "../ui/geomap/types";
import { AREA_LAND } from "./areaLand";

export type AreaKey = "okinawa" | "karafuto" | "taiwan" | "nanyo";

/** 顯示範圍：西、南、東、北 */
const BOX: Record<AreaKey, [number, number, number, number]> = {
  karafuto: [141.2, 45.6, 145.2, 54.6],
  taiwan: [119.6, 21.6, 122.4, 25.5],
  okinawa: [122.7, 23.9, 129.0, 27.2],
  nanyo: [139, 11.6, 148, 28],
};

/** 把地區等比例（麥卡托）搬進日本地圖的範圍，沿用同一套視角與縮放 */
export function areaProjector(area: AreaKey): (lon: number, lat: number) => [number, number] {
  const [w, s, e, n] = BOX[area];
  const j = japanBounds();
  const k = Math.min((j.maxLon - j.minLon) / (e - w), (mercY(j.maxLat) - mercY(j.minLat)) / (mercY(n) - mercY(s))) * 0.94;
  const jx = (j.minLon + j.maxLon) / 2;
  const jy = (mercY(j.minLat) + mercY(j.maxLat)) / 2;
  const ax = (w + e) / 2;
  const ay = (mercY(s) + mercY(n)) / 2;
  return (lon, lat) => [jx + (lon - ax) * k, invMercY(jy + (mercY(lat) - ay) * k)];
}

/** 讓地區剛好放滿地圖框（以桌面框的長寬比估算） */
function areaView(area: AreaKey, at: (lon: number, lat: number) => [number, number]) {
  const [w, s, e, n] = BOX[area];
  const [minLon, minLat] = at(w, s);
  const [maxLon, maxLat] = at(e, n);
  const zoom = fitScale({ minLon, maxLon, minLat, maxLat }, 630, 400, 0.02) / fitScale(japanBounds(), 630, 400, 0.04);
  return { lon: (minLon + maxLon) / 2, lat: invMercY((mercY(minLat) + mercY(maxLat)) / 2), zoom };
}

export const areaOfStation = (s: { pref: string; id: string }): AreaKey | undefined => (s.pref === "okinawa" ? "okinawa" : s.pref === "karafuto" || s.pref === "taiwan" || s.pref === "nanyo" ? s.pref : ["chichijima", "hahajima", "iwoto"].includes(s.id) ? "nanyo" : undefined);

const TIER_COLOR: Record<string, number> = { xl: 0xff6fa5, l: 0xffc24a, m: 0x4ad0e0, s: 0x8fa3c0, xs: 0x6b7388 };
const TIER_SIZE: Record<string, number> = { xl: 1.5, l: 1.2, m: 1, s: 0.8, xs: 0.6 };

/** rows＝車站（選站用）；extra＝另外給的圖釘（名錄的商場，經緯度是實際值） */
export function AreaMap(props: { area: AreaKey; rows: SiteStation[]; extra?: GeoPin[]; focus?: string; onPick: (id: string) => void }) {
  const at = useMemo(() => areaProjector(props.area), [props.area]);
  const land = useMemo(() => AREA_LAND[props.area].map((ring) => ring.map(([lon, lat]) => at(lon, lat))), [props.area, at]);
  const pins: GeoPin[] = props.rows.flatMap((st) => {
    const p = stationLonLat(st.id);
    if (!p) return [];
    const [lon, lat] = at(p.lon, p.lat);
    const unbuilt = !!st.build && !st.built?.ready;
    return [{
      id: st.id,
      lon,
      lat,
      icon: "station" as const,
      color: TIER_COLOR[st.tier] ?? 0x8fa3c0,
      size: (TIER_SIZE[st.tier] ?? 1) * (props.focus === st.id ? 1.4 : 1),
      label: st.name,
      sub: unbuilt ? "未通車" : `${st.tierName}站・${st.used}/${st.capacity}`,
      dim: unbuilt || st.used >= st.capacity,
      priority: st.tier === "l" || st.tier === "xl" ? 2 : st.tier === "m" ? 1 : 0,
      labelAlways: props.focus === st.id,
    }];
  });
  for (const p of props.extra ?? []) {
    const [lon, lat] = at(p.lon, p.lat);
    pins.push({ ...p, lon, lat });
  }
  return (
    <div class="area-map" style="height:min(52vh,420px);min-height:280px;position:relative">
      <GeoMapView
        key={props.area}
        land={land}
        pins={pins}
        view={areaView(props.area, at)}
        controls={{ japan: false, kinki: false, more: false }}
        onPick={(hit) => hit.kind === "pin" && props.onPick(hit.id)}
        ariaLabel="地區地圖：圖釘是車站"
      />
    </div>
  );
}
