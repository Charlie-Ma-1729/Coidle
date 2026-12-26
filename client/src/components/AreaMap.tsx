// 樺太、沖繩、台灣、南洋的地區地圖：島形（Natural Earth 簡化）＋車站圖釘。日本本土用 GeoMapView。
import type { SiteStation } from "../api";
import { stationLonLat } from "@coidle/shared";
import { AREA_LAND } from "./areaLand";

export type AreaKey = "okinawa" | "karafuto" | "taiwan" | "nanyo";

/** 顯示範圍：西、南、東、北 */
const BOX: Record<AreaKey, [number, number, number, number]> = {
  karafuto: [141.2, 45.6, 145.2, 54.6],
  taiwan: [117.8, 21.6, 122.6, 25.6],
  okinawa: [123.6, 23.9, 129.0, 27.2],
  nanyo: [132, 3, 173, 29],
};

export const areaOfStation = (s: { pref: string; id: string }): AreaKey | undefined => (s.pref === "okinawa" ? "okinawa" : s.pref === "karafuto" || s.pref === "taiwan" || s.pref === "nanyo" ? s.pref : s.id === "chichijima" ? "nanyo" : undefined);

export function AreaMap(props: { area: AreaKey; rows: SiteStation[]; focus?: string; onPick: (id: string) => void }) {
  const [w, s, e, n] = BOX[props.area];
  const H = 420;
  const k = Math.cos((((s + n) / 2) * Math.PI) / 180);
  const W = Math.max(260, Math.min(640, Math.round((H * (e - w) * k) / (n - s))));
  const x = (lon: number) => ((lon - w) / (e - w)) * W;
  const y = (lat: number) => ((n - lat) / (n - s)) * H;
  // 擠在一起的站名（市區捷運）只標選中的與大站
  const placed: [number, number][] = [];
  return (
    <svg class="area-map" viewBox={`0 0 ${W} ${H}`} role="group" aria-label="地區地圖：圖釘是車站">
      {AREA_LAND[props.area].map((ring, i) => (
        <polygon key={i} points={ring.map(([lon, lat]) => `${x(lon)},${y(lat)}`).join(" ")} class="area-land" />
      ))}
      {props.rows.map((st) => {
        const at = stationLonLat(st.id);
        if (!at) return null;
        const px = x(at.lon);
        const py = y(at.lat);
        const on = props.focus === st.id;
        const label = on || !placed.some(([a, b]) => Math.abs(a - px) < 44 && Math.abs(b - py) < 13);
        if (label) placed.push([px, py]);
        const unbuilt = st.build && !st.built?.ready;
        return (
          <g key={st.id} class={`area-pin tier-${st.tier} ${on ? "on" : ""} ${unbuilt ? "unbuilt" : ""}`} onClick={() => props.onPick(st.id)} role="button" aria-label={`${st.name}站`}>
            <circle cx={px} cy={py} r={on ? 8 : st.tier === "l" ? 7 : st.tier === "m" ? 5.5 : 4} />
            {label && (
              <text x={px + 9} y={py + 4}>
                {st.name}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
