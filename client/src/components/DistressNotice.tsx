// 事業沒錢時蓋在畫面上方的公告：欠薪貼紙、停業鐵捲門（docs/reality-overhaul-plan.md §4.1）。
import { DISTRESS, DISTRESS_NAME, distressStage, type GState } from "@coidle/shared";
import { money } from "../format";

const SHUTTER = "repeating-linear-gradient(180deg,#5a5f70 0 6px,#424656 6px 8px)";

export function DistressNotice({ v, day }: { v: GState; day: number }) {
  const stage = distressStage(v, day);
  if (!stage || !v.distress) return null;
  const d = day - v.distress.since;
  const next = stage === 1 ? DISTRESS.unpaidAfter : stage === 2 ? DISTRESS.closeAfter : DISTRESS.liquidateAfter;
  const after = stage === 1 ? "欠薪" : stage === 2 ? "停業" : "清算";
  const text = stage === 1 ? "不能再投資" : stage === 2 ? `營收 ×${DISTRESS.unpaidRevenue}，士氣下滑` : "沒有營收";
  return (
    <div role="alert" style={{ position: "fixed", top: 64, left: 8, right: 8, zIndex: 40, pointerEvents: "none", borderRadius: 8, border: "2px solid #ff5a6a", background: stage >= 3 ? SHUTTER : "#3a1f2b", color: "#fff", padding: stage >= 3 ? "18px 12px" : "8px 12px", textAlign: "center", textShadow: "0 1px 2px #000" }}>
      <b>
        {stage === 2 ? "🪧 " : stage >= 3 ? "🚧 " : "⚠️ "}
        {DISTRESS_NAME[stage]}・缺 {money(-(v.cash ?? 0))}
      </b>
      <div class="small">
        {text}。再 {Math.max(0, next - d)} 天沒補上就{after}（到集團首頁撥款）。
      </div>
    </div>
  );
}
