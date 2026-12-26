// 歇業與出場：休館、營業權讓渡、撤店退租，以及別人掛牌中的商場
import { useEffect, useState } from "preact/hooks";
import { EXIT, type ExitView, type ListingView, type ResolutionView } from "@coidle/shared";
import { api } from "../api";
import { errMsg, mallId, spectating, state, toast } from "../store";
import { moneyShort } from "../format";
import { ask } from "./ConfirmHost";
import { Btn, Card, Chip, Sheet } from "./ui";

type Market = Awaited<ReturnType<typeof api.listings>>;

export function ExitCard() {
  const id = mallId.value;
  const [info, setInfo] = useState<ExitView | null>(null);
  const [sheet, setSheet] = useState<"sell" | "close" | "market" | null>(null);
  const [market, setMarket] = useState<Market | null>(null);
  const [price, setPrice] = useState("");
  const [keepLand, setKeepLand] = useState(true);
  const [busy, setBusy] = useState(false);
  const [votes, setVotes] = useState<ResolutionView[]>([]);
  const load = async () => {
    if (id === null) return;
    try {
      const v = await api.exitInfo(id);
      setInfo(v);
      setVotes(v.needsVote ? (await api.resolutions(id)).list.filter((x) => x.kind === "exit" && x.status === "open") : []);
    } catch {
      setInfo(null);
    }
  };
  const recessNow = !!state.value?.recess;
  useEffect(() => {
    void load();
  }, [id, recessNow]);
  if (!info || id === null || spectating.value) return null;

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await fn();
      toast(done, "ok");
      await load();
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(false);
    }
  };
  const act = (body: Parameters<typeof api.exitAct>[1], done: string) => run(() => api.exitAct(id, body), done);
  const confirmAct = async (msg: string, ok: string, body: Parameters<typeof api.exitAct>[1], done: string) => {
    if (await ask(msg, { danger: true, ok })) await act(body, done);
  };
  const vote = async (payload: { op: string; price?: number; keepLand?: boolean }) => {
    if (await ask("股東不只一位，要送股東會：三分之二同意才會執行。", { ok: "提案" })) await run(() => api.resolutionPropose(id, "exit", payload), "已送股東會");
    setSheet(null);
  };
  const openMarket = async () => {
    setSheet("market");
    try {
      setMarket(await api.listings());
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  const r = info.recess;
  const q = info.closure;
  const l = info.listing;
  return (
    <Card title="🚪 歇業與出場" right={r ? <Chip tone="amber">休館中</Chip> : l ? <Chip tone="cyan">掛牌中</Chip> : undefined}>
      <div class="stack">
        {r ? (
          <>
            <div class="small">
              已休館 {r.days} 天，每天維持費 {moneyShort(r.dailyCost)}（地租照付），口碑慢慢下滑。{r.keepStaff ? "員工留用。" : "員工已資遣。"}
              {r.reopening !== null && ` ${r.reopening} 天後開門。`}
            </div>
            {r.reopening === null && (
              <Btn small disabled={busy || !r.canReopen} onClick={() => act({ action: "reopen" }, "開始準備重開")}>
                {r.canReopen ? `重新開館（準備 ${EXIT.reopenDays} 天）` : `滿 ${EXIT.recessMinDays} 天才能重開`}
              </Btn>
            )}
          </>
        ) : (
          <div class="row">
            <Btn small disabled={busy} onClick={() => confirmAct(`休館（員工留用）？\n沒有營收，照付地租、維持費和六成薪，至少休 ${EXIT.recessMinDays} 天。`, "休館", { action: "recess", keepStaff: true }, "開始休館")}>
              休館（留員工）
            </Btn>
            <Btn small kind="ghost" disabled={busy} onClick={() => confirmAct(`休館並資遣員工？\n先付 ${EXIT.severanceDays} 天薪水當退職金，重開時要重新招募。至少休 ${EXIT.recessMinDays} 天。`, "資遣並休館", { action: "recess", keepStaff: false }, "開始休館")}>
              休館（資遣）
            </Btn>
          </div>
        )}

        {votes.map((v) => (
          <div class="row between small" key={v.id}>
            <span>
              股東會：{v.payload.op === "close" ? "撤店退租" : `以 ${moneyShort(v.payload.price ?? 0)} 出讓`}（{v.proposerName} 提案，贊成 {Math.round((v.yes / Math.max(1, v.eligible)) * 100)}%）
            </span>
            <span class="row">
              <Btn small disabled={busy || v.mine === true} onClick={() => run(() => api.resolutionVote(v.id, true), "已投贊成")}>贊成</Btn>
              <Btn small kind="ghost" disabled={busy || v.mine === false} onClick={() => run(() => api.resolutionVote(v.id, false), "已投反對")}>反對</Btn>
            </span>
          </div>
        ))}

        {l && (
          <div class="stack">
            <div class="small">
              開價 {moneyShort(l.price)}，剩 {l.daysLeft} 天。{l.offers.length === 0 ? "還沒有人出價。" : ""}
            </div>
            {l.offers.map((o) => (
              <div class="row between small" key={o.id}>
                <span>{o.from}</span>
                <span class="row">
                  <b>{moneyShort(o.price)}</b>
                  <Btn small disabled={busy} onClick={() => confirmAct(`以 ${moneyShort(o.price)} 把營業權讓給 ${o.from}？\n成交後這座商場就不是你的了，無法復原。`, "成交", { action: "accept", offerId: o.id }, "已成交")}>
                    成交
                  </Btn>
                </span>
              </div>
            ))}
          </div>
        )}

        {info.blocked ? (
          <div class="small dim">{info.blocked}</div>
        ) : (
          <div class="row">
            {l ? (
              <Btn small kind="ghost" disabled={busy} onClick={() => act({ action: "unlist" }, "已取消掛牌")}>
                取消掛牌
              </Btn>
            ) : (
              <Btn small onClick={() => (setPrice(String(info.value)), setSheet("sell"))}>
                出讓營業權
              </Btn>
            )}
            <Btn small kind="danger" onClick={() => setSheet("close")}>
              撤店退租
            </Btn>
          </div>
        )}
        <Btn small kind="ghost" onClick={openMarket}>
          看別人出讓中的商場
        </Btn>
      </div>

      {sheet === "sell" && (
        <Sheet title="出讓營業權" onClose={() => setSheet(null)}>
          <div class="stack">
            <div class="small">
              賣的是設備、存貨和獲利帶來的營業權；地是租的，租約由買方接手。估值 {moneyShort(info.value)}，開價可在 {moneyShort(info.band[0])}–{moneyShort(info.band[1])}。掛牌 {EXIT.listDays} 天。
            </div>
            {info.ageDays < EXIT.saleMinAgeDays && <div class="small neg">開幕滿 {EXIT.saleMinAgeDays} 天才能出讓（目前 {info.ageDays} 天）。</div>}
            <input type="number" inputMode="numeric" value={price} onInput={(e) => setPrice((e.target as HTMLInputElement).value)} />
            <div class="small dim">= {moneyShort(Number(price) || 0)}</div>
            {info.ownLand && (
              <label class="small row">
                <input type="checkbox" checked={keepLand} onChange={(e) => setKeepLand((e.target as HTMLInputElement).checked)} /> 土地自己留著，向買方收地租
              </label>
            )}
            <Btn
              disabled={busy || info.ageDays < EXIT.saleMinAgeDays}
              onClick={async () => {
                if (info.needsVote) return void vote({ op: "list", price: Number(price), keepLand });
                await act({ action: "list", price: Number(price), keepLand }, "已掛牌");
                setSheet(null);
              }}
            >
              掛牌
            </Btn>
          </div>
        </Sheet>
      )}

      {sheet === "close" && (
        <Sheet title="撤店退租" onClose={() => setSheet(null)}>
          <div class="stack small">
            {(
              [
                ["商場現金", q.cash],
                ["設備二手出清", q.equipment],
                ["存貨出清", q.stock],
                ["賣回自有地", q.land],
                ["原狀回復費", -q.restoration],
                ["員工退職金", -q.severance],
                ["未繳帳單", -q.bills],
                ["貸款", -q.loans],
              ] as const
            )
              .filter(([, v]) => v !== 0)
              .map(([k, v]) => (
                <div class="row between" key={k}>
                  <span>{k}</span>
                  <span class={v < 0 ? "neg" : ""}>{v < 0 ? "−" : ""}{moneyShort(Math.abs(v))}</span>
                </div>
              ))}
            <div class="row between">
              <b>股東可拿回（稅前）</b>
              <b class={q.net < 0 ? "neg" : "pos"}>{q.net < 0 ? "−" : ""}{moneyShort(Math.abs(q.net))}</b>
            </div>
            <Btn
              kind="danger"
              disabled={busy || q.net < 0}
              onClick={async () => {
                if (info.needsVote) return void vote({ op: "close" });
                if (!(await ask("確定撤店？商場會消失、車站名額空出來，無法復原。", { danger: true, ok: "撤店" }))) return;
                await run(() => api.exitAct(id, { action: "close" }), "已撤店");
                location.reload();
              }}
            >
              {q.net < 0 ? "資金不足，付不了原狀回復" : "撤店退租"}
            </Btn>
          </div>
        </Sheet>
      )}

      {sheet === "market" && (
        <Sheet title="出讓中的商場" onClose={() => setSheet(null)}>
          <div class="stack">
            {market?.listings.length === 0 && <div class="small dim">目前沒有人掛牌。</div>}
            {market?.listings.map((x) => (
              <Listing key={x.mallId} x={x} groups={market.groups} own={x.mallId === id} busy={busy} onOffer={(p, g) => run(() => api.offerListing(x.mallId, p, g), "已出價")} />
            ))}
          </div>
        </Sheet>
      )}
    </Card>
  );
}

function Listing({ x, groups, own, busy, onOffer }: { x: ListingView; groups: Market["groups"]; own: boolean; busy: boolean; onOffer: (price: number, groupId?: number) => void }) {
  const [price, setPrice] = useState(String(x.price));
  const [as, setAs] = useState("");
  return (
    <div class="card stack">
      <div class="row between">
        <b>
          {x.name}
          <span class="dim small"> {x.station && `${x.station}站`}</span>
        </b>
        <b>{moneyShort(x.price)}</b>
      </div>
      <div class="small dim">
        近期日均淨利 {moneyShort(x.avgProfit)}・估值 {moneyShort(x.value)}・剩 {x.daysLeft} 天
        <br />
        成交時另付周轉金 {moneyShort(x.working)}
        {x.land > 0 && `、土地 ${moneyShort(x.land)}`}
      </div>
      {!own && (
        <div class="row">
          <input type="number" inputMode="numeric" value={price} onInput={(e) => setPrice((e.target as HTMLInputElement).value)} />
          {groups.length > 0 && (
            <select value={as} onChange={(e) => setAs((e.target as HTMLSelectElement).value)}>
              <option value="">以個人</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          )}
          <Btn small disabled={busy} onClick={() => onOffer(Number(price), as ? Number(as) : undefined)}>
            出價
          </Btn>
        </div>
      )}
    </div>
  );
}
