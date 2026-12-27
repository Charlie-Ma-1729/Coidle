// 廣告媒體深度事業的內容池與公式（第一期：合約與版位）。設計見 docs/venture-ads.md。
// 純資料與純函式，client 與 server 共用；廣告主一律引用世界登記簿的 entity id（名稱與介紹從登記簿讀）。
// 所有數字是暫定值，用 server/src/bots/adssweep.ts 掃描調整（結論在 docs/venture-ads.md「平衡紀錄」）。

import { vCap, vScale, ventureCapexMult } from "../economy";
export type AdsPlacementId =
  | "screens"
  | "elevator"
  | "foodcourt"
  | "escalator"
  | "parking"
  | "directory"
  | "restroom"
  | "kiosk"
  | "entrance"
  | "atrium"
  | "arcade"
  | "street"
  | "railcar";

export type AdObjective = "awareness" | "launch" | "traffic" | "promo" | "event";
export type AdTier = "local" | "regional" | "national";
export type AdPersona = "tourist" | "local" | "commuter" | "family" | "student" | "couple";
export type RegTag = "keihyo" | "yakki" | "alcohol" | "finance" | "realestate";

export interface AdsPlacement {
  id: AdsPlacementId;
  name: string;
  icon: string;
  /** 單價（screens 是既有資產，單價與數量上限走 ventureOps，這裡的值只用來顯示一致） */
  cost: number;
  /** 看見率：來店的人裡有多少會看到這面 */
  viewRate: number;
  /** 基準 CPM（每千次曝光 ¥） */
  cpm: number;
  /** 嫌吵點數（每面） */
  noise: number;
  /** 運轉成本倍率（× ADS_TUNE.opCost） */
  opMult: number;
  /** 解鎖的媒體網階段（1–7） */
  stage: number;
  /** 受風雨影響 */
  outdoor?: boolean;
  hint: string;
}

export const PLACEMENTS: AdsPlacement[] = [
  { id: "screens", name: "天吊雙面屏", icon: "📺", cost: vScale(1_800_000), viewRate: 0.38, cpm: vScale(2900), noise: 0.5, opMult: 1, stage: 1, hint: "標準款（在上方的資產列買賣）" },
  { id: "elevator", name: "電梯內屏", icon: "🛗", cost: vScale(450_000), viewRate: 0.18, cpm: vScale(4500), noise: 0.2, opMult: 0.6, stage: 1, hint: "受困式高注意、量少" },
  { id: "foodcourt", name: "美食街桌面屏", icon: "🍜", cost: vScale(1_400_000), viewRate: 0.3, cpm: vScale(3200), noise: 0.4, opMult: 0.8, stage: 1, hint: "餐飲導客轉換高" },
  { id: "escalator", name: "電扶梯側板屏", icon: "🪜", cost: vScale(2_200_000), viewRate: 0.45, cpm: vScale(2800), noise: 0.6, opMult: 1.1, stage: 2, hint: "通勤與家庭" },
  { id: "parking", name: "停車場入口屏", icon: "🅿️", cost: vScale(1_600_000), viewRate: 0.22, cpm: vScale(2600), noise: 0.3, opMult: 0.8, stage: 2, outdoor: true, hint: "開車的家庭與在地客" },
  { id: "directory", name: "樓層導覽牌", icon: "🧭", cost: vScale(1_000_000), viewRate: 0.35, cpm: vScale(3000), noise: 0.3, opMult: 0.7, stage: 2, hint: "租戶友善" },
  { id: "restroom", name: "洗手間鏡面屏", icon: "🪞", cost: vScale(350_000), viewRate: 0.2, cpm: vScale(4000), noise: 0.1, opMult: 0.6, stage: 3, hint: "高注意；酒類與金融不想上" },
  { id: "kiosk", name: "互動導覽機", icon: "🕹️", cost: vScale(2_400_000), viewRate: 0.12, cpm: vScale(5500), noise: 0.2, opMult: 0.9, stage: 3, hint: "要靠 QR／NFC 互動技術才划算" },
  { id: "entrance", name: "入口大型 LED 牆", icon: "🏙️", cost: vScale(4_500_000), viewRate: 0.7, cpm: vScale(3400), noise: 1.5, opMult: 1.6, stage: 4, outdoor: true, hint: "形象向；落雨曝光較低" },
  { id: "atrium", name: "中庭巨幕", icon: "🎞️", cost: vScale(6_000_000), viewRate: 0.55, cpm: vScale(3800), noise: 2, opMult: 1.6, stage: 4, hint: "活動直播檔；陳情風險高" },
  { id: "arcade", name: "老街拱廊看板", icon: "🏮", cost: vScale(2_800_000), viewRate: 0.4, cpm: vScale(3000), noise: 0.8, opMult: 1.1, stage: 5, outdoor: true, hint: "昭和復古風，需要屋外廣告物許可" },
  { id: "railcar", name: "車廂看板", icon: "🚃", cost: vScale(1_200_000), viewRate: 0.35, cpm: vScale(2600), noise: 0, opMult: 0.1, stage: 3, hint: "跟同集團的私鐵租車廂吊環與車門上方版位：曝光吃私鐵載客量，每面每天付鐵路租金；沒有私鐵（或沒通車）就沒有曝光" },
  { id: "street", name: "街頭屋外巨幕", icon: "🌆", cost: vScale(8_000_000), viewRate: 0.5, cpm: vScale(2200), noise: 3, opMult: 1.6, stage: 5, outdoor: true, hint: "吃路人流量，不吃商場客組；風險最高" },
];
for (const x of PLACEMENTS) x.cost *= ventureCapexMult("ads");
export const PLACEMENT_BY_ID: Record<string, AdsPlacement> = Object.fromEntries(PLACEMENTS.map((p) => [p.id, p]));
export const isPlacementId = (id: string): id is AdsPlacementId => Object.hasOwn(PLACEMENT_BY_ID, id);

/** 商場等級 → 各種版位最多幾面（screens 用 ventureSpecs 的公式，這裡不管） */
export function placementMax(id: AdsPlacementId, level: number): number {
  return vCap(placementMaxBase(id, level));
}
function placementMaxBase(id: AdsPlacementId, level: number): number {
  const L = Math.max(0, level - 4);
  switch (id) {
    case "screens":
      return Math.min(24, 6 + 3 * L);
    case "elevator":
      return Math.min(8, 2 + 2 * L);
    case "foodcourt":
      return Math.min(10, 2 + 2 * L);
    case "escalator":
    case "directory":
    case "parking":
      return Math.min(6, 1 + 2 * L);
    case "restroom":
      return Math.min(6, 2 + L);
    case "kiosk":
      return Math.min(6, 1 + L);
    case "entrance":
    case "atrium":
      return level >= 8 ? 2 : 1;
    case "arcade":
      return Math.min(4, Math.max(0, level - 6));
    case "street":
      return level >= 7 ? Math.min(3, level - 6) : 0;
    case "railcar":
      return Math.min(6, 1 + L);
  }
}

// ───────── 媒體網階段（第一期：由媒體分與商場等級自動決定；之後的期數改成花錢升階） ─────────
export interface AdsStage {
  n: number;
  name: string;
  /** 累計媒體分 */
  score: number;
  /** 商場等級 */
  level: number;
}
export const AD_STAGES: AdsStage[] = [
  { n: 1, name: "地方看板", score: 0, level: 5 },
  { n: 2, name: "館內媒體", score: 150, level: 5 },
  { n: 3, name: "數位媒體", score: 800, level: 6 },
  { n: 4, name: "精準投放", score: 2500, level: 7 },
  { n: 5, name: "全通路媒體", score: 7000, level: 8 },
  { n: 6, name: "聯播網", score: 16000, level: 8 },
  { n: 7, name: "媒體集團", score: 40000, level: 8 },
];
export function stageOf(score: number, level: number): number {
  let n = 1;
  for (const st of AD_STAGES) if (score >= st.score && level >= st.level) n = st.n;
  return n;
}
/** 還價從 M2、曝光保證（CPM）合約從 M3 */
export const COUNTER_MIN_STAGE = 2;
export const CPM_MIN_STAGE = 3;

// ───────── 廣告主池（entity 引用登記簿，名稱與介紹從 worldEntity() 讀） ─────────
export interface AdvertiserRole {
  entity: string;
  tier: AdTier;
  /** 每日預算 ¥ 範圍 */
  budget: [number, number];
  /** 景氣敏感度 0–1（形象廣告越高） */
  econSens: number;
  /** 月份旺季倍率 */
  months?: Partial<Record<number, number>>;
  objectives: AdObjective[];
  reg: RegTag[];
  /** 每日醜聞機率 ‰（第二期事件用） */
  scandalRisk: number;
  /** 偏好受眾（對照當天客群比例） */
  aud: AdPersona[];
  /** 產業鍵（同一產業共用一條景氣週期） */
  industry: string;
  /** 偏好的版位（沒有就依目的） */
  likes?: AdsPlacementId[];
}

const A = (entity: string, industry: string, tier: AdTier, budget: [number, number], econSens: number, objectives: AdObjective[], aud: AdPersona[], x: Partial<AdvertiserRole> = {}): AdvertiserRole => ({
  entity,
  industry,
  tier,
  budget,
  econSens,
  objectives,
  aud,
  reg: [],
  scandalRisk: 2,
  ...x,
});

export const ADVERTISERS: AdvertiserRole[] = [
  A("g:asagiri_foods", "food", "regional", [vScale(40_000), vScale(90_000)], 0.3, ["traffic", "promo"], ["family", "local"], { months: { 12: 1.2 }, likes: ["foodcourt", "screens"] }),
  A("g:seiryu_beverage", "food", "regional", [vScale(50_000), vScale(110_000)], 0.4, ["promo", "awareness"], ["student", "commuter", "tourist"], { months: { 7: 1.25, 8: 1.2 } }),
  A("co:kohaku_beer", "alcohol", "national", [vScale(70_000), vScale(160_000)], 0.6, ["awareness", "promo"], ["couple", "commuter"], { reg: ["alcohol"], scandalRisk: 3, months: { 12: 1.25 } }),
  A("co:komachi_izakaya", "alcohol", "regional", [vScale(20_000), vScale(45_000)], 0.4, ["traffic", "promo"], ["couple", "commuter"], { reg: ["alcohol"] }),
  A("g:shokutakutei", "food", "regional", [vScale(40_000), vScale(90_000)], 0.35, ["traffic", "promo"], ["family", "local"], { likes: ["foodcourt", "escalator"] }),
  A("g:hinata_retail", "retail", "regional", [vScale(50_000), vScale(110_000)], 0.4, ["promo", "traffic"], ["local", "family"], { months: { 12: 1.2, 1: 1.1 } }),
  A("g:hakuen_dept", "retail", "regional", [vScale(60_000), vScale(140_000)], 0.6, ["event", "awareness"], ["couple", "tourist", "local"], { months: { 12: 1.3, 3: 1.1 }, likes: ["entrance", "atrium"] }),
  A("g:midori_drug", "health", "national", [vScale(70_000), vScale(150_000)], 0.3, ["promo", "traffic"], ["local", "family", "student"], { reg: ["yakki", "keihyo"], scandalRisk: 3, months: { 3: 1.2, 4: 1.2 } }),
  A("g:shirasagi_pharma", "health", "national", [vScale(70_000), vScale(150_000)], 0.3, ["awareness"], ["local", "commuter"], { reg: ["yakki"], scandalRisk: 3 }),
  A("g:kasumi_life", "finance", "national", [vScale(90_000), vScale(200_000)], 0.6, ["awareness"], ["local", "commuter"], { reg: ["finance"], months: { 4: 1.15 } }),
  A("g:tokiwa_fin", "finance", "national", [vScale(80_000), vScale(180_000)], 0.7, ["awareness", "launch"], ["commuter", "local"], { reg: ["finance"], months: { 12: 1.2, 4: 1.2 } }),
  A("g:kodama_securities", "finance", "regional", [vScale(30_000), vScale(80_000)], 0.9, ["awareness", "launch"], ["commuter", "student"], { reg: ["finance"] }),
  A("g:kagaribi_pay", "tech", "national", [vScale(70_000), vScale(160_000)], 0.5, ["promo", "launch"], ["student", "commuter", "tourist"], { reg: ["keihyo"], likes: ["kiosk", "screens"] }),
  A("g:tsubame_tel", "tech", "national", [vScale(100_000), vScale(230_000)], 0.5, ["launch", "promo"], ["student", "commuter"], { reg: ["keihyo"], months: { 3: 1.3, 9: 1.25 } }),
  A("g:shinano_motors", "auto", "national", [vScale(150_000), vScale(320_000)], 0.85, ["awareness", "launch"], ["family", "couple"], { likes: ["entrance", "atrium"], months: { 3: 1.2 } }),
  A("g:aoba_estate", "estate", "regional", [vScale(40_000), vScale(100_000)], 0.6, ["awareness", "launch"], ["family", "local"], { reg: ["realestate"], months: { 3: 1.25, 4: 1.15 } }),
  A("g:hayate_logi", "logistics", "regional", [vScale(40_000), vScale(90_000)], 0.4, ["awareness"], ["commuter", "local"]),
  A("g:mizuho_energy", "energy", "national", [vScale(60_000), vScale(140_000)], 0.3, ["awareness", "event"], ["local", "family"], { months: { 1: 1.2, 7: 1.2, 8: 1.2 } }),
  A("g:hikari_renewable", "energy", "regional", [vScale(40_000), vScale(100_000)], 0.4, ["awareness", "launch"], ["local", "student"]),
  A("g:momiji_hotels", "travel", "regional", [vScale(50_000), vScale(120_000)], 0.5, ["promo", "awareness"], ["tourist", "couple"], { months: { 4: 1.15, 7: 1.25, 12: 1.2 } }),
  A("g:yamato_travel", "travel", "regional", [vScale(50_000), vScale(120_000)], 0.5, ["promo"], ["tourist", "family", "couple"], { months: { 4: 1.2, 7: 1.3, 12: 1.2 } }),
  A("g:hokurei_rail", "travel", "regional", [vScale(60_000), vScale(140_000)], 0.4, ["awareness", "event"], ["commuter", "tourist"]),
  A("g:hoshikuzu_games", "entertainment", "national", [vScale(60_000), vScale(150_000)], 0.5, ["launch", "event"], ["student", "couple"], { reg: ["keihyo"], likes: ["kiosk", "atrium"] }),
  A("g:hoshino_ent", "entertainment", "national", [vScale(60_000), vScale(150_000)], 0.5, ["launch", "event"], ["couple", "student", "tourist"], { months: { 5: 1.2, 8: 1.2, 12: 1.2 } }),
  A("g:akebono_comics", "entertainment", "regional", [vScale(30_000), vScale(70_000)], 0.4, ["launch", "promo"], ["student", "couple"]),
  A("g:manabiya_edu", "edu", "regional", [vScale(30_000), vScale(70_000)], 0.3, ["awareness", "traffic"], ["student", "family"], { months: { 1: 1.25, 4: 1.3 } }),
  A("g:kyowa_staff", "edu", "regional", [vScale(25_000), vScale(60_000)], 0.5, ["traffic"], ["commuter", "student"], { months: { 4: 1.3 } }),
  A("co:ginrei_pets", "local", "local", [vScale(10_000), vScale(30_000)], 0.3, ["traffic", "promo"], ["family", "local"], { likes: ["foodcourt", "directory"] }),
  A("co:manyo_tea", "local", "local", [vScale(5_000), vScale(15_000)], 0.2, ["traffic", "promo"], ["tourist", "local"], { likes: ["arcade", "directory"] }),
];
export const ADVERTISER_BY_ENTITY: Record<string, AdvertiserRole> = Object.fromEntries(ADVERTISERS.map((a) => [a.entity, a]));

/** 目的：形象類（要有內容製作室才有案子）／導客類 */
export const IMAGE_OBJECTIVES: AdObjective[] = ["awareness", "launch", "event"];
export const isImageObjective = (o: AdObjective): boolean => IMAGE_OBJECTIVES.includes(o);
export const OBJECTIVE_LABEL: Record<AdObjective, string> = { awareness: "品牌形象", launch: "新品上市", event: "活動宣傳", traffic: "導客到店", promo: "促銷檔期" };
/** 各目的偏好的版位權重（沒有列出的 = 0.3 的基礎權重） */
export const OBJECTIVE_PLACEMENTS: Record<AdObjective, Partial<Record<AdsPlacementId, number>>> = {
  awareness: { entrance: 3, atrium: 3, screens: 1.5, escalator: 1.5, arcade: 1.5, street: 1.5 },
  launch: { entrance: 3, atrium: 2, screens: 2, kiosk: 1.5, elevator: 1.5 },
  event: { atrium: 3, entrance: 2, escalator: 1.5, screens: 1 },
  traffic: { screens: 3, foodcourt: 3, directory: 2, escalator: 2, parking: 1.5, kiosk: 1.5 },
  promo: { screens: 3, foodcourt: 2.5, escalator: 2, directory: 2, elevator: 1.5, restroom: 1 },
};

// ───────── 暫定參數（掃描旋鈕） ─────────
export const ADS_TUNE = {
  /** 每面運轉成本 ¥/天（× 版位 opMult） */
  opCost: vScale(5000),
  /** 全部版位基準 CPM 的倍率（掃描旋鈕） */
  cpmScale: 1.5,
  studioCost: vScale(30_000),
  /** 每個來客組平均幾個人 */
  peoplePerGroup: 2.3,
  /** 麻痺：每位來客看到的廣告數超過 F0 開始遞減 */
  f0: 7,
  /** 街頭巨幕的路人流量 */
  passerBase: vCap(2500),
  passerPerShop: vCap(120),
  /** 候選案上限與過期天數 */
  leadMax: 5,
  leadDays: 6,
  /** 保證曝光：保證量 = 預期 × 此值；上限 = 保證 × 此值 */
  guaranteeShare: 0.9,
  guaranteeCap: 1.25,
  /** CPM 保證合約的價格加成（廣告主買安心） */
  cpmPremium: 1.06,
  /** 欠量比例超過就退款並扣滿意 */
  owedLimit: 0.15,
  /** 每 N 次曝光 = 1 媒體分 */
  scorePerImps: 10_000,
  /** 撤檔違約金（剩餘費用的比例；沿用 TERMINATE_PENALTY） */
  terminatePenalty: 0.3,
};

export const AD_ORDER_DAYS = [7, 14, 28] as const;

/** 預期單面日曝光（還沒算麻痺與天氣） */
export function boardImpressions(p: AdsPlacement, groups: number, passers: number, riders = 0): number {
  const v = p.id === "street" ? passers : p.id === "railcar" ? riders : groups * ADS_TUNE.peoplePerGroup;
  return v * p.viewRate;
}

/** 麻痺：F = 當日曝光總量 ÷ 來客人數；> F0 後 CPM 遞減（最低 0.35） */
export function saturation(totalImps: number, visitors: number): number {
  if (visitors <= 0) return 1;
  const f = totalImps / visitors;
  return Math.max(0.35, 1 / (1 + Math.max(0, f - ADS_TUNE.f0) / ADS_TUNE.f0));
}

/** 風雨對曝光的影響 */
export function weatherMult(p: AdsPlacement, rainHours: number, stormHours: number): number {
  if (stormHours >= 6) return p.outdoor ? 0.6 : 0.9;
  if (rainHours >= 8) return p.outdoor ? 0.9 : 1;
  return 1;
}

/** 嫌吵點數門檻：5 + 0.1 × 店數 */
export const noiseLimit = (shops: number): number => 5 + 0.1 * shops;
/** 嫌吵造成的在地客流倍率：超過門檻每點 −0.4%，最多 −4% */
export const noiseTraffic = (points: number, shops: number): number => 1 - Math.min(0.04, 0.004 * Math.max(0, points - noiseLimit(shops)));

// ───────── 狀態型別（全部放在 v.deep.ads，可選欄位，舊事業沒有也能跑） ─────────
export interface AdLead {
  id: string;
  advertiser: string;
  objective: AdObjective;
  /** 每日預算 */
  budget: number;
  termDays: number;
  /** 想要的版位與面數 */
  want: Partial<Record<AdsPlacementId, number>>;
  /** 偏好受眾（顯示用） */
  eagerness: number;
  /** 還價成功後的 CPM 倍率（1.1／1.2／1.3）；沒還價是 undefined */
  cpmMult?: number;
  countered?: boolean;
  expireDay: number;
}

export type AdBilling = "flat" | "cpm";

export interface AdContract {
  id: string;
  advertiser: string;
  objective: AdObjective;
  startDay: number;
  endDay: number;
  alloc: Partial<Record<AdsPlacementId, number>>;
  billing: AdBilling;
  /** 固定檔費（flat）：每日 ¥ */
  fee: number;
  /** CPM 合約：鎖定的 CPM（¥／千次，各版位加權平均）、每日保證曝光 */
  cpm: number;
  guaranteed: number;
  /** 每日收入上限（廣告主預算 × 價格接受度 × 還價）；簽約時鎖定 */
  cap: number;
  /** 每日預期曝光（簽約時算的）與原訂天數（續約用） */
  expected: number;
  term: number;
  /** 還價成功的倍率（顯示用） */
  counter?: number;
  /** 累計：已交付曝光、欠量、已收款 */
  delivered: number;
  owed: number;
  paid: number;
  sat: number;
  lowDays: number;
  /** 續約是否已被處理 */
  renewed?: boolean;
  /** 時段遮罩（1 早、2 午、4 晚；沒有＝全天 7）——第二期 */
  mask?: number;
  /** 素材（第二期）：種類、來源、品質、疲勞、審稿 */
  /** 受眾定向、套餐 */
  aud?: string;
  bundle?: string;
  cr?: { kind: CreativeId; src: CreativeSource; q: number; fatigue: number; review: ReviewLevel; since: number };
}

export interface AdsDeep {
  v: 1;
  stage: number;
  score: number;
  rep: number;
  /** 12 種版位的面數（screens 與 studio 在 v.assets，這裡不記） */
  boards: Partial<Record<AdsPlacementId, number>>;
  /** 各版位刊例倍率 */
  rate: Partial<Record<AdsPlacementId, number>>;
  leads: AdLead[];
  contracts: AdContract[];
  /** 已結案（最近 20 筆，顯示用） */
  closed: { id: string; advertiser: string; endDay: number; sat: number; paid: number; why: string }[];
  /** 前一日嫌吵點數、飽和度、來客人數與路人流量（報價用；顯示用） */
  clutter?: number;
  sat?: number;
  vis?: number;
  pass?: number;
  /** 前一日同集團私鐵載客（車廂看板的曝光基數；報價用） */
  rail?: number;
  /** 車廂看板累計付給鐵路的租金 */
  railPaid?: number;
  log: { day: number; text: string }[];
  /** 累計交付曝光（成就用） */
  imps: number;
  nextId: number;
  /** 各職人數、公益檔面數（占天吊屏）、年度廣告獎得獎日 */
  staff?: Partial<Record<"sales" | "creative" | "legal" | "ops", number>>;
  psa?: number;
  awards?: number[];
  /** 近畿以外的地區市場：看板面數與在地知名度 */
  markets?: Record<string, { boards: number; fame: number }>;
  /** 上架的黃金檔競標（第二期）：某天的晚檔 */
  auction?: AdAuction[];
  /** 營運政策（第二期） */
  policy?: { quiet?: boolean; remnant?: { on: boolean; floor: number } };
  /** 待處理的廣告事業事件（第二期；和規格殼的 v.event 各自獨立） */
  event?: { id: string; deadline: number; contractId?: string };
  /** 第三期：已研發的技術、研發中的項目、逐日報表、目標、成就（成就值＝達成日）、統計 */
  tech?: string[];
  research?: { id: string; doneDay: number };
  hist?: { day: number; rev: number; cost: number; imp: number; fill: number; sat: number; csat: number }[];
  goals?: { day: number; ids: string[]; done: string[]; week: number; wids: string[]; wdone: string[] };
  ach?: Record<string, number>;
  st?: { since?: number; signDay?: number; violDay?: number; timeoutDay?: number; unsoldDay?: number; aucRatioDay?: number; aucRatio?: number; wkSat?: number[]; wkFill?: number[]; goalsDone?: number };
}

export interface AdAuction {
  id: string;
  type: AdsPlacementId;
  day: number;
  n: number;
  reserve: number;
}

export const emptyAds = (day: number): AdsDeep => ({ v: 1, stage: 1, score: 0, rep: 0, boards: {}, rate: {}, leads: [], contracts: [], closed: [], log: [{ day, text: "廣告媒體網開張。" }], imps: 0, nextId: 1 });
export const rateOf = (a: AdsDeep, id: AdsPlacementId): number => Math.min(1.5, Math.max(0.7, a.rate[id] ?? 1));
/** 某種版位現有幾面（screens 在 v.assets） */
export const boardCount = (a: AdsDeep, assets: Record<string, number>, id: AdsPlacementId): number => (id === "screens" ? assets.screens ?? 0 : a.boards[id] ?? 0);
export const totalNoise = (a: AdsDeep, assets: Record<string, number>): number => PLACEMENTS.reduce((t, p) => t + boardCount(a, assets, p.id) * p.noise, 0) * (a.policy?.quiet ? 0.85 : 1) * (a.tech?.includes("autodim") ? 0.85 : 1);
export const allocTotal = (alloc: Partial<Record<AdsPlacementId, number>>): number => Object.values(alloc).reduce<number>((t, n) => t + (n ?? 0), 0);

export const REP_LEVELS = [
  { at: 0, name: "新人" },
  { at: 20, name: "地區" },
  { at: 40, name: "認可" },
  { at: 60, name: "優良" },
  { at: 75, name: "一流" },
  { at: 90, name: "業界標竿" },
];
export const repName = (rep: number): string => [...REP_LEVELS].reverse().find((l) => rep >= l.at)!.name;

// ───────── 第二期：時段、素材、審稿、競標、事件 ─────────
export const SLOTS = [
  { bit: 1, name: "早", share: 0.28 },
  { bit: 2, name: "午", share: 0.4 },
  { bit: 4, name: "晚", share: 0.32 },
] as const;
export const ALL_SLOTS = 7;
export const maskShare = (mask: number | undefined): number => SLOTS.reduce((t, s) => t + (((mask ?? ALL_SLOTS) & s.bit) !== 0 ? s.share : 0), 0);
export const maskName = (mask: number | undefined): string => ((mask ?? ALL_SLOTS) === ALL_SLOTS ? "全天" : SLOTS.filter((s) => ((mask ?? ALL_SLOTS) & s.bit) !== 0).map((s) => s.name).join(""));

export type CreativeId = "poster" | "anim15" | "video30" | "seasonal" | "qr" | "flash" | "retro" | "interactive" | "ar" | "product" | "talent" | "psa";
export type CreativeSource = "client" | "studio";
export type ReviewLevel = "none" | "basic" | "strict";

export interface CreativeKind {
  id: CreativeId;
  name: string;
  /** 製作室製作的費用（客戶自備免費） */
  cost: number;
  studioDays: number;
  /** 品質範圍（製作室取上半、客戶自備取下半） */
  q: [number, number];
  /** 疲勞累積倍率 */
  fatigue: number;
  /** 違規風險倍率 */
  reg: number;
  /** 需要的媒體網階段 */
  stage: number;
  hint: string;
}
export const CREATIVES: CreativeKind[] = [
  { id: "poster", name: "靜態海報", cost: vScale(60_000), studioDays: 1, q: [0.8, 1.0], fatigue: 1.5, reg: 1, stage: 1, hint: "便宜，但很快看膩" },
  { id: "anim15", name: "15 秒動畫", cost: vScale(180_000), studioDays: 2, q: [0.9, 1.1], fatigue: 1, reg: 1, stage: 1, hint: "標準款" },
  { id: "video30", name: "30 秒影片", cost: vScale(420_000), studioDays: 4, q: [1.0, 1.2], fatigue: 0.8, reg: 1.1, stage: 2, hint: "品質高、耐看，製作久" },
  { id: "seasonal", name: "季節限定動畫", cost: vScale(260_000), studioDays: 3, q: [0.95, 1.15], fatigue: 0.9, reg: 1, stage: 1, hint: "應景、不易疲勞" },
  { id: "qr", name: "QR 優惠券", cost: vScale(150_000), studioDays: 2, q: [0.9, 1.1], fatigue: 1.1, reg: 1.2, stage: 2, hint: "導客型廣告主喜歡" },
  { id: "flash", name: "快閃限定檔", cost: vScale(120_000), studioDays: 1, q: [0.85, 1.05], fatigue: 1.3, reg: 1, stage: 1, hint: "做得快" },
  { id: "retro", name: "老街復古風圖像", cost: vScale(200_000), studioDays: 3, q: [0.95, 1.15], fatigue: 0.8, reg: 0.9, stage: 2, hint: "和昭和老街很搭，不易疲勞" },
  { id: "interactive", name: "互動遊戲", cost: vScale(520_000), studioDays: 5, q: [1.0, 1.25], fatigue: 0.6, reg: 1.3, stage: 3, hint: "最耐看，但製作貴又久" },
  { id: "ar", name: "AR 體感", cost: vScale(900_000), studioDays: 7, q: [1.1, 1.3], fatigue: 0.5, reg: 1.2, stage: 4, hint: "形象旗艦" },
  { id: "product", name: "商品實拍", cost: vScale(220_000), studioDays: 3, q: [0.95, 1.15], fatigue: 1, reg: 1.1, stage: 1, hint: "食品、餐飲最有感" },
  { id: "talent", name: "藝人代言", cost: vScale(700_000), studioDays: 6, q: [1.05, 1.3], fatigue: 0.7, reg: 1.4, stage: 3, hint: "貴、風險高、效果好" },
  { id: "psa", name: "公益訊息", cost: vScale(40_000), studioDays: 1, q: [0.9, 1.0], fatigue: 0.8, reg: 0.3, stage: 1, hint: "幾乎不會違規" },
];
export const CREATIVE_BY_ID: Record<string, CreativeKind> = Object.fromEntries(CREATIVES.map((c) => [c.id, c]));

export const REVIEWS: Record<ReviewLevel, { name: string; cost: number; days: number; catch: number }> = {
  none: { name: "不審稿", cost: vScale(0), days: 0, catch: 0 },
  basic: { name: "法務掃描", cost: vScale(25_000), days: 1, catch: 0.7 },
  strict: { name: "外部律師", cost: vScale(120_000), days: 2, catch: 0.95 },
};
/** 違規相關標籤 → 事件 id */
export const REG_EVENT: Record<RegTag, string> = { keihyo: "keihyo", yakki: "yakki", alcohol: "alcohol", finance: "finance", realestate: "keihyo" };
/** 每份帶規範標籤的合約開檔時，違規事件的基準機率（× 素材風險 × (1−審稿抓出率)） */
export const REG_BASE_RISK = 0.35;

/** 各種版位的黃金檔（晚檔）競標：只開放形象向的大版位 */
export const PRIME_TYPES: AdsPlacementId[] = ["entrance", "atrium", "arcade", "street"];
export const AUCTION_MAX = 6;
export const AUCTION_AHEAD_DAYS = 14;

export const FATIGUE_MAX = 2;
export const fatigueEffect = (f: number): number => Math.min(1, f / 1.5);
/** 疲勞累積：f' = f×0.93 + 0.08×freq×素材倍率（freq＝當日曝光 ÷ 來客人數） */
export const fatigueNext = (f: number, freq: number, mult: number): number => Math.min(FATIGUE_MAX, f * 0.93 + 0.08 * freq * mult);

// ───────── 事件（廣告事業自己的事件系統，不依賴規格殼的 GEventOption） ─────────
export type AdFx =
  | { t: "pay"; days: number } /* 付費：事業一天成本的倍數（至少 5 萬） */
  | { t: "rep"; v: number }
  | { t: "sat"; scope: "contract" | "all"; v: number }
  | { t: "cancel" } /* 撤掉該合約（不收違約金） */
  | { t: "slump"; mult: number; days: number }
  | { t: "fatigue"; v: number }
  | { t: "moveNight" };
export interface AdEventOption {
  id: string;
  label: string;
  hint: string;
  fx: AdFx[];
  /** 機率性的後果 */
  risk?: { p: number; fx: AdFx[]; note: string };
}
export interface AdEventDef {
  id: string;
  icon: string;
  title: string;
  text: string;
  defaultOption: string;
  options: AdEventOption[];
  /** 需要一份合約當對象 */
  needsContract?: boolean;
}
export const AD_EVENTS: AdEventDef[] = [
  { id: "keihyo", icon: "⚖️", title: "景品表示法：「全日本第一」沒有根據", text: "客戶的文案寫了無法佐證的最高級表現，消費者廳可能找上門。", needsContract: true, defaultOption: "ignore",
    options: [
      { id: "revise", label: "退稿請客戶改稿", hint: "客戶不悅（滿意 −10）", fx: [{ t: "sat", scope: "contract", v: -10 }] },
      { id: "proof", label: "要求提供佐證", hint: "花 0.3 天法務費", fx: [{ t: "pay", days: 0.3 }] },
      { id: "ignore", label: "照播", hint: "40% 被調查：罰 6 天成本、口碑 −8", fx: [], risk: { p: 0.4, fx: [{ t: "pay", days: 6 }, { t: "rep", v: -8 }], note: "被消費者廳調查" } },
    ] },
  { id: "yakki", icon: "💊", title: "藥機法：誇大療效", text: "美妝或藥品的文案暗示了醫療效果。", needsContract: true, defaultOption: "ignore",
    options: [
      { id: "revise", label: "改稿", hint: "客戶不悅（滿意 −12）", fx: [{ t: "sat", scope: "contract", v: -12 }] },
      { id: "lawyer", label: "法務審稿換素材", hint: "花 0.5 天", fx: [{ t: "pay", days: 0.5 }] },
      { id: "ignore", label: "照播", hint: "50% 被罰並作廢合約，口碑 −10", fx: [], risk: { p: 0.5, fx: [{ t: "pay", days: 5 }, { t: "cancel" }, { t: "rep", v: -10 }], note: "被主管機關處分" } },
    ] },
  { id: "alcohol", icon: "🍺", title: "酒類廣告出現在親子時段", text: "酒類廣告排在白天的家庭客人面前。", needsContract: true, defaultOption: "ignore",
    options: [
      { id: "night", label: "改排晚檔", hint: "客戶沒意見，曝光少一些", fx: [{ t: "moveNight" }] },
      { id: "ignore", label: "照播", hint: "35% 有人陳情（營收 3 天 95 折、口碑 −2）", fx: [], risk: { p: 0.35, fx: [{ t: "slump", mult: 0.95, days: 3 }, { t: "rep", v: -2 }], note: "收到陳情" } },
      { id: "refuse", label: "拒絕該案", hint: "付違約金，口碑 +1", fx: [{ t: "cancel" }, { t: "pay", days: 0.6 }, { t: "rep", v: 1 }] },
    ] },
  { id: "finance", icon: "🏦", title: "金融商品風險標示不足", text: "金融廣告的風險提示字太小，金融廳提醒要改善。", needsContract: true, defaultOption: "ignore",
    options: [
      { id: "revise", label: "請客戶補上標示", hint: "客戶不悅（滿意 −8）", fx: [{ t: "sat", scope: "contract", v: -8 }] },
      { id: "lawyer", label: "法務確認", hint: "花 0.3 天", fx: [{ t: "pay", days: 0.3 }] },
      { id: "ignore", label: "照播", hint: "30% 被行政指導：罰 3 天成本、口碑 −5", fx: [], risk: { p: 0.3, fx: [{ t: "pay", days: 3 }, { t: "rep", v: -5 }], note: "被行政指導" } },
    ] },
  { id: "neighbors", icon: "🏮", title: "老街自治會陳情：光害與聲音", text: "看板太亮太吵，鄰居來抱怨。", defaultOption: "ignore",
    options: [
      { id: "dim", label: "調暗並設安靜時段", hint: "營收 5 天 95 折", fx: [{ t: "slump", mult: 0.95, days: 5 }] },
      { id: "festival", label: "贊助祭典", hint: "花 0.8 天，口碑 +2", fx: [{ t: "pay", days: 0.8 }, { t: "rep", v: 2 }] },
      { id: "ignore", label: "無視", hint: "口碑 −3，營收 4 天 97 折", fx: [{ t: "rep", v: -3 }, { t: "slump", mult: 0.97, days: 4 }] },
    ] },
  { id: "outdoor", icon: "📏", title: "屋外廣告物條例稽查", text: "拱廊或街頭看板的尺寸與許可被查。", defaultOption: "gamble",
    options: [
      { id: "permit", label: "補辦許可並縮小尺寸", hint: "花 1 天", fx: [{ t: "pay", days: 1 }] },
      { id: "dim", label: "自主降低亮度", hint: "營收 5 天 92 折", fx: [{ t: "slump", mult: 0.92, days: 5 }] },
      { id: "gamble", label: "賭沒被查", hint: "25% 罰 4 天成本、口碑 −4", fx: [], risk: { p: 0.25, fx: [{ t: "pay", days: 4 }, { t: "rep", v: -4 }], note: "被查到違規" } },
    ] },
  { id: "rival", icon: "🥊", title: "同業看板網降價搶客", text: "對手開出更低的價碼，你的大客戶在猶豫。", needsContract: true, defaultOption: "let",
    options: [
      { id: "match", label: "跟進降價 8%", hint: "營收 3 天 92 折，客戶留下（滿意 +5）", fx: [{ t: "slump", mult: 0.92, days: 3 }, { t: "sat", scope: "contract", v: 5 }] },
      { id: "data", label: "強調曝光數據", hint: "50% 說服成功；失敗客戶離開", fx: [], risk: { p: 0.5, fx: [{ t: "cancel" }], note: "客戶被搶走" } },
      { id: "let", label: "放走", hint: "該案離開，口碑不變", fx: [{ t: "cancel" }] },
    ] },
  { id: "roadblock", icon: "🛍️", title: "百貨要求「全館霸屏」大拍賣", text: "有大型零售想在檔期內買下所有版位的晚檔。", defaultOption: "decline",
    options: [
      { id: "accept", label: "全接", hint: "營收 3 天 +25%，其他客戶不悅（全體滿意 −6）", fx: [{ t: "slump", mult: 1.25, days: 3 }, { t: "sat", scope: "all", v: -6 }] },
      { id: "partial", label: "只給入口與中庭", hint: "營收 3 天 +10%", fx: [{ t: "slump", mult: 1.1, days: 3 }] },
      { id: "decline", label: "婉拒", hint: "沒有變化", fx: [] },
    ] },
  { id: "viral", icon: "🔥", title: "某則廣告在網路爆紅", text: "有人把你的看板拍下來，在社群上被轉了很多次。", needsContract: true, defaultOption: "ride",
    options: [
      { id: "boost", label: "加碼投放", hint: "花 0.3 天，客戶更滿意（+15）；35% 反而看膩", fx: [{ t: "pay", days: 0.3 }, { t: "sat", scope: "contract", v: 15 }], risk: { p: 0.35, fx: [{ t: "fatigue", v: 0.8 }], note: "反而看膩了" } },
      { id: "ride", label: "順其自然", hint: "口碑 +1，客戶滿意 +8", fx: [{ t: "rep", v: 1 }, { t: "sat", scope: "contract", v: 8 }] },
    ] },
  { id: "stale", icon: "😴", title: "客戶抱怨素材太舊", text: "同一支廣告播太久，客戶覺得沒效果。", needsContract: true, defaultOption: "ignore",
    options: [
      { id: "refresh", label: "付費換版", hint: "花 0.3 天，疲勞降低", fx: [{ t: "pay", days: 0.3 }, { t: "fatigue", v: -1.2 }] },
      { id: "ignore", label: "不理", hint: "滿意 −8", fx: [{ t: "sat", scope: "contract", v: -8 }] },
    ] },
  { id: "brandsafety", icon: "🎯", title: "品牌安全：剩餘聯播播到不適當的廣告", text: "程序化填補的檔期，播出了和旁邊內容不搭的廣告。", defaultOption: "quiet",
    options: [
      { id: "audit", label: "全面檢查並換掉來源", hint: "花 0.5 天，口碑 +1", fx: [{ t: "pay", days: 0.5 }, { t: "rep", v: 1 }] },
      { id: "quiet", label: "低調處理", hint: "30% 被報導，口碑 −4", fx: [], risk: { p: 0.3, fx: [{ t: "rep", v: -4 }], note: "被報導" } },
    ] },
  { id: "crowd", icon: "🎪", title: "活動日人潮爆滿", text: "館內活動讓看板前擠滿了人，廣告主都說要加碼。", defaultOption: "take",
    options: [
      { id: "take", label: "加價承接", hint: "營收 3 天 +15%", fx: [{ t: "slump", mult: 1.15, days: 3 }] },
      { id: "keep", label: "維持原價換好感", hint: "全體滿意 +4", fx: [{ t: "sat", scope: "all", v: 4 }] },
    ] },
  { id: "disaster", icon: "🚨", title: "災害發生：要不要切換成避難資訊", text: "大雨警報、交通中斷。館內外的螢幕可以改播避難與運行資訊。", defaultOption: "switch",
    options: [
      { id: "switch", label: "全部切換成避難資訊", hint: "營收 2 天 7 折、口碑 +4", fx: [{ t: "slump", mult: 0.7, days: 2 }, { t: "rep", v: 4 }] },
      { id: "ticker", label: "只加跑馬燈", hint: "營收 2 天 9 折、口碑 +1", fx: [{ t: "slump", mult: 0.9, days: 2 }, { t: "rep", v: 1 }] },
      { id: "keep", label: "照常播廣告", hint: "口碑 −8", fx: [{ t: "rep", v: -8 }] },
    ] },
  { id: "hack", icon: "🕶️", title: "看板被入侵，播出不明畫面", text: "聯網看板的帳號被盜用。", defaultOption: "reboot",
    options: [
      { id: "audit", label: "全面停播並請資安公司清查", hint: "花 1 天、營收 1 天 8 折", fx: [{ t: "pay", days: 1 }, { t: "slump", mult: 0.8, days: 1 }] },
      { id: "reboot", label: "重開機換密碼", hint: "40% 再被入侵：罰 3 天成本、口碑 −6", fx: [], risk: { p: 0.4, fx: [{ t: "pay", days: 3 }, { t: "rep", v: -6 }], note: "又被入侵" } },
    ] },
];
export const AD_EVENT_BY_ID: Record<string, AdEventDef> = Object.fromEntries(AD_EVENTS.map((e) => [e.id, e]));
/** 每天出一則事件的機率（%） */
export const AD_EVENT_PCT = 8;
export const AD_EVENT_DAYS = 2;
