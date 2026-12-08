import { useEffect, useState } from "preact/hooks";
import { adminApi, type MallFinance, type UserFinanceDetail, type UserFinanceRow } from "./adminApi";
import { LineChart } from "./LineChart";
import { ago, Badge, Card, Empty, Ico, Stat, fmtDate, fmtMoney } from "./kit";
import { errMsg, toast } from "../store";

const DAY = 86_400_000;
const yen = (n: number) => `¥${fmtMoney(Math.round(n))}`;
const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${yen(Math.abs(n))}`;
const tone = (n: number) => (n < 0 ? "neg" : "");

function useFetch<T>(path: string): T | null {
  const [data, setData] = useState<T | null>(null);
  useEffect(() => {
    let live = true;
    setData(null);
    adminApi.get<T>(path).then(
      (r) => live && setData(r),
      (e) => toast(errMsg(e), "error"),
    );
    return () => {
      live = false;
    };
  }, [path]);
  return data;
}

/** 單一商場的財務：資金折線、每日支出分項、逐日收支表、貸款／帳單／施工 */
export function MallFinancePanel(props: { id: number }) {
  const d = useFetch<MallFinance>(`/finance/malls/${props.id}`);
  const [range, setRange] = useState(60);
  if (!d) return <p class="ad-empty">載入中…</p>;
  if (d.days.length === 0) return <Card title="商場財務"><Empty>這座商場還沒有每日紀錄。</Empty></Card>;
  const days = d.days.slice(-range);
  const xs = days.map((x) => x.day * DAY);
  const spend = (x: (typeof days)[number]) => x.purchases + x.fixed + x.repairs + x.facCost;
  const hasEst = days.some((x) => x.est);
  const sum = (f: (x: (typeof days)[number]) => number) => days.reduce((a, x) => a + f(x), 0);
  return (
    <>
      <div class="ad-row">
        {[30, 60, 180].map((n) => (
          <button key={n} class={`ad-btn sm ${range === n ? "primary" : ""}`} onClick={() => setRange(n)}>
            {n} 遊戲日
          </button>
        ))}
      </div>
      <div class="ad-stats">
        <Stat tone="cyan" label="目前資金" value={d.funds === null ? "—" : yen(d.funds)} hint={d.level ? `Lv.${d.level}` : undefined} />
        <Stat tone="green" label={`${days.length} 日累計營收`} value={yen(sum((x) => x.revenue + x.rent + x.facRev))} hint="含租金與設施營收" />
        <Stat tone="amber" label={`${days.length} 日累計支出`} value={yen(sum(spend))} hint={`進貨 ${fmtMoney(sum((x) => x.purchases))}・固定 ${fmtMoney(sum((x) => x.fixed))}・維修 ${fmtMoney(sum((x) => x.repairs))}`} />
        <Stat tone={sum((x) => x.profit) < 0 ? "red" : "pink"} label={`${days.length} 日累計利潤`} value={yen(sum((x) => x.profit))} />
      </div>
      <div class="ad-grid c2">
        <Card>
          <LineChart title={`資金走勢${hasEst ? "（沒有紀錄的日子是用利潤倒推）" : ""}`} xs={xs} series={[{ name: "資金", color: "#4fe3ff", values: days.map((x) => x.funds ?? 0) }]} unit=" ¥" />
        </Card>
        <Card>
          <LineChart
            title="每日支出分項"
            xs={xs}
            series={[
              { name: "進貨", color: "#ffc857", values: days.map((x) => x.purchases) },
              { name: "固定開銷", color: "#ff6b6b", values: days.map((x) => x.fixed) },
              { name: "維修", color: "#b48cff", values: days.map((x) => x.repairs) },
              { name: "設施成本", color: "#52e0a4", values: days.map((x) => x.facCost) },
            ]}
            unit=" ¥"
          />
        </Card>
        <Card>
          <LineChart title="每日營收與利潤" xs={xs} series={[{ name: "營收", color: "#4fe3ff", values: days.map((x) => x.revenue) }, { name: "利潤", color: "#52e0a4", values: days.map((x) => x.profit) }]} unit=" ¥" />
        </Card>
      </div>
      <Card title="逐日收支" desc="最新的在上面。支出＝進貨＋固定開銷＋維修＋設施成本；稅款、翻新、蓋店等一次性支出在下面的帳單與施工。">
        <div class="ad-scroll">
          <table class="ad-table num">
            <thead>
              <tr>
                <th>日期</th>
                <th class="r">營收</th>
                <th class="r">租金</th>
                <th class="r">進貨</th>
                <th class="r">固定開銷</th>
                <th class="r">維修</th>
                <th class="r">設施成本</th>
                <th class="r">投資損益</th>
                <th class="r">利潤</th>
                <th class="r">資金</th>
              </tr>
            </thead>
            <tbody>
              {[...days].reverse().slice(0, 90).map((x) => (
                <tr key={x.day}>
                  <td>{new Date(x.day * DAY).toISOString().slice(5, 10)}</td>
                  <td class="r">{fmtMoney(x.revenue)}</td>
                  <td class="r">{x.rent ? fmtMoney(x.rent) : "—"}</td>
                  <td class="r">{fmtMoney(x.purchases)}</td>
                  <td class="r">{fmtMoney(x.fixed)}</td>
                  <td class="r">{x.repairs ? fmtMoney(x.repairs) : "—"}</td>
                  <td class="r">{x.facCost ? fmtMoney(x.facCost) : "—"}</td>
                  <td class={`r ${tone(x.invest)}`}>{x.invest ? fmtMoney(x.invest) : "—"}</td>
                  <td class={`r ${tone(x.profit)}`}>{fmtMoney(x.profit)}</td>
                  <td class="r" title={x.est ? "推算值" : "紀錄值"}>
                    {fmtMoney(x.funds ?? 0)}
                    {x.est ? "*" : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <FlowsCard flows={d.flows} />
      {(d.loans.length > 0 || d.bills.length > 0 || d.builds.length > 0) && (
        <div class="ad-grid c2">
          {d.bills.length > 0 && (
            <Card title="待繳帳單">
              <table class="ad-table num">
                <tbody>
                  {d.bills.map((b, i) => (
                    <tr key={i}>
                      <td>{b.label}</td>
                      <td class="r">{yen(b.amount)}</td>
                      <td class="r dim">{b.lateFee ? `滯納 ${yen(b.lateFee)}` : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
          {d.builds.length > 0 && (
            <Card title="施工中（已付費用）">
              <table class="ad-table num">
                <tbody>
                  {d.builds.map((b, i) => (
                    <tr key={i}>
                      <td>{b.kind}</td>
                      <td class="r">{yen(b.cost)}</td>
                      <td class="r dim">剩 {b.left} 日</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
          {d.loans.length > 0 && (
            <Card title="貸款">
              <table class="ad-table num">
                <tbody>
                  {d.loans.map((l, i) => (
                    <tr key={i}>
                      <td>{l.product}</td>
                      <td class="r">{yen(l.outstanding)}</td>
                      <td class="r dim">日利率 {(l.rate * 100).toFixed(3)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </div>
      )}
    </>
  );
}

/** 逐筆資金流水：每次資金進出的原因（玩家指令記操作者；系統結算同一天同類合併） */
function FlowsCard(props: { flows: MallFinance["flows"] }) {
  const [label, setLabel] = useState("");
  const all = props.flows;
  const byLabel = new Map<string, { inflow: number; outflow: number; n: number }>();
  for (const f of all) {
    const x = byLabel.get(f.label) ?? { inflow: 0, outflow: 0, n: 0 };
    if (f.amount > 0) x.inflow += f.amount;
    else x.outflow -= f.amount;
    x.n += f.n;
    byLabel.set(f.label, x);
  }
  const rows = label ? all.filter((f) => f.label === label) : all;
  return (
    <Card title="逐筆資金流水" desc={all.length ? `最近 ${all.length} 筆（新的在上面）。玩家操作會記是誰做的；系統結算（稅、事件、金融…）同一天同類合併成一筆。日常營收、進貨、固定開銷看上面的逐日收支。` : "這個功能剛上線，還沒有紀錄；之後每次資金進出都會記在這裡（不會補過去的）。"}>
      {all.length === 0 ? (
        <Empty>還沒有流水。</Empty>
      ) : (
        <>
          <div class="ad-scroll">
            <table class="ad-table num">
              <thead>
                <tr>
                  <th>項目（點選可篩選）</th>
                  <th class="r">次數</th>
                  <th class="r">入帳</th>
                  <th class="r">支出</th>
                  <th class="r">淨額</th>
                </tr>
              </thead>
              <tbody>
                {[...byLabel.entries()]
                  .sort((a, b) => b[1].inflow + b[1].outflow - (a[1].inflow + a[1].outflow))
                  .map(([k, x]) => (
                    <tr key={k} style={{ cursor: "pointer", opacity: label && label !== k ? 0.5 : 1 }} onClick={() => setLabel(label === k ? "" : k)}>
                      <td>{k}</td>
                      <td class="r">{x.n}</td>
                      <td class="r">{x.inflow ? yen(x.inflow) : "—"}</td>
                      <td class="r">{x.outflow ? yen(x.outflow) : "—"}</td>
                      <td class={`r ${tone(x.inflow - x.outflow)}`}>{signed(x.inflow - x.outflow)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <div class="ad-scroll" style={{ marginTop: "12px" }}>
            <table class="ad-table num">
              <thead>
                <tr>
                  <th>日期</th>
                  <th>項目</th>
                  <th>內容</th>
                  <th>操作者</th>
                  <th class="r">金額</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 150).map((f, i) => (
                  <tr key={i}>
                    <td class="nw">{new Date(f.day * DAY).toISOString().slice(5, 10)}</td>
                    <td class="nw">
                      {f.label}
                      {f.n > 1 ? ` ×${f.n}` : ""}
                    </td>
                    <td class="wrap">{f.note || "—"}</td>
                    <td>{f.by || "系統"}</td>
                    <td class={`r ${tone(f.amount)}`}>{signed(f.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  );
}

/** 全部玩家的個人財務總覽 */
export function UsersFinanceCard(props: { onOpen: (id: number, name: string) => void }) {
  const d = useFetch<{ users: UserFinanceRow[] }>("/finance/users");
  return (
    <Card title={`玩家個人財務${d ? `（${d.users.length}）` : ""}`} desc="現金是即時的；持股、股票、法人投資取最近一次資產快照（每遊戲日一次）。變動＝與 7 個快照前相比。">
      {!d ? (
        <p class="ad-empty">載入中…</p>
      ) : d.users.length === 0 ? (
        <Empty>還沒有玩家。</Empty>
      ) : (
        <div class="ad-scroll">
          <table class="ad-table num">
            <thead>
              <tr>
                <th>玩家</th>
                <th class="r">總資產</th>
                <th class="r">現金</th>
                <th class="r">商場持股</th>
                <th class="r">股票</th>
                <th class="r">法人投資</th>
                <th class="r">近 7 日變動</th>
                <th>最後上線</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {d.users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <div class="ad-cell-main">
                      <b>{u.name}</b>
                      <small>{u.username}</small>
                    </div>
                  </td>
                  <td class="r">{yen(u.total)}</td>
                  <td class={`r ${tone(u.cash)}`}>{yen(u.cash)}</td>
                  <td class="r">{u.stakes ? yen(u.stakes) : "—"}</td>
                  <td class="r">{u.stocks ? yen(u.stocks) : "—"}</td>
                  <td class="r">{u.corporate ? yen(u.corporate) : "—"}</td>
                  <td class={`r ${u.change !== null ? tone(u.change) : ""}`}>{u.change === null ? "—" : signed(u.change)}</td>
                  <td>{ago(u.lastSeen)}</td>
                  <td class="act">
                    <button class="ad-btn sm" onClick={() => props.onOpen(u.id, u.name)}>
                      財務詳情
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

/** 單一玩家的財務詳情（使用者詳情頁也用它） */
export function UserFinancePanel(props: { id: number }) {
  const d = useFetch<UserFinanceDetail>(`/finance/users/${props.id}`);
  const [kind, setKind] = useState("");
  if (!d) return <p class="ad-empty">載入中…</p>;
  const w = d.wealth;
  const snaps = d.snapshots;
  const last = snaps[snaps.length - 1];
  const prev = snaps.length > 7 ? snaps[snaps.length - 8] : snaps[0];
  const total = w?.total ?? last?.total ?? d.cash;
  const change = last && prev && last !== prev ? total - prev.total : null;
  const ledger = kind ? d.ledger.filter((l) => l.kind === kind) : d.ledger;
  const parts = w
    ? [
        ["現金", w.cash, "#4fe3ff"],
        ["商場持股", total - w.cash - w.portfolio - w.corporate, "#52e0a4"],
        ["股票", w.portfolio, "#ffc857"],
        ["法人投資", w.corporate, "#b48cff"],
      ].filter((p) => Number(p[1]) > 0)
    : [];
  return (
    <>
      <div class="ad-stats">
        <Stat tone="cyan" label="總資產" value={yen(total)} hint={change === null ? "資產快照不足" : `近 7 日 ${signed(change)}`} />
        <Stat tone={d.cash < 0 ? "red" : "green"} label="錢包現金" value={yen(d.cash)} />
        <Stat tone="amber" label="股票市值" value={w ? yen(w.portfolio) : "—"} hint={d.stocks.length ? `${d.stocks.length} 檔` : "無持倉"} />
        <Stat tone="pink" label="商場持股" value={w ? yen(total - w.cash - w.portfolio - w.corporate) : "—"} hint={`${d.malls.length} 座商場`} />
      </div>

      {parts.length > 0 && (
        <Card title="資產組成">
          <div class="ad-bar" style={{ display: "flex", height: "14px", borderRadius: "7px", overflow: "hidden", margin: "4px 0 10px" }}>
            {parts.map(([n, v, c]) => (
              <span key={String(n)} title={`${n} ${yen(Number(v))}`} style={{ flex: Number(v), background: String(c) }} />
            ))}
          </div>
          <div class="ad-row" style={{ gap: "16px" }}>
            {parts.map(([n, v, c]) => (
              <span key={String(n)}>
                <i style={{ display: "inline-block", width: "10px", height: "10px", borderRadius: "50%", background: String(c), marginRight: "6px" }} />
                {n} {yen(Number(v))}（{((Number(v) / Math.max(1, total)) * 100).toFixed(0)}%）
              </span>
            ))}
          </div>
        </Card>
      )}

      <div class="ad-grid c2">
        <Card>
          {snaps.length >= 2 ? (
            <LineChart
              title="總資產走勢（每遊戲日）"
              xs={snaps.map((s) => s.day * DAY)}
              series={[
                { name: "總資產", color: "#4fe3ff", values: snaps.map((s) => s.total) },
                { name: "現金", color: "#52e0a4", values: snaps.map((s) => s.cash) },
              ]}
              unit=" ¥"
            />
          ) : (
            <Empty>資產快照還不夠畫圖（每遊戲日記一筆）。</Empty>
          )}
        </Card>
        <Card>
          {d.balanceSeries.length >= 2 ? (
            <LineChart title="錢包餘額走勢（逐筆流水）" xs={d.balanceSeries.map((s) => s.at)} series={[{ name: "餘額", color: "#ffc857", values: d.balanceSeries.map((s) => s.balance) }]} unit=" ¥" />
          ) : (
            <Empty>還沒有足夠的錢包流水。</Empty>
          )}
        </Card>
      </div>

      <Card title="現金流依類型" desc="歷史累計。點一列可以只看那一類的流水。">
        {d.ledgerAgg.length === 0 ? (
          <Empty>沒有流水。</Empty>
        ) : (
          <div class="ad-scroll">
            <table class="ad-table num">
              <thead>
                <tr>
                  <th>類型</th>
                  <th class="r">筆數</th>
                  <th class="r">進帳</th>
                  <th class="r">出帳</th>
                  <th class="r">淨額</th>
                </tr>
              </thead>
              <tbody>
                {d.ledgerAgg.map((a) => (
                  <tr key={a.kind} style={{ cursor: "pointer", opacity: kind && kind !== a.kind ? 0.5 : 1 }} onClick={() => setKind(kind === a.kind ? "" : a.kind)}>
                    <td>{a.label}</td>
                    <td class="r">{a.n}</td>
                    <td class="r">{a.inflow ? yen(a.inflow) : "—"}</td>
                    <td class="r">{a.outflow ? yen(a.outflow) : "—"}</td>
                    <td class={`r ${tone(a.inflow - a.outflow)}`}>{signed(a.inflow - a.outflow)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title={`錢包流水${kind ? "（已篩選）" : "（最近 200 筆）"}`} actions={kind ? <button class="ad-btn sm" onClick={() => setKind("")}>清除篩選</button> : undefined}>
        {ledger.length === 0 ? (
          <Empty>沒有流水。</Empty>
        ) : (
          <div class="ad-scroll">
            <table class="ad-table num">
              <thead>
                <tr>
                  <th>時間</th>
                  <th>類型</th>
                  <th class="r">金額</th>
                  <th class="r">餘額</th>
                  <th>備註</th>
                </tr>
              </thead>
              <tbody>
                {ledger.slice(0, 120).map((l, i) => (
                  <tr key={i}>
                    <td class="nw">{fmtDate(l.at)}</td>
                    <td class="nw">{l.label}</td>
                    <td class={`r ${tone(l.amount)}`}>{signed(l.amount)}</td>
                    <td class="r">{yen(l.balance)}</td>
                    <td class="wrap">{l.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div class="ad-grid c2">
        <Card title="商場與持股">
          {d.malls.length === 0 ? (
            <Empty>沒有加入任何商場。</Empty>
          ) : (
            <table class="ad-table num">
              <thead>
                <tr>
                  <th>商場</th>
                  <th>角色</th>
                  <th class="r">持股</th>
                  <th class="r">活躍日</th>
                </tr>
              </thead>
              <tbody>
                {d.malls.map((m) => {
                  const st = w?.stakes.find((s) => s.mall === m.mall);
                  return (
                    <tr key={m.id}>
                      <td>
                        {m.mall} {m.owner && <Badge tone="amber">創辦人</Badge>}
                      </td>
                      <td>{m.role}</td>
                      <td class="r">
                        {m.shares.toLocaleString()}
                        {st ? `（${yen(st.value)}）` : ""}
                      </td>
                      <td class="r">{m.activeDays}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {w && w.groups.length > 0 && (
            <>
              <h4>集團持股</h4>
              <table class="ad-table num">
                <tbody>
                  {w.groups.map((g) => (
                    <tr key={g.groupId}>
                      <td>{g.name}</td>
                      <td class="r">{g.shares.toLocaleString()} 股</td>
                      <td class="r">{yen(g.value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </Card>
        <Card title="股票持倉（成本）">
          {d.stocks.length === 0 ? (
            <Empty>沒有持股。</Empty>
          ) : (
            <table class="ad-table num">
              <thead>
                <tr>
                  <th>標的</th>
                  <th class="r">股數</th>
                  <th class="r">成本</th>
                </tr>
              </thead>
              <tbody>
                {d.stocks.map((s) => (
                  <tr key={s.company}>
                    <td>{s.company}</td>
                    <td class="r">{Number(s.shares).toLocaleString()}</td>
                    <td class="r">{yen(Number(s.cost_total))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </>
  );
}

/** 玩家財務詳情頁（含返回鈕） */
export function UserFinanceDetail(props: { id: number; name: string; onBack: () => void; backLabel?: string }) {
  return (
    <>
      <div class="ad-row">
        <button class="ad-btn sm" onClick={props.onBack}>
          <Ico n="back" />
          {props.backLabel ?? "返回"}
        </button>
        <h2>{props.name}</h2>
      </div>
      <UserFinancePanel id={props.id} />
    </>
  );
}
