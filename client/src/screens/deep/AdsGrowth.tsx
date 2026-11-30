// 廣告事業第三期的畫面片段：成長（升階、技術樹）、目標與成就、報表、檔期表。歸「ads」那個子對話所有。
import { worldEntity, type GState } from "@coidle/shared";
import { AD_STAGES, PLACEMENT_BY_ID, maskName, type AdContract, type AdsDeep } from "../../../../shared/src/game/deep/adsData";
import { ACHIEVEMENTS, GOAL_BY_ID, MAX_STAGE, STAGE_FEE, TECHS, hasTech, researchBlock, summarize } from "../../../../shared/src/game/deep/adsGrowth";
import { Btn, Card, Chip } from "../../components/ui";
import { money } from "../../format";
import { advertiserHue } from "./AdsMap";

type Act = (action: string, args: Record<string, unknown>, ok: string) => void;
const LINE = "display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:6px";
const nameOf = (entity: string): string => worldEntity(entity)?.name ?? entity;
const pct = (n: number): string => `${Math.round(n * 100)}%`;

function Bar({ value, tone = "#4fe3ff" }: { value: number; tone?: string }) {
  return (
    <div style="height:6px;background:rgba(128,128,128,.25);border-radius:3px;overflow:hidden;min-width:80px;flex:1">
      <div style={`height:100%;width:${Math.round(Math.min(1, Math.max(0, value)) * 100)}%;background:${tone}`} />
    </div>
  );
}

export function StageCard({ a, v, level, act }: { a: AdsDeep; v: GState; level: number; act: Act }) {
  const next = AD_STAGES.find((x) => x.n === a.stage + 1);
  const fee = next ? STAGE_FEE[next.n] ?? 0 : 0;
  const okScore = !!next && a.score >= next.score;
  const okLevel = !!next && level >= next.level;
  const okCash = (v.cash ?? 0) >= fee;
  return (
    <Card title="媒體網階段" right={<Chip tone="cyan">M{a.stage}</Chip>}>
      {next && a.stage < MAX_STAGE ? (
        <>
          <div style={LINE}>
            <span>
              升到 <strong>M{next.n}・{next.name}</strong>
            </span>
            <Bar value={a.score / next.score} tone={okScore ? "#5ad17a" : "#4fe3ff"} />
            <span class="dim">
              媒體分 {Math.floor(a.score).toLocaleString("en-US")}／{next.score.toLocaleString("en-US")}
            </span>
          </div>
          <div style={LINE}>
            <Chip tone={okLevel ? "green" : "red"}>商場 Lv.{next.level}</Chip>
            <Chip tone={okScore ? "green" : "dim"}>媒體分 {next.score.toLocaleString("en-US")}</Chip>
            <Chip tone={okCash ? "green" : "red"}>升階費 {money(fee)}</Chip>
            <Btn small kind="primary" disabled={!okScore || !okLevel || !okCash} onClick={() => act("advance", {}, `已升到 M${next.n}`)}>
              付費升階
            </Btn>
          </div>
        </>
      ) : (
        <p class="dim">已是目前最高階（M{MAX_STAGE}）。M6 聯播網與 M7 媒體集團在之後的期數開放。</p>
      )}
    </Card>
  );
}

export function TechCard({ a, v, day, act }: { a: AdsDeep; v: GState; day: number; act: Act }) {
  const doing = a.research;
  return (
    <Card title="媒體技術樹" right={<Chip>{a.tech?.length ?? 0}/{TECHS.length}</Chip>}>
      {doing && (
        <div style={LINE}>
          <Chip tone="amber">研發中</Chip>
          <span>
            {TECHS.find((t) => t.id === doing.id)?.icon} {TECHS.find((t) => t.id === doing.id)?.name}・還要 {Math.max(0, doing.doneDay - day)} 天
          </span>
        </div>
      )}
      {TECHS.map((t) => {
        const done = hasTech(a, t.id);
        const why = done ? "已完成" : researchBlock(a, t.id, day);
        const busy = doing?.id === t.id;
        const locked = !done && !busy && !!why && /先研發/.test(why);
        return (
          <div key={t.id} style={`${LINE};opacity:${locked ? 0.55 : 1}`}>
            <span style="min-width:9.5em">
              {t.icon} {t.name}
            </span>
            {done ? <Chip tone="green">完成</Chip> : busy ? <Chip tone="amber">研發中</Chip> : <Chip tone="dim">{money(t.cost)}・{t.days} 天</Chip>}
            <span class="dim" style="flex:1;min-width:10em">
              {t.fx}
              {t.need.length > 0 && !done ? `（需要：${t.need.map((n) => TECHS.find((x) => x.id === n)?.name).join("、")}）` : ""}
            </span>
            {!done && !busy && (
              <Btn small disabled={!!why || (v.cash ?? 0) < t.cost} onClick={() => act("research", { id: t.id }, "已開始研發")}>
                研發
              </Btn>
            )}
          </div>
        );
      })}
    </Card>
  );
}

export function GoalsCard({ a }: { a: AdsDeep }) {
  const g = a.goals;
  const row = (id: string, done: boolean) => (
    <div key={id} style={LINE}>
      <Chip tone={done ? "green" : "dim"}>{done ? "✔" : "…"}</Chip>
      <span style={done ? "text-decoration:line-through;opacity:.7" : ""}>{GOAL_BY_ID[id]?.name}</span>
      <span class="dim">媒體分 +{GOAL_BY_ID[id]?.score}</span>
    </div>
  );
  return (
    <Card title="目標與成就" right={<Chip>累計完成 {a.st?.goalsDone ?? 0} 項</Chip>}>
      <div class="dim">今日目標（{g?.ids.length ?? 0} 項，每天換）</div>
      {g?.ids.length ? g.ids.map((id) => row(id, g.done.includes(id))) : <p class="dim">明天開始出題。</p>}
      <div class="dim" style="margin-top:8px">本週目標（週日結算）</div>
      {g?.wids.length ? g.wids.map((id) => row(id, g.wdone.includes(id))) : <p class="dim">下週開始出題。</p>}
      <div class="dim" style="margin-top:8px">成就 {Object.keys(a.ach ?? {}).length}/{ACHIEVEMENTS.length}</div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:4px">
        {ACHIEVEMENTS.map((x) => {
          const at = a.ach?.[x.id];
          return (
            <span key={x.id} class={`chip ${at !== undefined ? "chip-amber" : "chip-dim"}`} title={x.how} style={at === undefined ? "opacity:.6" : ""}>
              {x.icon} {x.name}
            </span>
          );
        })}
      </div>
      <p class="dim" style="margin-top:6px">每個成就給媒體分 +25、口碑 +0.5。目標只給媒體分，不給現金。</p>
    </Card>
  );
}

/** 逐日營收與成本的小長條圖（最近 14 天） */
function Spark({ a }: { a: AdsDeep }) {
  const h = (a.hist ?? []).slice(-14);
  if (h.length < 2) return <p class="dim">資料還不夠，過幾天就有報表。</p>;
  const max = Math.max(1, ...h.map((x) => Math.max(x.rev, x.cost)));
  const W = 280;
  const H = 56;
  const bw = W / h.length;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style="width:100%;max-width:560px;max-height:110px;height:auto" role="img" aria-label="最近 14 天營收與成本">
      {h.map((x, i) => (
        <g key={x.day}>
          <rect x={i * bw + 1} y={H - (x.rev / max) * H} width={bw / 2 - 1} height={(x.rev / max) * H} fill="#5ad17a" />
          <rect x={i * bw + bw / 2} y={H - (x.cost / max) * H} width={bw / 2 - 1} height={(x.cost / max) * H} fill="#ef6a5b" />
        </g>
      ))}
    </svg>
  );
}

export function ReportCard({ a, day }: { a: AdsDeep; day: number }) {
  const hist = a.hist ?? [];
  const w = summarize(hist, 7);
  const m = summarize(hist, 28);
  const active = a.contracts.filter((c) => c.startDay <= day && day < c.endDay);
  const daily = (c: AdContract): number => (c.billing === "cpm" ? (c.guaranteed / 1000) * c.cpm : c.fee);
  const tot = active.reduce((n, c) => n + daily(c), 0);
  const byAd = new Map<string, number>();
  for (const c of active) byAd.set(c.advertiser, (byAd.get(c.advertiser) ?? 0) + daily(c));
  const top3 = [...byAd.values()].sort((x, y) => y - x).slice(0, 3).reduce((n, x) => n + x, 0);
  const closed = a.closed.length;
  const good = a.closed.filter((c) => c.sat >= 70).length;
  const row = (label: string, x: ReturnType<typeof summarize>) => (
    <tr>
      <td>{label}</td>
      <td style="text-align:right">{money(x.rev)}</td>
      <td style="text-align:right">{money(x.cost)}</td>
      <td style={`text-align:right;color:${x.profit >= 0 ? "#5ad17a" : "#ef6a5b"}`}>{money(x.profit)}</td>
      <td style="text-align:right">{pct(x.fill)}</td>
    </tr>
  );
  return (
    <Card title="報表" right={<Chip>近 {hist.length} 天</Chip>}>
      <Spark a={a} />
      <div class="dim">綠＝營收、紅＝成本（最近 14 天，每天兩根）</div>
      <div style="overflow-x:auto">
        <table style="width:100%;margin-top:6px;font-size:.88rem;border-collapse:collapse">
          <thead>
            <tr class="dim">
              <td />
              <td style="text-align:right">營收</td>
              <td style="text-align:right">成本</td>
              <td style="text-align:right">淨利</td>
              <td style="text-align:right">利用率</td>
            </tr>
          </thead>
          <tbody>
            {row("近 7 天", w)}
            {row("近 28 天", m)}
          </tbody>
        </table>
      </div>
      <div style={LINE}>
        <Chip tone={tot > 0 && top3 / tot > 0.7 ? "amber" : "dim"}>客戶集中度（前三大）{tot > 0 ? pct(top3 / tot) : "—"}</Chip>
        <Chip tone="dim">結案好評率 {closed > 0 ? pct(good / closed) : "—"}（{good}/{closed}）</Chip>
        <Chip tone="dim">累計曝光 {Math.round(a.imps).toLocaleString("en-US")}</Chip>
      </div>
    </Card>
  );
}

/** 檔期表：未來 14 天、每份合約一列（含排隊中與競標），顏色＝廣告主 */
export function ScheduleCard({ a, day }: { a: AdsDeep; day: number }) {
  const N = 14;
  const rows = [...a.contracts].sort((p, q) => p.startDay - q.startDay || (p.id < q.id ? -1 : 1));
  const days = Array.from({ length: N }, (_, i) => day + i);
  return (
    <Card title="檔期表（未來 14 天）">
      {rows.length === 0 && (a.auction ?? []).length === 0 && <p class="dim">還沒有檔期。簽下候選案後會出現在這裡。</p>}
      <div style="overflow-x:auto">
        <div style="min-width:420px">
          <div class="dim" style={`display:grid;grid-template-columns:8.5em repeat(${N},1fr);gap:1px;font-size:.72rem`}>
            <span />
            {days.map((d) => (
              <span key={d} style="text-align:center">
                {(d - day) % 7 === 0 ? "今" : d - day}
              </span>
            ))}
          </div>
          {rows.map((c) => {
            const hue = advertiserHue(c.advertiser);
            return (
              <div key={c.id} style={`display:grid;grid-template-columns:8.5em repeat(${N},1fr);gap:1px;margin-top:2px;align-items:center`}>
                <span style="font-size:.78rem;overflow:hidden;white-space:nowrap;text-overflow:ellipsis" title={`${nameOf(c.advertiser)}・${maskName(c.mask)}`}>
                  {nameOf(c.advertiser)}・{maskName(c.mask)}
                </span>
                {days.map((d) => {
                  const on = c.startDay <= d && d < c.endDay;
                  const queued = on && c.startDay > day;
                  return <span key={d} title={on ? `${Object.entries(c.alloc).map(([id, n]) => `${PLACEMENT_BY_ID[id]?.name}×${n}`).join("、")}` : ""} style={`height:14px;border-radius:2px;background:${on ? `hsl(${hue} 60% ${queued ? 38 : 50}%)` : "rgba(128,128,128,.14)"};${queued ? "opacity:.65" : ""}${d === c.endDay - 1 && on ? ";outline:1px solid rgba(255,255,255,.5)" : ""}`} />;
                })}
              </div>
            );
          })}
          {(a.auction ?? []).map((l) => (
            <div key={l.id} style={`display:grid;grid-template-columns:8.5em repeat(${N},1fr);gap:1px;margin-top:2px;align-items:center`}>
              <span style="font-size:.78rem">🔨 {PLACEMENT_BY_ID[l.type]?.name}晚檔</span>
              {days.map((d) => (
                <span key={d} style={`height:14px;border-radius:2px;background:${d === l.day ? "#ffd166" : "rgba(128,128,128,.14)"}`} />
              ))}
            </div>
          ))}
        </div>
      </div>
      <p class="dim" style="margin-top:6px">亮色＝在檔、暗色＝排隊中、白框＝最後一天；金色＝上架競標的晚檔。</p>
    </Card>
  );
}
