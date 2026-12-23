import { useState } from "preact/hooks";
import type { GlyphKey } from "../stage/glyphs";
import type { HubId } from "../stage/model";
import { Icon } from "./Icon";

export const HUBS: { id: HubId; glyph: GlyphKey; label: string }[] = [
  { id: "operate", glyph: "store", label: "營運" },
  { id: "guests", glyph: "person", label: "客人" },
  { id: "social", glyph: "news", label: "社群" },
  { id: "shadow", glyph: "exclaim", label: "暗潮" },
  { id: "develop", glyph: "flask", label: "開發" },
  { id: "finance", glyph: "coin", label: "財務" },
  { id: "world", glyph: "globe", label: "世界" },
];

/** 窄螢幕放不下時收進「更多」的樞紐 */
const EXTRA: HubId[] = ["develop", "world"];

/** 底部 dock：各樞紐，徽章＝該樞紐待處理數 */
export function Dock(props: { active: HubId | null; badges: Partial<Record<HubId, number>>; onPick: (id: HubId) => void; /** 要顯示的樞紐（預設全部） */ visible?: HubId[] }) {
  const [more, setMore] = useState(false);
  const shown = HUBS.filter((h) => !props.visible || props.visible.includes(h.id));
  const extra = shown.filter((h) => EXTRA.includes(h.id));
  const button = (h: (typeof HUBS)[number], cls = "") => {
    const n = props.badges[h.id] ?? 0;
    return (
      <button key={h.id} class={`${cls}${props.active === h.id ? " on" : ""}`} aria-pressed={props.active === h.id} onClick={() => (setMore(false), props.onPick(h.id))}>
        <span class="ico">
          <Icon name={h.glyph} size={3} />
        </span>
        <span>{h.label}</span>
        {n > 0 && <span class="st-badge">{n}</span>}
      </button>
    );
  };
  return (
    <nav class="st-dock st-panel" aria-label="主選單">
      {shown.map((h) => button(h, EXTRA.includes(h.id) ? "st-dock-extra" : ""))}
      {extra.length > 0 && (
        <button class={`st-dock-more${extra.some((h) => h.id === props.active) ? " on" : ""}`} aria-expanded={more} onClick={() => setMore(!more)}>
          <span class="ico">
            <Icon name="list" size={3} />
          </span>
          <span>更多</span>
        </button>
      )}
      {more && <div class="st-dock-pop st-panel">{extra.map((h) => button(h))}</div>}
    </nav>
  );
}
