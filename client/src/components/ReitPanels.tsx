// 商場 REIT（售後租回）的畫面：投資人認購／看持有、發行方（管事的人）開放認購、收回、贖回。規則見 shared/src/game/reit.ts。
import { REIT, corporateCost, type ReitView } from "@coidle/shared";
import { useEffect, useState } from "preact/hooks";
import { api } from "../api";
import { Btn } from "./ui";
import { moneyShort } from "../format";
import { useAction } from "./finance/useAction";

const whole = (v: string) => Math.floor(Number(v));

/** 投資人：開放認購中的 REIT 與我持有的口數 */
export function ReitMarketSection(props: { reload?: () => Promise<unknown> }) {
  const [data, setData] = useState<{ offers: ReitView[]; mine: ReitView[] } | null>(null);
  const [qty, setQty] = useState<Record<number, string>>({});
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
  return (
    <div class="st-sec">
      <h4>商場 REIT（售後租回）</h4>
      <p class="st-hint">商場把一部分店面賣給投資人，之後每個遊戲日付租金給持有人（扣 20% 所得稅）；認購手續費 0.5%。單一投資人最多持有發行口數的 40%，自家商場成員不能認購。</p>
      <div class="st-list">
        {data.mine.map((v) => (
          <div key={`m${v.mallId}`} class="st-stake">
            <span class="grow">
              <b>{v.mallName}</b> <span class="st-tag">持有 {v.mine?.units.toLocaleString()} 口</span>
              <small>每口每遊戲日租金約 {moneyShort(v.rentPerUnit)}（稅前）・商場累計已付租金 {moneyShort(v.paidTotal)}</small>
            </span>
          </div>
        ))}
        {data.offers.map((v) => {
          const n = whole(qty[v.mallId] ?? "");
          const need = n >= 1 ? corporateCost(n, v.unitPrice).total : 0;
          return (
            <div key={`o${v.mallId}`} class="st-stake">
              <span class="grow">
                <b>{v.mallName}</b>
                <small>
                  每口 {moneyShort(v.unitPrice)}・開放 {v.offered.toLocaleString()} 口・單人上限 {v.holderCap.toLocaleString()} 口・每口每日租金約 {moneyShort(v.rentPerUnit)}
                </small>
              </span>
              <div class="row" style={{ gap: "6px", flexWrap: "wrap", marginTop: "4px" }}>
                <input type="number" min={1} max={v.offered} step={1} placeholder="認購口數" style={{ width: "120px" }} value={qty[v.mallId] ?? ""} onInput={(e) => setQty({ ...qty, [v.mallId]: (e.target as HTMLInputElement).value })} />
                <span class="small dim">{need > 0 ? `付款 ${moneyShort(need)}（含手續費）` : ""}</span>
                <Btn small disabled={busy || n < 1} onClick={() => run(() => api.reitBuy(v.mallId, n), "已認購")}>
                  認購
                </Btn>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** 發行方（管事的人）：開放認購、收回未售出、全部贖回 */
export function ReitIssuerBlock(props: { mallId: number }) {
  const [v, setV] = useState<ReitView | null>(null);
  const [units, setUnits] = useState("");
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
  return (
    <div class="st-sec">
      <h4>售後租回（REIT）</h4>
      <p class="st-hint">
        把店面的一部分賣給投資人換現金（最多店面帳面價值的 {Math.round(REIT.maxShareOfAssets * 100)}%），之後每遊戲日付租金（每口約 {moneyShort(v.rentPerUnit)}）。要買回就全部贖回，原價付現。
      </p>
      <small>
        已售出 {v.units.toLocaleString()} 口・開放中 {v.offered.toLocaleString()} 口・每日租金 {moneyShort(v.dailyRent)}・還能再開放 {(v.maxOffer ?? 0).toLocaleString()} 口
      </small>
      <div class="row" style={{ gap: "6px", flexWrap: "wrap", marginTop: "4px" }}>
        <input type="number" min={1} step={1} placeholder="開放口數" style={{ width: "120px" }} value={units} onInput={(e) => setUnits((e.target as HTMLInputElement).value)} />
        <Btn small disabled={busy || n < 1} onClick={() => run(() => api.reitOffer(props.mallId, n), "已開放認購")}>
          開放認購
        </Btn>
        {v.offered > 0 && (
          <Btn small kind="ghost" disabled={busy} onClick={() => run(() => api.reitCancel(props.mallId), "已收回未售出的口數")}>
            收回
          </Btn>
        )}
        {v.units > 0 && (
          <Btn small kind="ghost" disabled={busy} onClick={() => run(() => api.reitRedeem(props.mallId), "已全部贖回")}>
            全部贖回
          </Btn>
        )}
      </div>
    </div>
  );
}
