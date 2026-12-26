// 附帶效益：店與大型設施在自己營收之外給全館的好處（只加不減）。伺服器模擬與畫面備註共用這一份。
// 新增業態或設施時要照這個思路決定它的效益（沒有就明確列進 SYNERGY_NONE），perks.test.ts 會檢查。
import { CATEGORY_BY_ID } from "./data";
import { FACILITY_BY_KIND, type FacilityKind } from "./facilities";
import type { MallState, PersonaId } from "./types";

export type SynergyId = "meal" | "daily" | "stroll" | "sight" | "afterwork" | "family" | "date" | "school" | "revisit" | "buzz";

export const SYNERGY = {
  /** 餐期：每種不同餐飲業態多來這個比例的用餐客，最多算 mealMaxKinds 種 */
  mealPerKind: 0.01,
  mealMaxKinds: 4,
  mealHours: [11, 12, 13, 17, 18, 19] as readonly number[],
  /** 零售／娛樂成交後順路再消費的機率 */
  strollChance: 0.02,
  /** 下班時段起點 */
  afterworkFrom: 17,
  /** 單一客群來客加成的合計上限（基本值；業態越多元上限越高，見 trafficCapFor） */
  trafficCap: 0.05,
  /** 同一項效益由「不同業態」疊加：第 1 種拿滿、第 2 種 50%、第 3、4 種各 25%（同業態開第二間不疊） */
  stack: [1, 0.5, 0.25, 0.25] as readonly number[],
  /** 多元獎勵：生效中的效益種類超過 varietyFrom 種後，每多一種把來客加成上限提高 varietyPerId，最多 varietyMax */
  varietyFrom: 3,
  varietyPerId: 0.004,
  varietyMax: 0.03,
} as const;

/** 同一項效益由 k 種不同業態提供時的疊加倍數（k≤0 → 0；最多 stack 的總和） */
export function stackFactor(k: number): number {
  let sum = 0;
  for (let i = 0; i < Math.min(k, SYNERGY.stack.length); i++) sum += SYNERGY.stack[i]!;
  return sum;
}

/** 來客加成合計上限：生效的效益種類越多（業態越多元）越高 */
export function trafficCapFor(kinds: number): number {
  return SYNERGY.trafficCap + Math.min(SYNERGY.varietyMax, Math.max(0, kinds - SYNERGY.varietyFrom) * SYNERGY.varietyPerId);
}

interface TrafficRule {
  persona: PersonaId | "all";
  bonus: number;
  /** 只在這個小時（含）以後 */
  fromHour?: number;
  /** 只在假日 */
  offDayOnly?: boolean;
}

export interface SynergyDef {
  name: string;
  desc: string;
  categories: readonly string[];
  traffic?: readonly TrafficRule[];
}

export const SYNERGIES: Record<SynergyId, SynergyDef> = {
  // 餐期人潮的提供者＝所有餐飲業態（見 synergyIdsOf），不列在 categories
  meal: { name: "餐期人潮", desc: "午晚餐時段多來用餐客，餐飲種類越多越多（4 種封頂）", categories: [] },
  daily: { name: "日常採買", desc: "上班族、在地客 +2%", categories: ["convenience", "grocery", "laundry", "print_shop", "repair"], traffic: [{ persona: "commuter", bonus: 0.02 }, { persona: "local", bonus: 0.02 }] },
  stroll: { name: "逛街歇腳", desc: "逛零售、娛樂的客人有時順路再來消費一次", categories: ["bubble_tea", "sweets", "taiyaki", "juice_bar", "kissaten", "rooftop_cafe"] },
  sight: { name: "觀光必去", desc: "觀光客 +2%", categories: ["drugstore", "takoyaki", "kushikatsu", "luggage", "travel_agency"], traffic: [{ persona: "tourist", bonus: 0.02 }] },
  afterwork: { name: "下班之後", desc: "傍晚起上班族 +2%", categories: ["onigiri", "bakery", "izakaya", "bar", "craft_beer", "wine_bar", "gym", "yatai", "quick_massage"], traffic: [{ persona: "commuter", bonus: 0.02, fromHour: 17 }] },
  family: { name: "親子安心", desc: "家庭客 +2.5%", categories: ["kids_play", "daycare", "toy_store", "cram_school", "petting_zoo"], traffic: [{ persona: "family", bonus: 0.025 }] },
  date: { name: "約會去處", desc: "情侶 +2%", categories: ["florist", "art_gallery", "photo_studio", "observatory", "spa", "nail", "planetarium", "garden_market"], traffic: [{ persona: "couple", bonus: 0.02 }] },
  school: { name: "放學聚集", desc: "學生 +2%", categories: ["claw", "arcade_vr", "bookstore", "stationery", "anime_goods", "language_school", "mobile_shop"], traffic: [{ persona: "student", bonus: 0.02 }] },
  revisit: { name: "固定回訪", desc: "在地客 +1%", categories: ["clinic", "dental", "salon", "yoga"], traffic: [{ persona: "local", bonus: 0.01 }] },
  buzz: { name: "話題活動", desc: "假日全部客群 +1%", categories: ["popup", "flea_market", "live_house", "beer_garden"], traffic: [{ persona: "all", bonus: 0.01, offDayOnly: true }] },
};

/** 沒有附帶效益的業態（高單價、本身就賺錢的店；停車場與影城等已改成設施） */
export const SYNERGY_NONE: readonly string[] = [
  "fashion", "select_shop", "cosmetics", "shoes", "accessory", "electronics", "camera", "gamestore", "vinyl",
  "karaoke", "escape_room", "craft_studio", "coworking",
  "parking", "cinema", "bowling", "hotel", "capsule_hotel", "conference", "event_space",
  "tax_office", "suit_tailor", "bank_branch", "insurance_shop", "ev_charging",
];

export interface FacilitySynergy {
  desc: string;
  /** 每一位人次（預約型＝每一場）帶來幾組順路客 */
  perVisitor: number;
  /** 順路客去哪裡：業態清單；"food"＝任何餐飲；"any"＝任何店 */
  target: "food" | "any" | readonly string[];
}

/** 大型設施的附帶效益。停車場的開車客加成原本就有（parkingTrafficMult），這裡只給備註 */
export const FACILITY_SYNERGY: Record<FacilityKind, FacilitySynergy> = {
  parking: { desc: "自駕的家庭、情侶、通勤族更常上門", perVisitor: 0, target: "any" },
  cinema: { desc: "散場客順路去吃喝", perVisitor: 0.025, target: "food" },
  bowling: { desc: "打完球順路去吃喝", perVisitor: 0.025, target: "food" },
  hotel: { desc: "住客在館內用餐、採買", perVisitor: 0.06, target: ["food", "convenience", "grocery", "drugstore"] },
  capsule_hotel: { desc: "住客在館內用餐、採買", perVisitor: 0.05, target: ["food", "convenience", "grocery", "drugstore"] },
  conference: { desc: "開會的人到館內用餐", perVisitor: 5, target: "food" },
  event_space: { desc: "活動的人潮順便逛全館", perVisitor: 7, target: "any" },
};

export const isFood = (category: string): boolean => CATEGORY_BY_ID[category]?.group === "food";

export const facilityTargets = (kind: FacilityKind, category: string): boolean => {
  const t = FACILITY_SYNERGY[kind].target;
  if (t === "any") return true;
  if (t === "food") return isFood(category);
  return t.includes(category) || (t.includes("food") && isFood(category));
};

export function synergyIdsOf(category: string): SynergyId[] {
  const ids = (Object.keys(SYNERGIES) as SynergyId[]).filter((id) => SYNERGIES[id].categories.includes(category));
  return isFood(category) ? ["meal", ...ids] : ids;
}

type SynergyState = Pick<MallState, "shops" | "tick">;
const openShops = (s: SynergyState) => s.shops.filter((x) => x.closedUntilTick <= s.tick);

/** 目前生效的效益與各自由幾種不同業態提供（同業態開幾間都只算 1 種） */
export function synergyKinds(s: SynergyState): Map<SynergyId, number> {
  const cats = new Map<SynergyId, Set<string>>();
  for (const shop of openShops(s)) {
    for (const id of synergyIdsOf(shop.category)) {
      let set = cats.get(id);
      if (!set) cats.set(id, (set = new Set()));
      set.add(shop.category);
    }
  }
  return new Map([...cats].map(([id, set]) => [id, set.size]));
}

/** 目前生效的效益（只要有一間營業就生效） */
export function activeSynergies(s: SynergyState): Set<SynergyId> {
  return new Set(synergyKinds(s).keys());
}

/** 營業中的不同餐飲業態數（封頂） */
export function mealKinds(s: SynergyState): number {
  return Math.min(SYNERGY.mealMaxKinds, new Set(openShops(s).filter((x) => isFood(x.category)).map((x) => x.category)).size);
}

/** 某客群這個小時的來客倍率（傳 Set＝每項只由 1 種業態提供；傳 Map＝synergyKinds 的結果，按業態數遞減疊加） */
export function synergyTrafficMult(active: ReadonlySet<SynergyId> | ReadonlyMap<SynergyId, number>, persona: PersonaId, hour: number, offDay: boolean): number {
  let bonus = 0;
  const ids: SynergyId[] = active instanceof Map ? [...active.keys()] : [...(active as ReadonlySet<SynergyId>)];
  for (const id of ids) {
    const f = stackFactor(active instanceof Map ? active.get(id) ?? 1 : 1);
    for (const r of SYNERGIES[id].traffic ?? []) {
      if (r.persona !== "all" && r.persona !== persona) continue;
      if (r.fromHour !== undefined && hour < r.fromHour) continue;
      if (r.offDayOnly && !offDay) continue;
      bonus += r.bonus * f;
    }
  }
  return 1 + Math.min(trafficCapFor(ids.length), bonus);
}

export interface SynergyNote {
  id: string;
  text: string;
}

/** 這間店的附帶效益備註（沒有效益回空陣列） */
export function shopSynergyNotes(s: SynergyState & { today?: MallState["today"] }, shopId: string): SynergyNote[] {
  const shop = s.shops.find((x) => x.id === shopId);
  if (!shop) return [];
  return synergyIdsOf(shop.category).map((id) => {
    const def = SYNERGIES[id];
    const head = `附帶效益・${def.name}：${def.desc}`;
    if (shop.closedUntilTick > s.tick) return { id, text: `${head}（休息中，暫不生效）` };
    const open = openShops(s).filter((x) => synergyIdsOf(x.category).includes(id));
    // 同業態開第二間不疊加；不同業態依先後順序疊加（餐期另算：看餐飲種類數）
    const dup = open.find((x) => x.category === shop.category);
    const covered = dup && dup.id !== shop.id ? `（同業態已由「${dup.name}」提供，重複不加成）` : "";
    const order = [...new Set(open.map((x) => x.category))];
    const rank = order.indexOf(shop.category) + 1;
    const share = rank > 1 && !covered && id !== "meal" ? `（第 ${rank} 種業態，加成 ${Math.round((SYNERGY.stack[rank - 1] ?? 0) * 100)}%）` : "";
    const groups = Math.round(s.today?.synergy?.[id] ?? 0);
    return { id, text: `${head}${covered}${share}${groups > 0 ? `。全館今天因此多 ${groups} 組` : ""}` };
  });
}

export function facilitySynergyNote(s: Pick<MallState, "today">, kind: FacilityKind): string {
  const groups = Math.round(s.today?.synergy?.[kind] ?? 0);
  return `附帶效益・${FACILITY_BY_KIND[kind]?.name ?? kind}：${FACILITY_SYNERGY[kind].desc}${groups > 0 ? `。今天帶來 ${groups} 組` : ""}`;
}
