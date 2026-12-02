// 電力的缺電與送電地圖（接共用日本互動地圖 GeoMapView）：電力管內十區上色（紅＝缺電、藍＝過剩）、50／60Hz 分界、
// 發電場與用電需求圖釘、連系線上的電流；點缺電的管內看價差與缺口，選擇「送電」或在適合的縣選址蓋電廠。
import { useMemo, useState } from "preact/hooks";
import { GEO_PREF_BY_ID, GEO_POWER_BY_ID, type PrefId } from "@coidle/shared";
import { GeoMapView } from "../../ui/geomap/GeoMapView";
import type { GeoHit, GeoLink, GeoPin } from "../../ui/geomap/types";
import { LINKS, TIER_RULES, areaOfSite, distTier, entryFeeOf, gridDay, pathBetween, prefOfSite, wheelingFee, DEST_COOLDOWN, type PowerAreaId } from "../../../../shared/src/game/deep/energyGrid";
import { SITES, SITE_BY_ID, type SiteDef } from "../../../../shared/src/game/deep/energyPool";
import { UNIT_NAME, type EnergyDeep, type EnergySite } from "../../../../shared/src/game/deep/energyTypes";
import { dayWeather } from "../../../../shared/src/game/weather";
import { Btn, Card, Chip } from "../../components/ui";
import { money } from "../../format";

/** 各電力管內的需求圖釘位置（用代表縣的縣廳座標） */
const HUB: Record<PowerAreaId, PrefId> = { hokkaido: "hokkaido", tohoku: "miyagi", tokyo: "tokyo", chubu: "aichi", hokuriku: "ishikawa", kansai: "osaka", chugoku: "hiroshima", shikoku: "ehime", kyushu: "fukuoka", okinawa: "okinawa" };
const pct = (x: number): string => `${x >= 0 ? "+" : ""}${Math.round(x * 100)}%`;
const iconOf = (site: EnergySite | SiteDef): "sun" | "wind" | "plant" => {
  const types = "units" in site ? site.units.map((u) => u.type) : site.allow;
  const t = types[0];
  return t === "solar" ? "sun" : t === "wind" ? "wind" : "plant";
};

/** 候選場址的條件說明（日照、風況、水力、地熱、工期、成本） */
export function siteConditions(def: SiteDef): string[] {
  const out: string[] = [];
  const m = def.mult;
  if (def.allow.includes("solar")) out.push(`日照 ×${(m.solar ?? 1).toFixed(2)}`);
  if (def.allow.includes("wind")) out.push(`風況 ×${(m.wind ?? 1).toFixed(2)}`);
  if (def.allow.includes("hydro")) out.push(def.hydroSeason ? "水力：春融豐沛、冬枯" : "水力：流量穩定");
  if (def.allow.includes("geo")) out.push(`地熱探勘成功率 ${Math.round((def.geology ?? 0.7) * 100)}%`);
  if (def.allow.includes("bio")) out.push("生質：" + (def.fuelDiscount ? `燃料運費 −${Math.round(def.fuelDiscount * 100)}%` : "一般燃料"));
  out.push(`${def.slots} 槽`);
  return out;
}
export function siteCost(def: SiteDef, e: EnergyDeep): { land: number; days: number; entry: number; tier: number; rank: number } {
  const pref = prefOfSite(def);
  const tier = distTier(pref, e.home);
  const rule = TIER_RULES[tier]!;
  return { land: Math.round(def.land * rule.cost), days: def.permitDays + rule.days, entry: (e.prefs ?? []).includes(pref) ? 0 : entryFeeOf(pref, e.home), tier, rank: Math.max(def.rank, rule.rank) };
}

type Pick = { kind: "area"; id: PowerAreaId } | { kind: "site"; id: string } | null;

export function EnergyGridMap(props: { st: EnergyDeep; day: number; minute: number; act: (action: string, args: Record<string, unknown>, ok: string) => void }) {
  const { st, day, minute, act } = props;
  const [pick, setPick] = useState<Pick>(null);
  const g = useMemo(() => gridDay(day), [day]);
  const w = dayWeather(day);
  const owned = new Map(st.sites.map((s) => [s.pool, s]));
  const areaIds = Object.keys(g.areas) as PowerAreaId[];

  const { pins, links, choro } = useMemo(() => {
    const pins: GeoPin[] = [];
    const bump = new Map<string, number>();
    const at = (pref: PrefId): { lon: number; lat: number } => {
      const p = GEO_PREF_BY_ID[pref];
      const n = bump.get(pref) ?? 0;
      bump.set(pref, n + 1);
      return { lon: p.lon + (n % 2 ? 0.35 : -0.25) * (1 + Math.floor(n / 2)), lat: p.lat - 0.3 * n };
    };
    for (const id of areaIds) {
      const a = g.areas[id];
      const alert = g.alerts.find((x) => x.area === id);
      const p = GEO_PREF_BY_ID[HUB[id]];
      pins.push({
        id: `area:${id}`, lon: p.lon, lat: p.lat + 0.45, icon: "bolt", color: a.gap > 0.08 ? "#f87171" : a.gap < -0.05 ? "#60a5fa" : "#facc15",
        label: GEO_POWER_BY_ID[id]!.zh.replace("電力管內", "").replace("（含新潟）", ""), sub: `缺口 ${pct(a.gap)}・電價 ×${a.priceK.toFixed(2)}`,
        alert: a.gap > 0.2 ? "danger" : a.gap > 0.1 || alert ? "warn" : undefined, pulse: alert ? `${day}:${alert.kind}` : undefined, size: 1.1, priority: 60, ring: Math.min(1, Math.max(0, 0.5 + a.gap / 0.6)),
      });
    }
    for (const def of SITES) {
      const mine = owned.get(def.id);
      const pref = prefOfSite(def);
      const pos = at(pref);
      pins.push({
        id: mine ? `own:${def.id}` : `cand:${def.id}`, ...pos, icon: mine ? iconOf(mine.units.length ? mine : def) : "drill",
        color: mine ? "#ffc857" : "#9ca3af", dim: !mine, label: mine ? def.name : undefined, sub: mine ? `${mine.units.reduce((p, u) => p + u.n, 0)} 組` : def.name,
        priority: mine ? 50 : 0, size: mine ? 1.2 : 0.8,
      });
    }
    const links: GeoLink[] = [];
    for (const l of LINKS) {
      const ga = g.areas[l.a].gap;
      const gb = g.areas[l.b].gap;
      const from = ga <= gb ? l.a : l.b; // 從較不缺電流向較缺電
      const to = from === l.a ? l.b : l.a;
      links.push({ id: `ic:${l.id}`, from: `area:${from}`, to: `area:${to}`, flow: Math.min(1, 0.12 + Math.abs(ga - gb) * 3), mover: "bolt", state: l.fc ? "warn" : "ok", label: l.fc ? `周波數變換站（50↔60Hz）容量 ${l.cap}` : `連系線 容量 ${l.cap}` });
    }
    for (const s of st.sites) {
      if (!s.dest) continue;
      links.push({ id: `send:${s.id}`, from: `own:${s.pool}`, to: `area:${s.dest}`, flow: 0.7, mover: "bolt", color: 0xffc857, speed: 1.3, label: `${SITE_BY_ID[s.pool]?.name} → ${GEO_POWER_BY_ID[s.dest]?.zh}` });
    }
    const choro: Record<string, number> = {};
    for (const id of areaIds) choro[id] = Math.min(1, Math.max(0, 0.5 + g.areas[id].gap / 0.6));
    return { pins, links, choro };
  }, [g, st.sites, day]);

  const onPick = (hit: GeoHit): void => {
    if (hit.kind === "region") setPick({ kind: "area", id: hit.id as PowerAreaId });
    else if (hit.kind === "pin") {
      if (hit.id.startsWith("area:")) setPick({ kind: "area", id: hit.id.slice(5) as PowerAreaId });
      else setPick({ kind: "site", id: hit.id.replace(/^(own|cand):/, "") });
    }
  };

  const weather = w.kind === "storm" || w.kind === "rain" ? "rain" : w.kind === "cloudy" ? "cloud" : "clear";
  return (
    <Card title="🗾 電力地圖" right={<Chip tone="dim">紅＝缺電・藍＝過剩・金線＝我的送電</Chip>}>
      <div class="stack">
        {g.alerts.length > 0 && (
          <div class="row">
            {g.alerts.slice(0, 3).map((a) => (
              <Chip key={`${a.area}${a.kind}`} tone={a.kind === "peak" ? "amber" : "red"}>{a.kind === "typhoon" ? "🌀" : a.kind === "trip" ? "⚠️" : "🥵"} {a.text}</Chip>
            ))}
          </div>
        )}
        <div class="en-gridmap" style="position:relative;width:100%;height:min(80vh,520px);min-height:320px;border-radius:6px;overflow:hidden;background:#0a0e1d">
          <GeoMapView
            groupBy="power"
            choropleth={{ values: choro, scale: "shortage", domain: [0, 1], legend: { title: "電力供需", lo: "過剩", hi: "缺電" }, format: (v, id) => pct(g.areas[id as PowerAreaId]?.gap ?? 0) }}
            pins={pins}
            links={links}
            layers={{ freqLine: true, prefLabels: false }}
            view={{ lon: 137.5, lat: 37.2, zoom: 1.45 }}
            selected={pick?.kind === "area" ? { kind: "region", group: "power", id: pick.id, pref: HUB[pick.id] } : pick?.kind === "site" ? { kind: "pin", id: `${owned.has(pick.id) ? "own" : "cand"}:${pick.id}` } : null}
            onPick={onPick}
            minute={minute}
            weather={weather}
            weatherIntensity={w.kind === "storm" ? 0.9 : 0.5}
            ariaLabel="電力管內供需地圖"
          />
        </div>
        <small class="dim">點一個管內看缺口與價差、選擇送電；點灰色鑽頭圖釘看候選場址的條件與工期成本。50／60Hz 分界在中部與關東之間，跨界的連系線只有一座周波數變換站，容量最小。</small>
        {pick?.kind === "area" && <AreaPanel st={st} g={g} id={pick.id} day={day} act={act} />}
        {pick?.kind === "site" && <SitePanel st={st} id={pick.id} act={act} />}
      </div>
    </Card>
  );
}

function AreaPanel({ st, g, id, day, act }: { st: EnergyDeep; g: ReturnType<typeof gridDay>; id: PowerAreaId; day: number; act: (a: string, r: Record<string, unknown>, ok: string) => void }) {
  const a = g.areas[id];
  const info = GEO_POWER_BY_ID[id]!;
  const mineHere = st.sites.filter((s) => areaOfSite(SITE_BY_ID[s.pool]!) === id);
  const cands = SITES.filter((d) => areaOfSite(d) === id && !st.sites.some((s) => s.pool === d.id));
  return (
    <div class="stack" data-testid="grid-area-panel" style="border-top:1px solid var(--line, #3334);padding-top:8px">
      <div class="row between">
        <b>{info.zh}</b>
        <span class="small dim">{info.hz}Hz・需求 {Math.round(a.demand * 1000).toLocaleString("en-US")}・供給 {Math.round(a.supply * 1000).toLocaleString("en-US")}</span>
      </div>
      <div class="kv-grid">
        <div><small class="dim">缺口</small><b style={`color:${a.gap > 0.08 ? "#f87171" : a.gap < -0.05 ? "#60a5fa" : "inherit"}`}>{pct(a.gap)}</b></div>
        <div><small class="dim">電價修正</small><b>×{a.priceK.toFixed(3)}</b></div>
        <div><small class="dim">相對近畿價差</small><b>{pct(a.priceK / g.areas.kansai.priceK - 1)}</b></div>
      </div>
      {g.alerts.filter((x) => x.area === id).map((x) => <small key={x.kind} class="dim">⚠️ {x.text}</small>)}
      {st.sites.length > 0 && (
        <div class="stack">
          <small class="dim">把我的場址的電送到這裡（只送市場賣的部分；受連系線容量限制，{DEST_COOLDOWN} 天才能改一次；需要 rank 3）：</small>
          {st.sites.filter((s) => areaOfSite(SITE_BY_ID[s.pool]!) !== id).map((s) => {
            const from = areaOfSite(SITE_BY_ID[s.pool]!);
            const path = pathBetween(from, id);
            const active = s.dest === id;
            return (
              <div key={s.id} class="row">
                <span style="flex:1">{SITE_BY_ID[s.pool]!.name}　<small class="dim">{path ? `經 ${path.length} 段連系線・輸送費 ¥${wheelingFee(path).toFixed(1)}／度・容量上限 ${Math.min(...path.map((l) => l.cap))} 度／小時${path.some((l) => l.fc) ? "・含周波數變換" : ""}` : "沒有連系線"}</small></span>
                <Btn small kind={active ? "primary" : "ghost"} disabled={!path || st.rank < 3} onClick={() => act("setDest", { site: s.id, area: active ? null : id }, active ? "已取消送電" : "已設定送電")}>{active ? "取消送電" : "送電到這裡"}</Btn>
              </div>
            );
          })}
          {mineHere.length > 0 && <small class="dim">這個管內有我的場址：{mineHere.map((s) => SITE_BY_ID[s.pool]!.name).join("、")}（在地賣，吃這裡的電價修正）。</small>}
        </div>
      )}
      <div class="stack">
        <small class="dim">這個管內可蓋電廠的候選場址：</small>
        {cands.length === 0 && <small class="dim">（沒有候選場址）</small>}
        {cands.map((d) => <CandRow key={d.id} def={d} st={st} act={act} />)}
      </div>
      <small class="dim">資料為今日（遊戲日 {day}）的公開預估。</small>
    </div>
  );
}

function CandRow({ def, st, act }: { def: SiteDef; st: EnergyDeep; act: (a: string, r: Record<string, unknown>, ok: string) => void }) {
  const c = siteCost(def, st);
  const blocked = c.rank > st.rank;
  return (
    <div class="row">
      <span style="flex:1">
        <b>{def.name}</b>　<small class="dim">{GEO_PREF_BY_ID[prefOfSite(def)].zh}・{siteConditions(def).join("・")}・許可 {c.days} 天・土地 {money(c.land)}{c.entry ? `＋進入費 ${money(c.entry)}` : ""}{c.tier > 0 ? `・遠地 tier ${c.tier}（運維 +${Math.round(TIER_RULES[c.tier]!.opex * 100)}%）` : ""}{blocked ? `・需 rank ${c.rank}` : ""}</small>
      </span>
      <Btn small kind="ghost" disabled={blocked} onClick={() => act("siteApply", { pool: def.id }, `已申請：${def.name}`)}>申請</Btn>
    </div>
  );
}

function SitePanel({ st, id, act }: { st: EnergyDeep; id: string; act: (a: string, r: Record<string, unknown>, ok: string) => void }) {
  const def = SITE_BY_ID[id];
  if (!def) return null;
  const mine = st.sites.find((s) => s.pool === id);
  return (
    <div class="stack" data-testid="grid-site-panel" style="border-top:1px solid var(--line, #3334);padding-top:8px">
      <div class="row between">
        <b>{def.name}</b>
        <span class="small dim">{GEO_PREF_BY_ID[prefOfSite(def)].zh}・{GEO_POWER_BY_ID[areaOfSite(def)]!.zh}</span>
      </div>
      <small class="dim">{def.desc}　{def.allow.map((t) => UNIT_NAME[t]).join("／")}</small>
      {mine ? <small class="dim">已是我的場址（{mine.units.reduce((p, u) => p + u.n, 0)} 組）。</small> : <CandRow def={def} st={st} act={act} />}
    </div>
  );
}
