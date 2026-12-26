// 競馬事業的畫面：選定用地；之後是競馬場的像素場景，「轉播」分頁播自己場地的比賽（和電視轉播是同一場、同一個元件）。
import { useEffect, useState } from "preact/hooks";
import { PREFS, dayOfTick, dayWeather, isHostDay, keibaSiteOf, timeInfo } from "@coidle/shared";
import { Card, Chip, Btn } from "../../components/ui";
import { VTab } from "../../components/VTabs";
import { KeibaStageView } from "./KeibaStageView";
import { request } from "../../api";
import { errMsg, run, toast } from "../../store";
import { Broadcast, Chip as HorseChip } from "../keiba/Broadcast";
import { useVenueRace, type VenueRace } from "../keiba/venueRace";
import { PHASE_LABEL } from "../keiba/director";
import type { DeepSceneProps } from "./index";

interface PrefUse {
  [pref: string]: { venues: number; cap: number; days: number; quota: number };
}

export function KeibaScene({ s, v, vkey }: DeepSceneProps) {
  const site = keibaSiteOf(v);
  const race = useVenueRace(site && (v.assets.course ?? 0) > 0 ? site.name : null);
  if (!site)
    return (
      <VTab id="map">
        <SiteForm vkey={vkey} />
      </VTab>
    );
  const today = dayOfTick(s.tick);
  const clock = timeInfo(s.tick);
  const n = (id: string) => v.assets[id] ?? 0;
  const raceDay = n("course") > 0 && isHostDay(site.days, today);
  const m = v.last?.m ?? {};
  return (
    <>
      <VTab id="map">
        <Card title={`🏇 ${site.name}`} right={<Chip tone={raceDay ? "green" : "dim"}>{raceDay ? "本日開催" : "非開催日"}</Chip>}>
          <div class="stack">
            <KeibaStageView
              live={race.frame}
              input={{ course: n("course"), stand: n("stand"), night: n("night"), food: n("food"), offtrack: n("offtrack"), stable: n("stable"), farm: n("farm"), raceDay, crowd: Math.round(m.crowd ?? 0), day: today, minute: clock.hour * 60 + clock.minute, weather: dayWeather(today).kind, event: !!v.event }}
            />
            <RaceLine race={race} />
            <p class="small dim">
              {site.pref}・年間開催 {site.days} 天・{site.turn === "left" ? "左" : "右"}回り。
              {n("course") === 0 ? "蓋好「跑道與場地」之後，主辦方才會排開催。" : raceDay ? `昨天入場 ${Math.round(m.crowd ?? 0).toLocaleString()} 人・寄養 ${n("stable") * 10} 匹。` : `平日晨操；寄養 ${n("stable") * 10} 匹、場外發售 ${n("offtrack")} 處。`}
            </p>
          </div>
        </Card>
      </VTab>
      <VTab id="tv">
        <VenueLive race={race} built={n("course") > 0} />
      </VTab>
    </>
  );
}

function SiteForm({ vkey }: { vkey: string }) {
  const [prefs, setPrefs] = useState<PrefUse | null>(null);
  const [pref, setPref] = useState("埼玉県");
  const [name, setName] = useState("");
  const [turn, setTurn] = useState("left");
  const [days, setDays] = useState("");
  useEffect(() => void request<PrefUse>("GET", "/api/keiba/prefs").then(setPrefs, (e) => toast(errMsg(e), "error")), []);
  const use = prefs?.[pref];
  const left = use ? use.quota - use.days : 0;
  const value = days || String(use ? (use.venues === 0 ? Math.ceil(use.quota / 2) : left) : 0);
  return (
    <Card title="🏇 選定競馬場用地" class="kb-site">
      <div class="stack">
      <label>
        都道府縣
        <select value={pref} onChange={(e) => (setPref((e.target as HTMLSelectElement).value), setDays(""))}>
          {PREFS.map((p) => (
            <option key={p} value={p}>{p}</option>
          ))}
        </select>
      </label>
      {use && (
        <small>
          已有 {use.venues}／{use.cap} 座・年間開催 {use.quota} 天，剩 {left} 天
        </small>
      )}
      <label>
        場名
        <input value={name} maxLength={12} placeholder="自己取名，例如「葦原」" onInput={(e) => setName((e.target as HTMLInputElement).value)} />
      </label>
      <label>
        跑道方向
        <select value={turn} onChange={(e) => setTurn((e.target as HTMLSelectElement).value)}>
          <option value="left">左回り</option>
          <option value="right">右回り</option>
        </select>
      </label>
      <label>
        一年開催天數
        <input type="number" min={12} max={left} value={value} onInput={(e) => setDays((e.target as HTMLInputElement).value)} />
      </label>
      <Btn kind="primary" disabled={!name.trim() || !use || use.venues >= use.cap || left < 12} onClick={() => void run({ type: "ventureAct", kind: vkey, action: "site", args: { pref, name: name.trim(), turn, days: Number(value) } } as never)}>
        申請許可
      </Btn>
      </div>
    </Card>
  );
}

/** 場景下方一行：現在是哪一場、到哪個階段、目前名次（和轉播的名次列同一個算法） */
function RaceLine({ race }: { race: VenueRace }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 200);
    return () => clearInterval(id);
  }, []);
  const f = race.frame();
  if (!race.view || !f) return null;
  const wait = f.t < 0 ? `・発走まで ${Math.floor(-f.t / 60)}:${String(Math.floor(-f.t % 60)).padStart(2, "0")}` : "";
  // 名次只在比賽中和確定後列出（和轉播一樣；重播、判定中不列）
  const order = f.mode === "race" ? f.horses : f.label === PHASE_LABEL.official ? f.screen : null;
  return (
    <div class="row wrap">
      <b>
        {race.view.race.no}R {race.view.race.name}
      </b>
      <span class="small dim">
        {f.label}
        {wait}
      </span>
      {order && (
        <span class="kb-order-line">
          {order.map((h) => (
            <HorseChip key={h.no} r={race.view!.runners[h.no - 1]!} small />
          ))}
        </span>
      )}
    </div>
  );
}

function VenueLive({ race, built }: { race: VenueRace; built: boolean }) {
  const { view, offset, loaded } = race;
  return (
    <Card title="📺 本場轉播" right={<Chip tone="dim">和電視轉播是同一場</Chip>}>
      {!built && <p class="small dim">蓋好「跑道與場地」之後，主辦方才會排開催。</p>}
      {built && view && <Broadcast key={view.race.id} view={view} offset={offset.current} />}
      {built && !view && <p class="small dim">{loaded ? "接下來七天沒有排到本場的開催日。" : "載入中…"}</p>}
    </Card>
  );
}
