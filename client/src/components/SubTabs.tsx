import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";

export interface SubTab {
  id: string;
  label: string;
  /** 待辦數量（有才顯示） */
  badge?: number;
  render: () => ComponentChildren;
}

/**
 * 視窗分頁裡面的第二層分頁：一個分頁的內容太長（要一直往下滑）時，拆成幾個小分頁。
 * 樣式沿用工坊的 nav.zones；切換只在這個元件內，不影響外層樞紐的分頁狀態。
 */
export function SubTabs({ tabs, initial }: { tabs: SubTab[]; initial?: string }) {
  const [cur, setCur] = useState(initial ?? tabs[0]?.id ?? "");
  const active = tabs.find((t) => t.id === cur) ?? tabs[0];
  if (!active) return null;
  return (
    <>
      <nav class="zones" role="tablist" aria-label="分頁">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={active.id === t.id} class={`zone-tab ${active.id === t.id ? "active" : ""}`} onClick={() => setCur(t.id)}>
            {t.label}
            {t.badge ? ` (${t.badge})` : ""}
          </button>
        ))}
      </nav>
      {active.render()}
    </>
  );
}
