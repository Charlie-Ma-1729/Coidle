import { useEffect, useState } from "preact/hooks";
import { adminApi, type Overview } from "./adminApi";
import { Card, Empty, Ico, Seg } from "./kit";
import { LineChart } from "./LineChart";
import { errMsg, toast } from "../store";

type Kind = "economy" | "malls" | "ventures";
type Row = Record<string, string | number | null>;

const CHARTS: Record<Kind, { title: string; lines: [string, string][] }[]> = {
  economy: [
    { title: "資金", lines: [["mallFunds", "商場資金"], ["wallets", "個人錢包"]] },
    { title: "事業", lines: [["ventureCash", "事業現金"], ["treasuries", "集團庫"]] },
    { title: "股市持倉成本", lines: [["personalStockCost", "個人"], ["mallStockCost", "商場"]] },
    { title: "當日成交筆數", lines: [["stockTrades", "股市"], ["bookTrades", "限價簿"], ["interMallTrades", "跨商場貿易"]] },
    { title: "規模", lines: [["players", "玩家"], ["malls", "商場"], ["ventures", "事業"]] },
  ],
  malls: [
    { title: "資金與貸款", lines: [["funds", "資金"], ["loanOwed", "貸款未還"]] },
    { title: "稅", lines: [["taxDue", "待繳"], ["taxPaid", "累計已繳"]] },
    { title: "口碑", lines: [["localRep", "在地"], ["touristHeat", "觀光"]] },
    { title: "清潔與設備", lines: [["cleanliness", "清潔度"], ["equipment", "設備"]] },
    { title: "店鋪", lines: [["directShops", "直營"], ["leaseShops", "出租"], ["legacySlots", "舊裝潢"]] },
    { title: "發展", lines: [["level", "等級"], ["techDone", "完成科技"], ["facilities", "設施"]] },
  ],
  ventures: [
    { title: "現金與累計損益", lines: [["cash", "現金"], ["profit", "累計損益"]] },
    { title: "每日營收與成本", lines: [["revenue", "營收"], ["cost", "成本"]] },
    { title: "資產數", lines: [["assets", "資產"]] },
  ],
};
const COLORS = ["#4fe3ff", "#ff5fa2", "#52e0a4"];

/** 覆盤：追蹤器的每日快照走勢（全服經濟／單座商場／單一事業） */
export function TrendsTab(props: { ov: Overview }) {
  const [kind, setKind] = useState<Kind>("economy");
  const [days, setDays] = useState("60");
  const [pick, setPick] = useState("");
  const [data, setData] = useState<{ kind: Kind; rows: Row[] } | null>(null);

  useEffect(() => {
    let live = true;
    adminApi.get<{ rows: Row[] }>(`/track/${kind}?days=${days}`).then(
      (r) => live && setData({ kind, rows: r.rows ?? [] }),
      (e) => toast(errMsg(e), "error"),
    );
    return () => {
      live = false;
    };
  }, [kind, days]);

  const all = data?.kind === kind ? data.rows : null;
  const keyOf = (r: Row) => (kind === "malls" ? String(r.mall_id) : `${r.mall_id}|${r.vkey}`);
  const choices = new Map<string, string>();
  if (kind !== "economy") for (const r of all ?? []) choices.set(keyOf(r), kind === "malls" ? String(r.name) : `${r.group_name || props.ov.malls.find((m) => m.id === r.mall_id)?.name || `#${r.mall_id}`}・${r.name}`);
  const selected = choices.has(pick) ? pick : ([...choices.keys()][0] ?? "");
  const rows = kind === "economy" ? (all ?? []) : (all ?? []).filter((r) => keyOf(r) === selected);
  const xs = rows.map((r) => (kind === "economy" ? Date.parse(`${r.day}T00:00:00`) : Number(r.day) * 86_400_000));

  return (
    <>
      <div class="ad-row">
        <Seg value={kind} options={[["economy", "全服經濟"], ["malls", "商場"], ["ventures", "事業"]]} onChange={setKind} />
        <Seg value={days} options={[["14", "14 天"], ["60", "60 天"], ["365", "365 天"]]} onChange={setDays} />
        {kind !== "economy" && (
          <select aria-label="對象" value={selected} onChange={(e) => setPick((e.target as HTMLSelectElement).value)}>
            {[...choices].map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        )}
        <span class="ad-spacer" />
        <a class="ad-btn sm" href={`/api/admin/track/export?kind=${kind}&format=csv&days=${days}`} download>
          <Ico n="download" />
          CSV
        </a>
        <a class="ad-btn sm" href={`/api/admin/track/export?kind=${kind}&format=json&days=${days}`} download>
          JSON
        </a>
      </div>
      <p class="ad-sub">{kind === "economy" ? "每個真實日一筆。" : "每個遊戲日一筆（落後的商場一次追很多天時，只記追到的那天）。營收與離場原因的明細在「平衡數據」。"}</p>
      {!all ? (
        <p class="ad-empty">載入中…</p>
      ) : rows.length < 2 ? (
        <Card>
          <Empty>資料還不夠畫圖（目前 {rows.length} 筆）。追蹤器從部署那天開始累積。</Empty>
        </Card>
      ) : (
        <div class="ad-grid c2">
          {CHARTS[kind].map((c) => (
            <Card key={c.title}>
              <LineChart title={c.title} xs={xs} tip="每一天" series={c.lines.map(([k, name], i) => ({ name, color: COLORS[i]!, values: rows.map((r) => Number(r[k] ?? 0)) }))} />
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
