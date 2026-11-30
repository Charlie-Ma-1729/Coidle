import { LEVELS, weatherSummary, type DayWeather, type Weather } from "@coidle/shared";
import { Meter } from "../components/ui";
import { moneyShort, pct } from "../format";
import { state } from "../store";
import { CalendarCard } from "./CalendarCard";
import { Icon } from "./Icon";
import { forecastAdvice, forecastText, weatherGlyph, weatherLabel } from "./weatherUi";

/** 口碑、觀光熱度、清潔、設備、升級進度。財務頁與 HUD 的狀態面板共用。 */
export function StatusMeters() {
  const s = state.value;
  if (!s) return null;
  const next = LEVELS.find((l) => l.level === s.level + 1);
  const lvlProgress = next ? Math.min(100, (s.totalRevenue / next.minRevenue) * 100) : 100;
  const avg = (s.localRep + s.touristHeat) / 2;
  const revOk = !!next && s.totalRevenue >= next.minRevenue;
  const avgOk = !!next && avg >= next.minIndexAvg;
  return (
    <div class="stack">
      <Meter label="🏮 在地口碑" value={s.localRep} hint={s.localRep.toFixed(1)} tone="pink" />
      <Meter label="🧳 觀光熱度" value={s.touristHeat} hint={s.touristHeat.toFixed(1)} tone="cyan" />
      <Meter label="🧹 清潔" value={s.cleanliness} hint={pct(s.cleanliness)} />
      <Meter label="🔧 設備" value={s.equipment} hint={pct(s.equipment)} />
      <Meter
        label={`⭐ 口碑平均（在地口碑＋觀光熱度）÷ 2${next ? `・升級需 ≥ ${next.minIndexAvg}` : ""}`}
        value={avg}
        hint={`${avg.toFixed(1)}${next ? (avg >= next.minIndexAvg ? " ✓" : `（還差 ${(next.minIndexAvg - avg).toFixed(1)}）`) : ""}`}
        tone={next && avg < next.minIndexAvg ? "pink" : "green"}
      />
      {next && (
        <>
          <Meter label={`⬆ 升級到 Lv.${next.level}：累計營收 ${moneyShort(s.totalRevenue)}／${moneyShort(next.minRevenue)}`} value={lvlProgress} hint={revOk ? "✓" : pct(lvlProgress)} tone="amber" />
          <p class="small dim">
            {revOk && avgOk ? "兩項條件都達成了，下次日結算就會升級。" : `升級要「累計營收」和「口碑平均」同時達標：營收${revOk ? "已達標 ✓" : "還沒到"}、口碑平均${avgOk ? "已達標 ✓" : `還差 ${(next.minIndexAvg - avg).toFixed(1)}`}。升級只在每天日結算時判定。`}
          </p>
        </>
      )}
    </div>
  );
}

/** 點 HUD 資金後展開的小面板 */
/** 今天的天氣、對生意的影響，以及（有客流預測科技時）明日預報 */
export function WeatherCard(props: { weather: Weather; tomorrow: DayWeather | null }) {
  const advice = props.tomorrow ? forecastAdvice(props.tomorrow) : null;
  return (
    <div class="st-weather-card">
      <div class="st-weather-now">
        <Icon name={weatherGlyph(props.weather)} size={3} />
        <div>
          <b>{weatherLabel(props.weather)}</b>
          <p class="small dim">{weatherSummary(props.weather)}</p>
        </div>
      </div>
      {props.tomorrow ? (
        <p class="small">
          <b>明日預報：</b>
          {forecastText(props.tomorrow)}
          {advice && <span class="dim">　{advice}</span>}
        </p>
      ) : (
        <p class="small dim">研發「客流預測」科技後，可以提前一天看到天氣預報。</p>
      )}
    </div>
  );
}

export function StatusPopover(props: { onClose: () => void; onMore: () => void; weather?: Weather; tomorrow?: DayWeather | null }) {
  return (
    <div class="st-pop st-status st-panel" role="dialog" aria-label="商場狀態">
      <div class="st-pop-head">
        <h3>商場狀態</h3>
        <button class="st-btn sq" onClick={props.onClose} aria-label="關閉">
          ✕
        </button>
      </div>
      <div class="st-pop-body">
        {props.weather && <WeatherCard weather={props.weather} tomorrow={props.tomorrow ?? null} />}
        {state.value && <CalendarCard tick={state.value.tick} />}
        <StatusMeters />
        <button class="st-btn" style={{ justifyContent: "center" }} onClick={props.onMore}>
          看財務明細
        </button>
      </div>
    </div>
  );
}
