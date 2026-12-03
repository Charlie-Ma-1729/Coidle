import { CATEGORY_BY_ID, PERSONA_BY_ID, type PersonaId } from "@coidle/shared";
import { Chip } from "../components/ui";
import { PERSONA_ICONS } from "../icons";

/** 這個業態主要吸引哪些客群（前三名）：開店前與開店後看的是同一份 */
export function PersonaTags({ category }: { category: string }) {
  const c = CATEGORY_BY_ID[category];
  if (!c) return null;
  const top = (Object.entries(c.demand) as [PersonaId, number][]).sort((a, b) => b[1] - a[1]).slice(0, 3);
  return (
    <div class="persona-tags" data-testid="persona-tags">
      <span class="small dim">吸引：</span>
      {top.map(([p]) => (
        <Chip key={p} tone="cyan">
          {PERSONA_ICONS[p]} {PERSONA_BY_ID[p]?.name}
        </Chip>
      ))}
    </div>
  );
}
