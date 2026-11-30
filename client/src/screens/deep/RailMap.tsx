// 私鐵路網圖：共用日本地圖（GeoMapView）特寫近畿，畫出你蓋的三條路線——車站、軌道、施工中的虛線、跑動的列車、商場與契約。
// 點節點可以直接在地圖上蓋：灰黃的「延伸候補」→ 延伸軌道；沒有車站的節點 → 設站；車站 → 看客流。
// 規則見 shared/src/game/rail.ts、railNet.ts；設計見 docs/venture-rail.md。
import { RAIL, RAIL_ROUTES, type RailRouteId } from "@coidle/shared";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { GeoMapView } from "../../ui/geomap/GeoMapView";
import type { GeoHit } from "../../ui/geomap/types";
import { Btn } from "../../components/ui";
import { money } from "../../format";
import { actionOf, mapLinks, mapPins, nodesOf, routeNameOf, stationShares, viewOf, type MapInput } from "./RailMap.model";

const NODE_COST_TRACKS = 6_000_000;
const NODE_COST_STATIONS = 3_000_000;
const WEATHER = { clear: "clear", cloudy: "cloud", rain: "rain", storm: "rain" } as const;

export interface RailMapProps {
  input: MapInput;
  eventSeq?: number;
  /** 蓋東西：asset＋參數；ok 是成功訊息 */
  build: (asset: "tracks" | "stations", args: { route?: RailRouteId; node?: string }, ok: string) => void;
  /** 這類工程現在被擋的原因（同時施工滿了、到上限）；null＝可以 */
  lock: (asset: "tracks" | "stations") => string | null;
}

export function RailMap({ input: m, eventSeq, build, lock }: RailMapProps) {
  const [sel, setSel] = useState<string | null>(null);
  const [size, setSize] = useState({ w: 730, h: 460 });
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: Math.max(200, el.clientWidth), h: Math.max(200, el.clientHeight) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const nodes = nodesOf(m.net, m.queue);
  const pins = mapPins(m, nodes, { sel, eventSeq });
  const links = mapLinks(m, nodes);
  const v = viewOf(nodes, Math.round(size.w / 20) * 20, Math.round(size.h / 20) * 20);
  const view = useMemo(() => v, [v.lon, v.lat, v.zoom]);
  const shares = stationShares(m.stage.riders, m.net.stations.length);
  const picked = sel ? nodes.find((n) => n.id === sel) : undefined;
  const act = actionOf(picked);
  const pick = (hit: GeoHit): void => {
    if (hit.kind === "pin") {
      const x = /^node:(.+)$/.exec(hit.id);
      setSel(x ? x[1]! : null);
    }
  };
  const lockMsg = act?.kind === "extend" ? lock("tracks") : act?.kind === "station" ? lock("stations") : null;
  return (
    <div class="stack">
      <div ref={box} style="height:min(56vh,460px);min-height:300px;position:relative">
        <GeoMapView
          groupBy="prefecture"
          pins={pins}
          links={links}
          view={view}
          selected={picked ? { kind: "pin", id: `node:${picked.id}` } : null}
          onPick={pick}
          minute={m.stage.minute}
          weather={WEATHER[m.stage.weather]}
          weatherIntensity={m.stage.weather === "storm" ? 1 : 0.6}
          layers={{ prefLabels: true }}
          controls={{ japan: true, kinki: true }}
          ariaLabel="私鐵路網圖：車站、軌道與列車"
        />
      </div>
      {picked ? (
        <div class="stack">
          <p class="small">
            <b>{picked.name}</b>（{picked.pref}・{routeNameOf(picked.id)}）
            {picked.kind === "station" && <> ・營運中，估計 {(shares[picked.rank ?? 0] ?? 0).toLocaleString("en-US")} 人/日。越靠後的站客人越少（每多一座約 ×0.88）。</>}
            {picked.kind === "building" && <> ・車站施工中。</>}
            {picked.kind === "junction" && <> ・軌道到得了這裡，還沒設站。</>}
            {picked.kind === "candidate" && <> ・{RAIL_ROUTES[picked.extend!].name}的下一個節點。</>}
          </p>
          {act?.kind === "extend" && (
            <Btn small kind="primary" disabled={!!lockMsg} onClick={() => build("tracks", { route: act.route }, `已發包${RAIL_ROUTES[act.route].name}的區間`)}>
              {lockMsg ?? `延伸${RAIL_ROUTES[act.route].name}到這裡 ${money(NODE_COST_TRACKS)}（工期 ${RAIL.buildDays.tracks} 天）`}
            </Btn>
          )}
          {act?.kind === "station" && (
            <Btn small kind="primary" disabled={!!lockMsg} onClick={() => build("stations", { node: picked!.id }, `已發包${picked!.name}站`)}>
              {lockMsg ?? `在${picked.name}設站 ${money(NODE_COST_STATIONS)}（工期 ${RAIL.buildDays.stations} 天）`}
            </Btn>
          )}
        </div>
      ) : (
        <p class="small dim">
          青色＝營運中的區間與車站，黃色虛線＝施工中，灰色＝颱風停駛；小火車是你的編成，金星是自家商場（簽了導流契約會用虛線連到車站）。
          點節點可以直接蓋：淡黃圓點＝可以延伸軌道，灰點＝軌道到得了、可以設站，車站可以看客流。
        </p>
      )}
    </div>
  );
}
