import { LEVELS, weatherSummary, zoneOfSite, type DayWeather, type Weather } from "@coidle/shared";
import { Meter } from "../components/ui";
import { moneyShort, pct } from "../format";
import { state } from "../store";
import { CalendarCard } from "./CalendarCard";
import { Icon } from "./Icon";
import { forecastAdvice, forecastText, weatherGlyph, weatherLabel } from "./weatherUi";

/** 口碑有什麼用、怎麼升降（給新手看，預設收起） */
export function RepHelp() {
  return (
    <details class="small dim" data-testid="rep-help">
      <summary>🏮 口碑有什麼用？</summary>
      <ul style={{ margin: "4px 0 0", paddingLeft: "1.2em" }}>
        <li>
          <b>直接決定客流</b>：口碑 0 時客人只有基本量的 4 成，50 是 1 倍，100 是 1.6 倍。觀光客看「觀光熱度」、在地常客看「在地口碑」，上班族、家庭、學生、情侶看兩者平均。
        </li>
        <li>
          <b>怎麼升降</b>：每位買了東西的客人，滿意度（品質、價格合理、新鮮、乾淨、設備）高於 50 就把口碑往上推、低於 50 往下拉；缺貨走掉、太貴、太髒、設備老舊都會拖累，太久沒客人也會被淡忘。
        </li>
        <li>
          <b>也是升級條件</b>：升級要「累計營收」和「口碑平均」同時達標。
        </li>
        <li>怎麼做：維持貨源、定價別超過參考價太多、保持清潔與設備、多開不同業態，口碑自然上升。</li>
      </ul>
    </details>
  );
}

/** 商場評鑑（星級）有什麼用（給新手看，預設收起） */
export function RatingHelp() {
  return (
    <details class="small dim" data-testid="rating-help">
      <summary>⭐ 評鑑有什麼用？</summary>
      <ul style={{ margin: "4px 0 0", paddingLeft: "1.2em" }}>
        <li>
          <b>是你的總成績單</b>（0～100 分，每 20 分一顆星）：商場等級 35、整體口碑 25、稽查合規 10、成就 15、規模與多樣性 15。
        </li>
        <li>
          <b>用在排名</b>：世界名錄的排名、每季賽季的名次（前三名有獎金，其他有營收的商場有參加獎）都看這個分數，其他玩家與對手商場也看得到。
        </li>
        <li>
          <b>不直接增加客人</b>：真正決定客流的是「口碑」，星星只是把你各方面的表現合成一個分數。想拉高就看下面各項的建議。
        </li>
      </ul>
    </details>
  );
}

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
      <RepHelp />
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
        {state.value && <CalendarCard tick={state.value.tick} zone={zoneOfSite(state.value.site)} />}
        <StatusMeters />
        <button class="st-btn" style={{ justifyContent: "center" }} onClick={props.onMore}>
          看財務明細
        </button>
      </div>
    </div>
  );
}
