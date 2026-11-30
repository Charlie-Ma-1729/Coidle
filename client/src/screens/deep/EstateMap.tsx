// 不動產地圖：共用日本地圖（GeoMapView，groupBy=prefecture）。底色＝各縣現在的地價水準；金／橘／灰的房子＝持有地；
// 青色車站與列車＝同集團私鐵的營運線（站前地租金加成）。點一個縣（或自己的圖釘）選為買地的縣，下方卡片看行情與加成。
// 規則見 shared/src/game/estate.ts；設計見 docs/venture-estate.md。
import { ESTATE, GEO_PREF_BY_ID, prefName, type EstateLot, type EstateDistrict, type PrefId, type RailStationsByPref } from "@coidle/shared";
import { useMemo } from "preact/hooks";
import { GeoMapView } from "../../ui/geomap/GeoMapView";
import type { GeoColorStop, GeoHit } from "../../ui/geomap/types";
import { LAND_DOMAIN, landValues, lotPins, prefInfo, railLayer } from "./EstateMap.model";
import type { GState } from "@coidle/shared";

const WEATHER = { clear: "clear", cloudy: "cloud", rain: "rain", storm: "rain" } as const;
/** 地價色階：深藍（便宜）→ 青 → 金 → 橘紅（貴），在深色底圖上看得清楚 */
const LAND_SCALE: GeoColorStop[] = [
  { t: 0, color: 0x2b4f7a },
  { t: 0.4, color: 0x3f9aa8 },
  { t: 0.7, color: 0xd9b44a },
  { t: 1, color: 0xf0643c },
];
const DISTRICTS = Object.keys(ESTATE.districts) as EstateDistrict[];

export interface EstateMapProps {
  day: number;
  minute: number;
  weather: keyof typeof WEATHER;
  lots: EstateLot[];
  ventures: Record<string, GState | undefined> | undefined;
  rail: RailStationsByPref;
  /** 目前選的縣（買地的縣） */
  pref: PrefId;
  onPref: (p: PrefId) => void;
}

export function EstateMap({ day, minute, weather, lots, ventures, rail, pref, onPref }: EstateMapProps) {
  const choro = useMemo(() => landValues(day), [day]);
  const layer = useMemo(() => railLayer(ventures), [ventures]);
  const pins = [...lotPins(lots, pref), ...layer.pins];
  const info = prefInfo(pref, day, lots, rail);

  const pick = (hit: GeoHit): void => {
    if (hit.kind === "region") onPref(hit.id as PrefId);
    else if (hit.kind === "pin" && hit.id.startsWith("lot:")) onPref(hit.id.slice(4) as PrefId);
  };
  const tip = (hit: GeoHit): string | null => {
    if (hit.kind === "region") {
      const p = hit.id as PrefId;
      return `${prefName(p)}・地價水準 ×${choro[p]?.toFixed(2)}${(rail[p] ?? 0) > 0 ? `・私鐵 ${rail[p]} 站` : ""}`;
    }
    return null;
  };
  return (
    <div class="stack">
      <div style="height:min(52vh,440px);min-height:280px;position:relative">
        <GeoMapView
          groupBy="prefecture"
          choropleth={{ values: choro, scale: LAND_SCALE, domain: LAND_DOMAIN, legend: { title: "地價水準", lo: "×0.5", hi: "×2.2" }, format: (v) => v.toFixed(2) }}
          regions={{ [pref]: { outline: 0xffffff } }}
          pins={pins}
          links={layer.links}
          view="japan"
          selected={{ kind: "region", group: "prefecture", id: pref, pref }}
          onPick={pick}
          tooltip={tip}
          minute={minute}
          weather={WEATHER[weather]}
          layers={{ prefLabels: true }}
          controls={{ japan: true, kinki: true }}
          ariaLabel="不動產地圖：各縣地價、持有地與私鐵車站"
        />
      </div>
      <p class="small">
        <b>{prefName(pref)}</b>（{GEO_PREF_BY_ID[pref].ja}）・地價水準 ×{info.land.toFixed(2)}，現在景氣指數 {info.index.toFixed(2)}（今日行情 ×{info.value.toFixed(2)}）
        {info.holding.n > 0 && <>・已持有 {info.holding.n} 塊（完工 {info.holding.built}、施工 {info.holding.building}）</>}
        <br />
        {info.stations > 0 ? (
          <>
            同集團私鐵在這縣有 <b>{info.stations}</b> 座車站：{DISTRICTS.filter((d) => info.bonus[d] > 0).map((d) => `${ESTATE.districts[d].name}租金 +${Math.round(info.bonus[d] * 100)}%`).join("、")}。
          </>
        ) : (
          <span class="dim">同集團的私鐵在這縣沒有車站；有的話駅前租金 +2%／站、住宅街 +1%／站。</span>
        )}
      </p>
    </div>
  );
}
