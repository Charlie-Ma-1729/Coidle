import { HOLDING } from "@coidle/shared";
import { backToGroup, groupHomeId } from "../groupNav";
import { holdings, openPersonal, user } from "../store";

/** 商場畫面的集團捷徑（和縮放鈕同款的方鈕）：回集團首頁／有邀請／條件達到可以成立 */
export function GroupShortcut() {
  const button = (icon: string, label: string, fn: () => unknown) => (
    <button type="button" class="st-btn group-back" title={label} aria-label={label} onClick={() => void fn()}>
      {icon}
    </button>
  );
  if (groupHomeId() !== null) return button("🏢", "集團首頁", backToGroup);
  const h = holdings.value;
  if (!h) return null;
  if (h.sales.length > 0 || h.apps.some((a) => a.members.some((m) => m.userId === user.value?.id && !m.confirmed))) return button("✉️", "有集團邀請", () => openPersonal("group"));
  if (h.apps.length === 0 && h.options.some((o) => o.level >= HOLDING.minLevel && o.revenue >= HOLDING.minRevenue)) return button("🏗️", "成立集團", () => openPersonal("group"));
  return null;
}
