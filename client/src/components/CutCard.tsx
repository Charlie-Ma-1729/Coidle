import { CUTS, UNDERCURRENT, cutDefOf, type PublicMallState } from "@coidle/shared";
import { run } from "../store";
import { Btn, Card } from "./ui";

/** 事業的捷徑（暗潮湧動）：多賺，但可能被查 */
export function CutCard({ s, vkey }: { s: PublicMallState; vkey: string }) {
  const def = cutDefOf(vkey);
  if (!UNDERCURRENT.enabled || !def || !CUTS) return null;
  const on = !!s.cuts?.[vkey];
  return (
    <Card title={`🌘 ${def.name}`}>
      <div class="row between">
        <span class="small">
          {def.desc}。每天多賺約營收的 {Math.round(def.gain * 100)}%；被查到要罰款、掉口碑。
        </span>
        <Btn small kind={on ? undefined : "danger"} onClick={() => run({ type: "setCut", vkey, on: !on })}>
          {on ? "收手" : "開始做"}
        </Btn>
      </div>
    </Card>
  );
}
