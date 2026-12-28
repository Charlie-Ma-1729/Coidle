// 賽馬事業的分頁：場內（轉播）、看台、廄舍、牧場、停車接駁。「館內」剖面在 screens/cutaway。
import { orderedOf } from "@coidle/shared";
import { useEffect, useState } from "preact/hooks";
import { PREFS, keibaSiteOf } from "@coidle/shared";
import { Card, Btn } from "../../components/ui";
import { VTab } from "../../components/VTabs";
import { request } from "../../api";
import { errMsg, run, toast } from "../../store";
import { VenuePage } from "./keiba/VenuePage";
import { KeibaHelp } from "./keiba/Help";
import { FarmPage, ParkPage, StablePage, StandPage } from "./keiba/Rooms";
import type { DeepSceneProps } from "./index";

interface PrefUse {
  [pref: string]: { venues: number; cap: number; days: number; quota: number };
}

export function KeibaScene(p: DeepSceneProps) {
  const { s, v, vkey } = p;
  const site = keibaSiteOf(v);
  if (!site)
    return (
      <VTab id="map">
        <SiteForm vkey={vkey} />
        <Card title="❓ 第一次經營賽馬場">
          <KeibaHelp v={v} />
        </Card>
      </VTab>
    );
  const course = p.spec.assets.find((a) => a.id === "course")!;
  return (
    <>
      <VTab id="map">
        {(v.assets.course ?? 0) > 0 ? (
          <VenuePage name={site.name} />
        ) : (
          <Card title={`🏟️ ${site.name}`}>
            <div class="stack">
              <p class="small dim">蓋好跑道與場地之後，主辦方才會排開賽。</p>
              <Btn kind="primary" disabled={(v.cash ?? s.funds) < course.cost || orderedOf(v, "a:course") > 0} onClick={() => run({ type: "ventureOps", kind: vkey, assets: { course: 1 } }, "跑道蓋好了")}>
                蓋跑道與場地
              </Btn>
            </div>
          </Card>
        )}
        {!(v.assets.course ?? 0) && (
          <Card title="❓ 第一次經營賽馬場">
            <KeibaHelp v={v} />
          </Card>
        )}
      </VTab>
      <VTab id="stand">
        <StandPage {...p} />
      </VTab>
      <VTab id="stable">
        <StablePage {...p} />
      </VTab>
      <VTab id="farm">
        <FarmPage {...p} />
      </VTab>
      <VTab id="food">
        <p class="small dim">蓋好跑道之後，攤位街會出現在園區。</p>
      </VTab>
      <VTab id="park">
        <ParkPage {...p} />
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
    <Card title="🏇 選定賽馬場用地" class="kb-site">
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
          已有 {use.venues}／{use.cap} 座・全年開賽 {use.quota} 天，剩 {left} 天
        </small>
      )}
      <label>
        場名
        <input value={name} maxLength={12} placeholder="自己取名，例如「葦原」" onInput={(e) => setName((e.target as HTMLInputElement).value)} />
      </label>
      <label>
        跑道方向
        <select value={turn} onChange={(e) => setTurn((e.target as HTMLSelectElement).value)}>
          <option value="left">左向跑道</option>
          <option value="right">右向跑道</option>
        </select>
      </label>
      <label>
        一年開賽天數
        <input type="number" min={12} max={left} value={value} onInput={(e) => setDays((e.target as HTMLInputElement).value)} />
      </label>
      <Btn kind="primary" disabled={!name.trim() || !use || use.venues >= use.cap || left < 12} onClick={() => void run({ type: "ventureAct", kind: vkey, action: "site", args: { pref, name: name.trim(), turn, days: Number(value) } } as never)}>
        申請許可
      </Btn>
      </div>
    </Card>
  );
}
