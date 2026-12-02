// 私鐵路網圖：共用日本地圖（GeoMapView）特寫近畿。
// 還沒取得路線 → 「選線」：12 條預設路線全部畫出來（空線／別家集團／合資／上市私鐵），點一條看誰在經營，空線可以付許可費取得。
// 取得之後 → 「單線」：只放大自己這條線，點節點直接蓋（延伸軌道、設站），別條線淡淡當背景。
// 規則見 shared/src/game/railLines.ts；設計見 docs/venture-rail.md。
import { RAIL, RAIL_LINES, RAIL_LINE_BY_ID, RAIL_REGIONS, homeRailRegion, type RailLineId, type RailRegionId } from "@coidle/shared";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { GeoMapView } from "../../ui/geomap/GeoMapView";
import type { GeoHit } from "../../ui/geomap/types";
import { Btn } from "../../components/ui";
import { money } from "../../format";
import { state } from "../../store";
import { actionOf, allView, type PickRegion, backgroundLinks, lineView, mapLinks, mapPins, nodesOf, ownerText, pickLinks, pickPins, stationShares, type MapInput } from "./RailMap.model";

const NODE_COST_TRACKS = 6_000_000;
const NODE_COST_STATIONS = 3_000_000;
const WEATHER = { clear: "clear", cloudy: "cloud", rain: "rain", storm: "rain" } as const;

export interface RailMapProps {
  input: MapInput;
  eventSeq?: number;
  /** 蓋東西：asset＋參數；ok 是成功訊息 */
  build: (asset: "tracks" | "stations", args: { node?: string }, ok: string) => void;
  /** 這類工程現在被擋的原因（同時施工滿了、到上限）；null＝可以 */
  lock: (asset: "tracks" | "stations") => string | null;
  /** 取得路線的營業許可 */
  claim: (line: RailLineId) => void;
  claiming?: boolean;
}

export function RailMap({ input: m, eventSeq, build, lock, claim, claiming }: RailMapProps) {
  const [sel, setSel] = useState<string | null>(null);
  const [pickedLine, setPickedLine] = useState<RailLineId | null>(null);
  const [region, setRegion] = useState<PickRegion>(homeRailRegion(state.value?.site));
  const [size, setSize] = useState({ w: 730, h: 460 });
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: Math.max(200, el.clientWidth), h: Math.max(200, el.clientHeight) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const w = Math.round(size.w / 20) * 20;
  const h = Math.round(size.h / 20) * 20;
  const own = m.net.line;
  const nodes = nodesOf(m.net, m.queue);
  const picking = !own;

  const view = useMemo(() => (own ? lineView(RAIL_LINE_BY_ID[own]!, w, h) : allView(region, w, h)), [own, region, w, h]);
  const pins = picking ? pickPins(m.lines, pickedLine, region) : mapPins(m, nodes, { sel, eventSeq });
  const links = picking ? pickLinks(m.lines, pickedLine, region, m.stage.suspended) : [...backgroundLinks(m.lines, own), ...mapLinks(m, nodes)];

  const lineTip = (hit: GeoHit): string | null => {
    if (hit.kind !== "pin" && hit.kind !== "link") return null;
    const x = /^line:([a-z_]+)[:.]/.exec(hit.id);
    const d = x ? RAIL_LINE_BY_ID[x[1]!] : undefined;
    return d ? `${d.name}・${ownerText(m.lines.find((l) => l.id === d.id), d)}` : null;
  };
  const pick = (hit: GeoHit): void => {
    if (hit.kind !== "pin" && hit.kind !== "link") return;
    if (picking) {
      const x = /^line:([a-z_]+)[:.]/.exec(hit.id);
      setPickedLine(x ? x[1]! : null);
    } else if (hit.kind === "pin") {
      const x = /^node:(.+)$/.exec(hit.id);
      setSel(x ? x[1]! : null);
    }
  };

  const mapEl = (
    <div ref={box} style="height:min(56vh,460px);min-height:300px;position:relative">
      <GeoMapView
        groupBy="prefecture"
        pins={pins}
        links={links}
        view={view}
        selected={picking ? (pickedLine ? { kind: "pin", id: `line:${pickedLine}:0` } : null) : sel ? { kind: "pin", id: `node:${sel}` } : null}
        onPick={pick}
        tooltip={picking ? lineTip : undefined}
        minute={m.stage.minute}
        weather={WEATHER[m.stage.weather]}
        weatherIntensity={m.stage.weather === "storm" ? 1 : 0.6}
        layers={{ prefLabels: true }}
        controls={{ japan: true, kinki: true }}
        ariaLabel={picking ? "私鐵路線一覽：各路線的經營者" : "私鐵路網圖：車站、軌道與列車"}
      />
    </div>
  );

  if (picking) {
    const def = pickedLine ? RAIL_LINE_BY_ID[pickedLine] : undefined;
    const lv = pickedLine ? m.lines.find((l) => l.id === pickedLine) : undefined;
    const free = !!def && !def.listed && !lv?.owner;
    const freeIn = (r: PickRegion): number => RAIL_LINES.filter((l) => (r === "all" || l.region === r) && !l.listed && !m.lines.find((x) => x.id === l.id)?.owner).length;
    return (
      <div class="stack">
        <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
          <Btn small kind={region === "all" ? "primary" : "ghost"} onClick={() => { setRegion("all"); setPickedLine(null); }}>
            全日本（空線 {freeIn("all")}）
          </Btn>
          {RAIL_REGIONS.map((r) => (
            <Btn key={r.id} small kind={region === r.id ? "primary" : "ghost"} onClick={() => { setRegion(r.id); setPickedLine(null); }}>
              {r.name}（空線 {freeIn(r.id)}）
            </Btn>
          ))}
        </div>
        {mapEl}
        {region !== "all" && (
          <div class="row" style={{ gap: 6, flexWrap: "wrap", maxHeight: 150, overflowY: "auto" }} aria-label="這個區域的路線清單">
            {RAIL_LINES.filter((l) => l.region === region).map((l) => {
              const o = m.lines.find((x) => x.id === l.id)?.owner;
              return (
                <Btn key={l.id} small kind={pickedLine === l.id ? "primary" : "ghost"} onClick={() => setPickedLine(l.id)}>
                  {l.name}
                  {l.listed ? "（上市）" : o ? (o.mine ? "（我）" : "（他社）") : ""}
                </Btn>
              );
            })}
          </div>
        )}
        {def ? (
          <div class="stack">
            <p class="small">
              <b>{def.name}</b>（{RAIL_REGIONS.find((r) => r.id === def.region)!.name}・{def.nodes[0]!.name}→{def.nodes[def.nodes.length - 1]!.name}，{def.nodes.length - 1} 段區間）・{def.blurb}
              <br />
              經營：<b>{ownerText(lv, def)}</b>　需求 ×{def.demand.toFixed(2)}　營業許可費 {money(def.license)}
            </p>
            {free ? (
              <Btn small kind="primary" disabled={!!claiming} onClick={() => claim(def.id)}>
                取得{def.name}的營業許可 {money(def.license)}（事業現金支付）
              </Btn>
            ) : (
              <p class="small dim">{def.listed ? "這條線屬於上市私鐵，玩家不能取得。" : "這條線已經有人經營了；每條線同時只有一家集團（或一組合資）能營運。"}</p>
            )}
          </div>
        ) : (
          <p class="small dim">
            全國共 {RAIL_LINES.length} 條預設路線（涵蓋北海道到沖繩，分 {RAIL_REGIONS.length} 個區域，上面切換），每條只能由一家集團（或一組合資）營運。青藍＝空線、橘＝別家集團、紫＝上市私鐵（北嶺／湊）、青綠＝你的。點一條線看詳情，空線可以付許可費取得；取得後只能在這條線上蓋區間與車站。
          </p>
        )}
      </div>
    );
  }

  const shares = stationShares(m.stage.riders, m.net.stations.length);
  const picked = sel ? nodes.find((n) => n.id === sel) : undefined;
  const act = actionOf(picked);
  const lockMsg = act?.kind === "extend" ? lock("tracks") : act?.kind === "station" ? lock("stations") : null;
  const def = RAIL_LINE_BY_ID[own!]!;
  return (
    <div class="stack">
      {mapEl}
      {picked ? (
        <div class="stack">
          <p class="small">
            <b>{picked.name}</b>（{picked.pref}・{def.name}）
            {picked.kind === "station" && <> ・營運中，估計 {(shares[picked.rank ?? 0] ?? 0).toLocaleString("en-US")} 人/日。越靠後的站客人越少（每多一座約 ×0.88）。</>}
            {picked.kind === "building" && <> ・車站施工中。</>}
            {picked.kind === "junction" && <> ・軌道到得了這裡，還沒設站。</>}
            {picked.kind === "candidate" && <> ・{def.name}的下一個節點。</>}
          </p>
          {act?.kind === "extend" && (
            <Btn small kind="primary" disabled={!!lockMsg} onClick={() => build("tracks", {}, `已發包${def.name}的區間`)}>
              {lockMsg ?? `延伸${def.name}到這裡 ${money(NODE_COST_TRACKS)}（工期 ${RAIL.buildDays.tracks} 天）`}
            </Btn>
          )}
          {act?.kind === "station" && (
            <Btn small kind="primary" disabled={!!lockMsg} onClick={() => build("stations", { node: picked.id }, `已發包${picked.name}站`)}>
              {lockMsg ?? `在${picked.name}設站 ${money(NODE_COST_STATIONS)}（工期 ${RAIL.buildDays.stations} 天）`}
            </Btn>
          )}
        </div>
      ) : (
        <p class="small dim">
          你經營的是{def.name}（需求 ×{def.demand.toFixed(2)}）。青色＝營運中的區間與車站，黃色虛線＝施工中；其他路線淡淡畫在背景，標了經營者。
          點節點可以直接蓋：淡黃圓點＝可以延伸軌道，灰點＝軌道到得了、可以設站，車站可以看客流。
        </p>
      )}
    </div>
  );
}
