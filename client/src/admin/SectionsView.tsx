import { useEffect, useState } from "preact/hooks";
import { adminApi, type Section } from "./adminApi";
import { Card, Empty, fmtDate, fmtMoney, Seg } from "./kit";
import { errMsg, toast } from "../store";

// 唯讀資料區塊：伺服器回「分頁＋欄位＋列」，這裡統一畫（docs/overseer.md）

const PAGE = 50;

export function cell(v: unknown, type: Section["columns"][number]["type"]): string {
  if (v === null || v === undefined || v === "") return "—";
  if (type === "yen") return `¥${fmtMoney(Number(v))}`;
  if (type === "time") return fmtDate(Number(v));
  if (type === "pct") return `${(Number(v) * 100).toFixed(2)}%`;
  if (type === "bool") return Number(v) ? "是" : "否";
  if (type === "num") return Number(v).toLocaleString();
  return String(v);
}

export function DataTable(props: { section: Section }) {
  const { columns, rows } = props.section;
  const [n, setN] = useState(PAGE);
  if (rows.length === 0) return <Empty>目前沒有資料。</Empty>;
  const right = (t: string) => (t === "num" || t === "yen" || t === "pct" ? "r" : undefined);
  return (
    <>
      <div class="ad-scroll">
        <table class="ad-table num">
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.key} class={right(c.type)}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, n).map((r, i) => (
              <tr key={i}>
                {columns.map((c) => (
                  <td key={c.key} class={[right(c.type), c.type === "text" ? "wrap" : "nw"].filter(Boolean).join(" ")}>
                    {cell(r[c.key], c.type)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > n && (
        <button class="ad-btn sm" onClick={() => setN(n + PAGE * 2)}>
          顯示更多（還有 {rows.length - n} 筆）
        </button>
      )}
    </>
  );
}

export function SectionsView(props: { sections: Section[] }) {
  const tabs = [...new Set(props.sections.map((s) => s.tab))];
  const [tab, setTab] = useState(tabs[0] ?? "");
  const current = tabs.includes(tab) ? tab : (tabs[0] ?? "");
  return (
    <>
      {tabs.length > 1 && (
        <div class="ad-row">
          <Seg value={current} options={tabs.map((t) => [t, t] as [string, string])} onChange={setTab} />
        </div>
      )}
      {props.sections
        .filter((s) => s.tab === current)
        .map((s) => (
          <Card key={`${s.tab}/${s.id}`} title={`${s.title}${s.rows.length ? `（${s.rows.length}）` : ""}`} desc={s.note}>
            <DataTable section={s} />
          </Card>
        ))}
    </>
  );
}

/** 抓一個唯讀畫面並畫出來；path 例：/view/groups */
export function ViewTab(props: { path: string }) {
  const [data, setData] = useState<Section[] | null>(null);
  useEffect(() => {
    let live = true;
    setData(null);
    adminApi.get<{ sections: Section[] }>(props.path).then(
      (r) => live && setData(r.sections ?? []),
      (e) => toast(errMsg(e), "error"),
    );
    return () => {
      live = false;
    };
  }, [props.path]);
  if (!data) return <p class="ad-empty">載入中…</p>;
  return <SectionsView sections={data} />;
}
