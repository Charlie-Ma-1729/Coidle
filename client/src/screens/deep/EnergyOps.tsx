// 電力事業的「營運與成長」：事件、研發、維護與地方關係、避險、容量拍賣、補助、目標與成就、月報。
// 全部是對 ventureAct 的表單；狀態都在 v.deep.energy。設計見 docs/venture-energy.md（A、C2、E、F）。
import { SITE_BY_ID } from "../../../../shared/src/game/deep/energyPool";
import { esgGrade, peerLcoe, vppActive, ACHIEVEMENTS, DAILY_GOALS, EVENT_BY_ID, EXT, RP_VALUE, TECHS, WEEKLY_GOALS, capClear, dispatchableKw, isDown, localOf, wearOf } from "../../../../shared/src/game/deep/energyExt";
import type { EnergyDeep } from "../../../../shared/src/game/deep/energyTypes";
import { Btn, Card, Chip } from "../../components/ui";
import { money } from "../../format";

type Act = (action: string, args: Record<string, unknown>, ok: string) => void;
const pct = (x: number): string => `${Math.round(x * 100)}%`;
const EPOCH = Math.floor(Date.UTC(2027, 3, 1) / 86_400_000);
const bar = (x: number, tone: string): preact.JSX.Element => (
  <span style="display:inline-block;width:90px;height:8px;background:#3335;border-radius:4px;vertical-align:middle;overflow:hidden">
    <span style={`display:block;height:100%;width:${Math.round(Math.max(0, Math.min(1, x)) * 100)}%;background:${tone}`} />
  </span>
);

export function EnergyEventCard({ st, day, act }: { st: EnergyDeep; day: number; act: Act }) {
  const ev = st.ev;
  if (!ev) return null;
  const def = EVENT_BY_ID[ev.id];
  if (!def) return null;
  const site = ev.site ? SITE_BY_ID[ev.site]?.name : undefined;
  return (
    <Card title={`${def.icon} ${def.title}`} right={<Chip tone="amber">{Math.max(0, ev.deadline - day + 1)} 天內決定，否則走預設</Chip>}>
      <div class="stack" data-testid="energy-event">
        <p class="small">{def.text}{site ? `（${site}）` : ""}</p>
        {def.opts.map((o) => (
          <div key={o.id} class="row">
            <span style="flex:1"><b>{o.label}</b>{o.id === def.def ? <small class="dim">（預設）</small> : null}<br /><small class="dim">{o.hint}</small></span>
            <Btn small kind={o.id === def.def ? "ghost" : "primary"} onClick={() => act("eventPick", { opt: o.id }, `已選擇：${o.label}`)}>選這個</Btn>
          </div>
        ))}
      </div>
    </Card>
  );
}

export function EnergyOps({ st, day, cash, act }: { st: EnergyDeep; day: number; cash: number; act: Act }) {
  const tech = st.tech ?? { done: [], rp: 0 };
  const gen7 = st.gen7 && st.gen7.length ? st.gen7.reduce((p, c) => p + c, 0) / st.gen7.length : 0;
  const q = Math.floor((day - EPOCH) / 90);
  const qDay = day - (EPOCH + q * 90);
  const kw = dispatchableKw(st);
  const cap = st.cap && st.cap.q === q ? st.cap : undefined;
  const lastReport = st.reports?.at(-1);
  const esg = esgGrade(st);
  return (
    <>
      <Card title="🔬 研發" right={<Chip tone="cyan">研發點 {Math.floor(tech.rp * 10) / 10}（1 點折抵 {money(RP_VALUE)}，最多一半）</Chip>}>
        <div class="stack" data-testid="energy-tech">
          {tech.cur && (
            <p class="small">研發中：<b>{TECHS.find((t) => t.id === tech.cur!.id)?.name}</b>　{bar((day - tech.cur.start) / Math.max(1, tech.cur.end - tech.cur.start), "#5cc8ff")}　還要 {Math.max(0, tech.cur.end - day)} 天</p>
          )}
          {TECHS.map((t) => {
            const done = tech.done.includes(t.id);
            const lock = st.rank < t.rank ? `rank ${t.rank}` : t.pre && !tech.done.includes(t.pre) ? `先做「${TECHS.find((x) => x.id === t.pre)!.name}」` : "";
            return (
              <div key={t.id} class="row">
                <span style="flex:1">{done ? "✅ " : ""}{t.name}　<small class="dim">{t.desc}・{money(t.cost)}・{t.days} 天{lock ? `・需要 ${lock}` : ""}</small></span>
                <Btn small kind="ghost" disabled={done || !!tech.cur || !!lock || cash < t.cost * 0.5} onClick={() => act("researchStart", { id: t.id }, `開始研發：${t.name}`)}>研發</Btn>
              </div>
            );
          })}
        </div>
      </Card>

      <Card title="🔧 維護與地方關係">
        <div class="stack" data-testid="energy-maint">
          {st.sites.length === 0 && <p class="small dim">還沒有場址。</p>}
          {st.sites.map((s) => {
            const def = SITE_BY_ID[s.pool]!;
            const down = isDown(st, s, day);
            return (
              <div key={s.id} class="stack" style="border-top:1px solid var(--line,#3334);padding-top:6px">
                <div class="row between">
                  <b>{def.name}</b>
                  <span class="small dim">{down ? "🛑 停機中" : "運轉中"}</span>
                </div>
                <div class="small">設備磨耗 {bar(wearOf(s), wearOf(s) > 0.5 ? "#ff7a7a" : "#ffc14a")} {pct(wearOf(s))}　地方關係 {bar(localOf(s) / 100, localOf(s) < 40 ? "#ff7a7a" : "#5cd68a")} {Math.round(localOf(s))}{s.fund ? "　💴 回饋金" : ""}</div>
                <div class="row">
                  <Btn small kind="ghost" onClick={() => act("maintDo", { site: s.id, depth: "small" }, "已安排小修（停機 1 天）")}>小修</Btn>
                  <Btn small kind="ghost" disabled={st.rank < 2} onClick={() => act("maintDo", { site: s.id, depth: "major" }, "已安排大修（停機 3 天）")}>大修{st.rank < 2 ? "（rank 2）" : ""}</Btn>
                  <Btn small kind="ghost" disabled={!tech.done.includes("r_drone")} onClick={() => act("maintDo", { site: s.id, depth: "drone" }, "無人機巡檢完成")}>無人機{tech.done.includes("r_drone") ? "" : "（研發）"}</Btn>
                  <Btn small kind="ghost" onClick={() => act("localDeal", { site: s.id, offer: "hearing" }, "已舉辦說明會")}>說明會 {money(EXT.hearingCost)}</Btn>
                  <Btn small kind="ghost" onClick={() => act("localDeal", { site: s.id, offer: "plant" }, "已做景觀植栽")}>景觀 {money(EXT.plantCost)}</Btn>
                  <Btn small kind="ghost" disabled={!!s.fund} onClick={() => act("localDeal", { site: s.id, offer: "fund" }, "已簽回饋金協議")}>回饋金 {money(EXT.fundCost)}＋每日 {money(EXT.fundDaily)}</Btn>
                </div>
              </div>
            );
          })}
          <small class="dim">磨耗越高出力越低、越容易故障；小修最划算，大修把磨耗歸零。風力與地熱的地方關係會慢慢下降，低於 40 會引發居民反對事件。</small>
        </div>
      </Card>

      <Card title="🛡️ 避險與容量拍賣" right={<Chip tone="dim">rank 4 避險／rank 3 容量</Chip>}>
        <div class="stack" data-testid="energy-hedge">
          {(st.hedges ?? []).map((h) => (
            <div key={h.id} class="row small">
              <span style="flex:1">{{ swap: "swap", collar: "collar", weather: "天氣保險" }[h.kind]}　{Math.round(h.notional).toLocaleString("en-US")} 度／日　{day < h.start ? "明天起" : `還有 ${Math.max(0, h.end - day)} 天`}　損益 {money(h.pnl)}　保證金 {money(h.margin)}</span>
              <Btn small kind="ghost" onClick={() => act("hedgeClose", { id: h.id }, "已平倉")}>平倉</Btn>
            </div>
          ))}
          <div class="row">
            <small class="dim" style="flex:1">名目量上限＝近 7 日平均發電 {Math.round(gen7).toLocaleString("en-US")} 度的 {EXT.hedgeMaxShare * 100}%；手續費 {EXT.hedgeSpread * 100}%、保證金 {EXT.hedgeMargin * 100}%（到期返還）。30 天損益累計不超過發電收入的 {EXT.hedgeCapShare * 100}%。</small>
          </div>
          <div class="row">
            {(["swap", "collar", "weather"] as const).map((k) => (
              <Btn key={k} small kind="ghost" disabled={st.rank < 4 || gen7 < 200} onClick={() => act("hedgeOpen", { kind: k, notional: Math.floor(gen7 * 0.3), tenor: 7 }, "已開避險")}>
                {{ swap: "swap 7 天", collar: "collar 7 天", weather: "天氣保險 7 天" }[k]}（30%）
              </Btn>
            ))}
          </div>
          <div class="row" style="border-top:1px solid var(--line,#3334);padding-top:6px">
            <span class="small" style="flex:1">
              容量拍賣（每 90 天一季，前 10 天可報價）：可調度容量 <b>{kw} kW</b>（生質＋運轉中的蓄電）。
              {cap ? (cap.won ? `　本季中標 ${cap.kw} kW×¥${cap.clear}／kW／日，累計 ${money(cap.earned)}、罰款 ${money(cap.penalty)}` : `　本季報價 ¥${cap.price} 沒中（清算價 ¥${cap.clear}）`) : `　${qDay < 10 ? "現在可以報價" : `下次報價還要 ${90 - qDay} 天`}`}
            </span>
            {[5, 7, 9].map((p) => (
              <Btn key={p} small kind="ghost" disabled={st.rank < 3 || !!cap || qDay >= 10 || kw < 100} onClick={() => act("capBid", { kw: Math.floor(kw * 0.8), price: p }, `已報價 ¥${p}／kW／日`)}>
                報 ¥{p}
              </Btn>
            ))}
          </div>
          <small class="dim">承諾後，氣溫極端的尖峰警報日如果可調度容量不足，要付 {EXT.capPenalty} 倍罰款。清算價 ¥{EXT.capLow}–{EXT.capHigh} 之間浮動，報價低於它才中標。{void capClear}</small>
          <div class="row small">
            🎰 補助：{st.sub && day <= st.sub.until ? `有效至第 ${st.sub.until - day} 天後，剩 ${money(st.sub.left)} 額度（資本支出折扣 ${pct(st.sub.pct)}）` : "目前沒有補助（每季初會有公募事件，抽中 35%）"}
          </div>
        </div>
      </Card>

      <Card title="🎯 目標與成就" right={<Chip tone="cyan">研發點 {Math.floor(tech.rp * 10) / 10}</Chip>}>
        <div class="stack" data-testid="energy-goals">
          <div class="small dim">今日目標（完成 +0.15 研發點）</div>
          {(st.goals?.ids ?? []).map((g, i) => (
            <div key={g} class="small">{st.goals!.done[i] ? "✅" : "⬜"} {DAILY_GOALS[g]!.name}</div>
          ))}
          {!st.goals && <small class="dim">明天開始抽目標。</small>}
          <div class="small dim">本週目標（完成 +1.5 研發點）</div>
          {(st.weekly?.ids ?? []).map((g) => (
            <div key={g} class="small">⬜ {WEEKLY_GOALS[g]!.name}</div>
          ))}
          <div class="small dim">成就（每個 +3 研發點、+1 信用）</div>
          <div class="row" style="flex-wrap:wrap">
            {ACHIEVEMENTS.map((a) => {
              const got = st.ach?.[a.id] !== undefined;
              return <Chip key={a.id} tone={got ? "green" : "dim"} title={a.text}>{a.icon} {a.name}{got ? " ✓" : ""}</Chip>;
            })}
          </div>
        </div>
      </Card>

      <Card title="🌍 ESG・零售・同業" right={<Chip tone={esg === "A" || esg === "AA" ? "green" : "dim"}>ESG {esg}</Chip>}>
        <div class="stack" data-testid="energy-esg">
          <div class="row">
            <small class="dim" style="flex:1">已註銷証書 {Math.round(st.retired ?? 0).toLocaleString("en-US")} 度（占累計發電 {st.stats.genKWh > 0 ? (((st.retired ?? 0) / st.stats.genKWh) * 100).toFixed(1) : "0"}%；1%／5%／10%／20% ＝ C／B／A／AA）。持有 {Math.round(st.certs?.held ?? 0).toLocaleString("en-US")} 度。A 級以上讓商場觀光客略增。</small>
            <Btn small kind="ghost" disabled={st.rank < 3 || (st.certs?.held ?? 0) <= 0} onClick={() => act("certRetire", {}, "已註銷証書")}>全部註銷（不賣）</Btn>
          </div>
          <div class="row">
            <small class="dim" style="flex:1">集團內供電：商場水電費 −5%（不另收付錢；和其他事業合計最多 −20%）。需 rank 6。</small>
            <Btn small kind={st.supply ? "primary" : "ghost"} disabled={st.rank < 6} onClick={() => act("setSupply", { on: !st.supply }, st.supply ? "已停止集團內供電" : "開始集團內供電")}>{st.supply ? "供電中" : "開始供電"}</Btn>
          </div>
          <small class="dim">虛擬電廠（VPP）：{vppActive(st) ? "運作中" : "研發「虛擬電廠聚合」且有 3 個以上運轉場址後啟用"}</small>
          <small class="dim">同業比較：昨日度電成本 {st.last ? `¥${st.last.lcoe.toFixed(1)}` : "—"}，ひかり再生エネルギー本月平均 ¥{peerLcoe(day).toFixed(1)}。</small>
        </div>
      </Card>

      <Card title="📒 月報" right={lastReport ? <Chip tone="dim">30 天・{Math.max(0, day - lastReport.to)} 天前結出</Chip> : undefined}>
        <div class="stack" data-testid="energy-report">
          {!lastReport && <p class="small dim">每 30 個遊戲日自動結出一份月報（各場址發電與營收、度電成本、避險與容量收支）。</p>}
          {lastReport && (
            <>
              <div class="kv-grid">
                <div><small class="dim">發電</small><b>{Math.round(lastReport.gen).toLocaleString("en-US")} 度</b></div>
                <div><small class="dim">營收</small><b>{money(Object.values(lastReport.rev).reduce((p, c) => p + c, 0) + lastReport.extra.hedge + lastReport.extra.capacity)}</b></div>
                <div><small class="dim">現金成本</small><b>{money(lastReport.cash)}</b></div>
                <div><small class="dim">折舊（非現金）</small><b>{money(lastReport.depr)}</b></div>
                <div><small class="dim">資本支出</small><b>{money(lastReport.capex)}</b></div>
                <div><small class="dim">度電成本</small><b>¥{lastReport.lcoe.toFixed(1)}</b></div>
                <div><small class="dim">平均電價 → 捕獲價</small><b>¥{lastReport.spotAvg.toFixed(1)} → ¥{lastReport.captureAvg.toFixed(1)}</b></div>
                <div><small class="dim">避險／容量／罰款</small><b>{money(lastReport.extra.hedge)}／{money(lastReport.extra.capacity)}／{money(lastReport.extra.penalty)}</b></div>
              </div>
              {lastReport.sites.map((x) => (
                <div key={x.id} class="small row"><span style="flex:1">{SITE_BY_ID[x.id]?.name ?? x.id}</span><span>{Math.round(x.gen).toLocaleString("en-US")} 度　{money(x.rev)}</span></div>
              ))}
            </>
          )}
          {(st.evLog ?? []).length > 0 && (
            <>
              <div class="small dim">最近的事件</div>
              {[...(st.evLog ?? [])].reverse().slice(0, 5).map((l, i) => (
                <div key={i} class="small">{EVENT_BY_ID[l.id]?.icon} {EVENT_BY_ID[l.id]?.title}：{l.opt} → {l.text}</div>
              ))}
            </>
          )}
        </div>
      </Card>
    </>
  );
}
