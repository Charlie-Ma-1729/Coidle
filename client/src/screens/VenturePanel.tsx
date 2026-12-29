import { assetBuyCost } from "@coidle/shared";
import { Coming } from "../components/Coming";
import { deepOf, isPlaceAsset, ymdOfDay, talentAppraisal, APPRAISAL_RATE } from "@coidle/shared";
import { CASE_BY_ID, TENDER_KINDS } from "@coidle/shared";
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { dayOfTick, instanceName, orderedOf, type GMetric, type GState, type MallFx, type PublicMallState, type VentureSpec } from "@coidle/shared";
import { Btn, Card, Chip, Field } from "../components/ui";
import { money } from "../format";
import { DistressNotice } from "../components/DistressNotice";
import { BranchOpener, OpsPlaces } from "./ops/OpsBoard";
import { run } from "../store";
import { DEEP_SCENES, GAME_KINDS } from "./deep";
import { TenderPanel } from "./TenderCard";
import { VentureGame } from "./VentureGame";
import { VENTURE_TABS, VTab, VTabs } from "../components/VTabs";

const fmtMetric = (m: GMetric, v: number | undefined): string => {
  if (v === undefined) return "—";
  switch (m.fmt) {
    case "pct":
      return `${Math.round(v * 100)}%`;
    case "x2":
      return `${v.toFixed(2)}×`;
    case "dec1":
      return v.toFixed(1);
    case "yen":
      return money(v);
    default:
      return Math.round(v).toLocaleString("en-US");
  }
};

/** 對商場的影響，寫成白話（只列有效果的） */
function fxLines(fx: MallFx): string[] {
  const out: string[] = [];
  if (fx.purchaseMult !== undefined && fx.purchaseMult < 0.9999) out.push(`進貨運費 −${((1 - fx.purchaseMult) * 100).toFixed(1)}%`);
  if (fx.spoilMult !== undefined && fx.spoilMult < 0.9999) out.push(`囤貨損耗 −${Math.round((1 - fx.spoilMult) * 100)}%`);
  if (fx.utilityMult !== undefined && fx.utilityMult < 0.9999) out.push(`水電費 −${Math.round((1 - fx.utilityMult) * 100)}%`);
  if (fx.touristTraffic !== undefined && fx.touristTraffic > 1.0001) out.push(`觀光客 +${((fx.touristTraffic - 1) * 100).toFixed(1)}%`);
  if (fx.localTraffic !== undefined && fx.localTraffic < 0.9999) out.push(`在地客 −${((1 - fx.localTraffic) * 100).toFixed(1)}%（看板太吵）`);
  return out;
}

/** 通用事業面板：資產、報價、專攻、事件、成果。階段 4 的四個事業共用，內容全來自規格 */
export function VenturePanel({ s, spec, v, vkey, extra, special, onBack }: { s: PublicMallState; spec: VentureSpec; v: GState; vkey?: string; extra?: ComponentChildren; special?: ComponentChildren; onBack?: () => void }) {
  const key = vkey ?? spec.kind;
  const [target, setTarget] = useState<Record<string, number>>({});
  // 現有＋下單中；輸入框填的是總量
  const have = (id: string): number => (v.assets[id] ?? 0) + orderedOf(v, `a:${id}`);
  const day = dayOfTick(s.tick);
  const ev = v.event ? spec.events.find((e) => e.id === v.event!.id) : undefined;
  const last = v.last;
  const month30 = v.hist.reduce((a, r) => a + r.revenue - r.cost, 0);
  let cost = 0;
  let refund = 0;
  for (const a of spec.assets) {
    const want = target[a.id] ?? have(a.id);
    const cur = have(a.id);
    if (want > cur) cost += assetBuyCost(a, cur, want);
    else refund += (cur - want) * a.cost * a.refund;
  }
  const changed = spec.assets.some((a) => (target[a.id] ?? have(a.id)) !== have(a.id));
  const fx = fxLines(spec.fx ? spec.fx(v, s.level) : {});
  const slump = v.slump && v.slump.until > day ? v.slump : null;
  const Scene = DEEP_SCENES[spec.kind];
  // 整頁畫面的事業：下面這些共用卡片交給場景收進自己的面板
  const game = GAME_KINDS.has(spec.kind) && !!(v.deep as Record<string, unknown> | undefined)?.[spec.kind];
  const eventCard = (
    <>
      <GovSigns s={s} kind={key.split("#")[0]!} day={day} />
      {ev && (
        <Card title={`${ev.icon} ${ev.title}`} right={<Chip tone="amber">要處理</Chip>}>
          <div class="stack">
            <p class="small dim">{ev.text}　沒處理的話，期限到了會自動採預設選項。</p>
            {ev.options.map((o) => (
              <Btn key={o.id} small kind={o.id === ev.defaultOption ? "ghost" : "primary"} onClick={() => run({ type: "resolveVentureEvent", kind: key, optionId: o.id }, "已處理")}>
                {o.label}　<span class="small dim">{o.hint}{o.id === ev.defaultOption ? "（預設）" : ""}</span>
              </Btn>
            ))}
          </div>
        </Card>
      )}
    </>
  );
  // 整頁畫面裡資產在各自的店面買賣（外食、製藥、科技有自己的建置卡；金融用下面這張）
  const split = !!(game && onBack) && ["food", "pharma", "tech", "finance"].includes(spec.kind);
  const hasBoss = split && spec.kind !== "finance";
  // 這些事業的設施在自己的房間／地圖裡買賣，帳本不再放第二份（多數伺服器本來就不收）
  const ownControls = !!(v.deep as Record<string, unknown> | undefined)?.[spec.kind] && (!!deepOf(spec.kind)?.lockLegacyAssets || spec.kind === "logistics" || spec.kind === "hotel");
  const only = (ids?: string[]) => spec.assets.filter((a) => !ids || ids.includes(a.id));
  const adjust = (ids?: string[]) => (
      <Card title="調整規模">
        <div class="stack">
          <div class="row">
            {only(ids).map((a) => (
              <Coming key={`c-${a.id}`} v={v} slot={`a:${a.id}`} day={day} />
            ))}
          </div>
          <div class="row">
            {only(ids).map((a) => {
              const max = a.max(s.level);
              if (isPlaceAsset(a.id))
                return (
                  <Field key={a.id} label={`${a.name} ${have(a.id)}／${max}`} hint={a.hint}>
                    <BranchOpener v={v} asset={a.id} name={a.name} cost={a.cost} disabled={have(a.id) >= max ? `最多 ${max}` : null} onOpen={(station) => run({ type: "ventureOps", kind: key, station, assets: { [a.id]: (v.assets[a.id] ?? 0) + 1 } }, `已新增${a.name}`)} />
                    <Btn small kind="ghost" disabled={have(a.id) <= 0} onClick={() => run({ type: "ventureOps", kind: key, assets: { [a.id]: have(a.id) - 1 } }, `已收掉一${a.unit}${a.name}`)}>
                      收掉最後開的一{a.unit}（退 {Math.round(a.refund * 100)}%）
                    </Btn>
                  </Field>
                );
              return (
                <Field key={a.id} label={`${a.name}（最多 ${max}）`} hint={a.hint}>
                  <input
                    type="number"
                    min={0}
                    max={max}
                    step={1}
                    value={target[a.id] ?? have(a.id)}
                    onInput={(e) => setTarget({ ...target, [a.id]: Math.max(0, Math.min(max, Math.round(Number((e.target as HTMLInputElement).value) || 0))) })}
                  />
                </Field>
              );
            })}
          </div>
          <p class="small dim">
            新增一{only(ids).map((a) => `${a.unit}${a.name} ${money(a.cost)}（賣出拿回 ${Math.round(a.refund * 100)}%）`).join("、")}。
            {changed ? `這次要花 ${money(cost)}${refund > 0 ? `、拿回 ${money(refund)}` : ""}。` : ""}
          </p>
          <Btn kind="primary" disabled={!changed || s.funds < cost} onClick={() => run({ type: "ventureOps", kind: key, assets: target }, "已調整")}>
            套用（淨 {money(cost - refund)}）
          </Btn>
        </div>
      </Card>
  );
  // 有政府標案的事業：整頁畫面裡標案自己一頁（功能列的「標案」）
  const tenderPage = !!(game && onBack) && (TENDER_KINDS as string[]).includes(spec.kind);
  const manage = (
    <>
      <Card title="報價與專攻">
        <div class="stack">
          {spec.prices.length > 0 && spec.kind !== "keiba" && (
            <div class="row">
              {spec.prices.map((p) => (
                <Field key={p.id} label={p.label} hint={p.hint}>
                  <span class="kv-num">
                    <input type="number" inputMode="numeric" min={70} max={150} step={1} value={Math.round((v.prices[p.id] ?? 1) * 100)} onChange={(e) => run({ type: "ventureOps", kind: key, prices: { [p.id]: Math.min(150, Math.max(70, Math.round(Number((e.target as HTMLInputElement).value) || 100))) / 100 } }, "已更新")} />
                    ％
                  </span>
                </Field>
              ))}
            </div>
          )}
          <div class="row">
            <Btn small kind={!v.focus ? "primary" : "ghost"} onClick={() => run({ type: "ventureOps", kind: key, focus: "none" }, "專攻已更新")}>
              不專攻
            </Btn>
            {spec.lines.map((l) => (
              <Btn key={l.id} small kind={v.focus === l.id ? "primary" : "ghost"} onClick={() => run({ type: "ventureOps", kind: key, focus: l.id }, "專攻已更新")}>
                專攻{l.name}（經驗 {Math.floor(v.xp[l.id] ?? 0)}）
              </Btn>
            ))}
          </div>
          <p class="small dim">專攻線單價最多 +12%；多線並行不專攻會打 94 折。</p>
        </div>
      </Card>
      {!(game && onBack) && <TenderPanel s={s} v={v} vkey={key} kind={spec.kind} />}
    </>
  );
  const common = (
    <>
      {/* 整頁畫面的事件卡收在總覽，由「下一步」帶過去 */}
      {game && spec.kind !== "talent" && onBack ? <VTab id="sum">{eventCard}</VTab> : eventCard}
      <VTab id="sum">
      <Card title={`${spec.icon} ${instanceName(spec, key, v)}`} right={<span class="row" style={{ gap: 4 }}>{v.jv && <Chip tone="cyan" title={`夥伴出資 ${Math.round(v.jv.share * 100)}%：利潤分給夥伴，現金不能轉出`}>🤝 與「{v.jv.partnerName}」合資</Chip>}<Chip tone={month30 >= 0 ? "green" : "red"}>近 {v.hist.length} 天 {money(month30)}</Chip></span>}>
        <div class="stack">
          <div class="kv-grid">
            {spec.assets.map((a) => (
              <div key={a.id}>
                <small class="dim">{a.name}</small>
                <b>
                  {v.assets[a.id] ?? 0} {a.unit}
                </b>
              </div>
            ))}
            <div>
              <small class="dim">累計損益（含開辦費）</small>
              <b>{money(v.profit)}</b>
            </div>
          </div>
          {spec.kind === "talent" && (
            <p class="small" data-testid="appraisal">
              事務所評價（集團 IPO 估值）：<b>{money(talentAppraisal(s))}</b>
              <br />
              <small class="dim">藝人簽約金估價的 {Math.round(APPRAISAL_RATE * 100)}%，計入集團股權估值（不能領出）。</small>
            </p>
          )}
          {last && (
            <>
              <div class="kv-grid">
                {spec.metrics.map((m) => (
                  <div key={m.id}>
                    <small class="dim">{m.label}</small>
                    <b>{fmtMetric(m, last.m[m.id])}</b>
                  </div>
                ))}
              </div>
              {spec.kind !== "talent" && (
                <p class="small">
                  昨天：營收 {money(last.revenue)}、成本 {money(last.cost)}，淨 {money(last.revenue - last.cost)}。
                </p>
              )}
            </>
          )}
          {v.hist.length > 0 && (
            <details data-testid="income-history" open={spec.kind === "talent"}>
              <summary class="small">📈 近 {v.hist.length} 天收支</summary>
              <div style={{ maxHeight: "240px", overflowY: "auto" }}>
                <table class="lg-table">
                  <thead>
                    <tr>
                      <th class="l">日期</th>
                      <th>營收</th>
                      <th>成本</th>
                      <th>淨利</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...v.hist].reverse().map((r) => (
                      <tr key={r.day}>
                        <td class="l">
                          {ymdOfDay(r.day).m}/{ymdOfDay(r.day).d}
                        </td>
                        <td>{money(r.revenue)}</td>
                        <td>{money(r.cost)}</td>
                        <td>{money(r.revenue - r.cost)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
          {slump && <p class="small">{slump.mult >= 1 ? `📈 檔期加成中（×${slump.mult}，到第 ${slump.until} 天前）` : `⚠️ 業績受影響中（×${slump.mult}，到第 ${slump.until} 天前）`}</p>}
          <p class="small dim">
            {spec.season(day)}
          </p>
          {fx.length > 0 && <p class="small dim">對商場的影響：{fx.join("、")}</p>}
        </div>
      </Card>
      {!split && !ownControls && spec.kind !== "keiba" && spec.assets.length > 0 && adjust()}
      {!hasBoss && !spec.unique && spec.kind !== "talent" && manage}
      {extra}
      </VTab>
      {tenderPage && spec.kind !== "talent" && <VTab id="tender"><TenderPanel s={s} v={v} vkey={key} kind={spec.kind} /></VTab>}
      {hasBoss && (
        <VTab id="boss">
          {manage}
        </VTab>
      )}
      {spec.kind === "finance" && split && (
        <>
          <VTab id="branch">{adjust(["branch"])}</VTab>
          <VTab id="card">{adjust(["center"])}</VTab>
          <VTab id="broker">{adjust(["broker"])}</VTab>
        </>
      )}
    </>
  );
  const notice = (
    <>
      <DistressNotice v={v} day={day} />
    </>
  );
  if (game && Scene && spec.kind === "talent")
    return (
      <>
        {notice}
        <OpsPlaces s={s} v={v} vkey={key}><Scene s={s} spec={spec} v={v} vkey={key} common={common} manage={manage} special={special} tender={tenderPage ? <TenderPanel s={s} v={v} vkey={key} kind={spec.kind} /> : undefined} onBack={onBack} /></OpsPlaces>
      </>
    );
  if (game && Scene && onBack)
    return (
      <>
        {notice}
        <VentureGame s={s} spec={spec} title={instanceName(spec, key, v)} v={v} vkey={key} onBack={onBack}>
          <OpsPlaces s={s} v={v} vkey={key}><Scene s={s} spec={spec} v={v} vkey={key} /></OpsPlaces>
          {common}
        </VentureGame>
      </>
    );
  return (
    <>
    {notice}
    <VTabs vkey={key} tabs={(v.deep as Record<string, unknown> | undefined)?.[spec.kind] ? VENTURE_TABS[spec.kind] : undefined}>
      {Scene && <OpsPlaces s={s} v={v} vkey={key}><Scene s={s} spec={spec} v={v} vkey={key} /></OpsPlaces>}
      {common}
    </VTabs>
    </>
  );
}

/** 場景上方的政府看板：這個事業拿到的指定／特許、正在進行的公共建設 */
function GovSigns({ s, kind, day }: { s: { govCases?: { id: string; from: number; until: number }[]; govBuilding?: string }; kind: string; day: number }) {
  const mine = (s.govCases ?? []).filter((h) => day >= h.from && day <= h.until).map((h) => CASE_BY_ID[h.id]).filter((c) => !!c && !!c.needs?.some((k) => k === kind));
  if (mine.length === 0 && !s.govBuilding) return null;
  return (
    <div class="gov-signs">
      {mine.map((c) => (
        <span class="gov-sign" key={c!.id}>
          🏛️ {c!.name}指定事業者
        </span>
      ))}
      {s.govBuilding && <span class="gov-sign works">🏗️ {s.govBuilding} 工事中</span>}
    </div>
  );
}
