import { useState } from "preact/hooks";
import { UNDERCURRENT, PEEK_COST_RATE,
  TICKS_PER_DAY,
  homePrefOf,
  prefKm,
  tenderLocalBonus,
  ALL_VENTURE_DEFS,
  baseKind,
  instanceName,
  specOfKey,
  ELECTION_TENDER,
  PREFECTURE_NAME,
  TENDER,
  auditChance,
  checkBid,
  collusionFeeFor,
  colluder,
  contractCostRatio,
  contractMargin,
  creditOf,
  mergeTaxRec,
  registerFiscalBands,
  taxRank,
  jvTenderCredit,
  brandCredit,
  brandOf,
  dayOfTick,
  depositFor,
  gradeFor,
  ventureGradeHook,
  normalMarginOf,
  openOn,
  qualityOf,
  scoreOf,
  type GState,
  type PublicMallState,
  type Tender,
} from "@coidle/shared";
import { Btn, Card, Chip } from "../components/ui";
import { dateText, money } from "../format";
import { groupPage, run } from "../store";

const SIZE_LABEL = { S: "小型", M: "中型", L: "大型" } as const;
const avgRevenue = (v: GState): number => {
  const last = v.hist.slice(-7);
  if (last.length === 0) return 0;
  const avg = last.reduce((a, r) => a + r.revenue, 0) / last.length;
  return Math.max(0, avg - (v.tn?.contracts ?? []).reduce((a, c) => a + c.price, 0));
};
const cashOf = (s: PublicMallState, v: GState): number => v.cash ?? s.funds;
const groupBids = (s: PublicMallState, tenderId: string, except: string): boolean =>
  Object.entries((s.ventures ?? {}) as Record<string, GState>).some(([k, o]) => k !== except && !!o.tn?.bids[tenderId]);

/** 事業頁的「政府標案」：資格、投標中、履約中、可投標的案子 */
export function TenderPanel({ s, v, vkey, kind }: { s: PublicMallState; v: GState; vkey: string; kind: string }) {
  const day = dayOfTick(s.tick);
  const book = v.tn;
  // 能投的排前面，資格或上限不夠的排後面
  const hook = ventureGradeHook(vkey, v);
  const gradeIn = (p: string) => hook?.(p) ?? gradeFor(book, p);
  const ctxOf = (t: Tender) => ({ day, avgRevenue: avgRevenue(v), cash: cashOf(s, v), groupAlreadyBid: groupBids(s, t.id, vkey), gradeOf: hook });
  registerFiscalBands(s.govBands);
  const rank = taxRank(mergeTaxRec([s.taxRec, s.taxPeer]), day);
  const open = openOn(day, kind)
    .filter((t) => !book?.bids[t.id])
    .map((t) => ({ t, ok: !checkBid(book, t, defaultPrice(v, t), ctxOf(t)) }))
    .sort((a, b) => Number(b.ok) - Number(a.ok) || a.t.closes - b.t.closes)
    .map((x) => x.t);
  const prefs = ["osaka", "hyogo", "kyoto", "nara", "wakayama"];
  return (
    <Card title="🏛️ 政府標案" right={<Chip tone="cyan">資格 大阪府 {gradeIn("osaka")} 級</Chip>}>
      <div class="stack">
        <p class="small dim">
          政府案由事業出面投標、集團背書（保證金從事業自己的現金出）。總合評価＝價格＋品質＋信用；對手是幾家一起投標的集團。合約收入有上限（合約合計 ≤ 事業日營收 {Math.round(TENDER.capShare * 100)}%），毛利比日常營運薄；不影響名錄排名與賽季分數。履約完成累積實績，各府縣各自升級。
        </p>
        <div class="row" style={{ flexWrap: "wrap", gap: 6 }}>
          {prefs.map((p) => (
            <Chip key={p} tone={gradeIn(p) === "D" ? "dim" : "green"}>
              {PREFECTURE_NAME[p] ?? p} {gradeIn(p)}・實績 {book?.done[p] ?? 0}
            </Chip>
          ))}
          <Chip tone="dim">信用 {Math.round(creditOf(book))}</Chip>
          {rank.label !== "普通" && <Chip tone={rank.bonus > 0 ? "green" : "amber"}>{rank.label}</Chip>}
          {(book?.breach ?? 0) > 0 && <Chip tone="red">違約／查獲 {book!.breach} 次</Chip>}
          {(book?.ban ?? 0) >= day && <Chip tone="red">指名停止到 {book!.ban} 日</Chip>}
        </div>

        {(book?.contracts.length ?? 0) > 0 && (
          <div class="stack">
            <b class="small">履約中</b>
            {book!.contracts.map((c) => (
              <div key={c.tenderId} class="small">
                {c.issuer}「{c.title}」　每日 {money(c.price)}　{c.start > day ? `${c.start - day} 天後開始` : `剩 ${Math.max(0, c.end - day + 1)} 天`}
                {c.slips > 0 && <span class="dim">　出狀況 {c.slips}/3</span>}
              </div>
            ))}
          </div>
        )}

        {Object.keys(book?.bids ?? {}).length > 0 && (
          <div class="stack">
            <b class="small">投標中</b>
            {Object.values(book!.bids).map((b) => {
              const t = openOn(day, kind).find((x) => x.id === b.tenderId) ?? null;
              return (
                <div key={b.tenderId} class="row" style={{ justifyContent: "space-between", gap: 8 }}>
                  <span class="small">
                    {t ? `${t.issuer.name}「${t.title}」` : b.tenderId}　報價 {money(b.price)}／日　{t ? `${dateText(t.closes * TICKS_PER_DAY)} 開標` : ""}
                  </span>
                  {t && day < t.closes && (
                    <Btn small kind="ghost" onClick={() => run({ type: "tenderWithdraw", kind: vkey, tenderId: b.tenderId }, "已撤標（扣 20% 保證金）")}>
                      撤標
                    </Btn>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <b class="small">可投標的案子（{open.length}）</b>
        {open.length === 0 && <p class="small dim">目前沒有新的公告，每天都會有新案子。</p>}
        {open.map((t) => (
          <TenderRow key={t.id} s={s} v={v} vkey={vkey} t={t} day={day} />
        ))}

        {(book?.recent.length ?? 0) > 0 && (
          <div class="stack">
            <b class="small">最近結果</b>
            {book!.recent.map((r, i) => (
              <div key={i} class="small dim">
                {r.day} 日　{r.title}　{r.won ? "✅ 得標／完成" : r.winner === "違約" ? "❌ 違約" : `落標（${r.winner}）`}
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}

/** 預設報價：預算的 88%，但不超過事業還能承接的日金額上限（超過了就退到上限，至少是低價調查基準） */
function defaultPrice(v: GState, t: Tender): number {
  const lo = Math.ceil(t.budget * TENDER.floorRatio);
  const room = Math.floor(avgRevenue(v) * TENDER.capShare - (v.tn?.contracts ?? []).reduce((a, c) => a + c.price, 0));
  return Math.max(lo, Math.min(Math.round(t.budget * 0.88), room));
}

function TenderRow({ s, v, vkey, t, day }: { s: PublicMallState; v: GState; vkey: string; t: Tender; day: number }) {
  const lo = Math.ceil(t.budget * TENDER.floorRatio);
  const [price, setPrice] = useState(defaultPrice(v, t));
  const [collude, setCollude] = useState(false);
  const book = v.tn;
  const q = qualityOf(v.hist.length, book);
  const c = brandCredit(jvTenderCredit(creditOf(book), v.jv?.rel), brandOf(s.group));
  const myScore = scoreOf(t.weights, price, t.budget, q, c);
  const players = s.world.tenderRivals?.[t.id] ?? []; // 其他玩家集團對這份標案的投標（D3 互搶）
  const rivalScores = [...t.rivals.map((r) => scoreOf(t.weights, Math.round(t.budget * r.priceRatio), t.budget, r.quality, r.credit)), ...players.map((x) => x.score)];
  const err = checkBid(book, t, price, { day, avgRevenue: avgRevenue(v), cash: cashOf(s, v), groupAlreadyBid: groupBids(s, t.id, vkey), gradeOf: ventureGradeHook(vkey, v) });
  const better = rivalScores.filter((x) => x >= myScore).length;
  const mg = contractMargin(price, t.budget, contractCostRatio(normalMarginOf(v.hist)));
  return (
    <div class="card-inner" style={{ border: "1px solid var(--line, #2a3150)", borderRadius: 8, padding: 8 }}>
      <div class="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
        <b class="small">
          {t.election ? "🗳️ " : ""}{t.title}　<span class="dim">{t.issuer.name}</span>
        </b>
        <span class="row" style={{ gap: 4 }}>
          {t.election && <Chip tone="green">選舉案・得標品牌 +{ELECTION_TENDER.brandBonus}</Chip>}
          {s.site && (() => {
            const lb = tenderLocalBonus(s.site, t.issuer.pref);
            const km = Math.round(prefKm(homePrefOf(s.site), t.issuer.pref as never));
            return <Chip tone={lb >= 8 ? "green" : lb > 0 ? "cyan" : "dim"}>{lb >= 8 ? "在地案 信用 +8" : lb > 0 ? "同地區 信用 +4" : `離你約 ${km} km`}</Chip>;
          })()}
          <Chip tone="dim">{SIZE_LABEL[t.size]}</Chip>
          <Chip tone={err?.startsWith("入札資格") ? "red" : "dim"}>要 {t.minGrade} 級</Chip>
        </span>
      </div>
      <p class="small dim">
        {t.period} 天・預算上限 {money(t.budget)}／日・{dateText(t.closes * TICKS_PER_DAY)} 開標・對手 {t.rivals.length} 家・評分 價格 {Math.round(t.weights.price * 100)}％／品質 {Math.round(t.weights.quality * 100)}％／信用 {Math.round(t.weights.credit * 100)}％
      </p>
      {players.length > 0 && (
        <p class="small" style={{ color: "var(--warn, #f0a35e)" }}>
          🥊 其他玩家集團也投了這份標案：{players.map((x) => `${x.name}（評分 ${x.score}）`).join("、")}。評分最高者得標，同分看投標識別碼。
        </p>
      )}
      <div class="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <input type="number" inputMode="numeric" min={lo} max={t.budget} step={500} value={price} onChange={(e) => setPrice(Number((e.target as HTMLInputElement).value))} style={{ width: "9em" }} />
        <span class="small">
          報價 <b>{money(price)}</b>／日
        </span>
      </div>
      <p class="small dim">
        你的評分約 {myScore}（品質 {Math.round(q)}・信用 {Math.round(c)}）・{better === 0 ? "目前領先全部對手" : `落後 ${better} 家對手`}・保證金 {money(depositFor(price, t.period))}・合約總額 {money(price * t.period)}
      </p>
      <p class="small" style={{ color: mg.perDay < 0 ? "var(--warn, #f0a35e)" : undefined }}>
        預估每日毛利 {money(mg.perDay)}（{(mg.rate * 100).toFixed(1)}%）{mg.perDay < 0 ? "：報價低於履約成本，會虧本" : ""}
      </p>
      <label class="small row" style={{ gap: 6, alignItems: "center" }}>
        <input type="checkbox" checked={collude} onChange={() => setCollude(!collude)} />
        <span>談合（違法）</span>
      </label>
      {collude && (
        <p class="small" style={{ color: "var(--warn, #f0a35e)" }}>
          付談合費 {money(collusionFeeFor(price, t.period))}（不退），評分最高的對手「{colluder(t)?.name}」會配合不認真投標。開標時有 {auditChance(book)}% 機率被稽查，每談合一次機率再加 {TENDER.auditPerPast}%：被查到罰款 {Math.round(TENDER.auditFine * 100)}% 合約總額、沒收保證金、指名停止 {TENDER.banDays} 天、違約紀錄 +1（入札資格與信用下降），並公開。
        </p>
      )}
      {err && <p class="small" style={{ color: "var(--warn, #f0a35e)" }}>{err}</p>}
      {UNDERCURRENT.enabled && (
        <Btn small onClick={() => run({ type: "tenderPeek", kind: vkey, tenderId: t.id }, "派人去打聽了，明天回報")}>
          🕵️ 打探底價 {money(Math.round(t.budget * PEEK_COST_RATE))}
        </Btn>
      )}
      <Btn small kind="primary" disabled={!!err} onClick={() => run({ type: "tenderBid", kind: vkey, tenderId: t.id, price, ...(collude ? { collude: true } : {}) }, collude ? "已投標（談合）" : "已投標")}>
        投標
      </Btn>
    </div>
  );
}

const ventureLabel = (key: string, v: GState): string => {
  const spec = specOfKey(key);
  return spec ? instanceName(spec, key, v) : (ALL_VENTURE_DEFS.find((d) => d.kind === baseKind(key))?.name ?? key);
};

/** 集團首頁的「標案」卡：各事業進行中的數量與可投標的案子數；點進事業頁投標 */
export function TenderSummary({ s }: { s: PublicMallState }) {
  const day = dayOfTick(s.tick);
  const vents = Object.entries((s.ventures ?? {}) as Record<string, GState>).filter(([k]) => k !== "staffing");
  const rows = vents
    .map(([key, v]) => ({ key, v, open: openOn(day, key.split("#")[0]!).filter((t) => !v.tn?.bids[t.id]).length }))
    .filter((r) => r.v.hist !== undefined);
  if (rows.length === 0) return null;
  const bids = rows.reduce((a, r) => a + Object.keys(r.v.tn?.bids ?? {}).length, 0);
  const contracts = rows.reduce((a, r) => a + (r.v.tn?.contracts.length ?? 0), 0);
  const income = rows.reduce((a, r) => a + (r.v.tn?.contracts ?? []).filter((c) => c.start <= day && c.end >= day).reduce((x, c) => x + c.price, 0), 0);
  return (
    <Card title="🏛️ 政府標案" right={<Chip tone="cyan">投標中 {bids}・履約中 {contracts}</Chip>}>
      <div class="stack">
        <p class="small dim">各事業每天都有新的政府公告；由事業出面投標、集團背書。{income > 0 ? `目前履約中的合約每日收入合計 ${money(income)}。` : "點下面的事業進入標案頁投標。"}</p>
        <div class="row" style={{ flexWrap: "wrap", gap: 6 }}>
          {rows.map((r) => (
            <Btn key={r.key} small kind="ghost" onClick={() => (groupPage.value = r.key)}>
              {ventureLabel(r.key, r.v)}　可投 {r.open} 件
            </Btn>
          ))}
        </div>
      </div>
    </Card>
  );
}
