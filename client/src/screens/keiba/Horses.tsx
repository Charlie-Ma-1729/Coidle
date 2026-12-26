// 馬匹資料庫：搜尋名冊、看一匹馬的血統、調教師與戰績。
import { useEffect, useState } from "preact/hooks";
import type { HorseProfile, HorseRecord, HorseSummary } from "@coidle/shared";
import { request } from "../../api";
import { errMsg, toast } from "../../store";
import { gameDate } from "./common";

export const COAT_NAMES = ["鹿毛", "栗毛", "黑鹿毛", "青鹿毛", "灰毛", "深栗毛"];
export const recordText = ([runs, w, s, t]: HorseRecord): string => (runs ? `${runs}戰${w}勝（${w}-${s}-${t}-${runs - w - s - t}）` : "未出賽");
const baseName = (b: string): string => (b === "central" ? "中央" : "地方");
const time = (s: number): string => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;

export function Horses({ horse, onPick, onRace }: { horse: number | null; onPick: (id: number | null) => void; onRace: (id: string) => void }) {
  return horse === null ? <Search onPick={onPick} /> : <Profile id={horse} onBack={() => onPick(null)} onRace={onRace} />;
}

function Search({ onPick }: { onPick: (id: number) => void }) {
  const [q, setQ] = useState("");
  const [list, setList] = useState<HorseSummary[] | null>(null);
  useEffect(() => {
    const id = setTimeout(() => void request<HorseSummary[]>("GET", `/api/keiba/horses?q=${encodeURIComponent(q)}`).then(setList, (e) => toast(errMsg(e), "error")), 250);
    return () => clearTimeout(id);
  }, [q]);
  return (
    <div>
      <input type="search" class="kb-search" placeholder="用馬名、調教師或父馬搜尋" aria-label="搜尋馬匹" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
      {!list ? (
        <p class="empty">載入中…</p>
      ) : list.length === 0 ? (
        <p class="empty">找不到。</p>
      ) : (
        <div class="kb-list">
          {list.map((h) => (
            <button type="button" class="kb-row" key={h.id} onClick={() => onPick(h.id)}>
              <span>
                {h.name}
                <small>
                  {h.sexAge}・{baseName(h.base)}・{h.trainer} 廄舍
                </small>
              </span>
              <em>{recordText(h.record)}</em>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Profile({ id, onBack, onRace }: { id: number; onBack: () => void; onRace: (id: string) => void }) {
  const [h, setH] = useState<HorseProfile | null>(null);
  useEffect(() => void request<HorseProfile>("GET", `/api/keiba/horse/${id}`).then(setH, (e) => toast(errMsg(e), "error")), [id]);
  return (
    <div>
      <button type="button" class="kb-row" onClick={onBack}>
        ← 回馬匹清單
      </button>
      {!h ? (
        <p class="empty">載入中…</p>
      ) : (
        <>
          <h3>{h.name}</h3>
          <dl class="kb-detail">
            {(
              [
                ["性別年齡・毛色", `${h.sexAge}・${COAT_NAMES[h.coat] ?? "-"}`],
                ["所屬", baseName(h.base)],
                ["調教師", h.trainer],
                ["父", h.sire],
                ["母", h.dam],
                ["外祖父", h.damsire],
                ["生涯成績", recordText(h.record)],
              ] as const
            ).map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          <h3>戰績</h3>
          {h.runs.length === 0 && <p class="gov-note">還沒出賽過。</p>}
          <div class="kb-list">
            {h.runs.map((r) => (
              <button type="button" class="kb-row" key={r.raceId} onClick={() => onRace(r.raceId)}>
                <b class={`kb-finish f${r.finish}`}>{r.finish}名</b>
                <span>
                  {r.name}
                  <small>
                    {gameDate(r.day)} {r.venue} {r.no}R・{r.surface === "turf" ? "草地" : "ダ"}
                    {r.distance}m・{r.runners}頭
                  </small>
                  <small>
                    {r.jockey}・{r.weight}kg・{time(r.time)}
                  </small>
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
