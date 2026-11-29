// 廣告媒體深度事業的內容池與公式（第一期：合約與版位）。設計見 docs/venture-ads.md。
// 純資料與純函式，client 與 server 共用；廣告主一律引用世界登記簿的 entity id（名稱與介紹從登記簿讀）。
// 所有數字是暫定值，用 server/src/bots/adssweep.ts 掃描調整（結論在 docs/venture-ads.md「平衡紀錄」）。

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
  | "street";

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
  { id: "screens", name: "天吊雙面屏", icon: "📺", cost: 1_800_000, viewRate: 0.38, cpm: 2900, noise: 0.5, opMult: 1, stage: 1, hint: "標準款（在上方的資產列買賣）" },
  { id: "elevator", name: "電梯內屏", icon: "🛗", cost: 900_000, viewRate: 0.18, cpm: 4500, noise: 0.2, opMult: 0.6, stage: 1, hint: "受困式高注意、量少" },
  { id: "foodcourt", name: "美食街桌面屏", icon: "🍜", cost: 1_400_000, viewRate: 0.3, cpm: 3200, noise: 0.4, opMult: 0.8, stage: 1, hint: "餐飲導客轉換高" },
  { id: "escalator", name: "電扶梯側板屏", icon: "🪜", cost: 2_200_000, viewRate: 0.45, cpm: 2800, noise: 0.6, opMult: 1.1, stage: 2, hint: "通勤與家庭" },
  { id: "parking", name: "停車場入口屏", icon: "🅿️", cost: 1_600_000, viewRate: 0.22, cpm: 2600, noise: 0.3, opMult: 0.8, stage: 2, outdoor: true, hint: "開車的家庭與在地客" },
  { id: "directory", name: "樓層導覽牌", icon: "🧭", cost: 1_000_000, viewRate: 0.35, cpm: 3000, noise: 0.3, opMult: 0.7, stage: 2, hint: "租戶友善" },
  { id: "restroom", name: "洗手間鏡面屏", icon: "🪞", cost: 700_000, viewRate: 0.2, cpm: 4000, noise: 0.1, opMult: 0.6, stage: 3, hint: "高注意；酒類與金融不想上" },
  { id: "kiosk", name: "互動導覽機", icon: "🕹️", cost: 2_400_000, viewRate: 0.12, cpm: 5500, noise: 0.2, opMult: 0.9, stage: 3, hint: "要靠 QR／NFC 互動技術才划算（第三期）" },
  { id: "entrance", name: "入口大型 LED 牆", icon: "🏙️", cost: 4_500_000, viewRate: 0.7, cpm: 3400, noise: 1.5, opMult: 1.6, stage: 4, outdoor: true, hint: "形象向；落雨曝光較低" },
  { id: "atrium", name: "中庭巨幕", icon: "🎞️", cost: 6_000_000, viewRate: 0.55, cpm: 3800, noise: 2, opMult: 1.6, stage: 4, hint: "活動直播檔；陳情風險高" },
  { id: "arcade", name: "老街拱廊看板", icon: "🏮", cost: 2_800_000, viewRate: 0.4, cpm: 3000, noise: 0.8, opMult: 1.1, stage: 5, outdoor: true, hint: "昭和復古風，需要屋外廣告物許可" },
  { id: "street", name: "街頭屋外巨幕", icon: "🌆", cost: 8_000_000, viewRate: 0.5, cpm: 2200, noise: 3, opMult: 1.6, stage: 5, outdoor: true, hint: "吃路人流量，不吃商場客組；風險最高" },
];
export const PLACEMENT_BY_ID: Record<string, AdsPlacement> = Object.fromEntries(PLACEMENTS.map((p) => [p.id, p]));
export const isPlacementId = (id: string): id is AdsPlacementId => Object.hasOwn(PLACEMENT_BY_ID, id);

/** 商場等級 → 各種版位最多幾面（screens 用 ventureSpecs 的公式，這裡不管） */
export function placementMax(id: AdsPlacementId, level: number): number {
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
  A("g:asagiri_foods", "food", "regional", [40_000, 90_000], 0.3, ["traffic", "promo"], ["family", "local"], { months: { 12: 1.2 }, likes: ["foodcourt", "screens"] }),
  A("g:seiryu_beverage", "food", "regional", [50_000, 110_000], 0.4, ["promo", "awareness"], ["student", "commuter", "tourist"], { months: { 7: 1.25, 8: 1.2 } }),
  A("co:kohaku_beer", "alcohol", "national", [70_000, 160_000], 0.6, ["awareness", "promo"], ["couple", "commuter"], { reg: ["alcohol"], scandalRisk: 3, months: { 12: 1.25 } }),
  A("co:komachi_izakaya", "alcohol", "regional", [20_000, 45_000], 0.4, ["traffic", "promo"], ["couple", "commuter"], { reg: ["alcohol"] }),
  A("g:shokutakutei", "food", "regional", [40_000, 90_000], 0.35, ["traffic", "promo"], ["family", "local"], { likes: ["foodcourt", "escalator"] }),
  A("g:hinata_retail", "retail", "regional", [50_000, 110_000], 0.4, ["promo", "traffic"], ["local", "family"], { months: { 12: 1.2, 1: 1.1 } }),
  A("g:hakuen_dept", "retail", "regional", [60_000, 140_000], 0.6, ["event", "awareness"], ["couple", "tourist", "local"], { months: { 12: 1.3, 3: 1.1 }, likes: ["entrance", "atrium"] }),
  A("g:midori_drug", "health", "national", [70_000, 150_000], 0.3, ["promo", "traffic"], ["local", "family", "student"], { reg: ["yakki", "keihyo"], scandalRisk: 3, months: { 3: 1.2, 4: 1.2 } }),
  A("g:shirasagi_pharma", "health", "national", [70_000, 150_000], 0.3, ["awareness"], ["local", "commuter"], { reg: ["yakki"], scandalRisk: 3 }),
  A("g:kasumi_life", "finance", "national", [90_000, 200_000], 0.6, ["awareness"], ["local", "commuter"], { reg: ["finance"], months: { 4: 1.15 } }),
  A("g:tokiwa_fin", "finance", "national", [80_000, 180_000], 0.7, ["awareness", "launch"], ["commuter", "local"], { reg: ["finance"], months: { 12: 1.2, 4: 1.2 } }),
  A("g:kodama_securities", "finance", "regional", [30_000, 80_000], 0.9, ["awareness", "launch"], ["commuter", "student"], { reg: ["finance"] }),
  A("g:kagaribi_pay", "tech", "national", [70_000, 160_000], 0.5, ["promo", "launch"], ["student", "commuter", "tourist"], { reg: ["keihyo"], likes: ["kiosk", "screens"] }),
  A("g:tsubame_tel", "tech", "national", [100_000, 230_000], 0.5, ["launch", "promo"], ["student", "commuter"], { reg: ["keihyo"], months: { 3: 1.3, 9: 1.25 } }),
  A("g:shinano_motors", "auto", "national", [150_000, 320_000], 0.85, ["awareness", "launch"], ["family", "couple"], { likes: ["entrance", "atrium"], months: { 3: 1.2 } }),
  A("g:aoba_estate", "estate", "regional", [40_000, 100_000], 0.6, ["awareness", "launch"], ["family", "local"], { reg: ["realestate"], months: { 3: 1.25, 4: 1.15 } }),
  A("g:hayate_logi", "logistics", "regional", [40_000, 90_000], 0.4, ["awareness"], ["commuter", "local"]),
  A("g:mizuho_energy", "energy", "national", [60_000, 140_000], 0.3, ["awareness", "event"], ["local", "family"], { months: { 1: 1.2, 7: 1.2, 8: 1.2 } }),
  A("g:hikari_renewable", "energy", "regional", [40_000, 100_000], 0.4, ["awareness", "launch"], ["local", "student"]),
  A("g:momiji_hotels", "travel", "regional", [50_000, 120_000], 0.5, ["promo", "awareness"], ["tourist", "couple"], { months: { 4: 1.15, 7: 1.25, 12: 1.2 } }),
  A("g:yamato_travel", "travel", "regional", [50_000, 120_000], 0.5, ["promo"], ["tourist", "family", "couple"], { months: { 4: 1.2, 7: 1.3, 12: 1.2 } }),
  A("g:hokurei_rail", "travel", "regional", [60_000, 140_000], 0.4, ["awareness", "event"], ["commuter", "tourist"]),
  A("g:hoshikuzu_games", "entertainment", "national", [60_000, 150_000], 0.5, ["launch", "event"], ["student", "couple"], { reg: ["keihyo"], likes: ["kiosk", "atrium"] }),
  A("g:hoshino_ent", "entertainment", "national", [60_000, 150_000], 0.5, ["launch", "event"], ["couple", "student", "tourist"], { months: { 5: 1.2, 8: 1.2, 12: 1.2 } }),
  A("g:akebono_comics", "entertainment", "regional", [30_000, 70_000], 0.4, ["launch", "promo"], ["student", "couple"]),
  A("g:manabiya_edu", "edu", "regional", [30_000, 70_000], 0.3, ["awareness", "traffic"], ["student", "family"], { months: { 1: 1.25, 4: 1.3 } }),
  A("g:kyowa_staff", "edu", "regional", [25_000, 60_000], 0.5, ["traffic"], ["commuter", "student"], { months: { 4: 1.3 } }),
  A("co:ginrei_pets", "local", "local", [10_000, 30_000], 0.3, ["traffic", "promo"], ["family", "local"], { likes: ["foodcourt", "directory"] }),
  A("co:manyo_tea", "local", "local", [5_000, 15_000], 0.2, ["traffic", "promo"], ["tourist", "local"], { likes: ["arcade", "directory"] }),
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
  opCost: 5000,
  /** 全部版位基準 CPM 的倍率（掃描旋鈕） */
  cpmScale: 1.5,
  studioCost: 30_000,
  /** 每個來客組平均幾個人 */
  peoplePerGroup: 2.3,
  /** 麻痺：每位來客看到的廣告數超過 F0 開始遞減 */
  f0: 7,
  /** 街頭巨幕的路人流量 */
  passerBase: 2500,
  passerPerShop: 120,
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
export function boardImpressions(p: AdsPlacement, groups: number, passers: number): number {
  const v = p.id === "street" ? passers : groups * ADS_TUNE.peoplePerGroup;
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
  log: { day: number; text: string }[];
  /** 累計交付曝光（成就用） */
  imps: number;
  nextId: number;
}

export const emptyAds = (day: number): AdsDeep => ({ v: 1, stage: 1, score: 0, rep: 0, boards: {}, rate: {}, leads: [], contracts: [], closed: [], log: [{ day, text: "廣告媒體網開張。" }], imps: 0, nextId: 1 });
export const rateOf = (a: AdsDeep, id: AdsPlacementId): number => Math.min(1.5, Math.max(0.7, a.rate[id] ?? 1));
/** 某種版位現有幾面（screens 在 v.assets） */
export const boardCount = (a: AdsDeep, assets: Record<string, number>, id: AdsPlacementId): number => (id === "screens" ? assets.screens ?? 0 : a.boards[id] ?? 0);
export const totalNoise = (a: AdsDeep, assets: Record<string, number>): number => PLACEMENTS.reduce((t, p) => t + boardCount(a, assets, p.id) * p.noise, 0);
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
