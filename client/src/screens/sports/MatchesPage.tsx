// 球賽轉播（「個人財務」視窗的分頁）：每一場都在遊戲時間同步直播，播完可重播；不開放投注。
import { useEffect, useRef, useState } from "preact/hooks";
import { ymdOfDay, type Sport, type SportsAirItem, type SportsAirList, type SportsAirMatch } from "@coidle/shared";
import { Btn } from "../../components/ui";
import { request } from "../../api";
import { errMsg, toast } from "../../store";
import { Broadcast } from "../deep/sports/Broadcast";
import "../deep/sports/sports.css";

const dateText = (day: number): string => {
  const { m, d } = ymdOfDay(day);
  return `${m}/${d}`;
};
const SPORTS: [Sport, string][] = [["baseball", "⚾ 棒球"], ["soccer", "⚽ 足球"]];

type State = "live" | "next" | "done";
const stateOf = (m: { startMs: number; endMs: number }, now: number): State => (now < m.startMs ? "next" : now < m.endMs ? "live" : "done");
const waitText = (ms: number): string => `${Math.max(1, Math.ceil(ms / 60_000))} 分鐘後開播`;
const hourText = (h: number): string => `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;

/** 沒有指定時看哪一場：直播中的焦點 → 最近播完的焦點 → 下一場焦點 */
export function defaultMatch(list: SportsAirItem[], now: number): SportsAirItem | undefined {
  const tops = [...list].sort((a, b) => Number(b.top) - Number(a.top));
  return (
    tops.find((m) => stateOf(m, now) === "live") ??
    [...tops].filter((m) => stateOf(m, now) === "done").sort((a, b) => b.day - a.day || Number(b.top) - Number(a.top))[0] ??
    tops[0]
  );
}

export function MatchesPanel() {
  const [list, setList] = useState<SportsAirList | null>(null);
  const [sport, setSport] = useState<Sport>("baseball");
  const [picked, setPicked] = useState<number | null>(null);
  const [match, setMatch] = useState<SportsAirMatch | null>(null);
  const [fast, setFast] = useState(false);
  const [, setTick] = useState(0);
  /** 伺服器時間減本機時間 */
  const offset = useRef(0);

  const load = () =>
    request<SportsAirList>("GET", "/api/sports/live").then(
      (l) => {
        offset.current = l.nowMs - Date.now();
        setList(l);
      },
      (e) => toast(errMsg(e), "error"),
    );
  useEffect(() => {
    void load();
    const reload = setInterval(() => void load(), 30_000);
    // 開播、結束的狀態要自己換
    const clock = setInterval(() => setTick((n) => n + 1), 5_000);
    return () => {
      clearInterval(reload);
      clearInterval(clock);
    };
  }, []);

  const now = Date.now() + offset.current;
  const all = (list?.matches ?? []).filter((m) => m.sport === sport);
  const sel = all.find((m) => m.id === picked) ?? defaultMatch(all, now);
  const state = sel ? stateOf(sel, now) : null;
  const started = state !== "next";

  // 開播那一刻要重抓：開賽前伺服器不給事件
  useEffect(() => {
    if (!sel) return;
    let gone = false;
    request<SportsAirMatch>("GET", `/api/sports/live/${sel.id}`).then(
      (m) => !gone && setMatch(m),
      (e) => toast(errMsg(e), "error"),
    );
    return () => void (gone = true);
  }, [sel?.id, started]);

  if (!list) return <p class="small dim">讀取中…</p>;
  const shown = match && sel && match.id === sel.id ? match : null;

  return (
    <div class="sp-cast">
      <div class="row sp-wrap">
        {SPORTS.map(([id, label]) => (
          <Btn
            key={id}
            small
            kind={sport === id ? "primary" : "ghost"}
            onClick={() => {
              setSport(id);
              setPicked(null);
            }}
          >
            {label}
          </Btn>
        ))}
        <span class="small dim">每一場都在遊戲時間同步直播，播完可重播。</span>
      </div>
      {!sel ? (
        <p class="small dim">最近還沒有比賽。有比賽的遊戲日會列在這裡。</p>
      ) : (
        <>
          <Broadcast
            data={{
              mode: sport === "baseball" ? "bb" : "sc",
              match: shown && started ? shown : null,
              us: sel.homeName,
              fast: state === "done" && fast,
              // 換算成本機時間
              ...(state === "live" ? { live: { start: Math.round((sel.startMs - offset.current) / 1000) * 1000, end: Math.round((sel.endMs - offset.current) / 1000) * 1000 } } : {}),
            }}
          />
          {state === "next" && (
            <div class="sp-caption">
              <b>{sel.homeName} 對 {sel.awayName}</b>
              <span>{hourText(sel.hour)} 開打，{waitText(sel.startMs - now)}</span>
            </div>
          )}
          <div class="row sp-wrap">
            {state === "done" && <Btn small kind={fast ? "primary" : "ghost"} onClick={() => setFast(!fast)}>⏩ 快轉看精華</Btn>}
            {state === "live" && <span class="sp-live">● 直播中</span>}
            <span class="small">{sel.label}{shown && started ? `｜觀眾 ${shown.gate.toLocaleString()} 人${shown.rain ? "｜🌧️ 雨戰" : ""}${shown.night ? "｜🌙 夜間照明" : ""}` : ""}</span>
          </div>
          <div class="sp-picks">
            {[...all]
              .sort((a, b) => b.day - a.day || Number(b.top) - Number(a.top) || a.hour - b.hour || a.id - b.id)
              .map((m) => {
                const st = stateOf(m, now);
                return (
                  <button key={m.id} type="button" class={`sp-pick${m.id === sel.id ? " on" : ""}`} aria-pressed={m.id === sel.id} onClick={() => setPicked(m.id)}>
                    <small>
                      {dateText(m.day)} {hourText(m.hour)}　{m.label}
                      {m.top ? "　⭐ 焦點" : ""}
                      {st === "live" ? <b class="sp-live">　● 直播中</b> : st === "next" ? `　${waitText(m.startMs - now)}` : ""}
                    </small>
                    {/* 不寫比分，免得爆雷 */}
                    <span>{m.homeName} 對 {m.awayName}</span>
                  </button>
                );
              })}
          </div>
        </>
      )}
    </div>
  );
}
