// 金融業（finance）的專屬畫面：銀行街景動態場景＋營運報表＋鎖定準備金（追加）＋之後各期要接的子事業預告。
// 規則見 shared/src/game/deep/financeRules.ts；設計見 docs/venture-finance.md。分行與手續費倍率在下方的共用面板調整。
import { useEffect, useState } from "preact/hooks";
import { CARD, CARD_TIER_NAMES, CARD_TRANSIT, FIN, INS, LEND, cardCapacity, cardView, dayOfTick, dayWeather, exposureLimit, exposureOf, finSeason, insView, lendLimit, lendOutstanding, lendView, liabLimit, lossRatio, reserveOf, timeInfo, type LendRec, type PolicyView } from "@coidle/shared";
import { api } from "../../api";
import { Btn, Card, Chip } from "../../components/ui";
import { money } from "../../format";
import { mallId, run } from "../../store";
import type { DeepSceneProps } from "./index";
import { FinanceStageView } from "./FinanceStageView";
import { snapshotOf } from "./FinanceStage.sim";
import { VTab } from "../../components/VTabs";

const pct = (x: number) => `${Math.round(x * 100)}%`;

export function FinanceScene({ s, v, vkey, spec }: DeepSceneProps) {
  const [amt, setAmt] = useState("");
  const today = dayOfTick(s.tick);
  const clock = timeInfo(s.tick);
  const wx = dayWeather(today);
  const input = snapshotOf(v, { day: today, minute: clock.hour * 60 + clock.minute, weather: wx.kind }, !!v.event);
  const reserve = reserveOf(v);
  const free = Math.max(0, (v.cash ?? 0) - reserve);
  const m = v.last?.m ?? {};
  const card = cardView(v);
  const ins = insView(v);
  const [insMax, setInsMax] = useState("");
  const [policies, setPolicies] = useState<PolicyView[]>([]);
  const lend = lendView(v);
  const [lendPer, setLendPer] = useState("");
  const [lendTot, setLendTot] = useState("");
  const loans: LendRec[] = Object.values(lend.loans);
  const mid = mallId.value;
  const polKey = `${Object.keys(ins.policies).length}|${Math.floor(s.tick / 288)}`;
  useEffect(() => {
    if (mid === null) return;
    let alive = true;
    api
      .insurers(mid)
      .then((r) => alive && setPolicies(r.mine))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [mid, polKey]);
  const centers = v.assets.center ?? 0;
  const n = Math.floor(Number(amt));
  const ok = Number.isInteger(n) && n >= 1 && n <= free;
  const topUp = () => run({ type: "ventureAct", kind: vkey, action: "topUpReserve", args: { amount: n } }, "準備金已追加").then(() => setAmt(""));
  const ratio = FIN.reserveBase > 0 ? reserve / FIN.reserveBase : 0;
  const lowReserve = reserve < FIN.reserveBase;
  const reserveNote = lowReserve ? `準備金 ${money(reserve)} 低於開辦水準 ${money(FIN.reserveBase)}，要先到「準備金」頁追加` : null;
  return (
    <>
      <VTab id="map">
      <Card title="🏦 銀行街景" right={<Chip tone={ratio >= 1 ? "green" : "red"}>{`準備金 ${ratio.toFixed(2)}×`}</Chip>}>
        <div class="stack">
          <FinanceStageView input={input} />
          <p class="small dim">
            左邊是總行與金庫：金庫裡的金條堆＝鎖定的準備金（低於開辦時的水準會閃紅燈）；右邊沿街是分行，窗口亮燈＝辦理中、門口排隊的人＝需求超過窗口；硬幣從分行滾到總行、再升進金庫。總行屋頂的藍色小機房＝發卡中心，天上飄的信用卡＝卡友（越多越多張，停發點數時變灰），金庫旁的細長水位條＝未兌換點數占準備金上限（變紅閃爍＝停發）；左上一排行情看板＝證券營業所（每間一塊，紅綠 K 棒越多越高＝行情越熱，休市日整塊變暗）；路上滑動的信封＝放款（金色放出、青色還款），金庫旁的青色水位條＝放款額度用量。右上是最近 14 天的辦理件數（藍）與營收（橘）。
          </p>
        </div>
      </Card>
      </VTab>
      <VTab id="sum">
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
      </VTab>
      <VTab id="card">
      <Card title="💳 集團點數卡" right={<Chip tone={card.capped ? "red" : card.tier > 0 ? "green" : "dim"}>{card.capped ? "停發中（準備金不足）" : CARD_TIER_NAMES[card.tier]}</Chip>}>
        <div class="stack">
          <div class="kv-grid">
            <div>
              <small class="dim">卡友</small>
              <b>{Math.round(card.holders).toLocaleString()} 人</b>
              <small class="dim"> ／上限 {cardCapacity(centers).toLocaleString()}</small>
            </div>
            <div>
              <small class="dim">昨日刷卡額</small>
              <b>{money(Number(m.spend ?? 0))}</b>
            </div>
            <div>
              <small class="dim">未兌換點數（負債）</small>
              <b>{money(card.liab)}</b>
              <small class="dim"> ／準備金撐得住 {money(liabLimit(reserve))}</small>
            </div>
            <div>
              <small class="dim">累計發行／兌換／失效</small>
              <b>{money(card.issued)}</b>
              <small class="dim"> ／{money(card.redeemed)}／{money(card.expired)}</small>
            </div>
          </div>
          <p class="small dim">
            發卡中心每座撐 {CARD.holdersPerCenter.toLocaleString()} 位卡友（已蓋 {centers} 座，在下方「調整規模」增建）。店家刷卡付 {pct(CARD.interchange)} 手續費給你；你發的點數是負債，由鎖定準備金撐腰：負債超過準備金的 {pct(CARD.liabMult)} 就停發新點數，準備金低於開辦水準連新卡友都收不到。還元越高卡友越多、還會替商場帶來一點客流（最多 +{(CARD.trafficCap * 100).toFixed(1)}%），但最高檔會賠錢。
          </p>
          {(centers <= 0 || lowReserve) && (
            <p class="small">⚠️ 發卡需要：至少 1 座發卡中心（現在 {centers} 座）、鎖定準備金不低於 {money(FIN.reserveBase)}{lowReserve ? `（現在 ${money(reserve)}）` : ""}。</p>
          )}
          <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {([0, 1, 2, 3] as const).map((t) => (
              <Btn key={t} small kind={card.tier === t ? "primary" : "ghost"} disabled={card.tier === t || (t > 0 && (centers <= 0 || lowReserve))} onClick={() => void run({ type: "ventureAct", kind: vkey, action: "setCard", args: { tier: t } }, "還元方案已更新")}>
                {CARD_TIER_NAMES[t]}
              </Btn>
            ))}
          </div>
          <div class="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <Btn small kind={card.interop === 1 ? "primary" : "ghost"} onClick={() => void run({ type: "ventureAct", kind: vkey, action: "setInterop", args: { on: card.interop !== 1 } }, card.interop === 1 ? "已停止互通" : "已開啟互通")}>
              🔗 與私鐵交通卡互通：{card.interop === 1 ? "開" : "關"}
            </Btn>
            <span class="small dim">
              私鐵那邊也要開才成立。互通時卡友招募與刷卡額變多；當天兌換點數的 {pct(CARD_TRANSIT.interop.redeemShare)} 在私鐵折抵運賃，款項結算給私鐵（你的成本）。累計結算 {money(card.railPaidTotal ?? 0)}。
            </span>
          </div>
        </div>
      </Card>
      </VTab>
      <VTab id="ins">
      <Card title="🛡️ 保險公司" right={<Chip tone={ins.advance > 0 ? "red" : ins.open ? "green" : "dim"}>{ins.advance > 0 ? "重整中（暫停承保）" : ins.open ? "承保中" : "未開放"}</Chip>}>
        <div class="stack">
          <div class="kv-grid">
            <div>
              <small class="dim">保單</small>
              <b>{Object.keys(ins.policies).length}／{INS.maxPolicies} 張</b>
            </div>
            <div>
              <small class="dim">承保額度</small>
              <b>{money(exposureOf(ins))}</b>
              <small class="dim"> ／上限 {money(Math.min(ins.maxExposure, exposureLimit(reserve, card.liab)))}</small>
            </div>
            <div>
              <small class="dim">歷來保費／理賠</small>
              <b>{money(ins.premiums)}</b>
              <small class="dim"> ／{money(ins.claims)}（損失率 {pct(lossRatio(ins))}）</small>
            </div>
            <div>
              <small class="dim">系統墊付未還</small>
              <b>{money(ins.advance)}</b>
            </div>
          </div>
          <p class="small dim">
            承保其他玩家商場的「營業中斷險」。保費率、保額、負擔額全由系統公式決定（跟霞生命保険一樣），你只決定要不要承保、承保上限（各保單單次理賠上限加總）。承保額度不能超過「準備金 − 點數負債」；理賠只來自商場真的發生的意外停業，且被保人 7 天內領的有上限。賠不起的部分由系統再保險先墊付，你的保險公司進入重整、暫停新單，之後每天從現金與準備金扣回來還。不承保關係企業與同集團。
          </p>
          {!ins.open && reserveNote && <p class="small">⚠️ 開放承保需要：{reserveNote}。</p>}
          <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
            <input type="number" min={0} step={1} placeholder="承保上限（金額）" value={insMax} style={{ width: 170 }} onInput={(e) => setInsMax((e.target as HTMLInputElement).value)} />
            <Btn small kind="primary" disabled={insMax === "" || !Number.isFinite(Number(insMax)) || Number(insMax) < 0} onClick={() => void run({ type: "ventureAct", kind: vkey, action: "setIns", args: { maxExposure: Math.floor(Number(insMax)) } }, "承保上限已更新").then(() => setInsMax(""))}>
              設定承保上限
            </Btn>
            <Btn small kind={ins.open ? "ghost" : "primary"} disabled={!ins.open && lowReserve} onClick={() => void run({ type: "ventureAct", kind: vkey, action: "setIns", args: { open: !ins.open } }, ins.open ? "已停止接新單" : "已開放承保")}>
              {ins.open ? "停止接新單" : "開放承保"}
            </Btn>
          </div>
          {policies.length > 0 && (
            <div class="stack small">
              {policies.map((p) => (
                <div key={p.insured} class="row between">
                  <span>{p.insuredName}（{p.levelName}）</span>
                  <span class="dim">保費 {money(p.premiums)}／理賠 {money(p.claims)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>
      </VTab>
      <VTab id="lend">
      <Card title="🤝 放款業務" right={<Chip tone={lend.open ? "green" : "dim"}>{lend.open ? "放款中" : "未開放"}</Chip>}>
        <div class="stack">
          <div class="kv-grid">
            <div>
              <small class="dim">未收回本金</small>
              <b>{money(lendOutstanding(lend))}</b>
              <small class="dim"> ／上限 {money(lendLimit(lend, reserve))}</small>
            </div>
            <div>
              <small class="dim">借款筆數</small>
              <b>{loans.length}／{LEND.maxLoans} 筆</b>
            </div>
            <div>
              <small class="dim">歷來利息／壞帳</small>
              <b>{money(lend.interest)}</b>
              <small class="dim"> ／{money(lend.losses)}（違約 {lend.defaults} 筆）</small>
            </div>
            <div>
              <small class="dim">最低評等／單筆上限</small>
              <b>{lend.minGrade}</b>
              <small class="dim"> ／{money(Math.min(lend.maxPerLoan, LEND.perLoanCap))}</small>
            </div>
          </div>
          <p class="small dim">
            把可動用現金借給其他玩家商場（也有 NPC 商家來借）。利率與額度由借款方的評等用系統公式決定（日利 {(LEND.rateMin * 100).toFixed(2)}–{(LEND.rateMax * 100).toFixed(2)}%、固定 {LEND.termDays} 個遊戲日、不接受擔保品），你只決定開不開放、最低評等、單筆與總額上限。借款人違約你就虧本金（沒有系統補貼）；放款總額不能超過準備金。不借關係企業與同集團，同一對商場不能來回借貸。放款還沒收回時，金融業不能撤退。
          </p>
          {!lend.open && (reserveNote || ins.advance > 0) && <p class="small">⚠️ 開放放款需要：{reserveNote ?? "保險部門重整結束"}。</p>}
          <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {(["B", "C", "D"] as const).map((g) => (
              <Btn key={g} small kind={lend.minGrade === g ? "primary" : "ghost"} onClick={() => void run({ type: "ventureAct", kind: vkey, action: "setLend", args: { minGrade: g } }, `最低評等改為 ${g}`)}>
                最低 {g}
              </Btn>
            ))}
            <input type="number" min={0} step={1000000} placeholder="單筆上限" value={lendPer} style={{ width: 130 }} onInput={(e) => setLendPer((e.target as HTMLInputElement).value)} />
            <input type="number" min={0} step={1000000} placeholder="總額上限" value={lendTot} style={{ width: 130 }} onInput={(e) => setLendTot((e.target as HTMLInputElement).value)} />
            <Btn
              small
              kind="primary"
              disabled={(lendPer === "" && lendTot === "") || (lendPer !== "" && !(Number(lendPer) >= 0)) || (lendTot !== "" && !(Number(lendTot) >= 0))}
              onClick={() => void run({ type: "ventureAct", kind: vkey, action: "setLend", args: { ...(lendPer !== "" ? { maxPerLoan: Math.floor(Number(lendPer)) } : {}), ...(lendTot !== "" ? { maxTotal: Math.floor(Number(lendTot)) } : {}) } }, "放款上限已更新").then(() => (setLendPer(""), setLendTot("")))}
            >
              設定上限
            </Btn>
            <Btn small kind={lend.open ? "ghost" : "primary"} disabled={!lend.open && (lowReserve || ins.advance > 0)} onClick={() => void run({ type: "ventureAct", kind: vkey, action: "setLend", args: { open: !lend.open } }, lend.open ? "已停止放款" : "已開放放款")}>
              {lend.open ? "停止放款" : "開放放款"}
            </Btn>
          </div>
          {loans.length > 0 && (
            <div class="stack small">
              {loans.map((l) => (
                <div key={`${l.borrower}:${l.id}`} class="row between">
                  <span>{l.name}</span>
                  <span class="dim">
                    未還 {money(l.outstanding)}／{money(l.principal)}・日利 {(l.dailyRate * 100).toFixed(2)}%・已收利息 {money(l.interest)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>
      </VTab>
      <VTab id="broker">
      <Card title="📈 證券營業所" right={<Chip tone={input.brokers === 0 ? "dim" : input.heat <= 0 ? "dim" : input.heat >= 1.3 ? "green" : "amber"}>{input.brokers === 0 ? "還沒設營業所" : input.heat <= 0 ? "休市" : `行情熱度 ${input.heat.toFixed(2)}×`}</Chip>}>
        <div class="stack">
          <div class="kv-grid">
            <div>
              <small class="dim">營業所</small>
              <b>{input.brokers}／{spec.assets.find((a) => a.id === "broker")?.max(s.level) ?? 0} 間</b>
              <small class="dim"> ／每間每日最多 {FIN.brokerCap} 筆</small>
            </div>
            <div>
              <small class="dim">昨日委託</small>
              <b>{Number(m.orders ?? 0).toLocaleString()} 筆</b>
            </div>
            <div>
              <small class="dim">每筆手續費</small>
              <b>{money(FIN.brokerFee * (v.prices?.fee ?? 1))}</b>
            </div>
          </div>
          <p class="small dim">
            證券營業所替股市投資人處理委託，每筆收手續費。委託量跟著股市行情走：全市場 40 檔股票當天漲跌越大（熱度越高）委託越多，休市日（週末、假日）完全沒有委託，只付營業所的固定費。收費倍率跟分行共用，上面的「手續費倍率」調太高客人會跑掉。營業所在下方的資產面板新增。
          </p>
        </div>
      </Card>
      </VTab>
      <VTab id="reserve">
      <Card title="🔒 鎖定準備金" right={<Chip tone="amber">{money(reserve)}</Chip>}>
        <div class="stack">
          <p class="small dim">
            準備金包含在事業現金裡，但被鎖住：不能撥回集團庫、也不能拿去付款；撤退事業時才會和其他資產一起結清。開辦時鎖了 {money(FIN.reserveBase)}。信用卡點數（負債上限）與之後的保險承保都要由準備金撐腰（準備金不足即停止新單）。可動用的現金 {money(free)}。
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
      </VTab>
    </>
  );
}
