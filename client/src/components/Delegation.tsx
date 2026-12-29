import { CONTROLLER_TITLE, DAILY_LIMIT_MULT, DEFAULT_LIMIT, LIMIT_CASH_PCT, PERM_DOMAIN_NAME, PERM_LEVELS, PERM_LEVEL_NAME, type ApprovalView, type MemberPerm, type PermLevel, type PermsView } from "@coidle/shared";
import { useEffect, useState } from "preact/hooks";
import { api } from "../api";
import { Btn, Card, Chip, Empty } from "./ui";
import { money } from "../format";
import { errMsg, mallId, toast } from "../store";

const STATUS: Record<ApprovalView["status"], { label: string; tone: "amber" | "green" | "red" | "dim" }> = {
  pending: { label: "待核准", tone: "amber" },
  approved: { label: "已核准", tone: "green" },
  rejected: { label: "已駁回", tone: "red" },
  expired: { label: "已作廢", tone: "dim" },
  failed: { label: "核准後沒做成", tone: "red" },
};

/**
 * 商場內授權：掌權者決定每位成員在「營運」「財務」兩個職能能做到哪裡；經辦有核決額度，超過就送來這裡等核准。
 * 沒有被授權的成員維持現狀（有股份就能經營），所以不用授權的商場完全不受影響。
 */
export function Delegation() {
  const id = mallId.value;
  const [view, setView] = useState<PermsView | null>(null);
  const load = async () => {
    if (id === null) return;
    try {
      setView(await api.perms(id));
    } catch {
      setView(null);
    }
  };
  useEffect(() => {
    void load();
  }, [id]);
  if (!view) return null;
  const act = async (fn: () => Promise<PermsView>, okText: string) => {
    try {
      setView(await fn());
      toast(okText, "ok");
    } catch (e) {
      toast(errMsg(e), "error");
      void load();
    }
  };
  const pending = view.approvals.filter((a) => a.status === "pending");
  const recent = view.approvals.filter((a) => a.status !== "pending").slice(0, 6);

  if (!view.isAuthority) {
    if (!view.mine && view.approvals.length === 0) return null;
    return (
      <Card title="🔑 我的授權">
        <div class="stack">
          {view.mine ? (
            <p class="small">
              {PERM_DOMAIN_NAME.ops}：{PERM_LEVEL_NAME[view.mine.ops]}
              {view.mine.ops === "operate" ? `（單筆 ${money(view.mine.opsLimit)}）` : ""}　{PERM_DOMAIN_NAME.fin}：{PERM_LEVEL_NAME[view.mine.fin]}
              {view.mine.fin === "operate" ? `（單筆 ${money(view.mine.finLimit)}）` : ""}。開店、關店、擴建、蓋設施這類改變規模與方向的決定，只有{CONTROLLER_TITLE}可以做。
            </p>
          ) : (
            <p class="small dim">你沒有被限制授權（維持一般成員）。</p>
          )}
          <Approvals list={view.approvals} authority={false} onDecide={() => undefined} />
        </div>
      </Card>
    );
  }

  return (
    <Card title="🔑 商場內授權" right={pending.length > 0 ? <Chip tone="amber">{pending.length} 件待核准</Chip> : undefined}>
      <div class="stack">
        <p class="small dim">
          替成員設定職能後，他才會受限：{PERM_DOMAIN_NAME.ops}（日常經營）與{PERM_DOMAIN_NAME.fin}（資金與風險）各有「檢視／經辦／決裁」。經辦有核決額度，單筆與一天累計（單筆的 {DAILY_LIMIT_MULT} 倍）超過就送你核准；額度另外不能超過商場現金的 {Math.round(LIMIT_CASH_PCT * 100)}%。沒設定的成員維持一般成員。只有持股的成員能授權（0 股本來就不能經營）。
        </p>
        {pending.length > 0 && <Approvals list={pending} authority onDecide={(a, ok) => act(() => api.decideApproval(id!, a.id, ok), ok ? "已核准並執行" : "已駁回")} />}
        {view.members.length === 0 ? <Empty>目前沒有其他持股的成員。</Empty> : view.members.map((m) => <MemberRow key={m.userId} name={m.displayName} perm={m.perm} onSave={(p) => act(() => api.setPerm(id!, m.userId, p), "授權已更新")} onClear={() => act(() => api.setPerm(id!, m.userId, { clear: true }), "已取消授權")} />)}
        {recent.length > 0 && (
          <div class="stack">
            <b class="small">最近的申請</b>
            <Approvals list={recent} authority={false} onDecide={() => undefined} />
          </div>
        )}
        <p class="small dim">同一個人同時是「營運」與「財務」的決裁者，等於沒有職能分離，建議兩個職能分給不同的人。</p>
      </div>
    </Card>
  );
}

function Approvals(props: { list: ApprovalView[]; authority: boolean; onDecide: (a: ApprovalView, ok: boolean) => void }) {
  if (props.list.length === 0) return null;
  return (
    <div class="stack">
      {props.list.map((a) => (
        <div key={a.id} class="row between" style={{ borderTop: "1px solid var(--line, #3333)", paddingTop: "6px" }}>
          <span class="small">
            {a.userName}：{a.label}（約 {money(a.cost)}・{PERM_DOMAIN_NAME[a.domain]}）
            {a.note ? <span class="dim">　{a.note}</span> : null}
          </span>
          {a.status === "pending" && props.authority ? (
            <span class="row">
              <Btn small kind="primary" onClick={() => props.onDecide(a, true)}>
                核准
              </Btn>
              <Btn small onClick={() => props.onDecide(a, false)}>
                駁回
              </Btn>
            </span>
          ) : (
            <Chip tone={STATUS[a.status].tone}>{STATUS[a.status].label}</Chip>
          )}
        </div>
      ))}
    </div>
  );
}

function MemberRow(props: { name: string; perm: MemberPerm | null; onSave: (p: { ops: PermLevel; fin: PermLevel; opsLimit: number; finLimit: number }) => void; onClear: () => void }) {
  const [ops, setOps] = useState<PermLevel>(props.perm?.ops ?? "decide");
  const [fin, setFin] = useState<PermLevel>(props.perm?.fin ?? "view");
  const [opsLimit, setOpsLimit] = useState(String(props.perm?.opsLimit ?? DEFAULT_LIMIT.ops));
  const [finLimit, setFinLimit] = useState(String(props.perm?.finLimit ?? DEFAULT_LIMIT.fin));
  const levelSelect = (value: PermLevel, set: (v: PermLevel) => void) => (
    <select value={value} onChange={(e) => set((e.target as HTMLSelectElement).value as PermLevel)}>
      {PERM_LEVELS.map((l) => (
        <option key={l} value={l}>
          {PERM_LEVEL_NAME[l]}
        </option>
      ))}
    </select>
  );
  return (
    <div class="stack" style={{ borderTop: "1px solid var(--line, #3333)", paddingTop: "8px" }}>
      <div class="row between">
        <b>{props.name}</b>
        {props.perm ? <Chip tone="cyan">已授權</Chip> : <Chip tone="dim">一般成員（未限制）</Chip>}
      </div>
      <div class="row">
        <label class="field">
          <span class="field-label">{PERM_DOMAIN_NAME.ops}</span>
          {levelSelect(ops, setOps)}
        </label>
        {ops === "operate" && (
          <label class="field">
            <span class="field-label">單筆額度</span>
            <input type="number" min={0} step={100000} value={opsLimit} onInput={(e) => setOpsLimit((e.target as HTMLInputElement).value)} />
          </label>
        )}
        <label class="field">
          <span class="field-label">{PERM_DOMAIN_NAME.fin}</span>
          {levelSelect(fin, setFin)}
        </label>
        {fin === "operate" && (
          <label class="field">
            <span class="field-label">單筆額度</span>
            <input type="number" min={0} step={100000} value={finLimit} onInput={(e) => setFinLimit((e.target as HTMLInputElement).value)} />
          </label>
        )}
      </div>
      <div class="row">
        <Btn small kind="primary" onClick={() => props.onSave({ ops, fin, opsLimit: Math.max(0, Number(opsLimit) || 0), finLimit: Math.max(0, Number(finLimit) || 0) })}>
          套用授權
        </Btn>
        {props.perm && (
          <Btn small onClick={props.onClear}>
            取消授權
          </Btn>
        )}
      </div>
    </div>
  );
}
