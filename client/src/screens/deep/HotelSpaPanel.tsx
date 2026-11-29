// 飯店第二期畫面：事件、溫泉、餐飲、員工、合規。送動作用 act(action, args)。
import { Btn, Card, Chip, Field } from "../../components/ui";
import { money } from "../../format";
import type { HotelDeep } from "../../../../shared/src/game/deep/hotelData";
import { SITES } from "../../../../shared/src/game/deep/hotelData";
import {
  ANALYSIS_COST,
  BATHS,
  BATH_IDS,
  COURSES,
  DISHES,
  DRILL_COST,
  FIRE_COST,
  HOTEL_EVENTS,
  LEASE_COST,
  MAX_SPRINGS,
  ROLES,
  ROLE_IDS,
  SITE_SPRINGS,
  SOURCING,
  SPRINGS,
  STYLES,
  type Sourcing,
  type StyleId,
} from "../../../../shared/src/game/deep/hotelSpa";
import { bathNeed, circFraction, flowSupply, labelHonest } from "../../../../shared/src/game/deep/hotelSpaRules";

type Act = (action: string, args: Record<string, unknown>, ok?: string) => unknown;
const tone = (n: number): "green" | "amber" | "red" => (n >= 75 ? "green" : n >= 55 ? "amber" : "red");

export function HotelSpaPanel({ h, act, day }: { h: HotelDeep; act: Act; day: number }) {
  const ev = h.ev ? HOTEL_EVENTS.find((e) => e.id === h.ev!.id) : undefined;
  const springs = h.springs ?? [];
  const baths = h.baths ?? {};
  const kit = h.kitchen ?? { style: "washoku" as StyleId, sourcing: "market" as Sourcing };
  const t2 = h.today2;
  const staff = h.staff ?? {};
  const circ = circFraction(h);
  const lie = !labelHonest(h);
  return (
    <>
      {ev && (
        <Card title={`${ev.icon} ${ev.title}`} right={<Chip tone="amber">要處理（第 {h.ev!.deadline} 天前）</Chip>}>
          <div class="stack">
            <p class="small dim">{ev.text}　沒處理的話，期限到了會自動採預設選項。</p>
            {ev.options.map((o) => (
              <Btn key={o.id} small kind={o.id === ev.defaultOption ? "ghost" : "primary"} onClick={() => act("resolveEvent", { option: o.id }, "已處理")}>
                {o.label}　<span class="small dim">{o.hint}{o.id === ev.defaultOption ? "（預設）" : ""}</span>
              </Btn>
            ))}
          </div>
        </Card>
      )}

      <Card title="♨️ 溫泉" right={<Chip tone={tone(h.spaScore ?? 30)}>魅力 {Math.round(h.spaScore ?? 30)}</Chip>}>
        <div class="stack">
          <div class="kv-grid">
            <div><small class="dim">浴槽水質</small><b>{Math.round(h.water ?? 90)}</b></div>
            <div><small class="dim">源泉供應／浴場需要</small><b>{flowSupply(h).toFixed(1)}／{bathNeed(h).toFixed(1)} 單位</b></div>
            <div><small class="dim">循環比例</small><b>{Math.round(circ * 100)}%</b></div>
            <div><small class="dim">日歸り／貸切（昨日）</small><b>{t2 ? `${money(t2.dayVisit)}／${money(t2.priv)}` : "—"}</b></div>
          </div>
          {springs.length === 0 && <p class="small dim">還沒有源泉。租賃便宜、湧出量小（60 L/分）；掘削貴且可能落空，成功時湧出量大（100–220 L/分）。有源泉才能蓋大浴場、露天風呂與溫泉客房。</p>}
          {springs.map((sp, i) => (
            <div key={i} class="row">
              <span class="small">{SPRINGS[sp.kind].name}（{sp.own ? "自有" : "租賃"}・{sp.flow} L/分・磨耗 {Math.round(sp.wear)}）</span>
              <select value={sp.mode} onChange={(e) => act("setSpring", { i, mode: (e.target as HTMLSelectElement).value })}>
                <option value="flow">かけ流し</option>
                <option value="mix">加水加溫（一半）</option>
                <option value="circ">循環</option>
              </select>
            </div>
          ))}
          {springs.length < MAX_SPRINGS && (
            <div class="row">
              {SITE_SPRINGS[h.site].map((k) => (
                <Btn key={k} small onClick={() => act("leaseSpring", { kind: k }, "已租賃源泉")}>租 {SPRINGS[k].name.split("（")[0]} {money(LEASE_COST)}</Btn>
              ))}
              <Btn small onClick={() => act("drill", {}, "掘削完成（看日誌結果）")}>掘削 {money(DRILL_COST)}（成功率約 65%）</Btn>
            </div>
          )}
          <div class="row">
            <Btn small kind={h.labelFlow ? "primary" : "ghost"} onClick={() => act("setLabel", { flow: !h.labelFlow })}>
              {h.labelFlow ? "✓ 掛著「かけ流し」招牌" : "掛「かけ流し」招牌"}
            </Btn>
            {lie && <Chip tone="red" title="招牌寫かけ流し，實際有循環：每天有被舉報的機率">標示不實！</Chip>}
          </div>
          <div class="row">
            {BATH_IDS.map((b) => (
              <Btn key={b} small disabled={BATHS[b].units > 0 && springs.length === 0} onClick={() => act("buildBath", { bath: b, n: 1 }, `已新增${BATHS[b].name}`)}>
                ＋{BATHS[b].name}（現有 {baths[b] ?? 0}）{money(BATHS[b].cost)}
              </Btn>
            ))}
          </div>
          <div class="row">
            <Btn small kind={h.bathOps?.dayVisit ? "primary" : "ghost"} onClick={() => act("setBathOps", { dayVisit: !h.bathOps?.dayVisit })}>
              {h.bathOps?.dayVisit ? "✓ 日歸り入浴開放中" : "開放日歸り入浴"}
            </Btn>
            <Field label="日歸り價格">
              <input type="number" min={500} max={3000} step={100} value={h.bathOps?.dayPrice ?? 1200} onChange={(e) => act("setBathOps", { dayPrice: Number((e.target as HTMLInputElement).value) })} />
            </Field>
            <Field label="貸切風呂（50 分）">
              <input type="number" min={1500} max={6000} step={500} value={h.bathOps?.privatePrice ?? 3000} onChange={(e) => act("setBathOps", { privatePrice: Number((e.target as HTMLInputElement).value) })} />
            </Field>
          </div>
          <p class="small dim">{SITES[h.site].name}可能出的泉質：{SITE_SPRINGS[h.site].map((k) => SPRINGS[k].name.split("（")[0]).join("、")}。かけ流し要「源泉湧出量 ÷ 25 ≥ 浴場需要」，不夠的只能循環；循環多了水質掉得快、魅力低。浴場太擁擠會壓過夜客滿意度。</p>
        </div>
      </Card>

      <Card title="🍱 餐飲">
        <div class="stack">
          <div class="row">
            <Field label="料理風格" hint="海鮮在海邊、和牛在高級溫泉地才有加成">
              <select value={kit.style} onChange={(e) => act("setKitchen", { style: (e.target as HTMLSelectElement).value })}>
                {(Object.keys(STYLES) as StyleId[]).map((k) => (
                  <option key={k} value={k}>{STYLES[k].name}</option>
                ))}
              </select>
            </Field>
            <Field label="食材來源" hint="在地時令 +8% 成本，頂級直送 +25%">
              <select value={kit.sourcing} onChange={(e) => act("setKitchen", { sourcing: (e.target as HTMLSelectElement).value })}>
                {(Object.keys(SOURCING) as Sourcing[]).map((k) => (
                  <option key={k} value={k}>{SOURCING[k].name}</option>
                ))}
              </select>
            </Field>
            <Field label="本季菜單主題" hint="對上當令月份才有加分">
              <select value={kit.theme ?? ""} onChange={(e) => act("setKitchen", { theme: (e.target as HTMLSelectElement).value })}>
                <option value="">（無）</option>
                {DISHES.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}{d.months ? `（${d.months[0]}–${d.months[d.months.length - 1]} 月）` : ""}</option>
                ))}
              </select>
            </Field>
          </div>
        </div>
      </Card>

      <Card title="👥 員工" right={<Chip>人事 {money(t2?.staffCost ?? 0)}／日（含固定費）</Chip>}>
        <div class="stack">
          <div style="overflow-x:auto">
            <table class="small" style="border-collapse:collapse">
              <thead>
                <tr><th style="text-align:left">職位</th><th>人數</th><th>等級</th><th>今日人力覆蓋</th><th>研修</th></tr>
              </thead>
              <tbody>
                {ROLE_IDS.map((r) => {
                  const st = staff[r];
                  const cover = t2?.cover?.[r];
                  const training = st?.train && st.train.until > day ? COURSES.find((c) => c.id === st.train!.course) : undefined;
                  return (
                    <tr key={r}>
                      <td>{ROLES[r].name}（{money(ROLES[r].wage)}/日）</td>
                      <td style="text-align:center">
                        <input type="number" min={0} max={40} step={0.5} style="width:64px" value={st?.n ?? 0} onChange={(e) => act("hire", { role: r, n: Number((e.target as HTMLInputElement).value) })} />
                      </td>
                      <td style="text-align:center">Lv.{st?.lv ?? 1}</td>
                      <td style="text-align:center">{cover === undefined ? "—" : `${Math.round(cover * 100)}%`}</td>
                      <td>
                        {training ? (
                          <span class="dim">{training.name}（到第 {st!.train!.until} 天）</span>
                        ) : (
                          <select value="" onChange={(e) => { const c = (e.target as HTMLSelectElement).value; if (c) act("train", { role: r, course: c }, "已派去研修"); }}>
                            <option value="">派去研修…</option>
                            {COURSES.filter((c) => c.role === r && !st?.done?.includes(c.id)).map((c) => (
                              <option key={c.id} value={c.id}>{c.name} {money(c.cost)}・{c.days} 天（{c.hint}）</option>
                            ))}
                          </select>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p class="small dim">人手不足 → 服務、整潔、料理分數下滑；半人代表兼職。研修期間該職位少一個人。委任支配人時會自動補人。</p>
        </div>
      </Card>

      <Card title="📋 合規" right={<Chip tone={tone(h.lic?.compliance ?? 90)}>合規 {Math.round(h.lic?.compliance ?? 90)}</Chip>}>
        <div class="stack">
          <p class="small dim">
            成分分析書到期：第 {h.lic?.analysis ?? "—"} 天；最近消防點檢：第 {h.lic?.fire ?? "—"} 天（每半年一次）。合規低時，例行稽查會罰款並停用浴場。
          </p>
          <div class="row">
            <Btn small onClick={() => act("renewLicense", { which: "analysis" }, "已更新成分分析書")}>更新成分分析書 {money(ANALYSIS_COST)}</Btn>
            <Btn small onClick={() => act("renewLicense", { which: "fire" }, "已完成消防點檢")}>消防點檢 {money(FIRE_COST)}</Btn>
          </div>
        </div>
      </Card>
    </>
  );
}
