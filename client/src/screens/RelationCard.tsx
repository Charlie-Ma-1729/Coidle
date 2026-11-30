import { useEffect, useState } from "preact/hooks";
import { api } from "../api";
import { Card, Chip } from "../components/ui";
import { mallId } from "../store";

type Row = { key: string; name: string; value: number; label: string; jointVenture: boolean };
const TONE: Record<string, "green" | "cyan" | "dim" | "red"> = { 友好: "green", 良好: "cyan", 普通: "dim", 冷淡: "dim", 交惡: "red" };

/** 集團首頁的「往來」卡：和哪些商場／集團有往來、關係怎麼樣（友好／普通／冷淡）。關係值不給錢，只影響對方答應邀約的機率與合資資格 */
export function RelationCard() {
  const id = mallId.value;
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => {
    if (id === null) return;
    let live = true;
    api
      .relations(id)
      .then((r) => live && setRows(r.relations))
      .catch(() => live && setRows([]));
    return () => {
      live = false;
    };
  }, [id]);
  if (!rows || rows.length === 0) return null;
  return (
    <Card title="🤝 往來" right={<Chip tone="dim">{rows.length} 位</Chip>}>
      <div class="stack">
        <p class="small dim">聯名、貿易、搶客都會改變彼此的關係；久沒往來會慢慢回到普通。友好的對象比較願意答應邀約，也是合資夥伴的條件。</p>
        {rows.slice(0, 8).map((r) => (
          <div key={r.key} class="row" style={{ justifyContent: "space-between", gap: 8 }}>
            <span class="small">{r.name}</span>
            <span class="row small" style={{ gap: 6 }}>
              <Chip tone={TONE[r.label] ?? "dim"}>{r.label}</Chip>
              <span class="dim">{Math.round(r.value)}</span>
              {r.jointVenture && <span class="dim">可合資</span>}
            </span>
          </div>
        ))}
      </div>
    </Card>
  );
}
