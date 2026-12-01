// 玩家商場 IPO（一級市場）的畫面：發行方（管事的人）開檔與取消、投資人認購與撤回。規則見 shared/src/game/ipo.ts、docs/group-ma.md。
import { IPO, corporateCost, ipoMaxOffered, type IpoOfferView } from "@coidle/shared";
import { useEffect, useState } from "preact/hooks";
import { api } from "../api";
import { Btn, Chip } from "./ui";
import { moneyShort, timeText } from "../format";
import { useAction } from "./finance/useAction";

const whole = (v: string) => Math.floor(Number(v));
const price = (n: number) => `¥${(Math.round(n * 100) / 100).toLocaleString("en-US")}`;

/** 投資人：目前認購中的新股，下單（預扣股款＋手續費）、改單、撤回；配售結果會退回沒配到的預扣 */
export function IpoMarketSection(props: { reload?: () => Promise<unknown> }) {
  const [offers, setOffers] = useState<IpoOfferView[] | null>(null);
  const [qty, setQty] = useState<Record<number, string>>({});
  const load = async () => {
    try {
      setOffers((await api.ipoList()).offers);
    } catch {
      setOffers([]);
    }
    await props.reload?.();
  };
  const { busy, run } = useAction(load);
  useEffect(() => {
    void load();
  }, []);
  if (!offers || offers.length === 0) return null;
  return (
    <div class="st-sec">
      <h4>新股公開發行（IPO）</h4>
      <p class="st-hint">玩家商場公開釋出新股。認購時先預扣「股款＋手續費 0.5%」，截止後超額按比例配售，沒配到的退回；自家商場的成員、離開的人與持股 20% 以上的股東不能認購。</p>
      <div class="st-list">
        {offers.map((o) => {
          const n = whole(qty[o.id] ?? "");
          const need = n >= 1 ? corporateCost(n, o.price).total : 0;
          const over = o.ordered > o.offered;
          return (
            <div key={o.id} class="st-stake">
              <div class="st-li">
                <span class="grow">
                  <b>{o.mallName}</b> {o.insider && <span class="st-tag">內部人</span>} {over && <span class="st-tag">超額 {(o.ordered / o.offered).toFixed(1)}×</span>}
                  <small>
                    每股 {price(o.price)}・釋出 {o.offered.toLocaleString()} 股・目前認購 {o.ordered.toLocaleString()} 股・單人上限 {o.cap.toLocaleString()} 股・截止 {timeText(o.closesAt)}
                  </small>
                  {o.mine && (
                    <small>
                      我的認購：<b>{o.mine.shares.toLocaleString()}</b> 股（已預扣 {moneyShort(o.mine.reserved)}）
                    </small>
                  )}
                </span>
              </div>
              {!o.insider && (
                <div class="row" style={{ gap: "6px", flexWrap: "wrap", marginTop: "4px" }}>
                  <input type="number" min={1} max={o.cap} step={1} placeholder="認購股數" style={{ width: "120px" }} value={qty[o.id] ?? ""} onInput={(e) => setQty({ ...qty, [o.id]: (e.target as HTMLInputElement).value })} />
                  <span class="small dim">{need > 0 ? `預扣 ${moneyShort(need)}` : ""}</span>
                  <Btn small disabled={busy || n < 1} onClick={() => run(() => api.ipoOrder(o.id, n), o.mine ? "已改單" : "已送出認購")}>
                    {o.mine ? "改單" : "認購"}
                  </Btn>
                  {o.mine && (
                    <Btn small kind="ghost" disabled={busy} onClick={() => run(() => api.ipoWithdraw(o.id), "已撤回認購，預扣已退回")}>
                      撤回
                    </Btn>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** 發行方（管事的人）：開一檔、看認購狀況、取消；結束的紀錄也列出來 */
export function IpoIssuerBlock(props: { mallId: number; outstanding: number }) {
  const [list, setList] = useState<IpoOfferView[]>([]);
  const [qty, setQty] = useState("");
  const load = async () => {
    try {
      setList((await api.ipoHistory(props.mallId)).offers);
    } catch {
      setList([]);
    }
  };
  const { busy, run } = useAction(load);
  useEffect(() => {
    void load();
  }, [props.mallId]);
  const max = ipoMaxOffered(props.outstanding);
  const open = list.find((o) => o.status === "open");
  const n = whole(qty);
  return (
    <div class="stack">
      <b class="small">公開發行新股（IPO）</b>
      <p class="small dim">
        一次最多釋出流通股的 {Math.round(IPO.maxOfferPct * 100)}%（目前約 {max.toLocaleString()} 股），價格依公開公式（估值不低於淨資產 ÷ 流通股）；認購 {Math.round(IPO.windowMs / 3_600_000)} 小時，超額按比例配售，
        募到的錢進商場現金，手續費 0.5% 由投資人付。要 Lv{IPO.minLevel} 以上、累計營業額 ¥{IPO.minRevenue.toLocaleString("en-US")}、近 7 日至少 {IPO.minProfitDays} 天賺錢；成功發行後要隔 7 天才能再發。
      </p>
      {open ? (
        <div class="row between">
          <span class="small">
            認購中：{open.offered.toLocaleString()} 股・每股 {price(open.price)}・已認購 {open.ordered.toLocaleString()} 股・截止 {timeText(open.closesAt)}
          </span>
          <Btn small kind="ghost" disabled={busy} onClick={() => run(() => api.ipoCancel(props.mallId, open.id), "已取消，預扣全數退回")}>
            取消發行
          </Btn>
        </div>
      ) : (
        <div class="row" style={{ gap: "6px", flexWrap: "wrap" }}>
          <input type="number" min={IPO.minOffered} max={max} step={1} placeholder="釋出股數" style={{ width: "140px" }} value={qty} onInput={(e) => setQty((e.target as HTMLInputElement).value)} />
          <Btn small disabled={busy || n < IPO.minOffered} onClick={() => run(() => api.ipoOpen(props.mallId, n), "已開始認購")}>
            開始發行
          </Btn>
        </div>
      )}
      {list
        .filter((o) => o.status !== "open")
        .slice(0, 4)
        .map((o) => (
          <div key={o.id} class="small dim">
            {timeText(o.opensAt)}・{o.offered.toLocaleString()} 股・{o.status === "done" ? <Chip tone="green">完成</Chip> : o.status === "failed" ? <Chip tone="dim">沒人認購</Chip> : <Chip tone="dim">已取消</Chip>}
            {o.status === "done" && ` 配售 ${(o.sold ?? 0).toLocaleString()} 股，募得 ${moneyShort(o.raised ?? 0)}`}
          </div>
        ))}
    </div>
  );
}
