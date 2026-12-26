import { useEffect, useState } from "preact/hooks";
import { TrollScalePick } from "../ui/TrollScalePick";
import {
  CATEGORY_BY_ID,
  upkeepCostPerDay,
  upkeepLevel,
  upkeepManual,
  upkeepNeed,
  upkeepStaff,
  upkeepTarget,
  UPKEEP,
  type UpkeepKind,
  INSPECTIONS,
  INTERACT_MAX_LAG_TICKS,
  OUTCOME_INFO,
  REAL_HOURS_PER_GAME_DAY,
  RESERVE_UPKEEP_PER_DAY,
  SPEED_PRESETS,
  TICKS_PER_DAY,
  UTILITIES_PER_DAY,
  hourlyTraffic,
  hourLabel,
  inspectionScore,
  isHourOpen,
  isPaused,
  MAX_CLOSE_HOUR,
  MIN_OPEN_SPAN,
  validHours,
  laborCostFactor,
  presetOfSpeed,
  techFx,
  timeInfo,
  WEATHER_NAMES, weatherName,
  calendarTrafficAverage,
  dayWeather,
  weatherAt,
  zoneOfSite,
  weatherNow,
  weatherTrafficAverage,
  PRICE_TOLERANCE,
  ZONES, UNDERCURRENT, ROWDY_MIN_LEVEL, GUARD_COUNT, GUARDS, guardOf, SMEAR_MIN_LEVEL, PR_DEPTS, prOf, INTEL_DEPTS, intelOf, TROLL_MIN_LEVEL, TROLL_SCALES, type TrollScale, LEGAL_DEPTS, legalOf, DISCLOSE_COST, trollCost, SMUGGLE_MIN_LEVEL, SMUGGLE, TAX_MIN_LEVEL, EVASION, ACCT_DEPTS, TIES_MIN_LEVEL, TIE_FEE, gangFee, dayOfTick, hoursOn, siteOf } from "@coidle/shared";
import { CalendarCard } from "../ui/CalendarCard";
import { ConceptCard } from "../ui/ConceptCard";
import { FacilityCard } from "../ui/FacilityCard";
import { forecastAdvice, forecastText } from "../ui/weatherUi";
import { DeviceCard } from "../components/DeviceCard";
import { NotifyCard } from "../components/NotifyCard";
import { InspectionCard } from "../components/InspectionCard";
import { ExitCard } from "../components/ExitCard";
import { SiteCard } from "../components/SiteCard";
import { Btn, Card, Chip, Field, Meter } from "../components/ui";
import { lagText, money } from "../format";
import { api } from "../api";
import { mallId, run, setClock, state, toast } from "../store";
import { fullTimeText, lagDetail, lagNow, serverExtraMinutes, serverTickNow, shownSpeed, speedLocked, useLiveExtra, useTicker } from "../serverTime";
import { confirmThen } from "../components/ConfirmHost";



/** 時間與自動暫停設定（HUD 只放暫停／繼續，其餘進階項目收在設定視窗） */
export function TimeSettings() {
  useTicker(2000); // 時間逐分鐘走（真實約每 10 秒 1 分鐘），不用等 5 秒才更新
  const s = state.value;
  const extra = useLiveExtra(s); // 必須在 early return 之前呼叫（hook 順序）
  if (!s) return null;
  const clock = s.clock;
  const manualPaused = clock.holds.manual;
  const locked = speedLocked(s);
  const activePreset = presetOfSpeed(shownSpeed(s));
  const lag = lagNow(s);
  const serverTick = serverTickNow(s);
  const syncChip = isPaused(clock) ? "⏸ 已暫停" : lag > TICKS_PER_DAY / 12 ? `⏩ 追趕中・落後 ${lagText(lag)}` : `已同步・${REAL_HOURS_PER_GAME_DAY} 小時＝1 日`;
  return (
        <Card title="⏱ 時間" right={<Chip tone={isPaused(clock) || lag > TICKS_PER_DAY / 12 ? "amber" : "green"}>{syncChip}</Chip>}>
          <div class="stack">
            <div class="time-compare">
              {serverTick === null ? (
                <div>
                  <span>商場時間</span>
                  <b>{fullTimeText(s.tick, extra)}</b>
                  <small>測試商場：不受伺服器基準時間限制</small>
                </div>
              ) : (
                <>
                  <div>
                    <span>伺服器時間</span>
                    <b>{fullTimeText(serverTick, serverExtraMinutes(s))}</b>
                  </div>
                  <div>
                    <span>你的商場</span>
                    <b>{fullTimeText(s.tick, extra)}</b>
                    <small class={lag > 0 ? "late" : ""}>{lag > 0 ? `落後 ${lagDetail(lag)}${isPaused(clock) ? "（暫停中，仍在增加）" : ""}` : "已追上，同步中"}</small>
                  </div>
                </>
              )}
            </div>
            <div class="seg five">
              {SPEED_PRESETS.map((p) => (
                <button key={p.id} class={!manualPaused && activePreset.id === p.id ? "active" : ""} disabled={locked && p.mult !== 1} title={locked && p.mult !== 1 ? "已追上伺服器時間，追趕速度固定 1×" : undefined} onClick={() => setClock({ speed: p.id }, `追趕速度：${p.name}`)}>
                  <b>{p.mult}×</b>
                  <small>{p.name}</small>
                </button>
              ))}
              <button class={manualPaused ? "active pause" : "pause"} onClick={() => setClock({ paused: !manualPaused }, manualPaused ? "時間繼續" : "時間已暫停")}>
                <b>{manualPaused ? "▶ 恢復" : "⏸ 暫停"}</b>
                <small>{manualPaused ? "繼續走" : "時間靜止"}</small>
              </button>
            </div>
            {locked && <p class="small dim">✅ 已追上伺服器時間，追趕速度固定在 1×；暫停後落後了才能再選更快的檔位。</p>}
            <p class="small dim">
              所有商場共用一個<b>伺服器基準時間</b>：{REAL_HOURS_PER_GAME_DAY} 真實小時＝1 遊戲日，誰都不能比它快。暫停時商場的時間靜止（不營業、不扣成本、不發生事件，什麼都不會流失），但伺服器時間繼續走，所以暫停會讓你的商場<b>落後</b>；恢復後會依上面選的追趕速度加速追回，追上之後就和伺服器同速。聯名、搶客、貿易這些跨商場互動都以伺服器時間為準，落後超過 {INTERACT_MAX_LAG_TICKS / TICKS_PER_DAY} 個遊戲日時要先追上才能發起。任何隊員都可以調整。
            </p>
            <label class="row">
              <input type="checkbox" checked={clock.pauseOnEvents} onChange={(e) => setClock({ pauseOnEvents: (e.target as HTMLInputElement).checked })} />
              <span>沒人在場時，遇到重要事件自動暫停並通知</span>
            </label>
            <p class="small dim">例如颱風要不要閉館。只有「放著會吃大虧」的事件才會暫停，一般事件照常營運；有人在線時不會暫停。</p>
            <Field label="全員連續幾天沒上線就自動暫停（保底）">
              <select value={clock.idlePauseDays ?? ""} onChange={(e) => setClock({ idlePauseDays: (e.target as HTMLSelectElement).value === "" ? null : Number((e.target as HTMLSelectElement).value) })}>
                <option value="">關閉（離線期間照常營運）</option>
                {[1, 2, 3, 5, 7, 14].map((d) => (
                  <option key={d} value={d}>
                    {d} 天
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </Card>
  );
}

/** 營業時間（含客流預測）。 */
export function HoursCards() {
  const s = state.value;
  const [weekend, setWeekend] = useState(false);
  const saved = s ? hoursOn(s, weekend) : { open: 10, close: 22 };
  const [open, setOpen] = useState(saved.open);
  const [close, setClose] = useState(saved.close);

  useEffect(() => {
    if (s) {
      setOpen(saved.open);
      setClose(saved.close);
    }
  }, [weekend, saved.open, saved.close]);
  const station = s ? siteOf(s.site) : undefined;

  if (!s) return null;
  const traffic = hourlyTraffic(weekend, station);
  const peak = Math.max(...traffic);
  const total = traffic.reduce((a, b) => a + b, 0);
  const captured = traffic.reduce((a, v, h) => (isHourOpen(open, close, h) ? a + v : a), 0);
  // 打烊時間可以選到隔天凌晨（05~03 這種跨午夜營業）；每天營業 4～24 小時
  const closeChoices: number[] = [];
  for (let c = open + MIN_OPEN_SPAN; c <= Math.min(MAX_CLOSE_HOUR, open + 24); c++) closeChoices.push(c);
  const nowHour = timeInfo(s.tick).hour;
  return (
    <>
      {techFx(s.tech.done).forecast && (
        <Card title="📈 客流預測（大數據分析）" right={<span class="small dim">接下來 12 個遊戲小時</span>}>
          <div class="bars">
            {Array.from({ length: 12 }, (_, i) => {
              const ti = timeInfo(s.tick + i * 12);
              const h = ti.hour;
              const wk = ti.offDay;
              // 天氣與日曆也算進去：下雨、颱風時整體人流會明顯變少；連假、節日則會變多（i = 0 是此刻，含事件強制的天氣）
              const w = i === 0 ? weatherNow(s) : weatherAt(ti.day, h, zoneOfSite(s.site));
              const v = (hourlyTraffic(wk, station)[h] ?? 0) * weatherTrafficAverage(w) * calendarTrafficAverage(ti.day);
              const mx = Math.max(...hourlyTraffic(wk, station)) * 1.1;
              return <div class="bar" key={i} title={`${h}:00　${weatherName(w)}　${Math.round((v / mx) * 100)}%`} style={{ height: `${Math.max(4, Math.min(100, (v / mx) * 100))}%` }} />;
            })}
          </div>
          <p class="small dim">柱子越高人越多（已含天氣與日曆）；尖峰前把庫存補好、人手排滿。</p>
          <p class="small">
            <b>明日預報：</b>
            {forecastText(dayWeather(timeInfo(s.tick).day + 1, zoneOfSite(s.site)))}
            {forecastAdvice(dayWeather(timeInfo(s.tick).day + 1, zoneOfSite(s.site))) && <span class="dim">　{forecastAdvice(dayWeather(timeInfo(s.tick).day + 1, zoneOfSite(s.site)))}</span>}
          </p>
        </Card>
      )}

      <SiteCard />
      <ExitCard />
      <ConceptCard />

      <Card title="📅 日本日曆" right={<span class="small dim">連假與節日的人潮</span>}>
        <CalendarCard tick={s.tick} zone={zoneOfSite(s.site)} />
      </Card>

      <Card title="🕒 營業時間" right={<Chip tone="green">涵蓋約 {Math.round((captured / total) * 100)}% 的客流</Chip>}>
        <div class="stack">
          <div class="row">
            <Btn small kind={!weekend ? "primary" : "ghost"} onClick={() => setWeekend(false)}>
              平日
            </Btn>
            <Btn small kind={weekend ? "primary" : "ghost"} onClick={() => setWeekend(true)}>
              假日
            </Btn>
          </div>
          {station && <p class="small">{station.name}站前的{weekend ? "假日" : "平日"}人流：每個車站的時段不一樣。</p>}
          <div class="hours-chart" aria-label="24 小時客流">
            {traffic.map((v, h) => (
              <div key={h} class={`h ${isHourOpen(open, close, h) ? "open" : ""}`} style={{ height: `${(v / peak) * 100}%`, outline: h === nowHour ? "1px solid var(--cyan)" : undefined }} />
            ))}
          </div>
          <div class="hours-axis">
            {traffic.map((_, h) => (
              <span key={h}>{h % 3 === 0 ? h : ""}</span>
            ))}
          </div>
          <div class="two-col">
            <Field label="開門">
              <select
                value={open}
                onChange={(e) => {
                  const o = Number((e.target as HTMLSelectElement).value);
                  setOpen(o);
                  // 改開門時間後，打烊若變得不合法（太短或超過 24 小時），自動挪到最接近的合法值
                  setClose((c) => Math.min(Math.max(c, o + MIN_OPEN_SPAN), Math.min(MAX_CLOSE_HOUR, o + 24)));
                }}
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>
                    {hourLabel(h)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="打烊">
              <select value={close} onChange={(e) => setClose(Number((e.target as HTMLSelectElement).value))}>
                {closeChoices.map((h) => (
                  <option key={h} value={h}>
                    {hourLabel(h, true)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <p class="small dim">平日和假日分開設定（假日沒設過就和平日一樣）。粉紅色是營業中的時段。尖峰時段沒開門就等於把客人送給別人；但開得越久，人事與水電也照算。打烊可以選到隔天凌晨（例如 05:00–03:00），深夜 22–05 點的薪資有 25% 加成。</p>
          <Btn kind="primary" disabled={!validHours(open, close) || (open === saved.open && close === saved.close)}onClick={() => run({ type: "setHours", open, close, ...(weekend ? { offDay: true } : {}) }, weekend ? "假日營業時間已更新" : "平日營業時間已更新")}>
            套用營業時間
          </Btn>
        </div>
      </Card>
    </>
  );
}

/** 清潔員／維修技師：需要幾人、現在幾人、分數會往哪裡走 */
function CrewCard({ kind }: { kind: UpkeepKind }) {
  const s = state.value;
  if (!s) return null;
  const clean = kind === "cleaning";
  const weather = weatherNow(s).kind;
  const need = Math.ceil(upkeepNeed(s, kind, weather));
  const staff = upkeepStaff(s, kind, weather);
  const manual = upkeepManual(s, kind);
  const now = Math.round(clean ? s.cleanliness : s.equipment);
  const target = Math.round(upkeepTarget(s, kind, weather));
  const level = upkeepLevel(s, kind);
  const who = clean ? "清潔員" : "維修技師";
  const setLevel = (lv: 0 | 1 | 2) => run({ type: clean ? "setCleaning" : "setMaintenance", level: lv });
  const setStaff = (n: number) => run({ type: "setCrew", kind, staff: Math.max(0, Math.min(UPKEEP.maxStaff, n)) });
  return (
    <Card title={clean ? "🧹 清潔" : "🔧 設備維護"} right={<span class="small dim">目前{clean ? "整潔度" : "狀態"} {now}</span>}>
      <p class="small" data-testid={`crew-${kind}`}>
        需要 <b>{need}</b> 位{who}、目前 <b class={staff < need ? "neg" : ""}>{staff}</b> 位。分數會慢慢{target > now ? "升" : target < now ? "降" : "維持"}到 {target}。
        {clean && (weather === "rain" || weather === "storm") ? "（下雨，需求變多）" : ""}
      </p>
      <div class="seg">
        {(["不做", "自動・省錢", "自動・補足"] as const).map((label, lv) => (
          <button key={label} class={manual === undefined && level === lv ? "active" : ""} onClick={() => setLevel(lv as 0 | 1 | 2)}>
            <b>{label}</b>
          </button>
        ))}
      </div>
      <div class="row between" style={{ marginTop: "8px" }}>
        <span class="small">
          {manual === undefined ? "人數自動調整" : "固定人數"}・{money(upkeepCostPerDay(s, kind))}/日
        </span>
        <span class="row">
          <Btn small disabled={staff <= 0} onClick={() => setStaff(staff - 1)}>
            −
          </Btn>
          <Btn small onClick={() => setStaff(staff + 1)}>
            ＋
          </Btn>
        </span>
      </div>
      <p class="small dim">
        {clean ? "越髒客人越不滿意。" : "設備老舊會故障：店家被迫停業並付維修費。"}需要的人數看近三天賣出的份數；巡店問題與事件另外扣分。
      </p>
    </Card>
  );
}

/** 保全部（暗潮湧動） */
function GuardCard() {
  const s = state.value;
  if (!s || !UNDERCURRENT.enabled || s.level < ROWDY_MIN_LEVEL) return null;
  const level = guardOf(s);
  return (
    <Card title="🛡️ 保全部" right={<span class="small dim">{money(GUARDS[level]!.wage)}/日</span>}>
      <div class="seg">
        {GUARDS.map((x, lv) => (
          <button key={x.name} class={level === lv ? "active" : ""} onClick={() => run({ type: "setGuard", level: lv as 0 | 1 | 2 | 3 })}>
            <b>{x.name}</b>
          </button>
        ))}
      </div>
      <p class="small dim">
        {level === 0
          ? "沒有保全：有人鬧事不會自動報警，要自己按。"
          : `館內有 ${GUARD_COUNT[level]} 位保全上下樓巡邏。有人鬧事時，保全自動報警的機率 ${Math.round(Math.min(0.95, GUARDS[level]!.catchP + techFx(s.tech.done).rowdyCatch) * 100)}%。`}
        {level === 3 ? "保全室會先蒐證，就算警察只能勸離，也留得下追查的紀錄。" : level === 2 ? "監視器讓警方比較查得出主使。" : ""}
      </p>
    </Card>
  );
}

/** 公關部與情報室（暗潮湧動） */
function PrIntelCards() {
  const s = state.value;
  if (!s || !UNDERCURRENT.enabled || s.level < SMEAR_MIN_LEVEL) return null;
  const pr = prOf(s);
  const intel = intelOf(s);
  return (
    <>
      <Card title="📢 公關部" right={<span class="small dim">{money(PR_DEPTS[pr]!.wage)}/日</span>}>
        <div class="seg">
          {PR_DEPTS.map((x, lv) => (
            <button key={x.name} class={pr === lv ? "active" : ""} onClick={() => run({ type: "setPr", level: lv as 0 | 1 | 2 | 3 })}>
              <b>{x.name}</b>
            </button>
          ))}
        </div>
        <p class="small dim">被爆料時，傷害剩 {Math.round(PR_DEPTS[pr]!.damage * 100)}%。</p>
      </Card>
      <Card title="🔎 情報室" right={<span class="small dim">{money(INTEL_DEPTS[intel]!.wage)}/日</span>}>
        <div class="seg">
          {INTEL_DEPTS.map((x, lv) => (
            <button key={x.name} class={intel === lv ? "active" : ""} onClick={() => run({ type: "setIntel", level: lv as 0 | 1 | 2 })}>
              <b>{x.name}</b>
            </button>
          ))}
        </div>
        <p class="small dim">有機會查出是誰在背後爆料（{Math.round(INTEL_DEPTS[intel]!.traceP * 100)}%；對方捏造時更容易）。</p>
      </Card>
    </>
  );
}

/** 法務部與自家水軍（暗潮湧動） */
function LegalCard() {
  const s = state.value;
  const [scale, setScale] = useState<TrollScale>(1);
  const [busy, setBusy] = useState(false);
  if (!s || !UNDERCURRENT.enabled || s.level < TROLL_MIN_LEVEL) return null;
  const level = legalOf(s);
  const call = async (fn: (id: number) => Promise<unknown>, ok: string) => {
    const id = mallId.value;
    if (id === null || busy) return;
    setBusy(true);
    try {
      await fn(id);
      toast(ok, "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "失敗了", "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="⚖️ 法務部" right={<span class="small dim">{money(LEGAL_DEPTS[level]!.wage)}/日</span>}>
      <div class="seg">
        {LEGAL_DEPTS.map((x, lv) => (
          <button key={x.name} class={level === lv ? "active" : ""} onClick={() => run({ type: "setLegal", level: lv as 0 | 1 | 2 })}>
            <b>{x.name}</b>
          </button>
        ))}
      </div>
      <p class="small dim">
        追查匿名爆料與負評的成功率 {Math.round(LEGAL_DEPTS[level]!.discloseP * 100)}%；求償金額 ×{LEGAL_DEPTS[level]!.damages}。覺得有人搞鬼就能委任（沒查到也照樣收費），12 小時後回報結果。
      </p>
      <TrollScalePick value={scale} onChange={setScale} />
      <div class="row">
        <Btn small disabled={busy} onClick={() => confirmThen(`請律師追查匿名貼文？\n費用 ${money(DISCLOSE_COST)}，沒查到也不退。`, () => call((id) => api.disclose(id), "律師開始追查了"))}>
          🔍 請律師追查匿名貼文 {money(DISCLOSE_COST)}
        </Btn>
        <Btn small disabled={busy} onClick={() => confirmThen(`雇人寫好評？\n費用 ${money(Math.round(trollCost(s.level) * TROLL_SCALES[scale].cost))}，不能取消；被查到口碑會重挫。`, () => call((id) => api.troll(id, null, scale), "水軍開始寫好評了"))}>
          ⭐ 雇人寫好評 {money(Math.round(trollCost(s.level) * TROLL_SCALES[scale].cost))}
        </Btn>
      </div>
      <p class="small dim">雇人假裝客人寫好評一旦被揭發，口碑重挫。</p>
    </Card>
  );
}

/** 貨源與帳務（暗潮湧動） */
function ShadyCards() {
  const s = state.value;
  if (!s || !UNDERCURRENT.enabled || s.level < SMUGGLE_MIN_LEVEL) return null;
  const sh = s.shady ?? {};
  const seg = (what: "evade" | "smuggle" | "acct", list: readonly { name: string }[]) => (
    <div class="seg">
      {list.map((x, lv) => (
        <button key={x.name} class={(sh[what] ?? 0) === lv ? "active" : ""} onClick={() => run({ type: "setShady", what, level: lv as 0 | 1 | 2 | 3 })}>
          <b>{x.name}</b>
        </button>
      ))}
    </div>
  );
  const g = sh.smuggle ?? 0;
  const e = sh.evade ?? 0;
  return (
    <>
      <Card title="📦 貨源">
        {seg("smuggle", SMUGGLE)}
        <p class="small dim">
          進貨成本 {Math.round(SMUGGLE[g]!.cost * 100)}%・查扣風險 {SMUGGLE[g]!.risk}。被查到會搬走部分庫存、罰款、掉口碑。
        </p>
      </Card>
      {s.level >= TAX_MIN_LEVEL && (
        <Card title="🧾 報稅與會計部" right={<span class="small dim">{money(ACCT_DEPTS[sh.acct ?? 0]!.wage)}/日</span>}>
          {seg("evade", EVASION)}
          <p class="small dim">
            少報 {Math.round(EVASION[e]!.hide * 100)}% 的所得・被查風險 {EVASION[e]!.risk}。調低只影響之後的帳，以前的帳還是查得到。
          </p>
          {seg("acct", ACCT_DEPTS)}
          {(sh.hidden ?? 0) > 0 && (
            <div class="row between">
              <span class="small">帳外還沒補的稅：{money(Math.round(sh.hidden!))}</span>
              <Btn small onClick={() => run({ type: "amendTax" }, "已補繳")}>
                主動修正申告
              </Btn>
            </div>
          )}
          {(sh.debt ?? 0) > 0 && <p class="small neg">追徵款還有 {money(Math.round(sh.debt!))} 沒繳完。</p>}
        </Card>
      )}
    </>
  );
}

/** 人脈（暗潮湧動） */
function TiesCard() {
  const s = state.value;
  if (!s || !UNDERCURRENT.enabled || s.level < TIES_MIN_LEVEL) return null;
  const t = s.ties ?? {};
  const day = dayOfTick(s.tick);
  return (
    <Card title="🤝 人脈">
      <div class="row between">
        <span class="small">🏮 商店街自治會（{money(TIE_FEE.guild)}/日）：被鬧、被爆料的傷害較輕。</span>
        <Btn small onClick={() => run(t.guild ? { type: "quitTie", kind: "guild" } : { type: "joinTie", kind: "guild" })}>{t.guild ? "退出" : "加入"}</Btn>
      </div>
      <div class="row between">
        <span class="small">
          🏛️ 公部門的熟人（接待費 {money(TIE_FEE.official)}/日）：稅務調查先聽到風聲，還能請他「關照」對手。行賄一旦立案，名聲重挫。
        </span>
        {t.official ? (
          <span class="row">
            <Btn small onClick={() => run({ type: "quitTie", kind: "official" })}>不再往來</Btn>
            <Btn small onClick={() => run({ type: "quitTie", kind: "official", confess: true })}>主動說明</Btn>
          </span>
        ) : (
          <Btn small kind="danger" onClick={() => run({ type: "joinTie", kind: "official" })}>打點</Btn>
        )}
      </div>
      <div class="row between">
        <span class="small">
          🕶️ 道上的朋友（保護費 {money(t.gang !== undefined ? gangFee(t.gang, day) : TIE_FEE.gang)}/日，會越要越多）：鬧場更兇、警方更難查到你。被查到會受罰或公開名稱。
        </span>
        {t.gang !== undefined ? (
          <Btn small onClick={() => run({ type: "quitTie", kind: "gang" })}>切割</Btn>
        ) : (
          <Btn small kind="danger" onClick={() => run({ type: "joinTie", kind: "gang" })}>付保護費</Btn>
        )}
      </div>
    </Card>
  );
}

/** 暗潮 → 防衛 */
export function DefendCards() {
  return (
    <>
      <GuardCard />
      <PrIntelCards />
      <LegalCard />
    </>
  );
}

/** 暗潮 → 檯面下 */
export function UnderCards() {
  return (
    <>
      <ShadyCards />
      <TiesCard />
    </>
  );
}

/** 停車影城、清潔與維修、稽查與每日固定成本。part 省略＝全部 */
export function FacilityCards({ part }: { part?: "park" | "crew" | "inspect" } = {}) {
  const show = (x: "park" | "crew" | "inspect") => !part || part === x;
  const s = state.value;
  if (!s) return null;
  let wages = 0;
  for (const sh of s.shops) if (sh.mode === "direct") wages += (CATEGORY_BY_ID[sh.category]?.wage ?? 0) * sh.level;
  const reservedSeats = s.regulars.filter((r) => r.reserved).length * RESERVE_UPKEEP_PER_DAY;
  const fixed = UTILITIES_PER_DAY + upkeepCostPerDay(s, "cleaning") + upkeepCostPerDay(s, "maintenance") + wages * laborCostFactor(s.hours.open, s.hours.close) + reservedSeats;
  return (
    <>
      {show("park") && <FacilityCard />}
      {show("crew") && (
        <div class="grid two">
          <CrewCard kind="cleaning" />
          <CrewCard kind="maintenance" />
        </div>
      )}

      {show("inspect") && <Card title="🧾 稽查與合規" right={<Chip tone={s.inspections.compliance >= 60 ? "green" : s.inspections.compliance >= 40 ? "amber" : "red"}>合規 {Math.round(s.inspections.compliance)}</Chip>}>
        <div class="stack">
          <p class="small dim">
            衛生、消防單位會不定期來稽查，多半會先預告，少數是突擊。分數主要取決於「清潔」與「設備」。合規分數越低，來得越頻繁。
          </p>
          <div class="two-col">
            <Meter label="🧼 若現在來衛生稽查" value={inspectionScore("hygiene", s.cleanliness, s.equipment)} hint={`${inspectionScore("hygiene", s.cleanliness, s.equipment)} 分`} />
            <Meter label="🧯 若現在來消防檢查" value={inspectionScore("fire", s.cleanliness, s.equipment)} hint={`${inspectionScore("fire", s.cleanliness, s.equipment)} 分`} />
          </div>
          {s.inspections.pending.map((n) => (
            <InspectionCard key={n.uid} s={s} n={n} />
          ))}
          {s.inspections.log.length === 0 ? (
            <p class="small dim">還沒有被稽查過。</p>
          ) : (
            <div class="stack">
              {s.inspections.log.slice(0, 5).map((r, i) => {
                const info = OUTCOME_INFO[r.outcome];
                return (
                  <div class="report-row" key={i}>
                    <div class="row between">
                      <span>
                        {INSPECTIONS[r.kind].icon} {INSPECTIONS[r.kind].name}
                        {r.surprise ? "（突擊）" : ""}
                      </span>
                      <Chip tone={info.tone}>
                        {r.score} 分・{info.label}
                      </Chip>
                    </div>
                    {r.fine > 0 && <p class="small neg">罰款 {money(r.fine)}</p>}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Card>}

      {show("inspect") && <Card title="📋 每日固定成本估算">
        <div class="stack small">
          <div class="row between">
            <span class="dim">水電等基本開銷</span>
            <b>{money(UTILITIES_PER_DAY)}</b>
          </div>
          <div class="row between">
            <span class="dim">清潔 ＋ 維護</span>
            <b>{money(upkeepCostPerDay(s, "cleaning") + upkeepCostPerDay(s, "maintenance"))}</b>
          </div>
          <div class="row between">
            <span class="dim">直營店人事（{s.shops.filter((x) => x.mode === "direct").length} 間）</span>
            <b>{money(wages)}</b>
          </div>
          {reservedSeats > 0 && (
            <div class="row between">
              <span class="dim">常客專屬座位</span>
              <b>{money(reservedSeats)}</b>
            </div>
          )}
          <div class="row between">
            <span>合計 / 遊戲日（約 6 真實小時）</span>
            <b>{money(fixed)}</b>
          </div>
        </div>
      </Card>}
    </>
  );
}

/** 完整的營運頁（舊版整頁，仍供測試與過渡使用）。 */
const GROUPS: [string, string][] = [["food", "飲食"], ["retail", "零售"], ["service", "服務"], ["entertainment", "娛樂"]];

/** 直營店統一定價 */
export function BulkPriceCard() {
  const s = state.value;
  const [target, setTarget] = useState("all");
  const [pct, setPct] = useState(Math.round(PRICE_TOLERANCE * 100));
  if (!s) return null;
  const direct = s.shops.filter((x) => x.mode === "direct");
  const inTarget = (category: string, t: string) => {
    const [scope, key] = t.split(":");
    const c = CATEGORY_BY_ID[category];
    return scope === "all" || (scope === "zone" ? c?.zone === key : c?.group === key);
  };
  const count = (t: string) => direct.filter((x) => inTarget(x.category, t)).length;
  const options: [string, string][] = [["all", "全部直營店"], ...ZONES.map((z): [string, string] => [`zone:${z.id}`, z.name]), ...GROUPS.map(([id, name]): [string, string] => [`group:${id}`, `${name}業`])];
  const n = count(target);
  const [scope, key] = target.split(":") as ["all" | "zone" | "group", string?];
  return (
    <Card title="🏷️ 統一定價" right={<span class="small dim">只影響直營店</span>}>
      <div class="stack">
        <label class="field">
          <span>範圍</span>
          <select value={target} onChange={(e) => setTarget((e.target as HTMLSelectElement).value)}>
            {options.filter(([v]) => v === "all" || count(v) > 0).map(([v, name]) => (
              <option key={v} value={v}>
                {name}（{count(v)} 間）
              </option>
            ))}
          </select>
        </label>
        <label class="field">
          <span>參考價的百分比</span>
          <input type="number" inputMode="numeric" min={10} max={500} step={5} value={pct} onInput={(e) => setPct(Number((e.target as HTMLInputElement).value))} />
        </label>
        <p class="small dim">各店依自己業態的參考價換算，取到 ¥10。超過 {Math.round(PRICE_TOLERANCE * 100)}% 客人會開始嫌貴。有 AI 動態定價的店，套用後會改回手動。</p>
        <Btn kind="primary" disabled={n === 0 || pct < 10 || pct > 500} onClick={() => run({ type: "setPriceBulk", scope, ...(key ? { key } : {}), pct: Math.round(pct) }, `已把 ${n} 間店設成參考價的 ${Math.round(pct)}%`)}>
          套用到 {n} 間店
        </Btn>
      </div>
    </Card>
  );
}

export function Ops() {
  return (
    <>
      <DeviceCard />
      <NotifyCard />
      <TimeSettings />
      <HoursCards />
      <BulkPriceCard />
      <FacilityCards />
    </>
  );
}
