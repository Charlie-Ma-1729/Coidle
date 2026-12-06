import { useEffect, useState } from "preact/hooks";
import { BANKRUPTCY, STAGE_LABEL, TICKS_PER_DAY, assess, bankruptcyCause, claimsOf, liquidationRate, type BankruptcyView, type Claim, type ClaimKind, type MallState } from "@coidle/shared";
import { api } from "../api";
import { confirmThen } from "../components/ConfirmHost";
import { Btn, Card, Chip } from "../components/ui";
import { gameDeadline, money } from "../format";
import { mallId, run, state, toast } from "../store";

// 破產與重開（docs/bankruptcy.md）：預告、再生、清算、歇業各階段的報表與操作。畫面上的封條與歇業告示在平面圖（stage/scene.ts）。
const KIND_LABEL: Record<ClaimKind, string> = { bank: "銀行貸款", peer: "放款玩家", tax: "稅金（優先）", wage: "欠薪（優先）", trade: "供應商賒帳", reit: "REIT 持有人（擔保）", reitArrears: "REIT 欠租" };
const CLASS_LABEL = { secured: "擔保債權", priority: "優先債權", general: "一般債權" } as const;
const DAY = TICKS_PER_DAY;

function useBankruptcyView(active: boolean): BankruptcyView | null {
  const id = mallId.value;
  const s = state.value;
  const [view, setView] = useState<BankruptcyView | null>(null);
  const key = `${Math.floor((s?.tick ?? 0) / DAY)}|${s?.insolvency?.stage ?? ""}`;
  useEffect(() => {
    if (id === null || !active) return;
    let alive = true;
    api
      .bankruptcy(id)
      .then((v) => alive && setView(v.bankruptcy))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [id, key, active]);
  return view;
}

const act = (cmd: Parameters<typeof run>[0], ok: string) => void run(cmd, ok);

function ClaimTable({ claims }: { claims: Claim[] }) {
  if (claims.length === 0) return <p class="small dim">沒有債權。</p>;
  return (
    <div class="stack">
      {(["secured", "priority", "general"] as const).map((cls) => {
        const rows = claims.filter((c) => c.cls === cls);
        if (rows.length === 0) return null;
        return (
          <div key={cls}>
            <div class="small dim">{CLASS_LABEL[cls]}（依序受償）</div>
            {rows.map((c) => (
              <div key={c.id} class="row between small">
                <span>{KIND_LABEL[c.kind]}</span>
                <b>{money(c.amount)}</b>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

export function BankruptcyCard() {
  const s = state.value as (MallState & { serverTick?: number }) | null;
  const id = mallId.value;
  const closed = s?.insolvency?.stage === "closed";
  const view = useBankruptcyView(closed);
  const [rate, setRate] = useState(50);
  const [amt, setAmt] = useState<number>(BANKRUPTCY.reopen.perMin);
  if (!s) return null;
  const ins = s.insolvency;
  const a = assess(s);
  const trouble = !!s.finance?.restructure || s.funds < 0 || a.insolvent;
  if (!ins && !trouble) return null;
  const stage = ins?.stage;
  const tone = stage === "closed" || stage === "bankrupt" ? "red" : stage === "rehab" ? "amber" : "amber";

  return (
    <Card title="⚖️ 債務與破產程序" right={<Chip tone={stage ? tone : "dim"}>{stage ? STAGE_LABEL[stage] : "尚未進入程序"}</Chip>}>
      <div class="stack">
        {stage !== "closed" && (
          <div class="row" style={{ gap: "6px", flexWrap: "wrap" }}>
            <Chip tone="dim">清算價值 {money(a.assets)}</Chip>
            <Chip tone={a.insolvent ? "red" : "green"}>負債 {money(a.liabilities)}</Chip>
            <Chip tone={a.unable ? "red" : "dim"}>{a.unable ?? "尚未支付不能"}</Chip>
          </div>
        )}

        {!ins && (
          <>
            <p class="small">
              {bankruptcyCause(a)
                ? "已經資不抵債而且支付不能：銀行會在預告期滿後自動申請破產。你現在還可以選擇民事再生（保住商場、砍債）或自行申請破產。"
                : "還沒到破產的程度。重整中可以先和銀行協商展期（一次）；現金為負時也能申請民事再生。"}
            </p>
            <div class="row" style={{ gap: "6px", flexWrap: "wrap" }}>
              {s.finance?.restructure && !s.finance.extended && (
                <Btn small onClick={() => confirmThen(`和銀行協商展期：所有貸款剩餘期數放寬 ${BANKRUPTCY.extendMult} 倍、逾期紀錄清零。只能用一次。`, () => act({ type: "extendLoans" }, "展期協議成立"))}>
                  展期協議
                </Btn>
              )}
              {a.rehabOk && (
                <Btn small onClick={() => confirmThen("申請民事再生：保全令生效（停止還款、禁止股利與撤資），之後由你提出清償率計畫，債權人表決。被否決會轉成破產清算。", () => act({ type: "fileRehab" }, "已申請民事再生"))}>
                  申請民事再生
                </Btn>
              )}
              {bankruptcyCause(a) && (
                <Btn small kind="danger" onClick={() => confirmThen("申請破產：商場交給管財人清算，店面與庫存全部變賣、股份作廢，歇業後才能重開。這個動作無法撤回。", () => act({ type: "fileBankruptcy" }, "已申請破產"))}>
                  申請破產
                </Btn>
              )}
            </div>
          </>
        )}

        {stage === "warn" && ins && (
          <>
            <p class="small">銀行申請破產的預告：{gameDeadline(ins.warnEnd ?? s.tick, s.tick)}前沒有解除就會進入破產手続（期間沒人上線會自動延長，最多兩次）。補足資金、讓負債低於清算價值，或申請民事再生都可以解除。</p>
            <div class="row" style={{ gap: "6px", flexWrap: "wrap" }}>
              {a.rehabOk && (
                <Btn small onClick={() => confirmThen("申請民事再生？", () => act({ type: "fileRehab" }, "已申請民事再生"))}>
                  申請民事再生
                </Btn>
              )}
              <Btn small kind="danger" onClick={() => confirmThen("自行申請破產？無法撤回。", () => act({ type: "fileBankruptcy" }, "已申請破產"))}>
                直接申請破產
              </Btn>
            </div>
          </>
        )}

        {stage === "rehab" && ins && <RehabPanel s={s} ins={ins} rate={rate} setRate={setRate} />}

        {stage === "bankrupt" && ins && (
          <>
            <p class="small">
              管財人「{ins.trustee}」接管商場（唯讀）。{ins.simple ? "資產連管財費用都不夠，走小額簡易手続。" : "債權申報後逐日變賣店面與庫存，最後按順序配當。"}
            </p>
            <Steps day={Math.floor((s.tick - ins.since) / DAY)} total={BANKRUPTCY.bankrupt.openDays + BANKRUPTCY.bankrupt.claimDays + BANKRUPTCY.bankrupt.sellDays + BANKRUPTCY.bankrupt.payDays} labels={["開始決定", "債權申報", "資產變價", "配當終結"]} cuts={[BANKRUPTCY.bankrupt.openDays, BANKRUPTCY.bankrupt.claimDays, BANKRUPTCY.bankrupt.sellDays, BANKRUPTCY.bankrupt.payDays]} />
            {ins.clawDone && (ins.clawed ?? 0) > 0 && <p class="small">否認權：追回申立前的股利與撤資 {money(ins.clawed ?? 0)}。</p>}
            <ClaimTable claims={ins.claims ?? claimsOf(s)} />
          </>
        )}

        {stage === "closed" && ins && <ClosedPanel s={s} view={view} id={id} amt={amt} setAmt={setAmt} />}

        {stage !== "closed" && !ins && trouble && <p class="small dim">試算：若現在破產清算，一般債權約拿回 {(liquidationRate(s) * 100).toFixed(0)}%。</p>}
        {s.bankruptcyRecord && s.tick < s.bankruptcyRecord.until && (
          <p class="small dim">
            信用紀錄期到 {gameDeadline(s.bankruptcyRecord.until, s.tick)}：授信評等上限 C、不能申請長期貸付、營業中斷險保費 +{Math.round(BANKRUPTCY.premiumUp * 100)}%（第 {s.bankruptcyRecord.count} 次{s.bankruptcyRecord.kind === "rehab" ? "，再生" : "，破產"}）。
          </p>
        )}
      </div>
    </Card>
  );
}

function Steps({ day, total, labels, cuts }: { day: number; total: number; labels: string[]; cuts: number[] }) {
  let acc = 0;
  return (
    <div class="stack">
      <div class="row" style={{ gap: "2px" }}>
        {cuts.map((c, i) => {
          const start = acc;
          acc += c;
          const done = day >= start + c;
          const cur = day >= start && day < start + c;
          return (
            <div key={labels[i]} style={{ flex: c, height: "8px", borderRadius: "4px", background: done ? "var(--c-red, #e05252)" : cur ? "var(--c-amber, #f0a030)" : "var(--line, #3335)" }} title={labels[i]} />
          );
        })}
      </div>
      <div class="small dim">
        第 {Math.min(day + 1, total)} / {total} 遊戲日：{labels[Math.max(0, cuts.findIndex((_, i) => day < cuts.slice(0, i + 1).reduce((x, y) => x + y, 0)))] ?? labels[labels.length - 1]}
      </div>
    </div>
  );
}

function RehabPanel({ s, ins, rate, setRate }: { s: MallState; ins: NonNullable<MallState["insolvency"]>; rate: number; setRate: (n: number) => void }) {
  const R = BANKRUPTCY.rehab;
  const d = Math.floor((s.tick - ins.since) / DAY);
  const plan = ins.plan;
  const liq = Math.ceil(liquidationRate(s) * 100);
  const canSubmit = !plan?.approvedAt && d >= R.openDays + R.claimDays && d < R.openDays + R.claimDays + R.planDays;
  if (plan?.approvedAt !== undefined) {
    return (
      <div class="stack">
        <p class="small">再生計畫已認可：一般債權清償 {plan.rate}%，{R.payDays} 個遊戲日分期、免息。履行期間禁止股利、撤資與擴建；連續逾期 {R.missMax} 期會被廢止並轉成破產。</p>
        {plan.vote && <VoteLines vote={plan.vote} />}
      </div>
    );
  }
  return (
    <div class="stack">
      <Steps day={d} total={R.openDays + R.claimDays + R.planDays + R.voteDays} labels={["保全・開始決定", "債權申報", "提出計畫", "債權人表決"]} cuts={[R.openDays, R.claimDays, R.planDays, R.voteDays]} />
      <p class="small">保全令生效中：不扣款、不計息。清償率不得低於破產清算的預估配當（目前 {liq}%）；銀行要求至少約 {Math.min(100, Math.ceil(liq * BANKRUPTCY.rehab.bankMargin))}% 且近 7 日營收為正才會同意。逾期沒提出，採 {Math.max(1, liq)}% 的預設計畫（多半被否決）。</p>
      {ins.plan?.rate !== undefined && <p class="small">已提出：清償率 {ins.plan.rate}%。</p>}
      {canSubmit && (
        <div class="row" style={{ gap: "8px", alignItems: "center" }}>
          <input type="range" min={Math.max(1, liq)} max={100} value={Math.max(rate, liq)} onInput={(e) => setRate(Number((e.target as HTMLInputElement).value))} />
          <b>{Math.max(rate, liq)}%</b>
          <Btn small kind="primary" onClick={() => act({ type: "submitPlan", rate: Math.max(rate, liq) }, "已提出再生計畫")}>
            提出計畫
          </Btn>
        </div>
      )}
    </div>
  );
}

function VoteLines({ vote }: { vote: NonNullable<NonNullable<MallState["insolvency"]>["plan"]>["vote"] }) {
  if (!vote) return null;
  return (
    <div class="stack">
      {vote.lines.map((l) => (
        <div key={l.who} class="row between small">
          <span>
            {l.yes ? "✅" : "❌"} {l.who}（{money(l.amount)}）
          </span>
          <span class="dim">{l.reason}</span>
        </div>
      ))}
    </div>
  );
}

function ClosedPanel({ s, view, id, amt, setAmt }: { s: MallState; view: BankruptcyView | null; id: number | null; amt: number; setAmt: (n: number) => void }) {
  const ins = s.insolvency!;
  const r = ins.result;
  const ro = view?.reopen;
  const call = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast(ok, "ok");
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  return (
    <div class="stack">
      <p class="small">商場已歇業（第 {s.generation ?? 1} 期結束）。店面、庫存、貸款與股份全部了結，成員可以出資重開新的一期。</p>
      {r && (
        <div class="stack">
          <div class="small dim">配當結果</div>
          <div class="row between small">
            <span>財團總額</span>
            <b>{money(r.pool)}</b>
          </div>
          <div class="row between small">
            <span>管財費用</span>
            <b>{money(r.fee)}</b>
          </div>
          {r.clawed > 0 && (
            <div class="row between small">
              <span>否認權追回</span>
              <b>{money(r.clawed)}</b>
            </div>
          )}
          {r.classes.map((c) => (
            <div key={c.cls} class="row between small">
              <span>{CLASS_LABEL[c.cls]}</span>
              <b>
                {money(c.paid)} / {money(c.claimed)}
              </b>
            </div>
          ))}
          <div class="small dim">一般債權受償 {(r.generalRate * 100).toFixed(1)}%</div>
        </div>
      )}
      {ro ? (
        <div class="stack">
          <div class="small dim">重開出資（每人 {money(ro.perMin)}–{money(ro.perMax)}，合計至少 {money(ro.totalMin)}；錢包託管，重開時按出資比例發 10,000 股）</div>
          {ro.pledges.map((p) => (
            <div key={p.userId} class="row between small">
              <span>
                {p.name}
                {p.relief && <Chip tone="cyan">再起金</Chip>}
              </span>
              <b>{money(p.amount)}</b>
            </div>
          ))}
          <div class="row between small">
            <span>合計</span>
            <b>{money(ro.total)}</b>
          </div>
          <div class="row" style={{ gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
            <input type="number" min={ro.perMin} max={ro.perMax} step={100_000} value={amt} onInput={(e) => setAmt(Number((e.target as HTMLInputElement).value))} style={{ width: "9em" }} />
            <Btn small onClick={() => id !== null && call(() => api.bankruptcyPledge(id, amt, false), "已出資（託管）")}>
              出資
            </Btn>
            {ro.reliefAvailable && (
              <Btn small onClick={() => confirmThen(`使用再起金 ${money(BANKRUPTCY.reopen.relief)}？每個帳號終生只有一次，只能用在重開出資。`, () => id !== null && call(() => api.bankruptcyPledge(id, 0, true), "已使用再起金"))}>
                用再起金
              </Btn>
            )}
            {ro.mine && (
              <Btn small kind="ghost" onClick={() => id !== null && call(() => api.bankruptcyUnpledge(id), "已取消出資")}>
                取消我的出資
              </Btn>
            )}
          </div>
          <div class="row between">
            <span class="small dim">{ro.cooldownLeftDays > 0 ? `冷卻中，還要 ${ro.cooldownLeftDays} 個遊戲日` : "冷卻已過"}</span>
            <Btn small kind="primary" disabled={!ro.ready} onClick={() => confirmThen("重開商場？沒出資的成員會退出成員名單。", () => id !== null && call(() => api.bankruptcyReopen(id), "商場重新開幕"))}>
              重開商場
            </Btn>
          </div>
        </div>
      ) : (
        <p class="small dim">讀取重開條件…</p>
      )}
    </div>
  );
}
