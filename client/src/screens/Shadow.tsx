import { useEffect, useState } from "preact/hooks";
import type { DirectoryEntry } from "@coidle/shared";
import { api, type WorldView } from "../api";
import { Btn, Card, Empty } from "../components/ui";
import { mallId, shadowTarget, state } from "../store";
import { ProbeRow, RowdyButton, SmearButton, TrollMoleRow } from "./World";

// 暗潮 → 出手／紀錄：先選對象，再選手段。

export function ShadowAct() {
  const s = state.value;
  const [view, setView] = useState<WorldView | null>(null);
  const [related, setRelated] = useState<string[]>([]);
  const [filter, setFilter] = useState("");
  const load = () => void api.world().then(setView, () => undefined);
  useEffect(() => {
    load();
    const id = mallId.value;
    if (id !== null) void api.alliances(id).then((r) => setRelated(r.related ?? []), () => undefined);
  }, []);
  if (!s) return null;
  if (!view) return <Empty>讀取中…</Empty>;
  const others = view.entries.filter((e: DirectoryEntry) => e.key !== `m:${mallId.value}` && !related.includes(e.key));
  const target = others.find((e) => e.key === shadowTarget.value);
  if (!target) {
    const list = others.filter((e) => e.name.includes(filter.trim())).sort((a, b) => Math.abs(a.level - s.level) - Math.abs(b.level - s.level) || b.score - a.score);
    return (
      <Card title="🎯 選一座商場">
        <input type="search" placeholder="搜尋商場名稱" aria-label="搜尋商場名稱" value={filter} onInput={(e) => setFilter((e.target as HTMLInputElement).value)} />
        <div class="stack" style={{ marginTop: "8px" }}>
          {list.slice(0, 20).map((e) => (
            <button key={e.key} class="tenant linklike" style={{ textAlign: "left" }} onClick={() => (shadowTarget.value = e.key)}>
              <div class="row between">
                <b>🏬 {e.name}</b>
                <span class="small dim">
                  Lv.{e.level}
                  {(view.shields[e.key] ?? 0) > Date.now() ? "・🛡 保護中" : ""}
                </span>
              </div>
            </button>
          ))}
        </div>
      </Card>
    );
  }
  const shielded = (view.shields[target.key] ?? 0) > Date.now();
  return (
    <Card
      title={`🎯 ${target.name}`}
      right={
        <Btn small onClick={() => (shadowTarget.value = null)}>
          換一座
        </Btn>
      }
    >
      <div class="stack">
        <p class="small dim">
          Lv.{target.level}・口碑 {target.localRep.toFixed(0)}
          {shielded ? "・對方剛被出手過，保護期中" : ""}
        </p>
        <RowdyButton entry={target} shielded={shielded} onDone={load} />
        <SmearButton entry={target} shielded={shielded} onDone={load} />
        <TrollMoleRow key={target.key} entry={target} shielded={shielded} onDone={load} />
        <ProbeRow key={`p${target.key}`} entry={target} onDone={load} />
      </div>
    </Card>
  );
}

export function ShadowLog() {
  const s = state.value;
  if (!s) return null;
  return (
    <Card title="📜 最近發生的事">
      {s.world.notices.length === 0 ? (
        <Empty>目前風平浪靜。</Empty>
      ) : (
        <div class="stack">
          {s.world.notices.slice(0, 20).map((n, i) => (
            <p class="small" key={i}>
              {n.text}
            </p>
          ))}
        </div>
      )}
    </Card>
  );
}
