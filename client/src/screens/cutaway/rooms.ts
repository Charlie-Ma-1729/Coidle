// 房間剖面主畫面的純邏輯（食品、藥妝、科技、金融、人力、賽馬）：有哪些房間、點了去哪一頁、各有幾座。不碰 Pixi／DOM。
import { assetOf, clinicsOf, depotsOf, fcOf, hubsOf, labsOf, lockersOf, outletsOf, plantsOf, shelvesOf, storesOf, towersOf, type GState } from "@coidle/shared";

export type Theme = "teller" | "vault" | "cards" | "insurance" | "loan" | "broker" | "classroom" | "dispatch" | "kitchen" | "lab" | "shelf" | "diner" | "office" | "boss" | "drugstore" | "clinic" | "depot" | "market" | "fulfil" | "locker" | "pay" | "server" | "track" | "stand" | "stable" | "pasture" | "foodcourt" | "parking";

export interface RoomDef {
  theme: Theme;
  name: string;
  /** 點房間打開哪一頁 */
  tab: string;
  /** 還沒蓋（0 座）時改開這一頁（建置在別頁的事業） */
  buildTab?: string;
  /** 設施座數；省略＝不是設施（辦公室），永遠開著 */
  count?: (v: GState) => number;
  /** 這間房的下單 slot（見 shared/src/game/orders.ts）；「:」結尾＝比對前綴 */
  orders?: string[];
  /** 下單中的說法（預設「施工中」） */
  word?: string;
}

const deep = <T,>(v: GState, kind: string): T | undefined => (v.deep as Record<string, unknown> | undefined)?.[kind] as T | undefined;

const owned = (id: string) => (v: GState) => v.assets?.[id] ?? 0;

export const CUTAWAYS: Record<string, { sign: number; rooms: RoomDef[] }> = {
  keiba: {
    sign: 0xe0b84a,
    rooms: [
      { theme: "track", name: "跑道（進場內）", tab: "map", count: owned("course"), orders: ["a:course"] },
      { theme: "stand", name: "看台", tab: "stand", count: owned("stand"), orders: ["a:stand"] },
      { theme: "stable", name: "廄舍", tab: "stable", count: owned("stable"), orders: ["a:stable"] },
      { theme: "pasture", name: "繁殖牧場", tab: "farm", count: owned("farm"), orders: ["a:farm"] },
      { theme: "foodcourt", name: "美食層", tab: "food", count: (v) => deep<{ shops?: unknown[] }>(v, "keiba")?.shops?.length ?? 0 },
      { theme: "parking", name: "停車接駁", tab: "park", count: (v) => (v.assets?.parking ?? 0) + (v.assets?.shuttle ?? 0), orders: ["a:parking", "a:shuttle"] },
    ],
  },
  finance: {
    sign: 0xe0c060,
    rooms: [
      { theme: "teller", name: "分行櫃台", tab: "branch", count: (v) => assetOf(v, "branch"), orders: ["a:branch"] },
      { theme: "vault", name: "金庫準備金", tab: "reserve" },
      { theme: "cards", name: "發卡中心", tab: "card", count: (v) => assetOf(v, "center"), orders: ["a:center"] },
      { theme: "insurance", name: "保險公司", tab: "ins" },
      { theme: "loan", name: "放款部", tab: "lend" },
      { theme: "broker", name: "證券營業所", tab: "broker", count: (v) => assetOf(v, "broker"), orders: ["a:broker"] },
      { theme: "boss", name: "社長室", tab: "boss" },
    ],
  },
  staffing: {
    sign: 0xf0c040,
    rooms: [
      { theme: "classroom", name: "補習教室", tab: "class", count: (v) => (v as unknown as { classes?: number }).classes ?? 0, orders: ["w:classes"], word: "開班準備中" },
      { theme: "dispatch", name: "派遣人員", tab: "disp", count: (v) => (v as unknown as { workers?: number }).workers ?? 0, orders: ["w:workers"], word: "招募中" },
      { theme: "office", name: "營運室", tab: "ops" },
      { theme: "boss", name: "社長室", tab: "boss" },
    ],
  },
  food: {
    sign: 0xff8a3a,
    rooms: [
      { theme: "kitchen", name: "中央廚房", tab: "plant", count: plantsOf, orders: ["a:plant"] },
      { theme: "lab", name: "品牌研發", tab: "brand", count: (v) => v.assets.lab ?? 0, orders: ["a:lab"] },
      { theme: "shelf", name: "超市櫃位", tab: "shelf", count: shelvesOf, orders: ["a:shelf"] },
      { theme: "diner", name: "外食分店", tab: "sales", count: (v) => outletsOf(v).length, orders: ["outlet:"] },
      { theme: "office", name: "營運室", tab: "ops" },
      { theme: "boss", name: "社長室", tab: "boss" },
    ],
  },
  pharma: {
    sign: 0x52b788,
    rooms: [
      { theme: "drugstore", name: "藥妝店", tab: "store", count: storesOf, orders: ["a:store"] },
      { theme: "clinic", name: "診所", tab: "clinic", count: clinicsOf, orders: ["a:clinic"] },
      { theme: "depot", name: "倉庫備貨", tab: "depot", count: depotsOf, orders: ["a:depot"] },
      { theme: "lab", name: "製藥研發", tab: "rnd", count: labsOf, orders: ["a:lab"] },
      { theme: "market", name: "市場情報", tab: "market" },
      { theme: "boss", name: "社長室", tab: "boss" },
    ],
  },
  tech: {
    sign: 0x4fe3ff,
    rooms: [
      { theme: "fulfil", name: "物流中心", tab: "fc", count: fcOf, orders: ["a:fc"] },
      { theme: "locker", name: "取貨櫃", tab: "locker", count: lockersOf, orders: ["a:locker"] },
      { theme: "pay", name: "支付據點", tab: "pay", count: hubsOf, orders: ["a:hub"] },
      { theme: "server", name: "基地台機房", tab: "data", count: towersOf, orders: ["a:tower"] },
      { theme: "shelf", name: "品牌代理", tab: "agency" },
      { theme: "office", name: "營運室", tab: "ops" },
      { theme: "boss", name: "社長室", tab: "boss" },
    ],
  },
};

export const ROOM_W = 128;
/** 店面之間的走道、上下邊界 */
export const GAP_X = 10;
export const GAP_Y = 30;
export const EDGE = 12;
/** 最上排店面上方留給天空和遠景的高度 */
export const SKY = 34;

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

/** 直向 2 欄、橫向 3 欄（四間的排 2×2）；每間是獨立的店面，不疊成一棟樓 */
export function planFor(kind: string, v: GState, portrait: boolean): Plan {
  const cols = portrait || CUTAWAYS[kind]!.rooms.length === 4 ? 2 : 3;
  const h = portrait ? 126 : 112;
  const defs = CUTAWAYS[kind]!.rooms;
  return {
    W: cols * ROOM_W + (cols + 1) * GAP_X,
    H: SKY + EDGE + Math.ceil(defs.length / cols) * (h + GAP_Y) + EDGE,
    rooms: defs.map((def, i) => ({ x: GAP_X + (i % cols) * (ROOM_W + GAP_X), y: SKY + EDGE + Math.floor(i / cols) * (h + GAP_Y), w: ROOM_W, h, def, n: def.count ? def.count(v) : 1 })),
  };
}
