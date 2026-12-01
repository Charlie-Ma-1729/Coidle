// 商場位置（階段 7.5c／7.5i）：選車站。日本地圖（圖釘＝站，環＝名額使用率）＋列表與篩選。
import { useEffect, useMemo, useState } from "preact/hooks";
import { GEO_PREF_BY_ID, type PrefId } from "@coidle/shared";
import { api, type SiteStation } from "../api";
import { GeoMapView } from "../ui/geomap/GeoMapView";
import type { GeoPin } from "../ui/geomap/types";
import { Btn, Chip, Empty } from "./ui";

const TIER_TONE = { xl: "pink", l: "amber", m: "cyan", s: "dim" } as const;
const TIER_COLOR = { xl: 0xff6fa5, l: 0xffc24a, m: 0x4ad0e0, s: 0x8fa3c0 } as const;
const TIER_SIZE = { xl: 1.5, l: 1.2, m: 1, s: 0.8 } as const;

/** 站沒有座標，圖釘放在縣廳座標附近；同縣多站依序繞圈錯開，點得到 */
function pinsOf(rows: SiteStation[], focus: string | undefined): GeoPin[] {
  const seen: Record<string, number> = {};
  return rows.map((s) => {
    const base = GEO_PREF_BY_ID[s.pref as PrefId];
    const k = (seen[s.pref] = (seen[s.pref] ?? 0) + 1) - 1;
    const ang = k * 2.4;
    const r = k === 0 ? 0 : 0.12 + 0.07 * Math.sqrt(k);
    return {
      id: s.id,
      lon: (base?.lon ?? 135) + Math.cos(ang) * r * 1.2,
      lat: (base?.lat ?? 35) + Math.sin(ang) * r,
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

export function SitePicker(props: { onPick: (st: SiteStation) => void; pickLabel?: string; busy?: boolean; selected?: string }) {
  const [list, setList] = useState<SiteStation[] | null>(null);
  const [q, setQ] = useState("");
  const [zone, setZone] = useState("");
  const [tier, setTier] = useState("");
  const [type, setType] = useState("");
  const [view, setView] = useState<"map" | "list">("map");
  const [focus, setFocus] = useState<string | undefined>(undefined);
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
  const pins = pinsOf(rows, focus);
  const cur = rows.find((s) => s.id === focus);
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
        </select>
        <select value={type} onChange={(e) => setType((e.target as HTMLSelectElement).value)}>
          <option value="">全部站型</option>
          {types.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </div>
      <p class="small dim">
        共 {rows.length} 站。大站客流多、租金高、同站對手也多；小站安靜但客流少。站型決定客群：觀光站多觀光客、住宅站多在地與家庭、商務站多通勤。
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
          <div style="height:min(46vh,380px);min-height:260px;position:relative" data-testid="site-map">
            <GeoMapView
              groupBy="prefecture"
              pins={pins}
              view="japan"
              layers={{ prefLabels: false }}
              controls={{ japan: true, kinki: true }}
              onPick={(hit) => hit.kind === "pin" && setFocus(hit.id)}
              ariaLabel="選站地圖：圖釘是車站，顏色是規模，外圈是名額使用率"
            />
          </div>
          {cur ? (
            <div class="row between" style={{ gap: "8px" }} data-testid="site-focus">
              <div>
                <b>{cur.name}</b> <Chip tone={TIER_TONE[cur.tier as keyof typeof TIER_TONE]}>{cur.tierName}站</Chip> <Chip tone="dim">{cur.typeName}</Chip>
                <div class="small dim">
                  {cur.prefName}・{cur.zoneName}
                  {cur.metroName ? `・${cur.metroName}` : ""}
                  {cur.coastal ? "・臨海" : ""}・名額 {cur.used}/{cur.capacity}
                </div>
              </div>
              <Btn small kind="primary" disabled={cur.used >= cur.capacity || props.busy} onClick={() => props.onPick(cur)}>
                {cur.used >= cur.capacity ? "已滿" : (props.pickLabel ?? "選這站")}
              </Btn>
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
            <div class="row between" key={s.id} style={{ gap: "8px", opacity: full ? 0.5 : 1 }}>
              <div>
                <b>{s.name}</b>{" "}
                <Chip tone={TIER_TONE[s.tier as keyof typeof TIER_TONE]}>{s.tierName}站</Chip> <Chip tone="dim">{s.typeName}</Chip>
                <div class="small dim">
                  {s.prefName}・{s.zoneName}
                  {s.metroName ? `・${s.metroName}` : ""}
                  {s.coastal ? "・臨海" : ""}・名額 {s.used}/{s.capacity}
                </div>
              </div>
              <Btn small kind={props.selected === s.id ? "primary" : undefined} disabled={full || props.busy} onClick={() => props.onPick(s)}>
                {full ? "已滿" : props.selected === s.id ? "已選" : (props.pickLabel ?? "選這站")}
              </Btn>
            </div>
          );
        })}
      </div>
      )}
    </div>
  );
}
