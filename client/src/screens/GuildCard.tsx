// 業界公會：自願加入，公開同業近 7 日平均日利潤排行。純展示，不影響任何數值。
import { useEffect, useState } from "preact/hooks";
import { ALL_VENTURE_BY_KIND, GUILD, type GState, type GuildBoard, type PublicMallState } from "@coidle/shared";
import { api } from "../api";
import { Btn, Card, Chip } from "../components/ui";
import { money } from "../format";
import { errMsg, mallId, toast } from "../store";

export function GuildCard({ s }: { s: PublicMallState }) {
  const id = mallId.value;
  const kinds = [...new Set(Object.keys((s.ventures ?? {}) as Record<string, GState>).filter((k) => k !== "staffing").map((k) => k.split("#")[0]!))];
  const [kind, setKind] = useState("");
  const [board, setBoard] = useState<GuildBoard | null>(null);
  const [busy, setBusy] = useState(false);
  const cur = kinds.includes(kind) ? kind : kinds[0] ?? "";
  const load = () => {
    if (id === null || !cur) return;
    api.guildBoard(id, cur).then(setBoard, () => setBoard(null));
  };
  useEffect(load, [id, cur]);
  if (id === null || !s.group || kinds.length === 0) return null;
  const toggle = async () => {
    if (!board) return;
    setBusy(true);
    try {
      await api.guildJoin(id, !board.joined);
      toast(board.joined ? "已退出公會" : "已加入公會", "ok");
      load();
    } catch (e) {
      toast(errMsg(e), "error");
    }
    setBusy(false);
  };
  return (
    <Card title="🏛 業界公會" right={<Chip tone={board?.joined ? "green" : "dim"}>{board?.joined ? "已加入" : "未加入"}</Chip>}>
      <div class="stack">
        <div class="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <select value={cur} onChange={(e) => setKind((e.target as HTMLSelectElement).value)}>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {ALL_VENTURE_BY_KIND[k]?.name ?? k}
              </option>
            ))}
          </select>
          <span class="small dim">{board ? `${board.members} 個集團加入` : ""}</span>
          <Btn small kind={board?.joined ? "ghost" : "primary"} disabled={busy || !board} onClick={toggle}>
            {board?.joined ? "退出公會" : "加入公會"}
          </Btn>
        </div>
        {board && board.entries.length === 0 && <p class="small dim">這個業界還沒有人上榜（加入公會、且事業至少有 {GUILD.minDays} 天紀錄才會列出）。</p>}
        {board?.entries.map((e) => (
          <div key={e.rank} class="row" style={{ justifyContent: "space-between", fontWeight: e.mine ? 700 : 400 }}>
            <span class="small">
              {e.rank}. {e.group}・{e.venture}
            </span>
            <span class="small">{money(e.avgProfit)}／日</span>
          </div>
        ))}
        <p class="small dim">加入＝同意公開集團名、事業名與近 {GUILD.window} 日平均日利潤給同業看；只是排行，沒有任何加成或獎金，隨時可退出。</p>
      </div>
    </Card>
  );
}
