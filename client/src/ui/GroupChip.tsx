import { categoryGroupTag } from "@coidle/shared";
import { Chip } from "../components/ui";
import { state } from "../store";

/** 這個業態屬於餐飲／零售／娛樂／服務哪一類，以及目前概念定位的加減成 */
export function GroupChip({ category }: { category: string }) {
  const tag = categoryGroupTag(state.value?.concept?.id, category);
  if (!tag) return null;
  return <Chip tone={tag.mult > 1 ? "green" : tag.mult < 1 ? "amber" : "dim"}>{tag.label}</Chip>;
}
