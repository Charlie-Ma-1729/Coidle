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

/** 目前選的場次：同一場地當天的 1R…，像投票畫面上方那一排 */
export function RaceBar({ board, race, now, onPick }: { board: KeibaBoard; race: RaceSummary; now: number; onPick: (id: string) => void }) {
  const card = board.races.filter((r) => r.day === race.day && r.venue.id === race.venue.id).sort((a, b) => a.no - b.no);
  return (
    <div class="kb-racebar">
      <p>
        <b>
          {gameDate(race.day)} {race.venue.name} {race.no}R
        </b>{" "}
        {isStakes(race) && <i class="kb-grade">{race.grade}</i>} {race.name}
        <small>
          {race.surface === "turf" ? "芝" : "ダート"}
          {race.distance}m・{race.runners}頭・{gameTime(race)} 発走・
          {onSale(race, now) ? `締切まで ${countdown(race.postMs - CUTOFF_SECONDS * 1000 - now)}` : raceState(race, now)}
        </small>
      </p>
      <div class="kb-controls">
        {card.map((r) => (
          <button type="button" key={r.id} class={r.id === race.id ? "on" : ""} onClick={() => onPick(r.id)}>
            {r.no}R
          </button>
        ))}
      </div>
    </div>
  );
}
