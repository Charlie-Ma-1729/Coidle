// 場內：自家賽馬場的轉播、行事曆與賽程、出馬表和馬匹、投注情況。買馬票仍在「個人財務 → 賽馬」。
import { useEffect, useRef, useState } from "preact/hooks";
import { BET_TYPES, type KeibaBoard, type RaceView } from "@coidle/shared";
import { request } from "../../../api";
import { money } from "../../../format";
import { errMsg, toast } from "../../../store";
import { Broadcast, Chip } from "../../keiba/Broadcast";
import { RaceCard } from "../../keiba/Card";
import { Horses } from "../../keiba/Horses";
import { RUN_MS, gameDate, gameNow, gameTime, raceState } from "../../keiba/common";

const PAGES = [["live", "轉播"], ["schedule", "賽程"], ["card", "出馬表"], ["horses", "馬匹"], ["bets", "投注"]] as const;
type Page = (typeof PAGES)[number][0];

export function VenuePage({ name }: { name: string }) {
  const [page, setPage] = useState<Page>("live");
  const [board, setBoard] = useState<KeibaBoard | null>(null);
  const [view, setView] = useState<RaceView | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [horse, setHorse] = useState<number | null>(null);
  const [, setTick] = useState(0);
  const offset = useRef(0);

  const races = board?.races.filter((r) => r.venue.name === name) ?? [];
  const now = Date.now() + offset.current;
  // 沒有手動選就跟著現在這一場
  const race = races.find((r) => r.id === selected) ?? races.find((r) => r.postMs + RUN_MS > now) ?? races[races.length - 1];

  useEffect(() => {
    const load = () =>
      request<KeibaBoard>("GET", "/api/keiba").then((b) => {
        offset.current = b.nowMs - Date.now();
        setBoard(b);
      }, (e) => toast(errMsg(e), "error"));
    void load();
    const id = setInterval(() => void load(), 30_000);
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => {
      clearInterval(id);
      clearInterval(t);
    };
  }, []);
  useEffect(() => {
    if (!race) return;
    const load = () => request<RaceView>("GET", `/api/keiba/race/${race.id}`).then(setView, () => {});
    void load();
    const id = setInterval(() => void load(), 4000);
    return () => clearInterval(id);
  }, [race?.id]);

  if (!board) return <p class="empty">載入中…</p>;
  if (!race) return <p class="empty">這七天沒有排到開賽日。</p>;
  const current = view && view.race.id === race.id ? view : null;
  const pick = (id: string, to: Page = "live") => {
    setSelected(id);
    setPage(to);
  };
  const days = [...new Set(races.map((r) => r.day))];

  return (
    <div class="stack kv">
      <div class="kb-now">
        <small class="kb-clock">
          <span>
            現在時間 <b>{gameNow(race, now)}</b>
          </span>
        </small>
        <strong>
          {gameDate(race.day)} {race.no}R {race.name}
        </strong>
        <small>
          {gameTime(race)} 起跑・{raceState(race, now)}・{race.surface === "turf" ? "草地" : "泥地"}
          {race.distance}m・{race.runners}頭
        </small>
      </div>
      <nav class="zones" role="tablist">
        {PAGES.map(([id, label]) => (
          <button type="button" role="tab" key={id} aria-selected={page === id} class={`zone-tab${page === id ? " on" : ""}`} onClick={() => setPage(id)}>
            {label}
          </button>
        ))}
      </nav>
      {page === "live" && (current ? <Broadcast key={race.id} view={current} offset={offset.current} /> : <p class="empty">載入中…</p>)}
      {page === "schedule" &&
        days.map((day) => (
          <div key={day} class="stack">
            <h4>{gameDate(day)}</h4>
            <div class="kb-races">
              {races.filter((r) => r.day === day).map((r) => (
                <button type="button" key={r.id} class={r.id === race.id ? "on" : ""} aria-pressed={r.id === race.id} onClick={() => pick(r.id)}>
                  <b>{r.no}R</b>
                  <small>{r.postMs + RUN_MS > now ? gameTime(r) : "確定"}</small>
                  <small>{r.name}</small>
                </button>
              ))}
            </div>
          </div>
        ))}
      {page === "card" && (current ? <RaceCard key={race.id} view={current} onHorse={(id) => (setHorse(id), setPage("horses"))} /> : <p class="empty">載入中…</p>)}
      {page === "horses" && <Horses horse={horse} onPick={setHorse} onRace={(id) => (races.some((r) => r.id === id) ? pick(id, "card") : toast("那一場不在本場這七天的賽程裡", "info"))} />}
      {page === "bets" && current && <Sales view={current} />}
    </div>
  );
}

/** 本場投注情況：只有彙總，看不到是誰買的 */
function Sales({ view }: { view: RaceView }) {
  const rows = view.runners.map((r, i) => ({ r, odds: view.winOdds[i]! })).sort((a, b) => a.odds - b.odds);
  return (
    <div class="stack">
      <div class="kv-grid">
        <div>
          <small class="dim">本場馬票銷售</small>
          <b>{money(view.sales.total)}</b>
        </div>
        {view.sales.byType.map((s) => (
          <div key={s.type}>
            <small class="dim">{BET_TYPES[s.type].label}</small>
            <b>{money(s.stake)}</b>
          </div>
        ))}
      </div>
      <h4>單勝賠率（人氣順）</h4>
      {rows.map(({ r, odds }, i) => (
        <div class="kv-odds" key={r.no}>
          <span>{i + 1}</span>
          <Chip r={r} small />
          <em>{r.name}</em>
          <b>{odds.toFixed(1)}</b>
        </div>
      ))}
    </div>
  );
}
