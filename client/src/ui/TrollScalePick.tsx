import { TROLL_SCALES, type TrollScale } from "@coidle/shared";

/** 水軍規模：越大效果越強、越貴、越容易被查出來 */
export function TrollScalePick({ value, onChange }: { value: TrollScale; onChange: (v: TrollScale) => void }) {
  return (
    <div>
      <div class="seg" role="group" aria-label="水軍規模">
        {TROLL_SCALES.map((x, i) => (
          <button key={x.name} class={value === i ? "active" : ""} aria-pressed={value === i} onClick={() => onChange(i as TrollScale)}>
            <b>{x.name}</b>
          </button>
        ))}
      </div>
      <p class="small dim">水軍規模：效果 ×{TROLL_SCALES[value].effect}，{TROLL_SCALES[value].risk}。</p>
    </div>
  );
}
