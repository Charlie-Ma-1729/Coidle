// 競馬事業的場景：選定用地；之後播自己場地的比賽——和電視轉播是同一場、同一個元件。
import { useEffect, useRef, useState } from "preact/hooks";
import { PREFS, keibaSiteOf, type KeibaBoard, type RaceView } from "@coidle/shared";
import { request } from "../../api";
import { errMsg, run, toast } from "../../store";
import { Broadcast } from "../keiba/Broadcast";
import type { DeepSceneProps } from "./index";

interface PrefUse {
  [pref: string]: { venues: number; cap: number; days: number; quota: number };
}

export function KeibaScene({ v, vkey }: DeepSceneProps) {
  const site = keibaSiteOf(v);
  return site ? <VenueLive name={site.name} pref={site.pref} days={site.days} built={(v.assets.course ?? 0) > 0} /> : <SiteForm vkey={vkey} />;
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
    <section class="gov-card">
      <strong>選定競馬場用地</strong>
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
      <button type="button" disabled={!name.trim() || !use || use.venues >= use.cap || left < 12} onClick={() => void run({ type: "ventureAct", kind: vkey, action: "site", args: { pref, name: name.trim(), turn, days: Number(value) } } as never)}>
        申請許可
      </button>
    </section>
  );
}

function VenueLive({ name, pref, days, built }: { name: string; pref: string; days: number; built: boolean }) {
  const [view, setView] = useState<RaceView | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const offset = useRef(0);
  useEffect(() => {
    let id: string | null = null;
    const load = async () => {
      try {
        const board = await request<KeibaBoard>("GET", "/api/keiba");
        const race = board.races.find((r) => r.venue.name === name && r.postMs + 200_000 > board.nowMs);
        id = race?.id ?? null;
        setNext(id);
        if (!id) return setView(null);
        const v = await request<RaceView>("GET", `/api/keiba/race/${id}`);
        offset.current = v.nowMs - Date.now();
        setView(v);
      } catch {
        /* 下一輪再試 */
      }
    };
    void load();
    const timer = setInterval(() => void load(), 4000);
    return () => clearInterval(timer);
  }, [name]);
  return (
    <section>
      <p>
        <strong>🏇 {name}</strong>（{pref}・年間 {days} 天）
      </p>
      {!built && <p class="empty">蓋好「跑道與場地」之後，主辦方才會排開催。</p>}
      {built && view && <Broadcast key={view.race.id} view={view} offset={offset.current} />}
      {built && !view && <p class="empty">{next ? "載入中…" : "接下來七天沒有排到本場的開催日。"}</p>}
    </section>
  );
}
