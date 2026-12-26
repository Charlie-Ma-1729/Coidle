// 商場 REIT（售後租回）的畫面：投資人認購／二級市場／強制贖回、發行方（管事的人）開放認購、定租金率、贖回。規則見 shared/src/game/reit.ts。
import { REIT, corporateCost, type ReitView } from "@coidle/shared";
import { useEffect, useState } from "preact/hooks";
import { api } from "../api";
import { Btn } from "./ui";
import { moneyShort } from "../format";
import { useAction } from "./finance/useAction";
import { confirmThen } from "./ConfirmHost";

const whole = (v: string) => Math.floor(Number(v));
const pct = (y: number) => `${(y * 100).toFixed(2)}%`;
const leaseText = (v: ReitView) => (v.leaseDaysLeft === undefined ? "" : v.leaseDaysLeft >= 0 ? `租約剩 ${v.leaseDaysLeft} 遊戲日` : `租約已逾期 ${-v.leaseDaysLeft} 遊戲日（租金 ×${REIT.holdoverMult}）`);

/** 投資人：開放認購中的 REIT、我持有的口數、二級市場掛賣 */
export function ReitMarketSection(props: { reload?: () => Promise<unknown> }) {
  const [data, setData] = useState<{ offers: ReitView[]; mine: ReitView[] } | null>(null);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [askPrice, setAskPrice] = useState<Record<number, string>>({});
  const load = async () => {
    try {
      setData(await api.reitList());
    } catch {
      setData({ offers: [], mine: [] });
    }
    await props.reload?.();
  };
  const { busy, run } = useAction(load);
  useEffect(() => {
    void load();
  }, []);
  if (!data || (data.offers.length === 0 && data.mine.length === 0)) return null;
  const asksOf = (v: ReitView) => v.asks.filter((a) => !a.mine);
  return (
    <div class="st-sec">
      <h4>商場 REIT（售後租回）</h4>
      <p class="st-hint">
        商場把一部分店面賣給投資人，之後每個遊戲日付租金給持有人（扣 {Math.round(REIT.taxRate * 100)}% 所得稅）；認購與二級市場手續費 0.5%。單人最多持有 {Math.round(REIT.holderCapPct * 100)}%；自家成員與持股 20% 以上的關聯人不能認購。租約 {REIT.termDays} 遊戲日，到期商場要贖回（原價）。
      </p>
      <div class="st-list">
        {data.mine.map((v) => {
          const n = whole(qty[`a${v.mallId}`] ?? "");
          const p = whole(askPrice[v.mallId] ?? "") || REIT.unitPrice;
          return (
            <div key={`m${v.mallId}`} class="st-stake">
              <span class="grow">
                <b>{v.mallName}</b> <span class="st-tag">持有 {v.mine?.units.toLocaleString()} 口</span> {v.inDefault && <span class="st-tag">租金違約</span>} {v.arrears > 0 && <span class="st-tag">欠租 {moneyShort(v.arrears)}</span>}
                <small>
                  每口每遊戲日租金約 {moneyShort(v.rentPerUnit)}（稅前，租金率 {pct(v.yield)}）・{leaseText(v)}・商場累計已付 {moneyShort(v.paidTotal)}
                </small>
              </span>
              <div class="row" style={{ gap: "6px", flexWrap: "wrap", marginTop: "4px" }}>
                <input type="number" min={1} step={1} placeholder="掛賣口數" style={{ width: "100px" }} value={qty[`a${v.mallId}`] ?? ""} onInput={(e) => setQty({ ...qty, [`a${v.mallId}`]: (e.target as HTMLInputElement).value })} />
                <input type="number" min={REIT.unitPrice * 0.5} max={REIT.unitPrice * 1.5} step={1000} placeholder="每口價" style={{ width: "130px" }} value={askPrice[v.mallId] ?? ""} onInput={(e) => setAskPrice({ ...askPrice, [v.mallId]: (e.target as HTMLInputElement).value })} />
                <Btn small disabled={busy || n < 1} onClick={() => run(() => api.reitAsk(v.mallId, n, p), "已掛賣")}>
                  掛賣
                </Btn>
                {v.inDefault && (
                  <Btn small kind="ghost" disabled={busy} onClick={() => confirmThen("強制贖回？\n會立刻照原價結清，不能取消。", () => run(() => api.reitForce(v.mallId), "已強制贖回"), { danger: true })}>
                    請求強制贖回
                  </Btn>
                )}
              </div>
              {v.asks
                .filter((a) => a.mine)
                .map((a) => (
                  <small key={a.id}>
                    我的掛賣：{a.units.toLocaleString()} 口 @ {a.price.toLocaleString()}{" "}
                    <Btn small kind="ghost" disabled={busy} onClick={() => run(() => api.reitAskCancel(a.id), "已取消掛賣")}>
                      取消
                    </Btn>
                  </small>
                ))}
            </div>
          );
        })}
        {data.offers.map((v) => {
          const n = whole(qty[`o${v.mallId}`] ?? "");
          const need = n >= 1 ? corporateCost(n, v.unitPrice).total : 0;
          return (
            <div key={`o${v.mallId}`} class="st-stake">
              <span class="grow">
                <b>{v.mallName}</b> {v.related && <span class="st-tag">關聯人</span>}
                <small>
                  每口 {moneyShort(v.unitPrice)}・開放 {v.offered.toLocaleString()} 口・單人上限 {v.holderCap.toLocaleString()} 口・租金率 {pct(v.yield)}／遊戲日（每口約 {moneyShort(v.rentPerUnit)}）
                </small>
              </span>
              {!v.related && (
                <div class="row" style={{ gap: "6px", flexWrap: "wrap", marginTop: "4px" }}>
                  <input type="number" min={1} max={v.offered} step={1} placeholder="認購口數" style={{ width: "120px" }} value={qty[`o${v.mallId}`] ?? ""} onInput={(e) => setQty({ ...qty, [`o${v.mallId}`]: (e.target as HTMLInputElement).value })} />
                  <span class="small dim">{need > 0 ? `付款 ${moneyShort(need)}（含手續費）` : ""}</span>
                  <Btn small disabled={busy || n < 1} onClick={() => confirmThen("認購這些口數？\n款項立刻支付。", () => run(() => api.reitBuy(v.mallId, n), "已認購"))}>
                    認購
                  </Btn>
                </div>
              )}
            </div>
          );
        })}
        {[...data.offers, ...data.mine].flatMap(asksOf).length > 0 && <h5>二級市場掛賣</h5>}
        {[...new Map([...data.offers, ...data.mine].map((v) => [v.mallId, v])).values()].flatMap((v) =>
          asksOf(v).map((a) => (
            <div key={`k${a.id}`} class="st-stake">
              <div class="row" style={{ gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
                <span class="grow">
                  <b>{a.mallName}</b> 賣家 {a.sellerName}
                  <small>
                    {a.units.toLocaleString()} 口 @ {a.price.toLocaleString()}（面額 {REIT.unitPrice.toLocaleString()}）
                  </small>
                </span>
                <input type="number" min={1} max={a.units} step={1} placeholder="買幾口" style={{ width: "90px" }} value={qty[`k${a.id}`] ?? ""} onInput={(e) => setQty({ ...qty, [`k${a.id}`]: (e.target as HTMLInputElement).value })} />
                <Btn small disabled={busy || whole(qty[`k${a.id}`] ?? "") < 1} onClick={() => confirmThen("買進這些口數？\n款項立刻支付。", () => run(() => api.reitAskBuy(a.id, whole(qty[`k${a.id}`] ?? "")), "已買進"))}>
                  買進
                </Btn>
              </div>
            </div>
          )),
        )}
      </div>
    </div>
  );
}

/** 發行方（管事的人）：定租金率、開放認購、收回未售出、全部贖回 */
export function ReitIssuerBlock(props: { mallId: number }) {
  const [v, setV] = useState<ReitView | null>(null);
  const [units, setUnits] = useState("");
  const [y, setY] = useState("");
  const load = async () => {
    try {
      setV((await api.reitOf(props.mallId)).reit);
    } catch {
      setV(null);
    }
  };
  const { busy, run } = useAction(load);
  useEffect(() => {
    void load();
  }, [props.mallId]);
  if (!v) return null;
  const n = whole(units);
  const locked = v.units + v.offered > 0;
  const rate = y === "" ? undefined : Number(y) / 100;
  return (
    <div class="st-sec">
      <h4>售後租回（REIT）</h4>
      <p class="st-hint">
        把店面的一部分賣給投資人換現金（最多店面帳面價值的 {Math.round(REIT.maxShareOfAssets * 100)}%），之後每遊戲日付租金；租金率要在公平區間 {pct(REIT.yieldMin)}–{pct(REIT.yieldMax)}，第一次開放時定、之後不能改。租約 {REIT.termDays} 遊戲日，到期自動原價贖回（現金不夠就逾期，租金 ×{REIT.holdoverMult}）。欠租會加每日 {Math.round(REIT.lateRate * 100)}% 違約金，連續欠租超過 {REIT.defaultDays} 天就違約。
      </p>
      <small>
        已售出 {v.units.toLocaleString()} 口・開放中 {v.offered.toLocaleString()} 口・每日租金 {moneyShort(v.dailyRent)}・租金率 {pct(v.yield)}・還能再開放 {(v.maxOffer ?? 0).toLocaleString()} 口 {leaseText(v) && `・${leaseText(v)}`}
        {v.arrears > 0 && `・欠租 ${moneyShort(v.arrears)}`}
        {v.inDefault && "・⚠ 租金違約中"}
      </small>
      <div class="row" style={{ gap: "6px", flexWrap: "wrap", marginTop: "4px" }}>
        <input type="number" min={1} step={1} placeholder="開放口數" style={{ width: "110px" }} value={units} onInput={(e) => setUnits((e.target as HTMLInputElement).value)} />
        {!locked && <input type="number" min={REIT.yieldMin * 100} max={REIT.yieldMax * 100} step={0.01} placeholder={`租金率 %（${pct(REIT.dailyYield).replace("%", "")}）`} style={{ width: "130px" }} value={y} onInput={(e) => setY((e.target as HTMLInputElement).value)} />}
        <Btn small disabled={busy || n < 1} onClick={() => run(() => api.reitOffer(props.mallId, n, locked ? undefined : rate), "已開放認購")}>
          開放認購
        </Btn>
        {v.offered > 0 && (
          <Btn small kind="ghost" disabled={busy} onClick={() => run(() => api.reitCancel(props.mallId), "已收回未售出的口數")}>
            收回
          </Btn>
        )}
        {v.units > 0 && (
          <Btn small kind="ghost" disabled={busy} onClick={() => confirmThen("全部贖回？\n現金立刻付給持有人，不能取消。", () => run(() => api.reitRedeem(props.mallId), "已全部贖回"), { danger: true })}>
            全部贖回
          </Btn>
        )}
      </div>
    </div>
  );
}
