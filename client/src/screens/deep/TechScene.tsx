// 科技・電商支付（tech）的專屬畫面：街景動態場景＋電商與支付報表＋設施＋方案（點數、配送費、促銷、資安、開拓團隊）＋與商場的連動。
// 規則見 shared/src/game/deep/techRules.ts；設計見 docs/venture-tech.md。
import { isPlaceAsset } from "@coidle/shared";
import { BranchOpener } from "../ops/OpsBoard";
import { CARD_TRANSIT, SPECS, TECH, siteOf, techNews, buysOf, chipCycle, dayOfTick, dayWeather, ecSeason, fcOf, hubCapOf, hubsOf, lockerTrafficOf, lockersOf, procureDiscount, rdCostMult, rdDiscount, techOf, timeInfo, towersOf, userCapOf, wifiCoverOf, wifiOf, wifiTrafficOf, ventureFx, type TechAssetId } from "@coidle/shared";
import { Btn, Card, Chip } from "../../components/ui";
import { money } from "../../format";
import { run } from "../../store";
import type { DeepSceneProps } from "./index";
import { TechStageView } from "./TechStageView";
import { snapshotOf } from "./TechStage.sim";
import { VTab } from "../../components/VTabs";

const ASSET_IDS: TechAssetId[] = ["fc", "locker", "hub", "tower", "wifi", "buy"];
const pct = (x: number) => `${Math.round(x * 100)}%`;

export function TechScene({ s, v, vkey }: DeepSceneProps) {
  const today = dayOfTick(s.tick);
  const clock = timeInfo(s.tick);
  const wx = dayWeather(today);
  const input = snapshotOf(v, { day: today, minute: clock.hour * 60 + clock.minute, weather: wx.kind }, !!v.event);
  const d = techOf(v);
  const spec = SPECS.tech!;
  const act = (action: string, args: Record<string, unknown>, ok: string) => run({ type: "ventureAct", kind: vkey, action, args }, ok);
  const fc = fcOf(v);
  const lockers = lockersOf(v);
  const hubs = hubsOf(v);
  const towers = towersOf(v);
  const wifi = wifiOf(v);
  const buys = buysOf(v);
  const counts: Record<TechAssetId, number> = { fc, locker: lockers, hub: hubs, tower: towers, wifi, buy: buys };
  const m = v.last?.m ?? {};
  const rep = Math.round(d.rep ?? 50);
  const users = Math.round(d.users ?? 0);
  const link = d.link ?? 0;
  const season = ecSeason(today);
  const tiers = (cur: number, setter: string, labels: string[], okText: string) => (
    <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
      {labels.map((label, n) => (
        <Btn key={n} small kind={cur === n ? "primary" : "ghost"} onClick={() => act(setter, { tier: n }, okText)}>
          {label}
        </Btn>
      ))}
    </div>
  );
  const facility = (only: (typeof ASSET_IDS)[number][]) => (
      <Card title="🏭 設施">
        <div class="stack">
          {ASSET_IDS.filter((x) => only.includes(x)).map((id) => {
            const a = spec.assets.find((x) => x.id === id)!;
            const max = a.max(s.level);
            const n = counts[id];
            return (
              <div key={id} class="stack" style={{ borderTop: "1px solid var(--line, #2a3350)", paddingTop: 6 }}>
                <div class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                  <span class="small">
                    <b>
                      {a.icon} {a.name}　{n}／{max} {a.unit}
                    </b>
                    　<span class="dim">{a.hint}</span>
                  </span>
                  <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
                    {isPlaceAsset(id) ? (
                      <BranchOpener v={v} asset={id} name={a.name} cost={a.cost} disabled={n >= max ? `最多 ${max} ${a.unit}` : null} onOpen={(station) => act("build", { asset: id, n: 1, station }, `已新增${a.name}`)} />
                    ) : (
                    <Btn small kind="primary" disabled={n >= max} onClick={() => act("build", { asset: id, n: 1 }, `已新增${a.name}`)}>
                      {n >= max ? `最多 ${max} ${a.unit}` : `新增 ${money(a.cost)}`}
                    </Btn>
                    )}
                    <Btn small kind="ghost" disabled={n <= 0} onClick={() => act("sell", { asset: id }, `已收掉一${a.unit}${a.name}`)}>
                      收掉（退 {Math.round(a.refund * 100)}%）
                    </Btn>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </Card>
  );
  return (
    <>
      <VTab id="map">
      <Card title="📱 電商與支付街景" right={<Chip tone={rep >= 60 ? "green" : rep >= 40 ? "amber" : "red"}>{`口碑 ${rep}`}</Chip>}>
        <div class="stack">
          <TechStageView input={input} />
          <p class="small">📰 {techNews(today, { buys, coastal: !!siteOf(s.site)?.coastal }).text}</p>
          <p class="small dim">
            藍色的物流中心有三個卷門，包裹在輸送帶上排隊、貨車一輛輛開出去，塞住時門口堆包裹、紅燈閃；橘色櫃子是商場旁的取貨櫃站，亮的格子越多代表店內取貨比例越高；支付營運中心的玻璃帷幕後有掃碼光束，橘色小圓點是金流飛進大樓，加盟店越多越密。行人低頭滑手機，頭上冒星星＝點數還元開著。右上是最近 14 天的出貨單數（藍）與支付額（橘）。
          </p>
        </div>
      </Card>
      </VTab>
      <VTab id="sum">
      <Card title="📊 營運報表" right={<Chip tone="dim">{`今天旺季係數 ×${season.toFixed(2)}`}</Chip>}>
        <div class="stack">
          <div class="kv-grid">
            <div>
              <small class="dim">會員</small>
              <b>
                {users.toLocaleString()}／{userCapOf(fc).toLocaleString()}
              </b>
            </div>
            <div>
              <small class="dim">昨日出貨</small>
              <b>
                {Math.round(m.orders ?? 0).toLocaleString()}／{(fc * TECH.fcCap).toLocaleString()} 單
              </b>
            </div>
            <div>
              <small class="dim">出不去的訂單</small>
              <b style={{ color: (m.late ?? 0) > 0.03 ? "#e07a5f" : undefined }}>{pct(m.late ?? 0)}</b>
            </div>
            <div>
              <small class="dim">店內取貨</small>
              <b>{pct(m.pickup ?? 0)}</b>
            </div>
            <div>
              <small class="dim">加盟店（含商場 {link} 間）</small>
              <b>
                {Math.round(m.merchants ?? 0)}／{hubCapOf(hubs) + link}
              </b>
            </div>
            <div>
              <small class="dim">昨日支付額</small>
              <b>{money(m.payVol ?? 0)}</b>
            </div>
            <div>
              <small class="dim">被盜刷損失</small>
              <b>{money(m.fraudYen ?? 0)}</b>
            </div>
            <div>
              <small class="dim">未兌換點數（負債）</small>
              <b>{money(m.ptsLiab ?? 0)}</b>
            </div>
          </div>
          <p class="small dim">
            訂單＝會員 × 下單機率 × 旺季 × 價格／配送費／點數影響；上限是物流中心的出貨量，超過的訂單出不去，晚到會傷口碑、讓會員更快流失。電商抽成 {pct(TECH.take)}、支付手續費 {pct(TECH.payTake)}（付外部網路 {(TECH.payIc * 100).toFixed(1)}%）；點數餘額是欠客人的負債，沒兌換前不能當收入。
          </p>
        </div>
      </Card>
      </VTab>
      <VTab id="fc">{facility(["fc"])}</VTab>
      <VTab id="locker">{facility(["locker"])}</VTab>
      <VTab id="pay">{facility(["hub"])}</VTab>
      <VTab id="data">{facility(["tower", "wifi"])}</VTab>
      <VTab id="boss">{facility(["buy"])}</VTab>
      <VTab id="ops">
      <Card title="🎛️ 方案" right={<Chip tone="dim">每天都能調</Chip>}>
        <div class="stack">
          <div class="stack">
            <b class="small">⭐ 點數還元（占電商成交額；負債、有失效率）</b>
            {tiers(d.points ?? 0, "setPoints", ["不發", ...[1, 2, 3].map((n) => `${n} 級 ${(TECH.pointRate[n]! * 100).toFixed(1)}%`)], "已調整點數方案")}
          </div>
          <div class="stack">
            <b class="small">🔗 與私鐵交通卡互通（需要支付營運中心）</b>
            <div class="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <Btn small kind={d.interop === 1 ? "primary" : "ghost"} onClick={() => void run({ type: "ventureAct", kind: vkey, action: "setInterop", args: { on: d.interop !== 1 } }, d.interop === 1 ? "已停止互通" : "已開啟互通")}>
                互通：{d.interop === 1 ? "開" : "關"}
              </Btn>
              <span class="small dim">私鐵那邊也要開才成立；乘客用交通卡搭車，支付額最多多 {Math.round(CARD_TRANSIT.interop.pay * 100)}%（乘持卡比例）。</span>
            </div>
          </div>
          <div class="stack">
            <b class="small">🚚 配送費</b>
            {tiers(d.ship ?? 1, "setShip", ["客人自付（訂單 ×0.9）", "滿額免運（標準）", "全面免運（訂單 ×1.1、每單貼 ¥170）"], "已調整配送費方案")}
          </div>
          <div class="stack">
            <b class="small">🎟️ 促銷（折價券換新會員）</b>
            {tiers(d.promo ?? 0, "setPromo", ["不促銷", "小檔期（新會員 ×1.5）", "大檔期（新會員 ×2.1、每單折 ¥130）"], "已調整促銷方案")}
          </div>
          <div class="stack">
            <b class="small">🛡️ 資安（降低被盜刷；2 級不再發生個資外洩）</b>
            {tiers(d.sec ?? 0, "setSec", ["基本", `加強：${money(TECH.secDay[1]!)}／日，盜刷 ×${TECH.secFraud[1]}`, `嚴格：${money(TECH.secDay[2]!)}／日，盜刷 ×${TECH.secFraud[2]}`], "已調整資安等級")}
          </div>
          <div class="stack">
            <b class="small">🤝 加盟店開拓團隊（每座營運中心每天談下新店）</b>
            {tiers(d.push ?? 1, "setPush", ["不開拓", `標準：${money(TECH.pushDay[1]!)}／日`, `密集：${money(TECH.pushDay[2]!)}／日`], "已調整開拓團隊")}
          </div>
        </div>
      </Card>
      </VTab>
      <VTab id="data">
      <Card title="📡 通信與大數據" right={<Chip tone="dim">{`訂閱戶 ${Math.round(d.subs ?? 0).toLocaleString()}／${(towers * TECH.subPerTower).toLocaleString()}`}</Chip>}>
        <div class="stack">
          <div class="kv-grid">
            <div>
              <small class="dim">被館內網路涵蓋的店</small>
              <b>
                {wifiCoverOf(wifi, link)}／{link} 間
              </b>
            </div>
            <div>
              <small class="dim">每戶每日</small>
              <b>{money(TECH.arpu)}（付出 {pct(TECH.carrierShare)}）</b>
            </div>
          </div>
          <div class="stack">
            <b class="small">📊 大數據客流分析（只量測已發生的客流，有誤差；要有館內網路）</b>
            {tiers(wifi > 0 ? (d.ana ?? 0) : 0, "setAna", ["關閉", `基本：${money(TECH.anaDay[1]!)}／日，誤差 ±${TECH.anaErr[1]! * 100}%`, `進階：${money(TECH.anaDay[2]!)}／日，誤差 ±${TECH.anaErr[2]! * 100}%`], "已調整分析等級")}
            {wifi > 0 && (d.ana ?? 0) > 0 ? (
              <p class="small dim">
                最近量測（來客組數，±{(TECH.anaErr[d.ana ?? 0]! * 100).toFixed(0)}%）：{(d.anaHist ?? []).map((x) => x.seen.toLocaleString()).join("、") || "還沒有資料（隔天結算後出現）"}。這是過去的客流，不是預測；分析費用向被涵蓋的店收報告費，進階版另讓館內網路的站前客流 ×{TECH.anaTrafficMult[2]}。
              </p>
            ) : null}
          </div>
        </div>
      </Card>
      </VTab>
      <VTab id="boss">
      <Card title="🧩 採購折扣（半導體・機器人）" right={<Chip tone="dim">{`${buys} 座採購中心`}</Chip>}>
        <div class="stack">
          {(() => {
            const saving = 1 - ventureFx(s).purchaseMult;
            const eff = rdDiscount(buys, saving);
            const cyc = chipCycle(today);
            return (
              <>
              <p class="small dim">半導體景氣：{cyc > 0.5 ? "過熱" : cyc > 0.15 ? "景氣好" : cyc > -0.15 ? "持平" : cyc > -0.5 ? "偏冷" : "寒冬"}（{cyc >= 0 ? "+" : ""}{Math.round(cyc * 100)}）——和股市東海セミコン、黒潮ロボティクス的景氣訊號是同一條；元件貿易收入 ×{(1 + TECH.chipSwing * cyc).toFixed(2)}，景氣熱時也容易缺貨。</p>
              <p class="small dim">
                商場「工坊」的科技研發費現在打 {((1 - rdCostMult(s)) * 100).toFixed(1)}% 折（採購中心帳面 {(procureDiscount(buys) * 100).toFixed(1)}%、實際 {(eff * 100).toFixed(1)}%）。折扣遞減、上限 {Math.round(TECH.buyCap * 100)}%，並和物流採購折扣（目前 {(saving * 100).toFixed(1)}%）共用這個上限，只給自己集團的商場。研發費是一次性的支出，不要為了折扣而多蓋。
              </p>
              </>
            );
          })()}
        </div>
      </Card>
      </VTab>
      <VTab id="sum">
      <Card title="🏬 與商場的連動" right={<Chip tone="dim">{`商場 ${link} 間店・取貨櫃站 ${lockers} 座`}</Chip>}>
        <div class="stack">
          <p class="small dim">
            ① 取貨櫃站：設在商場裡，取貨的人順便逛商場，站前客流 +{(lockerTrafficOf(lockers) * 100).toFixed(1)}%（每座 +{TECH.lockerTraffic * 100}%、最多 +{TECH.lockerTrafficCap * 100}%）；商場沒有店時，櫃站只剩一半能量。
            ② 會員：商場每有一間店，每天多 {TECH.newLink} 位電商新會員（現在 +{link * TECH.newLink}／天）。
            ③ 支付：商場自己的店算免費加盟（現在 {link} 間），不用開拓團隊就有基本支付額。
            ④ 取貨比例越高配送越便宜（宅配每單 ¥{TECH.shipCost}、取貨 ¥{TECH.pickCost}）。
          </p>
          <p class="small dim">⑤ 館內網路：站前客流 +{(wifiTrafficOf(wifi, wifi > 0 ? (d.ana ?? 0) : 0) * 100).toFixed(1)}%（每個 +{(TECH.wifiTraffic * 100).toFixed(1)}%、最多 +{(TECH.wifiTrafficCap * 100).toFixed(1)}%，進階分析更好；和取貨櫃站合併後仍夾在 +4%）。⑥ 採購中心：商場工坊的研發費折扣（見上）。點數互通已開放：和私鐵的交通卡互通，開關在「方案」卡。</p>
        </div>
      </Card>
      </VTab>
    </>
  );
}
