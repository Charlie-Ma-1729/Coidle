// food（外食・食品，階段 7.4）的規則：自有品牌量產（配方稀有度）、外食連鎖展店（選站）、通路（超市／百貨）、食安召回與跨事業接點。
// 純資料與純函式；每日結算 foodDay 會改 v.deep.food，由 server/src/sim/deep/food.ts 的 daily 呼叫。金額一律 vScale；設計見 docs/venture-food.md。
//
// 資金守恆：賣給通路與外食的收入、原料與人力成本都走事業自己的錢包；「供貨給自家商場」不產生售價收入，
// 只讓商場食品類進貨打折，折扣金額的 70% 由事業負擔（和藥妝 7.2b 同一個做法）。
import { calendarDay } from "../calendar";
import { vScale } from "../economy";
import { SIGNALS } from "../market/signals";
import { stationById, type Station } from "../site/stations";
import { lineMult, multiLineFee, priceOf, type GCtx, type GDay, type GState } from "../ventureKit";

export type FoodAssetId = "plant" | "shelf" | "outlet" | "lab";

export const FOOD = {
  openCost: 9_000_000,
  minLevel: 5,
  /** 資產單價基準（registerSpec 會 ×scale）；外食分店實際單價再乘站分級 */
  assetCost: { plant: 12_000_000, shelf: 4_000_000, outlet: 10_000_000, lab: 3_000_000 } as Record<FoodAssetId, number>,
  /** 外食分店上限（每個集團 12 家、每站最多 1 家） */
  outletCap: 12,
  outletTierCost: { xl: 1.5, l: 1.2, m: 1, s: 0.8 } as Record<Station["tier"], number>,
  /** 每日固定費：事業本體、每座工廠、每個通路櫃位 */
  fixedDay: vScale(28_000),
  plantDay: vScale(30_000),
  shelfDay: vScale(4_000),
  /** 工廠：每座一天產能（份）、一份的原料與包裝成本、批發基準價 */
  plantCap: 1_200,
  unitIng: 300,
  unitPrice: 520,
  /** 生產強度 0–2（停產／標準／加班）：產能倍率、單份成本倍率 */
  runMult: [0, 1, 1.25] as number[],
  runCost: [1, 1, 1.2] as number[],
  /** 品牌：最多同時幾個、價值倍率（品質 0–100 → 0.7–1.3；稀有度 0–100 → 0.7–1.2） */
  brandSlots: 3,
  /** 研發中心：每級品牌上限 +1（3 → 10）、每天固定費；每 3 級多一條研發線 */
  labMax: 7,
  labDay: vScale(8_000),
  /** 研發新品牌／改良品牌：費用、工期（天）。改良費用每次 +25%（最多算到 8 次）；保存、限定改良各最多 3 級 */
  devCost: vScale(1_500_000),
  devDays: 20,
  improveCost: vScale(600_000),
  improveDays: 10,
  improveStep: 0.25,
  improveStepCap: 8,
  impMax: 3,
  tasteGain: 2,
  /** 稀有度：標準生產下一座工廠專供一個品牌，每天掉 0.67 點（30 天≈一級＝20 點）；每級 20 點（普通<40、優良<60、稀有<80、傳說） */
  rarityLossPerDay: 0.67,
  rarityTier: 20,
  rarityFloor: 5,
  /** 研發室改良一次讓稀有度恢復的點數 */
  restoreGain: 20,
  /** 「保存改良」每級讓稀有度流失 −20%（最少剩 40%）；「限定改良」每升一級，那次多補 10 點 */
  shelfCut: 0.2,
  limitedGain: 10,
  /** 通路：每個櫃位一天的需求（份）；旅館供貨（有客房）每天的需求；供貨給自家商場：每間食品類店的折扣、事業負擔比例 */
  shelfDemand: 500,
  hotelDemand: 150,
  hotelPrice: 0.9,
  mallDiscount: 0.03,
  supplyBear: 0.7,
  /** 知名度 0–100：每賣一份的增量（÷份數基準）、每天自然衰退、每間商場食品類店每天的曝光、行銷等級加成與費用 */
  awGain: 0.6,
  awUnits: 1_500,
  awDecay: 0.02,
  awMall: 0.15,
  mktGain: [0, 0.5, 1.3] as number[],
  mktDay: [0, vScale(12_000), vScale(35_000)] as number[],
  /** 品管等級 0–2：每天費用、口碑加成 */
  qaDay: [0, vScale(10_000), vScale(30_000)] as number[],
  qaRep: [0, 4, 9] as number[],
  /** 外食分店：每天客數、客單（円）、一天用掉的自有品牌份數、變動成本率、地租（依站分級）、開幕後爬坡天數、稀釋（每多一家）、最低稀釋 */
  mealsPerDay: 200,
  ticket: 1_000,
  outletUnits: 90,
  outletVar: 0.42,
  outletRent: { xl: 40_000, l: 28_000, m: 20_000, s: 12_000 } as Record<Station["tier"], number>,
  rampDays: 60,
  dilute: 0.035,
  diluteMin: 0.6,
  tierFlow: { xl: 1.3, l: 1.1, m: 0.9, s: 0.7 } as Record<Station["tier"], number>,
  typeFlow: { shop: 1.1, tour: 1.08, retro: 1.1, biz: 1.04, res: 1.0, campus: 0.98, air: 1.0 } as Record<Station["type"], number>,
  /** 外部通路合約（便利商店供貨／電商宅配／海外與機場通路）：一天固定要的份數、單價倍率（相對批發基準價）、簽約條件（知名度、品牌平均稀有度、冷鏈倉庫）、簽約金（vScale）、期限（天）。供貨不足要賠違約金（缺的份數 × 基準價 × penalty）且口碑降 */
  channels: {
    cvs: { name: "便利商店供貨", icon: "🏪", units: 700, price: 0.82, minAw: 45, minRarity: 0, needCold: false, fee: 2_500_000, term: 90 },
    ec: { name: "電商宅配", icon: "📦", units: 400, price: 0.95, minAw: 35, minRarity: 0, needCold: true, fee: 1_800_000, term: 90 },
    export: { name: "海外與機場通路", icon: "✈️", units: 250, price: 1.25, minAw: 70, minRarity: 60, needCold: false, fee: 4_000_000, term: 120 },
  } as Record<string, { name: string; icon: string; units: number; price: number; minAw: number; minRarity: number; needCold: boolean; fee: number; term: number }>,
  maxContracts: 2,
  contractPenalty: 0.35,
  contractRepHit: 3,
  /** 口碑（0–100）：每天往目標靠近的速度；需求倍率 ×(0.85＋0.3×口碑/100) */
  repStep: 2,
  /** 價格需求彈性 */
  priceDown: 1.6,
  priceUp: 0.6,
  /** 跨事業接點（7.4c；各自有上限）：冷鏈倉庫降低召回風險分數、電子看板讓知名度成長 ×1.15、客房＝旅館供貨、私鐵沿線＝分店客流 +4% */
  synAds: 1.15,
  synRail: 0.04,
  /** 原料行情：季節波動幅度（±）與週期（日） */
  ingWave: 0.1,
  ingPeriod: 37,
} as const;

/** 月份對自有品牌的檔期（年末禮盒、情人節、中元） */
const FOOD_SEASON = [1.05, 1.15, 1.0, 0.95, 1.0, 0.95, 1.1, 1.0, 0.95, 1.0, 1.05, 1.35];
export const foodSeason = (day: number): number => FOOD_SEASON[calendarDay(day).m - 1]!;

/** 原料行情（約 0.9–1.1）：純日期函式；所在區域另乘 ingSite（產地近＝便宜） */
export const ingIndex = (day: number): number => 1 + FOOD.ingWave * Math.sin((2 * Math.PI * day) / FOOD.ingPeriod);

export interface FoodBrand {
  /** 品牌 id（舊資料＝來源工坊作品的 Dish.id）、名稱、圖示、品質、是否為招牌、改良次數、目前稀有度 0–100、累計生產份數 */
  dish: string;
  /** 餐飲業態（進駐商場時開這個業態）。舊的工坊品牌沒有，玩家補選一次 */
  cat?: string;
  name: string;
  icon: string;
  q: number;
  sig: boolean;
  ver: number;
  rarity: number;
  made: number;
  /** 改良累計級數（保存／限定；口味改良直接反映在品質） */
  imp?: { shelf?: number; limited?: number };
}
export type FoodTopic = "taste" | "shelf" | "limited";
export const FOOD_TOPICS: { id: FoodTopic; name: string; hint: string }[] = [
  { id: "taste", name: "口味改良", hint: "品質 +2" },
  { id: "shelf", name: "保存改良", hint: "稀有度掉得慢（每級 −20%）" },
  { id: "limited", name: "限定改良", hint: "這次稀有度多補 10" },
];
/** 研發室進行中的案子：沒有 topic＝研發新品牌（brand＝新品牌 id）；有 topic＝改良 */
export interface FoodRnd {
  brand: string;
  name: string;
  cat?: string;
  topic?: FoodTopic;
  start: number;
  done: number;
}
export interface FoodOutlet {
  st: string;
  /** 開幕日（遊戲日序） */
  day: number;
}
/** 進駐商場的店（昨天的份數、營業額、淨額；lossDays＝事業沒錢又虧損的連續天數） */
export interface FoodStore {
  entry: number;
  mall: number;
  mallName: string;
  brand: string;
  units?: number;
  revenue?: number;
  net?: number;
  lossDays?: number;
}
export interface FoodDeep {
  stores?: FoodStore[];
  /** 昨天供給進駐店的份數與滿足率 */
  toStores?: number;
  storeFill?: number;
  brands?: FoodBrand[];
  /** 研發中的案子（舊存檔沒有） */
  rnd?: FoodRnd[];
  /** 研發序號（組新品牌 id 用） */
  rndSeq?: number;
  outlets?: FoodOutlet[];
  /** 外部通路合約（chain＝FOOD.channels 的 key；end＝到期的遊戲日序）。舊存檔沒有 */
  contracts?: { chain: string; end: number }[];
  /** 生產強度 0–2、品管 0–2、行銷 0–2 */
  run?: 0 | 1 | 2;
  qa?: 0 | 1 | 2;
  mkt?: 0 | 1 | 2;
  /** 知名度、口碑 0–100 */
  aw?: number;
  rep?: number;
  /** server 每日寫入：商場食品類店數、所在區域的原料倍率、跨事業接點（冷鏈倉庫數、電子看板數、客房數、私鐵沿線車站數） */
  link?: number;
  ingSite?: number;
  synCold?: number;
  synAds?: number;
  synRooms?: number;
  /** 昨天：產量、外食用掉、通路賣出、旅館供貨、外食營收（真實円）、滿足率（外食分店拿到的供貨比例） */
  produced?: number;
  toOutlets?: number;
  toShelf?: number;
  /** 外部通路合約：昨天供出的份數與滿足率 */
  toContracts?: number;
  contractFill?: number;
  toHotel?: number;
  outletRev?: number;
  fill?: number;
  /** 供貨給自家商場今天省下的進貨金額（商場進貨時累加；每日結算後歸零，事業負擔 70%） */
  supplySaved?: number;
  /** 供貨給自家商場是否生效（昨天有品牌且有商場食品類店） */
  mallOn?: boolean;
  /** 最近 14 天的產量與營收（正規化畫面用；最舊在前） */
  hist?: { day: number; units: number; rev: number }[];
}

export const foodOf = (v: GState): FoodDeep => {
  v.deep ??= {};
  return (v.deep.food ??= {}) as FoodDeep;
};
export const plantsOf = (v: GState): number => v.assets.plant ?? 0;
export const shelvesOf = (v: GState): number => v.assets.shelf ?? 0;
export const outletsOf = (v: GState): FoodOutlet[] => foodOf(v).outlets ?? [];
export const labOf = (v: GState): number => v.assets.lab ?? 0;
export const brandCap = (v: GState): number => FOOD.brandSlots + Math.min(FOOD.labMax, labOf(v));
export const rndLines = (v: GState): number => 1 + Math.floor(labOf(v) / 3);
export const improveCostOf = (b: FoodBrand): number => Math.round(FOOD.improveCost * (1 + FOOD.improveStep * Math.min(FOOD.improveStepCap, b.ver)));

const hashStr = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** 到期的研發案落地（決定性：只看案子本身與研發中心級數） */
function finishRnd(v: GState, day: number): void {
  const d = foodOf(v);
  if (!d.rnd?.length) return;
  const lab = Math.min(FOOD.labMax, labOf(v));
  for (const r of d.rnd.filter((x) => day >= x.done)) {
    if (!r.topic) {
      const h = hashStr(`${r.brand}|${r.name}|${r.start}`);
      const q = Math.min(100, 45 + lab * 4 + (h % 21));
      const sig = (h >>> 8) % 100 < 5 + lab * 3;
      (d.brands ??= []).push({ dish: r.brand, cat: r.cat, name: r.name, icon: "🍱", q, sig, ver: 0, rarity: startRarity(q, sig, 0), made: 0, imp: {} });
      continue;
    }
    const b = d.brands?.find((x) => x.dish === r.brand);
    if (!b) continue;
    const imp = (b.imp ??= {});
    b.ver += 1;
    let gain: number = FOOD.restoreGain;
    if (r.topic === "taste") b.q = Math.min(100, b.q + FOOD.tasteGain);
    else if (r.topic === "shelf") imp.shelf = (imp.shelf ?? 0) + 1;
    else {
      imp.limited = (imp.limited ?? 0) + 1;
      gain += FOOD.limitedGain;
    }
    b.rarity = Math.min(100, b.rarity + gain);
  }
  d.rnd = d.rnd.filter((x) => day < x.done);
}

export const rarityTierName = (r: number): string => (r >= 80 ? "傳說" : r >= 60 ? "稀有" : r >= 40 ? "優良" : "普通");
export const rarityTierIndex = (r: number): number => (r >= 80 ? 3 : r >= 60 ? 2 : r >= 40 ? 1 : 0);
export const qualityMult = (q: number): number => 0.7 + 0.6 * (Math.min(100, Math.max(0, q)) / 100);
export const rarityMult = (r: number): number => 0.7 + 0.5 * (Math.min(100, Math.max(0, r)) / 100);
export const foodRepMult = (rep: number): number => 0.85 + 0.3 * (Math.min(100, Math.max(0, rep)) / 100);
export function foodPriceEff(p: number): number {
  return p >= 1 ? Math.max(0, 1 - FOOD.priceDown * (p - 1)) : 1 + FOOD.priceUp * (1 - p);
}
/** 品牌的起始稀有度：基底 30＋品質×0.4＋招牌 20＋精進每次 4（上限 100） */
export const startRarity = (q: number, signature: boolean, version: number): number => Math.min(100, Math.round(30 + q * 0.4 + (signature ? 20 : 0) + version * 4));
/** 外食分店的實際單價（依站分級） */
export const outletCostOf = (baseAssetCost: number, st: Station | undefined): number => Math.round(baseAssetCost * (st ? FOOD.outletTierCost[st.tier] : 1));
/** 供貨給自家商場：食品類店的進貨倍率（有品牌、昨天有供貨＝0.97；否則 1） */
export const foodSupplyMult = (d: FoodDeep | undefined, isFoodShop: boolean): number => (d?.mallOn && isFoodShop ? 1 - FOOD.mallDiscount : 1);
/** 召回風險分數：品管 0 級＝2、1 級＝1；加班＋1；冷鏈倉庫−1；≥2 才會出現「食安召回」事件 */
export const recallScore = (v: GState): number => {
  const d = foodOf(v);
  return (d.qa ?? 0) === 0 ? 2 + ((d.run ?? 1) === 2 ? 1 : 0) - ((d.synCold ?? 0) > 0 ? 1 : 0) : (d.qa ?? 0) === 1 ? 1 + ((d.run ?? 1) === 2 ? 1 : 0) - ((d.synCold ?? 0) > 0 ? 1 : 0) : 0;
};

export function initFood(v: GState): void {
  const d = foodOf(v);
  d.brands ??= [];
  d.outlets ??= [];
  d.run ??= 1;
  d.qa ??= 0;
  d.mkt ??= 0;
  d.aw ??= 15;
  d.rep ??= 50;
  d.hist ??= [];
}

export interface FoodDayOut extends GDay {
  logs: string[];
}

/**
 * 每日結算。順序：品牌均值 → 需求（外食、通路、旅館）→ 生產（受工廠產能限制，優先供外食）→ 營收與成本 → 稀有度消耗 → 知名度與口碑。
 * 決定性；沒有任何資產時只有（零）固定費。
 */
export function foodDay(v: GState, c: GCtx): FoodDayOut {
  const d = foodOf(v);
  if (d.brands === undefined) initFood(v);
  finishRnd(v, c.day);
  const brands = d.brands!;
  const outlets = d.outlets!;
  const plants = plantsOf(v);
  const shelves = shelvesOf(v);
  const run = d.run ?? 1;
  const qa = d.qa ?? 0;
  const mkt = d.mkt ?? 0;
  const rep = d.rep ?? 50;
  const aw = d.aw ?? 15;
  const p = priceOf(v, "brand");
  const nB = brands.length;
  const season = foodSeason(c.day);
  const holiday = SIGNALS.holiday.fn(c.day);
  const payday = SIGNALS.payday.fn(c.day);
  const yearend = SIGNALS.yearend.fn(c.day);
  const travel = SIGNALS.travel.fn(c.day);
  const awMult = 0.8 + 0.4 * (aw / 100);
  const repM = foodRepMult(rep);
  const priceM = foodPriceEff(p);
  // 品牌的平均價值（品質×稀有度）：沒有品牌＝0（沒有可賣的東西）
  const worth = nB > 0 ? brands.reduce((a, b) => a + qualityMult(b.q) * rarityMult(b.rarity), 0) / nB : 0;
  const avgQ = nB > 0 ? brands.reduce((a, b) => a + b.q, 0) / nB : 0;

  // ───── 需求（份）─────
  const nO = nB > 0 ? outlets.length : 0;
  const needOut = nO * FOOD.outletUnits;
  // 進駐店：照昨天實際賣掉的份數吃工廠產能（食材成本已在店的結算裡算過，這裡只占產能）
  const stores = nB > 0 ? d.stores ?? [] : [];
  const storeD = stores.reduce((a, x) => a + (x.units ?? 0), 0);
  const shelfD = nB > 0 ? shelves * FOOD.shelfDemand * awMult * repM * priceM * (1 + 0.35 * yearend + 0.15 * holiday) * season : 0;
  const contracts = (d.contracts ??= []).filter((x) => x.end > c.day && FOOD.channels[x.chain]);
  if (contracts.length !== d.contracts!.length) d.contracts = contracts;
  // 品牌平均稀有度掉到合約門檻以下：通路暫停收貨（沒有需求也沒有違約金），回到門檻就恢復
  const avgRar = nB > 0 ? brands.reduce((a, b) => a + b.rarity, 0) / nB : 0;
  const live = contracts.filter((x) => avgRar >= FOOD.channels[x.chain]!.minRarity);
  const conD = nB > 0 ? live.reduce((a, x) => a + FOOD.channels[x.chain]!.units * season, 0) : 0;
  const hotelD = nB > 0 && (d.synRooms ?? 0) > 0 ? FOOD.hotelDemand * repM * priceM * season : 0;
  const cap = plants * FOOD.plantCap * FOOD.runMult[run]!;
  const produced = nB > 0 ? Math.min(cap, storeD + needOut + conD + shelfD + hotelD) : 0;
  const toStores = Math.min(produced, storeD);
  const toOutlets = Math.min(produced - toStores, needOut);
  const toCon = Math.min(produced - toStores - toOutlets, conD);
  const toShelf = Math.min(produced - toStores - toOutlets - toCon, shelfD);
  const toHotel = Math.min(produced - toStores - toOutlets - toCon - toShelf, hotelD);
  const conFill = conD > 0 ? toCon / conD : 1;
  const fill = needOut > 0 ? toOutlets / needOut : 1;

  // ───── 外食分店 ─────
  let outRevRaw = 0;
  let rentRaw = 0;
  const dil = Math.max(FOOD.diluteMin, 1 - FOOD.dilute * Math.max(0, outlets.length + stores.length - 1));
  const railBoost = 1 + ((Object.values(c.railStations ?? {}) as (number | undefined)[]).reduce<number>((a, b) => a + (b ?? 0), 0) > 0 ? FOOD.synRail : 0);
  for (const o of outlets) {
    const st = stationById(o.st);
    const tier = st?.tier ?? "m";
    rentRaw += FOOD.outletRent[tier];
    if (nB === 0) continue;
    const ramp = Math.min(1, 0.4 + 0.6 * ((c.day - o.day) / FOOD.rampDays));
    const flow = FOOD.tierFlow[tier] * (st ? FOOD.typeFlow[st.type] : 1);
    const fillM = 0.6 + 0.4 * fill;
    const traffic = flow * ramp * dil * awMult * repM * priceM * fillM * (1 + 0.1 * holiday + 0.06 * payday + 0.05 * travel) * railBoost;
    outRevRaw += FOOD.mealsPerDay * FOOD.ticket * qualityMult(avgQ) * p * traffic;
  }

  // ───── 營收與成本 ─────
  const unitPrice = FOOD.unitPrice * worth * p;
  const conAvg = conD > 0 ? live.reduce((a, x) => a + FOOD.channels[x.chain]!.units * FOOD.channels[x.chain]!.price, 0) / live.reduce((a, x) => a + FOOD.channels[x.chain]!.units, 0) : 0;
  const conRevRaw = toCon * FOOD.unitPrice * worth * conAvg;
  const conPenaltyRaw = (conD - toCon) * FOOD.unitPrice * FOOD.contractPenalty;
  const chanRevRaw = toShelf * unitPrice + toHotel * unitPrice * FOOD.hotelPrice + conRevRaw;
  const ing = ingIndex(c.day) * (d.ingSite ?? 1);
  const unitCost = FOOD.unitIng * ing * FOOD.runCost[run]!;
  const active: string[] = [];
  if (plants + shelves > 0) active.push("brand");
  if (outlets.length > 0) active.push("chain");
  const grossRaw = chanRevRaw * lineMult(v, "brand", active) + outRevRaw * lineMult(v, "chain", active);
  const grossS = vScale(grossRaw);
  const varRaw = (produced - toStores) * unitCost + outRevRaw * FOOD.outletVar;
  const supplyCost = (d.supplySaved ?? 0) * FOOD.supplyBear;
  d.supplySaved = 0;
  const lab = labOf(v);
  const anyAsset = plants + shelves + outlets.length + lab > 0;
  const fixed = anyAsset ? FOOD.fixedDay + plants * FOOD.plantDay + shelves * FOOD.shelfDay + lab * FOOD.labDay + vScale(rentRaw) + FOOD.qaDay[qa]! + FOOD.mktDay[mkt]! : 0;
  const cost = fixed + vScale(varRaw) + supplyCost + vScale(conPenaltyRaw) + multiLineFee(active, grossS);

  // ───── 狀態更新 ─────
  if (nB > 0 && produced > 0) {
    const unitsB = produced / nB;
    const loss = FOOD.rarityLossPerDay * (unitsB / FOOD.plantCap);
    for (const b of brands) {
      b.rarity = Math.max(FOOD.rarityFloor, b.rarity - loss * Math.max(0.4, 1 - FOOD.shelfCut * (b.imp?.shelf ?? 0)));
      b.made += unitsB;
    }
  }
  const sold = toShelf + toHotel + toOutlets + toCon + toStores;
  const mallShops = nB > 0 ? d.link ?? 0 : 0;
  const gain = (FOOD.awGain * sold) / FOOD.awUnits + FOOD.mktGain[mkt]! + FOOD.awMall * mallShops;
  d.aw = Math.max(0, Math.min(100, aw + gain * ((d.synAds ?? 0) > 0 ? FOOD.synAds : 1) - aw * FOOD.awDecay));
  const target = Math.max(0, Math.min(100, 55 + 35 * (fill - 0.8) + FOOD.qaRep[qa]! + (avgQ - 60) * 0.25 - (conFill < 0.9 ? FOOD.contractRepHit : 0)));
  d.rep = Math.max(0, Math.min(100, rep + Math.max(-FOOD.repStep, Math.min(FOOD.repStep, (nB > 0 ? target : 50) - rep))));
  d.produced = produced;
  d.toStores = toStores;
  d.storeFill = storeD > 0 ? toStores / storeD : 1;
  d.toOutlets = toOutlets;
  d.toShelf = toShelf;
  d.toContracts = toCon;
  d.contractFill = conFill;
  d.toHotel = toHotel;
  d.outletRev = vScale(outRevRaw);
  d.fill = fill;
  d.mallOn = nB > 0 && mallShops > 0;
  const hist = (d.hist ??= []);
  if (hist.length && hist[hist.length - 1]!.day === c.day) hist.pop();
  hist.push({ day: c.day, units: produced, rev: grossRaw });
  if (hist.length > 14) hist.splice(0, hist.length - 14);

  const r = Math.round;
  return {
    day: c.day,
    revenue: r(grossS),
    cost: r(cost),
    logs: [],
    m: {
      plants,
      shelves,
      outlets: outlets.length,
      brands: nB,
      produced: r(produced),
      toOutlets: r(toOutlets),
      toShelf: r(toShelf),
      fill,
      outletRev: r(vScale(outRevRaw)),
      aw: d.aw,
      rep: d.rep,
      rarity: nB > 0 ? brands.reduce((a, b) => a + b.rarity, 0) / nB : 0,
    },
  };
}
