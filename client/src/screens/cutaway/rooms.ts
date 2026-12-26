// 房間剖面主畫面的純邏輯（食品、藥妝、科技、賽馬）：有哪些房間、點了去哪一頁、各有幾座。不碰 Pixi／DOM。
import { clinicsOf, depotsOf, fcOf, hubsOf, labsOf, lockersOf, outletsOf, plantsOf, shelvesOf, storesOf, towersOf, type GState } from "@coidle/shared";

export type Theme = "kitchen" | "lab" | "shelf" | "diner" | "office" | "boss" | "drugstore" | "clinic" | "depot" | "market" | "fulfil" | "locker" | "pay" | "server" | "track" | "stand" | "stable" | "pasture" | "foodcourt" | "parking";

export interface RoomDef {
  theme: Theme;
  name: string;
  /** 點房間打開哪一頁 */
  tab: string;
  /** 設施座數；省略＝不是設施（辦公室），永遠開著 */
  count?: (v: GState) => number;
}

const deep = <T,>(v: GState, kind: string): T | undefined => (v.deep as Record<string, unknown> | undefined)?.[kind] as T | undefined;

const owned = (id: string) => (v: GState) => v.assets?.[id] ?? 0;

export const CUTAWAYS: Record<string, { sign: number; rooms: RoomDef[] }> = {
  keiba: {
    sign: 0xe0b84a,
    rooms: [
      { theme: "track", name: "跑道（進場內）", tab: "map", count: owned("course") },
      { theme: "stand", name: "看台", tab: "stand", count: owned("stand") },
      { theme: "stable", name: "廄舍", tab: "stable", count: owned("stable") },
      { theme: "pasture", name: "繁殖牧場", tab: "farm", count: owned("farm") },
      { theme: "foodcourt", name: "美食層", tab: "food", count: (v) => deep<{ shops?: unknown[] }>(v, "keiba")?.shops?.length ?? 0 },
      { theme: "parking", name: "停車接駁", tab: "park", count: (v) => (v.assets?.parking ?? 0) + (v.assets?.shuttle ?? 0) },
    ],
  },
  food: {
    sign: 0xff8a3a,
    rooms: [
      { theme: "kitchen", name: "中央廚房", tab: "sum", count: plantsOf },
      { theme: "lab", name: "品牌研發", tab: "brand", count: (v) => deep<{ brands?: unknown[] }>(v, "food")?.brands?.length ?? 0 },
      { theme: "shelf", name: "超市櫃位", tab: "sum", count: shelvesOf },
      { theme: "diner", name: "外食分店", tab: "sales", count: (v) => outletsOf(v).length },
      { theme: "office", name: "營運室", tab: "ops" },
      { theme: "boss", name: "社長室", tab: "sum" },
    ],
  },
  pharma: {
    sign: 0x52b788,
    rooms: [
      { theme: "drugstore", name: "藥妝店", tab: "build", count: storesOf },
      { theme: "clinic", name: "診所", tab: "build", count: clinicsOf },
      { theme: "depot", name: "倉庫備貨", tab: "market", count: depotsOf },
      { theme: "lab", name: "製藥研發", tab: "rnd", count: labsOf },
      { theme: "market", name: "市場情報", tab: "market" },
      { theme: "boss", name: "社長室", tab: "sum" },
    ],
  },
  tech: {
    sign: 0x4fe3ff,
    rooms: [
      { theme: "fulfil", name: "物流中心", tab: "build", count: fcOf },
      { theme: "locker", name: "取貨櫃", tab: "build", count: lockersOf },
      { theme: "pay", name: "支付據點", tab: "build", count: hubsOf },
      { theme: "server", name: "基地台機房", tab: "data", count: towersOf },
      { theme: "office", name: "營運室", tab: "ops" },
      { theme: "boss", name: "社長室", tab: "sum" },
    ],
  },
};

export const ROOM_W = 128;
export const ROOF = 28;
export const GROUND = 14;

export interface Room {
  x: number;
  y: number;
  w: number;
  h: number;
  def: RoomDef;
  /** 座數（辦公室固定 1） */
  n: number;
}

export interface Plan {
  W: number;
  H: number;
  rooms: Room[];
}

/** 直向 2 欄 3 層、橫向 3 欄 2 層 */
export function planFor(kind: string, v: GState, portrait: boolean): Plan {
  const cols = portrait ? 2 : 3;
  const h = portrait ? 126 : 96;
  const defs = CUTAWAYS[kind]!.rooms;
  return {
    W: cols * ROOM_W + 8,
    H: ROOF + Math.ceil(defs.length / cols) * h + GROUND,
    rooms: defs.map((def, i) => ({ x: 4 + (i % cols) * ROOM_W, y: ROOF + Math.floor(i / cols) * h, w: ROOM_W, h, def, n: def.count ? def.count(v) : 1 })),
  };
}
