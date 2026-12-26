import type { DayWeather, Weather } from "@coidle/shared";
import type { FloorLinkKind } from "./floorplan";
import type { GlyphKey } from "./glyphs";

/**
 * 場景只依賴這份精簡模型，不直接吃整個 PublicMallState：
 * - Phase 0：由 fixtures.ts 手寫資料（不需伺服器）
 * - Phase 2：由轉接器從 PublicMallState 產生
 */

/** 店面原型：84 種業種只對應到少數幾種室內擺設 */
export type Archetype = "cafe" | "counter" | "shelf" | "rack" | "arcade";

export type ShopFlag = "complaint" | "stockout" | "broken" | "stale" | "regular";

export type LotState = "open" | "closed" | "building" | "empty";

export interface StageShop {
  id: string;
  slot: number;
  name: string;
  /** 業種名稱（顯示用） */
  category: string;
  archetype: Archetype;
  /** 招牌主色（0xRRGGBB） */
  color: number;
  /** 自家集團的自有品牌店（店名用金色） */
  chain?: boolean;
  /** 藝人新作：gold＝首發店、small＝上架店 */
  poster?: "gold" | "small";
  /** 有政府特許商品在賣：店面掛「特許」牌與櫃台 */
  license?: boolean;
  /** 首發當天的簽售隊伍 */
  queue?: "normal" | "big" | "ticket";
  level: number;
  mode: "direct" | "lease";
  state: LotState;
  price: number;
  stock: number;
  freshness: number;
  todayRevenue: number;
  todayGroups: number;
  flags: ShopFlag[];
  /** 0–1，施工進度（state = building） */
  progress?: number;
}

export interface StageLot {
  slot: number;
  shop: StageShop | null;
  /** 墓碑：這格被哪個 slot（大店）吸收；畫面上併進那間店的寬房間，不能點、不是空地 */
  into?: number;
  /** 空店面的舊裝潢 */
  legacy?: { name: string; level: number; days: number; fromLease: boolean; archetype: Archetype; color: number };
}

export interface ExpandState {
  /** 已擴建幾個／上限 */
  n: number;
  max: number;
  cost: number;
  canBuy: boolean;
  reason: string | null;
}

export interface StageFloor {
  id: string;
  label: string;
  name: string;
  lots: StageLot[];
  /** 地面層（1F）：主走道兩端是對外街道門；其他樓層客人只能搭電扶梯／電梯 */
  ground?: boolean;
  /** 賽馬場的攤位街版型 */
  stalls?: boolean;
  /** 露天樓層（屋頂廣場）：風雨直接打在整層上 */
  outdoor?: boolean;
  /** 非地面層另外連通的外部出入口（車站連通道、停車場） */
  links?: FloorLinkKind[];
  /** 這個樓層對應的區域 id（真實資料才有） */
  zoneId?: string;
  /** 大型設施樓層（停車場、影城）：沒有店面格，畫面用設施面板；units 為 [from, to) */
  facility?: { kind: string; from: number; to: number; part?: "lobby" };
  description?: string;
  /** 尚未解鎖時，需要的商場等級；已解鎖為 null */
  lockedLevel?: number | null;
  /** 破產程序（預告／再生／清算／歇業）：平面圖貼封條、顯示管財人與歇業告示（docs/bankruptcy.md） */
  notice?: "warn" | "rehab" | "bankrupt" | "closed";
  /** 可擴建時的資訊；已達上限或未解鎖為 null */
  expand?: ExpandState | null;
}

export type Severity = "urgent" | "decision" | "opportunity" | "info";

export type HubId = "operate" | "guests" | "social" | "shadow" | "develop" | "finance" | "world";

/** 點待辦項目的主要動作要去哪裡 */
export type AttentionTarget =
  | { kind: "shop"; shopId: string }
  | { kind: "hub"; hub: HubId; tab?: string; /** 補貨與供應：直接跳到這個貨品家族的供應商頁 */ supplyFam?: string; /** 世界 → 名錄：直接展開這座商場（反擊用），並預選客群 */ focus?: { key: string; persona?: string } }
  | { kind: "menu"; page: "goals" | "achievements" | "help" | "all" }
  | { kind: "event"; uid: string }
  | { kind: "inspection"; uid: string }
  | { kind: "site" };

/** 待辦中心的單一項目（由 ui/attention.ts 從真實狀態產生） */
export interface AttentionItem {
  id: string;
  severity: Severity;
  icon: GlyphKey;
  title: string;
  detail?: string;
  cta: string;
  target: AttentionTarget;
}

/** 項目若指向某間店，回傳店 id（場景氣泡與樓層紅點用） */
export function attentionShopId(it: AttentionItem): string | null {
  return it.target.kind === "shop" ? it.target.shopId : null;
}

export interface StageSecurity {
  guard: 0 | 1 | 2 | 3;
  /** 已開放的樓層（由下而上的區域 id）與地面層；保全上下樓、警察進出都靠它 */
  floors?: string[];
  ground?: string;
  /** 正在被鬧場 */
  /** 鬧事現場：n＝鬧事人數（0＝已經散了）、wild＝鬧大了、police＝警察到場後的結果 */
  /** zone＝那群人現在在哪一層（缺＝1F） */
  rowdy?: { n: number; wild: boolean; police?: "arrested" | "persuaded"; zone?: string };
  /** 被爆料：門口有記者 */
  press?: { weekly: boolean };
  /** 水軍洗版：門口上方冒出一堆評價泡泡 */
  reviews?: { good: boolean };
  /** 來路不明的貨在卸車 */
  blackTruck?: boolean;
  /** 稅務或查緝人員在館內搬箱子 */
  raid?: boolean;
  /** 自治會燈籠、道上的人、官員的黑頭車 */
  guild?: boolean;
  gang?: boolean;
  official?: boolean;
}

export interface StageModel {
  mallName: string;
  /** 所在車站（階段 7.5；沒位置＝沒有）：HUD 顯示站名、B1 連通道依站型換外觀 */
  site?: { name: string; type: string; typeName: string };
  floors: StageFloor[];
  funds: number;
  todayProfit: number;
  todayRevenue: number;
  todayGroups: number;
  level: number;
  stars: number;
  localRep: number;
  touristHeat: number;
  cleanliness: number;
  equipment: number;
  /** 遊戲內時間，從 0 點起算的分鐘數 */
  minuteOfDay: number;
  dateLabel: string;
  /** 今天的日曆標籤（國定假日、黃金週…）；平凡的一天為 null */
  dateBadge: string | null;
  /** 休息日（週末或假日）：人潮用假日的樣子 */
  weekend: boolean;
  /** 清潔等級（0 不做、1 標準、2 加強）：決定下雨天會不會加派清潔員 */
  cleaningLevel: 0 | 1 | 2;
  /** 保全與鬧場（暗潮湧動）；沒有＝不畫 */
  security?: StageSecurity;
  /** 政府相關的場景物件（命名權看板、委託公告欄、整備工程圍籬、競馬開催旗） */
  civic?: { naming: boolean; desk: boolean; works: boolean; race: boolean };
  /** 此刻的天氣（含事件強制的天氣） */
  weather: Weather;
  /** 明日預報；沒有「客流預測」科技時為 null */
  tomorrow: DayWeather | null;
  openHour: number;
  closeHour: number;
  attention: AttentionItem[];
}

/** 平面圖的版型鍵：店面格或出入口條件變了才需要重排平面圖 */
export function planKey(floor: StageFloor): string {
  return floor.lots.map((l) => (l.into === undefined ? l.slot : `${l.slot}>${l.into}`)).join(",") + "|" + (floor.ground ? "g" : "") + (floor.links ?? []).join("+") + (floor.stalls ? "s" : "");
}

/** 營業中才會有人潮與店員 */
export function isShopActive(s: StageShop | null | undefined): s is StageShop {
  return !!s && s.state === "open";
}

/** 會改變房間外觀的欄位（狀態、原型、招牌色、施工進度、鎖定）；其他欄位變動不需要重畫房間 */
export function lotSignature(floor: StageFloor): string {
  return (
    (floor.lockedLevel ?? "") +
    "|" +
    (floor.notice ?? "") +
    "|" +
    floor.lots.map((l) => `${l.slot}:${l.legacy ? `${l.legacy.color}/${l.legacy.level}/${l.legacy.days}/${l.legacy.fromLease}` : ""}:${l.shop?.state ?? "-"}:${l.shop?.archetype ?? ""}:${l.shop?.color ?? ""}:${Math.round((l.shop?.progress ?? 0) * 20)}`).join("|")
  );
}
