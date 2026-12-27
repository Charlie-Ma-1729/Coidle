// 物流深度事業的內容池（純資料）。設計見 docs/venture-logistics.md §2 B；數字是暫定值，用 logisticssweep.ts 調。
// 貨主與同業一律引用世界企業登記簿（entity id），名稱與介紹由登記簿提供，這裡不另存。

import { VENTURE, vCap, vScale, ventureCapexMult } from "../economy";
export type RouteClass = "S" | "M" | "L" | "XL";
export type CargoTag = "cold" | "frozen" | "fragile" | "hazmat" | "heavy" | "timed" | "parcel";
export type RouteGroup = "kinki" | "kanto" | "chubu" | "tohoku" | "kyushu" | "hokkaido" | "trunk";
export type RouteRisk = "rain" | "storm_coast" | "snow" | "jam" | "mountain" | "koyo";

/** 決定性雜湊（與 server/src/sim/rng 的 hash32 同演算法；shared 自己一份避免反向依賴） */
export function h32(a: number, b: number): number {
  let h = (a ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (b >>> 0), 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}
/** 0–1 的決定性亂數 */
export const u01 = (a: number, b: number, c = 0): number => h32(h32(a, b), c) / 4294967296;
export const strHash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h >>> 0;
};

// ───────── 貨品（B2） ─────────
export interface CargoDef {
  id: string;
  name: string;
  /** 單價倍率 */
  mult: number;
  tags: CargoTag[];
}
export const CARGO: CargoDef[] = [
  { id: "dry_food", name: "常溫食品", mult: 1.0, tags: [] },
  { id: "fresh", name: "生鮮冷藏", mult: 1.35, tags: ["cold"] },
  { id: "frozen_food", name: "冷凍食品", mult: 1.5, tags: ["frozen"] },
  { id: "drinks", name: "酒類飲料", mult: 1.05, tags: ["heavy"] },
  { id: "daily", name: "日用雜貨", mult: 1.0, tags: [] },
  { id: "apparel", name: "服飾", mult: 0.95, tags: [] },
  { id: "electronics", name: "精密電子", mult: 1.25, tags: ["fragile"] },
  { id: "books", name: "書籍文創", mult: 0.95, tags: [] },
  { id: "pharma", name: "醫藥品", mult: 1.6, tags: ["timed", "fragile"] },
  { id: "moving", name: "搬家大件", mult: 1.2, tags: [] },
  { id: "heavy_goods", name: "建材重貨", mult: 0.85, tags: ["heavy"] },
  { id: "hazmat", name: "危險品", mult: 1.7, tags: ["hazmat"] },
];

// ───────── 路線（B3＋§J 近畿起步線） ─────────
export interface RouteDef {
  id: string;
  name: string;
  group: RouteGroup;
  cls: RouteClass;
  /** 單趟基準價（¥） */
  fare: number;
  /** 一趟耗掉幾個車輛 slot */
  slots: number;
  risks: RouteRisk[];
  /** 需要的許可階 */
  permit: number;
  /** 開線費（一次性）；起步近畿線較便宜 */
  openFee: number;
  /** 距離係數（油耗與耗 slot 的倍率，§J：近畿 1.0） */
  dist: number;
}
export const ROUTES: RouteDef[] = [
  // 近畿起步線
  { id: "rk_osaka", name: "大阪市內共同配送", group: "kinki", cls: "S", fare: vScale(6500), slots: 0.5, risks: ["jam", "rain"], permit: 1, openFee: vScale(0), dist: 1 },
  { id: "rk_bay", name: "大阪港↔神戶港 灣岸線", group: "kinki", cls: "S", fare: vScale(7500), slots: 0.5, risks: ["storm_coast"], permit: 1, openFee: vScale(0), dist: 1 },
  { id: "rk_hanshin", name: "阪神間・北大阪線", group: "kinki", cls: "M", fare: vScale(10500), slots: 1, risks: ["rain"], permit: 2, openFee: vScale(150_000), dist: 1 },
  { id: "rk_kyoto", name: "京都南・京都市內線", group: "kinki", cls: "M", fare: vScale(13500), slots: 1, risks: ["koyo", "jam"], permit: 2, openFee: vScale(200_000), dist: 1 },
  { id: "rk_nara", name: "奈良線（南阪奈道路）", group: "kinki", cls: "M", fare: vScale(11500), slots: 1, risks: ["rain", "mountain"], permit: 2, openFee: vScale(200_000), dist: 1 },
  { id: "rk_wakayama", name: "和歌山線（阪和道）", group: "kinki", cls: "M", fare: vScale(13000), slots: 1, risks: ["storm_coast"], permit: 2, openFee: vScale(250_000), dist: 1 },
  // 幹線（跨區，總部在近畿也能跑）
  { id: "r_nagoya", name: "名古屋（東名）線", group: "trunk", cls: "L", fare: vScale(26_000), slots: 3, risks: ["jam", "snow"], permit: 2, openFee: vScale(600_000), dist: 1.15 },
  { id: "r_osaka", name: "大阪↔關東（新東名・名神）幹線", group: "trunk", cls: "L", fare: vScale(34_000), slots: 3, risks: ["jam"], permit: 2, openFee: vScale(800_000), dist: 1.3 },
  { id: "r_night", name: "夜間幹線便（深夜出發）", group: "trunk", cls: "L", fare: vScale(31_000), slots: 3, risks: [], permit: 3, openFee: vScale(800_000), dist: 1.3 },
  // 其他區域（要在當地開營業所，第 5 期）
  { id: "r_city", name: "都內共同配送（23 區）", group: "kanto", cls: "S", fare: vScale(6500), slots: 0.5, risks: ["jam", "rain"], permit: 1, openFee: vScale(300_000), dist: 1.6 },
  { id: "r_bay", name: "湾岸線（豊洲↔横浜）", group: "kanto", cls: "S", fare: vScale(7500), slots: 0.5, risks: ["storm_coast"], permit: 1, openFee: vScale(300_000), dist: 1.6 },
  { id: "r_tama", name: "多摩ニュータウン線", group: "kanto", cls: "M", fare: vScale(10_500), slots: 1, risks: ["rain"], permit: 2, openFee: vScale(300_000), dist: 1.6 },
  { id: "r_saitama", name: "大宮・埼玉線", group: "kanto", cls: "M", fare: vScale(10_000), slots: 1, risks: [], permit: 2, openFee: vScale(300_000), dist: 1.6 },
  { id: "r_chiba", name: "成田・千葉線", group: "kanto", cls: "M", fare: vScale(12_500), slots: 1, risks: ["storm_coast"], permit: 2, openFee: vScale(300_000), dist: 1.6 },
  { id: "r_hakone", name: "箱根・小田原線", group: "kanto", cls: "M", fare: vScale(13_500), slots: 1, risks: ["mountain", "rain"], permit: 2, openFee: vScale(350_000), dist: 1.6 },
  { id: "r_nikko", name: "日光・宇都宮線", group: "kanto", cls: "M", fare: vScale(14_000), slots: 1, risks: ["snow", "koyo"], permit: 2, openFee: vScale(350_000), dist: 1.6 },
  { id: "r_karuizawa", name: "軽井沢・長野線", group: "chubu", cls: "L", fare: vScale(24_000), slots: 3, risks: ["mountain", "snow"], permit: 2, openFee: vScale(700_000), dist: 1.3 },
  { id: "r_niigata", name: "新潟（関越）線", group: "chubu", cls: "L", fare: vScale(27_000), slots: 3, risks: ["snow"], permit: 2, openFee: vScale(700_000), dist: 1.3 },
  { id: "r_sendai", name: "仙台（東北道）線", group: "tohoku", cls: "L", fare: vScale(29_000), slots: 3, risks: ["snow"], permit: 2, openFee: vScale(900_000), dist: 1.9 },
  { id: "r_hiroshima", name: "広島・福岡（超長途）", group: "kyushu", cls: "XL", fare: vScale(62_000), slots: 6, risks: [], permit: 6, openFee: vScale(1_500_000), dist: 1.9 },
  { id: "r_hokkaido", name: "北海道フェリー線", group: "hokkaido", cls: "XL", fare: vScale(70_000), slots: 6, risks: ["storm_coast"], permit: 6, openFee: vScale(2_000_000), dist: 2.2 },
  { id: "r_oshima", name: "伊豆大島・離島補給", group: "kanto", cls: "M", fare: vScale(38_000), slots: 2, risks: ["storm_coast"], permit: 8, openFee: vScale(1_500_000), dist: 1.6 },
];
export const ROUTE_BY_ID: Record<string, RouteDef> = Object.fromEntries(ROUTES.map((r) => [r.id, r]));
export const routeSlots = (r: RouteDef): number => r.slots * r.dist;

// ───────── 車型（B4） ─────────
export interface VehicleDef {
  id: string;
  name: string;
  icon: string;
  price: number;
  /** 一天幾個 slot */
  slots: number;
  classes: RouteClass[];
  /** 可運的特殊貨種（cold／frozen 要冷藏車；heavy 要重型車；parcel 小件） */
  cargo: CargoTag[];
  /** 日人事 */
  labor: number;
  /** 日固定（保險、折舊、車檢） */
  fixed: number;
  /** 每 slot 油料 */
  fuel: number;
  permit: number;
  /** 載非宅配小件時，一趟吃掉的 slot 倍數（小車載不了整車的貨） */
  bulk: number;
  hint: string;
}
export const VEHICLES: VehicleDef[] = [
  { id: "van", name: "軽バン（黒ナンバー）", icon: "🚐", price: vScale(1_200_000), slots: 4, classes: ["S", "M"], cargo: ["parcel", "fragile", "timed"], labor: vScale(9000), fixed: vScale(2500), fuel: vScale(900), permit: 1, bulk: 2.0, hint: "小件宅配主力；便宜但只跑短中程" },
  { id: "ebike", name: "電動三輪宅配車", icon: "🛺", price: vScale(175_000), slots: 6, classes: ["S"], cargo: ["parcel"], labor: vScale(7000), fixed: vScale(500), fuel: vScale(150), permit: 1, bulk: 3.0, hint: "市區宅配；幾乎不燒油，只能跑市內短線" },
  { id: "t2", name: "2t 箱型車", icon: "🚛", price: vScale(1_800_000), slots: 3.5, classes: ["S", "M"], cargo: ["parcel", "fragile", "timed"], labor: vScale(11_000), fixed: vScale(3500), fuel: vScale(1300), permit: 2, bulk: 1.3, hint: "中型車，短中程百搭" },
  { id: "trucks", name: "4t 貨車", icon: "🚚", price: vScale(2_400_000), slots: 3, classes: ["S", "M", "L"], cargo: ["fragile", "timed", "heavy"], labor: vScale(12_000), fixed: vScale(5000), fuel: vScale(1700), permit: 2, bulk: 1, hint: "什麼都能跑一點的主力" },
  { id: "reefer", name: "冷凍冷藏車", icon: "🧊", price: vScale(3_600_000), slots: 3, classes: ["S", "M", "L"], cargo: ["cold", "frozen", "fragile", "timed", "heavy"], labor: vScale(12_500), fixed: vScale(7500), fuel: vScale(2000), permit: 3, bulk: 1, hint: "生鮮、冷凍、藥品的必備車；閒置時燒錢" },
  { id: "t10", name: "10t 大型車", icon: "🚜", price: vScale(4_800_000), slots: 3, classes: ["L"], cargo: ["heavy", "fragile"], labor: vScale(15_000), fixed: vScale(8000), fuel: vScale(3200), permit: 2, bulk: 1, hint: "只跑長程與重貨" },
  { id: "trailer", name: "聯結車", icon: "🚛", price: vScale(7_500_000), slots: 3, classes: ["L", "XL"], cargo: ["heavy"], labor: vScale(17_000), fixed: vScale(11_000), fuel: vScale(4200), permit: 6, bulk: 1, hint: "超長途與大宗重貨（許可 P6）" },
];
export const VEHICLE_BY_ID: Record<string, VehicleDef> = Object.fromEntries(VEHICLES.map((v) => [v.id, v]));
const CAPEX = ventureCapexMult("logistics");
for (const x of VEHICLES) x.price *= CAPEX;
export const VEHICLE_REFUND = 0.33 / CAPEX;

/** 這種車能不能跑這條路線的這種貨 */
export function canCarry(v: VehicleDef, route: RouteDef, tags: CargoTag[]): boolean {
  if (!v.classes.includes(route.cls)) return false;
  for (const t of tags) {
    if (t === "cold" || t === "frozen") {
      if (!v.cargo.includes(t)) return false;
    } else if (t === "heavy") {
      if (!v.cargo.includes("heavy")) return false;
    } else if (t === "parcel") {
      if (!v.cargo.includes("parcel") && v.id !== "trucks") return false;
    }
  }
  return true;
}

// ───────── 倉庫（B5） ─────────
export interface WarehouseDef {
  id: string;
  name: string;
  icon: string;
  price: number;
  /** 儲位數（0＝不出租） */
  pallets: number;
  rent: number;
  daily: number;
  permit: number;
  /** 每日基準需求（儲位） */
  demand: number;
  hint: string;
  /** 這個倉庫需要什麼（電費重的跟 powerPrice 之類，第 5 期連動） */
  special?: "xdock" | "sort";
}
export const WAREHOUSES: WarehouseDef[] = [
  { id: "wh_dry", name: "常溫倉庫", icon: "🏬", price: vScale(4_000_000), pallets: 200, rent: vScale(320), daily: vScale(26_000), permit: 1, demand: 300, hint: "最便宜，競爭也最激烈" },
  { id: "cold", name: "冷藏倉庫", icon: "🧊", price: vScale(7_000_000), pallets: 120, rent: vScale(720), daily: vScale(38_000), permit: 3, demand: 150, hint: "降商場囤貨損耗（舊規則）；冷藏需求穩定" },
  { id: "wh_frozen", name: "冷凍倉庫", icon: "❄️", price: vScale(11_000_000), pallets: 100, rent: vScale(780), daily: vScale(62_000), permit: 3, demand: 90, hint: "電費重；租金高但需求少" },
  { id: "wh_hazmat", name: "危險品倉庫", icon: "☢️", price: vScale(6_000_000), pallets: 60, rent: vScale(900), daily: vScale(30_000), permit: 3, demand: 40, hint: "租金高；消防稽查事件率加倍" },
  { id: "wh_xdock", name: "越庫中心", icon: "🔀", price: vScale(8_000_000), pallets: 0, rent: vScale(0), daily: vScale(22_000), permit: 2, demand: 0, special: "xdock", hint: "不出租；車隊成交上限 +6%（回程空車減少）" },
  { id: "wh_sort", name: "宅配分揀中心", icon: "📦", price: vScale(21_000_000), pallets: 0, rent: vScale(0), daily: vScale(40_000), permit: 4, demand: 0, special: "sort", hint: "不出租；宅配線產能 ×1.15、準點 +2 點（許可 P4）" },
];
export const WAREHOUSE_BY_ID: Record<string, WarehouseDef> = Object.fromEntries(WAREHOUSES.map((w) => [w.id, w]));
for (const x of WAREHOUSES) x.price *= CAPEX;
export const WAREHOUSE_REFUND = 0.3 / CAPEX;
export const WAREHOUSE_MAX = 3;

// ───────── 貨主（B1，全部引用登記簿） ─────────
export interface ShipperDef {
  /** 登記簿 id：sup:… / g:… / co:… */
  entity: string;
  /** 供應家族（決定受哪個供應衝擊影響）；g:/co: 手動指定，sup: 直接取其 family */
  family?: string;
  baseJobs: number;
  /** 月 → 需求倍率 */
  season: Partial<Record<number, number>>;
  tags: CargoTag[];
  cargo: string;
  /** 主要走的路線與權重（總和 1） */
  routes: [string, number][];
  /** 往其他區域的需求（要在當地設營業所、路線開通才會出現；權重不計入 routes 的總和 1） */
  ext?: [string, number][];
  /** 價格敏感度 β */
  priceSens: number;
  payDays: number;
  permit: number;
  minRep: number;
}
const flat = {} as Partial<Record<number, number>>;
export const SHIPPERS: ShipperDef[] = [
  { entity: "sup:sea_asaichi", baseJobs: 6, season: { 12: 1.3, 1: 0.85 }, tags: ["cold", "timed"], cargo: "fresh", routes: [["rk_osaka", 0.4], ["rk_hanshin", 0.3], ["rk_kyoto", 0.3]], priceSens: 1.0, payDays: 7, permit: 3, minRep: 0 },
  { entity: "sup:meat_maru", baseJobs: 5, season: { 12: 1.2 }, tags: ["cold"], cargo: "fresh", routes: [["rk_osaka", 0.4], ["rk_hanshin", 0.3], ["rk_wakayama", 0.3]], priceSens: 0.9, payDays: 7, permit: 3, minRep: 0 },
  { entity: "sup:prod_market", baseJobs: 7, season: { 7: 1.2, 8: 1.2 }, tags: ["cold"], cargo: "fresh", routes: [["rk_osaka", 0.3], ["rk_nara", 0.3], ["rk_kyoto", 0.4]], ext: [["r_karuizawa", 0.2]], priceSens: 1.1, payDays: 7, permit: 3, minRep: 0 },
  { entity: "sup:prod_north", baseJobs: 5, season: { 7: 1.15, 8: 1.15, 10: 1.1 }, tags: ["cold", "heavy"], cargo: "fresh", routes: [["r_nagoya", 0.6], ["rk_kyoto", 0.4]], ext: [["r_niigata", 0.5], ["r_karuizawa", 0.3]], priceSens: 1.2, payDays: 14, permit: 3, minRep: 30 },
  { entity: "sup:grain_yoneda", baseJobs: 4, season: flat, tags: [], cargo: "dry_food", routes: [["rk_hanshin", 0.4], ["rk_nara", 0.3], ["rk_osaka", 0.3]], priceSens: 1.3, payDays: 14, permit: 2, minRep: 0 },
  { entity: "sup:sweet_kanmi", baseJobs: 3, season: { 2: 1.8, 12: 1.5 }, tags: ["fragile"], cargo: "dry_food", routes: [["rk_osaka", 0.5], ["rk_kyoto", 0.5]], priceSens: 0.9, payDays: 14, permit: 2, minRep: 0 },
  { entity: "sup:drink_nada", baseJobs: 4, season: { 12: 1.6, 7: 1.2 }, tags: ["heavy"], cargo: "drinks", routes: [["rk_hanshin", 0.5], ["rk_bay", 0.3], ["r_nagoya", 0.2]], priceSens: 1.2, payDays: 14, permit: 2, minRep: 0 },
  { entity: "g:asagiri_foods", family: "grain", baseJobs: 8, season: { 12: 1.3, 8: 1.1 }, tags: ["frozen"], cargo: "frozen_food", routes: [["r_nagoya", 0.4], ["rk_hanshin", 0.3], ["r_osaka", 0.2], ["r_night", 0.1]], ext: [["r_city", 0.3], ["r_saitama", 0.2], ["r_sendai", 0.25], ["r_tama", 0.2]], priceSens: 1.4, payDays: 30, permit: 3, minRep: 45 },
  { entity: "g:seiryu_beverage", family: "drinks", baseJobs: 6, season: { 7: 1.5, 8: 1.5, 6: 1.25, 12: 1.2 }, tags: ["heavy"], cargo: "drinks", routes: [["rk_osaka", 0.3], ["rk_hanshin", 0.3], ["rk_wakayama", 0.2], ["rk_nara", 0.2]], ext: [["r_city", 0.3], ["r_chiba", 0.2], ["r_sendai", 0.2], ["r_hakone", 0.15]], priceSens: 1.3, payDays: 14, permit: 2, minRep: 0 },
  { entity: "g:shirasagi_pharma", family: "medical", baseJobs: 3, season: { 1: 1.2, 2: 1.2 }, tags: ["timed", "fragile"], cargo: "pharma", routes: [["rk_hanshin", 0.5], ["rk_kyoto", 0.5]], priceSens: 0.6, payDays: 30, permit: 3, minRep: 55 },
  { entity: "g:shinkai_medical", family: "medical", baseJobs: 3, season: flat, tags: ["timed"], cargo: "pharma", routes: [["rk_osaka", 0.6], ["rk_hanshin", 0.4]], ext: [["r_city", 0.4], ["r_tama", 0.3]], priceSens: 0.6, payDays: 30, permit: 3, minRep: 60 },
  { entity: "g:midori_drug", family: "beauty", baseJobs: 4, season: { 3: 1.2, 9: 1.2 }, tags: ["parcel"], cargo: "daily", routes: [["rk_osaka", 0.4], ["rk_kyoto", 0.3], ["rk_nara", 0.3]], ext: [["r_city", 0.3], ["r_saitama", 0.3], ["r_chiba", 0.2]], priceSens: 1.2, payDays: 14, permit: 4, minRep: 0 },
  { entity: "g:hinata_retail", family: "goods", baseJobs: 8, season: { 12: 1.25 }, tags: ["parcel", "timed"], cargo: "daily", routes: [["rk_osaka", 0.4], ["rk_hanshin", 0.3], ["rk_wakayama", 0.3]], ext: [["r_city", 0.3], ["r_tama", 0.3], ["r_saitama", 0.2]], priceSens: 1.3, payDays: 14, permit: 4, minRep: 40 },
  { entity: "co:shonan_ec", family: "goods", baseJobs: 9, season: { 12: 2.2, 11: 1.4, 6: 1.15 }, tags: ["parcel"], cargo: "daily", routes: [["rk_osaka", 0.4], ["r_osaka", 0.3], ["r_nagoya", 0.3]], ext: [["r_city", 0.5], ["r_bay", 0.4], ["r_chiba", 0.3], ["r_tama", 0.3], ["r_nikko", 0.2]], priceSens: 1.5, payDays: 30, permit: 4, minRep: 0 },
  { entity: "sup:tec_denki", baseJobs: 4, season: { 12: 1.2 }, tags: ["fragile"], cargo: "electronics", routes: [["rk_osaka", 0.6], ["rk_bay", 0.4]], ext: [["r_city", 0.3], ["r_saitama", 0.2]], priceSens: 0.9, payDays: 14, permit: 2, minRep: 0 },
  { entity: "sup:cul_toriji", baseJobs: 3, season: { 4: 1.2, 12: 1.2 }, tags: [], cargo: "books", routes: [["rk_kyoto", 0.5], ["rk_osaka", 0.5]], ext: [["r_city", 0.4]], priceSens: 1.2, payDays: 14, permit: 2, minRep: 0 },
  { entity: "g:nanbu_steel", family: "goods", baseJobs: 3, season: flat, tags: ["heavy"], cargo: "heavy_goods", routes: [["rk_bay", 0.5], ["r_nagoya", 0.5]], ext: [["r_sendai", 0.3], ["r_chiba", 0.2]], priceSens: 1.4, payDays: 30, permit: 2, minRep: 0 },
  { entity: "co:tomoe_moving", family: "goods", baseJobs: 3, season: { 3: 3, 4: 3 }, tags: [], cargo: "moving", routes: [["rk_osaka", 0.4], ["rk_hanshin", 0.3], ["rk_nara", 0.3]], priceSens: 1.0, payDays: 0, permit: 2, minRep: 0 },
  { entity: "g:sorakoh_air", family: "goods", baseJobs: 4, season: flat, tags: ["timed"], cargo: "electronics", routes: [["rk_bay", 1]], ext: [["r_hiroshima", 0.3]], priceSens: 0.8, payDays: 14, permit: 6, minRep: 70 },
  { entity: "g:kaiyo_shipping", family: "goods", baseJobs: 5, season: flat, tags: ["heavy"], cargo: "heavy_goods", routes: [["rk_bay", 1]], ext: [["r_hiroshima", 0.4], ["r_hokkaido", 0.4]], priceSens: 1.1, payDays: 30, permit: 6, minRep: 70 },
];
export const SHIPPER_BY_ENTITY: Record<string, ShipperDef> = Object.fromEntries(SHIPPERS.map((s) => [s.entity, s]));

// ───────── 同業 NPC（B6，全服共用；引用登記簿） ─────────
export interface RivalDef {
  entity: string;
  /** 在一條路線上的基準市占權重 */
  weight: number;
  quality: number;
  /** 價格偏移（固定） */
  tariffBias: number;
  /** 做哪些路線級距／貨種（沒寫＝全做） */
  classes?: RouteClass[];
  only?: CargoTag[];
  /** 倉儲競爭（只與出租比較） */
  storage?: boolean;
}
export const RIVALS: RivalDef[] = [
  { entity: "g:hayate_logi", weight: 0.5, quality: 1.0, tariffBias: 1.1, classes: ["S", "M", "L"] },
  { entity: "co:tsurukame_unyu", weight: 0.45, quality: 0.85, tariffBias: 0.94 },
  { entity: "g:mitsuhashi_trading", weight: 0.4, quality: 0.95, tariffBias: 1.0, classes: ["L", "XL"] },
  { entity: "co:yamabuki_logi", weight: 0.55, quality: 0.9, tariffBias: 0.92, only: ["cold", "frozen"] },
  { entity: "co:magokoro_bin", weight: 0.4, quality: 0.85, tariffBias: 1.0, classes: ["S", "M"], only: ["parcel"] },
  { entity: "g:ginsei_warehouse", weight: 0, quality: 0.9, tariffBias: 0.95, storage: true },
];
/** 沒有名字的在地小同業：保底，讓每條路線都有競爭 */
export const LOCAL_RIVAL_WEIGHT = 0.7;

// ───────── 其他常數（旋鈕） ─────────
export const LG = {
  /** 全體貨主需求倍率（平衡旋鈕） */
  demand: 2.8 * VENTURE.capMult * 1.5, // 需求池隨資產上限（vCap）一起放大，滿配的車隊才有貨可載（2026-12-01，見 docs/balance-report.md「滿配實測」）
  /** 往其他區域的需求倍率（平衡旋鈕：遠地需求池小、競爭多） */
  extDemand: 0.4,
  /** 全體運價倍率（平衡旋鈕） */
  fare: 0.85,
  /** 新路線的預設報價（放置玩家的預設策略，約是調過價的 6 成收益） */
  defaultPrice: 1.15,
  /** 玩家基準信用 */
  repStart: 50,
  /** 超過同業最低價這個倍數就嫌貴 */
  expensive: 1.2,
  /** 嫌貴時的權重倍率 */
  expensiveMult: 0.15,
  /** 一個事故的成本（¥） */
  accidentCost: vScale(600_000),
  accidentPerSlot: 0.0015,
  /** 重大事故：每日機率基準與賠償天數 */
  majorP: 0.006,
  majorDays: 2.5,
  /** 貨損 */
  damageRate: 0.004,
  /** 倉庫使用率上限 */
  utilCap: 0.92,
  /** 全部車輛上限（隨商場等級） */
  fleetMax: (level: number): number => vCap(Math.min(40, 4 + 4 * Math.max(0, level - 4))),
  /** 事件機率（%/日） */
  eventPct: 8,
  eventDays: 2,
} as const;

// ───────── 油價（D 步驟 1） ─────────
/** 全服同價、只看日期的決定性油價指數，0.80–1.50 */
export function fuelIndex(day: number): number {
  const week = Math.floor(day / 7);
  const wave = 0.16 * Math.sin((week / 11) * Math.PI * 2 + 1.3);
  const step = (u01(0x4f11, week) - 0.5) * 0.24;
  const prev = (u01(0x4f11, week - 1) - 0.5) * 0.24;
  const season = [0, 0.05, 0.03, 0, -0.02, -0.02, 0, 0.04, 0.05, 0, -0.01, 0, 0.03][monthOfDay(day)] ?? 0;
  const daily = (u01(0x4f12, day) - 0.5) * 0.06;
  return Math.min(1.5, Math.max(0.8, 1.1 + wave + step * 0.7 + prev * 0.3 + season + daily));
}
/** 週漲幅 >15% 的週（油價飆漲事件用） */
export const fuelSpikeWeek = (day: number): boolean => {
  const w = Math.floor(day / 7);
  return fuelIndex(w * 7 + 3) / fuelIndex((w - 1) * 7 + 3) > 1.15;
};

// 簡易月份（避免 import calendar：calendarDay 在 sim 裡才用）
function monthOfDay(day: number): number {
  const d = new Date(Date.UTC(1970, 0, 1) + day * 86400000);
  return d.getUTCMonth() + 1;
}
export { monthOfDay };

// ───────── 同業價格（D 步驟 3） ─────────
/** 同業這週的報價倍率（全服同組，純函式）：0.88–1.12 乘固定偏移；價格戰週降 10–15% */
export function rivalTariff(r: RivalDef, week: number): number {
  const base = 0.88 + 0.24 * u01(0x7a11, week, strHash(r.entity));
  return base * r.tariffBias * (priceWarWeek(week) ? 0.87 : 1);
}
export const priceWarWeek = (week: number): boolean => u01(0x7a12, week) < 0.08;

// ───────── 分區管理（§J、§C）：地方、營業所、許可階 ─────────
export interface ZoneDef {
  /** 地方 id（和共用地圖的八大地方 id 一致） */
  id: string;
  name: string;
  /** 開營業所要的許可階；0＝目前沒有路線可以開 */
  permit: number;
  fee: number;
  /** 營業所每日成本 */
  daily: number;
  /** 距離係數（路線表已含，這裡只給畫面顯示） */
  dist: number;
  /** 地圖上的據點（營業所圖釘位置） */
  hub: { name: string; lon: number; lat: number };
}
export const ZONES: ZoneDef[] = [
  { id: "kinki", name: "近畿", permit: 1, fee: vScale(0), daily: vScale(0), dist: 1, hub: { name: "大阪營業所", lon: 135.5, lat: 34.7 } },
  { id: "chubu", name: "中部", permit: 2, fee: vScale(3_000_000), daily: vScale(6000), dist: 1.3, hub: { name: "名古屋營業所", lon: 136.9, lat: 35.18 } },
  { id: "kanto", name: "關東", permit: 4, fee: vScale(4_000_000), daily: vScale(6000), dist: 1.6, hub: { name: "東京營業所", lon: 139.7, lat: 35.7 } },
  { id: "tohoku", name: "東北", permit: 5, fee: vScale(4_000_000), daily: vScale(6000), dist: 1.9, hub: { name: "仙台營業所", lon: 140.87, lat: 38.27 } },
  { id: "kyushu", name: "九州沖繩", permit: 5, fee: vScale(4_000_000), daily: vScale(6000), dist: 1.9, hub: { name: "福岡營業所", lon: 130.4, lat: 33.6 } },
  { id: "hokkaido", name: "北海道", permit: 5, fee: vScale(5_000_000), daily: vScale(6000), dist: 2.2, hub: { name: "札幌營業所", lon: 141.35, lat: 43.06 } },
  { id: "chugoku", name: "中國", permit: 0, fee: vScale(0), daily: vScale(0), dist: 1.5, hub: { name: "廣島", lon: 132.46, lat: 34.4 } },
  { id: "shikoku", name: "四國", permit: 0, fee: vScale(0), daily: vScale(0), dist: 1.5, hub: { name: "高松", lon: 134.05, lat: 34.34 } },
];
export const ZONE_BY_ID: Record<string, ZoneDef> = Object.fromEntries(ZONES.map((z) => [z.id, z]));
/** 地圖圖釘名稱：總部所在地方標「某某總部」（沒寫 hq＝近畿） */
export const zonePinName = (z: ZoneDef, hq: string | undefined): string => (z.id === (hq ?? "kinki") ? `${z.name}總部` : z.hub.name);
/** 路線群（RouteGroup）對應的地方：幹線不屬於任何地方 */
export const zoneOfRoute = (r: RouteDef): string | undefined => (r.group === "trunk" ? undefined : r.group);

export interface PermitDef {
  to: number;
  name: string;
  fee: number;
  days: number;
  minLevel: number;
  minRep: number;
  minTrips: number;
  /** 專精經驗（v.xp[line]）門檻 */
  minXp?: { line: "freight" | "storage"; n: number };
  /** 已研發的技術數 */
  minTechs?: number;
  /** 前一階許可要持有幾天 */
  holdDays?: number;
  /** 持有期間不能有重大事故 */
  noMajor?: boolean;
}
/** 許可階梯 P4–P8（P1–P3 開辦即有；第 1 期的簡化條件，之後再補專精與事故條件） */
export const PERMITS: PermitDef[] = [
  { to: 4, name: "宅配網（拠点間輸送）", fee: vScale(12_000_000), days: 60, minLevel: 6, minRep: 0, minTrips: 0, minXp: { line: "freight", n: 30 } },
  { to: 5, name: "3PL・倉儲代行", fee: vScale(25_000_000), days: 72, minLevel: 7, minRep: 70, minTrips: 0, minXp: { line: "storage", n: 60 } },
  { to: 6, name: "利用運送（フォワーダー）", fee: vScale(40_000_000), days: 84, minLevel: 7, minRep: 80, minTrips: 20_000 },
  { to: 7, name: "自動化物流", fee: vScale(80_000_000), days: 108, minLevel: 8, minRep: 80, minTrips: 20_000, minTechs: 6 },
  { to: 8, name: "無人配送・離島網路", fee: vScale(150_000_000), days: 144, minLevel: 8, minRep: 80, minTrips: 20_000, holdDays: 60, noMajor: true },
];
export const MAX_BASES_FEE_CAP = 0.04;
