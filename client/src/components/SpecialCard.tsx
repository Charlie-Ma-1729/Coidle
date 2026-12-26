import { useEffect, useRef, useState } from "preact/hooks";
import { SPECIAL, UNDERCURRENT, dayOfTick, specialKindOf, specialView, type DirectoryEntry, type PublicMallState } from "@coidle/shared";
import { api } from "../api";
import { mallId, run, toast } from "../store";
import { Btn, Card } from "./ui";
import type { SpecialScene, SceneInput } from "./SpecialScene";
import { ask } from "./ConfirmHost";

/** 事業獨有的玩法（暗潮湧動）：動態場景＋現況＋能做的事 */
export function SpecialCard({ s, vkey }: { s: PublicMallState; vkey: string }) {
  const kind = specialKindOf(vkey);
  const v = (s.ventures as Record<string, { last?: { revenue?: number } } | undefined> | undefined)?.[vkey];
  if (!UNDERCURRENT.enabled || !kind || !v) return null;
  const day = dayOfTick(s.tick);
  const x = s.special?.[vkey] ?? {};
  const ctx = { day, base: Math.max(0, Math.round(v.last?.revenue ?? 0)), gang: s.ties?.gang !== undefined, scandal: (s.scandal ?? 0) > day };
  const view = specialView(kind, x, ctx);
  const def = SPECIAL[kind];
  return (
    <Card title={`${def.icon} ${def.name}`}>
      <SceneBox input={{ kind, mode: x.mode ?? 0, stock: x.stock ?? 0, meter: view.meter ? view.meter.value / Math.max(1, view.meter.max) : 0, active: !!x.end || !!x.mode || x.day === day, pick: x.pick ?? 0, inside: !!x.inside, scandal: ctx.scandal }} />
      <p class="small">{def.desc}</p>
      <div class="kv-grid">
        {view.stats.map(([k, val]) => (
          <div key={k}>
            <small class="dim">{k}</small>
            <b>{val}</b>
          </div>
        ))}
      </div>
      {view.meter && <progress max={view.meter.max} value={view.meter.value} aria-label={view.meter.label} style={{ width: "100%" }} />}
      <div class="row" style={{ flexWrap: "wrap", gap: 6 }}>
        {view.actions.map((a) => (
          <Btn key={`${a.id}${a.arg ?? ""}`} small kind={a.danger ? "danger" : undefined} disabled={a.disabled} onClick={() => run({ type: "ventureSpecial", vkey, action: a.id, ...(a.arg ? { arg: a.arg } : {}) })}>
            {a.label}
          </Btn>
        ))}
      </div>
      {view.targets?.map((t) => <TargetRow key={t.id} vkey={vkey} action={t.id} label={t.label} disabled={t.disabled} />)}
    </Card>
  );
}

function TargetRow({ vkey, action, label, disabled }: { vkey: string; action: string; label: string; disabled?: boolean }) {
  const [entries, setEntries] = useState<DirectoryEntry[] | null>(null);
  const [target, setTarget] = useState("");
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  const me = `m:${mallId.value}`;
  const load = () => void api.world().then((w) => setEntries(w.entries.filter((e) => e.key !== me))).catch(() => setEntries([]));
  const go = async () => {
    if (!(await ask(`對這個對手「${label}」？\n執行後不能取消。`, { danger: true }))) return;
    setBusy(true);
    try {
      const r = await api.special(mallId.value!, vkey, action, target);
      setResult(`${r.target}：${r.text}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "失敗了", "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="stack">
      <div class="row" style={{ flexWrap: "wrap", gap: 6 }}>
        <select aria-label={`${label}的對象`} value={target} onFocus={() => !entries && load()} onPointerDown={() => !entries && load()} onChange={(e) => setTarget((e.target as HTMLSelectElement).value)}>
          <option value="">選一個對手…</option>
          {entries?.map((e) => (
            <option key={e.key} value={e.key}>
              {e.name}
            </option>
          ))}
        </select>
        <Btn small kind="danger" disabled={disabled || busy || !target} onClick={() => void go()}>
          {label}
        </Btn>
      </div>
      {result && <p class="small">{result}</p>}
    </div>
  );
}

/** 進到畫面才載入 Pixi */
function SceneBox({ input }: { input: SceneInput }) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<SpecialScene | null>(null);
  const latest = useRef(input);
  latest.current = input;
  useEffect(() => {
    let dead = false;
    void import("./SpecialScene")
      .then(async ({ SpecialScene }) => {
        if (dead || !host.current) return;
        const st = await SpecialScene.create(host.current);
        if (dead) return st.destroy();
        scene.current = st;
        st.setInput(latest.current);
      })
      .catch(() => {}); // 沒有 WebGL（測試環境）就只顯示文字
    return () => {
      dead = true;
      scene.current?.destroy();
      scene.current = null;
    };
  }, []);
  useEffect(() => scene.current?.setInput(input), [input]);
  return <div class="st-facmap" ref={host} style={{ aspectRatio: "320/110", width: "100%" }} aria-label={SPECIAL[input.kind].name} />;
}
