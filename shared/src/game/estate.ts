// 不動產開發（階段 5 ②）：買地、蓋住宅大樓或商辦大樓、出租或持有；搬家旺季（3–4 月）住宅搶手，商辦怕盛夏與年末；
// 固定資產稅（持有就要繳）、新築的招租期與空置損失、地價指數的起伏。規格是純函式（給 spec.day 用）；買地、施工、拆除、賣地的動作在 server/src/sim/deep/estate.ts。
// 設計見 docs/venture-estate.md。
import { calendarDay } from "./calendar";
import { vScale } from "./economy";
import type { Renewal, UnitSale } from "./estateDeal";
import { GEO_PREFECTURES, PREF_IDS, type PrefId } from "./geo/prefectures";
import { RAIL_NODE_BY_ID, railNetOf } from "./railLines";
import { assetOf, lineMult, multiLineFee, priceOf, type GCtx, type GDay, type GState, type VentureSpec } from "./ventureKit";

export type EstateDistrict = "front" | "town" | "suburb";
export type EstateBuilding = "housing" | "office";

export const ESTATE = {
  /** 開辦費（宅建業登記、與開發區自治體的協議） */
  openCost: 100_000_000,
  minLevel: 7,
  /** 同時施工的案子上限 */
  maxQueue: 3,
  /** 地區：地價、住宅與商辦的租金倍率與入居率係數 */
  districts: {
    front: { name: "駅前", lotCost: vScale(16_000_000), rentHousing: 1.25, rentOffice: 1.3, occHousing: 0.97, occOffice: 1.0 },
    town: { name: "住宅街", lotCost: vScale(10_000_000), rentHousing: 1.0, rentOffice: 1.0, occHousing: 1.0, occOffice: 0.88 },
    suburb: { name: "郊外", lotCost: vScale(6_000_000), rentHousing: 0.8, rentOffice: 0.75, occHousing: 0.96, occOffice: 0.7 },
  } as Record<EstateDistrict, { name: string; lotCost: number; rentHousing: number; rentOffice: number; occHousing: number; occOffice: number }>,
  /** 建物：造價、工期（遊戲日）、戶數（商辦＝樓層）、每戶每日租金、基礎入居率 */
  buildings: {
    housing: { name: "住宅大樓", cost: vScale(25_000_000), days: 270, units: 40, unitRent: vScale(2_000), baseOcc: 0.9 },
    office: { name: "商辦大樓", cost: vScale(52_500_000), days: 450, units: 14, unitRent: vScale(7_200), baseOcc: 0.86 },
  } as Record<EstateBuilding, { name: string; cost: number; days: number; units: number; unitRent: number; baseOcc: number }>,
  /** 租金倍率的上限（超過客人直接嫌貴）；漲到 1 以上入居率快速下滑 */
  rentCap: 1.2,
  rentSlope: 0.85,
  /** 新築的招租期：完工後 leaseDays 天入居率從 leaseStart 爬到滿 */
  leaseDays: 120,
  leaseStart: 0.3,
  /** 入居率上限（總有一點空室） */
  occCap: 0.98,
  /** 固定資產稅（含都市計畫稅）占取得成本的年率，每日攤提 */
  taxYear: 0.012,
  /** 維修（占建物造價，每日） */
  maintDay: 0.0003,
  /** 管理公司（有任何地時的固定管理費，每日） */
  fixedCost: vScale(20_000),
  /** 折舊（占建物造價，每日；不動現金） */
  depreciation: 0.0004,
  /** 商場連動契約（住民優待）：每日協力費與對商場在地客的最大加成，依住宅棟數打折，合計最多 +3% */
  tieUpFee: [0, vScale(6_000), vScale(15_000)],
  tieUpBoost: [0, 0.01, 0.02],
  fxCap: 0.03,
  /** 賣地拿回：地價（取得成本）×這個比例×地價指數；拆除退造價的比例；中止施工退工程款的比例 */
  landSale: 0.9,
  demolishRefund: 0.2,
  cancelRefund: 0.5,
} as const;

export interface EstateLot {
  id: string;
  district: EstateDistrict;
  /** 所在都道府縣（地價與租金行情依縣；舊存檔沒有＝全國平均 ×1） */
  pref?: PrefId;
  /** 完工的建物 */
  building?: EstateBuilding;
  /** 完工日（遊戲日序）：招租期從這天算 */
  since?: number;
  /** 施工中 */
  build?: { kind: EstateBuilding; start: number; due: number; sale?: UnitSale };
  /** 完工後還沒賣完的成屋 */
  stock?: UnitSale;
  /** 規模（都更大樓、預售剩餘戶轉出租）；沒有＝1 棟 */
  scale?: number;
}
export interface EstateDeep {
  lots?: EstateLot[];
  /** 商場連動契約 0 無／1 標準／2 加強 */
  tieUp?: 0 | 1 | 2;
  renewal?: Renewal;
  /** 下一個地號 */
  seq?: number;
}
export const estateOf = (v: { deep?: Record<string, unknown> }): EstateDeep => (v.deep?.estate as EstateDeep | undefined) ?? {};
export const lotsOf = (v: { deep?: Record<string, unknown> }): EstateLot[] => estateOf(v).lots ?? [];
export const tieUpOf = (v: GState): 0 | 1 | 2 => estateOf(v).tieUp ?? 0;
/** 商場等級能持有幾塊地（等級 7 起 4 塊，之後每級 +2，最多 12 塊） */
export const lotsMax = (level: number): number => Math.min(12, Math.max(0, 2 * (level - 5)));

/** 各縣地價水準（×1＝基準；東京最貴、郊縣便宜）。租金 ∝ 地價^0.5、造價 ∝ 1+0.3(地價−1)，所以大城市不會一面倒地最賺 */
export const PREF_LAND: Record<PrefId, number> = {
  // 三大都市圈
  tokyo: 1.9, osaka: 1.5, kanagawa: 1.45, aichi: 1.3,
  // 首都圈・近畿・福岡
  saitama: 1.2, chiba: 1.2, kyoto: 1.2, hyogo: 1.2, fukuoka: 1.2,
  // 地方中樞
  miyagi: 1.0, hiroshima: 1.0, shizuoka: 1.0, hokkaido: 0.95,
  okinawa: 0.9, shiga: 0.9, nara: 0.9,
  ishikawa: 0.85, okayama: 0.85, kumamoto: 0.85,
  // 地方中堅
  ibaraki: 0.8, tochigi: 0.8, toyama: 0.8, gifu: 0.8, mie: 0.8, kagawa: 0.8, nagano: 0.8,
  gunma: 0.78, niigata: 0.78,
  fukushima: 0.72, yamanashi: 0.72, fukui: 0.72, oita: 0.72,
  ehime: 0.7, wakayama: 0.7, nagasaki: 0.7, saga: 0.7, kagoshima: 0.7,
  yamagata: 0.68, aomori: 0.68, yamaguchi: 0.68,
  miyazaki: 0.65, tokushima: 0.65,
  // 人口少、地價低
  akita: 0.6, iwate: 0.6, shimane: 0.6, tottori: 0.6, kochi: 0.6,
};
/** 日本以外地區的地價水準 */
const AREA_LAND: Record<string, number> = { karafuto: 0.35, taiwan: 1.1, nanyo: 0.3 };
export const prefLand = (pref?: PrefId | string): number => (pref ? (PREF_LAND[pref as PrefId] ?? AREA_LAND[pref] ?? 0.78) : 1);
/** 租金行情（地價的 0.5 次方）、造價係數 */
export const prefRent = (pref?: PrefId): number => Math.sqrt(prefLand(pref));
export const prefBuild = (pref?: PrefId): number => 1 + 0.3 * (prefLand(pref) - 1);
/** 大城市入居率略穩、鄉下略低 */
const prefOcc = (pref?: PrefId): number => Math.max(0.94, Math.min(1.03, 1 + 0.06 * (prefLand(pref) - 1)));
export const lotCostOf = (district: EstateDistrict, pref?: PrefId): number => Math.round(ESTATE.districts[district].lotCost * prefLand(pref));
export const buildCostOf = (kind: EstateBuilding, pref?: PrefId): number => Math.round(ESTATE.buildings[kind].cost * prefBuild(pref));
/** 縣的繁中名 */
export const prefName = (pref?: PrefId): string => (pref ? (GEO_PREFECTURES.find((p) => p.id === pref)?.zh ?? pref) : "全國");
export const isPref = (s: unknown): s is PrefId => typeof s === "string" && (PREF_IDS as readonly string[]).includes(s);

/** 私鐵連動：駅前地每座同縣車站租金 +2%（最多 +10%），住宅街 +1%（最多 +5%），郊外沒有 */
export const RAIL_TIE = { front: [0.02, 0.1], town: [0.01, 0.05], suburb: [0, 0] } as const;
export type RailStationsByPref = Partial<Record<PrefId, number>>;
const PREF_BY_ZH: Record<string, PrefId> = Object.fromEntries(GEO_PREFECTURES.map((p) => [p.zh, p.id]));
/** 這個集團的私鐵事業各縣有幾座營運中的車站（同一縣多條線累計） */
export function railStationsByPref(ventures: Record<string, GState | undefined> | undefined): RailStationsByPref {
  const out: RailStationsByPref = {};
  for (const [key, v] of Object.entries(ventures ?? {})) {
    if (!v || key.split("#")[0] !== "rail") continue;
    for (const id of railNetOf(v).stations) {
      const pref = PREF_BY_ZH[RAIL_NODE_BY_ID[id]?.pref ?? ""];
      if (pref) out[pref] = (out[pref] ?? 0) + 1;
    }
  }
  return out;
}
export function railBonus(lot: Pick<EstateLot, "district" | "pref">, by?: RailStationsByPref): number {
  if (!lot.pref || !by) return 0;
  const [per, cap] = RAIL_TIE[lot.district];
  return Math.min(cap, per * (by[lot.pref] ?? 0));
}

/**
 * 反向連動（不動產→私鐵）：同縣有車站的駅前／住宅街完工大樓，替沿線帶來新住民與上班族，私鐵通勤需求加成。
 * 每棟 駅前 +1.5%／住宅街 +1%，依「該縣車站數占全部車站」分配（大樓蓋在沒有車站的縣沒有效果），最多 +10%。
 * 只改需求、不轉錢；與正向連動（車站→租金，最多 +10%）互相加成但各自封頂，乘起來不超過約 +21%。
 */
export const ESTATE_RAIL = { front: 0.015, town: 0.01, cap: 0.1 } as const;
export function estateRailLift(lots: readonly Pick<EstateLot, "district" | "pref" | "building">[], by?: RailStationsByPref): number {
  if (!by) return 0;
  let total = 0;
  for (const n of Object.values(by)) total += n ?? 0;
  if (total <= 0) return 0;
  let lift = 0;
  for (const lot of lots) {
    if (!lot.building || !lot.pref || lot.district === "suburb") continue;
    const share = (by[lot.pref] ?? 0) / total;
    lift += (lot.district === "front" ? ESTATE_RAIL.front : ESTATE_RAIL.town) * share;
  }
  return Math.min(ESTATE_RAIL.cap, lift);
}
/** 這個集團所有不動產事業（可多開）對私鐵的通勤加成 */
/** 有加成效果的大樓棟數（駅前／住宅街完工、同縣有車站；畫面用） */
export function estateRailBuildingsOf(ventures: Record<string, GState | undefined> | undefined): number {
  const by = railStationsByPref(ventures);
  let n = 0;
  for (const [key, v] of Object.entries(ventures ?? {})) {
    if (!v || key.split("#")[0] !== "estate") continue;
    for (const l of lotsOf(v)) if (l.building && l.pref && l.district !== "suburb" && (by[l.pref] ?? 0) > 0) n++;
  }
  return n;
}
export function estateRailLiftOf(ventures: Record<string, GState | undefined> | undefined): number {
  const lots: EstateLot[] = [];
  for (const [key, v] of Object.entries(ventures ?? {})) if (v && key.split("#")[0] === "estate") lots.push(...lotsOf(v));
  return estateRailLift(lots, railStationsByPref(ventures));
}

/**
 * 不動產→飯店：同縣的駅前／住宅街完工大樓帶來出差客（只加商務客需求，沒有金流）。
 * 每棟 駅前 +1.5%／住宅街 +0.5%，每縣最多 +5%。郊區大樓不算。
 */
export const ESTATE_HOTEL = { front: 0.015, town: 0.005, cap: 0.05 } as const;
export function estateHotelByPref(ventures: Record<string, GState | undefined> | undefined): Partial<Record<string, { buildings: number; lift: number }>> {
  const out: Partial<Record<string, { buildings: number; lift: number }>> = {};
  for (const [key, v] of Object.entries(ventures ?? {})) {
    if (!v || key.split("#")[0] !== "estate") continue;
    for (const l of lotsOf(v)) {
      if (!l.building || !l.pref || l.district === "suburb") continue;
      const e = (out[l.pref] ??= { buildings: 0, lift: 0 });
      e.buildings += 1;
      e.lift = Math.min(ESTATE_HOTEL.cap, e.lift + ESTATE_HOTEL[l.district]);
    }
  }
  return out;
}

/** 持有地市值：土地（賣地可拿回的價錢）＋完工建物（造價扣折舊，最低 5 成）＋施工中（中止可退的工程款） */
export function lotMarketValue(lot: EstateLot, day: number): { land: number; building: number; basis: number } {
  const land = Math.round(lotCostOf(lot.district, lot.pref) * ESTATE.landSale * landIndex(day, lot.pref));
  let building = 0;
  let basis = lotCostOf(lot.district, lot.pref);
  if (lot.stock) {
    // 土地已隨賣掉的戶數移轉：只剩未售戶（打七折估）
    const left = ESTATE.buildings.housing.units - lot.stock.sold;
    const v = Math.round(left * lot.stock.unit * 0.7);
    return { land: 0, building: v, basis: v };
  }
  if (lot.building) {
    const bc = buildCostOf(lot.building, lot.pref) * (lot.scale ?? 1);
    building = Math.round(bc * Math.max(0.5, 1 - ESTATE.depreciation * Math.max(0, day - (lot.since ?? day))));
    basis += bc;
  } else if (lot.build) {
    const bc = buildCostOf(lot.build.kind, lot.pref);
    building = Math.round(bc * ESTATE.cancelRefund);
    basis += bc;
  }
  return { land, building, basis };
}
export function holdingsValue(lots: readonly EstateLot[], day: number): { land: number; building: number; total: number; basis: number; gain: number } {
  let land = 0;
  let building = 0;
  let basis = 0;
  for (const lot of lots) {
    const m = lotMarketValue(lot, day);
    land += m.land;
    building += m.building;
    basis += m.basis;
  }
  return { land, building, total: land + building, basis, gain: land + building - basis };
}

/** 地價指數（約 0.85–1.15）：長週期的景氣循環加上短週期的小波動；決定性，只看日期 */
export function landIndex(day: number, pref?: PrefId | string): number {
  const ph = pref ? (PREF_IDS.indexOf(pref as PrefId) * 37) % 280 : 0; // 各縣景氣錯開，分散持有比較穩
  return Math.round((1 + 0.1 * Math.sin((2 * Math.PI * (day + 30 + ph)) / 280) + 0.05 * Math.sin((2 * Math.PI * (day + ph)) / 83)) * 1000) / 1000;
}

/** 搬家旺季與租屋行情：3–4 月新生活最搶手，盛夏與年末年始看屋少 */
const HOUSING_SEASON: Record<number, number> = { 3: 1.07, 4: 1.07, 5: 1.0, 7: 0.97, 8: 0.96, 12: 0.97, 1: 0.97, 2: 0.98 };
/** 商辦：4 月新年度與 10 月下期開始有需求，盛夏與年末年始放假、縮編 */
const OFFICE_SEASON: Record<number, number> = { 4: 1.06, 10: 1.03, 1: 0.95, 8: 0.93, 12: 0.95 };
export const housingSeason = (day: number): number => HOUSING_SEASON[calendarDay(day).m] ?? 1;
export const officeSeason = (day: number): number => OFFICE_SEASON[calendarDay(day).m] ?? 1;

/** 租金倍率對入居率的影響：低一點略有幫助（總有上限），高過 1 快速下滑 */
export const rentEffect = (rent: number): number => (rent <= 1 ? 1 + 0.1 * (1 - rent) : Math.max(0.05, 1 - ESTATE.rentSlope * (rent - 1)));

/** 新築招租期的入居率係數（0.3 → 1） */
export const leaseRamp = (age: number): number => ESTATE.leaseStart + (1 - ESTATE.leaseStart) * Math.min(1, Math.max(0, age) / ESTATE.leaseDays);

/** 一棟完工建物當天的入居率（0–0.98） */
export function occupancyOf(lot: EstateLot, day: number, rent: number): number {
  if (!lot.building) return 0;
  const d = ESTATE.districts[lot.district];
  const b = ESTATE.buildings[lot.building];
  const season = lot.building === "housing" ? housingSeason(day) : officeSeason(day) * (1 + (landIndex(day, lot.pref) - 1) * 0.5);
  const occ = b.baseOcc * (lot.building === "housing" ? d.occHousing : d.occOffice) * season * rentEffect(Math.min(rent, ESTATE.rentCap)) * prefOcc(lot.pref) * leaseRamp(day - (lot.since ?? day));
  return Math.max(0, Math.min(ESTATE.occCap, occ));
}

/** 一棟建物客滿時的每日租金（含地區與租金倍率） */
export function potentialRent(lot: EstateLot, rent: number, rail?: RailStationsByPref): number {
  if (!lot.building) return 0;
  const d = ESTATE.districts[lot.district];
  const b = ESTATE.buildings[lot.building];
  return b.units * b.unitRent * (lot.building === "housing" ? d.rentHousing : d.rentOffice) * prefRent(lot.pref) * (1 + railBonus(lot, rail)) * Math.min(rent, ESTATE.rentCap) * (lot.scale ?? 1);
}

/** 一塊地每日的固定資產稅：取得成本（地價＋建物造價，施工中也算）× 年率 ÷ 360 */
export function lotTax(lot: EstateLot): number {
  const kind = lot.building ?? lot.build?.kind ?? (lot.stock ? "housing" : undefined);
  const basis = lotCostOf(lot.district, lot.pref) + (kind ? buildCostOf(kind, lot.pref) * (lot.scale ?? 1) : 0);
  return (basis * ESTATE.taxYear) / 360;
}

const r = (n: number): number => Math.round(n);

export function estateDay(v: GState, c: GCtx): GDay {
  const lots = lotsOf(v);
  const rent = Math.min(priceOf(v, "rent"), ESTATE.rentCap);
  let housing = 0;
  let office = 0;
  let potential = 0;
  let occHouse = 0;
  let occOff = 0;
  let nHouse = 0;
  let nOff = 0;
  let tax = 0;
  let maint = 0;
  let value = 0;
  let railExtra = 0;
  let landSum = 0;
  for (const lot of lots) {
    tax += lotTax(lot);
    landSum += landIndex(c.day, lot.pref);
    if (!lot.building) continue;
    const occ = occupancyOf(lot, c.day, rent);
    const pot = potentialRent(lot, rent, c.railStations);
    potential += pot;
    railExtra += pot - potentialRent(lot, rent);
    const bc = buildCostOf(lot.building, lot.pref);
    maint += bc * (lot.scale ?? 1) * ESTATE.maintDay;
    value += bc * (lot.scale ?? 1);
    if (lot.building === "housing") {
      housing += pot * occ;
      occHouse += occ;
      nHouse++;
    } else {
      office += pot * occ;
      occOff += occ;
      nOff++;
    }
  }
  const active = [nHouse > 0 ? "housing" : "", nOff > 0 ? "office" : ""].filter(Boolean);
  const gross = housing * lineMult(v, "housing", active) + office * lineMult(v, "office", active);
  const fee = nHouse > 0 ? ESTATE.tieUpFee[tieUpOf(v)]! : 0;
  const dep = value * ESTATE.depreciation;
  const cost = (lots.length > 0 ? ESTATE.fixedCost : 0) + tax + maint + fee + dep + multiLineFee(active, gross);
  const actual = housing + office;
  const mv = holdingsValue(lots, c.day);
  return {
    day: c.day,
    revenue: r(gross),
    cost: r(cost),
    noncash: r(dep),
    m: {
      occHouse: nHouse > 0 ? occHouse / nHouse : 0,
      occOffice: nOff > 0 ? occOff / nOff : 0,
      vacancy: r(Math.max(0, potential - actual)),
      tax: r(tax),
      idx: lots.length ? landSum / lots.length : landIndex(c.day),
      lots: lots.length,
      railBoost: r(railExtra),
      mv: r(mv.total),
      mvGain: r(mv.gain),
    },
  };
}

export const ESTATE_SPEC: VentureSpec = {
  kind: "estate",
  name: "不動產開發",
  icon: "🏙️",
  blurb: "買地、蓋住宅大樓或商辦大樓，出租收租或持有等地價。3–4 月搬家旺季住宅最搶手，商辦怕盛夏與年末；新築有招租期、空室是損失，持有就要繳固定資產稅。駅前租金高、郊外便宜；租金訂太高入居率會快速下滑。",
  cost: ESTATE.openCost,
  minLevel: ESTATE.minLevel,
  assets: [
    { id: "lots", name: "土地", icon: "🟫", unit: "塊", cost: 10_000_000, refund: 0.9, max: lotsMax, hint: `駅前 ¥${vScale(16)}M／住宅街 ¥${vScale(10)}M／郊外 ¥${vScale(6)}M（基準價，依縣調整：東京約 ×1.9、郊縣 ×0.6）；賣地依該縣地價指數，持有要繳稅` },
    { id: "housing", name: "住宅大樓", icon: "🏢", unit: "棟", cost: 25_000_000, refund: 0.6, max: lotsMax, hint: "工期 270 遊戲日；40 戶，春天最搶手" },
    { id: "offices", name: "商辦大樓", icon: "🏬", unit: "棟", cost: 52_500_000, refund: 0.6, max: lotsMax, hint: "工期 450 遊戲日；14 層，駅前需求最強、郊外很難租" },
  ],
  prices: [{ id: "rent", label: "賃料倍率", hint: `租金越高入居率越低，×${ESTATE.rentCap} 以上沒有增益；入居率到 98% 就滿了` }],
  lines: [
    { id: "housing", name: "住宅租賃" },
    { id: "office", name: "商辦租賃" },
  ],
  metrics: [
    { id: "occHouse", label: "住宅入居率", fmt: "pct" },
    { id: "occOffice", label: "商辦入居率", fmt: "pct" },
    { id: "vacancy", label: "空室損失（日）", fmt: "yen" },
    { id: "tax", label: "固定資產稅（日）", fmt: "yen" },
    { id: "idx", label: "地價指數（持有地平均）", fmt: "x2" },
    { id: "railBoost", label: "私鐵連動租金（日）", fmt: "yen" },
    { id: "mv", label: "持有地市值", fmt: "yen" },
    { id: "mvGain", label: "未實現損益", fmt: "yen" },
  ],
  eventPct: 6,
  events: [
    {
      id: "quake", icon: "🌐", title: "地震：要不要做耐震診斷與補強？", text: "震度 5 的搖晃讓住戶很不安，仲介說有人在問大樓的耐震等級。", defaultOption: "ignore",
      options: [
        { id: "reinforce", label: "請建築士診斷並補強", hint: "花 1 天成本，住戶放心", costDays: 1 },
        { id: "ignore", label: "發公告說明就好", hint: "不花錢，但 35% 機率住戶陸續退租、接下來 5 天營收 7 折", costDays: 0, risk: { p: 0.35, effect: "slump", value: 0.7, days: 5 } },
      ],
    },
    {
      id: "anchor", icon: "🚪", title: "大型租戶要退租", text: "占了兩層樓的公司說要縮編搬走。", defaultOption: "let_go",
      options: [
        { id: "discount", label: "給三個月租金優待留人", hint: "花 0.6 天成本，租戶留下", costDays: 0.6 },
        { id: "let_go", label: "讓他們走、重新招租", hint: "不花錢，但 60% 機率空室一陣子、接下來 5 天營收 85 折", costDays: 0, risk: { p: 0.6, effect: "slump", value: 0.85, days: 5 } },
      ],
    },
    {
      id: "redevelop", icon: "🏗️", title: "駅前再開發計畫公布", text: "市公所公布了站前整備案，周邊的地價與租金行情預期上漲。", defaultOption: "invest",
      options: [
        { id: "invest", label: "出錢參與街區美化", hint: "花 0.5 天成本，90% 機率接下來 4 天營收 +25%", costDays: 0.5, risk: { p: 0.9, effect: "boost", value: 1.25, days: 4 } },
        { id: "watch", label: "靜觀其變", hint: "不花錢，不變", costDays: 0 },
      ],
    },
    {
      id: "pipe", icon: "🔧", title: "老舊管線漏水", text: "住戶反映熱水忽冷忽熱，管理員發現立管老化。", defaultOption: "defer",
      options: [
        { id: "repair", label: "整批更換立管", hint: "花 0.4 天成本", costDays: 0.4 },
        { id: "defer", label: "先局部修補", hint: "不花錢，但 50% 機率再度漏水、接下來 3 天營收 9 折", costDays: 0, risk: { p: 0.5, effect: "slump", value: 0.9, days: 3 } },
      ],
    },
  ],
  activeLines: (v) => [lotsOf(v).some((l) => l.building === "housing") ? "housing" : "", lotsOf(v).some((l) => l.building === "office") ? "office" : ""].filter(Boolean),
  day: estateDay,
  fx: (v) => {
    const tier = tieUpOf(v);
    const nHouse = lotsOf(v).filter((l) => l.building === "housing").length;
    if (tier === 0 || nHouse === 0 || (v.last?.m.occHouse ?? 0) < 0.5) return {};
    return { localTraffic: 1 + Math.min(ESTATE.fxCap, ESTATE.tieUpBoost[tier]! * Math.min(1, nHouse / 2)) };
  },
  season: (day) => ({ 3: "搬家旺季：住宅最搶手", 4: "新年度：住宅與商辦都忙", 8: "盂蘭盆：商辦清淡", 10: "下半期開始：商辦回升", 12: "年末年始：看屋少", 1: "年始：看屋少", 6: "梅雨：看屋意願低" } as Record<number, string>)[calendarDay(day).m] ?? "平常月份",
  tips: [
    "新築大樓有招租期：完工後 120 天入居率才從 3 成爬到滿，空室就是損失；蓋太多一起完工，空置會吃掉利潤。",
    "地不蓋房也要繳固定資產稅；賣地依當時的地價指數，指數低時別急著賣。",
    "商辦怕盛夏與年末、郊外很難租；駅前租金高但地也貴。租金倍率 1.05–1.1 通常比 1.0 賺，再高入居率掉得更快。",
    "地價、租金與造價依縣不同：東京最貴、郊縣便宜，但大城市租金只跟著地價的平方根漲，不會一面倒最賺；各縣景氣週期錯開，分散持有比較穩。",
    "同集團的私鐵在同一縣設站，駅前地每座車站租金 +2%（最多 +10%），住宅街 +1%（最多 +5%）；地圖上可以看到。",
    "商場連動契約（住民優待）每天付協力費，換商場在地客 +1%／+2%（最多 +3%），要有住宅大樓且入居率過半才有效。",
  ],
};
