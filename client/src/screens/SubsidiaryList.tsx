import type { PublicMallState } from "@coidle/shared";
import { Btn, Card, Chip, Empty } from "../components/ui";
import { enterMall } from "../groupNav";
import { myMalls } from "../store";

/** 集團本部的旗下商場清單：看得到哪座有事，直接進去 */
export function SubsidiaryList({ hq }: { hq: NonNullable<PublicMallState["hq"]> }) {
  const list = hq.list ?? [];
  return (
    <Card title="🏬 旗下商場">
      {list.length === 0 && <Empty>目前沒有持股過半的商場。</Empty>}
      <div class="stack">
        {list.map((m) => {
          const can = myMalls.value.some((x) => x.id === m.id);
          return (
            <div key={m.id} class="row between tenant">
              <span>
                <b>{m.name}</b> <span class="small dim">Lv.{m.level}・{m.shops} 間店</span> {(m.pending ?? 0) > 0 && <Chip tone="amber">{m.pending} 件待處理</Chip>}
              </span>
              <Btn small kind="primary" disabled={!can} title={can ? "" : "你不是這座商場的成員"} onClick={() => void enterMall(m.id)}>
                進入
              </Btn>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
