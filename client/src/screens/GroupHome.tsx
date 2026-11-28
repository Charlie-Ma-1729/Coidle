import {
  ALL_VENTURE_DEFS,
  EXTRA_MIN_LEVEL,
  EXTRA_PROFIT_MULT,
  MAX_INSTANCES,
  SPECS,
  baseKind,
  instanceCost,
  instanceKeys,
  instanceName,
  specOfKey,
  type GState,
  type PublicMallState,
  type StaffingState,
} from "@coidle/shared";
import { Btn, Card, Chip } from "../components/ui";
import { money } from "../format";
import { groupPage, leaveMall, run, state } from "../store";
import { Staffing } from "./Group";
import { VenturePanel } from "./VenturePanel";

/** 集團首頁：開設集團之後的新首頁。商場與每個事業都是一張卡，點進去就是各自的頁面 */
export function GroupHome() {
  const s = state.value;
  if (!s?.group) return null;
  const last = s.reports[s.reports.length - 1];
  const vents = Object.entries(s.ventures ?? {}) as [string, GState | StaffingState][];
  const nets = vents.map(([, v]) => (v.last ? v.last.revenue - v.last.cost : 0));
  const ventureNet = nets.reduce((a, b) => a + b, 0);
  const total = last?.profit ?? 0;
  const mallNet = total - ventureNet;
  const pendingEvents = vents.filter(([, v]) => !!v.event).length + s.pending.length + s.inspections.pending.length;
  return (
    <div class="group-home">
      <div class="group-head">
        <h1>🏢 {s.group.name}</h1>
        <span class="small dim">集團首頁・旗下 {1 + vents.length} 個事業</span>
        <span style={{ marginLeft: "auto" }}>
          <Btn small onClick={() => leaveMall()}>
            換一座商場
          </Btn>
        </span>
      </div>
      <div class="group-kpis">
        <div>
          <small class="dim">集團現金</small>
          <b>{money(s.funds)}</b>
        </div>
        <div>
          <small class="dim">昨日全集團損益</small>
          <b>{money(total)}</b>
        </div>
        <div>
          <small class="dim">其中事業合計</small>
          <b>{money(ventureNet)}</b>
        </div>
        <div>
          <small class="dim">需要處理</small>
          <b>{pendingEvents} 件</b>
        </div>
      </div>
      <div class="company-grid">
        <button type="button" class={`company-card ${s.pending.length + s.inspections.pending.length > 0 ? "alert" : ""}`} onClick={() => (groupPage.value = "mall")}>
          <span class="c-ico">🏬</span>
          <span class="c-name">商場</span>
          <small class="dim">Lv.{s.level}・{s.shops.length} 間店</small>
          <small>昨日本業約 {money(mallNet)}</small>
          {s.pending.length + s.inspections.pending.length > 0 && <Chip tone="amber">{s.pending.length + s.inspections.pending.length} 件待處理</Chip>}
        </button>
        {vents.map(([key, v]) => {
          const spec = specOfKey(key);
          const def = ALL_VENTURE_DEFS.find((d) => d.kind === baseKind(key));
          const name = spec ? instanceName(spec, key, v as GState) : (def?.name ?? key);
          const net = v.last ? v.last.revenue - v.last.cost : 0;
          return (
            <button type="button" key={key} class={`company-card ${v.event ? "alert" : ""}`} onClick={() => (groupPage.value = key)}>
              <span class="c-ico">{def?.icon ?? "🏢"}</span>
              <span class="c-name">{name}</span>
              <small class="dim">累計 {money(v.profit)}</small>
              <small>昨日 {v.last ? money(net) : "—"}</small>
              {v.event && <Chip tone="amber">有狀況要處理</Chip>}
            </button>
          );
        })}
      </div>
      <OpenNew s={s} />
    </div>
  );
}

/** 開辦新事業（含同類多開，門檻極高） */
function OpenNew({ s }: { s: PublicMallState }) {
  return (
    <Card title="➕ 開辦事業">
      <div class="company-grid">
        {ALL_VENTURE_DEFS.map((def) => {
          const spec = SPECS[def.kind];
          const have = instanceKeys(s.ventures, def.kind);
          const n = have.length + (have.length === 0 && s.ventures?.[def.kind] ? 1 : 0);
          const cost = instanceCost(def.cost, n);
          let why: string | null = null;
          if (s.level < def.minLevel) why = `商場要 Lv.${def.minLevel}`;
          else if (n > 0 && !spec) why = "這個事業只能開一間";
          else if (n >= MAX_INSTANCES) why = `最多 ${MAX_INSTANCES} 間`;
          else if (n > 0 && s.level < EXTRA_MIN_LEVEL) why = `多開要商場 Lv.${EXTRA_MIN_LEVEL}`;
          else if (n > 0) {
            const last = (s.ventures as Record<string, GState>)[have[have.length - 1]!];
            if (last && last.profit < def.cost * EXTRA_PROFIT_MULT) why = `上一間累計淨利要達 ${money(def.cost * EXTRA_PROFIT_MULT)}（現在 ${money(last.profit)}）`;
          }
          if (!why && s.funds < cost) why = "資金不足";
          return (
            <div key={def.kind} class="company-card add" style={{ cursor: "default" }}>
              <span class="c-ico">{def.icon}</span>
              <span class="c-name">{def.name}</span>
              <small class="dim">{n > 0 ? `已有 ${n} 間，再開第 ${n + 1} 間` : "尚未開辦"}・{money(cost)}</small>
              <Btn small kind="primary" disabled={!!why} onClick={() => run({ type: "foundVenture", kind: def.kind }, `開辦了「${def.name}」`)}>
                開辦
              </Btn>
              {why && <small class="dim">{why}。只有掌權者可以開辦。</small>}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

/** 事業頁：目前是共用面板（之後每個事業長出自己的場景與玩法，見 docs/group-world.md） */
export function VenturePage({ vkey }: { vkey: string }) {
  const s = state.value;
  if (!s) return null;
  const spec = specOfKey(vkey);
  const v = (s.ventures as Record<string, GState | StaffingState> | undefined)?.[vkey];
  const back = (
    <div class="row">
      <Btn small onClick={() => (groupPage.value = "home")}>
        ← 集團首頁
      </Btn>
      <Btn small onClick={() => (groupPage.value = "mall")}>
        🏬 商場
      </Btn>
    </div>
  );
  if (!v) {
    return (
      <div class="venture-page">
        {back}
        <p class="empty">找不到這個事業。</p>
      </div>
    );
  }
  return (
    <div class="venture-page">
      {back}
      {spec ? <VenturePanel s={s} spec={spec} v={v as GState} vkey={vkey} /> : <Staffing s={s} v={v as StaffingState} />}
    </div>
  );
}
