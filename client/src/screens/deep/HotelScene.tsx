// hotel 的專屬畫面（第一期：收益管理）。設計見 docs/venture-hotel.md；框架見 docs/venture-deep-framework.md。歸「hotel」那個子對話所有。
// 沒有深度狀態的舊飯店不顯示（回到共用面板）。送動作：run({ type: "ventureAct", kind: vkey, action, args }, "已…")。
import { ordersOf } from "@coidle/shared";
import { Coming } from "../../components/Coming";
import { HOTEL_LINK_LABEL } from "../../../../shared/src/game/deep/hotelLinks";
import { orderedOf, SYN, calendarDay, dayOfTick, dayWeather, hotelPref, ESTATE_HOTEL, estateHotelByPref, railSummary, timeInfo, type GState } from "@coidle/shared";
import { useState } from "preact/hooks";
import { Btn, Card, Chip, Field } from "../../components/ui";
import { money } from "../../format";
import { run } from "../../store";
import {
  BUILDABLE,
  CHANNELS,
  CHANNEL_IDS,
  MEALS,
  MEAL_IDS,
  ROOM_TYPES,
  SHIFTS,
  SITES,
  SITE_IDS,
  siteDist,
  type ChannelId,
  type HotelDeep,
  type MealId,
  type RoomId,
  type ShiftLevel,
} from "../../../../shared/src/game/deep/hotelData";
import { fixedCostDay, roomCapOf, totalRooms } from "../../../../shared/src/game/deep/hotelRules";
import { buildCalendar, roomName } from "./HotelCalendar";
import { HotelSpaPanel } from "./HotelSpaPanel";
import { HotelStageView } from "./HotelStageView";
import { HotelMap } from "./HotelMap";
import { HotelGrowthPanel } from "./HotelGrowthPanel";
import { buildInput } from "./HotelStage.sim";
import { ratePrice } from "../../../../shared/src/game/deep/hotelRules";
import { HOTEL_EVENTS } from "../../../../shared/src/game/deep/hotelSpa";
import type { DeepSceneProps } from "./index";
import { VTab, useVTab } from "../../components/VTabs";

const pctText = (n: number): string => `${Math.round(n * 100)}%`;
/** 改一個通路占比，差額由其他通路中最大的補（加總維持 100） */
function rebalance(cur: Record<ChannelId, number>, c: ChannelId, to: number): Record<ChannelId, number> {
  const next = { ...cur };
  const want = Math.max(0, Math.min(100, Math.round(to) || 0));
  let delta = want - cur[c];
  next[c] = want;
  const others = CHANNEL_IDS.filter((x) => x !== c).sort((x, y) => next[y] - next[x]);
  for (const o of others) {
    const take = delta > 0 ? Math.min(delta, next[o]) : delta;
    next[o] -= take;
    delta -= take;
    if (delta === 0) break;
  }
  return next;
}
const TONE = { cheap: "background:#d9f0d0;color:#14301a", ok: "background:transparent", pricey: "background:#f6d3d3;color:#4a1414" } as const;

export function HotelScene({ s, v, vkey }: DeepSceneProps) {
  const tab = useVTab() || "map";
  const h = v.deep?.hotel as HotelDeep | undefined;
  const act = (action: string, args: Record<string, unknown>, ok = "已更新") => run({ type: "ventureAct", kind: vkey, action, args }, ok);
  if (!h) {
    return (
      <Card title="♨️ 升級飯店">
        <div class="stack">
          <p class="small dim">這間飯店目前是簡易經營。升級後有預約日曆、收益管理、餐方案與通路。選一處溫泉地就升級（原有客房全部算雙床房）。</p>
          <div class="row">
            {SITE_IDS.map((id) => (
              <Btn key={id} small onClick={() => act("chooseSite", { site: id }, "已升級")}>
                {SITES[id].name}
              </Btn>
            ))}
          </div>
        </div>
      </Card>
    );
  }
  const today = dayOfTick(s.tick);
  const cal = buildCalendar(h, today + 1);
  const t = h.today;
  const site = SITES[h.site];
  const rooms = totalRooms(h);
  const cap = roomCapOf(h, s.level);
  const coming = ordersOf(v).reduce((n, o) => (o.slot.startsWith("room:") ? n + o.n : n), 0);
  const types = BUILDABLE.filter((r) => (h.rooms[r] ?? 0) > 0);
  const fixedLeft = Math.max(1, fixedCostDay(h));
  const buffer = Math.floor(((v.cash ?? 0) - h.escrow) / fixedLeft);
  const opened = h.stat.nights > 0;
  const clock = timeInfo(s.tick);
  const wx = dayWeather(today);
  const pkgPref = hotelPref(h.site);
  const pkgStationsHere = pkgPref ? railSummary(s.ventures as Record<string, GState | undefined>).byPref[pkgPref] ?? 0 : 0;
  const estateHere = pkgPref ? estateHotelByPref(s.ventures as Record<string, GState | undefined>)[pkgPref] : undefined;
  const input = { ...buildInput(h, today, clock.hour * 60 + clock.minute, { kind: wx.kind, temp: wx.temp }, calendarDay(today).m, (r) => ratePrice(h, r, today)), pkgStations: h.pkg ? pkgStationsHere : 0, estateTowers: estateHere?.buildings ?? 0, tech: h.tech, links: Object.values(h.syn ?? {}).filter(Boolean).length, bad: Math.floor(h.bad ?? 0), deals: v.cmIn?.deals.length ?? 0, entry: (v.entry?.stores ?? []).map((x) => (x.net ?? 0) >= 0) };
  const evDef = h.ev ? HOTEL_EVENTS.find((e) => e.id === h.ev!.id) : undefined;
  return (
    <>

      {tab === "map" && (
        <>
          {evDef && (
            <Card title={`${evDef.icon} ${evDef.title}`} right={<Chip tone="amber">要處理</Chip>}>
              <div class="stack">
                <p class="small dim">{evDef.text}　沒處理的話，期限到了會自動採預設選項。</p>
                {evDef.options.map((o) => (
                  <Btn key={o.id} small kind={o.id === evDef.defaultOption ? "ghost" : "primary"} onClick={() => act("resolveEvent", { option: o.id }, "已處理")}>
                    {o.label}　<span class="small dim">{o.hint}{o.id === evDef.defaultOption ? "（預設）" : ""}</span>
                  </Btn>
                ))}
              </div>
            </Card>
          )}
          <Card title="🏨 館內剖面圖">
            <HotelStageView input={input} />
          </Card>
      <VTab id="map">
      <Card title={`♨️ ${site.name}（${site.pref}）・${rooms} 間客房`} right={<Chip tone={buffer < 10 ? "red" : buffer < 30 ? "amber" : "green"}>緩衝 {buffer} 天</Chip>}>
        <div class="stack">
          <p class="small dim">{site.blurb}</p>
          {rooms < 12 && <p class="small dim">起步館只有 {rooms} 間客房，單靠它很難回本（每年約賺開辦費的一成以下）；擴建客房、設餐方案、租源泉蓋浴場才是成長路線。</p>}
          <div class="kv-grid">
            <div><small class="dim">昨日住房率</small><b>{t ? pctText(t.occ) : "—"}</b></div>
            <div><small class="dim">ADR（客房均價）</small><b>{t ? money(t.adr) : "—"}</b></div>
            <div><small class="dim">RevPAR</small><b>{t ? money(t.revpar) : "—"}</b></div>
            <div><small class="dim">TRevPAR（含餐）</small><b>{t ? money(t.trevpar) : "—"}</b></div>
            <div><small class="dim">口碑評分</small><b>{h.rep.rating.toFixed(2)} ★</b></div>
            <div><small class="dim">昨日取消／轉介他館</small><b>{t ? `${t.cancelled}／${t.walked}` : "—"}</b></div>
            <div><small class="dim">預約金（負債）</small><b>{money(h.escrow)}</b></div>
            <div><small class="dim">設備狀態</small><b>{Math.round(h.cond)}</b></div>
          </div>
          {!opened && (
            <div class="row">
              <Field label="還沒開張，可以換溫泉地" hint="換到遠的地方要付進入成本（開辦費×15%×距離）；開張後不能換">
                <select value={h.site} onChange={(e) => act("chooseSite", { site: (e.target as HTMLSelectElement).value }, "已換溫泉地")}>
                  {SITE_IDS.map((id) => (
                    <option key={id} value={id}>{SITES[id].name}（距離 {siteDist(id, h.home)}）</option>
                  ))}
                </select>
              </Field>
            </div>
          )}
        </div>
      </Card>
      </VTab>
        </>
      )}
      {tab === "revenue" && (
        <>
      <Card title="📅 未來 14 天預約">
        <div class="stack">
          <div style="overflow-x:auto">
            <table class="small" style="border-collapse:collapse;min-width:640px">
              <thead>
                <tr>
                  <th style="text-align:left">房型</th>
                  {cal.map((d) => (
                    <th key={d.day} style={`padding:2px 4px;${d.off ? "color:#c05050" : ""}`}>{d.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {types.map((r) => (
                  <tr key={r}>
                    <td>{roomName(r)}（{h.rooms[r]}）</td>
                    {cal.map((d) => {
                      const c = d.cells.find((x) => x.room === r)!;
                      return (
                        <td key={d.day} title={`參考價 ${money(c.ref)}（×${c.ratio.toFixed(2)}）`} style={`text-align:center;padding:2px 4px;${TONE[c.advice]}`}>
                          <div>{c.booked}/{c.cap}</div>
                          <div style={c.advice === "ok" ? "opacity:.7" : "opacity:.8"}>{Math.round(c.price / 100) / 10}k</div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
                <tr>
                  <td>全館已訂</td>
                  {cal.map((d) => (
                    <td key={d.day} style="text-align:center">{pctText(d.share)}</td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
          <p class="small dim">（顏色只是提示）綠底：已訂超過六成但價格低於參考價，可以漲；紅底：比同地區參考價貴 20% 以上，客人會跑。旺季與週末的參考價本身就比較高。</p>
        </div>
      </Card>

      <Card title="📈 收益管理">
        <div class="stack">
          <div class="row">
            <Field label="房價模式" hint="固定：不跟季節；季節：跟著參考價走；需求：再依預約進度浮動（每日系統費 ¥5,000）">
              <select value={h.rate.mode} disabled={h.manager} onChange={(e) => act("setRates", { mode: (e.target as HTMLSelectElement).value })}>
                <option value="fixed">固定</option>
                <option value="season">季節調價</option>
                <option value="demand">需求調價</option>
              </select>
            </Field>
            {types.map((r) => (
              <Field key={r} label={`${roomName(r)} 倍率`}>
                <input type="number" min={0.7} max={1.5} step={0.05} value={h.rate.mult[r] ?? 1} disabled={h.manager} onChange={(e) => act("setRates", { mult: { [r]: Number((e.target as HTMLInputElement).value) } })} />
              </Field>
            ))}
          </div>
          <div class="row">
            {types.map((r) => (
              <Field key={r} label={`${roomName(r)} 餐方案`}>
                <select value={h.plans[r] ?? "none"} onChange={(e) => act("setMealPlans", { plans: { [r]: (e.target as HTMLSelectElement).value as MealId } })}>
                  {MEAL_IDS.map((m) => (
                    <option key={m} value={m}>{MEALS[m].name}{MEALS[m].price > 0 ? `（+${money(MEALS[m].price)}/人）` : ""}</option>
                  ))}
                </select>
              </Field>
            ))}
          </div>
          <div class="row">
            {CHANNEL_IDS.map((c) => (
              <Field key={c} label={`${CHANNELS[c].name} %`} hint={CHANNELS[c].hint}>
                <input type="number" min={0} max={100} step={5} value={h.channel[c]} onChange={(e) => act("setChannels", rebalance(h.channel, c, Number((e.target as HTMLInputElement).value)))} />
              </Field>
            ))}
          </div>
          <p class="small dim">改一格時，差額會自動由其他通路中占比最大的那格補上，加總永遠是 100。</p>
          <div class="row" style={{ alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <b class="small">🚃 旅客套票</b>
            <Btn small kind={h.pkg ? "primary" : "ghost"} disabled={!h.pkg && pkgStationsHere <= 0} onClick={() => act("setPackage", { on: !h.pkg }, h.pkg ? "已停售套票" : "已開賣旅客套票")}>
              {h.pkg ? "販售中（點擊停售）" : "開賣套票"}
            </Btn>
            <span class="small dim">
              {pkgStationsHere > 0
                ? `「${site.pref}」有 ${pkgStationsHere} 座同集團私鐵車站：休閒客的訂房需求 +${(Math.min(SYN.pkgCap, SYN.pkgPerStation * pkgStationsHere) * 100).toFixed(1)}%（最多 +${SYN.pkgCap * 100}%），分 ${SYN.pkgFeeRate * 100}% 休閒客房費給鐵路`
                : `「${site.pref}」還沒有同集團的私鐵車站，沒有套票可賣（到私鐵事業在那一縣蓋車站）`}
            </span>
          </div>
          <div class="small dim">
            {HOTEL_LINK_LABEL.map((l) => (
              <div key={l.id}>{l.icon} {h.syn?.[l.id] ? l.on : `（未生效）${l.off}`}</div>
            ))}
          </div>
          <p class="small dim">
            🏢 出差客：{estateHere ? `「${site.pref}」有 ${estateHere.buildings} 棟同集團的駅前／住宅街大樓，商務客訂房需求 +${(estateHere.lift * 100).toFixed(1)}%（最多 +${ESTATE_HOTEL.cap * 100}%）` : `同集團的不動產在「${site.pref}」蓋好駅前／住宅街大樓後，這裡的商務客會變多`}
          </p>
          <div class="row">
            <Field label="取消政策" hint="嚴格：取消留全額預約金但轉換率低；彈性相反">
              <select value={h.policy.cancel} onChange={(e) => act("setPolicy", { cancel: (e.target as HTMLSelectElement).value })}>
                <option value="flex">彈性</option>
                <option value="std">標準</option>
                <option value="strict">嚴格</option>
              </select>
            </Field>
            <Field label="超賣 %" hint="賭取消；賭輸要轉介他館（付 1.2 倍房價＋口碑）">
              <select value={h.policy.overbook} onChange={(e) => act("setPolicy", { overbook: Number((e.target as HTMLSelectElement).value) })}>
                {[0, 5, 10, 15].map((n) => (
                  <option key={n} value={n}>{n}%</option>
                ))}
              </select>
            </Field>
            <Field label="排班強度" hint="精簡省人事但服務與整潔會掉">
              <select value={h.shift} onChange={(e) => act("setShifts", { level: (e.target as HTMLSelectElement).value as ShiftLevel })}>
                {(Object.keys(SHIFTS) as ShiftLevel[]).map((k) => (
                  <option key={k} value={k}>{SHIFTS[k].name}</option>
                ))}
              </select>
            </Field>
            <Field label="維護計畫" hint="預防：每日花錢維持設備；事後：壞到 40 才大修（較貴、期間客人不滿）">
              <select value={h.maintain} onChange={(e) => act("maintain", { mode: (e.target as HTMLSelectElement).value })}>
                <option value="prevent">預防</option>
                <option value="repair">事後</option>
              </select>
            </Field>
          </div>
          <div class="row">
            <Btn small kind={h.manager ? "primary" : "ghost"} onClick={() => act("setManager", { on: !h.manager }, h.manager ? "已解除委任" : "已委任支配人")}>
              {h.manager ? "✓ 委任支配人中（報酬 6% 營收，自動季節調價）" : "委任支配人（離線自動營運）"}
            </Btn>
          </div>
        </div>
      </Card>

        </>
      )}
      {tab === "growth" && <HotelGrowthPanel h={h} act={act} day={today} level={s.level} cash={v.cash ?? 0} />}
      {tab === "geo" && <HotelMap h={h} act={act} day={today} minute={input.minute} />}
      {tab === "ops" && (
        <>
      <HotelSpaPanel ordered={(slot) => orderedOf(v, slot)} h={h} act={act} day={today} />

      <Card title="🏗️ 客房" right={<Chip>{`${rooms}／${cap} 間${coming ? `・施工中 ${coming}` : ""}`}</Chip>}>
        <div class="stack">
          <div class="row">
            {BUILDABLE.map((r: RoomId) => (
              <Coming key={`c-${r}`} v={v} slot={`room:${r}`} day={dayOfTick(s.tick)} word={`${roomName(r)}施工中`} />
            ))}
          </div>
          <p class="small dim">客房上限由飯店規模與溫泉地決定；「溫泉客房」要先有源泉。</p>
          <div class="row">
            {BUILDABLE.map((r: RoomId) => (
              <Btn key={r} small disabled={rooms + coming >= cap} onClick={() => act("build", { room: r, n: 1 }, `已新增${roomName(r)}`)}>
                ＋{roomName(r)} {money(Math.round(ROOM_TYPES[r].cost * site.buildK))}
              </Btn>
            ))}
          </div>
          <p class="small dim">現有：{types.map((r) => `${roomName(r)} ${h.rooms[r]}`).join("、")}。錢從這個事業自己的現金出，不夠請先從集團撥款。拆除（掌權者）只退 30%。</p>
        </div>
      </Card>
        </>
      )}
    </>
  );
}
