import type { ComponentChildren } from "preact";
import { useEffect } from "preact/hooks";
import type { GlyphKey } from "../stage/glyphs";
import { Icon } from "./Icon";

export interface WinTab {
  id: string;
  label: string;
  badge?: number;
}

/** 樞紐頁面外殼：標題列 → 摘要 → 分頁（≤4）→ 內容。預設整頁（下方主選單還在）；popup 才是浮在地圖上的小框。 */
export function Window(props: {
  title: string;
  icon: GlyphKey;
  summary?: { label: string; value: string }[];
  tabs: WinTab[];
  tab: string;
  onTab: (id: string) => void;
  onClose: () => void;
  /** 只有短暫跳出的小框（日報、待決事件）用；其他一律是整頁 */
  popup?: boolean;
  children: ComponentChildren;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div class={props.popup ? "st-win-wrap" : "st-win-wrap st-full"} onClick={(e) => e.target === e.currentTarget && props.onClose()}>
      <div class="st-win st-panel" role="dialog" aria-modal="true" aria-label={props.title}>
        <div class="st-win-bar">
          {!props.popup && (
            <button class="st-btn st-back" onClick={props.onClose} aria-label="關閉">
              ← 返回
            </button>
          )}
          <Icon name={props.icon} size={3} />
          <h2>{props.title}</h2>
          {props.popup && (
            <button class="st-btn sq st-x" style={{ marginLeft: "auto" }} onClick={props.onClose} aria-label="關閉">
              ✕
            </button>
          )}
        </div>
        {props.summary && (
          <div class="st-win-sum">
            {props.summary.map((s) => (
              <span class="st-pill" key={s.label}>
                <small>{s.label}</small>
                <b>{s.value}</b>
              </span>
            ))}
          </div>
        )}
        {props.tabs.length > 0 && (
        <div class="st-tabs" role="tablist">
          {props.tabs.map((t) => (
            <button key={t.id} role="tab" aria-selected={props.tab === t.id} class={props.tab === t.id ? "on" : ""} onClick={() => props.onTab(t.id)}>
              {t.label}
              {t.badge ? ` (${t.badge})` : ""}
            </button>
          ))}
        </div>
        )}
        <div class="st-win-body">{props.children}</div>
      </div>
    </div>
  );
}
