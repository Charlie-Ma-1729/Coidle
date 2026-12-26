import { useEffect, useState } from "preact/hooks";
import { ALL_VENTURE_BY_KIND, REVIEW, SALE, brandLabel, brandOf, planFee, reviewTarget, specOfKey, type GState, type PublicMallState, type SaleView } from "@coidle/shared";
import { api } from "../api";
import { Btn, Card, Chip } from "../components/ui";
import { money } from "../format";
import { errMsg, mallId, run, toast } from "../store";
import { confirmThen } from "../components/ConfirmHost";

type Sellable = { vkey: string; name: string; value: number; min: number; max: number; blocker: string | null };
type Partner = { key: string; name: string };
const kindOf = (key: string): string => key.split("#")[0]!;

/** 集團首頁的「集團管理」卡：集團品牌、各事業的業績考核（改善計畫／撤退）、把事業賣給友好的集團 */
export function GroupMgmtCard({ s }: { s: PublicMallState }) {
  const id = mallId.value;
  const [deals, setDeals] = useState<SaleView[]>([]);
  const [sellable, setSellable] = useState<Sellable[]>([]);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [target, setTarget] = useState("");
  const [vkey, setVkey] = useState("");
  const [price, setPrice] = useState(0);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const reload = () => {
    if (id === null) return;
    api
      .sales(id)
      .then((r) => {
        setDeals(r.deals);
        setSellable(r.sellable);
      })
      .catch(() => undefined);
  };
  useEffect(() => {
    if (id === null || !s.group) return;
    reload();
    api
      .relations(id)
      .then((r) => {
        const ok = r.relations.filter((x) => x.value >= SALE.minRelation && x.key.startsWith("m:")).map((x) => ({ key: x.key, name: x.name }));
        setPartners(ok);
        setTarget((t) => t || ok[0]?.key || "");
      })
      .catch(() => setPartners([]));
  }, [id, s.group?.name, Object.entries((s.ventures ?? {}) as Record<string, GState>).map(([k, v]) => `${k}${v.rv?.plan ? "!" : ""}`).join(",")]);
  if (id === null || !s.group) return null;
  const vents = Object.entries((s.ventures ?? {}) as Record<string, GState>).filter(([k, v]) => k !== "staffing" && v.hist !== undefined);
  const day = Math.floor(s.tick / 288);
  const brand = brandOf(s.group);
  const cur = sellable.find((x) => x.vkey === vkey && !x.blocker) ?? sellable.find((x) => !x.blocker);
  const pending = deals.filter((d) => d.status === "pending");
  if (vents.length === 0 && pending.length === 0) return null; // 沒有事業、也沒有人想賣事業給你：不顯示
  const act = async (fn: () => Promise<{ deals: SaleView[] }>, ok: string) => {
    setBusy(true);
    try {
      const r = await fn();
      setDeals(r.deals);
      reload();
      toast(ok, "ok");
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="🏛️ 集團管理" right={<Chip tone={brand >= 58 ? "green" : brand >= 42 ? "dim" : "red"}>{`品牌 ${Math.round(brand)}・${brandLabel(brand)}`}</Chip>}>
      <div class="stack">
        <p class="small dim">
          每 {REVIEW.periodDays} 天考核一次事業：期間淨損益要達到開辦費的 {Math.round(REVIEW.targetPct * 100)}%。連續 {REVIEW.planAfter} 期沒達標，要在 {REVIEW.planDays} 天內決定「改善計畫」（付開辦費 {Math.round(REVIEW.planFeePct * 100)}% 的顧問費）或「撤退」。品牌影響所有事業的標案信用（±{Math.round(REVIEW.creditBonus * 100)}%）；達標 +{REVIEW.brandPass}、未達標 {REVIEW.brandFail}、談合被查 {REVIEW.brandCaught}。
        </p>
        {vents.map(([k, v]) => {
          const cost = ALL_VENTURE_BY_KIND[kindOf(k)]?.cost ?? 0;
          const rv = v.rv;
          const goal = reviewTarget(cost);
          const delta = rv ? rv.acc : 0;
          const left = rv ? Math.max(0, REVIEW.periodDays - (day - rv.start)) : REVIEW.periodDays;
          const name = v.name ?? specOfKey(k)?.name ?? k;
          const blocked = sellable.find((x) => x.vkey === k)?.blocker ?? null;
          return (
            <div key={k} class="card-inner" style={{ border: "1px solid var(--line, #2a3150)", borderRadius: 8, padding: 8 }}>
              <div class="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                <b class="small">{name}</b>
                <span class="row" style={{ gap: 4 }}>
                  {rv?.plan ? <Chip tone="red">{`待決定（剩 ${Math.max(0, rv.plan.deadline - day)} 天）`}</Chip> : rv && rv.fails > 0 ? <Chip tone="amber">{`連續未達標 ${rv.fails} 期`}</Chip> : <Chip tone="green">正常</Chip>}
                  {rv?.last && <Chip tone={rv.last.ok ? "green" : "red"}>{`上期${rv.last.ok ? "達標" : "未達標"}`}</Chip>}
                </span>
              </div>
              <p class="small dim">
                本期營運淨利 {money(delta)}／目標 {money(goal)}・距考核 {left} 天・累計達標 {rv?.passes ?? 0} 期
              </p>
              {rv?.plan && (
                <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
                  <Btn small kind="primary" disabled={busy} onClick={() => run({ type: "reviewChoice", kind: k, choice: "improve" }, "已採用改善計畫")}>
                    {`改善計畫（顧問費 ${money(planFee(cost))}）`}
                  </Btn>
                  <Btn small kind="danger" disabled={busy} onClick={() => run({ type: "reviewChoice", kind: k, choice: "withdraw" }, "已撤退")}>
                    撤退
                  </Btn>
                </div>
              )}
              {!rv?.plan && (
                <div class="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                  {confirm === k ? (
                    <>
                      <span class="small">資產依回收價值、現金一併併回集團庫，確定撤退？</span>
                      <Btn
                        small
                        kind="danger"
                        disabled={busy}
                        onClick={() => {
                          setConfirm(null);
                          run({ type: "withdrawVenture", kind: k }, "已撤退");
                        }}
                      >
                        確定撤退
                      </Btn>
                      <Btn small kind="ghost" onClick={() => setConfirm(null)}>
                        取消
                      </Btn>
                    </>
                  ) : (
                    <Btn small kind="ghost" disabled={busy || !!v.jv} onClick={() => setConfirm(k)}>
                      撤退事業
                    </Btn>
                  )}
                  {blocked && <span class="small dim">不能出售：{blocked}</span>}
                </div>
              )}
            </div>
          );
        })}
        {pending.map((d) => (
          <div key={d.id} class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <span class="small">
              {d.role === "seller" ? `出售「${d.ventureName}」給 ${d.otherName}` : `${d.otherName} 想賣「${d.ventureName}」（${d.kindName}）給你`}：{money(d.price)}
            </span>
            <span class="row" style={{ gap: 6 }}>
              {d.role === "buyer" ? (
                <>
                  <Btn small kind="primary" disabled={busy} onClick={() => confirmThen("買下這個事業？\n款項立刻支付，成交後不能退。", () => act(() => api.saleRespond(id, d.id, true), "已買下事業"))}>
                    買下
                  </Btn>
                  <Btn small kind="ghost" disabled={busy} onClick={() => act(() => api.saleRespond(id, d.id, false), "已婉拒")}>
                    婉拒
                  </Btn>
                </>
              ) : (
                <Btn small kind="ghost" disabled={busy} onClick={() => act(() => api.saleCancel(id, d.id), "已撤回")}>
                  撤回
                </Btn>
              )}
            </span>
          </div>
        ))}
        {partners.length > 0 && cur && (
          <div class="stack">
            <b class="small">出售事業給友好的集團</b>
            <div class="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <select
                value={cur.vkey}
                onChange={(e) => {
                  setVkey((e.target as HTMLSelectElement).value);
                  setPrice(0);
                }}
              >
                {sellable
                  .filter((x) => !x.blocker)
                  .map((x) => (
                    <option key={x.vkey} value={x.vkey}>
                      {x.name}
                    </option>
                  ))}
              </select>
              <select value={target} onChange={(e) => setTarget((e.target as HTMLSelectElement).value)}>
                {partners.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div class="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <input
                type="range"
                min={cur.min}
                max={cur.max}
                step={Math.max(1000, Math.round((cur.max - cur.min) / 100))}
                value={price || Math.round(cur.value)}
                onInput={(e) => setPrice(Number((e.target as HTMLInputElement).value))}
                style={{ flex: 1, minWidth: 120 }}
              />
              <span class="small">
                成交價 <b>{money(price || Math.round(cur.value))}</b>
              </span>
            </div>
            <p class="small dim">
              估值 {money(cur.value)}（資產回收價值＋近 30 天日淨利 × {SALE.profitDays}）；成交價限 {Math.round(SALE.minMult * 100)}–{Math.round(SALE.maxMult * 100)}%。事業現金由你收回，買方接手資產與營運紀錄，標案紀錄不帶走。
            </p>
            <Btn small kind="primary" disabled={busy || !target} onClick={() => act(() => api.salePropose(id, target, cur.vkey, price || Math.round(cur.value)), "已送出出售邀請")}>
              送出出售邀請
            </Btn>
          </div>
        )}
      </div>
    </Card>
  );
}
