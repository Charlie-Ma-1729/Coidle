// 哪些事業能把自己的品牌開進商場、開成什麼業態、品牌的知名度與品質從哪裡來、同時能進幾間。純函式。
// 外食用研發室的品牌（一個品牌一個業態）；其他事業每個對應業態各有一個自有品牌，只要取名，知名度與品質跟著事業現況走。
import { foodOf, type FoodStore } from "./deep/foodRules";
import type { HotelDeep } from "./deep/hotelData";
import { pharmaOf } from "./deep/pharmaRules";
import { artistsOf } from "./deep/talentRules";
import { techOf } from "./deep/techRules";
import type { GState } from "./ventureKit";

/** 非外食事業的進駐資料：各業態的品牌名、已進駐的店。全部可選（舊存檔沒有） */
export interface VentureEntry {
  names?: Record<string, string>;
  stores?: FoodStore[];
}

/** 外食以外的事業可以開的業態 */
export const ENTRY_TARGETS: Record<string, readonly string[]> = {
  pharma: ["drugstore", "cosmetics", "clinic"],
  tech: ["mobile_shop", "electronics"],
  logistics: ["print_shop", "luggage"],
  rail: ["travel_agency", "convenience"],
  finance: ["bank_branch", "insurance_shop"],
  energy: ["ev_charging"],
  staffing: ["cram_school", "conference", "language_school"],
  hotel: ["hotel", "capsule_hotel", "quick_massage"],
  talent: ["event_space", "planetarium"],
};

export interface EntryOption {
  vkey: string;
  /** 存進申請單的品牌代號：外食＝研發品牌 id，其他＝業態 id */
  brand: string;
  cat: string;
  /** 空字串＝還沒取名 */
  name: string;
  fame: number;
  /** 0–100 */
  q: number;
  /** 這個業態已進駐幾間、最多幾間（null＝不限） */
  used: number;
  max: number | null;
}

/** 事業狀態的最小形狀（通用事業 GState 或舊式人力派遣都可以） */
export type EntryVenture = Partial<GState> & { entry?: VentureEntry; classes?: number; xp?: Record<string, number> | { dispatch: number; training: number } };

export const entryKindOf = (vkey: string): string => vkey.split("#")[0]!;

const clamp100 = (x: number): number => Math.round(Math.min(100, Math.max(0, x)));

export function entryStores(vkey: string, v: EntryVenture): FoodStore[] {
  return (entryKindOf(vkey) === "food" ? foodOf(v as GState).stores : v.entry?.stores) ?? [];
}

export function setEntryStores(vkey: string, v: EntryVenture, stores: FoodStore[]): void {
  if (entryKindOf(vkey) === "food") foodOf(v as GState).stores = stores;
  else (v.entry ??= {}).stores = stores;
}

/** 同一業態同時能進駐幾間（受事業本身的規模限制）；null＝不限 */
export function entryCapacity(kind: string, v: EntryVenture, cat: string): number | null {
  const a = v.assets ?? {};
  const classes = v.classes ?? 0;
  switch (kind) {
    case "pharma":
      return cat === "clinic" ? a.clinic ?? 0 : a.store ?? 0;
    case "tech":
      return Math.ceil((a.locker ?? 0) / (cat === "electronics" ? 3 : 2));
    case "logistics":
      return Math.ceil((a.trucks ?? 0) / 3);
    case "rail":
      return Math.ceil((a.stations ?? 0) / (cat === "convenience" ? 2 : 3));
    case "finance":
      return a.branch ?? 0;
    case "energy":
      return Math.ceil(plantsOf(v) / 2);
    case "staffing":
      return cat === "conference" ? Math.floor(classes / 3) : cat === "language_school" ? Math.ceil(classes / 3) : Math.ceil(classes / 2);
    case "hotel":
      return cat === "quick_massage" ? Math.floor(hotelRooms(v) / 30) : Math.floor(hotelRooms(v) / 20);
    case "talent":
      return Math.floor(artistsOf(v as { deep?: Record<string, unknown> }).length / (cat === "planetarium" ? 4 : 3));
    default:
      return null;
  }
}

const hotelOf = (v: EntryVenture): HotelDeep | undefined => v.deep?.hotel as HotelDeep | undefined;
function hotelRooms(v: EntryVenture): number {
  const rooms = hotelOf(v)?.rooms;
  return rooms ? Object.values(rooms).reduce((a, n) => a + (n ?? 0), 0) : v.assets?.rooms ?? 0;
}

/** 能源事業的發電機組數：深度版記在各場址底下，舊資產是太陽能機組 */
function plantsOf(v: EntryVenture): number {
  const sites = (v.deep?.energy as { sites?: { units: { n: number }[] }[] } | undefined)?.sites ?? [];
  return sites.reduce((t, x) => t + x.units.reduce((m, u) => m + u.n, 0), v.assets?.solar ?? 0);
}

/** 知名度與品質（0–100），跟著事業現況 */
function standing(kind: string, v: EntryVenture, cat: string): { fame: number; q: number } {
  const a = v.assets ?? {};
  switch (kind) {
    case "pharma": {
      const rep = pharmaOf(v as GState).rep ?? 50;
      const n = cat === "clinic" ? a.clinic ?? 0 : a.store ?? 0;
      return { fame: clamp100(rep * 0.7 + n * 4), q: clamp100(rep) };
    }
    case "tech": {
      const d = techOf(v as GState);
      const rep = d.rep ?? 50;
      return { fame: clamp100(rep * 0.5 + Math.sqrt(d.users ?? 0) / 4), q: clamp100(rep) };
    }
    case "staffing": {
      const xp = (v.xp as { training?: number } | undefined)?.training ?? 0;
      return { fame: clamp100(25 + (v.classes ?? 0) * 6), q: clamp100(40 + Math.min(55, xp / 4)) };
    }
    case "hotel": {
      const rep = hotelOf(v)?.rep;
      const rating = rep?.rating ?? 3.5;
      return { fame: clamp100(20 + (rating - 3) * 25 + Math.sqrt(rep?.n ?? 0)), q: clamp100((rating - 1) * 25) };
    }
    case "talent": {
      const list = artistsOf(v as { deep?: Record<string, unknown> });
      const avg = (f: (x: (typeof list)[number]) => number) => (list.length ? list.reduce((s, x) => s + f(x), 0) / list.length : 0);
      return { fame: clamp100(avg((x) => x.pop) + list.length * 2), q: clamp100(avg((x) => x.skill)) };
    }
    case "logistics":
    case "rail":
    case "finance":
    case "energy": {
      // 沒有自己的知名度：口碑加上規模
      const rep = (v.deep?.[kind] as { rep?: number } | undefined)?.rep ?? 50;
      const n = kind === "energy" ? plantsOf(v) : ((kind === "logistics" ? a.trucks : kind === "rail" ? a.stations : a.branch) ?? 0);
      return { fame: clamp100(rep * 0.5 + n * 4), q: clamp100(rep) };
    }
    default:
      return { fame: 0, q: 0 };
  }
}

/** 這個事業可以拿去申請進駐的品牌 */
export function entryOptions(vkey: string, v: EntryVenture): EntryOption[] {
  const kind = entryKindOf(vkey);
  const stores = entryStores(vkey, v);
  if (kind === "food") {
    const d = foodOf(v as GState);
    const fame = clamp100(d.aw ?? 0);
    return (d.brands ?? []).filter((b) => b.cat).map((b) => ({ vkey, brand: b.dish, cat: b.cat!, name: b.name, fame, q: b.q, used: stores.filter((x) => x.brand === b.dish).length, max: null }));
  }
  return (ENTRY_TARGETS[kind] ?? []).map((cat) => ({
    vkey,
    brand: cat,
    cat,
    name: v.entry?.names?.[cat] ?? "",
    ...standing(kind, v, cat),
    used: stores.filter((x) => x.brand === cat).length,
    max: entryCapacity(kind, v, cat),
  }));
}
