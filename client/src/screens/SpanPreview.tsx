// 開大店前的併入預覽：用場景同一套平面圖排版（layoutFloor）畫這一區併完的樣子，並讓玩家挑要併哪個空格。
import { isLiveSlot, planResize, slotSpan, type PublicMallState } from "@coidle/shared";
import { layoutFloor } from "../stage/floorplan";

export function mergeCandidates(s: PublicMallState, slotId: number): number[] {
  const zone = s.slots[slotId]?.zone;
  return s.slots.filter((x) => x.zone === zone && x.id !== slotId && isLiveSlot(x) && slotSpan(x) === 1 && planResize(s, slotId, 2, [x.id]).ok).map((x) => x.id);
}

export function SpanPreview(props: { s: PublicMallState; slotId: number; absorb: number; onPick: (id: number) => void }) {
  const { s, slotId, absorb } = props;
  const zone = s.slots[slotId]!.zone;
  const slots = s.slots.filter((x) => x.zone === zone);
  const into: Record<number, number> = { [absorb]: slotId };
  for (const x of slots) if (x.span === 0 && x.into !== undefined) into[x.id] = x.into;
  const plan = layoutFloor(slots.map((x) => x.id), { into });
  const candidates = mergeCandidates(s, slotId);
  return (
    <div class="span-preview">
      <svg viewBox={`0 0 ${plan.width} ${plan.height}`} role="img" aria-label={`併入預覽：店面 #${slotId + 1} 併入空格 #${absorb + 1}`}>
        {plan.corridors.map((c) => (
          <rect key={c.index} class="sp-corridor" x={0} y={c.y} width={plan.width} height={c.h} />
        ))}
        {plan.rooms.map((r) => {
          const mine = r.slot === slotId;
          const empty = !s.slots[r.slot]?.shopId;
          return (
            <g key={r.slot}>
              <rect class={mine ? "sp-room sp-mine" : empty ? "sp-room" : "sp-room sp-used"} x={r.x + 0.3} y={r.y + 0.3} width={r.w - 0.6} height={r.h - 0.6} rx={0.6} />
              <text class="sp-label" x={r.x + r.w / 2} y={r.y + r.h / 2}>
                {mine ? `#${slotId + 1}＋#${absorb + 1}` : `#${r.slot + 1}`}
              </text>
            </g>
          );
        })}
      </svg>
      {candidates.length > 1 && (
        <div class="persona-tags" role="radiogroup" aria-label="要併入哪個空格">
          <span class="small dim">併入：</span>
          {candidates.map((id) => (
            <button key={id} type="button" role="radio" aria-checked={id === absorb} class={`chip ${id === absorb ? "on" : ""}`} onClick={() => props.onPick(id)}>
              #{id + 1}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
