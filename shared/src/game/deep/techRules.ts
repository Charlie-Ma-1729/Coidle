// tech（科技・電商支付）的規則（階段 7.3a）：電商（會員、訂單、出貨、店內取貨）與自家支付（加盟店、手續費、被盜刷）、點數（還元＝負債）、資安。
// 純資料與純函式；每日結算 techDay 會改 v.deep.tech（會員、加盟店、點數餘額、口碑），由 server/src/sim/deep/tech.ts 的 daily 呼叫。
// 7.3b：通信（基地台＝訂閱收入、館內網路＝商場店家的網路服務與客流）與大數據客流分析（只量測「已發生」的商場客流，有每日費用與固定誤差）。
// 7.3c：採購中心（半導體／機器人批量議價）→ 商場科技研發費折扣：遞減、上限 20%、只給自己集團的商場、與物流採購折扣共用同一個上限。
// 金額一律 vScale；上限 registerSpec 會乘 capMult。設計見 docs/venture-tech.md。
import { calendarDay } from "../calendar";
import { vScale } from "../economy";
import { CARD_TRANSIT } from "../railCard";
import { SIGNALS, chipCycle } from "../market/signals";
import { lineMult, multiLineFee, priceOf, ventureFx, type GCtx, type GDay, type GState } from "../ventureKit";

export type TechAssetId = "fc" | "locker" | "hub" | "tower" | "wifi" | "buy";

export const TECH = {
  /** 開辦費基準（登記時 ×scale×openMult）與最低商場等級 */
  openCost: 8_000_000,
  minLevel: 5,
  /** 資產單價基準（registerSpec 會 ×scale；server 這邊用 spec 上已放大的值） */
  assetCost: { fc: 15_000_000, locker: 1_500_000, hub: 6_000_000, tower: 7_000_000, wifi: 1_500_000, buy: 9_000_000 } as Record<TechAssetId, number>,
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
  /** 7.3b 通信：每座基地台的訂閱戶上限、每戶每日收入、每天往上限靠近的比例、付給漫遊／回程網路的比例；每座基地台每日固定費 */
  subPerTower: 2_500,
  arpu: 32,
  subGrow: 0.03,
  carrierShare: 0.25,
  towerDay: vScale(18_000),
  /** 基地台通信量隨長假（travel 訊號 0–1）上浮；企業 IT 預算年度末（fiscal 訊號）讓分析報告費上浮 */
  travelBoost: 0.12,
  fiscalBoost: 0.25,
  /** 館內網路：每個節點涵蓋的店數、每間被涵蓋的店每日付的網路服務費、每個節點每日固定費、站前客流（每個節點；上限）*/
  wifiCover: 8,
  wifiFee: 2_500,
  wifiDay: vScale(2_500),
  wifiTraffic: 0.003,
  wifiTrafficCap: 0.009,
  /** 大數據客流分析 0–2（0＝關、1＝基本、2＝進階）：每日費用、量測誤差（±）、每間被涵蓋的店每日付的報告費、進階對館內網路客流的加成 */
  anaDay: [0, vScale(15_000), vScale(45_000)] as number[],
  anaErr: [0, 0.12, 0.05] as number[],
  anaFee: [0, 1_500, 4_000] as number[],
  anaTrafficMult: [1, 1.15, 1.4] as number[],
  /** 7.3c 採購中心：每座每日元件貿易收入（真實円）、貿易成本率、每日固定費 */
  buyRev: 50_000,
  buyVarShare: 0.35,
  /** 元件貿易隨半導體景氣上下（±30%，景氣好賺多、不好賺少；和東海セミコン／黒潮ロボティクス股價的訊號同一條） */
  chipSwing: 0.3,
  buyDay: vScale(20_000),
  /** 採購中心累計折扣（索引＝座數；每座遞減）與總上限（和物流採購折扣共用） */
  buyCum: [0, 0.05, 0.1, 0.15, 0.175, 0.19, 0.2] as number[],
  buyCap: 0.2,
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
  /** 7.3b：訂閱戶（連續值）、大數據分析等級 0–2、商場昨天來客組數（server 每日寫入）、最近 7 天的「量測值」（不是真值）、最近一次報告 */
  subs?: number;
  ana?: 0 | 1 | 2;
  mallGroups?: number;
  anaHist?: { day: number; seen: number }[];
  /** 所在站對基地台的影響（server 每日寫入；沒有位置＝沒有這兩個欄位＝1）：訂閱戶上限倍率、維護費倍率 */
  towerSub?: number;
  towerUp?: number;
  /** 點數互通（與私鐵交通卡；見 docs/venture-transit-card.md）：開了、對方也開才成立 */
  interop?: 0 | 1;
  /** 點數互通的私鐵持卡比例（伺服器每日寫入；沒開或沒夥伴＝0） */
  railShare?: number;
}

export const techOf = (v: GState): TechDeep => {
  v.deep ??= {};
  return (v.deep.tech ??= {}) as TechDeep;
};
export const fcOf = (v: GState): number => v.assets.fc ?? 0;
export const lockersOf = (v: GState): number => v.assets.locker ?? 0;
export const hubsOf = (v: GState): number => v.assets.hub ?? 0;
export const towersOf = (v: GState): number => v.assets.tower ?? 0;
export const wifiOf = (v: GState): number => v.assets.wifi ?? 0;
export const buysOf = (v: GState): number => v.assets.buy ?? 0;

/** 館內網路涵蓋的店數 */
export const wifiCoverOf = (wifi: number, link: number): number => Math.min(Math.max(0, link), Math.max(0, wifi) * TECH.wifiCover);
/** 館內網路的站前客流（給 fx 用）；進階分析把店內動線調得更好 */
export const wifiTrafficOf = (wifi: number, ana: number): number => Math.min(TECH.wifiTrafficCap, TECH.wifiTraffic * Math.max(0, wifi)) * (TECH.anaTrafficMult[ana] ?? 1);
/** 採購中心給商場科技研發費的折扣（0–0.2，遞減） */
export const procureDiscount = (buys: number): number => TECH.buyCum[Math.min(TECH.buyCum.length - 1, Math.max(0, Math.floor(buys)))]!;
/** 和物流採購折扣共用上限：研發折扣＝min(採購中心折扣, 上限 − 物流折扣)；物流折扣不會因為這裡而變多 */
export const rdDiscount = (buys: number, logisticsSaving: number): number => Math.max(0, Math.min(procureDiscount(buys), TECH.buyCap - Math.max(0, logisticsSaving)));
/**
 * 商場科技研發費的倍率（7.3c）：只看自己集團（s.ventures 就是自己的）；沒有科技事業或沒有採購中心＝1。
 * 物流採購折扣（1 − purchaseMult）先占掉共用上限的一部分。
 */
export function rdCostMult(s: Parameters<typeof ventureFx>[0]): number {
  const buys = ((s.groupVentures ?? s.ventures) as Record<string, { assets?: Record<string, number> } | undefined> | undefined)?.tech?.assets?.buy ?? 0;
  if (buys <= 0) return 1;
  return 1 - rdDiscount(buys, 1 - ventureFx(s).purchaseMult);
}
/** 量測值：真值 × (1 ± 誤差)，誤差由日期決定（同一天同結果） */
export function measureGuests(truth: number, day: number, ana: number): number {
  const e = TECH.anaErr[ana] ?? 0;
  let h = (Math.imul(day ^ 0x5bd1e995, 0x2c1b3c6d) ^ 0x297a2d39) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  const u = (h % 20001) / 10000 - 1;
  return Math.max(0, Math.round(truth * (1 + u * e)));
}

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
  d.subs ??= 0;
  d.ana ??= 0;
  d.anaHist ??= [];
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
  const towers = towersOf(v);
  const wifi = wifiOf(v);
  const buys = buysOf(v);
  const ana = wifi > 0 ? (d.ana ?? 0) : 0;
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
  const payVol = merchants * TECH.payVol * paySeason(c.day) * net * (1 + (d.interop === 1 ? CARD_TRANSIT.interop.pay * Math.max(0, Math.min(1, d.railShare ?? 0)) : 0));
  const payRev = payVol * TECH.payTake;
  const fraudLoss = payVol * TECH.fraud * TECH.secFraud[sec]!;
  const payVar = payVol * TECH.payIc + fraudLoss;
  const payPoints = payVol * TECH.pointRate[ptsLvl]! * TECH.payPointShare;

  // ───── 點數：發出去記成本（扣掉失效的部分）；餘額＝未兌換的負債 ─────
  const issued = ecPoints + payPoints;
  const ptsCost = issued * (1 - TECH.breakage);
  const liab = (d.ptsLiab ?? 0) * (1 - TECH.redeem) + issued;

  // ───── 通信：基地台的訂閱戶慢慢長到上限；館內網路向被涵蓋的店收網路服務費 ─────
  const subsCap = towers * TECH.subPerTower * (d.towerSub ?? 1);
  const subs0 = Math.min(d.subs ?? 0, subsCap);
  const subs = towers > 0 ? subs0 + (subsCap - subs0) * TECH.subGrow : 0;
  // 長假與連休通話與上網量大（和つばめ通信的股價訊號同一條）
  const subRev = subs * TECH.arpu * (1 + TECH.travelBoost * SIGNALS.travel.fn(c.day));
  const covered = wifiCoverOf(wifi, link);
  const netRev = subRev + covered * TECH.wifiFee + (ana > 0 ? covered * TECH.anaFee[ana]! * (1 + TECH.fiscalBoost * SIGNALS.fiscal.fn(c.day)) : 0);
  const netVar = subRev * TECH.carrierShare;

  // ───── 採購中心：元件貿易（批量議價的另一面；折扣本身在商場研發費上） ─────
  const supRev = buys * TECH.buyRev * (1 + TECH.chipSwing * chipCycle(c.day));
  const supVar = supRev * TECH.buyVarShare;

  // 大數據客流分析：只量測已經發生的商場客流（有誤差），留最近 7 天
  if (ana > 0) {
    const hh = (d.anaHist ??= []);
    if (hh.length && hh[hh.length - 1]!.day === c.day) hh.pop();
    hh.push({ day: c.day, seen: measureGuests(d.mallGroups ?? 0, c.day, ana) });
    if (hh.length > 7) hh.splice(0, hh.length - 7);
  }

  const active: string[] = [];
  if (fc > 0) active.push("ec");
  if (hubs > 0) active.push("pay");
  if (towers + wifi > 0) active.push("net");
  if (buys > 0) active.push("supply");
  const grossRaw = ecRev * lineMult(v, "ec", active) + payRev * lineMult(v, "pay", active) + netRev * lineMult(v, "net", active) + supRev * lineMult(v, "supply", active);
  const grossS = vScale(grossRaw);
  const varS = vScale(ecVar + payVar + ptsCost + netVar + supVar) + TECH.pushDay[push]! + TECH.anaDay[ana]!;
  const anyAsset = fc + lockers + hubs + towers + wifi + buys > 0;
  const fixed = anyAsset ? TECH.fixedDay + fc * TECH.fcDay + lockers * TECH.lockerDay + hubs * TECH.hubDay + towers * TECH.towerDay * (d.towerUp ?? 1) + wifi * TECH.wifiDay + buys * TECH.buyDay + (hubs > 0 ? TECH.secDay[sec]! : 0) : 0;
  const cost = fixed + varS + multiLineFee(active, grossS);

  // ───── 狀態更新 ─────
  const room = Math.max(0, 1 - users / Math.max(1, userCapOf(fc)));
  const added = fc > 0 ? (TECH.newBase + TECH.newFc * fc + TECH.newLink * link) * TECH.promoNew[promo]! * techRepMult(rep) * room : 0;
  const lost = users * TECH.churn * (1 + 3 * lateShare) * (1 - TECH.pointChurn * ptsLvl);
  d.users = Math.max(0, users + added - lost);
  const extAdd = hubs > 0 ? TECH.pushAdd[push]! * hubs * Math.max(0, 1 - ext / Math.max(1, hubCapOf(hubs))) : 0;
  d.ext = Math.max(0, ext + extAdd - ext * TECH.merchantChurn);
  d.ptsLiab = liab;
  d.subs = subs;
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
      towers,
      wifi,
      buys,
      subs: r(subs),
      covered,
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
