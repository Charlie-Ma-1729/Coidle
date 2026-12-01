// 業界動態（D1）：NPC 集團近期的標案開標結果與近 60 天得標排行。全是 (種子, 日期) 的純函式，全服看到同一份；
// 玩家得標與否不影響這裡，也不動股價。見 docs/group-interaction.md §一。
import { useState } from "preact/hooks";
import { calendarDay, dayOfTick, industryBoard, industryFeed, type PublicMallState } from "@coidle/shared";
import { Card, Chip } from "../components/ui";
import { money } from "../format";

const KIND_ICON: Record<string, string> = { logistics: "🚚", ads: "📺", hotel: "♨️", energy: "⚡" };
const KIND_NAME: Record<string, string> = { logistics: "物流", ads: "廣告", hotel: "飯店", energy: "電力" };
const dateOf = (day: number): string => {
  const c = calendarDay(day);
  return `${c.m}/${c.d}`;
};

export function IndustryCard({ s }: { s: PublicMallState }) {
  const day = dayOfTick(s.serverTick ?? s.tick);
  const [kind, setKind] = useState<string>("");
  const feed = industryFeed(day, 14, kind || undefined);
  const board = industryBoard(day, 60, kind || undefined);
  return (
    <Card title="📰 業界動態" right={<Chip tone="dim">近 14 天 {industryFeed(day, 14).length} 件開標</Chip>}>
      <div class="stack">
        <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
          {["", ...Object.keys(KIND_NAME)].map((k) => (
            <button key={k} class={`chip ${kind === k ? "chip-on" : ""}`} onClick={() => setKind(k)} style={{ cursor: "pointer", opacity: kind === k ? 1 : 0.6 }}>
              {k ? `${KIND_ICON[k]} ${KIND_NAME[k]}` : "全部"}
            </button>
          ))}
        </div>
        <b class="small">得標排行（近 60 天）</b>
        {board.length === 0 && <p class="small dim">近期沒有開標。</p>}
        {board.slice(0, 6).map((b, i) => (
          <div key={b.name} class="row small" style={{ justifyContent: "space-between", gap: 8 }}>
            <span>
              {i + 1}．<b>{b.name}</b>
              <small class="dim">　{b.sector}</small>
            </span>
            <span>
              {b.wins} 件{b.home > 0 ? `（本行 ${b.home}）` : ""}・{money(b.total)}
            </span>
          </div>
        ))}
        <b class="small">最新開標</b>
        {feed.slice(0, 8).map((r) => (
          <div key={r.id} class="small" style={{ borderTop: "1px solid var(--line, #2a3350)", paddingTop: 4 }}>
            <span class="dim">{dateOf(r.day)}　</span>
            {KIND_ICON[r.kind]} <b>{r.winner}</b> 得標「{r.title}」（{r.issuer}）<span class="dim">・日額 {money(r.price)}×{r.period} 天{r.home ? "・本行" : ""}</span>
          </div>
        ))}
        <p class="small dim">NPC 集團各有主業，對自己本行的案子出場機率較高、品質略好（例如航空與旅行集團愛標飯店案、電力瓦斯與水務集團愛標供電案、廣告媒體與電信集團愛標看板案）。這份動態是全服共通的公開資料；你的得標與否不會改變它，也不會影響股價。</p>
      </div>
    </Card>
  );
}

