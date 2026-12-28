// 不動產開發（estate）的專屬畫面：街區動態場景＋地塊與工程面板。規則見 shared/src/game/estate.ts；設計見 docs/venture-estate.md。
import { ESTATE, PRESALE, RENEWAL, renewalPayout, renewalScale, estateOf, SITE, siteLandPrice, siteOf, buildCostOf, calendarDay, dayOfTick, dayWeather, estateRailBuildingsOf, estateRailLiftOf, holdingsValue, landIndex, lotCostOf, lotsMax, lotsOf, prefName, railStationsByPref, tieUpOf, timeInfo, type EstateBuilding, type EstateDistrict, type EstateLot, type GState, type PrefId, type PriceTier, type Approach } from "@coidle/shared";
import { useState } from "preact/hooks";
import { Btn, Card, Chip } from "../../components/ui";
import { money } from "../../format";
import { run } from "../../store";
import type { DeepSceneProps } from "./index";
import { EstateMap } from "./EstateMap";
import { EstateStageView } from "./EstateStageView";
import { snapshotOf } from "./EstateStage.sim";
import { VTab } from "../../components/VTabs";
import { OpsScene } from "../ops/OpsBoard";
import { drawRenewal } from "../ops/opsDraw";

const DISTRICTS = Object.keys(ESTATE.districts) as EstateDistrict[];
const KINDS = Object.keys(ESTATE.buildings) as EstateBuilding[];
const DISTRICT_NOTE: Record<EstateDistrict, string> = { front: "租金高、入居穩，地最貴", town: "住宅最穩，商辦偏冷", suburb: "地便宜，但商辦很難租出去" };

export function EstateScene({ s, v, vkey }: DeepSceneProps) {
  const today = dayOfTick(s.tick);
  const clock = timeInfo(s.tick);
  const wx = dayWeather(today);
  const input = snapshotOf(v, { day: today, minute: clock.hour * 60 + clock.minute, weather: wx.kind }, !!v.event);
  const act = (action: string, args: Record<string, unknown>, ok: string) => run({ type: "ventureAct", kind: vkey, action, args }, ok);
  const lots = lotsOf(v);
  const ventures = s.ventures as Record<string, GState | undefined> | undefined;
  const rail = railStationsByPref(ventures);
  const hv = holdingsValue(lots, today);
  const railLift = estateRailLiftOf(ventures);
  const railBuildings = estateRailBuildingsOf(ventures);
  const [pref, setPref] = useState<PrefId>(lots[lots.length - 1]?.pref ?? "osaka");
  const max = lotsMax(s.level);
  const m = v.last?.m ?? {};
  const queue = lots.filter((l) => l.build).length;
  const tie = tieUpOf(v);
  const idx = lots.length ? (v.last?.m.idx ?? landIndex(today)) : landIndex(today);
  const month = calendarDay(today).m;
  const state = (l: EstateLot): string => {
    if (l.build) return `${ESTATE.buildings[l.build.kind].name}施工中，剩 ${Math.max(0, l.build.due - today)} 天`;
    if (l.building) {
      const view = input.lots.find((x) => x.id === l.id);
      return `${ESTATE.buildings[l.building].name}　入居 ${Math.round((view?.occ ?? 0) * 100)}%${view?.leasing ? "（招租期）" : ""}`;
    }
    if (l.stock) return "住宅大樓（成屋待售）";
    return "空地";
  };
  return (
    <>
      <VTab id="map">
      <Card title="🏙️ 街區實景" right={<Chip tone={lots.length ? (idx >= 1 ? "green" : "dim") : "dim"}>{lots.length ? `持有地平均地價指數 ${idx.toFixed(2)}` : "尚未買地"}</Chip>}>
        <div class="stack">
          <EstateStageView input={input} />
          <p class="small dim">
            一排地塊依駅前、住宅街、郊外排開：空地圍著籬笆掛出售牌，施工中有鷹架與吊車，完工的大樓依入居率亮窗，新築掛招租旗；右上是地價 60 天走勢（金＝高於 1、紅＝低於 1）。
            {month === 3 || month === 4 ? "現在是搬家旺季，住宅最好租。" : month === 8 ? "盛夏商辦偏淡。" : ""}
          </p>
        </div>
      </Card>
      </VTab>
      <VTab id="geo">
      <Card title="🗾 地圖" right={<Chip tone="dim">{prefName(pref)}</Chip>}>
        <EstateMap day={today} minute={clock.hour * 60 + clock.minute} weather={wx.kind} lots={lots} ventures={ventures} rail={rail} pref={pref} onPref={setPref} />
      </Card>
      </VTab>
      <VTab id="lots">
      <Card title="💰 持有地市值" right={<Chip tone={hv.gain >= 0 ? "green" : "dim"}>{lots.length ? `以賣地價計 ${hv.gain >= 0 ? "+" : "−"}${money(Math.abs(hv.gain))}` : "尚無持有地"}</Chip>}>
        <div class="stack">
          <div class="kv-grid">
            <div>
              <small class="dim">土地（賣地可得）</small>
              <b>{money(hv.land)}</b>
            </div>
            <div>
              <small class="dim">建物（造價扣折舊）</small>
              <b>{money(hv.building)}</b>
            </div>
            <div>
              <small class="dim">合計市值</small>
              <b>{money(hv.total)}</b>
            </div>
            <div>
              <small class="dim">取得成本</small>
              <b>{money(hv.basis)}</b>
            </div>
          </div>
          <p class="small dim">
            市值＝各縣地價指數換算的賣地價（取得價 ×{ESTATE.landSale}×指數）＋建物造價扣折舊（最多折到 5 成）＋施工中的退款價值；不進現金、只是帳面。分散在不同縣，各縣景氣錯開，帳面波動比較小。
            {railLift > 0 ? `你的私鐵在這些縣有車站，沿線 ${railBuildings} 棟大樓替私鐵帶來通勤 +${(railLift * 100).toFixed(1)}%。` : "同集團開私鐵並在有車站的縣蓋駅前／住宅街大樓，會替私鐵增加通勤客。"}
          </p>
        </div>
      </Card>
      </VTab>
      <VTab id="lots">
      <Card title="📐 地塊與工程" right={<Chip tone="dim">{`${lots.length}／${max} 塊・施工 ${queue}／${ESTATE.maxQueue}`}</Chip>}>
        <div class="stack">
          <div class="kv-grid">
            <div>
              <small class="dim">住宅入居率</small>
              <b>{m.occHouse ? `${Math.round(m.occHouse * 100)}%` : "—"}</b>
            </div>
            <div>
              <small class="dim">商辦入居率</small>
              <b>{m.occOffice ? `${Math.round(m.occOffice * 100)}%` : "—"}</b>
            </div>
            <div>
              <small class="dim">昨日空置損失</small>
              <b>{money(m.vacancy ?? 0)}</b>
            </div>
            <div>
              <small class="dim">昨日固定資產稅</small>
              <b>{money(m.tax ?? 0)}</b>
            </div>
          </div>
          <div class="stack">
            <b class="small">買地（買在上面地圖選的縣：{prefName(pref)}）</b>
            <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
              {DISTRICTS.map((d) => {
                const why = lots.length >= max ? `最多 ${max} 塊` : null;
                return (
                  <Btn key={d} small kind="primary" disabled={!!why} onClick={() => act("buyLot", { district: d, pref }, `已買下${prefName(pref)}${ESTATE.districts[d].name}的土地`)}>
                    {why ? `${ESTATE.districts[d].name}（${why}）` : `${ESTATE.districts[d].name} ${money(lotCostOf(d, pref))}`}
                  </Btn>
                );
              })}
            </div>
            <p class="small dim">{DISTRICTS.map((d) => `${ESTATE.districts[d].name}：${DISTRICT_NOTE[d]}`).join("；")}。最多持有 {max} 塊地、同時施工 {ESTATE.maxQueue} 件；地塊上限跟著商場等級提高。持有地每年要繳固定資產稅（地價＋建物造價的 {(ESTATE.taxYear * 100).toFixed(1)}%），空地也一樣。</p>
          </div>
          {lots.length === 0 && <p class="small dim">先買一塊地再發包蓋大樓。住宅街的住宅大樓最穩；駅前租金高但地貴；郊外便宜，適合住宅，商辦很難租。</p>}
          {lots.map((l) => (
            <div key={l.id} class="stack" style={{ borderTop: "1px solid var(--line, #2a3350)", paddingTop: 6 }}>
              <div class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <span class="small">
                  <b>
                    {l.id}・{prefName(l.pref)}{ESTATE.districts[l.district].name}
                  </b>
                  　{state(l)}
                </span>
                <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
                  {!l.building &&
                    !l.build &&
                    !l.stock &&
                    KINDS.map((k) => {
                      const b = ESTATE.buildings[k];
                      const why = queue >= ESTATE.maxQueue ? `同時施工最多 ${ESTATE.maxQueue} 件` : null;
                      return (
                        <Btn key={k} small kind="primary" disabled={!!why} onClick={() => act("build", { lot: l.id, kind: k }, `已發包${b.name}`)}>
                          {why ?? `蓋${b.name} ${money(buildCostOf(k, l.pref))}・${b.days} 天`}
                        </Btn>
                      );
                    })}
                  {l.build?.kind === "housing" &&
                    !l.build.sale &&
                    (Object.keys(PRESALE.tiers) as PriceTier[]).map((k) => (
                      <Btn key={k} small kind="ghost" title={PRESALE.tiers[k].hint} onClick={() => act("presale", { lot: l.id, tier: k }, "開始預售")}>
                        預售・{PRESALE.tiers[k].name}（全案 {money(Math.round((lotCostOf(l.district, l.pref) + buildCostOf("housing", l.pref)) * PRESALE.tiers[k].mult))}）
                      </Btn>
                    ))}
                  {(l.build?.sale ?? l.stock) && (
                    <span class="small">
                      🏷️ {l.stock ? "成屋銷售中" : "預售中"}：已售 {(l.build?.sale ?? l.stock)!.sold}／{ESTATE.buildings.housing.units} 戶
                    </span>
                  )}
                  {l.stock && (
                    <Btn small kind="ghost" onClick={() => act("rentOut", { lot: l.id }, "剩下的戶數改為出租")}>
                      剩餘戶轉出租
                    </Btn>
                  )}
                  {l.build && (
                    <Btn small kind="ghost" onClick={() => act("cancelBuild", { lot: l.id }, "已中止，退 50% 工程款")}>
                      中止（退 50%）
                    </Btn>
                  )}
                  {l.building && (
                    <Btn small kind="ghost" onClick={() => act("demolish", { lot: l.id }, "已拆除，退 20% 造價")}>
                      拆除（退 20%）
                    </Btn>
                  )}
                  {!l.building && !l.build && !l.stock && (
                    <Btn small kind="ghost" onClick={() => act("sellLot", { lot: l.id }, "已賣地")}>
                      賣地 {money(Math.round(lotCostOf(l.district, l.pref) * ESTATE.landSale * landIndex(today, l.pref)))}
                    </Btn>
                  )}
                </div>
              </div>
            </div>
          ))}
          <div class="stack">
            <b class="small">商場連動契約（住民優待，商場在地客加成）</b>
            <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
              {([0, 1, 2] as const).map((n) => (
                <Btn key={n} small kind={tie === n ? "primary" : "ghost"} onClick={() => act("setTieUp", { tier: n }, "已調整契約")}>
                  {n === 0 ? "不簽" : n === 1 ? `標準 +1%（${money(ESTATE.tieUpFee[1]!)}/日）` : `加強 +2%（${money(ESTATE.tieUpFee[2]!)}/日）`}
                </Btn>
              ))}
            </div>
            <p class="small dim">要蓋了住宅、入居率過半才有效，兩棟以上拿滿，最多 +3%（和其他客流加成共用上限）。商場越大越划算。</p>
          </div>
          {s.hq && (
            <div class="stack">
              <b class="small">旗下商場用地（只列持股 100% 的商場）</b>
              {(s.hq.wholly ?? []).filter((w) => w.site).map((w) => (
                <div key={w.id} class="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                  <span class="small">
                    {w.name}（{w.site!.owned ? "自有地" : "租地"}）
                  </span>
                  {w.site!.owned ? (
                    <Btn small kind="ghost" onClick={() => act("sellMallLand", { mallId: w.id }, "已賣回商場用地")}>
                      賣回（退 {money(Math.round((w.site!.landPrice ?? 0) * SITE.landSellPct))}）
                    </Btn>
                  ) : (
                    <Btn small onClick={() => act("buyMallLand", { mallId: w.id }, "已買下商場用地")}>
                      買下所在地（{money(siteLandPrice(siteOf(w.site!), today, w.site!.crowd ?? 0))}）
                    </Btn>
                  )}
                </div>
              ))}
              {!(s.hq.wholly ?? []).some((w) => w.site) && <p class="small dim">沒有持股 100% 又有車站的商場。</p>}
              <p class="small dim">買下後那座商場不用再付地租；價款離開遊戲、不算事業資產。要搬遷得先賣回，只退 {Math.round(SITE.landSellPct * 100)}%。</p>
            </div>
          )}
          {!s.hq && s.site && (
            <div class="stack">
              <b class="small">商場用地（{s.site.owned ? "自有地" : "租地"}）</b>
              <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
                {s.site.owned ? (
                  <Btn small kind="ghost" onClick={() => act("sellMallLand", {}, "已賣回商場用地")}>
                    賣回商場用地（退 {Math.round(SITE.landSellPct * 100)}%＝{money(Math.round((s.site.landPrice ?? 0) * SITE.landSellPct))}）
                  </Btn>
                ) : (
                  <Btn small onClick={() => act("buyMallLand", {}, "已買下商場用地")}>
                    買下商場所在地（{money(siteLandPrice(siteOf(s.site), today, s.site.crowd ?? 0))}）
                  </Btn>
                )}
              </div>
              <p class="small dim">買下後商場不用再付地租（約 24 個月租金回本）；價款離開遊戲、不算事業資產。要搬遷得先賣回，只退 {Math.round(SITE.landSellPct * 100)}%。</p>
            </div>
          )}
          <p class="small dim">
            新築大樓有招租期：完工後 {ESTATE.leaseDays} 天入居率才從 {Math.round(ESTATE.leaseStart * 100)}% 爬到滿。租金倍率在下方「定價」調：略高於 1 賺最多，到 1.2 以上客人嫌貴。賣地只能賣空地，價格跟著該縣的地價指數浮動（各縣景氣錯開），指數低時賣會虧。
          </p>
        </div>
      </Card>
      </VTab>
      <VTab id="renew">
      <RenewalCard v={v} pref={pref} today={today} act={act} />
      </VTab>
    </>
  );
}

/** 都更：籌備（收同意書）→ 施工 → 出售保留床或自己出租 */
function RenewalCard({ v, pref, today, act }: { v: GState; pref: PrefId; today: number; act: (action: string, args: Record<string, unknown>, msg: string) => void }) {
  const r = estateOf(v).renewal;
  const [exit, setExit] = useState<"sale" | "hold">("sale");
  const a = r && RENEWAL.approaches[r.approach];
  return (
    <Card title="🏗️ 都更（市街地再開發）" right={<Chip tone={r ? "amber" : "dim"}>{r ? (r.stage === "build" ? "施工中" : "收同意書") : "沒有案子"}</Chip>}>
      <div class="stack">
        <OpsScene busy={1} draw={(g, t) => drawRenewal(g, t, r ? r.consent : 0, r?.stage === "build" ? 1 - Math.max(0, (r.due ?? today) - today) / RENEWAL.buildDays : null)} />
        {!r && (
          <>
            <p class="small">
              把老舊街區整合蓋成大樓：先收地權者同意書過三分之二，再付事業費開工（{RENEWAL.buildDays} 天）。準備費 {money(RENEWAL.prepFee)}、事業費 {money(RENEWAL.buildCost)}。
            </p>
            <div class="row wrap">
              <Btn small kind={exit === "sale" ? "primary" : "ghost"} onClick={() => setExit("sale")}>
                完工後出售保留床
              </Btn>
              <Btn small kind={exit === "hold" ? "primary" : "ghost"} onClick={() => setExit("hold")}>
                完工後自己出租
              </Btn>
            </div>
            <div class="stack" style={{ gap: 6 }}>
              {(Object.keys(RENEWAL.approaches) as Approach[]).map((k) => {
                const x = RENEWAL.approaches[k];
                return (
                  <Btn key={k} kind="ghost" onClick={() => act("startRenewal", { pref, approach: k, exit }, "都更籌備會成立")}>
                    在{prefName(pref)}啟動・{x.name}：{x.hint}（{exit === "sale" ? `完工約賣 ${money(renewalPayout({ approach: k }, 1))}` : `相當 ${renewalScale({ approach: k })} 棟駅前住宅`}）
                  </Btn>
                );
              })}
            </div>
          </>
        )}
        {r && a && (
          <>
            <div class="small">
              <b>{prefName(r.pref as PrefId)}</b>・{a.name}・{r.exit === "sale" ? "出售保留床" : "自己出租"}
            </div>
            {r.stage === "consent" ? (
              <>
                <div class="small">同意比例 {Math.floor(r.consent)}%（要 67%）</div>
                <div style={{ height: 10, borderRadius: 5, background: "#333948", overflow: "hidden", position: "relative" }}>
                  <div style={{ width: `${r.consent}%`, height: "100%", background: r.consent >= RENEWAL.need ? "#4fd18b" : "#f2c230" }} />
                  <div style={{ position: "absolute", left: `${RENEWAL.need}%`, top: 0, bottom: 0, width: 2, background: "#fff" }} />
                </div>
                {r.note && <p class="small">{r.note}</p>}
                <div class="row wrap">
                  <Btn small kind="ghost" onClick={() => act("visitOwners", {}, "拜訪了幾戶地主")}>
                    拜訪地主（{money(RENEWAL.visitCost)}，同意 +{RENEWAL.visitGain}%）
                  </Btn>
                  <Btn small kind="primary" disabled={r.consent < RENEWAL.need} onClick={() => act("applyRenewal", {}, "認可通過，開工")}>
                    申請認可開工（{money(RENEWAL.buildCost)}）
                  </Btn>
                  <Btn small kind="danger" onClick={() => act("dropRenewal", {}, "已放棄都更案")}>
                    放棄
                  </Btn>
                </div>
              </>
            ) : (
              <p class="small">施工中，剩 {Math.max(0, (r.due ?? 0) - today)} 天。</p>
            )}
          </>
        )}
      </div>
    </Card>
  );
}
