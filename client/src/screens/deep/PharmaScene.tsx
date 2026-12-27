// 藥妝・醫療（pharma）的專屬畫面：商店街動態場景＋流感／花粉訊號＋設施與診所許可＋備貨與會員點數。
// 規則見 shared/src/game/deep/pharmaRules.ts；設計見 docs/venture-pharma.md。
import { isPlaceAsset } from "@coidle/shared";
import { BranchOpener } from "../ops/OpsBoard";
import { CATS, CAT_IDS, PH, PHARMA_SYN, pharmaNews, RND, SPECS, TOPIC_BY_ID, assistOf, calendarDay, deviceFeeMult, inPatent, labsOf, lifeMult, phaseCost, phaseName, phaseP, phasesOf, rndOf, capOf, clinicsOf, coverOf, dayOfTick, dayWeather, depotsOf, doctorsTotal, licenseOk, pharmaOf, storesOf, timeInfo, zoneName, type PharmaAssetId } from "@coidle/shared";
import { Btn, Card, Chip } from "../../components/ui";
import { money } from "../../format";
import { run } from "../../store";
import type { DeepSceneProps } from "./index";
import { PharmaStageView } from "./PharmaStageView";
import { snapshotOf } from "./PharmaStage.sim";
import { VTab } from "../../components/VTabs";

const ASSET_IDS: PharmaAssetId[] = ["store", "clinic", "depot", "lab"];
const TIER_NAME: Record<string, string> = { safe: "穩健", mid: "中等", moon: "豪賭", device: "器材" };
const levelName = (x: number, lo: string, mid: string, hi: string, a: number, b: number): string => (x >= b ? hi : x >= a ? mid : lo);

export function PharmaScene({ s, v, vkey }: DeepSceneProps) {
  const today = dayOfTick(s.tick);
  const clock = timeInfo(s.tick);
  const wx = dayWeather(today);
  const input = snapshotOf(v, { day: today, minute: clock.hour * 60 + clock.minute, weather: wx.kind }, !!v.event);
  const d = pharmaOf(v);
  const spec = SPECS.pharma!;
  const act = (action: string, args: Record<string, unknown>, ok: string) => run({ type: "ventureAct", kind: vkey, action, args }, ok);
  const stores = storesOf(v);
  const clinics = clinicsOf(v);
  const depots = depotsOf(v);
  const m = v.last?.m ?? {};
  const sig = d.sig ?? [];
  const last = sig[sig.length - 1];
  const month = calendarDay(today).m;
  const lic = licenseOk(d) ? "ok" : d.lic?.state === "pending" ? "pending" : "none";
  const labs = labsOf(v);
  const counts: Record<PharmaAssetId, number> = { store: stores, clinic: clinics, depot: depots, lab: labs };
  const docs = doctorsTotal(v);
  const extraDocs = Math.max(0, docs - clinics);
  const loy = d.loyalty ?? 0;
  const rep = Math.round(d.rep ?? 50);
  const rnd = rndOf(d);
  const facility = (only: (typeof ASSET_IDS)[number]) => (
      <Card title={`${spec.assets.find((x) => x.id === only)!.icon} ${spec.assets.find((x) => x.id === only)!.name}`}>
        <div class="stack">
          {ASSET_IDS.filter((x) => x === only).map((id) => {
            const a = spec.assets.find((x) => x.id === id)!;
            const max = a.max(s.level);
            const n = counts[id];
            const why = id === "clinic" && lic !== "ok" ? "要先通過診所開設申報" : n >= max ? `最多 ${max} ${a.unit}` : null;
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
                      <BranchOpener v={v} asset={id} name={a.name} cost={a.cost} disabled={why} onOpen={(station) => act("build", { asset: id, n: 1, station }, `已新增${a.name}`)} />
                    ) : (
                    <Btn small kind="primary" disabled={!!why} onClick={() => act("build", { asset: id, n: 1 }, `已新增${a.name}`)}>
                      {why ? `${why}` : `新增 ${money(a.cost)}`}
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
          {only === "clinic" && (
          <div class="stack" style={{ borderTop: "1px solid var(--line, #2a3350)", paddingTop: 6 }}>
            <div class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <span class="small">
                <b>📋 診所開設申報：{lic === "ok" ? "已通過" : lic === "pending" ? `審查中（${Math.max(0, (d.lic?.due ?? today) - today)} 天後核發）` : "尚未申請"}</b>
                　<span class="dim">醫療法：開設者須為醫師或醫療法人，這裡以掛名院長與顧問的方式處理；規費與代辦費 {money(PH.licenseFee)}，審查約 {PH.licenseDays} 天。</span>
              </span>
              <Btn small kind="primary" disabled={lic !== "none"} onClick={() => act("applyClinic", {}, "已送出診所開設申報")}>
                {lic === "none" ? `申請（${money(PH.licenseFee)}）` : lic === "pending" ? "審查中" : "已通過"}
              </Btn>
            </div>
          </div>
          )}
          {only === "clinic" && clinics > 0 && lic === "ok" && (
            <div class="stack" style={{ borderTop: "1px solid var(--line, #2a3350)", paddingTop: 6 }}>
              <div class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <span class="small">
                  <b>
                    🧑‍⚕️ 醫師 {docs} 位（每間診所附 1 位，額外 {extraDocs} 位）　昨日看診 {Math.round(m.patients ?? 0)} 人
                    {(m.turned ?? 0) > 0 ? `，擋掉 ${Math.round(m.turned ?? 0)} 人` : ""}
                  </b>
                  　<span class="dim">每位醫師一天最多 {PH.doctorCap} 人、日薪 {money(PH.doctorDay)}；病人被擋掉會傷口碑。</span>
                </span>
                <div class="row" style={{ gap: 6 }}>
                  <Btn small kind="primary" disabled={extraDocs >= clinics * PH.extraDoctorMax} onClick={() => act("hireDoctor", {}, "已加聘一位醫師")}>
                    加聘醫師
                  </Btn>
                  <Btn small kind="ghost" disabled={extraDocs <= 0} onClick={() => act("fireDoctor", {}, "已減少一位醫師")}>
                    減少
                  </Btn>
                </div>
              </div>
            </div>
          )}
        </div>
      </Card>
  );
  return (
    <>
      <VTab id="map">
      <Card title="💊 商店街實景" right={<Chip tone={rep >= 60 ? "green" : rep >= 40 ? "amber" : "red"}>{`口碑 ${rep}（${zoneName(d.zone)}）`}</Chip>}>
        <div class="stack">
          <PharmaStageView input={input} />
          <p class="small">📰 {pharmaNews(today, { flu: input.flu, pollen: input.pollen, recalling: input.recalling }).text}</p>
          <p class="small dim">
            集團協同：{d.syn?.cold ? `物流冷藏配送中，感冒藥與花粉症藥耗損 −${PHARMA_SYN.coldSpoil * 100}%` : "物流事業有冷藏倉庫時，藥品耗損會變少"}；{d.syn?.ins ? `保險公司合作中，診所病人 +${PHARMA_SYN.medInsPatients * 100}%` : "金融業開了保險公司時，診所病人會變多"}。
          </p>
          <p class="small dim">
            綠十字的藥妝店櫥窗有四排貨架（藍＝感冒藥、黃＝花粉症藥、粉＝化粧品、綠＝日用品），貨越少架子越空；診所門口排著候診的人，爆滿時紅燈會閃；貨車定時送貨到配送倉。街上戴口罩、打噴嚏的人多＝流感在流行，空中飄黃色粉點＝花粉飛散。右上是最近 14 天已發生的流感（藍）與花粉（黃）。
          </p>
        </div>
      </Card>
      </VTab>
      <VTab id="market">
      <Card title="📡 訊號（只看得到已發生的）" right={<Chip tone="dim">{`${month} 月・${zoneName(d.zone)}`}</Chip>}>
        <div class="stack">
          <div class="kv-grid">
            <div>
              <small class="dim">昨日流感</small>
              <b>
                {last ? last.flu.toFixed(2) : "—"}　{last ? levelName(last.flu, "平靜", "偏高", "流行中", 1.3, 1.9) : ""}
              </b>
            </div>
            <div>
              <small class="dim">昨日花粉</small>
              <b>
                {last ? last.pollen.toFixed(2) : "—"}　{last ? levelName(last.pollen, "很少", "飛散中", "大量飛散", 0.3, 0.75) : ""}
              </b>
            </div>
            <div>
              <small class="dim">滿足率</small>
              <b>{m.fill !== undefined ? `${Math.round(m.fill * 100)}%` : "—"}</b>
            </div>
            <div>
              <small class="dim">昨日缺貨損失</small>
              <b>{money(m.lostYen ?? 0)}</b>
            </div>
            <div>
              <small class="dim">昨日過期耗損</small>
              <b>{money(m.spoil ?? 0)}</b>
            </div>
            <div>
              <small class="dim">商場連動店數</small>
              <b>{d.link ?? 0} 間</b>
            </div>
          </div>
          <p class="small dim">
            需求用的是「今天實際發生」的指數，你看到的是昨天以前的；流行波一旦爬升，備貨天數跟不上就缺貨。各氣候區的流行波與花粉季各自發生：九州花粉最早、北海道最晚也最輕。商場裡每有一間藥妝、美容、診所類的店，客流 +2.5%（最多 +12%）。
          </p>
        </div>
      </Card>
      </VTab>
      <VTab id="store">{facility("store")}</VTab>
      <VTab id="clinic">{facility("clinic")}</VTab>
      <VTab id="depot">{facility("depot")}</VTab>
      <VTab id="rnd">{facility("lab")}</VTab>
      <VTab id="depot">
      <Card title="📦 備貨與品類" right={<Chip tone="dim">備貨天數＝目標庫存是近期日均需求的幾倍</Chip>}>
        <div class="stack">
          {stores === 0 && <p class="small dim">先開一間藥妝店，才有貨架可以備貨。</p>}
          {CAT_IDS.map((id) => {
            const cat = CATS[id];
            const cap = capOf(v, id);
            const have = d.stock?.[id] ?? 0;
            const cover = coverOf(d, id);
            const pct = cap > 0 ? Math.round((have / cap) * 100) : 0;
            const lost = d.lost?.[id] ?? 0;
            return (
              <div key={id} class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap", borderTop: "1px solid var(--line, #2a3350)", paddingTop: 6 }}>
                <span class="small">
                  <b>
                    {cat.icon} {cat.name}
                  </b>
                  　庫存 {Math.round(have)}／{cap}（{pct}%）　昨日賣 {Math.round(d.sold?.[id] ?? 0)}
                  {lost > 0.5 ? <span style={{ color: "#e07a5f" }}>，缺貨 {Math.round(lost)}</span> : ""}
                </span>
                <div class="row" style={{ gap: 6, alignItems: "center" }}>
                  <Btn small kind="ghost" disabled={cover <= PH.coverMin} onClick={() => act("setCover", { cat: id, days: cover - 1 }, `${cat.name}備貨 ${cover - 1} 天`)}>
                    −
                  </Btn>
                  <b class="small" style={{ minWidth: 56, textAlign: "center" }}>
                    備貨 {cover} 天
                  </b>
                  <Btn small kind="ghost" disabled={cover >= PH.coverMax} onClick={() => act("setCover", { cat: id, days: cover + 1 }, `${cat.name}備貨 ${cover + 1} 天`)}>
                    ＋
                  </Btn>
                </div>
              </div>
            );
          })}
          <p class="small dim">
            每天晚上依目標補貨（隔夜到貨），進貨成本當天記帳；備太多會過期（感冒、花粉症藥每天約 1.2%）。流行波剛起來時近期日均還沒追上，缺貨最容易發生；配送倉可以囤得多、進貨便宜 3%。
          </p>
        </div>
      </Card>
      </VTab>
      <VTab id="rnd">
      <Card title="🧪 製藥研發" right={<Chip tone="dim">{`${rnd.projects.length}／${Math.min(RND.maxPipes, labs)} 條・上市 ${rnd.products.length} 項`}</Chip>}>
        <div class="stack">
          {labs === 0 && <p class="small dim">先在上面蓋一間研究所（每間能同時進行 1 條研發，最多 3 條），才能立項。</p>}
          {rnd.projects.map((p) => {
            const t = TOPIC_BY_ID[p.topic]!;
            const last = phasesOf(t);
            const nextCost = (boost: boolean) => phaseCost(t, p.phase, boost, d.clinical ?? 0);
            return (
              <div key={p.id} class="stack" style={{ borderTop: "1px solid var(--line, #2a3350)", paddingTop: 6 }}>
                <div class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                  <span class="small">
                    <b>
                      {p.id}・{t.name}
                    </b>
                    　{p.state === "gate" ? <b style={{ color: "#f2c94c" }}>{`等你決定：${phaseName(t, p.phase - 1)}通過了，下一步是${phaseName(t, p.phase)}`}</b> : `${phaseName(t, p.phase)}進行中，剩 ${Math.max(0, p.due - today)} 天（成功率 ${Math.round(phaseP(t, p.phase, !!p.boosted) * 100)}%${p.boosted ? "，已加碼" : ""}）`}
                    　<span class="dim">已投入 {money(Math.round(p.spent * 12))}（失敗全沉沒）；第 {Math.min(p.phase, last)}／{last} 關</span>
                  </span>
                  <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
                    {p.state === "gate" && (
                      <>
                        <Btn small kind="primary" onClick={() => act("gate", { id: p.id, boost: false }, `「${t.name}」進入${phaseName(t, p.phase)}`)}>
                          繼續 {money(nextCost(false))}
                        </Btn>
                        <Btn small onClick={() => act("gate", { id: p.id, boost: true }, `「${t.name}」加碼進入${phaseName(t, p.phase)}`)}>
                          加碼 {money(nextCost(true))}（成功率 +{Math.round(RND.boostP * 100)}%、工期 ×{RND.boostDays}）
                        </Btn>
                      </>
                    )}
                    <Btn small kind="ghost" onClick={() => act("abandon", { id: p.id }, "已放棄專案（已投入的成本不退）")}>
                      放棄
                    </Btn>
                  </div>
                </div>
                <div style={{ height: 5, background: "#1a2236", borderRadius: 3, overflow: "hidden" }}>
                  <div style={{ width: `${Math.round(((p.state === "gate" ? p.phase - 1 : p.phase - 1 + 0.5) / last) * 100)}%`, height: "100%", background: p.state === "gate" ? "#f2c94c" : "#4fd1c5" }} />
                </div>
              </div>
            );
          })}
          {labs > 0 && (d.offers ?? []).length > 0 && (
            <div class="stack" style={{ borderTop: "1px solid var(--line, #2a3350)", paddingTop: 6 }}>
              <b class="small">本期立項候選（每 30 天換一批）</b>
              {(d.offers ?? []).map((id) => {
                const t = TOPIC_BY_ID[id]!;
                const full = rnd.projects.length >= Math.min(RND.maxPipes, labs);
                return (
                  <div key={id} class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <span class="small">
                      <b>{t.name}</b>　<Chip tone={t.tier === "moon" ? "red" : t.tier === "mid" ? "amber" : "green"}>{TIER_NAME[t.tier]}</Chip>
                      <span class="dim">
                        {t.blurb}　總成功率約 {Math.round(t.p.reduce((a, b) => a * b, 1) * 100)}%，研發總成本約 {money(Math.round(t.cost * 12))}
                      </span>
                    </span>
                    <Btn small kind="primary" disabled={full} onClick={() => act("startProject", { topic: id }, `已立項「${t.name}」`)}>
                      {full ? "研究所都在忙" : `立項 ${money(phaseCost(t, 1, false, d.clinical ?? 0))}`}
                    </Btn>
                  </div>
                );
              })}
            </div>
          )}
          {rnd.products.length > 0 && (
            <div class="stack" style={{ borderTop: "1px solid var(--line, #2a3350)", paddingTop: 6 }}>
              <b class="small">上市產品</b>
              {rnd.products.map((p) => {
                const t = TOPIC_BY_ID[p.topic]!;
                const halted = (p.halt ?? 0) > today;
                const pat = t.kind === "drug" ? (inPatent(p, today) ? `專利剩 ${p.patentEnd - today} 天` : `專利已過期，學名藥侵蝕中（現在剩 ${Math.round(lifeMult(p, t, today) * 100)}%）`) : `醫療器材（讓自家診所每位病人多收約 ${Math.round((deviceFeeMult(rnd) - 1) * 100)}%）`;
                return (
                  <p key={p.id} class="small">
                    <b>{t.name}</b>　{halted ? <b style={{ color: "#e05a5a" }}>召回停售中（{p.halt! - today} 天）</b> : "銷售中"}　<span class="dim">{pat}；累計營收 {money(Math.round(p.cum * 12))}；召回 {p.recalls} 次</span>
                  </p>
                );
              })}
            </div>
          )}
          <div class="stack" style={{ borderTop: "1px solid var(--line, #2a3350)", paddingTop: 6 }}>
            <b class="small">品管等級（降低召回機率）</b>
            <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
              {([0, 1, 2] as const).map((n) => (
                <Btn key={n} small kind={(d.qc ?? 0) === n ? "primary" : "ghost"} onClick={() => act("setQc", { tier: n }, "已調整品管等級")}>
                  {n === 0 ? "基本（召回機率 ×1）" : `${n === 1 ? "加強" : "嚴格"}：${money(RND.qcDay[n]!)}／日，召回機率 ×${RND.qcMult[n]}`}
                </Btn>
              ))}
            </div>
          </div>
          <p class="small dim">
            研發是賭局：每一關都可能失敗，失敗已投入全沉沒；專利約 {RND.patentDays} 天，過期後學名藥把銷量侵蝕到 {Math.round(RND.genericFloor * 100)}%；召回要付回收費與賠償（合計不超過產品累計營收的 {Math.round(RND.recallCap * 100)}%）並停售 {RND.recallHalt} 天、口碑 −{RND.recallRep}。
          </p>
        </div>
      </Card>
      </VTab>
      <VTab id="sum">
      <Card title="🏬 與商場的連動" right={<Chip tone="dim">{`商場健康／美容店 ${d.link ?? 0} 間・診所牙科 ${d.clinical ?? 0} 間`}</Chip>}>
        <div class="stack">
          <p class="small dim">
            ① 客流：商場裡的藥妝、美容、診所類店（目前 {d.link ?? 0} 間）讓藥妝店與診所客流 +{Math.round(Math.min(PH.linkCap, PH.linkPer * (d.link ?? 0)) * 1000) / 10}%。
            ② 治験協力：商場的診所與牙科（目前 {d.clinical ?? 0} 間）幫忙募集受試者，二、三期試驗成本 −{Math.round(assistOf(d.clinical ?? 0) * 100)}%（每間 −{Math.round(RND.assistPer * 100)}%，最多 −{Math.round(RND.assistCap * 100)}%）。
            ③ 自家供貨：上市產品後，商場的藥妝、美容、診所、牙科、美容院等店進貨打折，事業負擔其中 {Math.round(RND.supplyBear * 100)}%。
            ④ 器材：上市的醫療器材讓自家診所每位病人多收一些（目前 +{Math.round((deviceFeeMult(rnd) - 1) * 100)}%）。
          </p>
          <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {([0, 1, 2] as const).map((n) => {
              const need = RND.supplyNeed[n]!;
              const lock = rnd.products.length < need;
              return (
                <Btn key={n} small kind={(d.supply ?? 0) === n ? "primary" : "ghost"} disabled={lock && n > 0} onClick={() => act("setSupply", { tier: n }, "已調整自家供貨方案")}>
                  {n === 0 ? "不供貨" : `${n === 1 ? "標準" : "加強"}：商場健康／美容店進貨 −${Math.round(RND.supplyDisc[n]! * 100)}%${lock ? `（要上市 ${need} 項）` : ""}`}
                </Btn>
              );
            })}
          </div>
        </div>
      </Card>
      </VTab>
      <VTab id="market">
      <Card title="🎟️ 會員點數" right={<Chip tone="dim">{["不辦", "標準", "加強"][loy]}</Chip>}>
        <div class="stack">
          {d.card ? (
            <p class="small">
              ✅ 已併入集團會員：回饋率 {d.card.rate}%（在集團首頁統一調整）。藥妝會員 {(d.cardMembers ?? 0).toLocaleString()} 人＋商場會員 {d.card.mall.toLocaleString()} 人互相通用。昨天發出 {money(d.cardIssued ?? 0)}、兌換 {money(d.cardRedeemed ?? 0)}，未兌換點數 {money(Math.round(d.cardPoints ?? 0))}。
            </p>
          ) : (
          <>
          <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {([0, 1, 2] as const).map((n) => (
              <Btn key={n} small kind={loy === n ? "primary" : "ghost"} onClick={() => act("setLoyalty", { tier: n }, "已調整會員點數方案")}>
                {n === 0 ? "不辦" : n === 1 ? `標準：營收 ${(PH.loyaltyFee[1]! * 100).toFixed(1)}% 當點數，需求 +${Math.round(PH.loyaltyBoost[1]! * 100)}%` : `加強：營收 ${(PH.loyaltyFee[2]! * 100).toFixed(1)}% 當點數，需求 +${Math.round(PH.loyaltyBoost[2]! * 100)}%`}
              </Btn>
            ))}
          </div>
          <p class="small dim">標準方案大致打平略賺，加強方案不划算——點數比較像穩住回頭客的保險。口碑（現在 {rep}）會影響所有需求：滿足率越高，口碑越往上；缺貨與擋病人都會讓它掉。</p>
          <p class="small dim">集團首頁啟用「集團共用會員」後，藥妝會自動併進去。</p>
          </>
          )}
        </div>
      </Card>
      </VTab>
    </>
  );
}
