import { useEffect, useState } from "preact/hooks";
import { adminApi, type Dashboard, type Sample } from "./adminApi";
import { Badge, Card, Empty, fmtMoney, Stat } from "./kit";
import { LineChart } from "./LineChart";
import { errMsg, toast } from "../store";

/** 儀表板：現在的人氣與健康、需要注意的事、全服經濟走勢 */
export function DashboardTab(props: { openMall: (id: number) => void }) {
  const [d, setD] = useState<(Dashboard & { now: Sample | null }) | null>(null);
  useEffect(() => {
    void (async () => {
      try {
        const [dash, live] = await Promise.all([adminApi.get<Dashboard>("/dashboard"), adminApi.live()]);
        setD({ ...dash, now: live.now });
      } catch (e) {
        toast(errMsg(e), "error");
      }
    })();
  }, []);
  if (!d?.economy) return <p class="ad-empty">載入中…</p>;
  const last = d.economy[d.economy.length - 1] ?? {};
  const num = (k: string) => Number((last as Record<string, unknown>)[k] ?? 0);
  const xs = d.economy.map((r) => Date.parse(`${r.day}T00:00:00`));
  const line = (name: string, key: string, color: string) => ({ name, color, values: d.economy.map((r) => Number(r[key] ?? 0) / 10_000) });
  return (
    <>
      <div class="ad-stats">
        <Stat tone="green" label="線上玩家" value={d.now?.online_users ?? 0} hint={`24 小時活躍 ${d.now?.active_24h ?? 0}`} />
        <Stat tone="cyan" label="24 小時操作" value={d.actions24h.count} hint={`${d.actions24h.users} 人・失敗 ${d.actions24h.failed}`} />
        <Stat tone="amber" label="商場資金合計" value={fmtMoney(num("mallFunds"))} hint={`${num("malls")} 座商場`} />
        <Stat tone="pink" label="個人錢包合計" value={fmtMoney(num("wallets"))} hint={`${num("players")} 位玩家`} />
        <Stat tone="cyan" label="事業現金＋集團庫" value={fmtMoney(num("ventureCash") + num("treasuries"))} hint={`${num("ventures")} 個事業`} />
      </div>
      <Card title={`需要注意（${d.attention.length}）`}>
        {d.attention.length === 0 ? (
          <Empty>目前沒有需要處理的事。</Empty>
        ) : (
          <div class="ad-list">
            {d.attention.map((a, i) => (
              <div key={i} class="ad-row">
                <Badge tone={a.level === "bad" ? "red" : "amber"}>{a.level === "bad" ? "異常" : "留意"}</Badge>
                <span>{a.text}</span>
                {a.mall !== undefined && (
                  <button class="ad-link" onClick={() => props.openMall(a.mall!)}>
                    看詳情
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
      <Card title="全服經濟（最近 30 天，單位：萬）" desc="每天一筆，從追蹤器上線那天開始累積。">
        <LineChart title="資金分布" xs={xs} unit=" 萬" tip="每一天" series={[line("商場資金", "mallFunds", "#4fe3ff"), line("個人錢包", "wallets", "#ff5fa2"), line("事業與集團庫", "ventureCash", "#52e0a4")]} />
      </Card>
    </>
  );
}
