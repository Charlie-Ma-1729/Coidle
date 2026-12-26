// 現場狀況的處理面板：兩個辦法的大按鈕。
import { choicesOf, issueById, issueCost, type GState } from "@coidle/shared";
import { money } from "../format";
import { run } from "../store";

export function VentureIssueCard({ kind, v, vkey, id, onNext }: { kind: string; v: GState; vkey: string; id: string; onNext?: (id: string) => void }) {
  const x = v.issues?.find((i) => i.id === id);
  const def = x && issueById(kind, x.id);
  const others = (v.issues ?? []).filter((i) => i.id !== id).flatMap((i) => issueById(kind, i.id) ?? []);
  const rest = others.length ? (
    <div class="vg-issues vg-others">
      {others.map((q) => (
        <button key={q.id} type="button" onClick={() => onNext?.(q.id)}>
          {q.icon} {q.title}
        </button>
      ))}
    </div>
  ) : null;
  if (!def)
    return (
      <div class="stack">
        <p class="kv-done">✅ 處理好了</p>
        {others.length > 0 && <p class="small dim">還有 {others.length} 件：</p>}
        {rest}
      </div>
    );
  return (
    <div class="stack">
      <p class="kv-scene-icon" aria-hidden="true">
        {def.icon}
      </p>
      <p class="small dim">放著不管，這天收入少 {Math.round(def.penalty * 100)}%。</p>
      <div class="kv-choices">
        {choicesOf(def).map((c, i) => (
          <button key={c.note} type="button" onClick={() => run({ type: "ventureAct", kind: vkey, action: "issue", args: { id, option: i } }, `${def.options[i]}，搞定`)}>
            <b>{def.options[i]}</b>
            <small>
              {money(issueCost(v, def, i))}・{c.note}
            </small>
          </button>
        ))}
      </div>
      {others.length > 0 && <p class="small dim">同時還有：</p>}
      {rest}
    </div>
  );
}
