// 商場位置（階段 7.5c）：選 JR 站。列表＋篩選；之後 7.5i 會換成日本地圖選站。
import { useEffect, useMemo, useState } from "preact/hooks";
import { api, type SiteStation } from "../api";
import { Btn, Chip, Empty } from "./ui";

const TIER_TONE = { xl: "pink", l: "amber", m: "cyan", s: "dim" } as const;

export function SitePicker(props: { onPick: (st: SiteStation) => void; pickLabel?: string; busy?: boolean; selected?: string }) {
  const [list, setList] = useState<SiteStation[] | null>(null);
  const [q, setQ] = useState("");
  const [zone, setZone] = useState("");
  const [tier, setTier] = useState("");
  const [type, setType] = useState("");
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
    </div>
  );
}
