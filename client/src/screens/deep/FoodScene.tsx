// 外食・食品（food）的專屬畫面：街景動態場景＋營運報表＋設施＋自有品牌（稀有度）＋外食分店（依車站）＋方案＋與商場／其他事業的連動。
// 規則見 shared/src/game/deep/foodRules.ts；設計見 docs/venture-food.md。
import { useState } from "preact/hooks";
import { CATEGORIES, FOOD, FOOD_TOPICS, SPECS, brandCap, improveCostOf, labOf, rndLines, vScale, foodNews, STATIONS, dayOfTick, dayWeather, foodOf, foodSeason, ingIndex, outletCostOf, outletsOf, plantsOf, rarityTierName, recallScore, shelvesOf, stationById, timeInfo } from "@coidle/shared";
import { Btn, Card, Chip } from "../../components/ui";
import { BrandEntryCard } from "../../components/BrandEntryCard";
import { money } from "../../format";
import { run } from "../../store";
import type { DeepSceneProps } from "./index";
import { FoodStageView } from "./FoodStageView";
import { snapshotOf } from "./FoodStage.sim";
import { VTab } from "../../components/VTabs";

const pct = (x: number) => `${Math.round(x * 100)}%`;
const TIER_NAME: Record<string, string> = { xl: "特大站", l: "大站", m: "中站", s: "小站" };

export function FoodScene({ s, v, vkey }: DeepSceneProps) {
  const [pick, setPick] = useState("");
  const today = dayOfTick(s.tick);
  const clock = timeInfo(s.tick);
  const wx = dayWeather(today);
  const input = snapshotOf(v, { day: today, minute: clock.hour * 60 + clock.minute, weather: wx.kind }, !!v.event);
  const d = foodOf(v);
  const spec = SPECS.food!;
  const act = (action: string, args: Record<string, unknown>, ok: string) => run({ type: "ventureAct", kind: vkey, action, args }, ok);
  const plants = plantsOf(v);
  const shelves = shelvesOf(v);
  const outlets = outletsOf(v);
  const brands = d.brands ?? [];
  const m = v.last?.m ?? {};
  const rep = Math.round(d.rep ?? 50);
  const aw = Math.round(d.aw ?? 0);
  const link = d.link ?? 0;
  const [newCat, setNewCat] = useState("");
  const [newName, setNewName] = useState("");
  const rnd = d.rnd ?? [];
  const cap = brandCap(v);
  const inUse = brands.length + rnd.filter((r) => !r.topic).length;
  const lineFree = rnd.length < rndLines(v);
  const foodCats = CATEGORIES.filter((c) => c.group === "food" && !c.facility);
  const labAsset = spec.assets.find((a) => a.id === "lab")!;
  const used = new Set(outlets.map((o) => o.st));
  const outletBase = spec.assets.find((a) => a.id === "outlet")!.cost;
  const stations = STATIONS.filter((st) => !used.has(st.id)).sort((a, b) => a.name.localeCompare(b.name, "ja"));
  const tiers = (cur: number, setter: string, labels: string[], okText: string) => (
    <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
      {labels.map((label, n) => (
        <Btn key={n} small kind={cur === n ? "primary" : "ghost"} onClick={() => act(setter, { tier: n }, okText)}>
          {label}
        </Btn>
      ))}
    </div>
  );
  const risk = recallScore(v);
  const facility = (only: "plant" | "shelf") => (
      <Card title={only === "plant" ? "🏭 食品工廠" : "🛒 超市櫃位"}>
        <div class="stack">
          {spec.assets
            .filter((a) => a.id === only)
            .map((a) => {
              const max = a.max(s.level);
              const n = a.id === "plant" ? plants : shelves;
              return (
                <div key={a.id} class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap", borderTop: "1px solid var(--line, #2a3350)", paddingTop: 6 }}>
                  <span class="small">
                    <b>
                      {a.icon} {a.name}　{n}／{max} {a.unit}
                    </b>
                    　<span class="dim">{a.hint}</span>
                  </span>
                  <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
                    <Btn small kind="primary" disabled={n >= max} onClick={() => act("build", { asset: a.id, n: 1 }, `已新增${a.name}`)}>
                      {n >= max ? `最多 ${max} ${a.unit}` : `新增 ${money(a.cost)}`}
                    </Btn>
                    <Btn small kind="ghost" disabled={n <= 0} onClick={() => act("sell", { asset: a.id }, `已收掉一${a.unit}${a.name}`)}>
                      收掉（退 {Math.round(a.refund * 100)}%）
                    </Btn>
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
      <Card title="🍱 外食與食品街景" right={<Chip tone={rep >= 60 ? "green" : rep >= 40 ? "amber" : "red"}>{`口碑 ${rep}`}</Chip>}>
        <div class="stack">
          <FoodStageView input={input} />
          <p class="small">📰 {foodNews(today, { lowRarity: brands.some((b) => b.rarity < 40) }).text}</p>
          <p class="small dim">
            左邊是食品工廠：煙囪冒煙、輸送帶上的成品箱顏色＝品牌稀有度（灰普通、綠優良、藍稀有、金傳說）；貨車開往右邊的超市（亮格＝知名度）與百貨；路旁是外食分店，暖簾顏色＝站分級（金特大、紅大、橘中、灰小），客人進門，供貨不足會掛閃紅牌。中間白色小樓是研發室（高度＝級數，研發中燒瓶冒泡），旁邊的大樓是進駐商場的自有品牌店（金色招牌，虧損閃紅）；左上是品牌徽章與稀有度方塊；右上是最近 14 天的產量（藍）與營收（橘）。
          </p>
        </div>
      </Card>
      </VTab>
      <VTab id="sum">
      <Card title="📊 營運報表" right={<Chip tone="dim">{`本月食材係數 ×${(foodSeason(today) * ingIndex(today) * (d.ingSite ?? 1)).toFixed(2)}`}</Chip>}>
        <div class="stack">
          <div class="kv-grid">
            <div>
              <small class="dim">昨日產量</small>
              <b>
                {Math.round(m.produced ?? 0).toLocaleString()}／{(plants * FOOD.plantCap).toLocaleString()} 份
              </b>
            </div>
            <div>
              <small class="dim">外食分店用掉</small>
              <b>{Math.round(d.toOutlets ?? 0).toLocaleString()}</b>
            </div>
            <div>
              <small class="dim">通路賣出</small>
              <b>{Math.round(d.toShelf ?? 0).toLocaleString()}</b>
            </div>
            <div>
              <small class="dim">旅館供貨</small>
              <b>{Math.round(d.toHotel ?? 0).toLocaleString()}</b>
            </div>
            <div>
              <small class="dim">外食營收</small>
              <b>{money(d.outletRev ?? 0)}</b>
            </div>
            <div>
              <small class="dim">供貨滿足率</small>
              <b style={{ color: (d.fill ?? 1) < 0.7 ? "#e07a5f" : undefined }}>{pct(d.fill ?? 1)}</b>
            </div>
            <div>
              <small class="dim">知名度</small>
              <b>{aw}</b>
            </div>
            <div>
              <small class="dim">召回風險</small>
              <b style={{ color: risk >= 2 ? "#e07a5f" : undefined }}>{risk >= 2 ? "高" : risk === 1 ? "中" : "低"}</b>
            </div>
          </div>
          <p class="small dim">
            食品工廠一天最多 {FOOD.plantCap.toLocaleString()} 份，先供外食分店（每間 {FOOD.outletUnits} 份），再供通路櫃位（每個 {FOOD.shelfDemand} 份），最後旅館（有客房才有）。品管不足加上加班，會提高食安召回的風險；召回事件要付大筆賠償或讓銷量掉一段時間。
          </p>
        </div>
      </Card>
      </VTab>
      <VTab id="plant">{facility("plant")}</VTab>
      <VTab id="shelf">{facility("shelf")}</VTab>
      <VTab id="brand">
      <Card title="🔬 研發室與自有品牌" right={<Chip tone="dim">{`品牌 ${inUse}／${cap}`}</Chip>}>
        <div class="stack">
          <div class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <span class="small">
              <b>
                {labAsset.icon} {labAsset.name}　{labOf(v)}／{FOOD.labMax} 級
              </b>
              　研發線 {rnd.length}／{rndLines(v)}　<span class="dim">{labAsset.hint}</span>
            </span>
            <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
              <Btn small kind="primary" disabled={labOf(v) >= FOOD.labMax} onClick={() => act("build", { asset: "lab", n: 1 }, "研發中心升級")}>
                {labOf(v) >= FOOD.labMax ? "已滿級" : `升級 ${money(labAsset.cost)}`}
              </Btn>
              <Btn small kind="ghost" disabled={labOf(v) <= 0} onClick={() => act("sell", { asset: "lab" }, "研發中心降一級")}>
                降級（退 {Math.round(labAsset.refund * 100)}%）
              </Btn>
            </div>
          </div>
          {rnd.map((r) => (
            <p key={`${r.brand}-${r.start}`} class="small">
              🧪 {r.topic ? FOOD_TOPICS.find((t) => t.id === r.topic)?.name : "研發中"}「{r.name}」　還要 {Math.max(0, r.done - today)} 天
            </p>
          ))}
          {brands.length === 0 && rnd.length === 0 ? <p class="small dim">還沒有品牌。選一個餐飲業態、取個名字，研發第一個。</p> : null}
          {brands.map((b) => {
            const busy = rnd.some((r) => r.brand === b.dish);
            const cost = improveCostOf(b);
            return (
              <div key={b.dish} class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap", borderTop: "1px solid var(--line, #2a3350)", paddingTop: 6 }}>
                <span class="small">
                  <b>
                    {b.icon} {b.name}
                  </b>
                  　{foodCats.find((c) => c.id === b.cat)?.name ?? "未指定業態"}　品質 {b.q}　<Chip tone={b.rarity >= 60 ? "green" : b.rarity >= 40 ? "amber" : "dim"}>{`${rarityTierName(b.rarity)} ${Math.round(b.rarity)}`}</Chip>　累計 {Math.round(b.made).toLocaleString()} 份
                </span>
                <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
                  {!b.cat ? (
                    <select value="" onChange={(e) => act("setBrandCat", { dish: b.dish, cat: (e.currentTarget as HTMLSelectElement).value }, "已指定業態")}>
                      <option value="">指定業態…</option>
                      {foodCats.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  ) : null}
                  {FOOD_TOPICS.map((t) => (
                    <Btn key={t.id} small kind="ghost" disabled={busy || !lineFree || (t.id !== "taste" && (b.imp?.[t.id] ?? 0) >= FOOD.impMax)} title={`${t.hint}；稀有度 +${FOOD.restoreGain}、${FOOD.improveDays} 天`} onClick={() => act("improveBrand", { dish: b.dish, topic: t.id }, `開始${t.name}`)}>
                      {t.name}
                    </Btn>
                  ))}
                  <Btn small kind="ghost" onClick={() => act("retireBrand", { dish: b.dish }, "已停掉品牌")}>
                    停掉
                  </Btn>
                </div>
                <small class="dim">改良一次 {money(cost)}</small>
              </div>
            );
          })}
          {inUse < cap ? (
            <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
              <select value={newCat} onChange={(e) => setNewCat((e.currentTarget as HTMLSelectElement).value)}>
                <option value="">選擇業態…</option>
                {foodCats.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <input value={newName} maxLength={12} placeholder="品牌名" onInput={(e) => setNewName((e.currentTarget as HTMLInputElement).value)} />
              <Btn small kind="primary" disabled={!newCat || !newName.trim() || !lineFree} onClick={() => act("developBrand", { cat: newCat, name: newName }, "開始研發")}>
                研發（{money(FOOD.devCost)}、{FOOD.devDays} 天）
              </Btn>
            </div>
          ) : null}
          <p class="small dim">量產越多，稀有度掉得越快；品牌價值隨稀有度與品質浮動。研發室改良可以把稀有度補回來，越改越貴。品牌分散到多個，掉得比較慢。</p>
        </div>
      </Card>
      </VTab>
      <VTab id="sales">
      <Card title="🍜 外食分店" right={<Chip tone="dim">{`${outlets.length}／${FOOD.outletCap}（每站最多 1 間）`}</Chip>}>
        <div class="stack">
          {outlets.map((o) => {
            const st = stationById(o.st);
            return (
              <div key={o.st} class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <span class="small">
                  <b>{st?.name ?? o.st}</b>　{TIER_NAME[st?.tier ?? "m"]}　開幕第 {Math.max(0, today - o.day)} 天{today - o.day < FOOD.rampDays ? "（爬坡中）" : ""}
                </span>
                <Btn small kind="ghost" onClick={() => act("closeOutlet", { station: o.st }, "已關閉分店")}>
                  關閉（退 30%）
                </Btn>
              </div>
            );
          })}
          {outlets.length < FOOD.outletCap && brands.length > 0 ? (
            <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
              <select value={pick} onChange={(e) => setPick((e.currentTarget as HTMLSelectElement).value)}>
                <option value="">選擇車站…</option>
                {stations.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.name}（{TIER_NAME[st.tier]}）{money(outletCostOf(outletBase, st))}
                  </option>
                ))}
              </select>
              <Btn small kind="primary" disabled={!pick} onClick={() => act("openOutlet", { station: pick }, "分店開幕")}>
                開分店
              </Btn>
            </div>
          ) : null}
          {brands.length === 0 ? <p class="small dim">要先有一個自有品牌才能開外食分店。</p> : null}
          <p class="small dim">
            分店越多，每間的客流被稀釋（每多一間 −{(FOOD.dilute * 100).toFixed(1)}%，最低 ×{FOOD.diluteMin}）；開幕後有 {FOOD.rampDays} 天爬坡期；大站客多但開辦費與地租高。工廠產能不夠時，分店掛「售完」，營收跟著掉。
          </p>
        </div>
      </Card>
      </VTab>
      <VTab id="shelf">
      <Card title="🚚 外部通路合約" right={<Chip tone="dim">{`${(d.contracts ?? []).filter((x) => x.end > today).length}／${FOOD.maxContracts} 份`}</Chip>}>
        <div class="stack">
          {Object.entries(FOOD.channels).map(([id, ch]) => {
            const c = (d.contracts ?? []).find((x) => x.chain === id && x.end > today);
            return (
              <div key={id} class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap", borderTop: "1px solid var(--line, #2a3350)", paddingTop: 6 }}>
                <span class="small">
                  <b>
                    {ch.icon} {ch.name}
                  </b>
                  　每天 {ch.units} 份、單價 ×{ch.price}、條件：知名度 ≥{ch.minAw}
                  {ch.minRarity > 0 ? `、稀有度 ≥${ch.minRarity}` : ""}
                  {ch.needCold ? "、要有冷鏈倉庫" : ""}
                  {c ? `　（剩 ${c.end - today} 天）` : ""}
                </span>
                {c ? (
                  <Btn small kind="ghost" onClick={() => act("cancelContract", { chain: id }, "已解約")}>
                    提前解約（賠 {money(vScale(ch.fee))}）
                  </Btn>
                ) : (
                  <Btn small kind="primary" onClick={() => act("signContract", { chain: id }, `已簽下「${ch.name}」`)}>
                    簽約（簽約金 {money(vScale(ch.fee))}、{ch.term} 天）
                  </Btn>
                )}
              </div>
            );
          })}
          <p class="small dim">
            合約要的份數優先於超市櫃位、排在外食分店之後；供貨不足時缺的份數要賠違約金（基準價的 {Math.round(FOOD.contractPenalty * 100)}%）、口碑下降。昨天供出 {Math.round(d.toContracts ?? 0).toLocaleString()} 份（滿足率 {pct(d.contractFill ?? 1)}）。品牌平均稀有度低於通路的門檻時，該通路暫停收貨（不賠錢、也沒有收入），補回稀有度就恢復。到期自動結束，可以續簽。
          </p>
        </div>
      </Card>
      </VTab>
      <VTab id="ops">
      <Card title="🎛️ 方案" right={<Chip tone="dim">每天都能調</Chip>}>
        <div class="stack">
          <div class="stack">
            <b class="small">⚙️ 生產強度</b>
            {tiers(d.run ?? 1, "setRun", ["停產", "標準", `加班（產能 ×${FOOD.runMult[2]}、成本 ×${FOOD.runCost[2]}、召回風險 +1）`], "已調整生產強度")}
          </div>
          <div class="stack">
            <b class="small">🧪 品管（降低召回風險、提高口碑）</b>
            {tiers(d.qa ?? 0, "setQa", ["基本", `加強：${money(FOOD.qaDay[1]!)}／日`, `嚴格：${money(FOOD.qaDay[2]!)}／日`], "已調整品管等級")}
          </div>
          <div class="stack">
            <b class="small">📣 行銷（提高知名度成長）</b>
            {tiers(d.mkt ?? 0, "setMkt", ["不做", `一般：${money(FOOD.mktDay[1]!)}／日`, `大檔：${money(FOOD.mktDay[2]!)}／日`], "已調整行銷等級")}
          </div>
        </div>
      </Card>
      </VTab>
      <VTab id="sum">
      <Card title="🏬 與商場和其他事業的連動" right={<Chip tone="dim">{`商場食品店 ${link} 間`}</Chip>}>
        <div class="stack">
          <p class="small dim">
            ① 供貨自家商場：有品牌時，商場食品類店進貨打 {(FOOD.mallDiscount * 100).toFixed(0)}% 折（{d.mallOn ? "生效中" : "未生效"}），折扣由事業負擔 {Math.round(FOOD.supplyBear * 100)}%，並讓知名度每天多一點曝光。
            ② 電子看板（{d.synAds ?? 0} 面）：知名度成長更快。③ 旅館客房（{d.synRooms ?? 0} 間）：開啟旅館供貨。④ 冷鏈倉庫（{d.synCold ?? 0} 座）：降低召回風險。⑤ 私鐵沿線車站：分店客流加成。
          </p>
          <p class="small dim">原料行情在 ±{Math.round(FOOD.ingWave * 100)}% 內波動，所在區域的產地遠近另乘一個倍率（目前 ×{(d.ingSite ?? 1).toFixed(2)}）。</p>
        </div>
      </Card>
      </VTab>
      <VTab id="shelf">
      <BrandEntryCard venture={vkey} />
      </VTab>
    </>
  );
}
