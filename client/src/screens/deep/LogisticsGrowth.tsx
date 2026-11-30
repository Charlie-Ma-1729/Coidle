// 物流的「成長」分頁：許可階梯 P1–P8、技術樹 12 項、長約（A5）、轉包（A14）。動作都走 ventureAct。
import { useState } from "preact/hooks";
import { worldEntity, type GState } from "@coidle/shared";
import { PERMITS, ROUTE_BY_ID, SHIPPER_BY_ENTITY, VEHICLES, canCarry } from "../../../../shared/src/game/deep/logisticsData";
import { fleetCount, routeUnlocked, shipperUnlocked } from "../../../../shared/src/game/deep/logisticsSim";
import { CONTRACT_DAYS, TECHS, TECH_BY_ID, contractCap, contractOffers, hasTech } from "../../../../shared/src/game/deep/logisticsTech";
import type { LogisticsExt } from "../../../../shared/src/game/deep/logisticsTypes";
import { Btn, Card, Chip } from "../../components/ui";
import { money } from "../../format";

type Act = (a: string, args: Record<string, unknown>, ok: string) => void;
const BRANCH: Record<string, string> = { fleet: "車隊", wh: "倉儲", digital: "數位" };
const nameOf = (entity: string): string => worldEntity(entity)?.name ?? entity.replace(/^[a-z]+:/, "");

export function LogisticsGrowth(props: { v: GState; st: LogisticsExt; level: number; day: number; act: Act }) {
  const { v, st, level, day, act } = props;
  const [days, setDays] = useState<number>(60);
  const next = PERMITS.find((p) => p.to === st.permit + 1);
  const lacks = (p: (typeof PERMITS)[number]): string[] => {
    const out: string[] = [];
    if (level < p.minLevel) out.push(`商場 Lv.${p.minLevel}（現在 ${level}）`);
    if (st.rep < p.minRep) out.push(`信用 ${p.minRep}（現在 ${Math.round(st.rep)}）`);
    if (st.trips < p.minTrips) out.push(`累計 ${p.minTrips.toLocaleString("en-US")} 趟（現在 ${Math.round(st.trips)}）`);
    if (p.minXp && (v.xp[p.minXp.line] ?? 0) < p.minXp.n) out.push(`${p.minXp.line === "freight" ? "貨運" : "倉儲"}專精 ${p.minXp.n}（現在 ${Math.round(v.xp[p.minXp.line] ?? 0)}）`);
    if (p.minTechs && (st.tech?.length ?? 0) < p.minTechs) out.push(`技術 ${p.minTechs} 項（現在 ${st.tech?.length ?? 0}）`);
    if (p.holdDays && day - (st.permitAt ?? day) < p.holdDays) out.push(`持有 P${st.permit} 滿 ${p.holdDays} 天`);
    if (p.noMajor && st.lastMajor !== undefined && st.lastMajor >= (st.permitAt ?? 0)) out.push("持有期間不能有重大事故");
    return out;
  };
  const active = (st.contracts ?? []).filter((c) => c.until > day);
  const cap = contractCap(st.permit);
  const offers = contractOffers(st, (sh) => shipperUnlocked(st, sh), (rid) => !!ROUTE_BY_ID[rid] && routeUnlocked(st, ROUTE_BY_ID[rid]!)).filter((o) => !active.some((c) => c.id === o.id));
  return (
    <>
      <Card title="📜 運輸許可階梯" right={<Chip tone="green">現在 P{st.permit}</Chip>}>
        <div class="stack" data-testid="lg-permits">
          {PERMITS.map((p) => {
            const done = st.permit >= p.to;
            const pending = st.permitUntil?.to === p.to;
            const miss = done ? [] : lacks(p);
            const isNext = next?.to === p.to;
            return (
              <div key={p.to} class="row" style="align-items:flex-start;gap:8px;flex-wrap:wrap">
                <div style="flex:1;min-width:0">
                  <b>P{p.to}　{p.name}</b>　<small class="dim">申請費 {money(p.fee)}、{p.days} 天</small>
                  {!done && !pending && miss.length > 0 && <div class="small dim">條件還差：{miss.join("、")}</div>}
                  {pending && <div class="small">審查中，{Math.max(1, (st.permitUntil?.at ?? day) - day)} 天後核發</div>}
                </div>
                {done ? <Chip tone="green">已取得</Chip> : isNext && !pending ? <Btn small kind={miss.length ? "ghost" : "primary"} onClick={() => act("permit", { to: p.to }, `已送出 P${p.to} 申請`)}>申請</Btn> : pending ? <Chip tone="amber">申請中</Chip> : <Chip>尚未</Chip>}
              </div>
            );
          })}
          <p class="small dim">一階一階申請，不能跳；等待期間事業照常運作。</p>
        </div>
      </Card>
      <Card title="🔬 技術樹" right={<Chip>{st.tech?.length ?? 0}／{TECHS.length} 項{st.techUntil ? `，研發中：${TECH_BY_ID[st.techUntil.id]?.name}` : ""}</Chip>}>
        <div class="stack" data-testid="lg-techs">
          {(["fleet", "wh", "digital"] as const).map((br) => (
            <div key={br} class="stack">
              <b class="small">{BRANCH[br]}</b>
              {TECHS.filter((t) => t.branch === br).map((t) => {
                const got = hasTech(st, t.id);
                const going = st.techUntil?.id === t.id;
                const locked = !!t.permit && st.permit < t.permit;
                return (
                  <div key={t.id} class="row" style="align-items:center;gap:8px;flex-wrap:wrap">
                    <span style="flex:1;min-width:0">{t.name}　<small class="dim">{t.desc}</small></span>
                    {got ? <Chip tone="green">已研發</Chip> : going ? <Chip tone="amber">研發中，{Math.max(1, (st.techUntil?.at ?? day) - day)} 天</Chip> : locked ? <Chip>需 P{t.permit}</Chip> : <Btn small disabled={!!st.techUntil} onClick={() => act("tech", { id: t.id }, `開始研發 ${t.name}`)}>{money(t.cost)}、{t.days} 天</Btn>}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </Card>
      <Card title="🤝 長約" right={<Chip>{active.length}／{cap} 張</Chip>}>
        <div class="stack" data-testid="lg-contracts">
          {cap === 0 && <p class="small dim">要許可 P2 以上才能簽長約。</p>}
          <p class="small dim">保證每天趟數、固定價（×1.1，比最佳公開價低一點）、固定客戶耗運力少 10%、最優先派車；做不到的趟數賠運價 30%，信用下降。長約趟數不再算進公開市場。</p>
          {active.map((c) => (
            <div key={c.id} class="row" style="align-items:center;gap:8px;flex-wrap:wrap">
              <span style="flex:1;min-width:0">{nameOf(c.entity)}・{ROUTE_BY_ID[c.route]?.name}　<small class="dim">每天 {c.jobs} 趟、剩 {c.until - day} 天</small></span>
              <Btn small onClick={() => act("contract", { op: "renew", id: c.id, days }, "已續約")}>續 {days} 天</Btn>
              <Btn small kind="danger" onClick={() => act("contract", { op: "cut", id: c.id }, "已終止")}>終止（違約金）</Btn>
            </div>
          ))}
          {cap > 0 && (
            <>
              <div class="row" style="gap:4px;align-items:center">
                <span class="small dim">期間</span>
                {CONTRACT_DAYS.map((d) => <Btn key={d} small kind={days === d ? "primary" : "ghost"} onClick={() => setDays(d)}>{d} 天</Btn>)}
              </div>
              {offers.length === 0 ? <p class="small dim">沒有可簽的長約：貨主要解鎖、路線要開通。</p> : offers.slice(0, 10).map((o) => (
                <div key={o.id} class="row" style="align-items:center;gap:8px;flex-wrap:wrap">
                  <span style="flex:1;min-width:0">{nameOf(o.entity)}・{ROUTE_BY_ID[o.route]?.name}　<small class="dim">每天 {o.jobs} 趟，信用 {o.minRep}+（{SHIPPER_BY_ENTITY[o.entity]?.payDays ?? 30} 天付款）；要有能載的車</small></span>
                  <Btn small disabled={active.length >= cap || st.rep < o.minRep || !VEHICLES.some((veh) => fleetCount(v, st, veh.id) > 0 && canCarry(veh, ROUTE_BY_ID[o.route]!, SHIPPER_BY_ENTITY[o.entity]!.tags))} onClick={() => act("contract", { op: "sign", id: o.id, days }, "已簽約")}>簽 {days} 天</Btn>
                </div>
              ))}
            </>
          )}
        </div>
      </Card>
      <Card title="🔁 轉包" right={<Chip>{st.permit >= 6 ? `${Math.round((st.outsource ?? 0) * 100)}%` : "需 P6"}</Chip>}>
        <div class="stack" data-testid="lg-outsource">
          <p class="small dim">做不完的單轉給同業，自己賺 10% 價差；同業的品質拖累信用。</p>
          <div class="row" style="gap:4px">
            {[0, 0.25, 0.5, 1].map((o) => <Btn key={o} small disabled={st.permit < 6} kind={(st.outsource ?? 0) === o ? "primary" : "ghost"} onClick={() => act("policy", { outsource: o }, "已設定轉包")}>{Math.round(o * 100)}%</Btn>)}
          </div>
        </div>
      </Card>
    </>
  );
}
