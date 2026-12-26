// 行事曆（七天的開催與大賽）與賽程（某一天某個場的每一場）。
import { useState } from "preact/hooks";
import type { KeibaBoard, RaceSummary } from "@coidle/shared";
import { toggleReminder, type Reminder } from "./reminders";
import { gameDate, gameTime, isStakes, raceState } from "./common";

const daysOf = (board: KeibaBoard): number[] => [...new Set(board.races.map((r) => r.day))].sort((a, b) => a - b);

export function Calendar({ board, now, selected, marked, onMark, onOpen }: { board: KeibaBoard; now: number; selected: string | null; marked: Reminder[]; onMark: (next: Reminder[]) => void; onOpen: (id: string) => void }) {
  return (
    <div class="kb-calendar">
      {daysOf(board).map((day) => {
        const races = board.races.filter((r) => r.day === day);
        const venues = [...new Map(races.map((r) => [r.venue.id, r.venue])).values()];
        return (
          <section key={day}>
            <h3>{gameDate(day)}</h3>
            <p class="gov-note">{venues.map((v) => `${v.name}（${v.kind === "central" ? "中央" : "地方"}${v.night ? "・ナイター" : ""}）`).join("・")}</p>
            {races.filter(isStakes).map((r) => {
              const on = marked.some((x) => x.id === r.id);
              return (
                <div class="kb-big" key={r.id}>
                  <button type="button" class={`kb-row ${r.id === selected ? "on" : ""}`} onClick={() => onOpen(r.id)}>
                    <i class="kb-grade">{r.grade}</i>
                    <span>
                      {r.name}
                      <small>
                        {r.venue.name} {r.no}R {gameTime(r)}
                      </small>
                    </span>
                  </button>
                  {r.postMs > now && (
                    <button type="button" class="kb-row" aria-pressed={on} title="パドック開始時提醒" onClick={() => onMark(toggleReminder({ id: r.id, label: `${r.venue.name} ${r.name}`, postMs: r.postMs }))}>
                      {on ? "🔔" : "🔕"}
                    </button>
                  )}
                </div>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}

export function RaceList({ board, now, race, onOpen }: { board: KeibaBoard; now: number; race: RaceSummary | undefined; onOpen: (id: string) => void }) {
  const days = daysOf(board);
  const [day, setDay] = useState(race?.day ?? days[0]!);
  const venues = [...new Map(board.races.filter((r) => r.day === day).map((r) => [r.venue.id, r.venue])).values()];
  const [venue, setVenue] = useState(race?.venue.id ?? "");
  const current = venues.find((v) => v.id === venue) ?? venues[0];
  return (
    <div>
      <div class="kb-controls">
        {days.map((d) => (
          <button type="button" key={d} class={d === day ? "on" : ""} onClick={() => setDay(d)}>
            {gameDate(d)}
          </button>
        ))}
      </div>
      <div class="kb-controls">
        {venues.map((v) => (
          <button type="button" key={v.id} class={v.id === current?.id ? "on" : ""} onClick={() => setVenue(v.id)}>
            {v.name}
          </button>
        ))}
      </div>
      <div class="kb-list">
        {board.races
          .filter((r) => r.day === day && r.venue.id === current?.id)
          .sort((a, b) => a.no - b.no)
          .map((r) => (
            <button type="button" key={r.id} class={`kb-row ${r.id === race?.id ? "on" : ""}`} aria-current={r.id === race?.id} onClick={() => onOpen(r.id)}>
              <b>{r.no}R</b>
              <span>
                {isStakes(r) && <i class="kb-grade">{r.grade}</i>} {r.name}
                <small>
                  {gameTime(r)} 発走・{r.surface === "turf" ? "芝" : "ダート"}
                  {r.distance}m・{r.runners}頭
                </small>
              </span>
              <em>{raceState(r, now)}</em>
            </button>
          ))}
      </div>
    </div>
  );
}
