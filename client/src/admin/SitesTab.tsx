// 車站與位置：地圖上看哪些站有商場，點站看那一站的效果（和玩家選站看到的是同一份計算）
import { dayOfTick, GEO_PREF_BY_ID, stationLonLat, type PrefId } from "@coidle/shared";
import { useEffect, useState } from "preact/hooks";
import { SiteEffects } from "../components/SitePicker";
import { GeoMapView } from "../ui/geomap/GeoMapView";
import type { GeoPin } from "../ui/geomap/types";
import { adminApi } from "./adminApi";
import { Badge, Card, Empty, Seg, Switch } from "./kit";
import { errMsg, toast } from "../store";

export interface AdminStation {
  id: string;
  name: string;
  pref: string;
  prefName: string;
  tier: string;
  tierName: string;
  typeName: string;
  zoneName: string;
  metroName: string;
  coastal: boolean;
  capacity: number;
  used: number;
  malls: string[];
  mallIds: number[];
}
export interface SiteOverview {
  enabled: boolean;
  required: boolean;
  withoutSite: { id: number; name: string }[];
  allStations: AdminStation[];
}

const COLOR: Record<string, number> = { xl: 0xff6fa5, l: 0xffc24a, m: 0x4ad0e0, s: 0x8fa3c0 };
const SIZE: Record<string, number> = { xl: 1.5, l: 1.2, m: 1, s: 0.8 };

export function pinsOf(rows: AdminStation[], focus: string | undefined): GeoPin[] {
  return rows.map((s) => {
    const base = GEO_PREF_BY_ID[s.pref as PrefId];
    const at = stationLonLat(s.id) ?? { lon: base?.lon ?? 135, lat: base?.lat ?? 35 };
    return {
      id: s.id,
      ...at,
      icon: "station" as const,
      color: COLOR[s.tier] ?? 0x8fa3c0,
      size: (SIZE[s.tier] ?? 1) * (focus === s.id ? 1.4 : 1),
      label: s.name,
      sub: `${s.tierName}站・${s.used}/${s.capacity}`,
      ring: s.capacity > 0 ? s.used / s.capacity : 0,
      dim: s.used === 0,
      priority: (s.used > 0 ? 10 : 0) + (s.tier === "xl" ? 3 : s.tier === "l" ? 2 : s.tier === "m" ? 1 : 0),
      labelAlways: focus === s.id,
    };
  });
}

export function SitesTab(props: { serverTick: number; openMall: (id: number) => void }) {
  const [d, setD] = useState<SiteOverview | null>(null);
  const [focus, setFocus] = useState<string | undefined>(undefined);
  const [usedOnly, setUsedOnly] = useState(false);
  const [q, setQ] = useState("");
  const [view, setView] = useState<"map" | "list">("map");
  useEffect(() => {
    adminApi.get<SiteOverview>("/sites").then(setD, (e) => toast(errMsg(e), "error"));
  }, []);
  if (!d?.allStations) return <p class="ad-empty">載入中…</p>;

  const rows = d.allStations.filter((s) => (!usedOnly || s.used > 0) && (!q || s.name.includes(q) || s.prefName.includes(q)));
  const cur = d.allStations.find((s) => s.id === focus);
  const used = d.allStations.filter((s) => s.used > 0);
  const at = stationLonLat(focus);

  return (
    <>
      <p class="ad-sub">
        位置功能{d.enabled ? "已開啟" : "已關閉"}・{d.required ? "公告期已過（沒選站的商場會自動分配）" : "公告期中（可免費重選一次）"}・有商場的車站 {used.length}／{d.allStations.length}
      </p>
      {d.withoutSite.length > 0 && <p class="ad-sub">還沒有位置的商場：{d.withoutSite.map((m) => `${m.name}（#${m.id}）`).join("、")}</p>}
      <div class="ad-row">
        <Seg value={view} options={[["map", "地圖"], ["list", "列表"]]} onChange={setView} />
        <input type="search" placeholder="搜尋站名或縣" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
        <Switch checked={usedOnly} onChange={setUsedOnly} label="只看有商場的站" />
      </div>
      <div class="ad-split">
        <Card title={view === "map" ? "車站地圖" : `車站（${rows.length}）`} desc={view === "map" ? "點圖釘看這一站。顏色＝規模：粉特大、黃大、藍中、灰小；外圈＝名額使用率。" : undefined}>
          {view === "map" ? (
            <div style="height:min(62vh,560px);min-height:300px;position:relative">
              <GeoMapView groupBy="prefecture" pins={pinsOf(rows, focus)} view={at ? { ...at, zoom: 30 } : "japan"} layers={{ prefLabels: false }} controls={{ japan: true, kinki: true }} onPick={(hit) => hit.kind === "pin" && setFocus(hit.id)} ariaLabel="車站地圖" />
            </div>
          ) : rows.length === 0 ? (
            <Empty>沒有符合的車站。</Empty>
          ) : (
            <div class="ad-scroll" style={{ maxHeight: "62vh", overflowY: "auto" }}>
              <table class="ad-table num">
                <thead>
                  <tr>
                    <th>車站</th>
                    <th>規模／地區</th>
                    <th class="r">名額</th>
                    <th>商場</th>
                  </tr>
                </thead>
                <tbody>
                  {[...rows].sort((a, b) => b.used - a.used).map((s) => (
                    <tr key={s.id}>
                      <td>
                        <button class="ad-link" onClick={() => setFocus(s.id)}>
                          {s.name}
                        </button>
                      </td>
                      <td>
                        {s.tierName}站・{s.zoneName}
                      </td>
                      <td class="r">
                        {s.used}／{s.capacity}
                      </td>
                      <td>{s.malls.join("、") || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <Card title={cur ? `${cur.name}站` : "這一站的效果"} desc={cur ? [cur.prefName, cur.zoneName, cur.metroName, cur.coastal ? "臨海" : ""].filter(Boolean).join("・") : undefined}>
          {!cur ? (
            <Empty>點地圖上的圖釘或列表裡的站名。</Empty>
          ) : (
            <>
              <div class="ad-row">
                <Badge tone="pink">{cur.tierName}站</Badge>
                <Badge>{cur.typeName}</Badge>
                <Badge tone={cur.used >= cur.capacity ? "red" : "green"}>
                  名額 {cur.used}／{cur.capacity}
                </Badge>
              </div>
              <div>
                <b>已進駐：</b>
                {cur.malls.length === 0 ? "沒有商場" : null}
                {cur.malls.map((name, i) =>
                  cur.mallIds[i] ? (
                    <button key={i} class="ad-link" style={{ marginRight: "10px" }} onClick={() => props.openMall(cur.mallIds[i]!)}>
                      {name}
                    </button>
                  ) : (
                    <span key={i} style={{ marginRight: "10px" }}>
                      {name}
                    </span>
                  ),
                )}
              </div>
              <SiteEffects st={cur} day={dayOfTick(props.serverTick)} />
            </>
          )}
        </Card>
      </div>
    </>
  );
}
