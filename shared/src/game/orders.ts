// 事業的「下單到到貨」：花錢當下只記訂單，工期到了（遊戲日）才真的增加設施／人員。
// 1 遊戲日＝真實 4 小時。不動產、私鐵、電力、掘削溫泉、自有品牌研發等原本就有工期，不走這裡。

export interface VentureOrder {
  /** 哪一種數量：a:設施、room:客房、bath:浴場、outlet:車站、fleet:車、wh:倉庫、base:營業所、hire:職位、doc:醫師、w:派遣／班級 */
  slot: string;
  n: number;
  /** 到貨的遊戲日 */
  due: number;
  label: string;
  /** 下單時付的錢（算估值、撤退回收用） */
  paid: number;
}

const FAST = new Set(["a:trucks", "w:workers"]);
const MEDIUM = new Set(["a:shelf", "a:locker", "a:hub", "a:wifi", "a:buy", "a:screens", "a:broker", "a:counter", "w:classes"]);

/** 工期表（遊戲日）：招募與交車、小型設置、建物施工、執照審查、其他 */
export const ORDER_DAYS = { fast: 14, medium: 30, build: 90, license: 180, other: 60 };

/** 這種東西要幾個遊戲日 */
export function orderDays(slot: string, kind?: string): number {
  // 廣告：螢幕和製作室是開張就要的東西，照一般工期會讓新事業接不出成果、口碑崩掉
  if (kind === "ads" && slot === "a:screens") return ORDER_DAYS.fast;
  if (kind === "ads" && slot === "a:studio") return 3;
  // 照現實壓縮（docs/reality-overhaul-plan.md §3）
  if (FAST.has(slot) || /^(fleet|hire|doc):/.test(slot)) return ORDER_DAYS.fast;
  if (slot === "a:counter" || slot === "a:broker") return ORDER_DAYS.license; // 金融分行與業務要等執照審查
  if (/^(room|bath):/.test(slot)) return ORDER_DAYS.build;
  if (MEDIUM.has(slot) || /^outlet:/.test(slot)) return ORDER_DAYS.medium;
  return ORDER_DAYS.other;
}

export const ordersOf = (v: unknown): VentureOrder[] => (v as { orders?: VentureOrder[] } | undefined)?.orders ?? [];
/** 下單中（還沒到貨）的數量 */
export const orderedOf = (v: unknown, slot: string): number => ordersOf(v).reduce((n, o) => (o.slot === slot ? n + o.n : n), 0);
