// 現場狀況的處理面板：兩個辦法的大按鈕。
import { ISSUE_CHOICES, issueById, issueCost, type GState } from "@coidle/shared";
import { money } from "../format";
import { run } from "../store";

export function VentureIssueCard({ kind, v, vkey, id }: { kind: string; v: GState; vkey: string; id: string }) {
  const x = v.issues?.find((i) => i.id === id);
  const def = x && issueById(kind, x.id);
  if (!def) return <p class="kv-done">✅ 處理好了</p>;
  return (
    <div class="stack">
      <p class="kv-scene-icon" aria-hidden="true">
        {def.icon}
      </p>
      <p class="small dim">放著不管，這天收入少 {Math.round(def.penalty * 100)}%。</p>
      <div class="kv-choices">
        {ISSUE_CHOICES.map((c, i) => (
          <button key={c.note} type="button" onClick={() => run({ type: "ventureAct", kind: vkey, action: "issue", args: { id, option: i } }, `${def.options[i]}，搞定`)}>
            <b>{def.options[i]}</b>
            <small>
              {money(issueCost(v, def, i))}・{c.note}
            </small>
          </button>
        ))}
      </div>
    </div>
  );
}
