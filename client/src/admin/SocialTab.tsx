import { useEffect, useState } from "preact/hooks";
import { adminApi, type SocialRow } from "./adminApi";
import { Badge, Card, Empty, fmtDate } from "./kit";
import { errMsg, toast } from "../store";

const FILTERS = [
  { id: "all", label: "全部" },
  { id: "player", label: "玩家發的" },
  { id: "pending", label: "還沒審" },
  { id: "hidden", label: "已下架" },
] as const;

export function SocialTab() {
  const [filter, setFilter] = useState<string>("player");
  const [rows, setRows] = useState<SocialRow[] | null>(null);
  const load = () => void adminApi.social(filter).then((r) => setRows(r.posts), (e) => toast(errMsg(e), "error"));
  useEffect(load, [filter]);
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      load();
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  return (
    <Card title="町聲貼文">
      <div class="row">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" class={`ad-btn sm${filter === f.id ? " pri" : ""}`} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
            {f.label}
          </button>
        ))}
      </div>
      {!rows ? (
        <Empty>讀取中…</Empty>
      ) : rows.length === 0 ? (
        <Empty>沒有貼文。</Empty>
      ) : (
        rows.map((p) => (
          <div key={p.id} class="row">
            <span>
              {fmtDate(p.ts)}・<b>{p.author}</b>・{p.text}
            </span>
            {p.status === "hidden" && <Badge>已下架</Badge>}
            {!p.reviewed && <Badge>未審</Badge>}
            <button type="button" class="ad-btn sm" onClick={() => void act(() => adminApi.socialHide(p.id, p.status !== "hidden"))}>
              {p.status === "hidden" ? "復原" : "下架"}
            </button>
            <button type="button" class="ad-btn sm" onClick={() => void act(() => adminApi.socialFaceHide(p.authorKey))}>
              下架頭像橫幅
            </button>
            {p.player && (
              <button type="button" class="ad-btn sm" onClick={() => void act(() => adminApi.socialBan(p.authorKey, !p.banned))}>
                {p.banned ? "解除停權" : "停權帳號"}
              </button>
            )}
          </div>
        ))
      )}
    </Card>
  );
}
