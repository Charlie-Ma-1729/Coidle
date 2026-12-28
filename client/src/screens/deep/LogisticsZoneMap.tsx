// 物流的分區管理地圖：全日本主視角（共用 GeoMapView），八大地方當分區，起步在總部所在地方。
// choropleth＝各地方的貨量／成交率／缺車；圖釘＝營業所、倉庫、港口、機場貨站；連線＝幹線，上面有貨車跑；
// 點分區看營業所、車隊與貨量，並在這裡開／關營業所、設營運重心、調派優先度、申請許可（動作走 ventureAct）。
import { ordersOf } from "@coidle/shared";
import { useState } from "preact/hooks";
import { PERMITS, ROUTES, ROUTE_BY_ID, VEHICLES, ZONES, ZONE_BY_ID, zoneOfRoute, zonePinName, type ZoneDef } from "../../../../shared/src/game/deep/logisticsData";
import { fleetCount, routeUnlocked, whCount } from "../../../../shared/src/game/deep/logisticsSim";
import type { LogisticsExt } from "../../../../shared/src/game/deep/logisticsTypes";
import { GRADE_CAP, GRADE_REQ, GRADE_SHARE, REVIEW_DAYS, fleetAt, nextGrade, qualOf, transferQuote, zoneFleetTotal } from "../../../../shared/src/game/deep/logisticsQual";
import type { GState } from "@coidle/shared";
import { Btn, Chip } from "../../components/ui";
import { money } from "../../format";
import { GeoMapView } from "../../ui/geomap/GeoMapView";
import type { GeoChoropleth, GeoHit, GeoLink, GeoPin, GeoRegionStyle, GeoWeatherKind } from "../../ui/geomap/types";

type Mode = "load" | "ratio" | "short";
const MODES: [Mode, string][] = [["load", "貨量"], ["ratio", "成交率"], ["short", "缺車"]];

export interface ZoneStat {
  demand: number;
  placed: number;
  rev: number;
}

/** 各地方今日的需求、成交與營收（幹線不屬於任何地方，歸總部所在地方） */
export function zoneStats(st: LogisticsExt): Record<string, ZoneStat> {
  const out: Record<string, ZoneStat> = {};
  for (const z of ZONES) out[z.id] = { demand: 0, placed: 0, rev: 0 };
  for (const [id, r] of Object.entries(st.today?.routes ?? {})) {
    const def = ROUTE_BY_ID[id];
    if (!def) continue;
    const zid = zoneOfRoute(def) ?? (st.hq ?? "kinki");
    const z = out[zid]!;
    z.demand += r.d;
    z.placed += r.p;
    z.rev += r.r;
  }
  return out;
}

/** 幹線在地圖上的起訖（地方的營業所圖釘） */
const LINKS: { route: string; from: string; to: string; mover?: "truck" | "ship"; curve?: number }[] = [
  { route: "r_nagoya", from: "kinki", to: "chubu" },
  { route: "r_osaka", from: "kinki", to: "kanto" },
  { route: "r_night", from: "kinki", to: "kanto", curve: 0.35 },
  { route: "r_sendai", from: "kanto", to: "tohoku" },
  { route: "r_hiroshima", from: "kinki", to: "kyushu" },
  { route: "r_hokkaido", from: "tohoku", to: "hokkaido", mover: "ship" },
];

const weatherOf = (kind: string, temp: number): GeoWeatherKind => (kind === "rain" || kind === "storm" ? (temp <= 2 ? "snow" : "rain") : kind === "cloudy" ? "cloud" : "clear");

export function LogisticsZoneMap(props: {
  v: GState;
  st: LogisticsExt;
  level: number;
  minute: number;
  weather: string;
  temp: number;
  day: number;
  frameworkEvent?: string;
  act: (action: string, args: Record<string, unknown>, ok: string) => void;
}) {
  const { v, st, level, act } = props;
  const [mode, setMode] = useState<Mode>("load");
  const [picked, setPicked] = useState<string | null>(null);
  const stats = zoneStats(st);
  const hasBase = (id: string) => st.bases.includes(id);
  const maxPlaced = Math.max(1, ...Object.values(stats).map((x) => x.placed));
  const maxDemand = Math.max(1, ...Object.values(stats).map((x) => x.demand));

  const values: Record<string, number> = {};
  const regions: Record<string, GeoRegionStyle> = {};
  for (const z of ZONES) {
    const x = stats[z.id]!;
    if (!hasBase(z.id)) {
      regions[z.id] = { dim: true, sub: z.permit === 0 ? "尚無路線" : z.permit > st.permit ? `需 P${z.permit}` : "可開營業所" };
      continue;
    }
    values[z.id] = mode === "load" ? x.placed / maxPlaced : mode === "ratio" ? (x.demand > 0 ? x.placed / x.demand : 0) : (x.demand - x.placed) / maxDemand;
    regions[z.id] = { sub: `${Math.round(x.placed)}／${Math.round(x.demand)} 趟`, outline: st.region === z.id ? 0xffc857 : undefined };
  }
  const choropleth: GeoChoropleth = {
    values,
    scale: mode === "ratio" ? "occupancy" : "heat",
    domain: [0, 1],
    legend: mode === "load" ? { title: "今日貨量", lo: "少", hi: "多" } : mode === "ratio" ? { title: "成交率", lo: "漏單", hi: "接滿" } : { title: "缺車（沒接到的單）", lo: "夠", hi: "缺" },
  };

  const eventKey = st.ev ? `${st.ev.id}${st.ev.deadline}` : props.frameworkEvent ? `${props.frameworkEvent}${props.day}` : undefined;
  const bad = st.ev?.id === "snow_closure" || props.frameworkEvent === "typhoon";
  const pins: GeoPin[] = ZONES.filter((z) => z.permit > 0 || z.id === (st.hq ?? "kinki")).map((z) => {
    const x = stats[z.id]!;
    const isBase = hasBase(z.id);
    return {
      id: `zone:${z.id}`,
      lon: z.hub.lon,
      lat: z.hub.lat,
      icon: "warehouse" as const,
      color: st.region === z.id ? 0xffc857 : isBase ? 0x59d6a0 : 0x8a93a8,
      label: zonePinName(z, st.hq),
      sub: isBase ? `${Math.round(x.placed)} 趟／日` : undefined,
      size: z.id === (st.hq ?? "kinki") ? 1.4 : 1.1,
      ring: isBase ? Math.min(1, x.demand > 0 ? x.placed / x.demand : 0) : undefined,
      dim: !isBase,
      priority: st.region === z.id ? 60 : 30,
      alert: bad && z.id === (st.hq ?? "kinki") ? ("danger" as const) : undefined,
      pulse: z.id === (st.hq ?? "kinki") ? eventKey : undefined,
      labelAlways: z.id === (st.hq ?? "kinki") || st.region === z.id,
    };
  });
  // 倉庫（有倉庫才畫）、港口、機場貨站（裝飾與據點）
  const whN = whCount(v, st, "wh_dry") + whCount(v, st, "cold") + (st.wh.wh_frozen ?? 0);
  if (whN > 0) pins.push({ id: "wh", lon: 135.35, lat: 34.95, icon: "box", color: 0x7fd4f5, label: "倉庫", sub: `${whN} 座・稼動 ${Math.round((v.last?.m.palletUtil ?? 0.6) * 100)}%`, ring: v.last?.m.palletUtil ?? 0.6, priority: 20 });
  pins.push({ id: "port-kobe", lon: 135.2, lat: 34.65, icon: "port", color: 0x6fa8ff, label: "神戶港", priority: 12, dim: st.permit < 6 });
  if (hasBase("kanto")) pins.push({ id: "port-yokohama", lon: 139.65, lat: 35.45, icon: "port", color: 0x6fa8ff, label: "橫濱港", priority: 12, dim: st.permit < 6 });
  pins.push({ id: "air-kix", lon: 135.25, lat: 34.43, icon: "plane", color: 0xd7dcf0, label: "關西空港貨站", priority: 10, dim: st.permit < 6 });
  if (hasBase("kanto")) pins.push({ id: "air-nrt", lon: 140.39, lat: 35.77, icon: "plane", color: 0xd7dcf0, label: "成田貨站", priority: 10, dim: st.permit < 6 });

  const pinIds = new Set(pins.map((p) => p.id));
  const links: GeoLink[] = LINKS.filter((l) => pinIds.has(`zone:${l.from}`) && pinIds.has(`zone:${l.to}`)).map((l) => {
    const cfg = st.routes[l.route];
    const open = !!cfg?.open && hasBase(l.to);
    const r = st.today?.routes[l.route];
    const snow = ROUTE_BY_ID[l.route]?.risks.includes("snow") && bad;
    return {
      id: l.route,
      from: `zone:${l.from}`,
      to: `zone:${l.to}`,
      flow: open ? Math.min(1, 0.2 + (r?.p ?? 0) / 6) : 0.1,
      mover: l.mover ?? "truck",
      state: !open ? ("idle" as const) : snow ? ("warn" as const) : ("ok" as const),
      dashed: !open,
      both: true,
      curve: l.curve,
      label: open ? ROUTE_BY_ID[l.route]?.name.replace(/（.*?）/g, "") : undefined,
      priority: open ? 20 : 5,
    };
  });

  const onPick = (hit: GeoHit) => {
    if (hit.kind === "pin" && hit.id.startsWith("zone:")) setPicked(hit.id.slice(5));
    else if (hit.kind === "region") setPicked(hit.id);
  };
  const zone = picked ? ZONE_BY_ID[picked] : undefined;
  const nextPermit = PERMITS.find((p) => p.to === st.permit + 1);
  const pend = st.permitUntil ? PERMITS.find((p) => p.to === st.permitUntil!.to) : undefined;

  return (
    <div class="stack">
      <div class="row" style="flex-wrap:wrap;gap:4px;align-items:center">
        {MODES.map(([k, label]) => <Btn key={k} small kind={mode === k ? "primary" : "ghost"} onClick={() => setMode(k)}>{label}</Btn>)}
        <span class="small dim" style="margin-left:auto">許可 P{st.permit}・營業所 {st.bases.length} 處</span>
        {pend && <Chip tone="amber">P{pend.to} 申請中（第 {st.permitUntil!.at} 天）</Chip>}
        {!pend && nextPermit && (
          <Btn small disabled={level < nextPermit.minLevel} title={`Lv.${nextPermit.minLevel}、信用 ${nextPermit.minRep}、累計 ${nextPermit.minTrips} 趟`} onClick={() => act("permit", { to: nextPermit.to }, `已申請 P${nextPermit.to}`)}>
            申請 P{nextPermit.to}（{money(nextPermit.fee)}、{nextPermit.days} 天）
          </Btn>
        )}
      </div>
      <div style="height:min(78vh,620px);min-height:380px;border-radius:10px;overflow:hidden">
        <GeoMapView
          groupBy="region"
          choropleth={choropleth}
          regions={regions}
          pins={pins}
          links={links}
          view="japan"
          selected={picked ? { kind: "pin", id: `zone:${picked}` } : null}
          onPick={onPick}
          minute={props.minute}
          weather={weatherOf(props.weather, props.temp)}
        />
      </div>
      {zone ? <ZonePanel zone={zone} v={v} st={st} stat={stats[zone.id]!} level={level} act={act} onClose={() => setPicked(null)} /> : <p class="small dim">點地圖上的地方或營業所圖釘，看那一區的營業所、車隊與貨量，並開營業所、設營運重心、調派優先度。</p>}
    </div>
  );
}

function ZonePanel(props: { zone: ZoneDef; v: GState; st: LogisticsExt; stat: ZoneStat; level: number; act: (a: string, args: Record<string, unknown>, ok: string) => void; onClose: () => void }) {
  const { zone: z, st, stat, act } = props;
  const isBase = st.bases.includes(z.id);
  const routes = ROUTES.filter((r) => zoneOfRoute(r) === z.id);
  const pri = st.zonePri?.[z.id] ?? 1;
  const fleet = VEHICLES.map((d) => ({ d, n: fleetCount(props.v, st, d.id) })).filter((x) => x.n > 0);
  const q = isBase ? qualOf(st, z.id) : undefined;
  const nx = q ? nextGrade(q.grade) : undefined;
  const need = nx ? GRADE_REQ[nx] : undefined;
  const stationed = !!st.home;
  const here = VEHICLES.map((d) => ({ d, n: fleetAt(props.v, st, z.id, d.id) })).filter((x) => x.n > 0);
  const [mv, setMv] = useState<{ id: string; to: string; n: number }>({ id: "", to: "", n: 1 });
  const others = st.bases.filter((b) => b !== z.id);
  const mvId = here.some((x) => x.d.id === mv.id) ? mv.id : here[0]?.d.id ?? "";
  const mvTo = others.includes(mv.to) ? mv.to : others[0] ?? "";
  const mvMax = here.find((x) => x.d.id === mvId)?.n ?? 0;
  const mvN = Math.max(1, Math.min(mv.n, mvMax));
  const quote = mvId && mvTo ? transferQuote(z.id, mvTo, mvId, mvN) : undefined;
  const moving = (st.moving ?? []).filter((m) => m.to === z.id);
  return (
    <div class="card" style="padding:10px">
      <div class="row" style="align-items:center">
        <b style="flex:1">📍 {z.name}　{isBase ? (st.region === z.id ? "（營運重心）" : "（有營業所）") : "（沒有營業所）"}</b>
        {q && <Chip tone={q.grade === "A" || q.grade === "B" ? "green" : undefined}>入札資格 {q.grade} 級</Chip>}
        <Btn small onClick={props.onClose}>關閉</Btn>
      </div>
      <p class="small dim">今日：需求 {stat.demand.toFixed(1)} 趟、成交 {stat.placed.toFixed(1)} 趟、營收 {money(stat.rev)}。距離係數 ×{z.dist}。{z.id === (st.hq ?? "kinki") ? "總部所在，起步免開辦費；全國車隊共用，下方的優先度決定缺車時先派去哪裡。" : ""}</p>
      {!isBase && (
        <div class="stack">
          {z.permit === 0 ? <p class="small dim">這個地方目前沒有可跑的路線。</p> : z.permit > st.permit ? <p class="small">要先取得許可 P{z.permit} 才能在這裡設營業所（現在 P{st.permit}）。到上方申請。</p> : (
            ordersOf(props.v).some((o) => o.slot === `base:${z.id}`) ? <p class="small">🚧 營業所施工中（到貨後可開始接單）。</p> : (
              <Btn kind="primary" small onClick={() => act("base", { region: z.id }, `已在${z.name}開營業所`)}>開營業所（{money(z.fee)}、日成本 {money(z.daily)}、入札資格從 D 級起算）</Btn>
            )
          )}
        </div>
      )}
      {isBase && (
        <div class="stack">
          <div class="row" style="flex-wrap:wrap;gap:4px">
            {st.region !== z.id && <Btn small onClick={() => act("hub", { region: z.id }, "已設為營運重心")}>設為營運重心（該區 +5% 市占）</Btn>}
            {z.id !== (st.hq ?? "kinki") && st.region !== z.id && <Btn small kind="danger" onClick={() => act("base", { region: z.id, close: true }, "已關閉營業所")}>關閉營業所</Btn>}
            <span class="small dim">派車優先度</span>
            {[0.8, 1, 1.2, 1.5].map((p) => <Btn key={p} small kind={pri === p ? "primary" : "ghost"} onClick={() => act("zone", { region: z.id, priority: p }, "已設定")}>×{p}</Btn>)}
          </div>
          {routes.length > 0 && (
            <div class="stack">
              {routes.map((r) => {
                const cfg = st.routes[r.id];
                const locked = !routeUnlocked(st, r);
                return (
                  <div key={r.id} class="row">
                    <span style="flex:1">{r.name}　<small class="dim">{r.fare.toLocaleString("en-US")}／趟{r.openFee ? `，開線 ${money(r.openFee)}` : ""}</small></span>
                    {locked ? <Chip tone="amber">許可 P{r.permit}</Chip> : <Btn small kind={cfg?.open ? "primary" : "ghost"} onClick={() => act("route", { id: r.id, open: !cfg?.open }, cfg?.open ? "已關線" : "已開線")}>{cfg?.open ? "開通中" : "開線"}</Btn>}
                  </div>
                );
              })}
            </div>
          )}
          {q && (
            <div class="small" data-testid="lg-qual">
              <b>入札資格 {q.grade} 級</b>：可投案值上限 {money(GRADE_CAP[q.grade])}、該地路線市占 ×{GRADE_SHARE[q.grade]}。履約 {Math.round(q.trips ?? 0).toLocaleString("en-US")} 趟，審查分 {q.pts.toFixed(0)}。
              {nx && need ? <><span class="dim">　升 {nx} 級要履約 {need.trips.toLocaleString("en-US")} 趟、審查分 {need.pts}（每 {REVIEW_DAYS} 天審查一次，違規或事故會卡住，掉太多分會降級）。</span>{st.lastViol !== undefined && st.today && st.today.day - st.lastViol < 90 && <span style="color:#e8b04a">　近 {Math.max(0, st.today.day - st.lastViol)} 天內有違規或重大事故，升級被卡住（滿 90 天解除）。</span>}</> : <span class="dim">　已是最高級。</span>}
              <div style="height:6px;background:var(--line,#3334);border-radius:3px;margin-top:4px"><div style={`height:6px;border-radius:3px;background:var(--accent,#e8b04a);width:${need ? Math.min(100, ((q.trips ?? 0) / need.trips) * 100) : 100}%`} /></div>
            </div>
          )}
          <div class="small" data-testid="lg-base-fleet">
            <b>營業所車隊</b>{stationed ? "" : "（還沒調派，全國共用）"}：{(stationed ? here : fleet).length ? (stationed ? here : fleet).map((x) => `${x.d.name.split("（")[0]} ${x.n}`).join("、") : "沒有常駐的車"}
            {stationed && <span class="dim">（共 {zoneFleetTotal(props.v, st, z.id)} 輛）</span>}。
            {stationed ? <span class="dim">在地車跑非營運重心的營業所路線少耗 12% 運力（熟路、免回送空車），外地車多耗 25% 以上運力（越遠越多）。</span> : <span class="dim">調派第一批車之後，車隊改成各營業所各自常駐。</span>}
            {moving.length > 0 && <div class="dim">在路上：{moving.map((m) => `${VEHICLES.find((d) => d.id === m.id)?.name.split("（")[0]} ${m.n} 輛，${Math.max(1, m.at - (st.today?.day ?? m.at - 1))} 天後抵達`).join("；")}</div>}
          </div>
          {others.length > 0 && here.length > 0 && (
            <div class="row" style="flex-wrap:wrap;gap:4px;align-items:center">
              <span class="small dim">轉運</span>
              <select value={mvId} onChange={(e) => setMv({ ...mv, id: (e.target as HTMLSelectElement).value })}>{here.map((x) => <option key={x.d.id} value={x.d.id}>{x.d.name.split("（")[0]}（{x.n}）</option>)}</select>
              <input type="number" min={1} max={mvMax} value={mvN} style="width:56px" onInput={(e) => setMv({ ...mv, n: Number((e.target as HTMLInputElement).value) || 1 })} />
              <span class="small dim">輛 →</span>
              <select value={mvTo} onChange={(e) => setMv({ ...mv, to: (e.target as HTMLSelectElement).value })}>{others.map((b) => <option key={b} value={b}>{ZONE_BY_ID[b]?.name}</option>)}</select>
              <Btn small onClick={() => act("dispatch", { id: mvId, from: z.id, to: mvTo, n: mvN }, "已安排轉運")}>調派{quote ? `（${money(quote.cost)}、${quote.days} 天）` : ""}</Btn>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
