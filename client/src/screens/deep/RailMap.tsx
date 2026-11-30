// 私鐵路線圖：共用日本地圖（GeoMapView）特寫近畿，畫出你蓋的路線——車站、軌道、施工中的虛線、跑動的列車、商場與契約。
// 點車站看這站的客流。規則見 shared/src/game/rail.ts；設計見 docs/venture-rail.md。
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { GeoMapView } from "../../ui/geomap/GeoMapView";
import type { GeoHit } from "../../ui/geomap/types";
import { mapLinks, mapPins, nodesOf, stationShares, viewOf } from "./RailMap.model";
import type { StageInput } from "./RailStage.sim";

const WEATHER = { clear: "clear", cloudy: "cloud", rain: "rain", storm: "rain" } as const;

export function RailMap({ input, eventSeq }: { input: StageInput; eventSeq?: number }) {
  const [sel, setSel] = useState<number | null>(null);
  const [size, setSize] = useState({ w: 730, h: 460 });
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: Math.max(200, el.clientWidth), h: Math.max(200, el.clientHeight) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const nodes = nodesOf(input);
  const pins = mapPins(input, nodes, { sel, eventSeq });
  const links = mapLinks(input, nodes);
  const v = viewOf(nodes, Math.round(size.w / 20) * 20, Math.round(size.h / 20) * 20);
  const view = useMemo(() => v, [v.lon, v.lat, v.zoom]);
  const stations = nodes.filter((n) => n.kind === "station");
  const shares = stationShares(input.riders, stations.length);
  const picked = sel === null ? null : nodes[sel];
  const pick = (hit: GeoHit): void => {
    if (hit.kind === "pin") {
      const m = /^node:(\d+)$/.exec(hit.id);
      setSel(m ? Number(m[1]) : null);
    }
  };
  return (
    <div class="stack">
      <div ref={box} style="height:min(56vh,460px);min-height:300px;position:relative">
        <GeoMapView
          groupBy="prefecture"
          pins={pins}
          links={links}
          view={view}
          selected={picked ? { kind: "pin", id: `node:${picked.index}` } : null}
          onPick={pick}
          minute={input.minute}
          weather={WEATHER[input.weather]}
          weatherIntensity={input.weather === "storm" ? 1 : 0.6}
          layers={{ prefLabels: true }}
          controls={{ japan: true, kinki: true }}
          ariaLabel="私鐵路線圖：車站、軌道與列車"
        />
      </div>
      {picked && picked.kind === "station" ? (
        <p class="small">
          <b>{picked.name}站</b>（{picked.pref}）・估計 {(shares[picked.rank ?? 0] ?? 0).toLocaleString("en-US")} 人/日。越靠後的站客人越少（每多一座約 ×0.88）。
        </p>
      ) : picked ? (
        <p class="small dim">{picked.name}：{picked.kind === "building" ? "車站施工中。" : picked.kind === "junction" ? "軌道經過，這裡沒有設站。" : ""}</p>
      ) : (
        <p class="small dim">青色＝營運中的區間與車站，黃色虛線＝施工中，灰色＝颱風停駛。小火車是你的編成，金星是自家商場（簽了導流契約會用虛線連到車站）。點車站看客流。</p>
      )}
    </div>
  );
}
