// energy 的專屬畫面（第二期：24 小時價格與發電曲線、場址與機組、今日明細、合約與市場）。設計見 docs/venture-energy.md；框架見 docs/venture-deep-framework.md。
// 送動作：run({ type: "ventureAct", kind: vkey, action: "…", args: {…} }, "已…")。
import { useEffect, useState } from "preact/hooks";
import { EnergyMapView } from "./EnergyMapView";
import { batteryDay, viewOf, type SceneObject } from "./EnergyMapModel";
import { esgGrade, isDown, vppActive } from "../../../../shared/src/game/deep/energyExt";
import { EnergyGridMap } from "./EnergyGridMap";
import { EnergyEventCard, EnergyOps } from "./EnergyOps";
import { BUYERS, SITES, SITE_BY_ID, DEFAULT_BRAND, brandOf } from "../../../../shared/src/game/deep/energyPool";
import { MAX_RANK, RANK_UP, batteryCount, fitPriceNow, ppaQuote, slotsUsed, unitRankBlock } from "../../../../shared/src/game/deep/energyCore";
import { BALANCE, UNIT_NAME, type EnergyDay, type EnergyDeep, type EnergySite, type GenType, type UnitType } from "../../../../shared/src/game/deep/energyTypes";
import { worldEntity } from "@coidle/shared";
import { Btn, Card, Chip } from "../../components/ui";
import { money } from "../../format";
import { run } from "../../store";
import type { DeepSceneProps } from "./index";
import { VTab, useVTab } from "../../components/VTabs";

const RANK_NAMES = ["小規模發電者", ...RANK_UP.map((r) => r.name)];
const entName = (id: string): string => worldEntity(id)?.name ?? id;
const dayOf = (s: { tick: number }): number => Math.floor(((s.tick * 300_000 + 9 * 3_600_000) / 86_400_000));

/** 24 小時曲線：價格折線、發電面積、實際送電長條（純 SVG，沒有伺服器鹽也能畫：資料都是昨日已發生的） */
export function PriceChart({ d }: { d: EnergyDay }) {
  const W = 480;
  const H = 150;
  const px = (h: number): number => 28 + (h / 24) * (W - 36);
  const maxP = Math.max(10, ...d.hours.map((h) => h.spot)) * 1.1;
  const maxG = Math.max(1, ...d.hours.map((h) => h.gen));
  const py = (p: number): number => H - 18 - (p / maxP) * (H - 30);
  const gy = (g: number): number => H - 18 - (g / maxG) * (H - 30);
  const line = d.hours.map((h, i) => `${i === 0 ? "M" : "L"}${px(i + 0.5).toFixed(1)},${py(h.spot).toFixed(1)}`).join(" ");
  const area = `M${px(0)},${H - 18} ${d.hours.map((h, i) => `L${px(i + 0.5).toFixed(1)},${gy(h.gen).toFixed(1)}`).join(" ")} L${px(24)},${H - 18} Z`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="24 小時電價與發電曲線" data-testid="energy-chart">
      <path d={area} fill="rgba(80,200,120,0.25)" />
      {d.hours.map((h, i) => (
        <rect key={i} x={px(i) + 1} y={gy(h.out)} width={(W - 36) / 24 - 2} height={Math.max(0, H - 18 - gy(h.out))} fill="rgba(80,200,120,0.55)" />
      ))}
      <path d={line} fill="none" stroke="#ff7ab8" stroke-width="2" />
      {[0, 6, 12, 18, 24].map((h) => (
        <text key={h} x={px(h)} y={H - 4} font-size="9" text-anchor="middle" fill="currentColor" opacity="0.6">{h}</text>
      ))}
      <text x="2" y="12" font-size="9" fill="#ff7ab8">¥{maxP.toFixed(0)}</text>
      <text x="2" y={H - 20} font-size="9" fill="currentColor" opacity="0.6">0</text>
    </svg>
  );
}

const pct = (x: number): string => `${Math.round(x * 100)}%`;
const kwh = (x: number): string => `${Math.round(x).toLocaleString("en-US")} 度`;

type Brush = "charge" | "discharge" | "idle";
const BRUSH: Record<Brush, { name: string; color: string }> = { charge: { name: "充電", color: "#38bdf8" }, discharge: { name: "放電", color: "#fb923c" }, idle: { name: "清除", color: "rgba(255,255,255,0.08)" } };

/** 在 24 小時電價圖上拖曳塗出蓄電的充放電時段 */
export function DispatchPainter({ site, spot, avg, onSave }: { site: EnergySite; spot: number[]; avg: number; onSave: (c: number[] | null, d: number[] | null) => void }) {
  const bat = site.battery!;
  const plan = batteryDay(site, spot);
  const auto = (): Brush[] => plan.map((h) => h.mode);
  const saved = (): Brush[] => (bat.chargeHours ? spot.map((_, h) => (bat.chargeHours!.includes(h) ? "charge" : bat.dischargeHours?.includes(h) ? "discharge" : "idle")) : auto());
  const [draft, setDraft] = useState<Brush[] | null>(null);
  const [brush, setBrush] = useState<Brush>("charge");
  const cells = draft ?? saved();
  const max = Math.max(1, ...spot);
  const paint = (ev: PointerEvent): void => {
    const box = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    const h = Math.max(0, Math.min(23, Math.floor(((ev.clientX - box.left) / box.width) * 24)));
    const next = [...cells];
    next[h] = brush;
    setDraft(next);
  };
  const hoursOf = (b: Brush): number[] => cells.flatMap((c, h) => (c === b ? [h] : []));
  return (
    <div class="stack" data-testid="dispatch-painter">
      <div class="row">
        <small class="dim">蓄電時段（{bat.chargeHours ? "自訂" : "自動挑最便宜／最貴的時段"}）</small>
        {(Object.keys(BRUSH) as Brush[]).map((b) => (
          <Btn key={b} small kind={brush === b ? "primary" : "ghost"} onClick={() => setBrush(b)}>{BRUSH[b].name}</Btn>
        ))}
      </div>
      <div
        style="display:flex;align-items:flex-end;height:72px;touch-action:none;cursor:crosshair;gap:1px"
        onPointerDown={(ev) => { (ev.currentTarget as HTMLElement).setPointerCapture?.(ev.pointerId); paint(ev); }}
        onPointerMove={(ev) => { if (ev.buttons & 1) paint(ev); }}
      >
        {cells.map((c, h) => (
          <div key={h} title={`${h} 點 ¥${(spot[h] ?? 0).toFixed(1)}`} style={`flex:1;height:100%;position:relative;background:${BRUSH[c].color}`}>
            <div style={`position:absolute;bottom:0;left:0;right:0;height:${Math.max(2, ((spot[h] ?? 0) / max) * 70)}px;background:${(spot[h] ?? 0) > avg ? "#f87171" : "#4ade80"};opacity:0.75`} />
          </div>
        ))}
      </div>
      <div class="row between small dim"><span>0</span><span>6</span><span>12</span><span>18</span><span>24</span></div>
      <div class="row">
        <Btn small kind="primary" disabled={!draft} onClick={() => { onSave(hoursOf("charge"), hoursOf("discharge")); setDraft(null); }}>套用這個時段表</Btn>
        <Btn small kind="ghost" disabled={!bat.chargeHours && !draft} onClick={() => { if (bat.chargeHours) onSave(null, null); setDraft(null); }}>改回自動</Btn>
      </div>
    </div>
  );
}

export function EnergyScene({ s, v, vkey }: DeepSceneProps) {
  const st = v.deep?.energy as EnergyDeep | undefined;
  const [pick, setPick] = useState<string>("");
  const tab = useVTab() || "map";
  const nowHour = (((s.tick * 300_000 + 9 * 3_600_000) % 86_400_000) / 3_600_000);
  const [hourF, setHourF] = useState<number>(nowHour);
  const [playing, setPlaying] = useState(true);
  const [siteIdx, setSiteIdx] = useState(0);
  const [obj, setObj] = useState<SceneObject | null>(null);
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setHourF((x) => (x + 0.12) % 24), 100);
    return () => clearInterval(id);
  }, [playing]);
  const act = (action: string, args: Record<string, unknown>, ok: string) => run({ type: "ventureAct", kind: vkey, action, args }, ok);
  if (!st) return <Card title="⚡ 電廠"><p class="small dim">這間電力事業目前是簡易經營，沒有逐小時明細。</p></Card>;
  const day = dayOf(s);
  const d = st.last;
  const next = RANK_UP[st.rank];
  const owned = new Set(st.sites.map((x) => x.pool));
  const cash = v.cash ?? s.funds;
  const e = st;
  const siteCapex = (site: EnergySite, type: UnitType): number => {
    const def = SITE_BY_ID[site.pool]!;
    return Math.round(BALANCE.unit[type].capex * (brandOf(DEFAULT_BRAND[type])?.capex ?? 1) * (def.capexMult ?? 1));
  };
  const siteMax = BALANCE.sitesByRank[st.rank] ?? 1;
  /** 這個場址現在不能再加蓋某種機組的原因；null＝可以 */
  const unitWhy = (site: EnergySite, type: UnitType): string | null => {
    const locked = unitRankBlock(type, st.rank);
    if (locked) return `rank ${type === "wind" ? 2 : type === "geo" ? 5 : type === "battery" ? 3 : 1}`;
    if (type === "battery") return batteryCount(site) >= BALANCE.batMax ? `最多 ${BALANCE.batMax} 組` : null;
    if (slotsUsed(site) >= SITE_BY_ID[site.pool]!.slots) return "槽位已滿";
    if (st.rank === 0 && slotsUsed(site) >= BALANCE.rank0MaxUnits) return `rank 0 最多 ${BALANCE.rank0MaxUnits} 組`;
    return null;
  };
  const shown = st.sites[Math.min(siteIdx, st.sites.length - 1)];
  const view = viewOf(st.last, day);
  const objPanel = (): preact.JSX.Element | null => {
    if (!obj || !shown) return null;
    const units = shown.units.filter((u) => u.type === obj).reduce((n, u) => n + u.n, 0);
    const bat = obj === "battery" ? shown.battery : undefined;
    return (
      <div class="stack" data-testid="scene-object" style="border:1px solid var(--line, #3334);border-radius:8px;padding:8px">
        <div class="row between">
          <b>{UNIT_NAME[obj]} ×{bat ? bat.n : units}</b>
          <Btn small kind="ghost" onClick={() => setObj(null)}>關閉</Btn>
        </div>
        <small class="dim">場址磨耗 {pct(shown.wear ?? 0)}{isDown(st, shown, day) ? "・停機中" : ""}{bat ? `・健康度 ${pct(bat.soh)}・${({ idle: "閒置", arb: "套利", shift: "移位" } as const)[bat.mode]}` : ""}</small>
        <div class="row">
          <Btn small kind="ghost" disabled={!!unitWhy(shown, obj)} onClick={() => act("unitBuild", { site: shown.id, type: obj, n: 1 }, `已下單：${UNIT_NAME[obj]} ×1`)}>加蓋 ×1 {unitWhy(shown, obj) ?? money(siteCapex(shown, obj))}</Btn>
          <Btn small kind="ghost" disabled={(shown.wear ?? 0) <= 0} onClick={() => act("maintDo", { site: shown.id, depth: "minor" }, "已安排小修")}>小修</Btn>
          {bat && (["idle", "arb", "shift"] as const).map((m) => (
            <Btn key={m} small kind={bat.mode === m ? "primary" : "ghost"} onClick={() => act("setDispatch", { site: shown.id, mode: m }, "已設定蓄電模式")}>{{ idle: "閒置", arb: "套利", shift: "移位" }[m]}</Btn>
          ))}
        </div>
        {bat && bat.mode !== "idle" && <DispatchPainter site={shown} spot={view.spot} avg={view.avg} onSave={(c, d) => act("setDispatch", { site: shown.id, chargeHours: c, dischargeHours: d }, c ? "已套用自訂時段" : "已改回自動")} />}
      </div>
    );
  };
  const mapView = (
    <Card title="🏭 發電場" right={<Chip tone="dim">{String(Math.floor(hourF)).padStart(2, "0")}:{String(Math.floor((hourF % 1) * 60)).padStart(2, "0")}・{d ? "重播昨日" : "預覽今日天氣"}</Chip>}>
      <div class="stack">
        {st.sites.length > 1 && (
          <div class="row">
            {st.sites.map((x, i) => (
              <Btn key={x.id} small kind={i === Math.min(siteIdx, st.sites.length - 1) ? "primary" : "ghost"} onClick={() => setSiteIdx(i)}>{SITE_BY_ID[x.pool]?.name ?? x.id}</Btn>
            ))}
          </div>
        )}
        <EnergyMapView sites={st.sites} siteIndex={siteIdx} last={st.last} today={day} hourF={hourF} ev={st.ev?.id} down={shown ? isDown(st, shown, day) : false} onPick={setObj} esg={esgGrade(st) === "A" || esgGrade(st) === "AA"} vpp={vppActive(st)} supply={!!st.supply} />
        {objPanel()}
        <div class="row">
          <Btn small kind="ghost" onClick={() => setPlaying(!playing)}>{playing ? "⏸ 暫停" : "▶ 播放"}</Btn>
          <input type="range" min="0" max="23.9" step="0.1" value={hourF} style="flex:1" aria-label="一天中的時間" onInput={(ev) => { setPlaying(false); setHourF(Number((ev.currentTarget as HTMLInputElement).value)); }} />
        </div>
        <small class="dim">單一場址的詳細畫面：太陽能板依日照亮起、風機依風速轉動（颱風停機）、蓄電貨櫃燈號與電量、電線光點顏色＝當小時電價（綠＜均價、黃≈、紅＞）。紅色警示燈＝颱風或棄電。點設備可以直接操作；待處理的事件會演在畫面上。</small>
      </div>
    </Card>
  );
  return (
    <>
      {tab === "map" && <EnergyEventCard st={st} day={day} act={act} />}
      <VTab id="map">
        <EnergyGridMap st={st} day={day} minute={nowHour * 60} act={act} />
        {mapView}
      </VTab>
      {!["map", "ops", "report"].includes(tab) ? null : tab === "ops" ? (
        <EnergyOps st={st} day={day} cash={cash} act={act} />
      ) : tab === "map" ? (
        <Card title="⚡ 電廠" right={<Chip tone="cyan">{RANK_NAMES[st.rank] ?? "—"}（rank {st.rank}）</Chip>}>
          <div class="kv-grid">
            <div><small class="dim">事業現金</small><b>{money(cash)}</b></div>
            <div><small class="dim">昨日發電</small><b>{d ? kwh(d.genTotal) : "—"}</b></div>
            <div><small class="dim">昨日營收</small><b>{d ? money(d.revenue) : "—"}</b></div>
            <div><small class="dim">電價</small><b>{d ? `¥${d.spotAvg.toFixed(1)}` : "—"}</b></div>
          </div>
          <small class="dim">場址、機組與合約的設定在「場址合約」。</small>
        </Card>
      ) : (<>
      <Card title="⚡ 電廠" right={<Chip tone="cyan">{RANK_NAMES[st.rank] ?? "—"}（rank {st.rank}）</Chip>}>
        <div class="stack">
          <div class="kv-grid">
            <div><small class="dim">事業現金</small><b>{money(cash)}</b></div>
            <div><small class="dim">能源信用</small><b>{Math.round(st.rep)}</b></div>
            <div><small class="dim">累計發電</small><b>{kwh(st.stats.genKWh)}</b></div>
            <div><small class="dim">損益基礎累計</small><b>{money(st.accProfit)}</b></div>
          </div>
          {next ? (
            <div class="row">
              <small class="dim" style="flex:1">升級到「{next.name}」：{next.need}，費用 {money(next.cost)}</small>
              <Btn small kind="primary" onClick={() => act("rankUp", {}, "已升級資格")}>升級資格</Btn>
            </div>
          ) : (
            <small class="dim">已是目前最高資格（rank {MAX_RANK}）。</small>
          )}
        </div>
      </Card>

      <Card title="昨日明細與 24 小時曲線" right={d ? <Chip tone="dim">粉線＝電價、綠＝發電／送電</Chip> : undefined}>
        {d ? (
          <div class="stack">
            <PriceChart d={d} />
            <div class="kv-grid">
              <div><small class="dim">發電</small><b>{kwh(d.genTotal)}</b></div>
              <div><small class="dim">營收</small><b>{money(d.revenue)}</b></div>
              <div><small class="dim">現金成本</small><b>{money(d.cashCost)}</b></div>
              <div><small class="dim">折舊（非現金）</small><b>{money(d.depr)}</b></div>
              <div><small class="dim">平均電價</small><b>¥{d.spotAvg.toFixed(1)}</b></div>
              <div><small class="dim">捕獲價</small><b>¥{d.captureAvg.toFixed(1)}（{d.spotAvg > 0 ? pct(d.captureAvg / d.spotAvg) : "—"}）</b></div>
              <div><small class="dim">棄電</small><b>{kwh(d.curtailed)}</b></div>
              <div><small class="dim">容量因數</small><b>{pct(d.cf)}</b></div>
              <div><small class="dim">度電成本</small><b>¥{d.lcoe.toFixed(1)}</b></div>
            </div>
            {d.rev && (
              <p class="small dim">
                營收：市場 {money(d.rev.market)}　FIT {money(d.rev.fit)}　FIP 補貼 {money(d.rev.fip)}　PPA {money(d.rev.ppa)}
                {d.certs ? `　新增非化石証書 ${kwh(d.certs)}` : ""}
              </p>
            )}
            {d.genTotal === 0 && <p class="small dim">昨天沒有發電：機組可能還在施工、場址還在許可期，或今天以前沒有任何機組。</p>}
          </div>
        ) : (
          <p class="small dim">還沒有結算過；先申請場址、蓋機組，明天就有日報與曲線。</p>
        )}
      </Card>

      <Card title="場址與機組" right={<Chip tone={st.sites.length >= siteMax ? "amber" : "dim"}>場址 {st.sites.length}／{siteMax}</Chip>}>
        <div class="stack">
          {st.sites.length === 0 && <p class="small dim">還沒有場址。從下面的清單申請第一個場址（rank 0 只有 1 個場址、太陽能最多 4 組）。</p>}
          {st.sites.map((site) => {
            const def = SITE_BY_ID[site.pool]!;
            const permitting = day < site.permit.doneDay;
            const bat = site.battery;
            return (
              <div key={site.id} class="stack" style="border-top:1px solid var(--line, #3334);padding-top:8px">
                <div class="row between">
                  <b>{def.name}</b>
                  <span class="small dim">{def.area}　槽位 {slotsUsed(site)}／{def.slots}　{permitting ? `許可中（還有 ${site.permit.doneDay - day} 天）` : "已可開工"}</span>
                </div>
                <div class="small dim">
                  併網：{["低壓", "高壓", "特別高壓", "送電幹線"][site.grid.tier]}（上限 {BALANCE.gridCap[site.grid.tier]} 度／小時）{site.grid.firm ? "・確定接續" : "・可能被出力抑制"}
                  {site.grid.pending ? `　→ 申請中（${site.grid.pending.ready - day} 天後生效）` : ""}
                </div>
                <div class="row">
                  {site.units.map((u) => (
                    <Chip key={`${u.type}-${u.brand}-${u.since}`} tone="green" title={entName(u.brand)}>{UNIT_NAME[u.type]} ×{u.n}（{day - u.since} 天）</Chip>
                  ))}
                  {bat && <Chip tone="cyan">蓄電 ×{bat.n}・{({ idle: "閒置", arb: "套利", shift: "移位" } as const)[bat.mode]}・SOH {pct(bat.soh)}</Chip>}
                  {site.builds.map((b, i) => (
                    <Chip key={i} tone="amber">施工：{UNIT_NAME[b.type]} ×{b.n}（剩 {Math.max(0, b.done - day)} 天・{pct(b.paid / b.total)} 已付{b.stalled ? `・停工 ${b.stalled} 天` : ""}）</Chip>
                  ))}
                </div>
                <div class="row">
                  {[...def.allow, "battery" as const].map((ty) => (
                    <Btn key={ty} small kind="ghost" disabled={!!unitWhy(site, ty)} onClick={() => act("unitBuild", { site: site.id, type: ty, n: 1 }, `已下單：${UNIT_NAME[ty]} ×1`)}>
                      ＋{UNIT_NAME[ty]} {unitWhy(site, ty) ?? money(siteCapex(site, ty))}
                    </Btn>
                  ))}
                </div>
                <div class="row">
                  <small class="dim">賣電</small>
                  {(["market", "fit", "fip"] as const).map((r) => (
                    <Btn key={r} small kind={site.route === r ? "primary" : "ghost"} disabled={r === "fip" && st.rank < 3} onClick={() => act("setRoute", { site: site.id, route: r }, "已設定賣電制度")}>
                      {{ market: "市場", fit: `FIT ¥${fitPriceNow(def.allow[0] as GenType, day).toFixed(1)}`, fip: st.rank < 3 ? "FIP（rank 3）" : "FIP" }[r]}
                    </Btn>
                  ))}
                  <small class="dim">併網</small>
                  {([1, 2, 3] as const).map((t) => (
                    <Btn key={t} small kind="ghost" disabled={st.rank < t || (site.grid.tier >= t && site.grid.firm)} onClick={() => act("gridApply", { site: site.id, tier: t, firm: true }, "已申請併網升級")}>
                      {["", "高壓", "特高壓", "幹線"][t]}（{st.rank < t ? `rank ${t}` : "確定接續"}）
                    </Btn>
                  ))}
                </div>
                {bat && bat.mode !== "idle" && <DispatchPainter site={site} spot={view.spot} avg={view.avg} onSave={(c, d) => act("setDispatch", { site: site.id, chargeHours: c, dischargeHours: d }, c ? "已套用自訂時段" : "已改回自動")} />}
                {bat && (
                  <div class="row">
                    <small class="dim">蓄電</small>
                    {(["idle", "arb", "shift"] as const).map((m) => (
                      <Btn key={m} small kind={bat.mode === m ? "primary" : "ghost"} onClick={() => act("setDispatch", { site: site.id, mode: m }, "已設定蓄電模式")}>
                        {{ idle: "閒置", arb: "套利（低價充、高價放）", shift: "移位（吃棄電與低價）" }[m]}
                      </Btn>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </Card>

      <Card title="申請新場址" right={<Chip tone={st.sites.length >= siteMax ? "amber" : "dim"}>場址 {st.sites.length}／{siteMax}</Chip>}>
        <div class="stack">
          <p class="small dim">可持有的場址數看電氣事業資格：現在 rank {st.rank} 最多 {siteMax} 個{st.sites.length >= siteMax ? "，要升級資格才能再申請" : ""}。發電機組佔場址槽位{st.rank === 0 ? `（rank 0 每場址最多 ${BALANCE.rank0MaxUnits} 組）` : ""}，蓄電另計、每場址最多 {BALANCE.batMax} 組。</p>
          {SITES.filter((x) => !owned.has(x.id)).map((x) => {
            const blocked = x.rank > st.rank || st.sites.length >= (BALANCE.sitesByRank[st.rank] ?? 1);
            return (
              <div key={x.id} class="row">
                <span style="flex:1">
                  {x.name}　<small class="dim">{x.area}・{x.allow.map((t) => UNIT_NAME[t]).join("／")}・{x.slots} 槽・土地 {money(x.land)}・許可 {x.permitDays} 天{x.rank > 0 ? `・需 rank ${x.rank}` : ""}</small>
                </span>
                <Btn small kind="ghost" disabled={blocked} onClick={() => { setPick(x.id); act("siteApply", { pool: x.id }, `已申請：${x.name}`); }}>
                  申請 {pick === x.id ? "…" : ""}
                </Btn>
              </div>
            );
          })}
        </div>
      </Card>

      <Card title="合約與市場" right={<Chip tone="dim">証書 {kwh(e.certs?.held ?? 0)}</Chip>}>
        <div class="stack">
          {(e.contracts ?? []).map((c) => (
            <div key={c.id} class="row small">
              <span style="flex:1">{entName(c.buyer)}　{SITE_BY_ID[c.site]?.name}　占 {pct(c.share)}・¥{c.price.toFixed(1)}／度・還有 {Math.max(0, c.end - day)} 天</span>
            </div>
          ))}
          {(e.contracts ?? []).length === 0 && <p class="small dim">還沒有 PPA。簽約後，這個場址一部分發電量按固定價賣給企業買家（價格期望略低於市價：買的是確定性，不是便宜）。</p>}
          {BUYERS.map((b) => {
            const site = st.sites.find((x) => x.units.length > 0);
            const q = site ? ppaQuote(b.entity, site, day, b.minTerm) : null;
            return (
              <div key={b.entity} class="row">
                <span style="flex:1">{entName(b.entity)}　<small class="dim">信用 {b.credit}・最短 {b.minTerm} 天・{b.note}{q ? `・報價 ¥${q.toFixed(1)}` : ""}</small></span>
                <Btn small kind="ghost" disabled={!site || st.rank < b.rank} onClick={() => act("ppaSign", { site: site!.id, buyer: b.entity, share: 0.3, term: b.minTerm }, `已簽 PPA：${entName(b.entity)}`)}>
                  簽 30%{st.rank < b.rank ? `（rank ${b.rank}）` : ""}
                </Btn>
              </div>
            );
          })}
          <div class="row">
            <small class="dim">日前競標（市場部分，手續費 ¥{BALANCE.daFee}／度；報多了缺額要付 {BALANCE.imbalanceMult} 倍現貨）</small>
            {[0, 0.5, 0.8].map((p) => (
              <Btn key={p} small kind={(e.bid?.share ?? 0) === p ? "primary" : "ghost"} onClick={() => act("bidSet", { share: p, floor: 0 }, "已設定日前競標")}>{p === 0 ? "不報" : pct(p)}</Btn>
            ))}
          </div>
          <div class="row">
            <small class="dim" style="flex:1">非化石証書：再生能源發出的電會累積，賣出換現金。</small>
            <Btn small kind="ghost" disabled={(e.certs?.held ?? 0) <= 0} onClick={() => act("certSell", { qty: "all" }, "已賣出証書")}>全部賣出</Btn>
          </div>
        </div>
      </Card>
      </>)}
    </>
  );
}
