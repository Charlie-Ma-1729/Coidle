import { buildCancelQuote, canCancelBuild, facilityCancelQuote, type BuildTask, type CancelQuote } from "@coidle/shared";
import { confirmThen } from "../components/ConfirmHost";
import { Btn } from "../components/ui";
import { money } from "../format";
import { run, state } from "../store";

/** 「取消施工」按鈕：給 build（店面工程）或 facility（大型設施）其中一個 */
export function CancelBuild(props: { build?: BuildTask; facility?: string }) {
  const s = state.value;
  if (!s) return null;
  let q: CancelQuote | null = null;
  if (props.facility) q = facilityCancelQuote(s, props.facility);
  else if (props.build && canCancelBuild(props.build)) q = buildCancelQuote(s, props.build);
  if (!q) return null;
  const pct = Math.floor(q.progress * 100);
  const refund = q.refund;
  const text = refund > 0 ? `退回 ${money(refund)}（已付 ${money(q.cost)}）` : `不退費（已付 ${money(q.cost)}）`;
  return (
    <Btn
      small
      kind="danger"
      onClick={() =>
        confirmThen(`取消這項施工？\n目前進度 ${pct}%，${text}。\n進度 10% 以內全額退，80% 起不退，中間按比例遞減。`, () =>
          run({ type: "cancelBuild", ...(props.facility ? { facility: props.facility } : { buildId: props.build!.id }) }, "已取消施工"),
        )
      }
    >
      取消施工（{refund > 0 ? `退 ${money(refund)}` : "不退費"}）
    </Btn>
  );
}
