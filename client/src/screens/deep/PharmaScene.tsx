// 藥妝・醫療（pharma）的專屬畫面：商店街動態場景＋流感／花粉訊號＋設施與診所許可＋備貨與會員點數。
// 規則見 shared/src/game/deep/pharmaRules.ts；設計見 docs/venture-pharma.md。
import { CATS, CAT_IDS, PH, SPECS, calendarDay, capOf, clinicsOf, coverOf, dayOfTick, dayWeather, depotsOf, doctorsTotal, licenseOk, pharmaOf, storesOf, timeInfo, zoneName, type PharmaAssetId } from "@coidle/shared";
import { Btn, Card, Chip } from "../../components/ui";
import { money } from "../../format";
import { run } from "../../store";
import type { DeepSceneProps } from "./index";
import { PharmaStageView } from "./PharmaStageView";
import { snapshotOf } from "./PharmaStage.sim";

const ASSET_IDS: PharmaAssetId[] = ["store", "clinic", "depot"];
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
  const counts: Record<PharmaAssetId, number> = { store: stores, clinic: clinics, depot: depots };
  const docs = doctorsTotal(v);
  const extraDocs = Math.max(0, docs - clinics);
  const loy = d.loyalty ?? 0;
  const rep = Math.round(d.rep ?? 50);
  return (
    <>
      <Card title="💊 商店街實景" right={<Chip tone={rep >= 60 ? "green" : rep >= 40 ? "amber" : "red"}>{`口碑 ${rep}（${zoneName(d.zone)}）`}</Chip>}>
        <div class="stack">
          <PharmaStageView input={input} />
          <p class="small dim">
            綠十字的藥妝店櫥窗有四排貨架（藍＝感冒藥、黃＝花粉症藥、粉＝化粧品、綠＝日用品），貨越少架子越空；診所門口排著候診的人，爆滿時紅燈會閃；貨車定時送貨到配送倉。街上戴口罩、打噴嚏的人多＝流感在流行，空中飄黃色粉點＝花粉飛散。右上是最近 14 天已發生的流感（藍）與花粉（黃）。
          </p>
        </div>
      </Card>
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
      <Card title="🏪 設施與診所許可" right={<Chip tone="dim">{`${stores} 店・${clinics} 診所・${depots} 倉`}</Chip>}>
        <div class="stack">
          {ASSET_IDS.map((id) => {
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
                    <Btn small kind="primary" disabled={!!why} onClick={() => act("build", { asset: id, n: 1 }, `已新增${a.name}`)}>
                      {why ? `${why}` : `新增 ${money(a.cost)}`}
                    </Btn>
                    <Btn small kind="ghost" disabled={n <= 0} onClick={() => act("sell", { asset: id }, `已收掉一${a.unit}${a.name}`)}>
                      收掉（退 {Math.round(a.refund * 100)}%）
                    </Btn>
                  </div>
                </div>
              </div>
            );
          })}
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
          {clinics > 0 && lic === "ok" && (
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
      <Card title="🎟️ 會員點數" right={<Chip tone="dim">{["不辦", "標準", "加強"][loy]}</Chip>}>
        <div class="stack">
          <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {([0, 1, 2] as const).map((n) => (
              <Btn key={n} small kind={loy === n ? "primary" : "ghost"} onClick={() => act("setLoyalty", { tier: n }, "已調整會員點數方案")}>
                {n === 0 ? "不辦" : n === 1 ? `標準：營收 ${(PH.loyaltyFee[1]! * 100).toFixed(1)}% 當點數，需求 +${Math.round(PH.loyaltyBoost[1]! * 100)}%` : `加強：營收 ${(PH.loyaltyFee[2]! * 100).toFixed(1)}% 當點數，需求 +${Math.round(PH.loyaltyBoost[2]! * 100)}%`}
              </Btn>
            ))}
          </div>
          <p class="small dim">標準方案大致打平略賺，加強方案不划算——點數比較像穩住回頭客的保險。口碑（現在 {rep}）會影響所有需求：滿足率越高，口碑越往上；缺貨與擋病人都會讓它掉。</p>
        </div>
      </Card>
    </>
  );
}
