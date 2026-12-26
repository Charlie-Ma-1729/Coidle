import type {
  CategoryDef,
  CategoryGroup,
  EventDef,
  LevelDef,
  PersonaDef,
  PersonaId,
  ZoneDef,
} from "./types";
import { ZONE_EVENTS } from "./events_zones";
import { ECON, buildCostFromMargin, marginOf } from "./economy";
import { spanCostFactor, type Span } from "./floor";

// ───────── 時間與全域常數 ─────────
export const TICK_MINUTES = 5;
export const TICKS_PER_HOUR = 60 / TICK_MINUTES; // 12
export const TICKS_PER_DAY = 24 * TICKS_PER_HOUR; // 288
/**
 * 遊戲時間比例：遊戲時間 = 真實時間 × TIME_SCALE。
 * 這是「伺服器基準時間」的流速：6 ＝ 真實 4 小時為遊戲 1 天（1 遊戲小時 = 10 真實分鐘，
 * 1 tick = 50 真實秒，一個真實日 = 6 個遊戲日，約 28 個真實小時跑完一週）。
 * 沒有商場能比伺服器時間跑得快；落後的商場可以加速追趕，追上之後一律回到 1×。
 */
export const TIME_SCALE = 6;
export const REAL_HOURS_PER_GAME_DAY = 24 / TIME_SCALE;
/** 時區偏移（遊戲日曆使用 UTC+9） */
export const GAME_UTC_OFFSET_HOURS = 9;
export const CURRENCY = "¥";
/**
 * 嫌貴就不買：標價在參考價的這個倍率以內客人照買，超過的部分依客群的價格敏感度逐步放棄。
 * 選店只比店跟店之間的相對價格，所以沒有這一條時，全面漲價永遠最賺（見 docs/balance-report.md）。
 */
export const PRICE_TOLERANCE = 1.2;
export const PRICE_REJECT_RATE = 1.2;
/**
 * 售價不設限：只要是 ¥1 以上的整數都行。上面的 PRICE_TOLERANCE 才是真正的煞車——
 * 標價超過參考價約 1.2 倍後客人就會逐步放棄，所以不需要再用上限擋。
 * PRICE_HARD_MAX 只是防止數字大到溢位或畫面爆掉的技術上限，玩法上碰不到。
 */
export const PRICE_MIN = 1;
export const PRICE_HARD_MAX = 100_000_000;

export const INITIAL_FUNDS = ECON.initialFunds;
export const INDEX_START = 50;
export const INDEX_FLOOR_ABS = 15;
export const INDEX_FLOOR_RATIO = 0.3;
export const INDEX_MAX_DAILY_DROP = 6;
/**
 * 單次推進的工作量上限（tick 數）。落後更多時不會丟掉任何 tick：這一輪推進到上限，
 * 剩下的由下一輪排程（tickAll）或下一次同步繼續。
 */
export const MAX_ADVANCE_TICKS = 14 * TICKS_PER_DAY * 4;
/** 「有人在場」的判定：有 WebSocket 連線，或最近這麼久有成員操作過 */
export const PRESENCE_WINDOW_MS = 15 * 60_000;

export const UTILITIES_PER_DAY = ECON.utilitiesPerDay;
export const SUPPLY_LEAD_TICKS = 36;
export const SUPPLY_LOT = 50;
/** 舊常數（升級費改依業態算，見 upgradeBaseOf）；保留給沒有業態資料的舊呼叫 */
export const UPGRADE_BASE_COST = 1_200_000;
export const UPGRADE_TICKS = 96;
export const MAX_SHOP_LEVEL = 3;
export const SHOP_QUALITY = [0, 0.5, 0.65, 0.8] as const; // 依 level 索引
/** 升級帶來的新客（依 level 索引）：直營店每接一組客人，有 (值 − 1) 的機率多來一組；不從其他店分流，升級才不會只多付薪資 */
export const SHOP_LEVEL_DRAW = [1, 1, 1.2, 1.4] as const;
/** 新鮮感：每遊戲日衰退量、下限、新鮮活動的費用（×等級）與回復量 */
export const FRESHNESS_DECAY_PER_DAY = 4;
export const FRESHNESS_FLOOR = 20;
export const REFRESH_COST = ECON.refreshCost;
export const REFRESH_GAIN = 50;
/** 自營店為了維持新鮮感，平均每天要花多少（新鮮度每天退 4，每回升 50 要付一次活動費；一直維持的話約每 12.5 天辦一場） */
export function freshnessUpkeepPerDay(level = 1): number {
  return (REFRESH_COST * level * FRESHNESS_DECAY_PER_DAY) / REFRESH_GAIN;
}
/** 實際回升量：最多 REFRESH_GAIN，不會超過 100 */
export function refreshGainOf(freshness: number): number {
  return Math.max(0, Math.min(REFRESH_GAIN, 100 - freshness));
}
/** 新鮮活動費用：依實際回升量計費（回升 50 收全額，只補 10 點就只收 1/5） */
export function refreshCostOf(level: number, freshness: number): number {
  return Math.round((REFRESH_COST * level * refreshGainOf(freshness)) / REFRESH_GAIN / 100) * 100;
}
export const MAX_REPORTS = 30;
export const MAX_LOG = 300;

// ───────── 客人類型 ─────────
/** 以「尖峰」描述一天的客流形狀，再正規化成 24 小時比例 */
function curve(peaks: [hour: number, weight: number, width: number][]): number[] {
  const out: number[] = [];
  for (let h = 0; h < 24; h++) {
    let v = 0.002;
    for (const [ph, w, width] of peaks) {
      const d = Math.min(Math.abs(h - ph), 24 - Math.abs(h - ph));
      v += w * Math.exp(-(d * d) / (2 * width * width));
    }
    out.push(v);
  }
  const sum = out.reduce((a, b) => a + b, 0);
  return out.map((v) => v / sum);
}

export const PERSONAS: PersonaDef[] = [
  {
    id: "tourist",
    name: "國外觀光客",
    dailyBase: 240,
    hourShare: curve([[12, 1, 2.2], [19, 1.1, 2.2]]),
    weekendHourShare: curve([[13, 1, 2.6], [19.5, 1, 2.4]]),
    weekendMult: 1.2,
    sensitivity: 0.8,
    party: [1, 3],
    index: "touristHeat",
    wealth: 1.5,
    spend: { mean: 1.15, sd: 0.3 }, // 愛買伴手禮
  },
  {
    id: "local",
    name: "在地常客",
    dailyBase: 330,
    hourShare: curve([[12, 1, 1.6], [18.5, 1.2, 2]]),
    weekendHourShare: curve([[13, 1, 2], [18.5, 1.1, 2.2]]),
    weekendMult: 1.1,
    sensitivity: 2.2,
    party: [1, 2],
    index: "localRep",
    wealth: 0.95,
    spend: { mean: 0.95, sd: 0.2 },
  },
  {
    id: "commuter",
    name: "通勤上班族",
    dailyBase: 280,
    hourShare: curve([[8, 0.7, 1], [12.5, 1.2, 1.2], [19, 1, 1.6]]),
    weekendHourShare: curve([[13, 0.8, 2.5], [18, 0.7, 2.5]]),
    weekendMult: 0.45,
    sensitivity: 1.2,
    party: [1, 1],
    index: "both",
    wealth: 1.1,
    spend: { mean: 1.0, sd: 0.25 },
  },
  {
    id: "family",
    name: "家庭／遊園客",
    dailyBase: 130,
    hourShare: curve([[12, 1.2, 1.8], [15, 0.8, 1.6], [18, 0.8, 1.4]]),
    weekendHourShare: curve([[11.5, 1.2, 1.6], [14.5, 1.3, 2], [18, 0.7, 1.5]]),
    weekendMult: 2.2,
    sensitivity: 1.5,
    party: [2, 4],
    index: "both",
    wealth: 1.0,
    spend: { mean: 1.0, sd: 0.2 },
  },
  {
    id: "student",
    name: "學生／年輕人",
    dailyBase: 180,
    hourShare: curve([[16.5, 1.2, 1.8], [20, 1, 2]]),
    weekendHourShare: curve([[14, 1, 2.4], [19, 1.1, 2.4]]),
    weekendMult: 1.5,
    sensitivity: 2.0,
    party: [1, 3],
    index: "both",
    wealth: 0.7,
    spend: { mean: 0.85, sd: 0.25 }, // 省錢、常合買
  },
  {
    id: "couple",
    name: "情侶／約會客",
    dailyBase: 90,
    hourShare: curve([[14, 0.6, 2], [20, 1.3, 2]]),
    weekendHourShare: curve([[13, 0.8, 2.4], [19.5, 1.3, 2.2]]),
    weekendMult: 1.7,
    sensitivity: 0.9,
    party: [2, 2],
    index: "both",
    wealth: 1.3,
    spend: { mean: 1.05, sd: 0.2 },
  },
];

export const PERSONA_IDS: PersonaId[] = PERSONAS.map((p) => p.id);
export const PERSONA_BY_ID = Object.fromEntries(PERSONAS.map((p) => [p.id, p])) as Record<PersonaId, PersonaDef>;

// ───────── 區域 ─────────
export const ZONES: ZoneDef[] = [
  { id: "b1", name: "B1 美食街", tier: 1, slots: 10, maxExpand: 6, unlockLevel: 1, description: "連通車站的地下美食街，日常客流的根基。" },
  { id: "f1", name: "1F 時尚與生活", tier: 2, slots: 10, maxExpand: 6, unlockLevel: 2, description: "服飾、美妝、藥妝、選物與停車場，另有便利商店與輕食簡餐。" },
  { id: "ent", name: "娛樂區", tier: 3, slots: 7, maxExpand: 5, unlockLevel: 3, description: "電影院、保齡球、密室逃脫、電玩與 KTV，帶動周邊餐飲。" },
  { id: "cul", name: "3C 與文創", tier: 4, slots: 8, maxExpand: 4, unlockLevel: 4, description: "電器旗艦、相機、動漫周邊、書店、唱片行與文創快閃市集。" },
  { id: "life", name: "生活服務", tier: 5, slots: 8, maxExpand: 4, unlockLevel: 5, description: "健身、SPA、診所、美容、托育與各種生活修繕。" },
  { id: "dining", name: "高樓層餐飲與夜間街區", tier: 6, slots: 10, maxExpand: 6, unlockLevel: 6, description: "景觀餐廳、燒肉、豬排、鰻魚飯、居酒屋橫丁與酒吧。" },
  { id: "plaza", name: "活動廣場與展望台", tier: 7, slots: 4, maxExpand: 2, unlockLevel: 7, description: "空中庭園（有挑高遮棚的半露天）：展望台、星空劇場、觸摸動物園、屋台橫丁、空中咖啡座、園藝花市與市集的活動檔期。" },
  { id: "biz", name: "商務服務", tier: 8, slots: 6, maxExpand: 2, unlockLevel: 8, description: "共享辦公、會議中心、行李寄放、旅行社與稅務、語言、通訊、訂製西裝等商務支援。" },
];
export const ZONE_BY_ID = Object.fromEntries(ZONES.map((z) => [z.id, z]));

export const LEVELS: LevelDef[] = [
  { level: 1, minRevenue: 0, minIndexAvg: 0 },
  { level: 2, minRevenue: 90_000_000, minIndexAvg: 48 },
  { level: 3, minRevenue: 320_000_000, minIndexAvg: 50 },
  { level: 4, minRevenue: 780_000_000, minIndexAvg: 52 },
  { level: 5, minRevenue: 2_500_000_000, minIndexAvg: 54 },
  { level: 6, minRevenue: 6_500_000_000, minIndexAvg: 56 },
  { level: 7, minRevenue: 14_000_000_000, minIndexAvg: 58 },
  { level: 8, minRevenue: 28_000_000_000, minIndexAvg: 60 },
];

// ───────── 業態 ─────────
type D = Partial<Record<PersonaId, number>>;
const GROUP_DEFAULTS: Record<CategoryGroup, { wage: number; buildCost: number; buildTicks: number }> = {
  food: { wage: 25_000, buildCost: 900_000, buildTicks: 144 },
  retail: { wage: 25_000, buildCost: 1_050_000, buildTicks: 168 },
  entertainment: { wage: 40_000, buildCost: 1_800_000, buildTicks: 288 },
  service: { wage: 30_000, buildCost: 1_350_000, buildTicks: 216 },
};

function cat(
  id: string,
  name: string,
  group: CategoryGroup,
  zone: string,
  refPrice: number,
  costRatio: number,
  baseCapacity: number,
  demand: D,
  extra: Partial<Pick<CategoryDef, "wage" | "buildCost" | "buildTicks" | "minLevel" | "facility">> = {},
): CategoryDef {
  const base = { ...GROUP_DEFAULTS[group], ...extra };
  // 蓋店費依單店毛利能力；大型設施類沿用各自基準價再放大；薪資統一乘倍率
  const buildCost = base.facility ? Math.round((base.buildCost * ECON.facilityBuildMult) / ECON.buildRound) * ECON.buildRound : buildCostFromMargin(marginOf(refPrice, baseCapacity, costRatio));
  return { id, name, group, zone, refPrice, costRatio, baseCapacity, demand, ...base, buildCost, wage: Math.round(base.wage * ECON.wageMult) };
}

export const CATEGORIES: CategoryDef[] = [
  // ── B1 美食街
  cat("ramen", "拉麵", "food", "b1", 950, 0.33, 3, { local: 0.8, commuter: 0.9, student: 0.8, tourist: 0.7, couple: 0.3, family: 0.3 }),
  cat("takoyaki", "章魚燒／大阪燒", "food", "b1", 650, 0.3, 4, { tourist: 0.9, local: 0.7, student: 0.9, family: 0.7, couple: 0.5, commuter: 0.3 }),
  cat("kushikatsu", "串炸", "food", "b1", 1100, 0.35, 4, { tourist: 1, local: 0.8, couple: 0.6, commuter: 0.5, family: 0.5, student: 0.3 }),
  cat("kissaten", "喫茶咖啡", "food", "b1", 800, 0.28, 3, { local: 0.9, commuter: 0.7, couple: 0.7, tourist: 0.4, student: 0.5, family: 0.3 }),
  cat("grocery", "超市", "food", "b1", 650, 0.58, 6, { local: 1, family: 0.8, commuter: 0.6, tourist: 0.2, student: 0.4 }, { wage: 35_000, buildCost: 800_000 }),
  cat("udon", "烏龍麵", "food", "b1", 750, 0.3, 3, { local: 0.8, commuter: 0.8, family: 0.6, tourist: 0.5, student: 0.5 }),
  cat("bubble_tea", "手搖飲", "food", "b1", 550, 0.25, 5, { student: 1, couple: 0.7, tourist: 0.6, family: 0.4, commuter: 0.4, local: 0.3 }),
  cat("sweets", "和菓子／甜點", "food", "b1", 700, 0.3, 3, { tourist: 0.8, couple: 0.8, family: 0.6, local: 0.5, student: 0.5 }),
  cat("curry", "咖哩飯", "food", "b1", 900, 0.32, 3, { commuter: 0.8, student: 0.8, local: 0.7, family: 0.5, tourist: 0.4 }),
  cat("gyoza", "餃子・中華小吃", "food", "b1", 800, 0.3, 4, { commuter: 0.8, student: 0.8, local: 0.7, family: 0.5, tourist: 0.5, couple: 0.3 }),
  cat("onigiri", "飯糰・便當", "food", "b1", 550, 0.35, 5, { commuter: 1, student: 0.7, local: 0.7, tourist: 0.4, family: 0.4 }),
  cat("taiyaki", "鯛魚燒・點心屋", "food", "b1", 450, 0.28, 5, { student: 0.9, tourist: 0.8, couple: 0.7, family: 0.7, local: 0.4 }),
  cat("oden", "關東煮", "food", "b1", 700, 0.3, 4, { commuter: 0.8, local: 0.8, couple: 0.5, tourist: 0.5, student: 0.4 }, { minLevel: 2 }),
  cat("soba", "蕎麥麵", "food", "b1", 850, 0.3, 3, { commuter: 0.8, local: 0.7, tourist: 0.6, couple: 0.4 }, { minLevel: 2 }),
  cat("bakery", "麵包烘焙坊", "food", "b1", 600, 0.3, 5, { local: 0.8, family: 0.7, commuter: 0.7, student: 0.5, tourist: 0.3 }, { minLevel: 2 }),
  cat("karaage", "唐揚雞", "food", "b1", 700, 0.34, 4, { student: 0.9, commuter: 0.8, family: 0.7, local: 0.6, tourist: 0.5 }, { minLevel: 2 }),
  cat("juice_bar", "鮮榨果汁", "food", "b1", 600, 0.3, 4, { couple: 0.7, tourist: 0.7, student: 0.6, commuter: 0.5, family: 0.5 }, { minLevel: 3 }),
  // ── 1F 時尚與生活
  cat("fashion", "服飾", "retail", "f1", 5500, 0.55, 2, { student: 0.8, couple: 0.8, tourist: 0.7, family: 0.4, local: 0.3, commuter: 0.3 }),
  cat("drugstore", "藥妝", "retail", "f1", 1500, 0.64, 4, { tourist: 1, local: 0.7, commuter: 0.6, family: 0.6, student: 0.5, couple: 0.4 }),
  cat("select_shop", "生活選物", "retail", "f1", 3000, 0.55, 2, { couple: 0.7, tourist: 0.7, local: 0.4, student: 0.5, family: 0.4 }),
  cat("parking", "停車場", "service", "f1", 600, 0.02, 8, { family: 0.7, couple: 0.4, local: 0.3, commuter: 0.3, tourist: 0.1 }, { wage: 15_000, buildCost: 1_000_000, buildTicks: 216, facility: true }),
  cat("brunch", "早午餐", "food", "f1", 1300, 0.32, 3, { couple: 0.9, local: 0.6, family: 0.6, tourist: 0.5, student: 0.4 }),
  cat("italian", "義式餐廳", "food", "f1", 1600, 0.33, 3, { couple: 0.9, family: 0.7, local: 0.5, tourist: 0.5, student: 0.4 }),
  cat("fastfood", "速食連鎖", "food", "f1", 650, 0.32, 6, { student: 0.9, family: 0.8, commuter: 0.7, local: 0.5, tourist: 0.4 }),
  cat("convenience", "便利商店", "retail", "f1", 600, 0.56, 6, { commuter: 1, student: 0.9, local: 0.8, tourist: 0.6, family: 0.5, couple: 0.4 }, { wage: 30_000, minLevel: 2 }),
  cat("cosmetics", "美妝", "retail", "f1", 3500, 0.55, 3, { couple: 0.8, tourist: 0.9, student: 0.7, local: 0.4, commuter: 0.4 }, { minLevel: 2 }),
  cat("shoes", "鞋履", "retail", "f1", 7000, 0.55, 2, { student: 0.8, couple: 0.7, tourist: 0.6, commuter: 0.5, family: 0.4 }, { minLevel: 2 }),
  cat("accessory", "飾品", "retail", "f1", 2500, 0.5, 3, { couple: 0.9, student: 0.8, tourist: 0.7, local: 0.3 }, { minLevel: 3 }),
  cat("toy_store", "玩具模型", "retail", "f1", 2800, 0.6, 3, { family: 0.9, student: 0.6, tourist: 0.5, couple: 0.3 }, { minLevel: 3 }),
  cat("florist", "花店", "retail", "f1", 2000, 0.5, 3, { local: 0.7, couple: 0.8, commuter: 0.5, tourist: 0.3 }, { minLevel: 3 }),
  // ── 娛樂區
  cat("cinema", "電影院", "entertainment", "ent", 1900, 0.35, 8, { couple: 1, student: 0.9, family: 0.8, local: 0.5, tourist: 0.4, commuter: 0.3 }, { facility: true }),
  cat("kids_play", "親子遊樂場", "entertainment", "ent", 1200, 0.15, 6, { family: 1, local: 0.2 }),
  cat("arcade_vr", "電玩／VR 館", "entertainment", "ent", 1500, 0.2, 5, { student: 1, couple: 0.7, tourist: 0.6, local: 0.3, family: 0.3 }),
  cat("karaoke", "KTV", "entertainment", "ent", 2000, 0.15, 5, { student: 0.9, couple: 0.6, local: 0.6, commuter: 0.4, tourist: 0.5 }),
  cat("bowling", "保齡球館", "entertainment", "ent", 1600, 0.15, 6, { student: 0.9, couple: 0.7, family: 0.7, commuter: 0.6, local: 0.5 }, { facility: true }),
  cat("claw", "夾娃娃機專區", "entertainment", "ent", 800, 0.3, 8, { student: 1, couple: 0.8, family: 0.8, tourist: 0.5, local: 0.3 }),
  cat("escape_room", "密室逃脫", "entertainment", "ent", 3000, 0.15, 3, { couple: 0.9, student: 0.9, tourist: 0.6, commuter: 0.4, family: 0.4 }, { minLevel: 4 }),
  cat("live_house", "展演空間", "entertainment", "ent", 3500, 0.2, 4, { student: 0.8, couple: 0.7, local: 0.5, tourist: 0.5 }, { minLevel: 4 }),
  cat("craft_studio", "手作體驗工房", "entertainment", "ent", 2800, 0.3, 3, { family: 0.8, couple: 0.8, tourist: 0.8, student: 0.5 }, { minLevel: 4 }),
  // ── 3C 與文創
  cat("electronics", "3C 旗艦店", "retail", "cul", 18_000, 0.76, 2, { tourist: 0.7, student: 0.6, local: 0.5, commuter: 0.5, couple: 0.3, family: 0.3 }, { buildCost: 1_500_000 }),
  cat("bookstore", "書店", "retail", "cul", 1900, 0.6, 3, { local: 0.7, student: 0.7, commuter: 0.5, couple: 0.5, family: 0.4, tourist: 0.3 }),
  cat("stationery", "文具選物", "retail", "cul", 1500, 0.55, 3, { student: 0.8, tourist: 0.6, local: 0.5, couple: 0.4 }),
  cat("popup", "快閃市集", "retail", "cul", 2000, 0.5, 3, { tourist: 0.8, student: 0.7, couple: 0.7, family: 0.5, local: 0.4 }),
  cat("camera", "相機器材", "retail", "cul", 25_000, 0.78, 2, { tourist: 0.8, student: 0.5, local: 0.5, couple: 0.4 }, { buildCost: 1_500_000 }),
  cat("anime_goods", "動漫周邊", "retail", "cul", 2500, 0.6, 4, { student: 1, tourist: 0.9, couple: 0.4, local: 0.4 }),
  cat("gamestore", "遊戲專賣", "retail", "cul", 6000, 0.75, 3, { student: 0.9, commuter: 0.5, family: 0.5, local: 0.4, tourist: 0.4 }, { minLevel: 5 }),
  cat("vinyl", "唱片・黑膠行", "retail", "cul", 3500, 0.6, 2, { local: 0.7, couple: 0.6, tourist: 0.7, student: 0.5 }, { minLevel: 5 }),
  cat("art_gallery", "藝廊", "entertainment", "cul", 1000, 0.15, 4, { couple: 0.9, tourist: 0.8, local: 0.5, family: 0.4 }, { minLevel: 5 }),
  // ── 生活服務
  cat("gym", "健身房", "service", "life", 1800, 0.1, 4, { commuter: 0.8, local: 0.7, student: 0.5, couple: 0.3 }),
  cat("spa", "SPA／按摩", "service", "life", 4500, 0.2, 2, { tourist: 0.8, couple: 0.8, local: 0.4, commuter: 0.5 }),
  cat("clinic", "診所", "service", "life", 3000, 0.25, 2, { local: 0.9, family: 0.7, commuter: 0.5, tourist: 0.2 }),
  cat("salon", "美容美髮", "service", "life", 5000, 0.2, 1, { couple: 0.7, local: 0.6, commuter: 0.5, student: 0.5, tourist: 0.3 }),
  cat("daycare", "托育中心", "service", "life", 2500, 0.25, 3, { family: 0.9, local: 0.3 }),
  cat("laundry", "共享洗衣", "service", "life", 1000, 0.2, 3, { tourist: 0.7, student: 0.6, local: 0.6, commuter: 0.4 }),
  cat("nail", "美甲", "service", "life", 6000, 0.2, 1, { couple: 0.8, student: 0.5, local: 0.5, tourist: 0.5, commuter: 0.4 }),
  cat("yoga", "瑜伽教室", "service", "life", 2500, 0.1, 4, { commuter: 0.7, local: 0.6, couple: 0.4, tourist: 0.3 }),
  cat("dental", "牙科診所", "service", "life", 6000, 0.25, 2, { local: 0.8, family: 0.7, commuter: 0.6, tourist: 0.1 }, { minLevel: 6 }),
  cat("cram_school", "補習班", "service", "life", 4000, 0.15, 3, { family: 0.9, student: 0.6, local: 0.3 }, { minLevel: 6 }),
  cat("photo_studio", "寫真館", "service", "life", 5000, 0.2, 2, { tourist: 0.8, family: 0.8, couple: 0.8, local: 0.3 }, { minLevel: 6 }),
  cat("repair", "3C・衣物修繕", "service", "life", 3000, 0.3, 3, { local: 0.7, commuter: 0.7, student: 0.6, tourist: 0.3 }, { minLevel: 6 }),
  // ── 高樓層餐飲與夜間街區
  cat("yakiniku", "燒肉", "food", "dining", 3500, 0.42, 3, { couple: 0.8, family: 0.8, commuter: 0.6, local: 0.5, tourist: 0.7, student: 0.4 }),
  cat("sushi", "壽司", "food", "dining", 2800, 0.4, 3, { tourist: 1, couple: 0.8, family: 0.7, local: 0.5, commuter: 0.4 }),
  cat("izakaya", "居酒屋", "food", "dining", 2800, 0.3, 4, { commuter: 1, local: 0.9, couple: 0.5, tourist: 0.7, student: 0.3 }),
  cat("bar", "酒吧", "food", "dining", 1800, 0.22, 3, { couple: 0.9, commuter: 0.7, tourist: 0.6, local: 0.5 }),
  cat("fine_dining", "景觀 Fine dining", "food", "dining", 8000, 0.38, 2, { couple: 1, tourist: 0.7, local: 0.2, commuter: 0.3 }),
  cat("hotpot", "火鍋", "food", "dining", 2600, 0.38, 3, { family: 0.8, student: 0.7, local: 0.6, couple: 0.6, tourist: 0.5, commuter: 0.5 }),
  cat("tonkatsu", "豬排專門店", "food", "dining", 2000, 0.36, 3, { commuter: 0.8, local: 0.8, family: 0.7, tourist: 0.6, student: 0.5 }),
  cat("craft_beer", "精釀啤酒屋", "food", "dining", 2000, 0.22, 4, { commuter: 0.9, tourist: 0.8, couple: 0.6, local: 0.5 }),
  cat("unagi", "鰻魚飯", "food", "dining", 3800, 0.45, 3, { tourist: 0.9, local: 0.6, couple: 0.6, family: 0.6 }, { minLevel: 7 }),
  cat("wine_bar", "葡萄酒吧", "food", "dining", 2400, 0.25, 3, { couple: 1, commuter: 0.7, tourist: 0.6 }, { minLevel: 7 }),
  cat("teppanyaki", "鐵板燒", "food", "dining", 4500, 0.4, 3, { couple: 0.9, tourist: 0.9, family: 0.6, local: 0.4 }, { minLevel: 7 }),
  cat("kaiseki", "懷石料理", "food", "dining", 12_000, 0.4, 2, { couple: 0.8, tourist: 0.8, local: 0.3, commuter: 0.3 }, { minLevel: 8 }),
  // ── 活動廣場與展望台
  cat("observatory", "展望台", "entertainment", "plaza", 1200, 0.1, 6, { tourist: 1, couple: 0.9, family: 0.7, local: 0.3, student: 0.5 }, { buildCost: 1_500_000 }),
  cat("event_space", "活動場地", "service", "plaza", 5000, 0.3, 2, { family: 0.5, couple: 0.5, student: 0.6, tourist: 0.5, local: 0.4 }, { buildCost: 1_800_000, facility: true }),
  cat("food_truck", "餐車廣場", "food", "plaza", 900, 0.32, 5, { tourist: 0.8, student: 0.8, family: 0.7, couple: 0.6, local: 0.5, commuter: 0.5 }),
  cat("flea_market", "跳蚤市集", "retail", "plaza", 1800, 0.5, 4, { tourist: 0.9, local: 0.7, family: 0.6, couple: 0.6, student: 0.6 }),
  cat("beer_garden", "空中啤酒花園", "food", "plaza", 2200, 0.25, 5, { commuter: 0.9, tourist: 0.8, couple: 0.8, local: 0.6 }, { minLevel: 8 }),
  cat("yatai", "屋台橫丁", "food", "plaza", 1000, 0.32, 4, { tourist: 0.9, local: 0.7, commuter: 0.6, couple: 0.6, student: 0.6 }),
  cat("rooftop_cafe", "空中咖啡座", "food", "plaza", 1200, 0.26, 4, { couple: 0.9, tourist: 0.7, local: 0.6, commuter: 0.5, family: 0.4 }),
  cat("planetarium", "星空劇場", "entertainment", "plaza", 1600, 0.12, 5, { couple: 1, family: 0.8, tourist: 0.7, student: 0.5, local: 0.3 }, { minLevel: 8 }),
  cat("petting_zoo", "觸摸動物園", "entertainment", "plaza", 900, 0.3, 6, { family: 1, couple: 0.5, tourist: 0.6, local: 0.5, student: 0.4 }),
  cat("garden_market", "園藝花市", "retail", "plaza", 2200, 0.5, 3, { local: 0.8, couple: 0.6, family: 0.6, tourist: 0.5, commuter: 0.3 }),
  // ── 商務服務（旅館本體已獨立成集團事業）
  cat("coworking", "共享辦公", "service", "biz", 1800, 0.15, 3, { commuter: 0.9, local: 0.4, student: 0.4 }),
  cat("conference", "會議中心", "service", "biz", 6000, 0.25, 1, { commuter: 0.7, local: 0.3 }, { facility: true }),
  cat("hotel", "旅館", "service", "biz", 12_000, 0.3, 1, { tourist: 1, couple: 0.5, commuter: 0.3 }, { buildCost: 3_000_000, buildTicks: 432, facility: true }),
  cat("capsule_hotel", "膠囊旅館", "service", "biz", 4500, 0.25, 2, { tourist: 0.9, commuter: 0.6 }, { buildCost: 2_000_000, buildTicks: 360, facility: true }),
  cat("travel_agency", "旅行社", "service", "biz", 3000, 0.2, 2, { tourist: 0.5, commuter: 0.6, local: 0.5, family: 0.5 }),
  cat("luggage", "行李寄放", "service", "biz", 800, 0.05, 10, { tourist: 1, commuter: 0.4 }, { wage: 15_000, buildCost: 800_000, buildTicks: 144 }),
  cat("print_shop", "影印・郵務", "service", "biz", 600, 0.2, 6, { commuter: 0.8, student: 0.7, local: 0.5 }, { wage: 20_000, buildCost: 900_000 }),
  cat("language_school", "語言教室", "service", "biz", 3800, 0.15, 3, { commuter: 0.7, student: 0.7, tourist: 0.4, local: 0.4 }),
  cat("quick_massage", "快速按摩", "service", "biz", 2500, 0.18, 3, { commuter: 1, tourist: 0.6, local: 0.5 }),
  cat("tax_office", "稅務・登記諮詢", "service", "biz", 6000, 0.12, 2, { commuter: 0.7, local: 0.5 }),
  cat("mobile_shop", "手機通訊行", "retail", "biz", 15_000, 0.72, 2, { commuter: 0.7, student: 0.7, tourist: 0.6, local: 0.5 }),
  cat("bank_branch", "銀行分行", "service", "biz", 3000, 0.08, 2, { commuter: 0.8, local: 0.8, family: 0.5 }),
  cat("insurance_shop", "保險服務櫃台", "service", "biz", 6000, 0.12, 1, { family: 0.7, local: 0.6, commuter: 0.5 }),
  cat("ev_charging", "EV 充電站", "service", "biz", 1200, 0.45, 4, { family: 0.6, local: 0.6, commuter: 0.5, tourist: 0.3 }, { wage: 15_000 }),
  cat("suit_tailor", "訂製西裝", "retail", "biz", 30_000, 0.6, 1, { commuter: 0.9, local: 0.4, tourist: 0.4 }),
];
/** 升級店面的每級基本價：依該業態的蓋店費（賺得多的業態升級也貴） */
export function upgradeBaseOf(categoryId: string): number {
  const c = CATEGORY_BY_ID[categoryId];
  return c ? Math.round((c.buildCost * ECON.upgradeOfBuild) / 50_000) * 50_000 : UPGRADE_BASE_COST;
}

/** 這間店現在升一級要多少錢（伺服器扣款、店面面板、「更多」裡的翻新頁都用這個，免得價格各算各的）：每級基本價 × 目前等級 × 大店係數 */
export function upgradeCostOf(shop: { category: string; level: number; span?: Span }): number {
  return upgradeBaseOf(shop.category) * shop.level * spanCostFactor(shop.span);
}

export const CATEGORY_BY_ID = Object.fromEntries(CATEGORIES.map((c) => [c.id, c])) as Record<string, CategoryDef>;

// ───────── 客人的經濟能力 ─────────
/** 付得起的程度對選店權重的影響力（指數）。0 ＝ 不看單價；越大越偏向「買得起的店」 */
export const AFFORD_EXPONENT = 0.5;
export const AFFORD_MIN = 0.25;
export const AFFORD_MAX = 1.4;
/**
 * 到訪量補償：貴的店客流被壓低後，整座商場的營收會掉約 15%（客群改去便宜店，單價較低）。
 * 把各客群的到訪量整體乘上這個倍數，讓勤勞玩家的營收與升級節奏回到調整前的水準（見 docs/balance-report.md）。
 */
export const TRAFFIC_COMPENSATION = 1.18;
/** 每組客人的錢包係數（對數常態）標準差：同一客群有人今天手頭鬆、有人緊 */
export const WALLET_SD = 0.35;

/** 各區域的典型單價（參考價中位數）；設施型業態不走一般客流，不列入 */
export const ZONE_MEDIAN_PRICE: Record<string, number> = (() => {
  const by: Record<string, number[]> = {};
  for (const c of CATEGORIES) if (!c.facility) (by[c.zone] ??= []).push(c.refPrice);
  const out: Record<string, number> = {};
  for (const [z, list] of Object.entries(by)) {
    list.sort((a, b) => a - b);
    const m = list.length >> 1;
    out[z] = list.length % 2 ? list[m]! : (list[m - 1]! + list[m]!) / 2;
  }
  return out;
})();

/**
 * 這組客人（經濟能力 wealth × 錢包係數 wallet）對這個業態的「付得起」係數，乘在選店權重上。
 * 以所在區域的典型單價為基準，所以不改變區域之間的收益階梯，只拉近同一區域內貴店與便宜店的客流。
 */
export function affordability(wealth: number, wallet: number, cat: Pick<CategoryDef, "zone" | "refPrice">): number {
  const median = ZONE_MEDIAN_PRICE[cat.zone] ?? cat.refPrice;
  const f = Math.pow((wealth * wallet * median) / cat.refPrice, AFFORD_EXPONENT);
  return Math.min(AFFORD_MAX, Math.max(AFFORD_MIN, f));
}

/** 這個業態的店是否需要庫存（食物與零售需要；娛樂與服務以容量為限） */
export function categoryHasStock(c: CategoryDef): boolean {
  return c.group === "food" || c.group === "retail";
}

/** 開局的店：B1 美食街 5 間 */
export const INITIAL_SHOPS: { category: string; name: string }[] = [
  { category: "kushikatsu", name: "串八" },
  { category: "takoyaki", name: "章魚福" },
  { category: "ramen", name: "麵屋 一徹" },
  { category: "kissaten", name: "喫茶 月見" },
  { category: "grocery", name: "丸屋超市" },
];

// ───────── 隨機事件（線索低調，不點名真實地名與品牌） ─────────
export const EVENTS: EventDef[] = [
  {
    id: "rainy_season",
    scope: "region",
    trigger: "rain_streak",
    category: "weather",
    title: "連日大雨",
    text: "梅雨季，雨連下了好幾天。出門的人少了，不過躲雨的客人會晃進地下街。",
    weight: 3,
    cooldownTicks: 288 * 4,
    when: { months: [6, 7] },
    // 家庭／觀光客變少、在地客變多等影響，已經由天氣規則（shared/game/weather.ts）統一計算
    effects: [],
  },
  {
    id: "typhoon_warning",
    scope: "region",
    trigger: "typhoon",
    category: "weather",
    title: "颱風接近",
    text: "氣象局發布警報，颱風預計下午登陸，風雨可能持續將近兩天。要提早閉館，還是照常營業？",
    weight: 2,
    cooldownTicks: 288 * 6,
    when: { months: [8, 9, 10] },
    // 預設（提早閉館）或賭一把都影響很大，沒人在場時暫停等人決定
    attention: "pause",
    effects: [],
    choice: {
      deadlineTicks: 24,
      defaultOption: "close",
      options: [
        { id: "close", label: "提早閉館，保障安全", effects: [{ t: "close", ticks: 144 }, { t: "index", which: "localRep", amount: 1 }] },
        {
          id: "open",
          label: "照常營業，賭一把",
          effects: [
            // 暴風雨的客流大減（約三到五成）由天氣規則計算（颱風本身就是這區的天氣，不再另外強制）
            { t: "equipment", amount: -8 },
            { t: "index", which: "localRep", amount: -1 },
          ],
        },
      ],
    },
  },
  {
    id: "cold_wave",
    scope: "region",
    trigger: "cold",
    category: "weather",
    title: "寒流來襲",
    text: "氣溫驟降，熱湯與熱飲突然成了熱門。",
    weight: 2,
    cooldownTicks: 288 * 5,
    when: { months: [12, 1, 2] },
    // 熱湯熱賣、冷飲冷清，由天氣規則依氣溫計算
    effects: [],
  },
  {
    id: "heat_wave",
    scope: "region",
    trigger: "heat",
    category: "weather",
    title: "酷暑",
    text: "連續高溫，大家都往有冷氣的地方鑽。冷飲賣到手軟，空調也辛苦了。",
    weight: 2,
    cooldownTicks: 288 * 5,
    when: { months: [7, 8] },
    // 冷飲熱賣、往有冷氣的商場躲，由天氣規則依氣溫計算
    effects: [{ t: "equipment", amount: -6 }],
  },
  {
    id: "team_win",
    scope: "region",
    category: "crowd",
    title: "主場球隊逆轉勝",
    text: "附近球場傳來歡呼聲，散場的球迷湧進街上，每個人都想找個地方慶祝。",
    weight: 2,
    cooldownTicks: 288 * 3,
    when: { hours: [17, 23] },
    effects: [
      { t: "traffic", persona: "local", mult: 1.6, ticks: 60 },
      { t: "traffic", persona: "commuter", mult: 1.3, ticks: 60 },
      { t: "demand", category: "kushikatsu", mult: 1.4, ticks: 60 },
    ],
  },
  {
    id: "influencer_kushikatsu",
    category: "crowd",
    title: "網紅打卡爆紅",
    text: "有人把你們的串炸拍成短影音，一夜之間在社群上瘋傳。",
    weight: 2,
    cooldownTicks: 288 * 3,
    effects: [
      { t: "demand", category: "kushikatsu", mult: 1.8, ticks: 144 },
      { t: "traffic", persona: "tourist", mult: 1.25, ticks: 144 },
      { t: "index", which: "touristHeat", amount: 3 },
    ],
  },
  {
    id: "airport_chaos",
    scope: "region",
    category: "crowd",
    title: "機場班機大亂",
    text: "航班延誤，私鐵線湧進一大批拖著行李箱的旅客，餓著肚子找地方吃東西。",
    weight: 2,
    cooldownTicks: 288 * 3,
    effects: [{ t: "traffic", persona: "tourist", mult: 2, ticks: 48 }],
  },
  {
    id: "tower_lights",
    scope: "region",
    category: "festival",
    title: "老塔點燈活動",
    text: "街角那座老塔今晚有特別的燈光秀，霓虹把整條街染成粉紅色。",
    weight: 2,
    cooldownTicks: 288 * 4,
    when: { hours: [15, 20] },
    effects: [
      { t: "traffic", persona: "tourist", mult: 1.4, ticks: 60 },
      { t: "traffic", persona: "family", mult: 1.3, ticks: 60 },
      { t: "traffic", persona: "couple", mult: 1.5, ticks: 60 },
    ],
  },
  {
    id: "rival_sale",
    category: "market",
    title: "隔壁老店大促銷",
    text: "巷子裡的老店掛出「全品項特價」的布條，常客們有點動搖了。",
    weight: 2,
    cooldownTicks: 288 * 4,
    effects: [{ t: "traffic", persona: "local", mult: 0.7, ticks: 72 }],
    choice: {
      deadlineTicks: 24,
      defaultOption: "ignore",
      options: [
        { id: "ignore", label: "不理它，守住品質", effects: [] },
        {
          id: "match",
          label: "跟進促銷（花 5 萬宣傳）",
          effects: [
            { t: "funds", amount: -50_000 },
            { t: "traffic", persona: "local", mult: 1.25, ticks: 72 },
            { t: "index", which: "localRep", amount: 1 },
          ],
        },
      ],
    },
  },
  {
    id: "power_outage",
    scope: "region",
    category: "facility",
    title: "停電",
    text: "整區忽然陷入黑暗。備用電源啟動前，大家只能先暫停營業。",
    weight: 1.5,
    cooldownTicks: 288 * 5,
    effects: [{ t: "close", ticks: 12 }, { t: "stockLoss", pct: 0.03 }],
  },
  {
    id: "escalator_down",
    category: "facility",
    title: "手扶梯故障",
    text: "手扶梯卡住了，維修人員正在趕來的路上。",
    weight: 1.5,
    cooldownTicks: 288 * 3,
    effects: [{ t: "equipment", amount: -15 }, { t: "funds", amount: -30_000 }],
  },
  {
    id: "leak",
    category: "facility",
    title: "天花板漏水",
    text: "雨水從天花板的縫隙滲了下來，地板濕了一片。",
    weight: 1.5,
    cooldownTicks: 288 * 4,
    effects: [],
    choice: {
      deadlineTicks: 36,
      defaultOption: "patch",
      options: [
        { id: "patch", label: "先擱著，擦乾就好", effects: [{ t: "cleanliness", amount: -25 }, { t: "funds", amount: -20_000 }] },
        { id: "fix", label: "緊急找人修（花 4 萬）", effects: [{ t: "funds", amount: -40_000 }, { t: "cleanliness", amount: -5 }] },
      ],
    },
  },
  {
    id: "ingredient_up",
    scope: "region",
    category: "supply",
    title: "食材漲價",
    text: "盤商來電：今年天氣影響收成，進貨價要漲三成。",
    weight: 2,
    cooldownTicks: 288 * 6,
    effects: [{ t: "supply", mult: 1.3, ticks: 288 }],
  },
  {
    id: "ingredient_sale",
    scope: "region",
    category: "supply",
    title: "產地直送特賣",
    text: "盤商手上有一批貨急著出清，這幾天進貨價特別便宜。",
    weight: 1.5,
    cooldownTicks: 288 * 6,
    effects: [{ t: "supply", mult: 0.8, ticks: 144 }],
  },
  {
    id: "tip_jar",
    category: "luck",
    title: "常客留下小費罐",
    text: "一位老常客臨走前在櫃台放了一個信封：「給你們加油，謝謝你們。」",
    weight: 1.5,
    cooldownTicks: 288 * 4,
    effects: [{ t: "funds", amount: 80_000 }, { t: "index", which: "localRep", amount: 1 }],
  },
  // 「連假人潮」已經由日本日曆取代（shared/game/calendar.ts：國定假日、連休、黃金週、盂蘭盆、年末年始都是固定日期），不再擲骰
  {
    id: "summer_festival",
    scope: "region",
    category: "festival",
    title: "夏日祭典",
    text: "街坊的祭典開始了，鼓聲從遠處傳來，穿浴衣的人潮在商場間穿梭。",
    weight: 3,
    cooldownTicks: 288 * 10,
    when: { months: [7] },
    effects: [
      { t: "traffic", persona: "local", mult: 1.4, ticks: 72 },
      { t: "traffic", persona: "family", mult: 1.4, ticks: 72 },
      { t: "traffic", persona: "couple", mult: 1.4, ticks: 72 },
      { t: "demand", category: "takoyaki", mult: 1.5, ticks: 72 },
    ],
  },
  {
    id: "film_premiere",
    scope: "nation",
    category: "crowd",
    title: "大片首映",
    text: "話題大片首映，戲院外排了長長的隊伍，連隔壁的店都跟著沾光。",
    weight: 2,
    cooldownTicks: 288 * 6,
    needsZone: "ent",
    effects: [
      { t: "demand", category: "cinema", mult: 1.8, ticks: 96 },
      { t: "traffic", persona: "couple", mult: 1.3, ticks: 96 },
      { t: "traffic", persona: "student", mult: 1.3, ticks: 96 },
    ],
  },
  {
    id: "fashion_sale",
    scope: "region",
    category: "market",
    title: "換季大特賣",
    text: "季末換季，服飾與選物店掛出折扣牌，整層樓都是提著紙袋的人。",
    weight: 2,
    cooldownTicks: 288 * 8,
    needsZone: "f1",
    when: { months: [1, 2, 6, 7, 11, 12] },
    effects: [
      { t: "demand", category: "fashion", mult: 1.6, ticks: 144 },
      { t: "demand", category: "select_shop", mult: 1.4, ticks: 144 },
    ],
  },
  {
    id: "year_end_countdown",
    scope: "nation",
    fixedDate: [12, 31],
    category: "festival",
    title: "跨年倒數",
    text: "新的一年即將到來，人們聚在一起倒數，整座商場一起熱鬧。",
    weight: 2,
    cooldownTicks: 288 * 20,
    needsZone: "plaza",
    when: { months: [12], hours: [20, 24] },
    effects: [
      { t: "traffic", persona: "all", mult: 1.5, ticks: 96 },
      { t: "index", which: "localRep", amount: 2 },
      { t: "index", which: "touristHeat", amount: 2 },
    ],
  },
  // ───────── 面對客人的突發狀況（有選項；沒人理就採預設） ─────────
  {
    id: "vip_buyout",
    category: "guest",
    title: "貴客想包場",
    text: "一位穿著體面的客人想在傍晚包下一部分座位辦聚會，出手很大方，但這段時間其他客人會變少。",
    weight: 1.5,
    cooldownTicks: 288 * 6,
    when: { hours: [11, 19] },
    effects: [],
    choice: {
      deadlineTicks: 36,
      defaultOption: "decline",
      options: [
        { id: "accept", label: "接下包場（收入＋，散客變少）", effects: [{ t: "funds", amount: 180_000 }, { t: "traffic", persona: "all", mult: 0.7, ticks: 36 }, { t: "index", which: "localRep", amount: 0.8 }] },
        { id: "decline", label: "婉拒，維持一般營業", effects: [] },
      ],
    },
  },
  {
    id: "allergy_guest",
    category: "guest",
    title: "客人說自己過敏",
    text: "有位客人吃到一半臉色不太對，說他對其中一種食材過敏，家人很緊張地看著你。",
    weight: 1.5,
    cooldownTicks: 288 * 5,
    effects: [],
    choice: {
      deadlineTicks: 12,
      defaultOption: "check",
      options: [
        { id: "check", label: "立刻確認原料、換一份安全的並致歉", effects: [{ t: "funds", amount: -8_000 }, { t: "index", which: "localRep", amount: 1 }] },
        { id: "explain", label: "說明菜單已有標示，表達關心", effects: [{ t: "index", which: "localRep", amount: 0.1 }, { t: "legalRisk", kind: "allergy", p: 0.1 }] },
        { id: "ignore", label: "請客人自己注意", effects: [{ t: "index", which: "localRep", amount: -1.8 }, { t: "index", which: "touristHeat", amount: -0.8 }, { t: "legalRisk", kind: "allergy", p: 0.45 }] },
      ],
    },
  },
  {
    id: "birthday_party",
    category: "guest",
    title: "有人在慶生",
    text: "靠窗那桌的小壽星今天生日，家人偷偷跟店員比了個「拜託」的手勢。",
    weight: 2,
    cooldownTicks: 288 * 3,
    when: { hours: [11, 21] },
    effects: [],
    choice: {
      deadlineTicks: 18,
      defaultOption: "wish",
      options: [
        { id: "sing", label: "全店一起唱生日歌（花 1 萬）", effects: [{ t: "funds", amount: -10_000 }, { t: "index", which: "localRep", amount: 0.9 }, { t: "index", which: "touristHeat", amount: 0.4 }] },
        { id: "cake", label: "送一份小蛋糕（花 5 千）", effects: [{ t: "funds", amount: -5_000 }, { t: "index", which: "localRep", amount: 0.5 }] },
        { id: "wish", label: "店員口頭祝福", effects: [{ t: "index", which: "localRep", amount: 0.1 }] },
      ],
    },
  },
  {
    id: "lost_child",
    category: "guest",
    title: "走失的小朋友",
    text: "一個小朋友站在走道中間哭，說找不到媽媽。周圍的人都看過來了。",
    weight: 1.5,
    cooldownTicks: 288 * 6,
    effects: [],
    choice: {
      deadlineTicks: 12,
      defaultOption: "guard",
      options: [
        { id: "broadcast", label: "店員陪著他，並立刻廣播協尋", effects: [{ t: "index", which: "localRep", amount: 1.2 }, { t: "index", which: "touristHeat", amount: 0.6 }] },
        { id: "guard", label: "交給保全處理", effects: [{ t: "index", which: "localRep", amount: 0.4 }] },
      ],
    },
  },
  {
    id: "mystery_guest",
    category: "guest",
    title: "有人一直在做筆記",
    text: "角落那位客人從進門就沒停過筆，每道菜都拍照、寫字，看起來像是在評鑑。",
    weight: 1.2,
    cooldownTicks: 288 * 8,
    effects: [],
    choice: {
      deadlineTicks: 12,
      defaultOption: "normal",
      options: [
        { id: "special", label: "加強招待、請店長親自出面（花 2 萬）", effects: [{ t: "funds", amount: -20_000 }, { t: "index", which: "localRep", amount: 1.2 }, { t: "index", which: "touristHeat", amount: 1.5 }] },
        { id: "normal", label: "一視同仁，照常服務", effects: [{ t: "index", which: "localRep", amount: 0.3 }, { t: "index", which: "touristHeat", amount: 0.3 }] },
      ],
    },
  },
  {
    id: "tour_group_walkin",
    category: "guest",
    title: "旅行團臨時加位",
    text: "導遊揮著小旗子帶著一整團客人湧到門口，問能不能臨時安排位子。",
    weight: 1.5,
    cooldownTicks: 288 * 4,
    when: { hours: [11, 20] },
    effects: [],
    choice: {
      deadlineTicks: 12,
      defaultOption: "accept",
      options: [
        { id: "accept", label: "加開座位、全力接待（花 1.5 萬）", effects: [{ t: "funds", amount: -15_000 }, { t: "traffic", persona: "tourist", mult: 1.8, ticks: 24 }, { t: "index", which: "touristHeat", amount: 1 }] },
        { id: "decline", label: "客滿了，婉拒", effects: [{ t: "index", which: "touristHeat", amount: -0.4 }] },
      ],
    },
  },
  {
    id: "lost_item",
    category: "guest",
    title: "失物招領",
    text: "清潔人員在座位底下撿到一個鼓鼓的錢包，裡面有證件和現金。",
    weight: 1.5,
    cooldownTicks: 288 * 5,
    effects: [],
    choice: {
      deadlineTicks: 24,
      defaultOption: "report",
      options: [
        { id: "contact", label: "翻證件主動聯絡失主，親自送還", effects: [{ t: "index", which: "localRep", amount: 1.2 }, { t: "index", which: "touristHeat", amount: 0.8 }] },
        { id: "report", label: "登記保管，等失主回來認領", effects: [{ t: "index", which: "localRep", amount: 0.4 }] },
      ],
    },
  },
  {
    id: "celebrity_visit",
    category: "guest",
    title: "有名人微服出巡",
    text: "有人悄悄說，戴著帽子和口罩坐在角落的那位，好像是常上電視的名人。",
    weight: 1,
    cooldownTicks: 288 * 10,
    effects: [],
    choice: {
      deadlineTicks: 12,
      defaultOption: "respect",
      options: [
        { id: "photo", label: "請他合照、貼在店裡（有曝光，也可能惹他不悅）", effects: [{ t: "index", which: "touristHeat", amount: 2 }, { t: "index", which: "localRep", amount: -0.4 }] },
        { id: "respect", label: "默默尊重他的隱私，照常服務", effects: [{ t: "index", which: "localRep", amount: 0.8 }] },
      ],
    },
  },
  // ───────── 供應商戲劇（對象是你目前的主力供應商） ─────────
  {
    id: "grain_price_hike",
    scope: "supplier",
    category: "supply",
    title: "{供應商:grain}宣布漲價",
    text: "麵粉行情上漲，{供應商:grain}的老闆打電話來：「下個月起要漲兩成五，不好意思啦。」",
    weight: 1.6,
    cooldownTicks: 288 * 9,
    needsFamily: "grain",
    effects: [],
    choice: {
      deadlineTicks: 48,
      defaultOption: "accept",
      options: [
        { id: "accept", label: "接受漲價", effects: [{ t: "supplierPrice", family: "grain", mult: 1.25, ticks: 576 }] },
        { id: "negotiate", label: "談判（交情夠好就不漲，不然只漲一半）", effects: [{ t: "supplierPrice", family: "grain", mult: 1.25, ticks: 576 }, { t: "supplierNegotiate", family: "grain" }] },
        { id: "switch", label: "去供應商頁換別家（轉換費 1.5 萬）", effects: [], gotoSupplier: "grain" },
      ],
    },
  },
  {
    id: "produce_scandal",
    scope: "supplier",
    category: "supply",
    title: "{供應商:produce}爆出醜聞",
    text: "新聞報導你的蔬果供應商{供應商:produce}被查到農藥殘留，雖然你拿到的批次沒事，客人們已經開始竊竊私語。",
    weight: 1.2,
    cooldownTicks: 288 * 12,
    needsFamily: "produce",
    effects: [{ t: "familyFreshness", family: "produce", amount: -10 }],
    choice: {
      deadlineTicks: 36,
      defaultOption: "explain",
      options: [
        { id: "switch", label: "去供應商頁換掉（轉換費 1.5 萬）", effects: [{ t: "index", which: "localRep", amount: 0.3 }], gotoSupplier: "produce" },
        { id: "explain", label: "公開說明、繼續合作", effects: [{ t: "index", which: "localRep", amount: -0.8 }, { t: "supplierRel", family: "produce", amount: 3 }] },
      ],
    },
  },
  {
    id: "meat_feud",
    scope: "supplier",
    category: "supply",
    title: "{供應商:meat}和{對手:meat}鬧翻了",
    text: "你的肉品供應商{供應商:meat}和老對手{對手:meat}在市場上吵起來，雙方都逼你「選邊站」。",
    weight: 1,
    cooldownTicks: 288 * 14,
    needsFamily: "meat",
    effects: [],
    choice: {
      deadlineTicks: 48,
      defaultOption: "stay",
      options: [
        { id: "stay", label: "挺目前的供應商（對方會冷處理你）", effects: [{ t: "supplierRel", family: "meat", amount: 10 }, { t: "supplierStatus", family: "meat", status: "cold", ticks: 288 * 3, which: "other" }] },
        { id: "side", label: "去供應商頁改挺對方（轉換費 1.5 萬）", effects: [], gotoSupplier: "meat" },
      ],
    },
  },
  {
    id: "loyalty_reward",
    category: "supply",
    title: "老交情的回饋",
    text: "長期往來的供應商念著舊情：「這陣子給你特別價，下次記得多照顧啊。」",
    weight: 1.4,
    cooldownTicks: 288 * 8,
    needsFamily: "any",
    needsRel: 50,
    effects: [{ t: "supplierPrice", family: "best", mult: 0.9, ticks: 288 }, { t: "supplierRel", family: "best", amount: 3 }],
  },
  {
    id: "new_supplier",
    category: "supply",
    title: "新供應商登門拜訪",
    text: "一位陌生的業務帶著樣品與報價單來拜訪，說「我們是新開的，請多指教」。",
    weight: 1.2,
    cooldownTicks: 288 * 6,
    needsUndiscovered: true,
    effects: [{ t: "supplierDiscover" }],
  },
];
EVENTS.push(...ZONE_EVENTS); // 各區域的專屬事件
export const EVENT_BY_ID = Object.fromEntries(EVENTS.map((e) => [e.id, e])) as Record<string, EventDef>;

/**
 * 執行期新增事件（例如經過審核的 AI 事件）。同 id 會取代舊的。
 * 伺服器啟動時載入；前端登入後向伺服器取得同一份，才能顯示事件卡片。
 */
export function registerEvents(defs: EventDef[]): void {
  for (const d of defs) {
    const i = EVENTS.findIndex((e) => e.id === d.id);
    if (i >= 0) EVENTS[i] = d;
    else EVENTS.push(d);
    EVENT_BY_ID[d.id] = d;
  }
}

/** 商場改名：費用隨等級、改完要等一段真實時間（管理室改名不受限） */
export const MALL_RENAME = { costPerLevel: 1_000_000, cooldownMs: 7 * 86_400_000 };
export const mallRenameCost = (level: number): number => MALL_RENAME.costPerLevel * Math.max(1, level);
