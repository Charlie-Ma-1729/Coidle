// 飯店第三期畫面：旅館格、季節企劃、每日／每週目標、成就、月財報與同地區競爭旅館行情。
import { OTA_AR_DAYS, HOTEL_REVIEW } from "../../../../shared/src/game/deep/hotelLinks";
import { HOTEL_TECH, hasHotelTech } from "../../../../shared/src/game/deep/hotelTech";
import { Btn, Card, Chip } from "../../components/ui";
import { money } from "../../format";
import type { HotelDeep, MonthRep } from "../../../../shared/src/game/deep/hotelData";
import { compsetDay } from "../../../../shared/src/game/deep/hotelCompset";
import { totalRooms } from "../../../../shared/src/game/deep/hotelRules";
import {
  ACHIEVEMENTS,
  CAMPAIGNS,
  CAMP_BY_ID,
  GOALS_DAILY,
  GOALS_WEEKLY,
  GRADES,
  POINTS_REP,
  REVIEW_DAYS,
  campCost,
  campReady,
  campSlots,
  gradeCheck,
  gradeOf,
  regsCap,
} from "../../../../shared/src/game/deep/hotelGrowth";
import { calendarDay } from "../../../../shared/src/game/calendar";

type Act = (action: string, args: Record<string, unknown>, ok?: string) => unknown;
const pct = (n: number): string => `${Math.round(n * 100)}%`;
const monthLabel = (m: number): string => `${Math.floor(m / 12)}年${(m % 12) + 1}月`;

function MonthRow({ r }: { r: MonthRep }) {
  const rgi = r.cpar > 0 ? (r.roomRev / r.cpar) * 100 : 0;
  const gop = r.rev - r.cost;
  return (
    <tr>
      <td>{monthLabel(r.m)}</td>
      <td style="text-align:right">{money(r.roomRev)}</td>
      <td style="text-align:right">{money(r.mealRev)}</td>
      <td style="text-align:right">{money(r.spaRev + r.wellRev)}</td>
      <td style="text-align:right">{money(r.cost)}</td>
      <td style="text-align:right" class={gop < 0 ? "bad" : ""}>{money(gop)}</td>
      <td style="text-align:right">{r.avail > 0 ? pct(r.sold / r.avail) : "—"}</td>
      <td style="text-align:right">{rgi > 0 ? Math.round(rgi) : "—"}</td>
    </tr>
  );
}

function TechCard({ h, act, day, cash }: { h: HotelDeep; act: Act; day: number; cash: number }) {
  const busy = h.techUntil && h.techUntil.at > day ? h.techUntil : undefined;
  return (
    <Card title="🔧 旅館科技" right={<Chip tone="dim">{`${h.tech?.length ?? 0}／${HOTEL_TECH.length}`}</Chip>}>
      <div class="stack">
        {HOTEL_TECH.map((t) => {
          const done = hasHotelTech(h, t.id);
          return (
            <div key={t.id} class="row" style={{ gap: 8, alignItems: "center" }}>
              <span class="small" style="flex:1">
                {t.icon} <b>{t.name}</b> <span class="dim">{t.desc}</span>
              </span>
              {done ? (
                <Chip tone="green">已建置</Chip>
              ) : busy?.id === t.id ? (
                <Chip tone="amber">{`還要 ${busy.at - day} 天`}</Chip>
              ) : (
                <Btn small kind="ghost" disabled={!!busy || cash < t.cost} onClick={() => act("research", { id: t.id }, `開始建置${t.name}`)}>
                  {money(t.cost)}・{t.days} 天
                </Btn>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function ReviewCard({ h, act, day }: { h: HotelDeep; act: Act; day: number }) {
  const bad = Math.floor(h.bad ?? 0);
  const used = h.replied?.day === day ? h.replied.n : 0;
  return (
    <Card title="💬 評價回覆" right={<Chip tone={bad >= 5 ? "red" : "dim"}>{`未回覆差評 ${bad}`}</Chip>}>
      <div class="stack">
        <div class="row" style={{ flexWrap: "wrap", gap: 6 }}>
          <Btn small kind="ghost" disabled={bad < 1} onClick={() => act("replyReview", { mode: "apology" }, "已道歉回覆")}>道歉回覆（+{HOTEL_REVIEW.apology}★）</Btn>
          <Btn small kind="ghost" disabled={bad < 1} onClick={() => act("replyReview", { mode: "coupon" }, "已附補償券回覆")}>附補償券 {money(HOTEL_REVIEW.couponCost)}（+{HOTEL_REVIEW.coupon}★）</Btn>
          <Btn small kind="ghost" disabled={(h.fakeUntil ?? 0) > day} onClick={() => act("replyReview", { mode: "fake" }, "已安排好評")}>買好評 {money(HOTEL_REVIEW.fakeCost)}（違法）</Btn>
        </div>
        <p class="small dim">今天已回 {used} 則（免費 {HOTEL_REVIEW.freePerDay} 則，有營業職員可到 {HOTEL_REVIEW.freePerDay * 3} 則）。買好評違反ステマ規制，{HOTEL_REVIEW.fakeDays} 天內可能被查到，扣 {HOTEL_REVIEW.fakePenalty}★。</p>
        <p class="small dim">OTA 房費應收款：{money((h.ar ?? []).reduce((n, x) => n + x.amount, 0))}（{OTA_AR_DAYS} 天後入帳）</p>
      </div>
    </Card>
  );
}

function DeptCard({ h }: { h: HotelDeep }) {
  const rows = [h.acc, ...[...(h.months ?? [])].reverse()].filter((r) => r?.dept).slice(0, 4);
  return (
    <Card title="📒 部門損益">
      <table class="small" style="border-collapse:collapse;width:100%">
        <thead><tr><th style="text-align:left">月份</th><th>客房部</th><th>餐飲部</th><th>溫泉部</th><th>未分配費用</th><th>GOP</th></tr></thead>
        <tbody>
          {rows.map((r) => {
            const d = r!.dept!;
            return (
              <tr key={r!.m}>
                <td>{r === h.acc ? "本月" : r!.m}</td>
                {[d.rooms, d.meal, d.spa, -d.other, d.rooms + d.meal + d.spa - d.other].map((n, i) => <td key={i} style="text-align:right">{money(Math.round(n))}</td>)}
              </tr>
            );
          })}
          {rows.length === 0 && <tr><td colSpan={6} class="dim">還沒有資料</td></tr>}
        </tbody>
      </table>
    </Card>
  );
}

export function HotelGrowthPanel({ h, act, day, level, cash }: { h: HotelDeep; act: Act; day: number; level: number; cash: number }) {
  const g = gradeOf(h);
  const def = GRADES[g - 1]!;
  const chk = gradeCheck(h, day, level);
  const rooms = totalRooms(h);
  const slots = campSlots(h);
  const active = (h.camp ?? []).filter((c) => c.until > day);
  const goals = h.goals;
  const comp = compsetDay(h.site, h.today?.day ?? day);
  const t = h.today;
  const rgi = t && comp.revpar > 0 ? (t.roomRev / Math.max(1, t.rooms) / comp.revpar) * 100 : 0;
  const mpi = t && comp.occ > 0 ? (t.occ / comp.occ) * 100 : 0;
  const ari = t && comp.adr > 0 && t.adr > 0 ? (t.adr / comp.adr) * 100 : 0;
  const month = calendarDay(day).m;
  const months = [...(h.months ?? [])].reverse();
  return (
    <>
      <Card title={`🏯 旅館格 ${def.id}・${def.name}（${"★".repeat(Math.floor(def.star))}${def.star % 1 ? "半" : ""}）`} right={<Chip>客房上限 {def.cap}（現有 {rooms}）</Chip>}>
        <div class="stack">
          <p class="small dim">{def.unlock}。每升一格需求 +4%，但客人期待也 +3（不持續投資料理與服務反而會掉口碑）。</p>
          {h.up && (
            <p class="small">審查中：第 {day} 天起，到第 {h.up.at} 天結案（{REVIEW_DAYS} 天內發生重大事故會失敗，退還一半費用）。</p>
          )}
          {chk && !h.up && (
            <>
              <p class="small"><b>升到 {GRADES[chk.to - 1]!.id}・{GRADES[chk.to - 1]!.name}</b>：費用 {money(chk.def.cost)}（現金 {money(cash)}）</p>
              <div class="stack">
                {chk.needs.map((n) => (
                  <div key={n.label} class="row small">
                    <span>{n.ok ? "✅" : "⬜"} {n.label}</span>
                    <span class="dim">{n.have}</span>
                  </div>
                ))}
              </div>
              <Btn small kind="primary" disabled={!chk.ok} onClick={() => act("stageUp", {}, "已送出升格申請")}>申請升格（掌權者）</Btn>
            </>
          )}
          {!chk && <p class="small">已經是最高格。</p>}
          <div class="row small dim">
            <span>常客 {Math.floor(h.regs ?? 0)}／{regsCap(h)} 位（每位需求 +0.6%）</span>
            {h.mod && h.mod.until > day && <Chip tone="amber">{h.mod.label}：{h.mod.dem !== 0 ? `需求 ${h.mod.dem > 0 ? "+" : ""}${Math.round(h.mod.dem * 100)}%` : `取消率 +${Math.round(h.mod.cancel * 100)}%`}（到第 {h.mod.until} 天）</Chip>}
          </div>
        </div>
      </Card>

      <Card title="🎐 季節企劃" right={<Chip>進行中 {active.length}／{slots} 個企劃槽</Chip>}>
        <div class="stack">
          <p class="small dim">每個企劃 14 天，對特定客群的需求加成；季節企劃只能在當季開始，結束後 30 天內不能重辦。費用按客房數計。</p>
          <div class="row" style="flex-wrap:wrap">
            {CAMPAIGNS.map((c) => {
              const on = active.some((a) => a.id === c.id);
              const inSeason = !c.months || c.months.includes(month);
              const ready = campReady(h, c.id, day);
              return (
                <Btn key={c.id} small kind={on ? "primary" : "ghost"} disabled={on || !inSeason || !ready || active.length >= slots} title={c.blurb} onClick={() => act("startCampaign", { id: c.id }, `已開始「${c.name}」`)}>
                  {c.icon} {c.name} {money(campCost(c, rooms))}{on ? "（進行中）" : !inSeason ? `（${c.months!.join("、")} 月）` : !ready ? "（冷卻中）" : ""}
                </Btn>
              );
            })}
          </div>
          <p class="small dim">完成過：{(h.campDone ?? []).map((id) => CAMP_BY_ID[id]?.name).filter(Boolean).join("、") || "還沒有"}</p>
        </div>
      </Card>

      <Card title="🎯 目標與おもてなしポイント" right={<Chip tone="green">{h.points ?? 0} 點</Chip>}>
        <div class="stack">
          <p class="small dim">每天抽 3 個目標、每週 6 個目標；達成領點數（每日上限 6）。點數不是現金，只能兌換研修名額與評價重審。</p>
          <div class="stack">
            <b class="small">今天的目標</b>
            {(goals?.ids ?? []).map((id) => {
              const d = GOALS_DAILY.find((x) => x.id === id)!;
              return <div key={id} class="small row"><span>⬜ {d.name}</span><span class="dim">{d.hint}・{d.pts} 點</span></div>;
            })}
            {goals?.prev && (
              <>
                <b class="small">昨天的結果</b>
                {goals.prev.ids.map((id) => {
                  const d = GOALS_DAILY.find((x) => x.id === id)!;
                  const ok = goals.prev!.done.includes(id);
                  return <div key={id} class="small row"><span>{ok ? "✅" : "▫️"} {d.name}</span><span class="dim">{ok ? `+${d.pts} 點` : "未達成"}</span></div>;
                })}
              </>
            )}
          </div>
          <div class="stack">
            <b class="small">每週目標（上週結果：{h.wk?.last ? `+${h.wk.last.pts} 點` : "尚未結算"}）</b>
            {GOALS_WEEKLY.map((w) => (
              <div key={w.id} class="small row"><span>{h.wk?.last?.done.includes(w.id) ? "✅" : "▫️"} {w.name}</span><span class="dim">{w.hint}・{w.pts} 點</span></div>
            ))}
          </div>
          <div class="row">
            <Btn small disabled={(h.points ?? 0) < POINTS_REP} onClick={() => act("redeem", { what: "rep" }, "已申請評價重審")}>評價重審（{POINTS_REP} 點，口碑小幅回升）</Btn>
          </div>
        </div>
      </Card>

      <Card title="🏅 成就" right={<Chip>{(h.ach ?? []).length}／{ACHIEVEMENTS.length}</Chip>}>
        <div class="row" style="flex-wrap:wrap;gap:6px">
          {ACHIEVEMENTS.map((a) => {
            const got = (h.ach ?? []).includes(a.id);
            return <Chip key={a.id} tone={got ? "green" : undefined} title={a.hint}>{got ? a.icon : "🔒"} {a.name}</Chip>;
          })}
        </div>
      </Card>

      <Card title="📊 同地區競爭旅館" right={<Chip>RGI {rgi ? Math.round(rgi) : "—"}・MPI {mpi ? Math.round(mpi) : "—"}・ARI {ari ? Math.round(ari) : "—"}</Chip>}>
        <div class="stack">
          <p class="small dim">指數＝我的數字 ÷ 同地區平均 × 100；RGI 看每房營收、MPI 看住房率、ARI 看均價。</p>
          <div style="overflow-x:auto">
            <table class="small" style="border-collapse:collapse;width:100%">
              <thead><tr><th style="text-align:left">旅館</th><th>住房率</th><th>ADR</th><th>RevPAR</th></tr></thead>
              <tbody>
                <tr><td><b>我們</b></td><td style="text-align:right">{t ? pct(t.occ) : "—"}</td><td style="text-align:right">{t ? money(t.adr) : "—"}</td><td style="text-align:right">{t ? money(t.roomRev / Math.max(1, t.rooms)) : "—"}</td></tr>
                {comp.rivals.map((r) => (
                  <tr key={r.id}><td>{r.name}</td><td style="text-align:right">{pct(r.occ)}</td><td style="text-align:right">{money(r.adr)}</td><td style="text-align:right">{money(r.revpar)}</td></tr>
                ))}
                <tr class="dim"><td>平均</td><td style="text-align:right">{pct(comp.occ)}</td><td style="text-align:right">{money(comp.adr)}</td><td style="text-align:right">{money(comp.revpar)}</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </Card>

      <Card title="🧾 月財報">
        <div style="overflow-x:auto">
          <table class="small" style="border-collapse:collapse;width:100%">
            <thead><tr><th style="text-align:left">月份</th><th>客房</th><th>餐飲</th><th>溫泉・源泉</th><th>成本</th><th>GOP</th><th>住房率</th><th>RGI</th></tr></thead>
            <tbody>
              {h.acc && h.acc.days > 0 && <MonthRow r={h.acc} />}
              {months.map((r) => <MonthRow key={r.m} r={r} />)}
              {!h.acc && months.length === 0 && <tr><td colSpan={8} class="dim">還沒有資料</td></tr>}
            </tbody>
          </table>
        </div>
        <p class="small dim">本月（第一列）累計到昨天；GOP＝營收減各項成本（含固定費）。</p>
      </Card>
      <DeptCard h={h} />
      <ReviewCard h={h} act={act} day={day} />
      <TechCard h={h} act={act} day={day} cash={cash} />
    </>
  );
}
