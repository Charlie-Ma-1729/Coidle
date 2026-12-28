// logistics 的專屬畫面（第 1 期：調度面板，沒有 Pixi 場景）。設計見 docs/venture-logistics.md；框架見 docs/venture-deep-framework.md。
// 送動作：run({ type: "ventureAct", kind: vkey, action: "…", args: {…} }, "已…")。
import { LG, WAREHOUSE_MAX } from "../../../../shared/src/game/deep/logisticsData";
import { Coming } from "../../components/Coming";
import { LG_EVENT_BY_ID } from "../../../../shared/src/game/deep/logisticsEvents";
import { ROUTES, VEHICLES, WAREHOUSES, ROUTE_BY_ID } from "../../../../shared/src/game/deep/logisticsData";
import { fleetCount, fleetTotal, whCount, routeUnlocked, logiLocalGroup } from "../../../../shared/src/game/deep/logisticsSim";
import { INTERNAL, type LogisticsExt } from "../../../../shared/src/game/deep/logisticsTypes";
import { useState } from "preact/hooks";
import { calendarDay, dayOfTick, dayWeather, orderedOf, timeInfo } from "@coidle/shared";
import { Btn, Card, Chip } from "../../components/ui";
import { money } from "../../format";
import { run } from "../../store";
import type { DeepSceneProps } from "./index";
import { LogisticsMapView } from "./LogisticsMapView";
import { LogisticsGrowth } from "./LogisticsGrowth";
import { LogisticsZoneMap } from "./LogisticsZoneMap";
import { snapshotOf } from "./LogisticsStage.sim";
import { confirmThen } from "../../components/ConfirmHost";
import { useVTab } from "../../components/VTabs";

export function LogisticsScene({ s, v, vkey }: DeepSceneProps) {
  const tab = useVTab() || "room";
  const st = v.deep?.logistics as LogisticsExt | undefined;
  const act = (action: string, args: Record<string, unknown>, ok: string) => run({ type: "ventureAct", kind: vkey, action, args }, ok);
  if (!st) {
    return (
      <Card title="🚚 調度系統">
        <div class="stack">
          <p class="small dim">這間物流目前是簡易經營。升級後改成貨主貨單撮合：路線、車型、倉庫、薪資與維修都能調，車與貨（4t 貨車、冷藏倉庫）原樣保留。</p>
          <Btn kind="primary" small onClick={() => act("upgrade", {}, "已升級調度系統")}>升級調度系統</Btn>
        </div>
      </Card>
    );
  }
  const t = st.today;
  const today = dayOfTick(s.tick);
  const clock = timeInfo(s.tick);
  const wx = dayWeather(today);
  const stageInput = snapshotOf(v, st, { day: today, minute: clock.hour * 60 + clock.minute, month: calendarDay(today).m, weather: wx.kind, temp: wx.temp });
  if (stageInput) stageInput.deals = v.cmIn?.deals.length ?? 0;
  const ev = st.ev ? LG_EVENT_BY_ID[st.ev.id] : undefined;
  return (
    <>
      {ev && (
        <Card title={`${ev.icon} ${ev.title}`} right={<Chip tone="amber">要處理</Chip>}>
          <div class="stack">
            <p class="small dim">{ev.text}　沒處理的話，期限到了會自動採預設選項。</p>
            {ev.options.map((o) => (
              <Btn key={o.id} small kind={o.id === ev.defaultOption ? "ghost" : "primary"} onClick={() => act("event", { option: o.id }, "已處理")}>
                {o.label}　<span class="small dim">{o.hint}{o.id === ev.defaultOption ? "（預設）" : ""}</span>
              </Btn>
            ))}
          </div>
        </Card>
      )}
      {tab === "room" && (
        <Card title="🏭 調度室・倉庫碼頭">
          <div class="stack">
            <LogisticsMapView input={stageInput} />
            <p class="small dim">車庫的車依利用率進出碼頭裝卸，員工與叉車在月台搬貨；入夜亮燈，雨雪暴風會讓車變慢，有待處理事件時辦公室頂的警示燈會閃；左下的請款單疊＝還沒收到的長約運費，粉紅旗＝保留給自家商場的運力，金色旗＝承包中的跨集團委託。</p>
          </div>
        </Card>
      )}
      {tab === "geo" && (
        <Card title="🗾 分區管理" right={<Chip>全日本</Chip>}>
          <LogisticsZoneMap v={v} st={st} level={s.level} minute={clock.hour * 60 + clock.minute} weather={wx.kind} temp={wx.temp} day={today} frameworkEvent={v.event?.id} act={act} />
        </Card>
      )}
      {tab === "board" && (
        <Card title="📋 昨日貨單（需求→成交）">
          <div class="stack">
            {t && Object.keys(t.routes).length > 0 ? Object.entries(t.routes).sort((a, b) => b[1].r - a[1].r).map(([id, r]) => (
              <div key={id} class="row"><span style="flex:1">{ROUTE_BY_ID[id]?.name ?? id}</span><small class="dim">{r.d}→{r.p} 趟</small><b>{money(r.r)}</b></div>
            )) : <p class="small dim">還沒有貨單：先開路線並買車。</p>}
          </div>
        </Card>
      )}
      {tab === "room" && <Card title="🚚 概況" right={<Chip tone={st.rep >= 60 ? "green" : "amber"}>信用 {Math.round(st.rep)}</Chip>}>
        <div class="stack">
          {t ? (
            <>
              <div class="kv-grid">
                <div><small class="dim">昨日需求／成交（趟）</small><b>{t.demand}／{t.placed}</b></div>
                <div><small class="dim">車隊利用率</small><b>{Math.round(t.util * 100)}%</b></div>
                <div><small class="dim">準點率</small><b>{(t.onTime * 100).toFixed(1)}%</b></div>
                <div><small class="dim">油價指數</small><b>×{t.fuel.toFixed(2)}</b></div>
                <div><small class="dim">疲勞／士氣</small><b>{Math.round(st.crew.fatigue)}／{Math.round(st.crew.morale)}</b></div>
                <div><small class="dim">累計趟數</small><b>{Math.round(st.trips).toLocaleString("en-US")}</b></div>
              </div>
              <p class="small dim">
                {t.best ? `最賺：${ROUTE_BY_ID[t.best.id]?.name ?? t.best.id}（${money(t.best.v)}）` : "還沒有成交"}
                {t.worst ? `　最差：${ROUTE_BY_ID[t.worst.id]?.name ?? t.worst.id}（${money(t.worst.v)}）` : ""}
              </p>
            </>
          ) : (
            <p class="small dim">還沒有結算過；先開路線、買車，明天就有日報。</p>
          )}
        </div>
      </Card>}
      {tab === "growth" && <LogisticsGrowth v={v} st={st} level={s.level} day={today} act={act} />}
      {tab === "routes" && <Card title="路線與報價（約 ×1.2 內貨主接受）">
        <div class="stack">
          {ROUTES.filter((r) => r.group === logiLocalGroup(st.hq) || r.group === "trunk").map((r) => {
            const cfg = st.routes[r.id];
            const locked = !routeUnlocked(st, r);
            return (
              <div key={r.id} class="row">
                <span style="flex:1">{r.name}　<small class="dim">¥{r.fare.toLocaleString("en-US")}／趟{r.openFee ? `，開線 ${money(r.openFee)}` : ""}</small></span>
                {locked ? <Chip tone="amber">需許可 P{r.permit}</Chip> : (
                  <>
                    <Btn small kind={cfg?.open ? "primary" : "ghost"} onClick={() => act("route", { id: r.id, open: !cfg?.open }, cfg?.open ? "已關線" : "已開線")}>{cfg?.open ? "開通中" : "開線"}</Btn>
                    {cfg?.open && [1, 1.1, 1.15, 1.2].map((p) => (
                      <Btn key={p} small kind={(cfg.price ?? 1) === p ? "primary" : "ghost"} onClick={() => act("route", { id: r.id, price: p }, `報價 ×${p}`)}>×{p}</Btn>
                    ))}
                  </>
                )}
              </div>
            );
          })}
        </div>
      </Card>}
      {(tab === "fleet" || tab === "wh") && <Card title={tab === "fleet" ? "車隊" : "倉庫"} right={<Chip>{`車 ${fleetTotal(v, st)}／${LG.fleetMax(s.level)} 輛${tab === "wh" ? `・每種倉庫最多 ${WAREHOUSE_MAX} 座` : ""}`}</Chip>}>
        <div class="stack">
          {tab === "fleet" && VEHICLES.map((d) => {
            const n = fleetCount(v, st, d.id) + orderedOf(v, d.id === "trucks" ? "a:trucks" : `fleet:${d.id}`);
            return (
              <div key={d.id} class="row">
                <span style="flex:1">{d.icon} {d.name}　<small class="dim">{money(d.price)}，{d.hint}{d.permit > st.permit ? `・要許可 P${d.permit}（現在 P${st.permit}）` : ""}</small> <Coming v={v} slot={d.id === "trucks" ? "a:trucks" : `fleet:${d.id}`} day={dayOfTick(s.tick)} word="交車中" /></span>
                <Btn small disabled={n <= 0} onClick={() => confirmThen("賣掉一台車？\n只拿回一部分金額。", () => act("fleet", { id: d.id, n: n - 1 }, "已賣出"), { danger: true })}>−</Btn>
                <b>{n}</b>
                <Btn small kind="primary" disabled={d.permit > st.permit} onClick={() => act("fleet", { id: d.id, n: n + 1 }, "已購買")}>＋</Btn>
              </div>
            );
          })}
          {tab === "wh" && WAREHOUSES.map((d) => {
            const n = whCount(v, st, d.id) + orderedOf(v, d.id === "cold" ? "a:cold" : `wh:${d.id}`);
            return (
              <div key={d.id} class="row">
                <span style="flex:1">{d.icon} {d.name}　<small class="dim">{money(d.price)}，{d.hint}{d.permit > st.permit ? `・要許可 P${d.permit}（現在 P${st.permit}）` : ""}{d.id === "cold" ? `・冷藏倉最多 ${Math.max(0, Math.min(WAREHOUSE_MAX, s.level - 3))} 座（隨商場等級）` : ""}</small> <Coming v={v} slot={d.id === "cold" ? "a:cold" : `wh:${d.id}`} day={dayOfTick(s.tick)} /></span>
                <Btn small disabled={n <= 0} onClick={() => confirmThen("賣掉一座倉庫？\n只拿回一部分金額。", () => act("warehouse", { id: d.id, n: n - 1 }, "已賣出"), { danger: true })}>−</Btn>
                <b>{n}</b>
                <Btn small kind="primary" disabled={d.permit > st.permit} onClick={() => act("warehouse", { id: d.id, n: n + 1 }, "已購買")}>＋</Btn>
              </div>
            );
          })}
        </div>
      </Card>}
      {tab === "crew" && <Card title="排班、維修與保險">
        <div class="stack">
          <div class="row"><span style="flex:1">維修</span>
            <Btn small kind={st.policy.maint === "repair" ? "primary" : "ghost"} onClick={() => act("policy", { maint: "repair" }, "已設定")}>壞了再修</Btn>
            <Btn small kind={st.policy.maint === "prevent" ? "primary" : "ghost"} onClick={() => act("policy", { maint: "prevent" }, "已設定")}>預防保養</Btn></div>
          <div class="row"><span style="flex:1">貨物保險</span>
            {([0, 1, 2] as const).map((i) => <Btn key={i} small kind={st.policy.insure === i ? "primary" : "ghost"} onClick={() => act("policy", { insure: i }, "已設定")}>{["無", "基本", "全額"][i]}</Btn>)}</div>
          <div class="row"><span style="flex:1">薪資倍率</span>
            {[0.9, 1, 1.1, 1.2].map((w) => <Btn key={w} small kind={st.crew.wage === w ? "primary" : "ghost"} onClick={() => act("policy", { wage: w }, "已設定")}>×{w}</Btn>)}</div>
          <div class="row"><span style="flex:1">加班上限（疲勞累積）</span>
            {[0, 0.1, 0.2, 0.3].map((o) => <Btn key={o} small kind={st.crew.overtime === o ? "primary" : "ghost"} onClick={() => act("policy", { overtime: o }, "已設定")}>{o === 0 ? "不加班" : `+${o * 100}%`}</Btn>)}</div>
          <div class="row"><span style="flex:1">商場內部運量保留（每級少 {INTERNAL.reserve * 100}% 運力；自家商場進貨 −{INTERNAL.purchase * 100}%、損耗 −{INTERNAL.spoil * 100}%）</span>
            {([0, 1, 2] as const).map((i) => <Btn key={i} small kind={(st.internal ?? 0) === i ? "primary" : "ghost"} onClick={() => act("policy", { internal: i }, "已設定")}>{["不保留", "5%", "10%"][i]}</Btn>)}</div>
          <p class="small dim">長約運費照貨主帳期收現：應收帳款 {money((st.ar ?? []).reduce((n, x) => n + x.amount, 0))}（{st.ar?.length ?? 0} 筆）；偶爾收不回來，貨物保險會分擔{st.badDebt ? `；累計倒帳 ${money(st.badDebt)}` : ""}。</p>
          <div class="row"><span style="flex:1">油料避險{st.hedge ? `（鎖 ×${st.hedge.index}）` : ""}</span>
            {[0, 7, 14, 30].map((d) => <Btn key={d} small onClick={() => act("policy", { hedge: d }, "已設定")}>{d === 0 ? "取消" : `${d} 天`}</Btn>)}</div>
        </div>
      </Card>}
      <p class="small dim">商場等級 {s.level}；許可 P{st.permit}；政府標案請看事業頁底部的「政府標案」面板；各營業所的入札資格等級在上方分區地圖的地方面板。</p>
    </>
  );
}
