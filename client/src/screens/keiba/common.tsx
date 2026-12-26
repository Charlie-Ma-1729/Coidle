// 競馬各分頁共用：時間格式、場次列。
import { CUTOFF_SECONDS, type KeibaBoard, type RaceSummary } from "@coidle/shared";

export const countdown = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s >= 3600 ? `${Math.floor(s / 3600)} 時間 ${Math.floor((s % 3600) / 60)} 分` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
/** 遊戲時間 HH:MM */
export const gameTime = (r: RaceSummary): string => `${String(Math.floor(r.minute / 60)).padStart(2, "0")}:${String(r.minute % 60).padStart(2, "0")}`;
export const gameDate = (day: number): string => {
  const d = new Date(day * 86_400_000);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}（${"日月火水木金土"[d.getUTCDay()]}）`;
};
export const isStakes = (r: RaceSummary): boolean => ["G1", "G2", "G3", "重賞"].includes(r.grade);
export const onSale = (r: RaceSummary, now: number): boolean => now < r.postMs - CUTOFF_SECONDS * 1000;
/** 發走後約幾毫秒這場就算跑完 */
export const RUN_MS = 200_000;
export const raceState = (r: RaceSummary, now: number): string => (onSale(r, now) ? "発売中" : now < r.postMs + RUN_MS ? "締切" : "確定");

/** 出馬表、投票、轉播上方的換場列：先選競馬場，再選 R。 */
export function RaceBar({ board, race, now, onPick }: { board: KeibaBoard; race: RaceSummary; now: number; onPick: (id: string) => void }) {
  const today = board.races.filter((r) => r.day === race.day);
  const venues = [...new Map(today.map((r) => [r.venue.id, r.venue.name])).entries()];
  const card = today.filter((r) => r.venue.id === race.venue.id).sort((a, b) => a.no - b.no);
  return (
    <div class="kb-racebar">
      <div class="kb-controls">
        {venues.map(([id, name]) => (
          <button type="button" key={id} class={id === race.venue.id ? "on" : ""} aria-pressed={id === race.venue.id} onClick={() => onPick((today.find((r) => r.venue.id === id && onSale(r, now)) ?? today.find((r) => r.venue.id === id)!).id)}>
            {name}
          </button>
        ))}
      </div>
      <div class="kb-races">
        {card.map((r) => (
          <button type="button" key={r.id} class={r.id === race.id ? "on" : ""} aria-pressed={r.id === race.id} onClick={() => onPick(r.id)}>
            <b>{r.no}R</b>
            <small>{onSale(r, now) ? gameTime(r) : raceState(r, now)}</small>
          </button>
        ))}
      </div>
    </div>
  );
}

/** 目前選的場次：每個分頁最上方都看得到，點了回出馬表 */
export function NowRace({ race, now, onOpen }: { race: RaceSummary; now: number; onOpen: () => void }) {
  return (
    <button type="button" class="kb-now" onClick={onOpen}>
      <small>
        現在選的場次・{gameDate(race.day)} {gameTime(race)} 発走・{onSale(race, now) ? `締切まで ${countdown(race.postMs - CUTOFF_SECONDS * 1000 - now)}` : raceState(race, now)}
      </small>
      <span>
        <strong>
          {race.venue.name} {race.no}R
        </strong>{" "}
        {isStakes(race) && <i class="kb-grade">{race.grade}</i>} {race.name}
      </span>
      <small>
        {race.surface === "turf" ? "芝" : "ダート"}
        {race.distance}m・{race.runners}頭
      </small>
    </button>
  );
}
