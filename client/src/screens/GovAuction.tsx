// 特許大廳（全畫面）：市役所場景＋各窗口的內容。規則見 docs/government-tenders.md。
import { useEffect, useState } from "preact/hooks";
import { LICENSE_EFFECT, type GovView } from "@coidle/shared";
import { request } from "../api";
import { Btn, Card, Chip, Empty } from "../components/ui";
import { errMsg, mallId, state, toast } from "../store";
import { money } from "../format";
import { HallScene, type Counter } from "./gov/HallScene";

/** 「世界」視窗的「政府」分頁 */
export function GovPanel() {
  return mallId.value === null ? null : <GovAuction id={mallId.value} />;
}

type Tab = Counter | "mine";
const TABS: { id: Tab; label: string }[] = [
  { id: "goods", label: "特許商品" },
  { id: "cases", label: "公募標案" },
  { id: "commissions", label: "政府委託" },
  { id: "finance", label: "政策公債" },
  { id: "mine", label: "我的持有" },
];
type Act = (path: string, body: unknown) => Promise<void>;
type Amounts = [Record<string, string>, (next: Record<string, string>) => void];

function GovAuction({ id }: { id: number }) {
  const [view, setView] = useState<GovView | null>(null);
  const [tab, setTab] = useState<Tab>("goods");
  const amounts = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  // 遊戲時間往前走（含快轉）就重抓
  const day = Math.floor((state.value?.tick ?? 0) / 72);

  useEffect(() => {
    request<GovView>("GET", `/api/malls/${id}/gov`).then(setView, (e) => toast(errMsg(e), "error"));
  }, [id, day]);

  const act: Act = async (path, body) => {
    setBusy(true);
    try {
      setView(await request<GovView>("POST", `/api/malls/${id}/gov/${path}`, body));
    } catch (e) {
      toast(errMsg(e), "error");
    }
    setBusy(false);
  };

  const count: Record<Tab, number> = view
    ? { goods: view.goods.filter((g) => g.slots > 0).length, cases: view.cases.length, commissions: view.commissions.filter((c) => !c.taken).length, finance: view.bonds.open ? 1 : 0, mine: view.held.length + view.myCases.length }
    : { goods: 0, cases: 0, commissions: 0, finance: 0, mine: 0 };

  return (
    <div class="gov-page gov-embed gh-page">
      <div class="gh-wrap">
        <header class="gov-head">
          <h1>🏛️ 特許大廳</h1>
          {view && <Chip tone="cyan">你在「{view.tierLabel}」組</Chip>}
          {view && <Chip tone="amber">
              {state.value?.hq ? "集團庫" : "商場資金"} {money(view.funds)}
            </Chip>}
        </header>
        {view?.actor && <Identity actor={view.actor} />}

        {!view ? (
          <Empty>受付準備中…</Empty>
        ) : (
          <>
            <HallScene
              hall={{ selected: tab, board: view.bidding ? `本季第 ${view.day} 天　受付中（第 ${view.lastBidDay} 天截止）` : `本季第 ${view.day} 天　距下一季受付 ${view.nextQuarterIn} 天`, queue: { goods: count.goods, cases: count.cases, commissions: count.commissions, finance: view.policies.some((p) => p.id !== "routine") ? 2 : count.finance }, bondsOpen: view.bonds.open }}
              onPick={setTab}
            />
            <Timeline view={view} />
            <nav class="gh-tabs">
              {TABS.map((t) => (
                <button type="button" key={t.id} class={tab === t.id ? "on" : ""} onClick={() => setTab(t.id)}>
                  {t.label}
                  {count[t.id] > 0 && <i>{count[t.id]}</i>}
                </button>
              ))}
            </nav>
            {tab === "goods" && <Goods view={view} act={act} busy={busy} amounts={amounts} />}
            {tab === "cases" && <Cases view={view} act={act} busy={busy} amounts={amounts} />}
            {tab === "commissions" && <Commissions view={view} act={act} busy={busy} />}
            {tab === "finance" && <Finance view={view} act={act} busy={busy} amounts={amounts} />}
            {tab === "mine" && <Mine view={view} act={act} busy={busy} />}
          </>
        )}
      </div>
    </div>
  );
}

/** 出價身分：黏在畫面上方，捲到哪裡都看得到 */
function Identity({ actor }: { actor: GovView["actor"] }) {
  const hq = actor.kind === "hq";
  return (
    <aside class={`gh-actor${hq ? " hq" : ""}`} aria-label="目前身分">
      <b>
        {hq ? "🏯" : "🏬"} 目前身分：{hq ? `集團「${actor.name}」本部` : `商場「${actor.name}」`}
      </b>
      <span>
        {hq
          ? "扣集團庫、掛在本部。要投特許商品或加來客的案子，請切到商場畫面的「世界 → 政府」。"
          : `${actor.group ? `以集團「${actor.group}」名義出價；` : ""}扣這座商場的資金、掛在這座商場。${actor.group ? "要投事業類案件，請到集團首頁的「世界 → 政府」。" : ""}`}
      </span>
    </aside>
  );
}

/** 一季 91 天的進度：受付 → 開標 → 生效 */
function Timeline({ view }: { view: GovView }) {
  const at = (d: number) => `${Math.min(100, (d / 91) * 100)}%`;
  return (
    <div class="gh-timeline" aria-label={`本季第 ${view.day} 天`}>
      <div class="gh-track">
        <span class="gh-bid" style={{ width: at(view.lastBidDay) }} />
        <span class="gh-now" style={{ left: at(view.day) }} />
      </div>
      <small>
        <b>受付 1–{view.lastBidDay} 天</b>
        <b>開標 第 {view.openDay} 天</b>
        <b>本季共 91 天</b>
      </small>
    </div>
  );
}

function Stats({ items }: { items: [string, string][] }) {
  return (
    <dl class="gh-stats">
      {items.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

type Bid = { amount: number; status: string; paid: number } | null;
function BidRow({ id, bid, reserve, view, act, busy, amounts: [amounts, setAmounts], lottery }: { id: string; bid: Bid; reserve: number; view: GovView; act: Act; busy: boolean; amounts: Amounts; lottery?: boolean }) {
  if (bid && bid.status !== "open") return <Chip tone={bid.status === "won" ? "green" : "dim"}>{bid.status === "won" ? `已得標（${money(bid.paid)}）` : "未得標，已退款"}</Chip>;
  if (!view.bidding) return <Chip tone="dim">{bid ? `已出價 ${money(bid.amount)}，等開標` : "本季受付已結束"}</Chip>;
  const value = lottery ? String(reserve) : (amounts[id] ?? String(bid?.amount ?? reserve));
  return (
    <div class="gh-bidrow">
      <input type="number" inputMode="numeric" min={reserve} readOnly={lottery} value={value} onInput={(e) => setAmounts({ ...amounts, [id]: (e.target as HTMLInputElement).value })} />
      <Btn small kind="primary" disabled={busy || (lottery && !!bid)} onClick={() => void act("bid", { good: id, amount: Math.round(Number(value)) })}>
        {lottery ? (bid ? "已報名" : "報名抽籤") : bid ? "改價" : "出價"}
      </Btn>
      {bid && (
        <Btn small disabled={busy} onClick={() => void act("withdraw", { good: id })}>
          撤回
        </Btn>
      )}
    </div>
  );
}

type TabProps = { view: GovView; act: Act; busy: boolean };

function Goods({ view, act, busy, amounts }: TabProps & { amounts: Amounts }) {
  if (view.goods.length === 0) return <Empty>{view.actor?.kind === "hq" ? "本部沒有店面，特許商品要從商場畫面投。" : "這一季沒有你的自營店開得了的商品。"}</Empty>;
  return (
    <>
      <div class="gh-grid">
        {view.goods.map((g) => {
          const e = LICENSE_EFFECT[g.kind];
          return (
            <Card key={g.id} class="gh-card gh-red" title={g.name} right={<Chip tone="pink">{e.label}型</Chip>}>
              <p class="gh-sub">
                {g.category}・{g.basis}
              </p>
              <Stats items={[["客人加購", `${Math.round(e.attach * 100)}%`], ["招客", `+${Math.round(e.draw * 100)}%`], ["本組名額", g.slots ? String(g.slots) : "輪到別組"], ["預估多賺／季", money(g.estimate)], ["底價", money(g.reserve)]]} />
              {g.slots > 0 || g.bid ? <BidRow id={g.id} bid={g.bid} reserve={g.reserve} view={view} act={act} busy={busy} amounts={amounts} /> : <Chip tone="dim">本季名額輪到別組</Chip>}
            </Card>
          );
        })}
      </div>
      <p class="gh-note">密封出價，出價時從{state.value?.hq ? "集團庫" : "商場資金"}全額圈存；得標者都只付最低得標價，多的和沒得標的全額退回。</p>
    </>
  );
}

function Cases({ view, act, busy, amounts }: TabProps & { amounts: Amounts }) {
  if (view.cases.length === 0) return <Empty>本季沒有你做得了的案件。開辦事業或增加業態，能投的案件會變多。</Empty>;
  return (
    <div class="gh-grid">
      {view.cases.map((c) => (
        <Card key={c.id} class="gh-card gh-green" title={c.name} right={<Chip tone="green">{c.cat}</Chip>}>
          <p class="gh-sub">{c.note}</p>
          <Stats items={[[c.lottery ? "報名費（抽籤）" : "底價", money(c.reserve)], c.brandOnly ? ["效果", "只加集團品牌"] : ["預估多賺", money(c.estimate)]]} />
          <BidRow id={c.id} bid={c.bid} reserve={c.reserve} view={view} act={act} busy={busy} amounts={amounts} lottery={c.lottery} />
        </Card>
      ))}
    </div>
  );
}

function Commissions({ view, act, busy }: TabProps) {
  return (
    <>
      <p class="gh-note">不用競標，直接承接；同時最多 5 項。</p>
      <div class="gh-grid">
        {view.commissions.map((c) => (
          <Card key={c.id} class="gh-card gh-blue" title={c.name} right={c.taken ? <Chip tone="green">承接中</Chip> : <Btn small disabled={busy} onClick={() => void act("take", { id: c.id })}>承接</Btn>}>
            <p class="gh-sub">{c.note}</p>
          </Card>
        ))}
      </div>
    </>
  );
}

function Finance({ view, act, busy, amounts: [amounts, setAmounts] }: TabProps & { amounts: Amounts }) {
  return (
    <div class="gh-grid">
      {view.building && (
        <Card class="gh-card gh-gold" title={`🏗️ ${view.building}施工中`}>
          <p class="gh-sub">稅收寬裕的季度越多，蓋得越快；完工後來客長期增加。</p>
        </Card>
      )}
      {view.policies.map((p) => (
        <Card key={p.id} class="gh-card gh-gold" title={p.name} right={<Chip tone="amber">{p.reason}</Chip>}>
          <p class="gh-sub">
            {p.mine}
            {p.amount > 0 && `（${money(p.amount)}）`}
          </p>
        </Card>
      ))}
      {(view.bonds.open || view.bonds.mine.length > 0) && (
        <Card class="gh-card gh-gold" title="公債" right={<Chip tone="amber">一季 {(view.bonds.rate * 100).toFixed(1)}%</Chip>}>
          <p class="gh-sub">用個人錢包購買，一季到期還本付息。錢包現金 {money(view.bonds.wallet)}</p>
          {view.bonds.mine.map((b, i) => (
            <p class="gh-sub" key={i}>
              持有 {money(b.amount)}・{b.daysLeft} 天後到期
            </p>
          ))}
          {view.bonds.open && (
            <div class="gh-bidrow">
              <input type="number" inputMode="numeric" min={view.bonds.min} value={amounts.bond ?? String(view.bonds.min)} onInput={(e) => setAmounts({ ...amounts, bond: (e.target as HTMLInputElement).value })} />
              <Btn small kind="primary" disabled={busy} onClick={() => void act("bond", { amount: Math.round(Number(amounts.bond ?? view.bonds.min)) })}>
                購買公債
              </Btn>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

function Mine({ view, act, busy }: TabProps) {
  if (view.held.length + view.myCases.length + view.certs.length === 0) return <Empty>還沒有持有任何特許或案件。</Empty>;
  return (
    <div class="gh-grid">
      {view.held.map((h) => (
        <Card key={h.good} class="gh-card gh-red" title={`🏮 ${h.name}`} right={<Chip tone={h.startsIn > 0 ? "cyan" : "green"}>{h.startsIn > 0 ? `${h.startsIn} 天後生效` : `剩 ${h.daysLeft} 天`}</Chip>}>
          <Stats items={[["累計多賺", money(h.earned)]]} />
          <label class="gh-field">
            由哪家店賣
            <select value={h.shopId ?? ""} disabled={busy} onChange={(e) => void act("shop", { good: h.good, shopId: (e.target as HTMLSelectElement).value })}>
              {h.shops.map((s) => (
                <option value={s.id} key={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        </Card>
      ))}
      {view.myCases.map((c) => (
        <Card key={c.id} class="gh-card gh-blue" title={c.name} right={<Chip tone="cyan">剩 {c.daysLeft} 天</Chip>}>
          <p class="gh-sub">{c.note}</p>
          <Stats items={[["累計淨收入", money(c.earned)]]} />
        </Card>
      ))}
      {view.certs.map((c) => (
        <Card key={c.id} class="gh-card gh-gold" title={c.name} right={<Chip tone={c.done ? "green" : "cyan"}>{c.done ? "已認定" : "未達成"}</Chip>}>
          <p class="gh-sub">{c.note}</p>
        </Card>
      ))}
    </div>
  );
}
