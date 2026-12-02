/**
 * 統一新鮮度頁：所有直營店的新鮮感集中在這裡，由低到高排列。
 * 可以對單間店辦活動，也可以「低於某個值的一次辦」。費用依回升量計算，辦了就扣款。
 */
import { useState } from "preact/hooks";
import { REFRESH_GAIN, freshnessUpkeepPerDay, refreshCostOf, type Shop } from "@coidle/shared";
import { Btn, Card, Chip, Meter } from "../components/ui";
import { confirmThen } from "../components/ConfirmHost";
import { money } from "../format";
import { categoryIcon } from "../icons";
import { run, state } from "../store";

const FULL = 90; // 達到這個值就不能再辦（與伺服器一致）

export function Freshness() {
  const s = state.value;
  const [below, setBelow] = useState(60);
  if (!s) return null;
  const direct = s.shops.filter((x) => x.mode === "direct");
  if (direct.length === 0) {
    return (
      <Card title="🍃 新鮮度">
        <p class="empty">目前沒有自營的店。</p>
      </Card>
    );
  }
  const sorted = [...direct].sort((a, b) => a.freshness - b.freshness);
  const costOf = (x: Shop) => refreshCostOf(x.level, x.freshness);
  const targets = sorted.filter((x) => x.freshness < Math.min(below, FULL));
  const total = targets.reduce((a, x) => a + costOf(x), 0);
  const stale = direct.filter((x) => x.freshness < 40).length;
  const upkeep = direct.reduce((a, x) => a + freshnessUpkeepPerDay(x.level), 0);
  const doMany = () =>
    confirmThen(
      `幫 ${targets.length} 間新鮮感低於 ${below} 的店各辦一場活動？\n每間回升約 ${REFRESH_GAIN} 點，合計 ${money(total)}，現在就會扣款。${s.funds < total ? "\n資金不夠全部辦，會由最舊的店開始辦到沒錢為止。" : ""}`,
      () => run({ type: "refreshMany", shopIds: targets.map((x) => x.id) }, "新鮮活動辦好了！"),
    );
  return (
    <>
      <Card title="🍃 統一新鮮度" right={<span class="small dim">共 {direct.length} 間自營店</span>}>
        <div class="row small" style={{ gap: "6px", flexWrap: "wrap" }}>
          <Chip tone={stale > 0 ? "red" : "green"}>{stale > 0 ? `${stale} 間太老氣` : "客人都覺得新鮮"}</Chip>
          <Chip tone="dim" title="每間店每天約掉 4 點，用活動補回來大概要花這麼多">
            全部維持約 {money(upkeep)}／日
          </Chip>
        </div>
        <div class="row" style={{ gap: "6px", flexWrap: "wrap", marginTop: "8px", alignItems: "center" }}>
          <span class="small">低於</span>
          {[40, 60, 80].map((v) => (
            <Btn key={v} small kind={below === v ? "primary" : undefined} onClick={() => setBelow(v)}>
              {v}
            </Btn>
          ))}
          <Btn kind="primary" disabled={targets.length === 0 || s.funds < costOf(targets[0]!)} onClick={doMany}>
            {targets.length === 0 ? "沒有需要辦的店" : `一起辦（${targets.length} 間・${money(total)}）`}
          </Btn>
        </div>
      </Card>
      <Card title="各店新鮮感" right={<span class="small dim">由舊到新</span>}>
        {sorted.map((x) => {
          const cost = costOf(x);
          const fresh = x.freshness >= FULL;
          return (
            <div key={x.id} class="stack" style={{ padding: "8px 0", borderTop: "1px solid var(--line, #3333)" }}>
              <div class="row between">
                <b>
                  {categoryIcon(x.category)} {x.name}
                </b>
                <Btn
                  small
                  disabled={fresh || s.funds < cost}
                  onClick={() =>
                    confirmThen(`幫「${x.name}」辦一場新鮮活動？\n費用 ${money(cost)}，現在就會扣款，新鮮感會回升。`, () =>
                      run({ type: "refreshShop", shopId: x.id }, "新鮮活動辦好了！"),
                    )
                  }
                >
                  {fresh ? "很新鮮" : `辦活動（${money(cost)}）`}
                </Btn>
              </div>
              <Meter label={`Lv.${x.level}`} value={x.freshness} hint={`${Math.round(x.freshness)}／100`} />
            </div>
          );
        })}
      </Card>
    </>
  );
}
