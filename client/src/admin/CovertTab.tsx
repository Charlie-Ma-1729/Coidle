import { useEffect, useState } from "preact/hooks";
import { adminApi, type CovertRow } from "./adminApi";
import { Badge, Card, Empty, fmtDate } from "./kit";
import { errMsg, toast } from "../store";

export function CovertTab() {
  const [rows, setRows] = useState<CovertRow[] | null>(null);
  const [kind, setKind] = useState("");
  const [who, setWho] = useState("");
  const load = () => void adminApi.covert().then((r) => setRows(r.rows), (e) => toast(errMsg(e), "error"));
  useEffect(load, []);
  const kinds = [...new Map((rows ?? []).map((r) => [r.kind, r.label.replace(/（.*）$/, "")])).entries()];
  const q = who.trim().toLowerCase();
  const shown = (rows ?? []).filter((r) => (!kind || r.kind === kind) && (!q || [r.attacker, r.target, r.user].some((n) => n.toLowerCase().includes(q))));
  const name = (n: string) => (
    <button type="button" class="ad-btn sm ghost" title="只看和它有關的" onClick={() => setWho(n)}>
      {n}
    </button>
  );
  return (
    <Card title="暗潮紀錄">
      <div class="row">
        <button type="button" class={`ad-btn sm${!kind ? " pri" : ""}`} aria-pressed={!kind} onClick={() => setKind("")}>
          全部
        </button>
        {kinds.map(([id, label]) => (
          <button key={id} type="button" class={`ad-btn sm${kind === id ? " pri" : ""}`} aria-pressed={kind === id} onClick={() => setKind(id)}>
            {label}
          </button>
        ))}
      </div>
      <div class="row">
        <input type="search" placeholder="找商場或帳號" aria-label="找商場或帳號" value={who} onInput={(e) => setWho((e.target as HTMLInputElement).value)} />
        <button type="button" class="ad-btn sm" onClick={load}>
          重新整理
        </button>
      </div>
      {!rows ? (
        <Empty>讀取中…</Empty>
      ) : shown.length === 0 ? (
        <Empty>沒有紀錄。</Empty>
      ) : (
        shown.map((r) => (
          <div key={r.id} class="row">
            <span>
              {fmtDate(r.ts)}・{name(r.attacker)}
              {r.user && `（${r.user}）`} → {r.target === "自己" ? r.target : name(r.target)}
            </span>
            <Badge>{r.label}</Badge>
            {r.cost !== null && <span>¥{r.cost.toLocaleString("en-US")}</span>}
            {r.outcome && <span>{r.outcome}</span>}
          </div>
        ))
      )}
    </Card>
  );
}
