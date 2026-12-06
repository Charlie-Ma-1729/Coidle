import { useEffect, useState } from "preact/hooks";
import {
  BIZ_INSURANCE,
  LENDERS,
  LENDER_ORDER,
  LEND,
  peerDue,
  LOAN_MIN,
  PRODUCTS,
  RESTRUCTURE_MISSED_DAYS,
  loanDue,
  type FinanceView,
  type InsurerView,
  type LenderView,
  type PeerLoan,
  type Loan,
  type LoanProduct,
  type PublicMallState,
  type Quote,
} from "@coidle/shared";
import { api } from "../api";
import { confirmThen } from "../components/ConfirmHost";
import { Btn, Card, Chip, Empty, Field } from "../components/ui";
import { gameDeadline, money, num } from "../format";
import { mallId, run, state, toast } from "../store";
import { BankruptcyCard } from "./Bankruptcy";

const GRADE_TONE = { A: "green", B: "green", C: "cyan", D: "amber", E: "red" } as const;
const CLIMATE_TONE = { loose: "green", normal: "dim", tight: "amber" } as const;
const DECISION: Record<Quote["decision"], { label: string; tone: "green" | "amber" | "red" }> = {
  approve: { label: "可核准", tone: "green" },
  reduced: { label: "降額核准", tone: "amber" },
  decline: { label: "會被婉拒", tone: "red" },
};
const pct = (r: number) => `${(r * 100).toFixed(2)}%`;

/** 融資與保險視圖：每次商場狀態有變（借還款、跨日）就重新預審 */
function useFinanceView(): FinanceView | null {
  const id = mallId.value;
  const s = state.value;
  const [view, setView] = useState<FinanceView | null>(null);
  const key = `${Math.floor((s?.tick ?? 0) / 72)}|${s?.finance?.loans.length ?? 0}|${Math.round((s?.funds ?? 0) / 1000)}|${s?.finance?.insurance ?? 0}|${s?.finance?.restructure ? 1 : 0}`;
  useEffect(() => {
    if (id === null) return;
    let alive = true;
    api
      .finance(id)
      .then((v) => alive && setView(v))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [id, key]);
  return view;
}

/** 承保方：霞生命保険（系統）或其他玩家開的保險公司。保費率與保額都由系統公式決定，只能選要不要、向誰投保 */
function InsurerPicker({ level, current, authority }: { level: number; current: number | undefined; authority: boolean }) {
  const id = mallId.value;
  const [list, setList] = useState<InsurerView[]>([]);
  const [busy, setBusy] = useState(false);
  const tickKey = Math.floor((state.value?.tick ?? 0) / 288);
  useEffect(() => {
    if (id === null) return;
    let alive = true;
    api
      .insurers(id)
      .then((r) => alive && setList(r.insurers))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [id, tickKey, current, level]);
  if (list.length === 0 && current === undefined) return null;
  const choose = async (insurer: number | null) => {
    if (id === null) return;
    setBusy(true);
    try {
      const r = await api.chooseInsurer(id, level, insurer);
      setList(r.insurers);
      toast(insurer === null ? "已改回霞生命保険" : "已改向玩家保險公司投保", "ok");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="stack" style={{ borderTop: "1px solid var(--line, #3333)", paddingTop: "8px" }}>
      <b class="small">承保方</b>
      <label class="row between">
        <span class="row" style={{ gap: "6px" }}>
          <input type="radio" name="insurer" checked={current === undefined} disabled={!authority || busy || current === undefined} onChange={() => void choose(null)} />
          <span>霞生命保険（系統）</span>
        </span>
        <span class="small dim">賠得起、不會倒；保費離開遊戲</span>
      </label>
      {list.map((x) => {
        const why = x.block[level] ?? null;
        const mine = current === x.mallId;
        return (
          <label key={x.mallId} class="row between">
            <span class="row" style={{ gap: "6px" }}>
              <input type="radio" name="insurer" checked={mine} disabled={!authority || busy || mine || why !== null} onChange={() => void choose(x.mallId)} />
              <span>
                {x.ventureName}（{x.mallName}）
              </span>
            </span>
            <span class="small dim">{mine ? "目前投保中" : why ?? `承保額度 ${money(x.exposure)}／${money(x.limit)}`}</span>
          </label>
        );
      })}
      <p class="small dim">玩家保險公司的保費會進對方的事業帳；理賠由對方付，付不起時系統先墊付、對方進入重整。保費率與保額跟霞生命保険一樣由系統公式決定。</p>
    </div>
  );
}

/** 向玩家金融業借款（階段 8.2）：條件由系統公式決定（評等→利率、額度），只能選向誰借、借多少 */
function PlayerLenders({ authority }: { authority: boolean }) {
  const id = mallId.value;
  const s = state.value;
  const [list, setList] = useState<LenderView[]>([]);
  const [amt, setAmt] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const key = `${Math.floor((s?.tick ?? 0) / 288)}|${s?.finance?.peer?.length ?? 0}`;
  useEffect(() => {
    if (id === null) return;
    let alive = true;
    api
      .lenders(id)
      .then((r) => alive && setList(r.lenders))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [id, key]);
  const peer: PeerLoan[] = s?.finance?.peer ?? [];
  if (list.length === 0 && peer.length === 0) return null;
  const borrow = async (lender: number, amount: number) => {
    if (id === null) return;
    setBusy(true);
    try {
      const r = await api.borrowFromPlayer(id, lender, amount);
      setList(r.lenders);
      toast("借款成立", "ok");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };
  const repay = async (loanId: string) => {
    if (id === null) return;
    setBusy(true);
    try {
      const r = await api.repayToPlayer(id, loanId);
      setList(r.lenders);
      toast("已還清", "ok");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="🤝 向玩家金融業借款" right={<Chip tone={peer.length > 0 ? "amber" : "dim"}>{peer.length > 0 ? `借款中 ${peer.length} 筆` : "可借"}</Chip>}>
      <div class="stack">
        <p class="small dim">
          別的玩家開的金融業可以把現金借給你。固定 {LEND.termDays} 個遊戲日、每天還一期本金加利息；利率與額度由你的評等決定，不能議價。連續逾期會進重整，逾期過久就是違約：對方虧本金、你的信用大扣、{LEND.banDays} 個遊戲日內不能再向玩家借款。不能借給關係企業，也不能跟同一家來回借貸。
        </p>
        {peer.map((l) => {
          const due = peerDue(l, s?.tick ?? 0);
          return (
            <div key={l.id} class="row between" style={{ borderTop: "1px solid var(--line, #3333)", paddingTop: "8px" }}>
              <span class="small">
                <b>{l.lenderName}</b>　未還 {money(l.outstanding)}（借 {money(l.principal)}）・日利 {pct(l.dailyRate)}・{gameDeadline(l.dueTick, s?.tick ?? 0)}到期・本期約 {money(due.total)}
                {l.missedDays > 0 && <Chip tone="red">逾期 {l.missedDays} 期</Chip>}
              </span>
              <Btn small kind="ghost" disabled={!authority || busy} onClick={() => void repay(l.id)}>
                提前還清
              </Btn>
            </div>
          );
        })}
        {list.map((x) => {
          const v = amt[x.mallId] ?? "";
          const n = Math.floor(Number(v));
          const ok = authority && !busy && x.block === null && Number.isInteger(n) && n >= LEND.minLoan && n <= x.limit;
          return (
            <div key={x.mallId} class="stack" style={{ borderTop: "1px solid var(--line, #3333)", paddingTop: "8px" }}>
              <div class="row between">
                <b>
                  {x.ventureName}（{x.mallName}）
                </b>
                <span class="small dim">{x.block ?? `你的評等 ${x.grade}・日利 ${pct(x.rate)}・最多 ${money(x.limit)}`}</span>
              </div>
              <div class="row" style={{ gap: "6px", flexWrap: "wrap" }}>
                <input type="number" min={LEND.minLoan} step={1000000} placeholder="借款金額" value={v} style={{ width: 150 }} onInput={(e) => setAmt({ ...amt, [x.mallId]: (e.target as HTMLInputElement).value })} />
                <Btn small kind="primary" disabled={!ok} onClick={() => void borrow(x.mallId, n)}>
                  借款
                </Btn>
                <Btn small kind="ghost" disabled={x.block !== null || x.limit < LEND.minLoan} onClick={() => setAmt({ ...amt, [x.mallId]: String(x.limit) })}>
                  最多
                </Btn>
                <span class="small dim">對方最低評等 {x.minGrade}・單筆上限 {money(x.maxPerLoan)}</span>
              </div>
            </div>
          );
        })}
        {!authority && <p class="small dim">只有管事的人可以借款與還款。</p>}
      </div>
    </Card>
  );
}

function LoanRow({ s, loan }: { s: PublicMallState; loan: Loan }) {
  const due = loanDue(loan, s.tick);
  const def = PRODUCTS[loan.product];
  const lender = LENDERS[loan.lender];
  return (
    <div class="stack" style={{ borderTop: "1px solid var(--line, #3333)", paddingTop: "8px" }}>
      <div class="row between">
        <b>
          {lender.name}・{def.name}
        </b>
        <span class="row" style={{ gap: "6px" }}>
          {loan.emergency && <Chip tone="red">緊急授信</Chip>}
          {loan.missedDays > 0 && <Chip tone="red">逾期 {loan.missedDays} 期</Chip>}
        </span>
      </div>
      <div class="small dim">
        未還 {money(loan.outstanding)}（借 {money(loan.principal)}）・日利 {pct(loan.dailyRate)}・{gameDeadline(loan.dueTick, s.tick)}到期
      </div>
      <div class="small dim">下一期應繳約 {money(due.total)}（本金 {money(due.principal)}＋利息 {money(due.interest)}），每個遊戲日自動從帳上扣。</div>
      <div class="row">
        <Btn small disabled={s.funds < 1} onClick={() => run({ type: "repayLoan", loanId: loan.id, amount: Math.max(1, Math.min(Math.floor(s.funds), Math.ceil(loan.outstanding / 4))) }, "已還一部分")}>
          還 1/4
        </Btn>
        <Btn small kind="primary" disabled={s.funds < loan.outstanding} onClick={() => run({ type: "repayLoan", loanId: loan.id }, "已還清")}>
          全部還清（{money(loan.outstanding)}）
        </Btn>
      </div>
    </div>
  );
}

function ProductCard({ s, q, view }: { s: PublicMallState; q: Quote; view: FinanceView }) {
  const def = PRODUCTS[q.product];
  const lender = LENDERS[q.lender];
  const [amount, setAmount] = useState(Math.max(LOAN_MIN, Math.min(q.limit || LOAN_MIN, 2_000_000)));
  useEffect(() => {
    if (q.limit > 0) setAmount((a) => Math.max(LOAN_MIN, Math.min(a, q.limit)));
  }, [q.limit]);
  const d = DECISION[q.decision];
  const can = view.canTake && view.isAuthority && q.decision !== "decline" && amount >= LOAN_MIN && amount <= q.limit;
  const submit = () =>
    confirmThen(
      `向${lender.name}借「${def.name}」${money(amount)}？\n日利 ${pct(q.rate)}、${def.termDays} 個遊戲日、每天自動還本金與利息。${q.product === "emergency" ? "\n⚠ 緊急授信的條件：借了就進入重整（凍結擴建與大額支出，並把營收最低的店轉成出租）。" : ""}`,
      () => run({ type: "takeLoan", product: q.product as LoanProduct, amount }, "貸款已撥款"),
    );
  return (
    <div class="stack" style={{ borderTop: "1px solid var(--line, #3333)", paddingTop: "8px" }}>
      <div class="row between">
        <b>{def.name}</b>
        <span class="row" style={{ gap: "6px" }}>
          <Chip tone={GRADE_TONE[q.grade]}>評等 {q.grade}</Chip>
          <Chip tone={d.tone}>{d.label}</Chip>
        </span>
      </div>
      <p class="small dim">{def.blurb}</p>
      <div class="small">
        {q.decision === "decline" ? (
          <span class="dim">目前借不到</span>
        ) : (
          <>
            最多可借 <b>{money(q.limit)}</b>・日利 <b>{pct(q.rate)}</b>・{q.termDays} 個遊戲日
          </>
        )}
      </div>
      <ul class="small dim" style={{ margin: 0, paddingLeft: "18px" }}>
        {q.reasons.slice(0, 5).map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      {q.decision !== "decline" && (
        <div class="stack">
          <Field label="借款金額" hint={`${money(LOAN_MIN)} ～ ${money(q.limit)}`}>
            <input type="number" inputMode="numeric" step={10_000} min={LOAN_MIN} max={q.limit} value={amount} onInput={(e) => setAmount(Number((e.target as HTMLInputElement).value))} />
          </Field>
          <Btn kind="primary" disabled={!can} onClick={submit}>
            申請貸款
          </Btn>
          {!view.isAuthority && <span class="small dim">只有管事的人可以借款。</span>}
          {view.blocked && <span class="small neg">{view.blocked}</span>}
        </div>
      )}
    </div>
  );
}

export function Finance() {
  const s = state.value;
  const view = useFinanceView();
  if (!s) return null;
  const f = s.finance;
  const loans = f?.loans ?? [];
  const debt = loans.reduce((a, l) => a + l.outstanding, 0) + (f?.peer ?? []).reduce((a, l) => a + l.outstanding, 0);
  const directShops = s.shops.filter((x) => x.mode === "direct").length;
  const level = f?.insurance ?? 0;
  const forcedNames = (f?.restructure?.forcedShops ?? []).map((id) => s.shops.find((x) => x.id === id)?.name).filter((x): x is string => !!x);

  return (
    <>
      <BankruptcyCard />
      <Card title="🏦 融資與保險">
        <div class="stack">
          <p class="small dim">
            資金週轉不過來時，可以向股市裡的三家金融企業借款。每家有自己的產品，審查看你的<b>營運狀況、口碑與信用紀錄</b>；授信鬆緊跟著各家公司的股價走勢（股價走弱就收緊），但你的借貸不會影響股價。
          </p>
          <div class="row" style={{ gap: "6px", flexWrap: "wrap" }}>
            <Chip tone={debt > 0 ? "amber" : "dim"}>未還本金 {money(debt)}</Chip>
            <Chip tone="cyan">信用紀錄 {Math.round(f?.score ?? 60)} 分</Chip>
            {f?.restructure && <Chip tone="red">重整中</Chip>}
            {level > 0 && <Chip tone="green">已投保營業中斷險</Chip>}
          </div>
          {view && (
            <div class="stack">
              {LENDER_ORDER.map((id) => {
                const c = view.climates[id];
                return (
                  <div key={id} class="row between small">
                    <span>
                      <b>{LENDERS[id].name}</b>
                      <span class="dim">　{LENDERS[id].blurb}</span>
                    </span>
                    <span title={c.note}>
                      <Chip tone={CLIMATE_TONE[c.level]}>{c.label}</Chip>
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Card>

      {f?.restructure && (
        <Card title="🏦 重整中" right={<Chip tone="red">{f.restructure.reason === "emergency" ? "緊急授信" : "連續逾期"}</Chip>}>
          <div class="stack">
            <p class="small">銀行介入：擴建、升級與大額研發暫時凍結。貸款連續逾期達 {RESTRUCTURE_MISSED_DAYS} 期，或接受緊急授信，就會進入重整。</p>
            {forcedNames.length > 0 ? <p class="small">已轉成出租的店：{forcedNames.join("、")}。租金會優先用來還款，貸款全部還清後可以改回直營。</p> : <p class="small dim">目前還沒有店被轉成出租。</p>}
            <p class="small dim">解除條件：把所有貸款還清。</p>
          </div>
        </Card>
      )}

      {loans.length > 0 && (
        <Card title="📄 目前的貸款">
          <div class="stack">
            {loans.map((l) => (
              <LoanRow key={l.id} s={s} loan={l} />
            ))}
          </div>
        </Card>
      )}

      <PlayerLenders authority={!!view?.isAuthority} />

      <Card title="💴 申請貸款">
        <div class="stack">
          {!view && <Empty>讀取各家的授信條件…</Empty>}
          {view && view.quotes.map((q) => <ProductCard key={q.product} s={s} q={q} view={view} />)}
        </div>
      </Card>

      <Card title="🛡️ 營業中斷險" right={<Chip tone="dim">霞生命保険</Chip>}>
        <div class="stack">
          <p class="small dim">店面因設備故障、停電等意外停業時，依這間店的平均日營收按比例理賠（稽查停業、巡店事故不算）。保費每間直營店每遊戲日收一次；期望理賠低於保費，降的是風險、不是期望。有投保，信用評分也會加分。</p>
          {BIZ_INSURANCE.map((def, i) => (
            <label key={def.name} class="row between">
              <span class="row" style={{ gap: "6px" }}>
                <input type="radio" name="biz-insurance" checked={level === i} disabled={!view?.isAuthority} onChange={() => level !== i && run({ type: "setBizInsurance", level: i }, `已改為「${def.name}」`)} />
                <span>
                  {def.name}
                  {i > 0 && <span class="dim small">　停業補償日營收 {Math.round(def.rate * 100)}%、單次上限 {money(def.cap)}</span>}
                </span>
              </span>
              <span class="small dim">{i > 0 ? `${money(def.premium)}／店／日（現在約 ${money(def.premium * directShops)}／日）` : "—"}</span>
            </label>
          ))}
          {f && f.totalClaimed > 0 && <p class="small dim">歷來領到理賠 {money(f.totalClaimed)}。</p>}
          {view && !view.isAuthority && <p class="small dim">只有管事的人可以投保。</p>}
          {level > 0 && <InsurerPicker level={level} current={f?.insurerMall} authority={!!view?.isAuthority} />}
        </div>
      </Card>

      {f && f.history.length > 0 && (
        <Card title="🗂️ 借款紀錄">
          <div class="stack small">
            {f.history
              .slice()
              .reverse()
              .map((h, i) => (
                <div key={i} class="row between">
                  <span>
                    {h.peer ? "玩家金融業借款" : PRODUCTS[h.product].name} {money(h.amount)}
                  </span>
                  <span class="dim">{h.outcome === "early" ? "提前還清" : h.outcome === "repaid" ? "準時還清" : "違約"}</span>
                </div>
              ))}
            {f.totalInterest > 0 && <span class="dim">歷來付出利息 {num(Math.round(f.totalInterest))}。</span>}
          </div>
        </Card>
      )}
    </>
  );
}
