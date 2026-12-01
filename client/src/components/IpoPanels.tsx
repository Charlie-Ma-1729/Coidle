// 玩家商場 IPO（一級市場）的畫面：發行方（管事的人）開檔與取消、投資人認購與撤回。規則見 shared/src/game/ipo.ts、docs/group-ma.md。
import { BOOK, IPO, buyReserve, corporateCost, ipoMaxOffered, type BookSide, type BookView, type IpoOfferView, type TobView, premiumRange, TOB } from "@coidle/shared";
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

/** 上市商場的二級市場：限價單。買單掛出時預扣（股款＋手續費），成交價是掛單價，兩邊各付 0.5% 手續費 */
export function BookMarketSection(props: { reload?: () => Promise<unknown> }) {
  const [books, setBooks] = useState<BookView[] | null>(null);
  const [form, setForm] = useState<Record<number, { side: BookSide; shares: string; price: string }>>({});
  const load = async () => {
    try {
      setBooks((await api.bookList()).books);
    } catch {
      setBooks([]);
    }
    await props.reload?.();
  };
  const { busy, run } = useAction(load);
  useEffect(() => {
    void load();
  }, []);
  if (!books || books.length === 0) return null;
  return (
    <div class="st-sec">
      <h4>上市商場的股票（玩家之間買賣）</h4>
      <p class="st-hint">
        完成過公開發行的商場，股份可以在玩家之間用限價單買賣。限價要在參考價的 ±{Math.round(BOOK.bandPct * 100)}% 內；成交價是先掛的那張單的價格；買賣雙方各付 0.5% 手續費；買單掛出時先預扣。沒有造市者，沒人掛對面的單就不會成交。
      </p>
      <div class="st-list">
        {books.map((b) => {
          const f = form[b.mallId] ?? { side: "buy" as BookSide, shares: "", price: String(b.ref) };
          const set = (patch: Partial<typeof f>) => setForm({ ...form, [b.mallId]: { ...f, ...patch } });
          const n = whole(f.shares);
          const p = Number(f.price);
          const need = f.side === "buy" && n >= 1 && p > 0 ? buyReserve(p, n) : 0;
          return (
            <div key={b.mallId} class="st-stake">
              <div class="st-li">
                <span class="grow">
                  <b>{b.mallName}</b>
                  <small>
                    參考價 {price(b.ref)}{b.last !== null ? `（最近成交 ${price(b.last)}）` : "（IPO 發行價）"}・限價區間 {price(b.bandMin)}–{price(b.bandMax)}・24 小時成交 {b.volume.toLocaleString()} 股
                  </small>
                  <small>
                    買盤 {b.bids.length ? b.bids.slice(0, 3).map((l) => `${price(l.price)}×${l.shares.toLocaleString()}`).join("　") : "—"}　賣盤 {b.asks.length ? b.asks.slice(0, 3).map((l) => `${price(l.price)}×${l.shares.toLocaleString()}`).join("　") : "—"}
                  </small>
                  <small>
                    我持有 {(b.held ?? 0).toLocaleString()} 股{(b.listedForSale ?? 0) > 0 ? `（其中 ${b.listedForSale!.toLocaleString()} 股掛賣中）` : ""}
                  </small>
                </span>
              </div>
              <div class="row" style={{ gap: "6px", flexWrap: "wrap", marginTop: "4px" }}>
                <select value={f.side} onChange={(e) => set({ side: (e.target as HTMLSelectElement).value as BookSide })}>
                  <option value="buy">買</option>
                  <option value="sell">賣</option>
                </select>
                <input type="number" min={1} step={1} placeholder="股數" style={{ width: "90px" }} value={f.shares} onInput={(e) => set({ shares: (e.target as HTMLInputElement).value })} />
                <input type="number" min={0.01} step={0.01} placeholder="限價" style={{ width: "110px" }} value={f.price} onInput={(e) => set({ price: (e.target as HTMLInputElement).value })} />
                <span class="small dim">{need > 0 ? `預扣 ${moneyShort(need)}` : ""}</span>
                <Btn small disabled={busy || n < 1 || !(p > 0)} onClick={() => run(() => api.bookPlace(b.mallId, f.side, n, p), "已掛單")}>
                  掛單
                </Btn>
              </div>
              {(b.mine ?? []).map((o) => (
                <div key={o.id} class="row between small" style={{ marginTop: "2px" }}>
                  <span>
                    {o.side === "buy" ? "買" : "賣"} {o.remaining.toLocaleString()}／{o.shares.toLocaleString()} 股 @ {price(o.price)}
                  </span>
                  <Btn small kind="ghost" disabled={busy} onClick={() => run(() => api.bookCancel(o.id), "已取消")}>
                    取消
                  </Btn>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const STATUS_TEXT: Record<string, string> = { announced: "公告期", antitrust_review: "審查中", open: "收購期間", succeeded: "成立", failed: "失敗", blocked: "不准", withdrawn: "已撤回", squeezing: "擠出中", completed: "完成" };

/** 公開收購：收購方宣告（價 × 上限股數預扣進託管）、股東應賣（股份鎖住）、期滿達標按比例收、持股 ≥ 90% 擠出剩下的 */
export function TobSection(props: { reload?: () => Promise<unknown> }) {
  const [tobs, setTobs] = useState<TobView[] | null>(null);
  const [books, setBooks] = useState<BookView[]>([]);
  const [qty, setQty] = useState<Record<number, string>>({});
  const [f, setF] = useState({ mallId: 0, kind: "hostile" as "hostile" | "friendly", price: "", max: "", min: "" });
  const load = async () => {
    try {
      const [t, b] = await Promise.all([api.tobList(), api.bookList()]);
      setTobs(t.tobs);
      setBooks(b.books);
    } catch {
      setTobs([]);
    }
    await props.reload?.();
  };
  const { busy, run } = useAction(load);
  useEffect(() => {
    void load();
  }, []);
  if (!tobs || (tobs.length === 0 && books.length === 0)) return null;
  const target = books.find((b) => b.mallId === (f.mallId || books[0]?.mallId));
  const range = premiumRange(f.kind);
  return (
    <div class="st-sec">
      <h4>公開收購（TOB）</h4>
      <p class="st-hint">
        想買下一座上市商場超過 33.4%，只能走公開收購：溢價 {Math.round(range.min * 100)}–{Math.round(range.max * 100)}%（參考價 ×），宣告時先預扣「價 × 上限股數 ＋ 0.5% 手續費」；公告期約 {Math.round(TOB.announceMs / 3_600_000)} 小時、收購期約 {Math.round(TOB.openMs / 3_600_000)} 小時；
        期滿股東應賣的股數達最低門檻就按比例收，否則失敗退回（敵意失敗或撤回扣預扣本金的 0.5%）；持股到 90% 以上會把剩下的少數股東一併擠出。友好收購要目標商場管事的人同意。收購期間收購方不能在二級市場買賣該商場。
      </p>
      <div class="st-list">
        {tobs.map((o) => (
          <div key={o.id} class="st-stake">
            <div class="st-li">
              <span class="grow">
                <b>{o.mallName}</b> <span class="st-tag">{o.kind === "friendly" ? "友好" : "敵意"}</span> <span class="st-tag">{STATUS_TEXT[o.status] ?? o.status}</span> {o.isBidder && <span class="st-tag">我是收購方</span>}
                <small>
                  {o.bidderName} 每股 {price(o.price)}（溢價 {o.premium}%）・上限 {o.maxShares.toLocaleString()} 股、最低 {o.minShares.toLocaleString()} 股・已應賣 {o.tendered.toLocaleString()} 股
                  {o.status === "announced" ? `・開始 ${timeText(o.opensAt)}` : o.status === "open" ? `・截止 ${timeText(o.closesAt)}` : ""}
                  {o.bought !== undefined && ` ・實際收購 ${o.bought.toLocaleString()} 股、付出 ${moneyShort(o.paid ?? 0)}`}
                </small>
              </span>
            </div>
            <div class="row" style={{ gap: "6px", flexWrap: "wrap", marginTop: "4px" }}>
              {o.mine && (
                <>
                  <input type="number" min={0} step={1} placeholder={`應賣（可 ${o.mine.free.toLocaleString()}）`} style={{ width: "140px" }} value={qty[o.id] ?? (o.mine.tendered ? String(o.mine.tendered) : "")} onInput={(e) => setQty({ ...qty, [o.id]: (e.target as HTMLInputElement).value })} />
                  <Btn small disabled={busy} onClick={() => run(() => api.tobTender(o.id, whole(qty[o.id] ?? "0")), "已更新應賣股數")}>
                    應賣
                  </Btn>
                </>
              )}
              {o.canAccept && (
                <Btn small disabled={busy} onClick={() => run(() => api.tobAccept(o.id), "已同意這檔友好收購")}>
                  同意收購
                </Btn>
              )}
              {o.isBidder && (o.status === "announced" || o.status === "open") && (
                <Btn small kind="ghost" disabled={busy} onClick={() => run(() => api.tobWithdraw(o.id), "已撤回收購，託管已退回")}>
                  撤回
                </Btn>
              )}
            </div>
          </div>
        ))}
      </div>
      {books.length > 0 && (
        <div class="row" style={{ gap: "6px", flexWrap: "wrap", marginTop: "6px" }}>
          <select value={target?.mallId ?? 0} onChange={(e) => setF({ ...f, mallId: Number((e.target as HTMLSelectElement).value) })}>
            {books.map((b) => (
              <option key={b.mallId} value={b.mallId}>
                {b.mallName}（參考價 {price(b.ref)}）
              </option>
            ))}
          </select>
          <select value={f.kind} onChange={(e) => setF({ ...f, kind: (e.target as HTMLSelectElement).value as "hostile" | "friendly" })}>
            <option value="hostile">敵意</option>
            <option value="friendly">友好</option>
          </select>
          <input type="number" min={0.01} step={0.01} placeholder={target ? `收購價（${price(target.ref * (1 + range.min))}–${price(target.ref * (1 + range.max))}）` : "收購價"} style={{ width: "190px" }} value={f.price} onInput={(e) => setF({ ...f, price: (e.target as HTMLInputElement).value })} />
          <input type="number" min={1} step={1} placeholder="上限股數" style={{ width: "100px" }} value={f.max} onInput={(e) => setF({ ...f, max: (e.target as HTMLInputElement).value })} />
          <input type="number" min={1} step={1} placeholder="最低股數" style={{ width: "100px" }} value={f.min} onInput={(e) => setF({ ...f, min: (e.target as HTMLInputElement).value })} />
          <Btn small disabled={busy || !target || !(Number(f.price) > 0) || whole(f.max) < 1 || whole(f.min) < 1} onClick={() => run(() => api.tobCreate(target!.mallId, f.kind, Number(f.price), whole(f.max), whole(f.min)), "已宣告收購，預扣已進託管")}>
            宣告收購
          </Btn>
        </div>
      )}
    </div>
  );
}
