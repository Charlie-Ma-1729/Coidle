import { COMMAND_NAMES, ROUTE_NAMES } from "@coidle/shared";
import { useEffect, useState } from "preact/hooks";
import { adminApi, type ActionLog, type Overview } from "./adminApi";
import { Badge, Card, Empty, fmtDate, Ico, Seg, Stat, Switch } from "./kit";
import { DataTable } from "./SectionsView";
import { errMsg, toast } from "../store";

/** 覆盤：玩家做了什麼、什麼最常失敗 */
export function ActionsTab(props: { ov: Overview }) {
  const [days, setDays] = useState("7");
  const [mall, setMall] = useState("");
  const [user, setUser] = useState("");
  const [action, setAction] = useState("");
  const [failed, setFailed] = useState(false);
  const [data, setData] = useState<ActionLog | null>(null);
  const query = new URLSearchParams({ days, ...(mall ? { mall } : {}), ...(user ? { user } : {}), ...(action ? { action } : {}), ...(failed ? { failed: "1" } : {}) }).toString();

  const load = async (before?: number) => {
    try {
      const r = await adminApi.get<ActionLog>(`/track/actions?${query}${before ? `&before=${before}` : ""}`);
      setData((cur) => (before && cur ? { ...r, rows: [...cur.rows, ...r.rows] } : r));
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  useEffect(() => void load(), [query]);

  const mallName = (id: number | null) => (id === null ? "—" : (props.ov.malls.find((m) => m.id === id)?.name ?? `#${id}`));
  const exportUrl = (kind: "actions" | "actionDaily", format: "csv" | "json") => `/api/admin/track/export?kind=${kind}&format=${format}&${query}`;
  const total = data?.ranking.reduce((a, r) => a + r.count, 0) ?? 0;
  const bad = data?.ranking.reduce((a, r) => a + r.failed, 0) ?? 0;

  return (
    <>
      <div class="ad-row">
        <Seg value={days} options={[["1", "1 天"], ["7", "7 天"], ["30", "30 天"], ["90", "90 天"]]} onChange={setDays} />
        <select aria-label="商場" value={mall} onChange={(e) => setMall((e.target as HTMLSelectElement).value)}>
          <option value="">全部商場</option>
          {props.ov.malls.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
        <select aria-label="玩家" value={user} onChange={(e) => setUser((e.target as HTMLSelectElement).value)}>
          <option value="">全部玩家</option>
          {props.ov.users.filter((u) => u.role === "player").map((u) => (
            <option key={u.id} value={u.id}>
              {u.display_name}
            </option>
          ))}
        </select>
        <select aria-label="動作" value={action} onChange={(e) => setAction((e.target as HTMLSelectElement).value)}>
          <option value="">全部動作</option>
          <optgroup label="經營指令">
            {Object.entries(COMMAND_NAMES).map(([k, name]) => (
              <option key={k} value={`cmd.${k}`}>
                {name}
              </option>
            ))}
          </optgroup>
          <optgroup label="其他操作">
            {Object.entries(ROUTE_NAMES)
              .filter(([k]) => k !== "malls/:id/commands")
              .map(([k, name]) => (
                <option key={k} value={k}>
                  {name}
                </option>
              ))}
          </optgroup>
        </select>
        <Switch checked={failed} onChange={setFailed} label="只看失敗" />
        <span class="ad-spacer" />
        <a class="ad-btn sm" href={exportUrl("actions", "csv")} download>
          <Ico n="download" />
          明細 CSV
        </a>
        <a class="ad-btn sm" href={exportUrl("actions", "json")} download>
          JSON
        </a>
        <a class="ad-btn sm" href={exportUrl("actionDaily", "csv")} download>
          每日彙總 CSV
        </a>
      </div>
      {!data?.rows ? (
        <p class="ad-empty">載入中…</p>
      ) : (
        <>
          <div class="ad-stats">
            <Stat label="操作次數" value={total} />
            <Stat tone="amber" label="失敗次數" value={bad} hint={total ? `${((bad / total) * 100).toFixed(1)}%` : undefined} />
            <Stat tone="green" label="動作種類" value={data.ranking.length} />
          </div>
          <div class="ad-split">
            <Card title="動作排行">
              <DataTable section={{ id: "rank", tab: "", title: "", columns: [{ key: "label", label: "動作", type: "text" }, { key: "count", label: "次數", type: "num" }, { key: "failed", label: "失敗", type: "num" }, { key: "users", label: "人數", type: "num" }], rows: data.ranking }} />
            </Card>
            <Card title="常見失敗原因">
              <DataTable section={{ id: "err", tab: "", title: "", columns: [{ key: "label", label: "動作", type: "text" }, { key: "error", label: "原因", type: "text" }, { key: "count", label: "次數", type: "num" }], rows: data.errors }} />
            </Card>
          </div>
          <Card title="操作紀錄" desc="只記寫入操作；原始紀錄保留 90 天，不記密碼、金鑰與 IP。">
            {data.rows.length === 0 ? (
              <Empty>還沒有紀錄。追蹤器從部署那天開始累積。</Empty>
            ) : (
              <div class="ad-list">
                {data.rows.map((r) => (
                  <div key={r.id} class="ad-item">
                    <time>{fmtDate(r.ts)}</time>
                    <div>
                      <b>{r.username}</b> <span>{r.label}</span> <span class="dim">{mallName(r.mall_id)}</span> {r.sandbox ? <Badge tone="amber">測試</Badge> : null} {!r.ok && <Badge tone="red">{r.error || `失敗 ${r.status}`}</Badge>}
                      {r.summary && <div class="ad-sub">{r.summary}</div>}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {data.rows.length >= 100 && (
              <button class="ad-btn sm" onClick={() => void load(data.rows[data.rows.length - 1]!.id)}>
                載入更早的
              </button>
            )}
          </Card>
        </>
      )}
    </>
  );
}
