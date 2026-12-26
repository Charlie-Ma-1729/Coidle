// 自建軌道（私鐵事業畫面）：沒有軌道的地方，蓋鐵路或輕軌，通車後任何人都能在那裡開商場。
import { useEffect, useState } from "preact/hooks";
import { STATION_BUILD } from "@coidle/shared";
import { api, type SiteStation } from "../api";
import { moneyShort } from "../format";
import { errMsg, mallId, toast } from "../store";
import { ask } from "./ConfirmHost";
import { AreaMap, areaOfStation, type AreaKey } from "./AreaMap";
import { Btn, Card, Chip, Empty } from "./ui";

const TABS: { id: AreaKey | "japan"; label: string }[] = [
  { id: "okinawa", label: "沖繩" },
  { id: "karafuto", label: "樺太" },
  { id: "taiwan", label: "台灣" },
  { id: "nanyo", label: "南洋" },
  { id: "japan", label: "日本離島與地方" },
];

export function StationBuildPanel() {
  const [list, setList] = useState<SiteStation[] | null>(null);
  const [tab, setTab] = useState<AreaKey | "japan">("okinawa");
  const [focus, setFocus] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.sites().then(
      (r) => setList(r.stations),
      () => setList([]),
    );
  }, []);
  if (!list) return <Empty>讀取中…</Empty>;
  const rows = list.filter((s) => s.build && (areaOfStation(s) ?? "japan") === tab);
  const run = async (st: SiteStation, action: "build" | "develop", mode: "rail" | "lrt", msg: string) => {
    const id = mallId.value;
    if (id === null || !(await ask(msg, { ok: "付款施工" }))) return;
    setBusy(true);
    try {
      setList((await api.stationBuild(id, { station: st.id, action, mode })).stations);
      toast("已發包", "ok");
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(false);
    }
  };
  const state = (s: SiteStation) => (!s.built ? "未開通" : !s.built.ready ? `施工中，還要 ${s.built.daysLeft} 日` : `已通車（${STATION_BUILD[s.built.mode].name}${s.built.developed ? "・已開發" : ""}）`);
  return (
    <Card title="🛤 開拓新路線" right={<span class="small dim">要有不動產事業</span>}>
      <p class="small dim">沒有軌道的地方，取得站前用地後蓋鐵路或輕軌。通車後誰都能在那裡開商場，別的集團每月要付你地租 {STATION_BUILD.feeRate * 100}% 的使用費。蓋好不能拆。</p>
      <div class="row" style={{ gap: "4px", flexWrap: "wrap" }}>
        {TABS.map((t) => (
          <Btn key={t.id} small kind={tab === t.id ? "primary" : undefined} onClick={() => (setTab(t.id), setFocus(undefined))}>
            {t.label}
          </Btn>
        ))}
      </div>
      {tab !== "japan" && <AreaMap area={tab} rows={list.filter((s) => areaOfStation(s) === tab)} focus={focus} onPick={setFocus} />}
      <div class="stack">
        {rows.map((s) => (
          <div key={s.id} class="row between" style={{ gap: "8px" }}>
            <div onClick={() => setFocus(s.id)}>
              <b>{s.name}</b> <Chip tone={s.built?.ready ? "green" : s.built ? "amber" : "dim"}>{state(s)}</Chip>
              <div class="small dim">
                {s.typeName}・通車後{s.tierName}站（鐵路再高一級）{s.build === "lrt" ? "・地形只能蓋輕軌" : ""}
              </div>
            </div>
            <div class="row" style={{ gap: "4px" }}>
              {!s.built &&
                (s.build === "rail" ? (["rail", "lrt"] as const) : (["lrt"] as const)).map((m) => (
                  <Btn key={m} small disabled={busy} onClick={() => void run(s, "build", m, `在 ${s.name} 蓋${STATION_BUILD[m].name}？\n造價 ${moneyShort(STATION_BUILD[m].cost)}（私鐵事業現金），工期 ${STATION_BUILD[m].days} 遊戲日。`)}>
                    {STATION_BUILD[m].name} {moneyShort(STATION_BUILD[m].cost)}
                  </Btn>
                ))}
              {s.built?.ready && !s.built.developed && s.built.builder === mallId.value && (
                <Btn small disabled={busy} onClick={() => void run(s, "develop", s.built!.mode, `在 ${s.name} 做沿線開發？\n花費 ${moneyShort(STATION_BUILD.develop.cost)}，站的規模升一級。`)}>
                  沿線開發
                </Btn>
              )}
            </div>
          </div>
        ))}
        {rows.length === 0 && <Empty>這一區沒有可以開拓的地點。</Empty>}
      </div>
    </Card>
  );
}
