// 金融業（finance）的專屬畫面：銀行街景動態場景＋營運報表＋鎖定準備金（追加）＋之後各期要接的子事業預告。
// 規則見 shared/src/game/deep/financeRules.ts；設計見 docs/venture-finance.md。分行與手續費倍率在下方的共用面板調整。
import { useState } from "preact/hooks";
import { FIN, dayOfTick, dayWeather, finSeason, reserveOf, timeInfo } from "@coidle/shared";
import { Btn, Card, Chip } from "../../components/ui";
import { money } from "../../format";
import { run } from "../../store";
import type { DeepSceneProps } from "./index";
import { FinanceStageView } from "./FinanceStageView";
import { snapshotOf } from "./FinanceStage.sim";

const pct = (x: number) => `${Math.round(x * 100)}%`;

export function FinanceScene({ s, v, vkey }: DeepSceneProps) {
  const [amt, setAmt] = useState("");
  const today = dayOfTick(s.tick);
  const clock = timeInfo(s.tick);
  const wx = dayWeather(today);
  const input = snapshotOf(v, { day: today, minute: clock.hour * 60 + clock.minute, weather: wx.kind }, !!v.event);
  const reserve = reserveOf(v);
  const free = Math.max(0, (v.cash ?? 0) - reserve);
  const m = v.last?.m ?? {};
  const n = Math.floor(Number(amt));
  const ok = Number.isInteger(n) && n >= 1 && n <= free;
  const topUp = () => run({ type: "ventureAct", kind: vkey, action: "topUpReserve", args: { amount: n } }, "準備金已追加").then(() => setAmt(""));
  const ratio = FIN.reserveBase > 0 ? reserve / FIN.reserveBase : 0;
  return (
    <>
      <Card title="🏦 銀行街景" right={<Chip tone={ratio >= 1 ? "green" : "red"}>{`準備金 ${ratio.toFixed(2)}×`}</Chip>}>
        <div class="stack">
          <FinanceStageView input={input} />
          <p class="small dim">
            左邊是總行與金庫：金庫裡的金條堆＝鎖定的準備金（低於開辦時的水準會閃紅燈）；右邊沿街是分行，窗口亮燈＝辦理中、門口排隊的人＝需求超過窗口；硬幣從分行滾到總行、再升進金庫。右上是最近 14 天的辦理件數（藍）與營收（橘）。
          </p>
        </div>
      </Card>
      <Card title="📊 營運報表" right={<Chip tone="dim">{`季節 ×${finSeason(today).toFixed(2)}`}</Chip>}>
        <div class="kv-grid">
          <div>
            <small class="dim">昨日辦理</small>
            <b>{Number(m.cases ?? 0).toFixed(1)} 件</b>
          </div>
          <div>
            <small class="dim">業務需求</small>
            <b>{Number(m.demand ?? 0).toFixed(1)} 件</b>
          </div>
          <div>
            <small class="dim">分行利用率</small>
            <b>{pct(Number(m.util ?? 0))}</b>
          </div>
          <div>
            <small class="dim">累計手續費</small>
            <b>{money(((v.deep as { finance?: { fees?: number } } | undefined)?.finance?.fees) ?? 0)}</b>
          </div>
        </div>
      </Card>
      <Card title="🔒 鎖定準備金" right={<Chip tone="amber">{money(reserve)}</Chip>}>
        <div class="stack">
          <p class="small dim">
            準備金包含在事業現金裡，但被鎖住：不能撥回集團庫、也不能拿去付款；撤退事業時才會和其他資產一起結清。開辦時鎖了 {money(FIN.reserveBase)}。之後信用卡點數、保險承保都要由準備金撐腰（準備金不足即停止新單）。可動用的現金 {money(free)}。
          </p>
          <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
            <input type="number" min={1} step={1} placeholder="追加金額" value={amt} style={{ width: 150 }} onInput={(e) => setAmt((e.target as HTMLInputElement).value)} />
            <Btn small kind="primary" disabled={!ok} onClick={() => void topUp()}>
              追加準備金
            </Btn>
            <Btn small kind="ghost" disabled={free < 1} onClick={() => setAmt(String(Math.floor(free)))}>
              全部可動用的
            </Btn>
          </div>
        </div>
      </Card>
      <Card title="🗺️ 接下來會長出來的業務">
        <ul class="small dim" style={{ margin: 0, paddingLeft: 18 }}>
          <li>8.1a 集團點數／信用卡：發卡帶來客單價與回頭率，未兌換點數是負債、要鎖準備金。</li>
          <li>8.1b 保險：承保其他玩家商場，賠不起時系統再保險先墊付、保險公司進重整。</li>
          <li>8.1c 證券手續費：行情熱絡時有手續費收入。</li>
          <li>8.2 玩家放款：最後做，8 條約束全部實作後才上線。</li>
        </ul>
      </Card>
    </>
  );
}
