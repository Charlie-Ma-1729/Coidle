// 賽馬場的攤位街：直接用商場的場景（店面、招牌、店員、客人），版型換成兩排攤位面對一條走道。
import { useMemo, useRef } from "preact/hooks";
import { CATEGORY_BY_ID, FOOD_SLOTS, stallDay, timeInfo, weatherNow, type KeibaShop, type PublicMallState } from "@coidle/shared";
import { archetypeOf, colorOfCategory } from "../../../stage/adapter";
import type { StageFloor, StageShop } from "../../../stage/model";
import { useStage } from "../../../stage/useStage";
import "../../../stage/stage.css";

interface Input {
  s: PublicMallState;
  shops: KeibaShop[];
  selected: number;
  crowd: number;
  onSelect: (slot: number) => void;
}

export function stallFloor(shops: KeibaShop[], crowd: number): StageFloor {
  return {
    id: "keiba-stalls",
    label: "攤位",
    name: "攤位街",
    stalls: true,
    lots: Array.from({ length: FOOD_SLOTS }, (_, slot) => {
      const x = shops.find((y) => y.slot === slot);
      const cat = x && CATEGORY_BY_ID[x.category];
      if (!x || !cat) return { slot, shop: null };
      const day = stallDay(x, shops, crowd);
      const out = x.mode === "direct" && !(x.restock ?? true) && !(x.stock ?? 0);
      const shop: StageShop = {
        id: `stall-${slot}`,
        slot,
        name: cat.name,
        category: cat.name,
        archetype: archetypeOf(cat),
        color: colorOfCategory(x.category),
        level: x.level,
        mode: x.mode,
        state: "open",
        price: x.price,
        stock: x.stock ?? 0,
        freshness: 100,
        todayRevenue: day.revenue,
        todayGroups: day.sold,
        flags: out ? ["stockout"] : [],
      };
      return { slot, shop };
    }),
  };
}

export function FoodFloorView({ s, shops, selected, crowd, onSelect }: Input) {
  const host = useRef<HTMLDivElement>(null);
  const floor = useMemo(() => stallFloor(shops, crowd), [shops, crowd]);
  const clock = timeInfo(s.tick);
  useStage(host, {
    floor,
    selected,
    panelOpen: false,
    minuteOfDay: clock.hour * 60 + clock.minute,
    weather: weatherNow(s),
    cleaningLevel: 1,
    openHour: 9,
    closeHour: 18,
    weekend: true,
    onTap: (slot) => slot !== null && onSelect(slot),
  });
  return <div class="kv-floor" ref={host} aria-label="賽馬場攤位街" />;
}
