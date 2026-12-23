// 集團街景的 Preact 外殼：進到集團首頁才載入 Pixi；建築下方的小標是 DOM（可點，直接進該事業）。
import { useEffect, useRef } from "preact/hooks";
import type { GroupTown } from "./GroupTown";
import { BACK_Y, H, TOWER, W, layoutTown, type TownInput } from "./GroupTown.sim";

export function GroupTownView({ input, names, onOpen }: { input: TownInput; names: Record<string, string>; onOpen: (key: string) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<GroupTown | null>(null);
  const latest = useRef(input);
  latest.current = input;

  useEffect(() => {
    let dead = false;
    void import("./GroupTown").then(async ({ GroupTown }) => {
      if (dead || !host.current) return;
      const st = await GroupTown.create(host.current);
      if (dead) return st.destroy();
      stage.current = st;
      st.setInput(latest.current);
    });
    return () => {
      dead = true;
      stage.current?.destroy();
      stage.current = null;
    };
  }, []);

  useEffect(() => {
    stage.current?.setInput(input);
  }, [input]);

  const lay = layoutTown(input);
  const at = (cx: number, y: number) => ({ left: `${(cx / W) * 100}%`, top: `${(y / H) * 100}%` });
  return (
    <div class="st-facmap group-town" ref={host} style={{ aspectRatio: `${W}/${H}`, width: "100%" }} aria-label="集團總部、旗下商場與事業的街景">
      <span class="gt-label" style={at(TOWER.x + TOWER.w / 2, BACK_Y + 1)}>總部</span>
      {lay.malls.map((s) => (
        <button key={s.id} type="button" class="gt-label" style={at(s.x + s.w / 2, s.y - s.h - 12)} title={names[s.id]} aria-label={`進入${names[s.id] ?? s.label}`} onClick={() => onOpen(s.id)}>
          {s.label}
        </button>
      ))}
      {lay.ventures.map((s) => (
        <button key={s.id} type="button" class="gt-label" style={at(s.x + s.w / 2, s.y + 3)} title={names[s.id]} aria-label={names[s.id]} onClick={() => onOpen(s.id)}>
          {s.label}
        </button>
      ))}
      {lay.moreVentures > 0 && <span class="gt-label" style={at(W - 12, 118)}>＋{lay.moreVentures}</span>}
    </div>
  );
}
