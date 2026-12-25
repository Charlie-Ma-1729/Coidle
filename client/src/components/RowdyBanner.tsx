import { signal } from "@preact/signals";
import { ROWDY, UNDERCURRENT, ZONE_BY_ID, rowdyActive } from "@coidle/shared";
import { money } from "../format";
import { busy, hubRequest, run, sceneRequest, spectating, state } from "../store";

/** 一個 tick 是 5 遊戲分鐘 */
const MIN_PER_TICK = 5;

/** 收起來的是哪一場（開始的 tick）；下一場鬧事會再展開 */
const folded = signal<number | null>(null);

/** 有人在鬧事時浮在最上面：現在鬧到哪、警察到了沒、能做什麼。可收成一顆小按鈕 */
export function RowdyBanner() {
  const s = state.value;
  if (!UNDERCURRENT.enabled || !s?.rowdy || !rowdyActive(s)) return null;
  const r = s.rowdy;
  const wild = s.tick - r.from >= ROWDY.escalateTicks;
  const eta = r.police ? Math.max(MIN_PER_TICK, (r.police.at - s.tick) * MIN_PER_TICK) : 0;
  const closed = s.shops.filter((x) => r.closed?.includes(x.id)).map((x) => x.name);
  const locked = busy.value || spectating.value;
  if (folded.value === r.from)
    return (
      <button type="button" class="banner rowdy folded" onClick={() => (folded.value = null)}>
        {wild ? "💥 鬧大了" : "😠 有人鬧事"}・展開
      </button>
    );
  return (
    <div class="banner rowdy" role="alert">
      <b>{wild ? "💥 館內鬧大了：有人砸東西、亂丟垃圾" : "😠 有一群人在館內大吵大鬧"}</b>
      {r.zone && <span>現在在「{ZONE_BY_ID[r.zone]?.name}」</span>}
      {closed.length > 0 && <span>「{closed.join("」「")}」暫停營業</span>}
      <span>{r.police ? `${r.police.by === "guard" ? "保全已報警" : "已報警"}，警察約 ${eta} 分鐘後到` : wild ? "還沒報警" : "還沒報警，現在到場多半只能勸離；越放越嚴重"}</span>
      <span class="rowdy-acts">
        <button
          class="st-btn"
          onClick={() => {
            sceneRequest.value = true;
            folded.value = r.from; // 看現場就不要再擋著
          }}
        >
          看現場
        </button>
        <button class="st-btn" onClick={() => (folded.value = r.from)}>
          收起
        </button>
        {!r.police && (
          <button class="st-btn pri" disabled={locked} onClick={() => void run({ type: "rowdyPolice" }, "已經打 110")}>
            打 110 報警
          </button>
        )}
        {!r.calmed && (
          <button class="st-btn" disabled={locked || s.funds < ROWDY.calmCost * s.level} onClick={() => void run({ type: "rowdyCalm" }, "店長出面了")}>
            店長安撫（{money(ROWDY.calmCost * s.level)}）
          </button>
        )}
        {!r.said && (
          <button class="st-btn" disabled={locked} onClick={() => (hubRequest.value = { hub: "social", tab: "account" })}>
            到町聲說明
          </button>
        )}
      </span>
    </div>
  );
}
