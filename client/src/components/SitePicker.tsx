// 商場位置（階段 7.5c／7.5i）：選車站。日本地圖（圖釘＝站，環＝名額使用率）＋列表與篩選。
import { useEffect, useMemo, useState } from "preact/hooks";
import { dayOfTick, GEO_PREF_BY_ID, siteProfile, stationLonLat, SITE_PICK_NOTES, type PrefId, type SiteProfile } from "@coidle/shared";
import { api, type SiteStation } from "../api";
import { moneyShort } from "../format";
import { state } from "../store";
import { ask } from "./ConfirmHost";
import { GeoMapView } from "../ui/geomap/GeoMapView";
import type { GeoPin } from "../ui/geomap/types";
import { Btn, Chip, Empty } from "./ui";
import { AreaMap, areaOfStation, type AreaKey } from "./AreaMap";

const TIER_TONE = { xl: "pink", l: "amber", m: "cyan", s: "dim", xs: "dim" } as const;
const TIER_COLOR = { xl: 0xff6fa5, l: 0xffc24a, m: 0x4ad0e0, s: 0x8fa3c0, xs: 0x6b7388 } as const;
const TIER_SIZE = { xl: 1.5, l: 1.2, m: 1, s: 0.8, xs: 0.6 } as const;

/** 圖釘放在車站的真實座標（`STATION_COORD`）；沒登錄的站才退回縣廳附近 */
function pinsOf(rows: SiteStation[], focus: string | undefined): GeoPin[] {
  return rows.map((s) => {
    const base = GEO_PREF_BY_ID[s.pref as PrefId];
    const at = stationLonLat(s.id) ?? { lon: base?.lon ?? 135, lat: base?.lat ?? 35 };
    return {
      id: s.id,
      lon: at.lon,
      lat: at.lat,
      icon: "station" as const,
      color: TIER_COLOR[s.tier as keyof typeof TIER_COLOR] ?? 0x8fa3c0,
      size: (TIER_SIZE[s.tier as keyof typeof TIER_SIZE] ?? 1) * (focus === s.id ? 1.4 : 1),
      label: s.name,
      sub: `${s.tierName}站・${s.typeName}・${s.used}/${s.capacity}`,
      ring: s.capacity > 0 ? s.used / s.capacity : 0,
      dim: s.used >= s.capacity,
      priority: s.tier === "xl" ? 3 : s.tier === "l" ? 2 : s.tier === "m" ? 1 : 0,
      labelAlways: focus === s.id,
    };
  });
}

const risk = (label: string, v: string) => (v === "無" ? null : <Chip tone={v === "高" ? "pink" : v === "中" ? "amber" : "dim"}>{`${label}${v}`}</Chip>);
const pct = (x: number) => `${x >= 1 ? "+" : "−"}${Math.abs(Math.round((x - 1) * 100))}%`;

/** 選站前的影響明細：玩家要知道自己在選什麼 */
export function SiteEffects(props: { st: Pick<SiteStation, "id" | "used">; day: number }) {
  const p: SiteProfile | null = siteProfile(props.st.id, props.day, props.st.used);
  if (!p) return null;
  const vent = p.ventures.filter((v) => Math.abs(v.x - 1) >= 0.04);
  return (
    <div class="stack small" data-testid="site-effects" style={{ gap: "4px" }}>
      <div>
        <b>{p.headline}</b>
      </div>
      <div>
        💴 月租（每月 1 日結上月）：L1 約 {moneyShort(p.rent[0]!.monthly)}、L3 約 {moneyShort(p.rent[1]!.monthly)}、L5 約 {moneyShort(p.rent[2]!.monthly)}
        {props.st.used > 0 ? `（同站已有 ${props.st.used} 座，每座 +8%）` : ""}；自有地買價約 {moneyShort(p.landPrice)}。
      </div>
      <div>
        🚶 客流：全服平均的 {Math.round(p.traffic * 100)}%
        {p.mixUp.length > 0 && <>；偏多：{p.mixUp.map((m) => `${m.name} ${pct(m.x)}`).join("、")}</>}
        {p.mixDown.length > 0 && <>；偏少：{p.mixDown.map((m) => `${m.name} ${pct(m.x)}`).join("、")}</>}
      </div>
      <div>
        🌦 氣候：{p.climate.join("；")}
        {p.peakMonths.length > 0 && `；觀光旺季 ${p.peakMonths.join("、")} 月（觀光客 +15%）`}
      </div>
      <div class="row" style={{ gap: "4px", flexWrap: "wrap", alignItems: "center" }}>
        ⚠ 災害：{risk("地震", p.quake)}
        {risk("海嘯", p.tsunami)}
        {risk("颱風", p.typhoon)}
        {p.snow && <Chip tone="amber">大雪</Chip>}
        <span class="dim">（天災可能造成停業與修繕費，儲能電池可減輕損失）</span>
      </div>
      <div>
        🚚 供應商：平均進貨價 {p.supplyPricePct >= 0.1 ? `+${p.supplyPricePct}%` : "與全國相近"}、到貨天數 {p.supplyLeadPct >= 1 ? `+${p.supplyLeadPct}%` : "與全國相近"}（距離供應商總部越遠越貴越慢；集團物流可抵銷）
      </div>
      {vent.length > 0 && (
        <div>
          🏢 集團事業：{vent.map((v) => `${v.name} ${pct(v.x)}`).join("、")}（開了集團才有感）
        </div>
      )}
    </div>
  );
}

export function SitePicker(props: { onPick: (st: SiteStation) => void; pickLabel?: string; busy?: boolean; selected?: string; confirmFirst?: boolean }) {
  const day = state.value ? dayOfTick(state.value.tick) : 1;
  const [open, setOpen] = useState<string | undefined>(undefined);
  const choose = async (st: SiteStation) => {
    if (props.confirmFirst) {
      const p = siteProfile(st.id, day, st.used);
      const warn = st.tier === "xs" ? "⚠ 超小站：幾乎沒有客人，開店很可能每天虧損。" : "";
      const msg = [`把商場開在 ${st.name} 站？`, warn, p?.headline ?? "", ...SITE_PICK_NOTES].filter(Boolean).join("\n");
      if (!(await ask(msg, { ok: "就選這站" }))) return;
    }
    props.onPick(st);
  };
  const [list, setList] = useState<SiteStation[] | null>(null);
  const [q, setQ] = useState("");
  const [zone, setZone] = useState("");
  const [tier, setTier] = useState("");
  const [type, setType] = useState("");
  const [view, setView] = useState<"map" | "list">("map");
  const [focus, setFocus] = useState<string | undefined>(undefined);
  const [area, setArea] = useState<AreaKey | "japan">("japan");
  useEffect(() => {
    api.sites().then(
      (r) => setList(r.stations),
      () => setList([]),
    );
  }, []);
  const zones = useMemo(() => [...new Set((list ?? []).map((s) => s.zoneName))].filter(Boolean), [list]);
  const types = useMemo(() => [...new Set((list ?? []).map((s) => s.typeName))], [list]);
  if (!list) return <Empty>讀取站表…</Empty>;
  const rows = list.filter((s) => (!q || s.name.includes(q) || s.prefName.includes(q)) && (!zone || s.zoneName === zone) && (!tier || s.tier === tier) && (!type || s.typeName === type));
  const pins = pinsOf(rows.filter((s) => !areaOfStation(s)), focus);
  const unbuilt = (s: SiteStation) => !!s.build && !s.built?.ready;
  const blocked = (s: SiteStation) => s.used >= s.capacity || unbuilt(s);
  const cur = rows.find((s) => s.id === focus);
  const focusAt = stationLonLat(focus);
  return (
    <div class="stack site-picker">
      <div class="row" style={{ gap: "6px", flexWrap: "wrap" }}>
        <input type="search" placeholder="搜尋站名或縣" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} style={{ flex: "1 1 120px" }} />
        <select value={zone} onChange={(e) => setZone((e.target as HTMLSelectElement).value)}>
          <option value="">全部地區</option>
          {zones.map((z) => (
            <option key={z}>{z}</option>
          ))}
        </select>
        <select value={tier} onChange={(e) => setTier((e.target as HTMLSelectElement).value)}>
          <option value="">全部規模</option>
          <option value="xl">特大站</option>
          <option value="l">大站</option>
          <option value="m">中站</option>
          <option value="s">小站</option>
          <option value="xs">超小站</option>
        </select>
        <select value={type} onChange={(e) => setType((e.target as HTMLSelectElement).value)}>
          <option value="">全部站型</option>
          {types.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </div>
      <p class="small dim">
        共 {rows.length} 站。你選的不只是地址：位置會決定每月地租、客群與人潮、氣候與災害風險、進貨距離，以及集團事業的營收。點圖釘或「看影響」查看每一項；選定後搬遷很貴（費用＋停業＋口碑減半）。
      </p>
      <div class="row" style={{ gap: "6px" }}>
        <Btn small kind={view === "map" ? "primary" : undefined} onClick={() => setView("map")}>
          🗾 地圖
        </Btn>
        <Btn small kind={view === "list" ? "primary" : undefined} onClick={() => setView("list")}>
          📋 列表
        </Btn>
      </div>
      {view === "map" && (
        <div class="stack">
          <div class="row" style={{ gap: "4px", flexWrap: "wrap" }}>
            {([["japan", "日本"], ["okinawa", "沖繩"], ["karafuto", "樺太"], ["taiwan", "台灣"], ["nanyo", "南洋"]] as const).map(([id, label]) => (
              <Btn key={id} small kind={area === id ? "primary" : undefined} onClick={() => (setArea(id), setFocus(undefined))}>
                {label}
              </Btn>
            ))}
          </div>
          {area !== "japan" && <AreaMap area={area} rows={rows.filter((s) => areaOfStation(s) === area)} focus={focus} onPick={setFocus} />}
          {area === "japan" && <div style="height:min(46vh,380px);min-height:260px;position:relative" data-testid="site-map">
            <GeoMapView
              groupBy="prefecture"
              pins={pins}
              view={focusAt ? { ...focusAt, zoom: 30 } : "japan"}
              layers={{ prefLabels: false }}
              controls={{ japan: true, kinki: true }}
              onPick={(hit) => hit.kind === "pin" && setFocus(hit.id)}
              ariaLabel="選站地圖：圖釘是車站，顏色是規模，外圈是名額使用率"
            />
          </div>}
          {cur ? (
            <div class="stack" data-testid="site-focus">
            <div class="row between" style={{ gap: "8px" }}>
              <div>
                <b>{cur.name}</b> <Chip tone={TIER_TONE[cur.tier as keyof typeof TIER_TONE]}>{cur.tierName}站</Chip> <Chip tone="dim">{cur.typeName}</Chip>
                <div class="small dim">
                  {cur.prefName}・{cur.zoneName}
                  {cur.metroName ? `・${cur.metroName}` : ""}
                  {cur.coastal ? "・臨海" : ""}・名額 {cur.used}/{cur.capacity}
                </div>
              </div>
              <Btn small kind="primary" disabled={blocked(cur) || props.busy} onClick={() => void choose(cur)}>
                {unbuilt(cur) ? "尚未通車" : cur.used >= cur.capacity ? "已滿" : (props.pickLabel ?? "選這站")}
              </Btn>
            </div>
            <SiteEffects st={cur} day={day} />
            </div>
          ) : (
            <p class="small dim">點地圖上的圖釘看車站資料（顏色＝規模：粉特大、黃大、藍中、灰小；外圈＝名額使用率）。</p>
          )}
        </div>
      )}
      {view === "list" && (
      <div class="stack" style={{ maxHeight: "50vh", overflowY: "auto" }}>
        {rows.map((s) => {
          const full = s.used >= s.capacity;
          return (
            <div class="stack" key={s.id} style={{ gap: "4px" }}>
            <div class="row between" style={{ gap: "8px", opacity: full ? 0.5 : 1 }}>
              <div>
                <b>{s.name}</b>{" "}
                <Chip tone={TIER_TONE[s.tier as keyof typeof TIER_TONE]}>{s.tierName}站</Chip> <Chip tone="dim">{s.typeName}</Chip>
                <div class="small dim">
                  {s.prefName}・{s.zoneName}
                  {s.metroName ? `・${s.metroName}` : ""}
                  {s.coastal ? "・臨海" : ""}・名額 {s.used}/{s.capacity}・{" "}
                  <a href="#" onClick={(e) => { e.preventDefault(); setOpen(open === s.id ? undefined : s.id); }}>
                    {open === s.id ? "收起影響" : "看影響"}
                  </a>
                </div>
              </div>
              <Btn small kind={props.selected === s.id ? "primary" : undefined} disabled={full || unbuilt(s) || props.busy} onClick={() => void choose(s)}>
                {unbuilt(s) ? "尚未通車" : full ? "已滿" : props.selected === s.id ? "已選" : (props.pickLabel ?? "選這站")}
              </Btn>
            </div>
            {open === s.id && <SiteEffects st={s} day={day} />}
            </div>
          );
        })}
      </div>
      )}
    </div>
  );
}
