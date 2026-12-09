import { EVENT_BY_ID, type EventOption, type PendingChoice, type PublicMallState } from "@coidle/shared";
import { gameDeadline } from "../format";
import { hubRequest, run, supplyFocus } from "../store";
import { Btn } from "./ui";

/** 按事件選項：一般選項直接處理；「去換供應商」只跳到該貨品的供應商頁，換了才解掉 */
export function pickEventOption(uid: string, o: EventOption, doneMsg: string): void {
  if (o.gotoSupplier) {
    supplyFocus.value = o.gotoSupplier;
    hubRequest.value = { hub: "operate", tab: "supply" };
    return;
  }
  void run({ type: "resolveEvent", uid, optionId: o.id }, doneMsg);
}

/** 一個需要你決定的事件：說明、選項按鈕，以及「沒人回應會怎樣」 */
export function EventChoiceCard({ s, p }: { s: PublicMallState; p: PendingChoice }) {
  const def = EVENT_BY_ID[p.defId];
  if (!def?.choice) return null;
  const defaultLabel = def.choice.options.find((o) => o.id === def.choice!.defaultOption)?.label;
  return (
    <div class="alert">
      <h4>
        {def.category === "guest" ? "🙋" : "⚡"} {p.title ?? def.title} <span class="dim small">（{gameDeadline(p.deadlineTick, s.tick)} 前回覆）</span>
      </h4>
      <p class="small">{p.text ?? def.text}</p>
      <div class="row">
        {def.choice.options.map((o) => (
          <Btn key={o.id} small kind={o.id === def.choice!.defaultOption ? "ghost" : "primary"} onClick={() => pickEventOption(p.uid, o, "已處理")}>
            {o.label}
          </Btn>
        ))}
      </div>
      <p class="small dim">沒人回應就會：{defaultLabel}</p>
    </div>
  );
}
