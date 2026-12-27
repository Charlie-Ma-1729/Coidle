// pharma（藥妝・醫療）的規則（階段 7.2a）：藥妝店四大品類的需求、備貨與庫存、診所許可與看診、流感與花粉訊號、口碑與會員點數。
// 純資料與純函式；每日結算 pharmaDay 會改 v.deep.pharma（庫存、訊號紀錄），由 server/src/sim/deep/pharma.ts 的 daily 呼叫。
// 金額一律 vScale；上限 registerSpec 會乘 capMult。設計見 docs/venture-pharma.md。
import { POINT_REDEEM_PER_DAY, memberShare, signupRate } from "../members";
import { calendarDay } from "../calendar";
import { vScale } from "../economy";
import { SITE_ZONES, type SiteZoneId } from "../site/zones";
import { lineMult, multiLineFee, priceOf, type GCtx, type GDay, type GState } from "../ventureKit";
import { RND, deviceFeeMult, rndAdvance, rndDay, type RndState } from "./pharmaRnd";

export type CatId = "cold" | "allergy" | "cosme" | "daily";
export const CAT_IDS: CatId[] = ["cold", "allergy", "cosme", "daily"];

export interface CatDef {
  name: string;
  icon: string;
  /** 一個「客單」的基準售價（未乘 vScale） */
  price: number;
  /** 進貨成本占售價的比例 */
  costRatio: number;
  /** 一間店每天的基準客單數（訊號中性時） */
  base: number;
  /** 一間店的貨架容量（客單數） */
  shelf: number;
  /** 每天的耗損率（過期、汙損） */
  spoil: number;
}

export const CATS: Record<CatId, CatDef> = {
  cold: { name: "感冒・解熱藥", icon: "🤧", price: 700, costRatio: 0.6, base: 40, shelf: 160, spoil: 0.012 },
  allergy: { name: "花粉症・過敏藥", icon: "🌼", price: 850, costRatio: 0.6, base: 18, shelf: 120, spoil: 0.012 },
  cosme: { name: "化粧品・美容", icon: "💄", price: 1500, costRatio: 0.55, base: 55, shelf: 200, spoil: 0.006 },
  daily: { name: "日用品・營養補給", icon: "🧴", price: 1100, costRatio: 0.76, base: 90, shelf: 360, spoil: 0.003 },
};

export type PharmaAssetId = "store" | "clinic" | "depot" | "lab";

export const PH = {
  /** 開辦費基準（登記時 ×scale×openMult）與最低商場等級 */
  openCost: 8_000_000,
  minLevel: 5,
  /** 資產單價基準（registerSpec 會 ×scale；server 這邊自己 vScale） */
  assetCost: { store: 6_000_000, clinic: 10_000_000, depot: 8_000_000, lab: 20_000_000 } as Record<PharmaAssetId, number>,
  /** 事業本體固定費、每間店（房租＋藥劑師與店員）、每間診所（房租＋護理師）、每座配送倉（每日） */
  fixedDay: vScale(14_000),
  storeDay: vScale(16_000),
  clinicDay: vScale(14_000),
  depotDay: vScale(8_000),
  /** 診所：每位醫師（含每間診所附的 1 位）的日薪、每位醫師一天最多看幾個病人、每位病人的診療報酬（診療報酬點數表，固定） */
  doctorDay: vScale(30_000),
  doctorCap: 36,
  visitFee: 2_400,
  /** 加聘醫師（額外的）：每間診所最多再加幾位 */
  extraDoctorMax: 1,
  /** 診所開設申報：規費（顧問與代辦）與審查天數 */
  licenseFee: vScale(400_000),
  licenseDays: 14,
  /** 每個病人帶來的處方（院外藥局）客單：感冒、花粉症（要有自己的藥妝店才收得到） */
  rxCold: 0.35,
  rxAllergy: 0.12,
  /** 多開店的商圈稀釋：第 n 間店的需求 ×(1 − 0.03×(n−1))，最低 0.6 */
  dilute: 0.03,
  diluteMin: 0.6,
  /** 備貨天數範圍（目標庫存＝備貨天數 × 近期日均需求） */
  coverMin: 0,
  coverMax: 10,
  coverDefault: 3,
  /** 配送倉：每座把貨架容量加 50%、耗損 −20%（最多算 2 座） */
  depotCap: 0.5,
  depotSpoil: 0.2,
  depotMaxEffect: 2,
  /** 配送倉的集中採購：每座進貨成本 −3%（最多算 2 座） */
  depotBuy: 0.03,
  /** 需求的移動平均（備貨目標的依據）的新資料權重 */
  emaAlpha: 0.15,
  /** 會員點數：每天占營收的費用、需求加成 */
  loyaltyFee: [0, 0.01, 0.022] as number[],
  loyaltyBoost: [0, 0.04, 0.06] as number[],
  /** 集團共用會員：會員占比滿檔時的需求加成、每間藥妝店每天的來客（組） */
  cardBoost: 0.15,
  cardVisitors: 400,
  /** 口碑（0–100）：每天往「滿足率」靠近的速度；需求倍率 ×(0.85＋0.3×口碑/100) */
  repStep: 2,
  /** 商場連動：商場裡的藥妝／診所／美容類店數，每間讓客流 +2.5%，最多 +12% */
  linkPer: 0.025,
  linkCap: 0.12,
  /** 價格需求彈性：標價高於 ×1 後，每高 0.1 需求掉 13%；低於 1 則每低 0.1 多 6% */
  priceDown: 1.3,
  priceUp: 0.6,
  /** 週末與假日的客流 */
  offDay: 1.1,
} as const;

/** 商場裡算作「健康・美容連動」的店種 */
export const LINK_CATEGORIES = ["cosmetics", "dental", "clinic", "nail", "salon", "drugstore", "spa"];

export interface PharmaSig {
  day: number;
  flu: number;
  pollen: number;
}

export interface PharmaDeep {
  /** 各品類庫存（客單）、備貨天數、需求的移動平均 */
  stock?: Partial<Record<CatId, number>>;
  cover?: Partial<Record<CatId, number>>;
  avg?: Partial<Record<CatId, number>>;
  /** 額外聘的醫師數（全事業合計） */
  doctors?: number;
  /** 診所開設許可：沒申請＝none；審查中＝pending（due 是核發日）；通過＝ok */
  lic?: { state: "none" | "pending" | "ok"; due?: number };
  /** 會員點數方案 0／1／2 */
  loyalty?: 0 | 1 | 2;
  /** 併入集團會員後：藥妝自己發的卡、未兌換點數（真實金額）、昨天發出／兌換、友店帶來的人數與回饋率（server 每日寫入） */
  cardMembers?: number;
  cardPoints?: number;
  cardIssued?: number;
  cardRedeemed?: number;
  card?: { rate: number; mall: number };
  /** 口碑 0–100 */
  rep?: number;
  /** 所在氣候區（server 每日更新；沒有位置＝沒有，當全國均值） */
  zone?: SiteZoneId;
  /** 商場裡的藥妝／診所／美容類店數（server 每日更新） */
  link?: number;
  /** 最近 14 天「已發生」的訊號（最新在最後）。畫面只讀這個，看不到今天以後 */
  sig?: PharmaSig[];
  /** 昨天各品類的賣出、缺貨損失（客單）與耗損 */
  sold?: Partial<Record<CatId, number>>;
  lost?: Partial<Record<CatId, number>>;
  spoilt?: number;
  /** 昨天的病人數與被擋掉的病人數 */
  patients?: number;
  turnedAway?: number;
  /** 7.2b：研發管線與上市產品、品管等級、自家供貨方案（0／1／2）、本日供貨折扣累計（真實金額，每日結算後清零）、商場診所／牙科店數 */
  rnd?: RndState;
  qc?: 0 | 1 | 2;
  supply?: 0 | 1 | 2;
  supplySaved?: number;
  clinical?: number;
  /** 昨日生效中的集團協同（畫面讀） */
  syn?: { cold: boolean; ins: boolean };
  /** 這 30 天的立項候選（題目 id）與所屬的視窗編號（伺服器依世界種子產生；畫面讀它） */
  offers?: string[];
  offerWin?: number;
}

export const pharmaOf = (v: GState): PharmaDeep => {
  v.deep ??= {};
  return (v.deep.pharma ??= {}) as PharmaDeep;
};
export const storesOf = (v: GState): number => v.assets.store ?? 0;
export const clinicsOf = (v: GState): number => v.assets.clinic ?? 0;
export const depotsOf = (v: GState): number => v.assets.depot ?? 0;
export const coverOf = (d: PharmaDeep, id: CatId): number => Math.min(PH.coverMax, Math.max(PH.coverMin, d.cover?.[id] ?? PH.coverDefault));
export const licenseOk = (d: PharmaDeep): boolean => d.lic?.state === "ok";
export const labsOf = (v: GState): number => v.assets.lab ?? 0;
export const doctorsTotal = (v: GState): number => clinicsOf(v) + Math.min(clinicsOf(v) * PH.extraDoctorMax, pharmaOf(v).doctors ?? 0);

// ───────── 訊號：流感與花粉（決定性；只有「已發生」的會被玩家看到） ─────────
function h32(a: number, b: number): number {
  let h = (a ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (b >>> 0), 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}
const ZSALT: Record<string, number> = { hk: 11, th: 23, kt: 37, hs: 41, tk: 53, ks: 67, cs: 71, ky: 83 };
const saltOf = (zone?: string): number => (zone ? ZSALT[zone] ?? 5 : 5);

/** 一年各月的流感基準（冬天高） */
const FLU_BASE = [1.35, 1.45, 1.15, 0.85, 0.7, 0.6, 0.7, 0.6, 0.7, 0.85, 1.1, 1.35];
const FLU_MEAN = 1.2;

/**
 * 流感（感冒）流行指數：月份基準＋每區各自發生的流行波（每週有 24% 機率開一波，持續 2–4 週）。
 * 同一天同一區結果固定；各區的波不同步（北海道的波不等於九州的）。
 */
export function fluIndex(day: number, zone?: string): number {
  const m = calendarDay(day).m;
  const base = FLU_BASE[m - 1]!;
  const salt = saltOf(zone);
  const w0 = Math.floor(day / 7);
  let wave = 0;
  for (let k = 0; k < 5; k++) {
    const w = w0 - k;
    const h = h32(salt * 7919 + 1, w);
    if (h % 100 >= 24) continue;
    const start = w * 7 + ((h >>> 8) % 7);
    const len = 14 + ((h >>> 12) % 15);
    const amp = 0.5 + (((h >>> 16) % 100) / 100) * 1.1;
    const t = (day - start) / len;
    if (t < 0 || t > 1) continue;
    wave += amp * Math.sin(Math.PI * t);
  }
  return Math.round(Math.min(3, base + wave * (0.6 + 0.3 * base)) * 100) / 100;
}

/** 各區花粉高峰（一年中的第幾天）與寬度、強度；北海道是樺（偏弱） */
const POLLEN: Record<string, { peak: number; width: number; amp: number }> = {
  ky: { peak: 62, width: 24, amp: 1 },
  cs: { peak: 76, width: 24, amp: 1 },
  ks: { peak: 80, width: 24, amp: 1.05 },
  tk: { peak: 82, width: 24, amp: 1.05 },
  kt: { peak: 86, width: 26, amp: 1.1 },
  hs: { peak: 100, width: 26, amp: 0.9 },
  th: { peak: 110, width: 26, amp: 0.8 },
  hk: { peak: 150, width: 22, amp: 0.45 },
};
const MONTH_START = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
const dayOfYear = (m: number, d: number): number => MONTH_START[m - 1]! + d;

/** 花粉指數（0–約 1.5）：高峰期＋年度強弱（每區每年不同）＋當天天氣（晴乾飛散多、下雨少）；沒有區域＝全國平均形狀 */
export function pollenIndex(day: number, zone?: string, wx?: "clear" | "cloudy" | "rain" | "storm"): number {
  const cd = calendarDay(day);
  const p = POLLEN[zone ?? ""] ?? { peak: 86, width: 30, amp: 0.8 };
  const x = (dayOfYear(cd.m, cd.d) - p.peak) / p.width;
  const year = 0.65 + (h32(saltOf(zone) * 131, cd.y) / 4294967296) * 0.85;
  const weather = wx === "rain" ? 0.4 : wx === "storm" ? 0.55 : wx === "clear" ? 1.2 : 1;
  return Math.round(p.amp * year * Math.exp(-x * x) * weather * 100) / 100;
}

/** 這個氣候區的名字（畫面用） */
export const zoneName = (z?: SiteZoneId): string => (z ? SITE_ZONES[z].name : "全國");

// ───────── 需求 ─────────
/** 價格對需求的影響（只看標價倍率；每 0.1 的斜率見 PH） */
export function priceEff(p: number): number {
  return p >= 1 ? Math.max(0, 1 - PH.priceDown * (p - 1)) : 1 + PH.priceUp * (1 - p);
}
export const diluteOf = (stores: number): number => Math.max(PH.diluteMin, 1 - PH.dilute * Math.max(0, stores - 1));
export const repMult = (rep: number): number => 0.85 + 0.3 * (Math.min(100, Math.max(0, rep)) / 100);
export const linkMult = (n: number): number => 1 + Math.min(PH.linkCap, PH.linkPer * Math.max(0, n));
export const capOf = (v: GState, id: CatId): number => Math.round(storesOf(v) * CATS[id].shelf * (1 + PH.depotCap * Math.min(PH.depotMaxEffect, depotsOf(v))));
export const spoilOf = (v: GState, id: CatId): number => CATS[id].spoil * (1 - PH.depotSpoil * Math.min(PH.depotMaxEffect, depotsOf(v)) * 0.5);
/** 集團內協同（沒有金流）：物流有冷藏倉庫→藥品（感冒、花粉症）耗損 −30%；金融業有開保險公司→診所病人 +4% */
export const PHARMA_SYN = { coldSpoil: 0.3, medInsPatients: 0.04 } as const;

/** 品類的訊號倍率（flu/pollen 是「今天實際發生」的值） */
export function catSignal(id: CatId, sig: { flu: number; pollen: number; day: number }): number {
  const cd = calendarDay(sig.day);
  const off = cd.offDay ? PH.offDay : 1;
  const payday = cd.d >= 25 || cd.d <= 3 ? 1.06 : 1;
  switch (id) {
    case "cold":
      return (0.3 + 0.7 * (sig.flu / FLU_MEAN)) * off;
    case "allergy":
      return (0.12 + 0.88 * sig.pollen) * off;
    case "cosme":
      return (cd.demand.cosmetics ?? 1) * (cd.m >= 6 && cd.m <= 8 ? 1.1 : 1) * off * payday;
    case "daily":
      return (cd.demand.drugstore ?? 1) * off * payday;
  }
}

/** 診所的病人需求（每間診所每天）：基礎＋流感＋花粉 */
export const clinicDemand = (flu: number, pollen: number): number => 20 + 22 * (flu / FLU_MEAN) + 10 * pollen;

export interface PharmaCtx {
  /** 今天的天氣 */
  weather?: GCtx["weather"];
}

export interface PharmaDayOut extends GDay {
  /** 研發與召回的日誌（伺服器寫進商場日誌） */
  logs: string[];
  /** 今天各品類的需求（客單），給備貨移動平均用 */
  demand: Record<CatId, number>;
}

/** 起始庫存與備貨：開辦時給每間店三天份（以中性需求算） */
export function initPharma(v: GState): void {
  const d = pharmaOf(v);
  d.stock ??= {};
  d.avg ??= {};
  d.cover ??= { cold: 3, allergy: 3, cosme: 3, daily: 3 };
  d.lic ??= { state: "none" };
  d.loyalty ??= 0;
  d.rep ??= 50;
  d.doctors ??= 0;
  d.sig ??= [];
}

/** 把今天「已發生」的訊號記進紀錄（保留最近 14 天） */
export function recordSignal(d: PharmaDeep, s: PharmaSig): void {
  const list = (d.sig ??= []);
  if (list.length && list[list.length - 1]!.day === s.day) list.pop();
  list.push(s);
  if (list.length > 14) list.splice(0, list.length - 14);
}

/**
 * 每日結算。順序：訊號 → 診所看診 → 各品類需求（含處方）→ 賣出／缺貨 → 耗損 → 補貨（成本記今天）→ 口碑。
 * 全部是決定性的；沒有店也能跑（營收 0、只有固定費）。
 */
export function pharmaDay(v: GState, c: GCtx): PharmaDayOut {
  const d = pharmaOf(v);
  if (!d.stock) initPharma(v);
  const stores = storesOf(v);
  const clinics = clinicsOf(v);
  const depots = depotsOf(v);
  const zone = d.zone;
  const wxKind = c.weather?.kind;
  const flu = fluIndex(c.day, zone);
  const pollen = pollenIndex(c.day, zone, wxKind);
  recordSignal(d, { day: c.day, flu, pollen });
  const sig = { flu, pollen, day: c.day };

  const p = priceOf(v, "retail");
  const eff = priceEff(p);
  // 併入集團會員時，不再辦自己的點數方案
  const card = d.card;
  const loy = card ? 0 : (d.loyalty ?? 0);
  const share = card ? memberShare((d.cardMembers ?? 0) + card.mall) : 0;
  const demandBase = diluteOf(stores) * eff * repMult(d.rep ?? 50) * linkMult(d.link ?? 0) * (1 + PH.loyaltyBoost[loy]!) * (1 + PH.cardBoost * share);

  // 診所：病人需求與接診（醫師不夠就擋掉，口碑扣分）
  const docs = doctorsTotal(v);
  const patientDemand = clinics > 0 && licenseOk(d) ? clinics * clinicDemand(flu, pollen) * repMult(d.rep ?? 50) * linkMult(d.link ?? 0) * (c.medIns ? 1 + PHARMA_SYN.medInsPatients : 1) : 0;
  const patients = Math.min(patientDemand, docs * PH.doctorCap);
  const turned = Math.max(0, patientDemand - patients);

  const active: string[] = [];
  if (stores > 0) active.push("drug");
  if (clinics > 0 && licenseOk(d)) active.push("clinic");
  if ((d.rnd?.products.length ?? 0) > 0 || (d.rnd?.projects.length ?? 0) > 0) active.push("rnd");

  const demand = { cold: 0, allergy: 0, cosme: 0, daily: 0 } as Record<CatId, number>;
  const sold: Partial<Record<CatId, number>> = {};
  const lost: Partial<Record<CatId, number>> = {};
  let rev = 0;
  let buy = 0;
  let spoilCost = 0;
  let servedTot = 0;
  let demandTot = 0;
  const stock = (d.stock ??= {});
  const avg = (d.avg ??= {});
  for (const id of CAT_IDS) {
    const cat = CATS[id];
    let dem = stores * cat.base * catSignal(id, sig) * demandBase;
    if (id === "cold") dem += patients * PH.rxCold * (stores > 0 ? 1 : 0);
    if (id === "allergy") dem += patients * PH.rxAllergy * (stores > 0 ? 1 : 0);
    demand[id] = dem;
    const have = stock[id] ?? Math.min(capOf(v, id), Math.round(coverOf(d, id) * stores * cat.base)); // 新開的店第一批貨已到
    const sell = Math.min(dem, have);
    sold[id] = sell;
    lost[id] = dem - sell;
    servedTot += sell;
    demandTot += dem;
    rev += sell * cat.price * p;
    // 耗損與補貨（隔夜到貨）：目標＝備貨天數 × 需求的移動平均，不超過貨架容量
    const prior = (avg[id] ?? 0) > 0 ? avg[id]! : stores * cat.base;
    avg[id] = stores === 0 ? 0 : prior * (1 - PH.emaAlpha) + dem * PH.emaAlpha;
    const cold = c.coldChain && (id === "cold" || id === "allergy");
    const left = (have - sell) * (1 - spoilOf(v, id) * (cold ? 1 - PHARMA_SYN.coldSpoil : 1));
    spoilCost += (have - sell - left) * cat.price * cat.costRatio;
    const target = Math.min(capOf(v, id), Math.round(coverOf(d, id) * (avg[id] ?? 0)));
    const order = Math.max(0, target - left);
    stock[id] = left + order;
    buy += order * cat.price * cat.costRatio * (1 - PH.depotBuy * Math.min(PH.depotMaxEffect, depots));
  }
  // 7.2b：研發推進（階段到期抽成敗）、上市產品營收與召回
  const rnd = d.rnd;
  const rndLogs = rnd ? rndAdvance(rnd, c.day) : [];
  const rd = rnd ? rndDay(rnd, c.day, flu, pollen, repMult(d.rep ?? 50), d.qc ?? 0) : null;
  if (rd) rndLogs.push(...rd.logs);
  const clinicRev = patients * PH.visitFee * deviceFeeMult(rnd);
  const drugGross = rev;
  const rndRev = rd?.rev ?? 0;
  const grossAll = drugGross * lineMult(v, "drug", active) + clinicRev * lineMult(v, "clinic", active) + rndRev * lineMult(v, "rnd", active);
  const grossS = vScale(grossAll);
  // 共用會員：消費給點、每天兌換一部分（點數是負債，兌換才花錢）；停用後剩下的點數照樣讓客人換完
  const issued = card ? grossS * share * (card.rate / 100) : 0;
  const owed = (d.cardPoints ?? 0) + issued;
  const redeemed = Math.min(owed, owed * POINT_REDEEM_PER_DAY);
  if (card || owed > 0) {
    d.cardPoints = owed - redeemed;
    d.cardIssued = Math.round(issued);
    d.cardRedeemed = Math.round(redeemed);
    const signed = card ? stores * PH.cardVisitors * signupRate(card.rate) * (1 - share) : 0;
    d.cardMembers = Math.max(0, Math.round((d.cardMembers ?? 0) * (card && stores > 0 ? 1 : 0.997) + signed));
  }
  const loyaltyFee = grossS * PH.loyaltyFee[loy]! + redeemed;
  const labs = labsOf(v);
  const fixed = stores + clinics + depots + labs > 0 ? PH.fixedDay : 0;
  const supplyCost = (d.supplySaved ?? 0) * RND.supplyBear;
  d.supplySaved = 0;
  const rndCost = labs * RND.labDay + RND.qcDay[d.qc ?? 0]! + vScale((rd?.cogs ?? 0) + (rd?.recallCost ?? 0)) + supplyCost;
  const cost =
    fixed + stores * PH.storeDay + clinics * PH.clinicDay + depots * PH.depotDay + docs * PH.doctorDay * (licenseOk(d) ? 1 : 0) + vScale(buy) + rndCost + loyaltyFee + multiLineFee(active, grossS);

  // 口碑：往「滿足率」靠近（病人被擋、缺貨都會拉低）
  const fillRate = demandTot + patientDemand > 0 ? (servedTot + patients) / (demandTot + patientDemand) : 1;
  const target = Math.max(0, Math.min(100, (fillRate - 0.6) * 250));
  const rep = d.rep ?? 50;
  d.rep = Math.max(0, rep + Math.max(-PH.repStep, Math.min(PH.repStep, target - rep)) - (rd?.repHit ?? 0));
  d.sold = sold;
  d.syn = { cold: !!c.coldChain, ins: !!c.medIns };
  d.lost = lost;
  d.spoilt = Math.round(vScale(spoilCost));
  d.patients = patients;
  d.turnedAway = turned;

  const r = Math.round;
  return {
    day: c.day,
    revenue: r(grossS),
    cost: r(cost),
    demand,
    logs: rndLogs,
    m: {
      stores,
      clinics,
      flu,
      pollen,
      fill: fillRate,
      patients,
      turned,
      rep: d.rep,
      lostYen: r(vScale(CAT_IDS.reduce((s, id) => s + (lost[id] ?? 0) * CATS[id].price * p, 0))),
      spoil: d.spoilt,
      rndRev: r(vScale(rndRev)),
      products: rnd?.products.length ?? 0,
      pipes: rnd?.projects.length ?? 0,
      stockYen: r(vScale(CAT_IDS.reduce((s, id) => s + (stock[id] ?? 0) * CATS[id].price * CATS[id].costRatio, 0))),
    },
  };
}
