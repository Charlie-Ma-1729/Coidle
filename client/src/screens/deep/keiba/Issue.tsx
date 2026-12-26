// 開賽日狀況的現場處理：兩個辦法的大按鈕；不處理的話當天結算時扣收入。
import { ISSUES, keibaOf, vScale, type GState, type PublicMallState } from "@coidle/shared";
import { money } from "../../../format";
import { run } from "../../../store";

export function IssueCard(p: { s: PublicMallState; v: GState; vkey: string; id: number }) {
  const q = keibaOf(p.v).issues?.find((x) => x.id === p.id);
  if (!q) return <p class="kv-done">✅ 處理好了</p>;
  const def = ISSUES[q.kind];
  return (
    <div class="stack">
      <p class="kv-scene-icon" aria-hidden="true">
        {def.icon}
      </p>
      <p class="small dim">放著不管，這天收入少 {Math.round(def.penalty * 100)}%。</p>
      <div class="kv-choices">
        {def.options.map((o) => (
          <button key={o.id} type="button" onClick={() => run({ type: "ventureAct", kind: p.vkey, action: "issue", args: { id: q.id, option: o.id } }, `${o.label}，搞定`)}>
            <span aria-hidden="true">{o.icon}</span>
            <b>{o.label}</b>
            <small>
              {money(vScale(o.cost))}・{o.keep < 0 ? "反而多賺" : o.keep === 0 ? "完全解決" : "解決一部分"}
            </small>
          </button>
        ))}
      </div>
    </div>
  );
}
