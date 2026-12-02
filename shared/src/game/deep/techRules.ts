// tech（科技・電商支付）的規則（階段 7.3a）：電商（會員、訂單、出貨、店內取貨）與自家支付（加盟店、手續費、被盜刷）、點數（還元＝負債）、資安。
// 純資料與純函式；每日結算 techDay 會改 v.deep.tech（會員、加盟店、點數餘額、口碑），由 server/src/sim/deep/tech.ts 的 daily 呼叫。
// 7.3b（通信／大數據客流分析）與 7.3c（採購折扣）在同一個 `tech` kind 上長新資產與新欄位，這裡不預先佔用。
// 金額一律 vScale；上限 registerSpec 會乘 capMult。設計見 docs/venture-tech.md。
import { calendarDay } from "../calendar";
import { vScale } from "../economy";
import { lineMult, multiLineFee, priceOf, type GCtx, type GDay, type GState } from "../ventureKit";

export type TechAssetId = "fc" | "locker" | "hub";

export const TECH = {
  /** 開辦費基準（登記時 ×scale×openMult）與最低商場等級 */
  openCost: 8_000_000,
  minLevel: 5,
  /** 資產單價基準（registerSpec 會 ×scale；server 這邊用 spec 上已放大的值） */
  assetCost: { fc: 10_000_000, locker: 3_000_000, hub: 6_000_000 } as Record<TechAssetId, number>,
  /** 事業本體固定費、每座物流中心、每座取貨櫃站、每座支付營運中心（每日） */
  fixedDay: vScale(30_000),
  fcDay: vScale(25_000),
  lockerDay: vScale(3_000),
  hubDay: vScale(12_000),
  /** 電商：每座物流中心一天能出的單數；平均客單；平台抽成（含自營毛利）；一般配送每單成本、店內取貨每單成本 */
  fcCap: 500,
  aov: 3_000,
  take: 0.2,
  shipCost: 220,
  pickCost: 120,
  /** 每座取貨櫃站一天能取的單數（商場沒有店＝只剩一半）、取貨最多占訂單的比例 */
  lockerCap: 150,
  pickShare: 0.55,
  /** 會員：每位會員每天下單機率、起始會員、新會員（基底＋每座物流中心＋商場每間店）、每天流失率；會員上限＝物流中心數 × userPerFc */
  orderRate: 0.03,
  usersStart: 2_000,
  newBase: 30,
  newFc: 55,
  newLink: 4,
  churn: 0.006,
  userPerFc: 20_000,
  /** 配送費方案：訂單倍率、每單補貼（0＝客人自付、1＝滿額免運、2＝全面免運） */
  shipOrder: [0.9, 1, 1.1] as number[],
  shipSub: [0, 54, 170] as number[],
  /** 促銷方案：新會員倍率、訂單倍率、每單折價券成本 */
  promoNew: [1, 1.5, 2.1] as number[],
  promoOrder: [1, 1.04, 1.08] as number[],
  promoCost: [0, 40, 130] as number[],
  /** 點數還元率（占電商成交額；支付額只算四分之一）、訂單加成、失效率（沒兌換就當收益）、每天兌換掉的比例、流失率下降 */
  pointRate: [0, 0.006, 0.014, 0.028] as number[],
  pointBoost: [0, 0.06, 0.11, 0.15] as number[],
  breakage: 0.2,
  redeem: 0.04,
  pointChurn: 0.1,
  payPointShare: 0.25,
  /** 支付：每間加盟店一天的支付額、手續費率、付給外部網路的處理費率、被盜刷損失率；每座營運中心最多支撐幾間外部加盟店 */
  payVol: 45_000,
  payTake: 0.03,
  payIc: 0.018,
  fraud: 0.003,
  hubMerchants: 150,
  /** 開拓團隊強度 0–2：每座營運中心每天新增加盟店、每天費用；加盟店每天流失率 */
  pushAdd: [0, 1.2, 3] as number[],
  pushDay: [0, vScale(14_000), vScale(40_000)] as number[],
  merchantChurn: 0.004,
  /** 資安等級 0–2：每天費用、被盜刷倍率 */
  secDay: [0, vScale(15_000), vScale(48_000)] as number[],
  secFraud: [1, 0.6, 0.35] as number[],
  /** 會員多了對支付額的加成（網路效應，最多 +25%）以 userRef 為滿 */
  netBoost: 0.25,
  userRef: 40_000,
  /** 口碑（0–100）：每天往「準時率」靠近的速度；需求倍率 ×(0.85＋0.3×口碑/100) */
  repStep: 2,
  /** 商場連動：每座取貨櫃站讓站前客流 +0.4%（最多 +1.2%，merge 後再夾 +4%）；商場每有一間店，電商新會員 +4／天、支付多一間免費加盟店 */
  lockerTraffic: 0.004,
  lockerTrafficCap: 0.012,
  /** 價格需求彈性（網購比實體敏感）：高於 ×1 每高 0.1 訂單掉 18%；低於 1 每低 0.1 多 5% */
  priceDown: 1.8,
  priceUp: 0.5,
  /** 週末與假日 */
  offDay: 1.1,
} as const;

/** 電商的月份旺季（雙 11、黑色星期五、年末商戰在 11–12 月） */
const EC_SEASON = [1.0, 0.95, 0.95, 0.95, 1.0, 1.05, 1.0, 0.95, 0.95, 1.0, 1.25, 1.35];
export const ecSeason = (day: number): number => {
  const cd = calendarDay(day);
  const payday = cd.d >= 25 || cd.d <= 3 ? 1.06 : 1;
  return EC_SEASON[cd.m - 1]! * (cd.offDay ? TECH.offDay : 1) * payday;
};
/** 支付額的季節：和電商同方向但平緩（年末送禮、新年） */
export const paySeason = (day: number): number => 1 + (ecSeason(day) - 1) * 0.5;

export interface TechDeep {
  /** 電商會員（人）、支付的外部加盟店（間，連續值）、點數餘額（真實円，未兌換的負債） */
  users?: number;
  ext?: number;
  ptsLiab?: number;
  /** 方案：點數 0–3、配送費 0–2、促銷 0–2、資安 0–2、開拓團隊 0–2 */
  points?: 0 | 1 | 2 | 3;
  ship?: 0 | 1 | 2;
  promo?: 0 | 1 | 2;
  sec?: 0 | 1 | 2;
  push?: 0 | 1 | 2;
  /** 口碑 0–100 */
  rep?: number;
  /** 商場裡的店數（server 每日更新） */
  link?: number;
  /** 昨天的訂單、需求（含沒出得去的）、取貨單、支付額（真實円）、被盜刷損失（真實円） */
  orders?: number;
  demand?: number;
  pickups?: number;
  payVolume?: number;
  fraudLoss?: number;
  /** 最近 14 天的出貨單數與支付額（最舊在前；畫面走勢用） */
  hist?: { day: number; orders: number; pay: number }[];
  /** 預留給階段 8.1：集團點數互通（目前不啟用） */
  interop?: 0 | 1;
}

export const techOf = (v: GState): TechDeep => {
  v.deep ??= {};
  return (v.deep.tech ??= {}) as TechDeep;
};
export const fcOf = (v: GState): number => v.assets.fc ?? 0;
export const lockersOf = (v: GState): number => v.assets.locker ?? 0;
export const hubsOf = (v: GState): number => v.assets.hub ?? 0;

export const techRepMult = (rep: number): number => 0.85 + 0.3 * (Math.min(100, Math.max(0, rep)) / 100);
export const userCapOf = (fc: number): number => fc * TECH.userPerFc;
export const hubCapOf = (hubs: number): number => hubs * TECH.hubMerchants;
/** 網購的價格敏感度 */
export function techPriceEff(p: number): number {
  return p >= 1 ? Math.max(0, 1 - TECH.priceDown * (p - 1)) : 1 + TECH.priceUp * (1 - p);
}
/** 取貨櫃站對站前客流的影響（給 fx 用） */
export const lockerTrafficOf = (lockers: number): number => Math.min(TECH.lockerTrafficCap, TECH.lockerTraffic * Math.max(0, lockers));

export function initTech(v: GState): void {
  const d = techOf(v);
  d.users ??= TECH.usersStart;
  d.ext ??= 0;
  d.ptsLiab ??= 0;
  d.points ??= 0;
  d.ship ??= 1;
  d.promo ??= 0;
  d.sec ??= 0;
  d.push ??= 0;
  d.rep ??= 50;
  d.hist ??= [];
}

export interface TechDayOut extends GDay {
  logs: string[];
}

/**
 * 每日結算。順序：會員 → 電商訂單（受物流中心出貨量限制）→ 取貨與配送成本 → 支付額與手續費／處理費／被盜刷 → 點數負債 → 加盟店與會員的增減 → 口碑。
 * 決定性；沒有任何資產時只有（零）固定費。
 */
export function techDay(v: GState, c: GCtx): TechDayOut {
  const d = techOf(v);
  if (d.users === undefined) initTech(v);
  const fc = fcOf(v);
  const lockers = lockersOf(v);
  const hubs = hubsOf(v);
  const link = d.link ?? 0;
  const users = d.users ?? 0;
  const ptsLvl = d.points ?? 0;
  const ship = d.ship ?? 1;
  const promo = d.promo ?? 0;
  const sec = d.sec ?? 0;
  const push = d.push ?? 0;
  const rep = d.rep ?? 50;
  const season = ecSeason(c.day);

  // ───── 電商 ─────
  const p = priceOf(v, "ec");
  const demandRaw = fc > 0 ? users * TECH.orderRate * season * techPriceEff(p) * TECH.shipOrder[ship]! * (1 + TECH.pointBoost[ptsLvl]!) * TECH.promoOrder[promo]! * techRepMult(rep) : 0;
  const cap = fc * TECH.fcCap;
  const orders = Math.min(demandRaw, cap);
  const lateShare = demandRaw > 0 ? (demandRaw - orders) / demandRaw : 0;
  const lockerCap = lockers * TECH.lockerCap * (link > 0 ? 1 : 0.5);
  const pickups = Math.min(orders * TECH.pickShare, lockerCap);
  const deliveries = orders - pickups;
  const gmv = orders * TECH.aov * p;
  const ecRev = gmv * TECH.take;
  const ecVar = deliveries * TECH.shipCost + pickups * TECH.pickCost + deliveries * TECH.shipSub[ship]! + orders * TECH.promoCost[promo]!;
  const ecPoints = gmv * TECH.pointRate[ptsLvl]!;

  // ───── 支付 ─────
  const ext = hubs > 0 ? Math.min(hubCapOf(hubs), d.ext ?? 0) : 0;
  const merchants = hubs > 0 ? ext + link : 0;
  const net = 1 + TECH.netBoost * Math.min(1, users / TECH.userRef);
  const payVol = merchants * TECH.payVol * paySeason(c.day) * net;
  const payRev = payVol * TECH.payTake;
  const fraudLoss = payVol * TECH.fraud * TECH.secFraud[sec]!;
  const payVar = payVol * TECH.payIc + fraudLoss;
  const payPoints = payVol * TECH.pointRate[ptsLvl]! * TECH.payPointShare;

  // ───── 點數：發出去記成本（扣掉失效的部分）；餘額＝未兌換的負債 ─────
  const issued = ecPoints + payPoints;
  const ptsCost = issued * (1 - TECH.breakage);
  const liab = (d.ptsLiab ?? 0) * (1 - TECH.redeem) + issued;

  const active: string[] = [];
  if (fc > 0) active.push("ec");
  if (hubs > 0) active.push("pay");
  const grossRaw = ecRev * lineMult(v, "ec", active) + payRev * lineMult(v, "pay", active);
  const grossS = vScale(grossRaw);
  const varS = vScale(ecVar + payVar + ptsCost) + TECH.pushDay[push]!;
  const anyAsset = fc + lockers + hubs > 0;
  const fixed = anyAsset ? TECH.fixedDay + fc * TECH.fcDay + lockers * TECH.lockerDay + hubs * TECH.hubDay + (hubs > 0 ? TECH.secDay[sec]! : 0) : 0;
  const cost = fixed + varS + multiLineFee(active, grossS);

  // ───── 狀態更新 ─────
  const room = Math.max(0, 1 - users / Math.max(1, userCapOf(fc)));
  const added = fc > 0 ? (TECH.newBase + TECH.newFc * fc + TECH.newLink * link) * TECH.promoNew[promo]! * techRepMult(rep) * room : 0;
  const lost = users * TECH.churn * (1 + 3 * lateShare) * (1 - TECH.pointChurn * ptsLvl);
  d.users = Math.max(0, users + added - lost);
  const extAdd = hubs > 0 ? TECH.pushAdd[push]! * hubs * Math.max(0, 1 - ext / Math.max(1, hubCapOf(hubs))) : 0;
  d.ext = Math.max(0, ext + extAdd - ext * TECH.merchantChurn);
  d.ptsLiab = liab;
  const onTime = 1 - lateShare;
  const target = Math.max(0, Math.min(100, (onTime - 0.6) * 250));
  d.rep = Math.max(0, Math.min(100, rep + Math.max(-TECH.repStep, Math.min(TECH.repStep, target - rep))));
  d.orders = orders;
  d.demand = demandRaw;
  d.pickups = pickups;
  d.payVolume = vScale(payVol);
  d.fraudLoss = vScale(fraudLoss);
  const hist = (d.hist ??= []);
  if (hist.length && hist[hist.length - 1]!.day === c.day) hist.pop();
  hist.push({ day: c.day, orders, pay: payVol });
  if (hist.length > 14) hist.splice(0, hist.length - 14);

  const r = Math.round;
  return {
    day: c.day,
    revenue: r(grossS),
    cost: r(cost),
    logs: [],
    m: {
      fc,
      lockers,
      hubs,
      orders: r(orders),
      users: r(d.users ?? 0),
      late: lateShare,
      pickup: orders > 0 ? pickups / orders : 0,
      merchants: r(merchants),
      payVol: r(vScale(payVol)),
      fraudYen: r(vScale(fraudLoss)),
      ptsLiab: r(vScale(liab)),
      rep: d.rep,
    },
  };
}
