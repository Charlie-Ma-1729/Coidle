// 特許大廳（全畫面）：本季案件、出價、我持有的特許。規則見 docs/government-tenders.md。
import { useEffect, useState } from "preact/hooks";
import { LICENSE_EFFECT, type GovView } from "@coidle/shared";
import { request } from "../api";
import { errMsg, mallId, state, toast } from "../store";
import { money } from "../format";

export function GovButton() {
  const [open, setOpen] = useState(false);
  if (mallId.value === null) return null;
  return (
    <>
      <button type="button" class="gov-open" onClick={() => setOpen(true)}>
        🏛️ 政府
      </button>
      {open && <GovAuction id={mallId.value} onClose={() => setOpen(false)} />}
    </>
  );
}

function GovAuction({ id, onClose }: { id: number; onClose: () => void }) {
  const [view, setView] = useState<GovView | null>(null);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  // 遊戲時間往前走（含快轉）就重抓
  const day = Math.floor((state.value?.tick ?? 0) / 72);

  useEffect(() => {
    request<GovView>("GET", `/api/malls/${id}/gov`).then(setView, (e) => toast(errMsg(e), "error"));
  }, [id, day]);

  const act = async (path: string, body: unknown) => {
    setBusy(true);
    try {
      setView(await request<GovView>("POST", `/api/malls/${id}/gov/${path}`, body));
    } catch (e) {
      toast(errMsg(e), "error");
    }
    setBusy(false);
  };

  return (
    <div class="gov-page">
      <header class="gov-head">
        <h1>🏛️ 政府與特許</h1>
        {view && (
          <span>
            本季第 {view.day} 天・{view.bidding ? `出價到第 ${view.lastBidDay} 天，第 ${view.openDay} 天開標` : `下一季還有 ${view.nextQuarterIn} 天`}・你在「{view.tierLabel}」組
          </span>
        )}
        <button type="button" onClick={onClose}>✕ 關閉</button>
      </header>

      {!view ? (
        <p class="empty">載入中…</p>
      ) : (
        <>
          <section>
            <h2>本季跟我有關的政策</h2>
            <div class="gov-grid">
              {view.policies.map((p) => (
                <article class="gov-card gov-policy" key={p.id}>
                  <strong>{p.name}</strong>
                  <small>{p.reason}</small>
                  <span>
                    {p.mine}
                    {p.amount > 0 && `（${money(p.amount)}）`}
                  </span>
                </article>
              ))}
            </div>
          </section>

          {(view.bonds.open || view.bonds.mine.length > 0) && (
            <section>
              <h2>公債</h2>
              <article class="gov-card gov-policy">
                <span>一季到期、利息 {(view.bonds.rate * 100).toFixed(1)}%・錢包現金 {money(view.bonds.wallet)}</span>
                {view.bonds.mine.map((b, i) => (
                  <span key={i}>持有 {money(b.amount)}，{b.daysLeft} 天後還本付息</span>
                ))}
                {view.bonds.open && (
                  <div class="gov-bid">
                    <input type="number" inputMode="numeric" min={view.bonds.min} value={amounts.bond ?? String(view.bonds.min)} onInput={(ev) => setAmounts({ ...amounts, bond: (ev.target as HTMLInputElement).value })} />
                    <button type="button" disabled={busy} onClick={() => void act("bond", { amount: Math.round(Number(amounts.bond ?? view.bonds.min)) })}>購買公債</button>
                  </div>
                )}
              </article>
            </section>
          )}

          {view.held.length > 0 && (
            <section>
              <h2>我持有的特許</h2>
              <div class="gov-grid">
                {view.held.map((h) => (
                  <article class="gov-card gov-held" key={h.good}>
                    <strong>🏮 {h.name}</strong>
                    <span>{h.startsIn > 0 ? `${h.startsIn} 天後生效` : `剩 ${h.daysLeft} 天`}・累計多賺 {money(h.earned)}</span>
                    <label>
                      由哪家店賣
                      <select value={h.shopId ?? ""} disabled={busy} onChange={(e) => void act("shop", { good: h.good, shopId: (e.target as HTMLSelectElement).value })}>
                        {h.shops.map((s) => (
                          <option value={s.id} key={s.id}>{s.name}</option>
                        ))}
                      </select>
                    </label>
                  </article>
                ))}
              </div>
            </section>
          )}

          {view.myCases.length > 0 && (
            <section>
              <h2>我得標與承接的案件</h2>
              <div class="gov-grid">
                {view.myCases.map((c) => (
                  <article class="gov-card gov-held" key={c.id}>
                    <strong>{c.name}</strong>
                    <span>{c.note}</span>
                    <span>剩 {c.daysLeft} 天・累計淨收入 {money(c.earned)}</span>
                  </article>
                ))}
              </div>
            </section>
          )}

          <section>
            <h2>本季公募與標案（{view.tierLabel}組）</h2>
            {view.cases.length === 0 && <p class="empty">本季沒有你做得了的案件。</p>}
            <div class="gov-grid">
              {view.cases.map((c) => (
                <article class="gov-card" key={c.id}>
                  <strong>{c.name}</strong>
                  <small>{c.cat}</small>
                  <span>{c.note}</span>
                  <span>
                    {c.lottery ? `抽籤案・報名費 ${money(c.reserve)}` : `底價 ${money(c.reserve)}`}・預估多賺 {money(c.estimate)}
                  </span>
                  {c.bid && c.bid.status !== "open" ? (
                    <b>{c.bid.status === "won" ? `已得標（${money(c.bid.paid)}）` : "未得標，已退款"}</b>
                  ) : view.bidding ? (
                    <div class="gov-bid">
                      <input type="number" inputMode="numeric" min={c.reserve} readOnly={c.lottery} value={c.lottery ? String(c.reserve) : (amounts[c.id] ?? String(c.bid?.amount ?? c.reserve))} onInput={(ev) => setAmounts({ ...amounts, [c.id]: (ev.target as HTMLInputElement).value })} />
                      <button type="button" disabled={busy} onClick={() => void act("bid", { good: c.id, amount: c.lottery ? c.reserve : Math.round(Number(amounts[c.id] ?? c.bid?.amount ?? c.reserve)) })}>{c.lottery ? (c.bid ? "已報名" : "報名抽籤") : c.bid ? "改價" : "出價"}</button>
                      {c.bid && <button type="button" disabled={busy} onClick={() => void act("withdraw", { good: c.id })}>撤回</button>}
                    </div>
                  ) : (
                    <span>{c.bid ? `已出價 ${money(c.bid.amount)}，等開標` : "本季出價期已結束"}</span>
                  )}
                </article>
              ))}
            </div>
          </section>

          <section>
            <h2>政府委託與協定（直接承接，最多 4 項）</h2>
            <div class="gov-grid">
              {view.commissions.map((c) => (
                <article class="gov-card gov-policy" key={c.id}>
                  <strong>{c.name}</strong>
                  <span>{c.note}</span>
                  {c.taken ? <b>承接中</b> : <button type="button" disabled={busy} onClick={() => void act("take", { id: c.id })}>承接</button>}
                </article>
              ))}
            </div>
          </section>

          <section>
            <h2>特許商品</h2>
            {view.goods.length === 0 && <p class="empty">這一季沒有你的自營店開得了的商品。</p>}
            <div class="gov-grid">
              {view.goods.map((g) => {
                const amount = amounts[g.id] ?? String(g.bid?.amount ?? g.reserve);
                const e = LICENSE_EFFECT[g.kind];
                return (
                  <article class="gov-card" key={g.id}>
                    <strong>{g.name}</strong>
                    <small>{g.category}・{g.basis}</small>
                    <span>
                      {e.label}型：約 {Math.round(e.attach * 100)}% 客人加購，招客 +{Math.round(e.draw * 100)}%
                    </span>
                    <span>本組名額 {g.slots}・底價 {money(g.reserve)}・預估多賺 {money(g.estimate)}／季</span>
                    {g.bid && g.bid.status !== "open" ? (
                      <b>{g.bid.status === "won" ? `已得標（${money(g.bid.paid)}）` : "未得標，已退款"}</b>
                    ) : g.slots === 0 ? (
                      <span>本季名額輪到別組</span>
                    ) : view.bidding ? (
                      <div class="gov-bid">
                        <input type="number" inputMode="numeric" min={g.reserve} value={amount} onInput={(ev) => setAmounts({ ...amounts, [g.id]: (ev.target as HTMLInputElement).value })} />
                        <button type="button" disabled={busy} onClick={() => void act("bid", { good: g.id, amount: Math.round(Number(amount)) })}>
                          {g.bid ? "改價" : "出價"}
                        </button>
                        {g.bid && (
                          <button type="button" disabled={busy} onClick={() => void act("withdraw", { good: g.id })}>撤回</button>
                        )}
                      </div>
                    ) : (
                      <span>{g.bid ? `已出價 ${money(g.bid.amount)}，等開標` : "本季出價期已結束"}</span>
                    )}
                  </article>
                );
              })}
            </div>
            <p class="gov-note">密封出價，出價時從商場資金全額圈存；得標者都只付最低得標價，多的和沒得標的全額退回。</p>
          </section>
        </>
      )}
    </div>
  );
}
