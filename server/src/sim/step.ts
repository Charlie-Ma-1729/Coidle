import { SHORTAGE } from "@coidle/shared";
import { creditDaysFor, shortageDaily } from "./shortage";
import {
  PRICE_REJECT_RATE,
  PRICE_TOLERANCE,
  WALLET_SD,
  TRAFFIC_COMPENSATION,
  affordability,
  CATEGORY_BY_ID,
  FACILITY_SYNERGY,
  SYNERGY,
  synergyKinds,
  stackFactor,
  facilityTargets,
  mealKinds,
  synergyIdsOf,
  synergyTrafficMult,
  type FacilityKind,
  CONSUMPTION_STANDARD,
  techFx,
  isHourOpen,
  techTrafficMult,
  weatherNow,
  weatherZoneFactor,
  emptyWeatherTicks,
  ROYALTY_CATEGORIES,
  consumptionRate,
  purchaseRate,
  supplierCreditRate,
  taxPortion,
  FRESHNESS_DECAY_PER_DAY,
  FRESHNESS_FLOOR,
  MENU_APPEAL_WEIGHT,
  INDEX_FLOOR_ABS,
  INDEX_FLOOR_RATIO,
  INDEX_MAX_DAILY_DROP,
  LEVELS,
  MAX_REPORTS,
  PERSONAS,
  PERSONA_BY_ID,
  SHOP_QUALITY,
  SHOP_LEVEL_DRAW,
  SUPPLY_FAMILIES,
  familyOf,
  menuAppeal,
  coopMult,
  consumableCostMult,
  supplierQualityFactor,
  GAP_PREMIUM,
  RUSH_LEAD_MULT,
  RUSH_PREMIUM,
  restockPlan,
  storageCap,
  SUPPLY_LEAD_TICKS,
  SUPPLY_LOT,
  TICKS_PER_DAY,
  TICKS_PER_HOUR,
  UTILITIES_PER_DAY,
  categoryHasStock,
  type CategoryDef,
  type ComplaintCause,
  type IndexId,
  type MallState,
  type PersonaDef,
  type Shop,
  UPKEEP,
  upkeepCostPerDay,
  upkeepTarget, hoursOn, hourShares, siteOf, AUCTION, govTraffic, caseTraffic, CERT_TRAFFIC,
  LICENSE_EFFECT,
  activeLicenses,
  dayOfTick,
  mallTime,
} from "@coidle/shared";
import { perkMall } from "../../../shared/src/game/sports/perks";
import { tickRowdy } from "./rowdy";
import { govDaily } from "./gov";
import { closeShop, EXIT, recessDailyCost } from "@coidle/shared";
import { nameDraw, shopNameScore, teamTrafficMult, TENANT_BOOST, tenantTrafficMult, logisticsCover, mallBookValue, parkingTrafficMult, shopDemand, slotSpan, spanBasket, spanDraw, healthSupplyMult, ventureFx, hqRent, foodSupplyMult, groupOfCategory, type FoodDeep } from "@coidle/shared";
import { facilityDaily, runCinema, runParking, runVenues, stepFacilities } from "./facilities";
import { expireModifiers, maybeSpawnEvent, resolveDeadlines, spawnWorldEvents } from "./events";
import { generateDailyReviews, noteGrievance, resolveInboxDeadlines } from "./guests";
import { shadyDaily } from "./shady";
import { smuggleCostMult } from "@coidle/shared";
import { inspectionAtRisk, maybeSpawnInspection, runDueInspections } from "./inspections";
import { effectivePrice, endPromos, noteSale, promoFatigueDaily, promoSatBonus, promoTraffic, startDuePromos } from "./promos";
import { regularsDaily, runRegulars } from "./regulars";
import { venturesDaily } from "./ventures";
import { sweepHqFunds } from "./wallet";
import { inventoryDaily } from "./inventory";
import { legalDaily, resolveLegalDeadlines } from "./legal";
import { earnPoints, membersDaily } from "./members";
import { financeDaily, noteClosure } from "./finance";
import { bankruptcyDaily } from "./bankruptcy";
import { disasterDaily } from "./disaster";
import { reitDaily } from "./reit";
import { patrolDaily } from "./patrol";
import { deliveryTerms, pickAlternative, quoteOrder, quoteWith, recordOrder, suppliersTick, warnSupplyTrouble, type Quote } from "./suppliers";
import { buildReport } from "./report";
import { applyTenantToShop, leasingDaily, leasingTick, dropLegacy } from "./leasing";
import { indexFactor } from "./facilityCrowd";
import { metaDaily } from "./meta";
import { dailyOverhead, dailyWages, taxDaily } from "./tax";
import { techAutoInspection, techDaily, techTick } from "./tech";
import { syncWorkshop, workshopDaily, workshopTick, unlistDish } from "./workshop";
import { rngForTick, type Rng } from "./rng";
import { logFlow, tracked } from "./flow";
import { categoryNoise, effectStrength, personaNoise } from "./dayNoise";
import {
  addLog,
  demandMult,
  makeShop,
  newDayStats,
  newShopDayStats,
  shopCapacity,
  shopQuality,
  supplyMult,
  trafficMult,
  unitCost,
} from "./state";
import { timeInfo, type TimeInfo } from "./time";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** 客人感受到的人氣變化速度（每個樣本） */
const INDEX_ALPHA = 0.0012;
/** 「不買」的基礎權重；越大代表客人越容易嫌貴／嫌選擇少而離開 */
const OUTSIDE_WEIGHT = 0.12;

/** 這家店的標價（相對參考價的倍率）客人肯買的機率；常數與理由見 shared 的 PRICE_TOLERANCE */
export { PRICE_TOLERANCE, PRICE_REJECT_RATE };
export function priceAcceptance(sensitivity: number, ratio: number): number {
  return ratio <= PRICE_TOLERANCE ? 1 : Math.exp(-sensitivity * PRICE_REJECT_RATE * (ratio - PRICE_TOLERANCE));
}

// ───────── 主迴圈：推進一個 tick（就地修改 s） ─────────
export interface StepContext {
  /** 目前沒有任何成員在場（沒有連線、也沒有最近的操作） */
  nobodyPresent: boolean;
}

/**
 * 推進一個 tick（就地修改 s）。
 * 回傳 true 代表時鐘因「重要事件」被攔下：呼叫端應該停止繼續推進，
 * 等玩家處理（s.clock.holds.events 已加入該事件）。
 */
export function stepTick(s: MallState, ctx: StepContext = { nobodyPresent: false }): boolean {
  const t = s.tick;
  const time = mallTime(s.site, t);
  const rng = rngForTick(s.seed, t);

  if (s.hq) {
    // 集團本部：沒有客人、店面、稽查，只做事業日結與報稅
    if (s.today.day !== time.day) hqRollover(s, time);
    s.tick = t + 1;
    sweepHqFunds(s);
    return false;
  }
  if (s.today.day !== time.day) rollover(s, time);

  if (s.recess) {
    if (s.recess.reopenAt !== undefined && t >= s.recess.reopenAt) {
      delete s.recess;
      addLog(s, "info", "🔔 休館結束，商場重新開門。");
    } else {
      completeBuilds(s);
      tracked(s, "信件逾時處理", () => resolveInboxDeadlines(s));
      tracked(s, "法務逾時處理", () => resolveLegalDeadlines(s));
      expireModifiers(s);
      noteWeather(s);
      s.tick = t + 1;
      return false;
    }
  }

  completeBuilds(s);
  tracked(s, "設施營運", () => stepFacilities(s));
  receiveDeliveries(s);
  expireModifiers(s);
  tickRowdy(s);
  endPromos(s);
  startDuePromos(s);
  tracked(s, "進貨合約", () => suppliersTick(s));
  tracked(s, "事件逾時自動處理", () => resolveDeadlines(s, rng));
  tracked(s, "信件逾時處理", () => resolveInboxDeadlines(s));
  tracked(s, "法務逾時處理", () => resolveLegalDeadlines(s)); // 法律糾紛逾期沒處理：依處理偏好自動應對
  tracked(s, "招商", () => leasingTick(s)); // 招商：邀約回音與新品牌隨時可能上門
  tracked(s, "菜單工坊", () => workshopTick(s, rng));
  tracked(s, "科技", () => techTick(s));
  tracked(s, "稽查", () => runDueInspections(s));
  const spawned = tracked(s, "事件", () => spawnWorldEvents(s, t, time, rng) ?? maybeSpawnEvent(s, time, rng));
  let notice = maybeSpawnInspection(s, rng);
  if (notice && techAutoInspection(s, notice.uid)) notice = null; // 已經自動處理，不需要暫停等人
  shareStock(s);
  if (t % 6 === 0) autoRestock(s);
  if (t % TICKS_PER_HOUR === 0) syncWorkshop(s);

  noteWeather(s);
  for (const shop of s.shops) shop.served = 0;
  const open = isOpen(s, time);
  const units = open ? runCustomers(s, time, rng) : 0;
  const seen = facilityVisitors(s, time);
  runCinema(s, time, open);
  runVenues(s, time, open);
  runParking(s, time, open);
  if (open) facilitySpill(s, time, rng, seen);
  upkeep(s, rng, open);

  s.tick = t + 1;
  // 工程到了完工時刻就立刻交屋：否則畫面 tick＝完工 tick（進度 100%）時店還沒生出來，要再等一個 tick 才開張
  completeBuilds(s);

  // 沒人在場時遇到「放著會吃大虧」的事件或稽查預告：時鐘停在這裡等人處理
  let halt = false;
  if (spawned?.uid && spawned.def.attention === "pause" && ctx.nobodyPresent && s.clock.pauseOnEvents) {
    s.clock.holds.events.push(spawned.uid);
    halt = true;
  }
  if (notice && ctx.nobodyPresent && s.clock.pauseOnEvents && inspectionAtRisk(s, notice.kind)) {
    s.clock.holds.events.push(notice.uid);
    halt = true;
  }
  return halt;
}

export function isOpen(s: MallState, time: TimeInfo): boolean {
  const h = hoursOn(s, time.offDay);
  return isHourOpen(h.open, h.close, time.hour);
}

// ───────── 建造與進貨 ─────────
/** 改建完工：同一間店換業態；位置、大小、等級保留，其餘照新業態重新開始，新鮮感全滿 */
function finishConvert(s: MallState, shop: Shop, category: string): void {
  const cat = CATEGORY_BY_ID[category]!;
  const old = shop.name;
  const oldCat = CATEGORY_BY_ID[shop.category]?.name ?? "";
  for (let i = shop.menu.length - 1; i >= 0; i--) unlistDish(s, shop.id, i);
  const n = s.shops.filter((x) => x.id !== shop.id && x.category === category).length + 1;
  const autoName = !!oldCat && old.startsWith(oldCat); // 沒改過名的跟著換成新業態的名字
  const fresh = makeShop(s, category, autoName ? (n > 1 ? `${cat.name}・${n}號店` : cat.name) : old, shop.slot);
  const kept = { id: shop.id, level: shop.level, day: shop.day, spentToday: shop.spentToday, served: shop.served, ...(shop.span ? { span: shop.span } : {}) };
  for (const k of Object.keys(shop)) delete (shop as unknown as Record<string, unknown>)[k];
  Object.assign(shop, fresh, kept);
  // 起始庫存與補貨規則跟著大小、等級的容量放大
  const span = shop.span ?? 1;
  const k = (span * shopCapacity(shop, s)) / shopCapacity({ ...shop, level: 1 }, s);
  shop.stock = Math.min(storageCap(shop), Math.round(shop.stock * k));
  shop.restock.min = Math.round(shop.restock.min * k);
  shop.restock.target = Math.min(storageCap(shop), Math.round(shop.restock.target * k));
  shop.restock.dailyBudget = Math.round(shop.restock.dailyBudget * k);
  addLog(s, "build", `「${old}」改建完成，以「${shop.name}」（${cat.name}）重新開張。`);
}

/** 舊裝潢過期或格子已經另作他用就清掉 */
function expireLegacy(s: MallState): void {
  for (const x of s.slots) {
    if (!x.legacy) continue;
    if (x.shopId || s.builds.some((b) => b.slot === x.id)) delete x.legacy;
    else if (x.legacy.expireTick <= s.tick) dropLegacy(s, x.id);
  }
}

export function completeBuilds(s: MallState): void {
  expireLegacy(s);
  if (s.builds.length === 0) return;
  const rest = [];
  for (const b of s.builds) {
    if (b.completeTick > s.tick) {
      rest.push(b);
      continue;
    }
    if (b.kind === "open" && b.category) {
      const cat = CATEGORY_BY_ID[b.category];
      const slot = s.slots[b.slot];
      if (cat && slot) {
        const n = s.shops.filter((x) => x.category === b.category).length + 1;
        const shop = makeShop(s, b.category, n > 1 ? `${cat.name}・${n}號店` : `${cat.name}`, slot.id);
        if (b.name && !b.tenant) shop.name = b.name;
        if (slotSpan(slot) > 1) {
          shop.span = slotSpan(slot) as 2 | 4; // 大店：容量、人事與評價隨格數放大
          // 補貨規則與起始庫存也隨格數放大（否則大店賣得快、貨補不上，一直缺貨）
          const k = shop.span;
          shop.stock *= k;
          shop.restock.min *= k;
          shop.restock.target *= k;
          shop.restock.dailyBudget *= k;
        }
        if (b.level) shop.level = b.level;
        // 沿用舊裝潢的直營店不送起始庫存：重開費可能比庫存成本低，收掉再開會變成賺錢
        if (b.legacy && !b.tenant) shop.stock = 0;
        slot.shopId = shop.id;
        if (b.tenant) applyTenantToShop(shop, b.tenant);
        s.shops.push(shop);
        addLog(s, "build", b.tenant ? `新租戶開張：「${shop.name}」（${cat.name}）進駐了！` : `新店開張：「${shop.name}」（${cat.name}）！`);
      }
    } else if (b.kind === "convert" && b.shopId && b.category) {
      const shop = s.shops.find((x) => x.id === b.shopId);
      if (shop && CATEGORY_BY_ID[b.category]) finishConvert(s, shop, b.category);
    } else if (b.kind === "enlarge" && b.shopId) {
      const shop = s.shops.find((x) => x.id === b.shopId);
      if (shop) {
        shop.span = 2;
        shop.stock *= 2;
        shop.restock.min *= 2;
        shop.restock.target = Math.min(storageCap(shop), shop.restock.target * 2);
        shop.restock.dailyBudget *= 2;
        addLog(s, "build", `「${shop.name}」擴建完成，變成大店重新開張。`);
      }
    } else if (b.kind === "move" && b.shopId) {
      const shop = s.shops.find((x) => x.id === b.shopId);
      const to = s.slots[b.slot];
      const from = s.slots[shop?.slot ?? -1];
      if (shop && to && from && !to.shopId) {
        from.shopId = null;
        to.shopId = shop.id;
        shop.slot = to.id;
        addLog(s, "build", `「${shop.name}」搬遷完成，重新開張。`);
      }
    } else if (b.kind === "upgrade" && b.shopId) {
      const shop = s.shops.find((x) => x.id === b.shopId);
      if (shop) {
        // 補貨規則跟著容量放大（保留玩家自己調過的比例），否則升級後一直缺貨
        const before = shopCapacity(shop, s);
        shop.level += 1;
        const k = shopCapacity(shop, s) / before;
        shop.restock.min = Math.round(shop.restock.min * k);
        shop.restock.target = Math.min(storageCap(shop), Math.round(shop.restock.target * k));
        shop.restock.dailyBudget = Math.round(shop.restock.dailyBudget * k);
        addLog(s, "build", `「${shop.name}」翻新完成，升到 Lv.${shop.level}。`);
      }
    }
  }
  s.builds = rest;
}

function receiveDeliveries(s: MallState): void {
  for (const shop of s.shops) {
    if (shop.incoming.length === 0) continue;
    const rest = [];
    for (const d of shop.incoming) {
      if (d.arriveTick <= s.tick) shop.stock += d.qty;
      else rest.push(d);
    }
    shop.incoming = rest;
  }
}

export interface OrderOpts {
  /** 急件：貴三成、交期縮短 */
  rush?: boolean;
}

/** 向某位供應商實際下一批單；回傳實際進到的份數（0＝沒下成） */
function buyFrom(s: MallState, shop: Shop, quote: Quote, qty: number, rush: boolean): number {
  const d = deliveryTerms(s, shop, quote.pick, qty);
  if (d.qty <= 0) return 0;
  const unit0 = (rush ? Math.ceil(quote.unit * RUSH_PREMIUM) : quote.unit) * ventureFx(s).purchaseMult * logisticsCover(s).price; // 物流事業的進貨運費折扣（有上限；配送圈折扣見 7.5f）
  // 藥妝・醫療事業的自家供貨（7.2b）：健康／美容類店進貨折扣；折扣金額記在事業上（事業負擔 70%，隔天結算）
  const pharmaDeep = ((s.groupVentures ?? s.ventures) as { pharma?: { deep?: Record<string, unknown> } } | undefined)?.pharma?.deep?.pharma as { supply?: number; rnd?: unknown; supplySaved?: number } | undefined;
  const supply = healthSupplyMult(pharmaDeep as never, shop.category);
  // 外食・食品事業的自有品牌供貨（7.4）：食品類店進貨折扣；折扣金額記在事業上（事業負擔 70%，隔天結算）
  const foodDeep = ((s.groupVentures ?? s.ventures) as { food?: { deep?: Record<string, unknown> } } | undefined)?.food?.deep?.food as FoodDeep | undefined;
  const foodM = foodSupplyMult(foodDeep, groupOfCategory(shop.category) === "food");
  const unit = unit0 * supply * foodM * smuggleCostMult(s); // 來路不明的貨比較便宜（暗潮湧動）
  if (supply < 1 && pharmaDeep) pharmaDeep.supplySaved = (pharmaDeep.supplySaved ?? 0) + (unit0 - unit0 * supply) * d.qty;
  if (foodM < 1 && foodDeep) foodDeep.supplySaved = (foodDeep.supplySaved ?? 0) + unit0 * supply * (1 - foodM) * d.qty;
  const cost = unit * d.qty;
  s.funds -= cost;
  shop.spentToday += cost;
  s.today.purchases += cost;
  s.today.stockBought = (s.today.stockBought ?? 0) + cost;
  const lead = rush ? Math.max(6, Math.round(d.lead * RUSH_LEAD_MULT)) : d.lead;
  shop.incoming.push({ arriveTick: s.tick + lead, qty: d.qty });
  recordOrder(s, quote.pick);
  s.today.inTax += taxPortion(cost, purchaseRate(familyOf(shop.category))) * supplierCreditRate(quote.pick.def, timeInfo(s.tick).date);
  return d.qty;
}

/**
 * 向供應商下單。實際進貨量與送達時間取決於供應商的狀況（缺貨、延遲、全服衝擊時的優先序），
 * 價格取決於供應商、長約、關係與全域行情。進貨（含在途）不能超過倉庫容量。
 * 主力湊不齊貨時，自動備援開著就向備用供應商補缺口（貴一成半）。買不到就回傳 false。
 */
export function placeOrder(s: MallState, shop: Shop, qty: number, opts: OrderOpts = {}): boolean {
  const cat = CATEGORY_BY_ID[shop.category];
  if (!cat || !categoryHasStock(cat) || qty <= 0) return false;
  const fam = familyOf(shop.category);
  const have = shop.stock + shop.incoming.reduce((a, b) => a + b.qty, 0);
  const room = storageCap(shop) - have;
  if (room <= 0) {
    if ((s.cooldowns[`full:${shop.id}`] ?? 0) <= s.tick) {
      s.cooldowns[`full:${shop.id}`] = s.tick + TICKS_PER_DAY;
      addLog(s, "warn", `📦 「${shop.name}」的倉庫已滿（容量 ${storageCap(shop)} 份），沒辦法再進貨。升級店面可以擴大倉庫。`);
    }
    return false;
  }
  const want = Math.min(qty, room);
  const rush = !!opts.rush;
  const gm = supplyMult(s, s.tick);
  const quote = quoteOrder(s, shop, gm);
  if (!quote) {
    if (fam) warnSupplyTrouble(s, fam, "none", `📦 ${SUPPLY_FAMILIES[fam].name}的主力供應商現在不能出貨，又沒有可用的備援，「${shop.name}」進不到貨！`);
    return false;
  }
  const got = buyFrom(s, shop, quote, want, rush);
  if (got <= 0) return false;
  let total = got;
  if (got < want) {
    let gap = 0;
    let altName = "";
    if (s.supply.autoFallback && fam) {
      const alt = pickAlternative(s, fam, quote.pick.def.id);
      const q2 = alt ? quoteWith(s, shop, alt, gm, GAP_PREMIUM) : null;
      if (alt && q2) {
        const affordable = Math.floor(s.funds / (rush ? Math.ceil(q2.unit * RUSH_PREMIUM) : q2.unit));
        gap = buyFrom(s, shop, q2, Math.min(want - got, affordable), rush);
        altName = alt.def.name;
      }
    }
    total += gap;
    shop.day.short = (shop.day.short ?? 0) + Math.max(0, want - total);
    if (fam) {
      if (gap > 0) warnSupplyTrouble(s, fam, "short", `📦 「${quote.pick.def.name}」只湊得出 ${got}／${want} 份，缺的 ${gap} 份向「${altName}」補了現貨（貴一成半）。`);
      else warnSupplyTrouble(s, fam, "short", `📦 「${quote.pick.def.name}」出貨吃緊，「${shop.name}」只拿到 ${got}／${want} 份。`);
    }
  } else if (quote.pick.spot && fam) {
    warnSupplyTrouble(s, fam, "spot", `📦 主力供應商出不了貨，改向「${quote.pick.def.name}」買現貨（貴一成）。`);
  }
  return true;
}

/** 資金為負（或剛好 0）時，供應商願意賒帳的額度：這麼多天的固定成本。讓店不至於賣光貨→營收歸零→越陷越深 */
const TRADE_CREDIT_DAYS = 2;

/**
 * 同業態的直營店互相調貨（同一棟樓，免費、立即到）：有店快沒貨（不到應分到的四分之一）時，
 * 依各店的補貨目標重新分配手上的庫存。
 */
export function shareStock(s: MallState): void {
  const groups = new Map<string, Shop[]>();
  for (const shop of s.shops) {
    const cat = CATEGORY_BY_ID[shop.category];
    if (!cat || shop.mode !== "direct" || !categoryHasStock(cat)) continue;
    const g = groups.get(shop.category);
    if (g) g.push(shop);
    else groups.set(shop.category, [shop]);
  }
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const total = g.reduce((a, x) => a + x.stock, 0);
    const weight = (x: Shop) => Math.max(1, x.restock.target);
    const sum = g.reduce((a, x) => a + weight(x), 0);
    const share = (x: Shop) => Math.min(storageCap(x), Math.floor((total * weight(x)) / sum));
    if (!g.some((x) => x.stock < share(x) / 4)) continue;
    let left = total;
    for (const x of g) left -= x.stock = share(x);
    // 捨去的零頭（或倉庫裝不下的）放回還有空位的店
    for (const x of g) {
      const add = Math.min(left, Math.max(0, storageCap(x) - x.stock));
      x.stock += add;
      left -= add;
    }
    if (left > 0) g[0]!.stock += left;
  }
}

function autoRestock(s: MallState): void {
  // 資金為負時改用「賒帳額度」：額度用完（欠款超過 2 天固定成本）才停。守住最低補貨，避免死亡螺旋
  const fixedDay = dailyFixedCost(s);
  const availNow = () => (s.funds > 0 ? s.funds : Math.max(0, creditDaysFor(s, TRADE_CREDIT_DAYS) * fixedDay + s.funds));
  if (availNow() <= 0) return;
  const globalMult = supplyMult(s, s.tick);
  for (const shop of s.shops) {
    const cat = CATEGORY_BY_ID[shop.category];
    if (!cat || !categoryHasStock(cat) || shop.mode === "lease" || !shop.restock.enabled) continue;
    const have = shop.stock + shop.incoming.reduce((a, b) => a + b.qty, 0);
    const plan = restockPlan(s, shop); // 固定規則，或智慧補貨算出來的下限與目標
    if (have >= plan.min) continue;
    const quote = quoteOrder(s, shop, globalMult);
    if (!quote) {
      const fam = familyOf(shop.category);
      if (fam) warnSupplyTrouble(s, fam, "none", `📦 ${SUPPLY_FAMILIES[fam].name}的主力供應商現在不能出貨，又沒有可用的備援，「${shop.name}」進不到貨！`);
      continue;
    }
    const uc = quote.unit;
    let qty = Math.ceil((plan.target - have) / SUPPLY_LOT) * SUPPLY_LOT;
    const byBudget = Math.floor((shop.restock.dailyBudget - shop.spentToday) / uc / SUPPLY_LOT) * SUPPLY_LOT;
    const byFunds = Math.floor(availNow() / uc / SUPPLY_LOT) * SUPPLY_LOT;
    const byRoom = Math.floor((storageCap(shop) - have) / SUPPLY_LOT) * SUPPLY_LOT;
    if (byBudget < SUPPLY_LOT && (s.cooldowns[`budget:${shop.id}`] ?? 0) <= s.tick) {
      s.cooldowns[`budget:${shop.id}`] = s.tick + TICKS_PER_DAY;
      addLog(s, "warn", `📦 「${shop.name}」今天的採購預算用完了，庫存只剩 ${have} 份（下限 ${plan.min}）。要不要調高每日預算？`);
    }
    qty = Math.min(qty, byBudget, byFunds, byRoom);
    if (qty >= SUPPLY_LOT) placeOrder(s, shop, qty);
  }
}

// ───────── 客流與購買 ─────────
function runCustomers(s: MallState, time: TimeInfo, rng: Rng): number {
  const open = s.shops.filter((x) => x.closedUntilTick <= s.tick);
  if (open.length === 0) return 0;
  const diversity = new Set(s.shops.map((x) => x.category)).size;
  const fx = techFx(s.tech.done);
  const divMult = clamp(0.6 + 0.08 * diversity + fx.diversityBonus, 0.6, 2.2);
  let units = 0;
  // 品牌帶客：招商品牌的知名度替整座商場拉客
  const pull = tenantTrafficMult(s.shops.flatMap((x) => (x.mode === "lease" && x.tenant && !x.tenant.own && x.tenant.startTick <= s.tick ? [{ fame: x.tenant.fame, satisfaction: x.tenant.satisfaction, span: x.span }] : [])));

  // 附帶效益（見 shared/synergy.ts）：來客加成、餐期用餐客、順路消費
  const active = synergyKinds(s); // 效益 → 由幾種不同業態提供（遞減疊加；效益種類越多，來客加成上限越高）
  const meals = SYNERGY.mealHours.includes(time.hour) ? mealKinds(s) : 0;
  const foodShops = meals > 0 ? open.filter((x) => CATEGORY_BY_ID[x.category]?.group === "food") : [];
  const strollStack = stackFactor(active.get("stroll") ?? 0);
  const strollShops = active.has("stroll") ? open.filter((x) => synergyIdsOf(x.category).includes("stroll")) : [];

  // 多出來的客人一律排在正常客人之後才進店：只吃剩下的空位，不會擠掉原本的客人
  const extras: { p: PersonaDef; shops: Shop[]; key: string }[] = [];

  for (const p of PERSONAS) {
    const share = hourShares(p, time.offDay, siteOf(s.site))[time.hour] ?? 0;
    const daily = p.dailyBase * (time.offDay ? p.weekendMult : 1);
    const lambda =
      TRAFFIC_COMPENSATION *
      ((daily * share) / TICKS_PER_HOUR) * indexFactor(s, p) * divMult * trafficMult(s, p.id, s.tick) * personaNoise(s, p.id, s.tick) * promoTraffic(s, p.id) * govTraffic(s.govFx, dayOfTick(s.tick)) * caseTraffic(s.govCases, dayOfTick(s.tick)) * CERT_TRAFFIC ** (s.certs?.length ?? 0) * (s.raceDay === dayOfTick(s.tick) ? 1.04 : 1) * (s.sportsDay === dayOfTick(s.tick) ? 1.03 : 1) * (1 + perkMall(s.sportsPerks, dayOfTick(s.tick), !!s.hq?.cardRate)) * (s.sportsSale && dayOfTick(s.tick) <= s.sportsSale.until ? 1.1 : 1) * coopMult(s) * teamTrafficMult(s) * techTrafficMult(s.tech.done, p.id) * parkingTrafficMult(s, p.id) * pull;
    const n = rng.poisson(lambda);
    for (let i = 0; i < n; i++) {
      units += serveGroup(s, rng, p, open);
      // 簽約租戶自己的吸客力：額外多來一組客人（不從其他店分流，所以不會壓縮自營店的客流）
      const hit = lastServed as Shop | null;
      if (hit && hit.mode === "lease" && hit.tenant && !hit.tenant.own && rng.chance(TENANT_BOOST.draw - 1)) units += serveGroup(s, rng, p, open, hit);
      // 升級過的直營店同樣自己多帶客人來
      else if (hit && hit.mode === "direct" && hit.level > 1 && rng.chance((SHOP_LEVEL_DRAW[hit.level] ?? 1) - 1)) units += serveGroup(s, rng, p, open, hit);
      // 特許商品招客：持有特許的直營店偶爾多帶一組客人（沒有特許時不抽亂數，舊商場結果不變）
      if (hit && hit.mode === "direct" && s.licenses?.length) {
        const day = dayOfTick(s.tick);
        const draw = activeLicenses(s.licenses, hit.id, day).reduce((a, x) => a + LICENSE_EFFECT[x.good.kind].draw * (x.good.kind === "buzz" && day > x.held.from + AUCTION.quarterDays / 2 ? 0.5 : 1), 0);
        if (draw > 0 && rng.chance(draw)) units += serveGroup(s, rng, p, open, hit);
      }
      // 順路消費：逛零售、娛樂的客人再去歇腳的店
      const group = hit ? CATEGORY_BY_ID[hit.category]?.group : undefined;
      if (strollShops.length && (group === "retail" || group === "entertainment") && rng.chance(SYNERGY.strollChance * strollStack)) extras.push({ p, shops: strollShops, key: "stroll" });
    }
    if (meals > 0) {
      const extra = rng.poisson(lambda * SYNERGY.mealPerKind * meals);
      for (let i = 0; i < extra; i++) extras.push({ p, shops: foodShops, key: "meal" });
    }
    const drawn = rng.poisson(lambda * (synergyTrafficMult(active, p.id, time.hour, time.offDay) - 1));
    for (let i = 0; i < drawn; i++) extras.push({ p, shops: open, key: "traffic" });
  }
  // 熟客上門的機率照各客群的吸引力比例：口碑／熱度、區域人流、活動、科技、停車對該客群越有利，那群的熟客越常來（以來客量加權平均為 1，整體熟客量不變）
  const rawAppeal: Record<string, number> = {};
  let appealNum = 0;
  let appealDen = 0;
  for (const p of PERSONAS) {
    const a = indexFactor(s, p) * trafficMult(s, p.id, s.tick) * promoTraffic(s, p.id) * techTrafficMult(s.tech.done, p.id) * parkingTrafficMult(s, p.id);
    rawAppeal[p.id] = a;
    appealNum += a * p.dailyBase;
    appealDen += p.dailyBase;
  }
  const appealMean = appealDen > 0 && appealNum > 0 ? appealNum / appealDen : 1;
  const appeal: Record<string, number> = {};
  for (const id of Object.keys(rawAppeal)) appeal[id] = clamp((rawAppeal[id] ?? appealMean) / appealMean, 0.4, 2);
  units += runRegulars(s, rng, time, open, recordSale, appeal);
  // 多出來的份數不算進清潔與設備損耗（只加不減）
  for (const e of extras) extraGroup(s, rng, e.p, e.shops, e.key);
  return units;
}

/** 正在服務附帶效益多帶來的客人：照常消費，但不計滿意度與客訴（只加不減） */
let quiet = false;

/** 附帶效益多帶來的一組客人：只在指定的店裡挑，成交才記數 */
function extraGroup(s: MallState, rng: Rng, p: PersonaDef, shops: Shop[], key: string): number {
  // 只進有空位、有貨的店：多出來的客人不能變成「排不到／缺貨」拖累口碑（只加不減）
  const free = shops.filter((x) => x.served < shopCapacity(x, s) && (x.mode === "lease" || !categoryHasStock(CATEGORY_BY_ID[x.category]!) || x.stock > 0));
  if (!free.length) return 0;
  quiet = true;
  const units = serveGroup(s, rng, p, free);
  quiet = false;
  if (units > 0) {
    const tally = (s.today.synergy ??= {});
    tally[key] = (tally[key] ?? 0) + 1;
  }
  return units;
}

/** 各設施目前的當日人次（用來算這個 tick 多了幾位） */
function facilityVisitors(s: MallState, time: TimeInfo): Map<FacilityKind, number> {
  return new Map((s.facilities ?? []).map((f) => [f.kind as FacilityKind, f.today?.day === time.day ? f.today.viewers : 0]));
}

/** 設施的附帶效益：這個 tick 的人次有一部分順路到店裡消費 */
function facilitySpill(s: MallState, time: TimeInfo, rng: Rng, before: Map<FacilityKind, number>): void {
  for (const f of s.facilities ?? []) {
    const kind = f.kind as FacilityKind;
    const rule = FACILITY_SYNERGY[kind];
    if (!rule || rule.perVisitor <= 0 || f.today?.day !== time.day) continue;
    const visitors = f.today.viewers - (before.get(kind) ?? 0);
    if (visitors <= 0) continue;
    const n = rng.poisson(visitors * rule.perVisitor);
    if (n <= 0) continue;
    const shops = s.shops.filter((x) => x.closedUntilTick <= s.tick && facilityTargets(kind, x.category));
    if (!shops.length) continue;
    for (let i = 0; i < n; i++) extraGroup(s, rng, PERSONAS[rng.int(0, PERSONAS.length - 1)]!, shops, kind);
  }
}

/** 店面所在的樓層（區域）：同一個 tick 內只建一次對照表 */
const zoneCache = new WeakMap<MallState, { tick: number; n: number; map: Map<number, string> }>();
function zoneOfSlot(s: MallState, slot: number): string | undefined {
  let c = zoneCache.get(s);
  if (!c || c.tick !== s.tick || c.n !== s.slots.length) {
    c = { tick: s.tick, n: s.slots.length, map: new Map(s.slots.map((x) => [x.id, x.zone])) };
    zoneCache.set(s, c);
  }
  return c.map.get(slot);
}

function pickShop(s: MallState, rng: Rng, p: PersonaDef, shops: Shop[], withOutside: boolean, wallet = 1): Shop | null {
  const weather = weatherNow(s);
  const wealth = (p.wealth ?? 1) * wallet;
  // 同業態飽和：同一種店開到第 3 間起，客人被分流（每多一間 ×0.85），逼玩家做多樣化而不是複製最賺的店
  const copies = new Map<string, number>();
  for (const x of shops) copies.set(x.category, (copies.get(x.category) ?? 0) + 1);
  const weights = shops.map((shop) => {
    const cat = CATEGORY_BY_ID[shop.category];
    if (!cat) return 0;
    const dupF = Math.max(0.3, Math.pow(SAME_CATEGORY_DECAY, Math.max(0, (copies.get(shop.category) ?? 1) - 2)));
    // 天氣／節慶／事件的影響每天強弱不同（指數抖動），再加上每日業態雜訊；經濟能力決定「付不付得起」
    const situation = Math.pow(demandMult(s, cat.id, s.tick), effectStrength(s, cat.id, s.tick)) * categoryNoise(s, cat.id, s.tick);
    const d = (shop.span ? shopDemand(cat, shop.span, p.id) : cat.demand[p.id] ?? 0) * situation * affordability(wealth, 1, cat) * weatherZoneFactor(weather, zoneOfSlot(s, shop.slot) ?? "");
    if (d <= 0) return 0;
    const priceF = clamp(Math.exp(p.sensitivity * (1 - effectivePrice(s, shop) / cat.refPrice)), 0.15, 1.6);
    const lateF = shop.mode === "direct" && (s.cashTrouble?.days ?? 0) >= SHORTAGE.lateDays ? SHORTAGE.lateQuality : 1;
    const qualityF = (0.6 + 0.8 * shopQuality(shop) * supplierQualityFactor(s, shop.category)) * lateF;
    const queueF = 1 - 0.5 * Math.min(1, shop.served / shopCapacity(shop, s));
    const fameF = shop.tenant ? 1 + 0.004 * shop.tenant.fame : 1;
    const nameF = nameDraw(shopNameScore(shop, cat.name));
    return nameF * dupF * d * priceF * qualityF * queueF * (1 + MENU_APPEAL_WEIGHT * menuAppeal(shop, p.id)) * fameF * (shop.span ? spanDraw(shop.span, shop.category) : 1);
  });
  if (withOutside) weights.push(OUTSIDE_WEIGHT);
  const idx = rng.weighted(weights);
  if (idx < 0 || idx >= shops.length) return null;
  return shops[idx] ?? null;
}

/** 最近一組客人最後去的店（讓簽約租戶的「額外客流」不必從別家搶：品牌自己多帶來的客人） */
let lastServed: Shop | null = null;

/** 回傳這組客人買走的份數 */
function serveGroup(s: MallState, rng: Rng, p: PersonaDef, open: Shop[], forced?: Shop): number {
  lastServed = null;
  const size = rng.int(p.party[0], p.party[1]);
  const wallet = Math.exp(WALLET_SD * rng.gauss() - (WALLET_SD * WALLET_SD) / 2); // 這組客人今天手頭鬆緊
  let shop = forced ?? pickShop(s, rng, p, open, true, wallet);
  if (!shop) return 0;
  lastServed = shop;
  let cat = CATEGORY_BY_ID[shop.category];
  if (!cat) return 0;
  const stocked = categoryHasStock(cat) && shop.mode === "direct";

  if (stocked && shop.stock < 1) {
    shop.day.stockouts++;
    shop.day.missed = (shop.day.missed ?? 0) + size;
    s.today.walkouts++;
    recordSample(s, p, 0.2);
    noteGrievance(s, rng, shop, p.id, "stockout");
    // 一半的客人會改去別家
    const alt = rng.chance(0.5) ? pickShop(s, rng, p, open.filter((x) => x !== shop && (x.mode === "lease" || !categoryHasStock(CATEGORY_BY_ID[x.category]!) || x.stock > 0)), false, wallet) : null;
    if (!alt) return 0;
    shop = alt;
    lastServed = alt;
    cat = CATEGORY_BY_ID[shop.category];
    if (!cat) return 0;
  }

  const hasStock = categoryHasStock(cat) && shop.mode === "direct";
  if (shop.mode === "direct") {
    const accept = priceAcceptance(p.sensitivity, effectivePrice(s, shop) / cat.refPrice);
    if (accept < 1 && !rng.chance(accept)) {
      shop.day.priceWalks = (shop.day.priceWalks ?? 0) + 1;
      s.today.priceWalks = (s.today.priceWalks ?? 0) + 1;
      s.today.walkouts++;
      if (!quiet) recordSample(s, p, 0.35);
      return 0;
    }
  }
  const cap = shopCapacity(shop, s);
  if (shop.served >= cap) {
    shop.day.lost++;
    s.today.walkouts++;
    recordSample(s, p, 0.35);
    noteGrievance(s, rng, shop, p.id, "wait");
    return 0;
  }
  // 消費習慣：食物與零售每組實際買的份數不一定等於人數（省的合買、愛買的多帶）；隨機進位讓平均不失真
  let want = size;
  if (p.spend && categoryHasStock(cat)) {
    const x = Math.max(0.4, Math.min(2.2, p.spend.mean + p.spend.sd * rng.gauss())) * size * (shop.span ? spanBasket(shop.span) : 1);
    want = Math.max(1, Math.floor(x) + (rng.next() < x - Math.floor(x) ? 1 : 0));
  }
  const qty = Math.min(want, cap - shop.served, hasStock ? shop.stock : want);
  if (hasStock && shop.stock < Math.min(want, cap - shop.served)) shop.day.missed = (shop.day.missed ?? 0) + (Math.min(want, cap - shop.served) - Math.max(0, qty));
  if (qty < 1) return 0;
  return recordSale(s, rng, p, shop, cat, qty);
}

/** 特許商品加購：按機率多賣一件，進貨成本當場付 */
function sellLicensed(s: MallState, rng: Rng, shop: Shop, cat: CategoryDef): void {
  for (const { held, good } of activeLicenses(s.licenses, shop.id, dayOfTick(s.tick))) {
    const e = LICENSE_EFFECT[good.kind];
    if (!rng.chance(e.attach)) continue;
    const price = Math.round(cat.refPrice * e.price);
    const cost = Math.round(price * (1 - e.margin));
    const rate = consumptionRate(shop.category);
    noteSale(s, price);
    shop.day.revenue += price;
    s.today.revenue += price;
    s.totalRevenue += price;
    s.today.outTax += taxPortion(price, rate);
    s.today.purchases += cost;
    s.today.inTax += taxPortion(cost, rate);
    s.funds += price - cost;
    held.earned = (held.earned ?? 0) + price - cost;
  }
}

/** 把一筆成交記進帳：營收、庫存、統計、滿意度，以及（可能的）客訴累積。回傳份數。 */
export function recordSale(s: MallState, rng: Rng, p: PersonaDef, shop: Shop, cat: CategoryDef, qty: number): number {
  const hasStock = categoryHasStock(cat) && shop.mode === "direct";
  const revenue = qty * effectivePrice(s, shop); // 活動折扣：客人實際付的錢
  noteSale(s, revenue);
  shop.served += qty;
  shop.day.units += qty;
  shop.day.groups++;
  shop.day.revenue += revenue;
  s.today.groups++;
  s.today.units += qty;
  s.today.groupsByPersona[p.id]++;
  if (hasStock) shop.stock -= qty;

  if (shop.mode === "direct") {
    s.today.outTax += taxPortion(revenue, consumptionRate(shop.category));
    if (ROYALTY_CATEGORIES.includes(shop.category)) s.tax.monthRoyaltyBase += revenue;
    s.funds += revenue;
    s.today.revenue += revenue;
    s.totalRevenue += revenue;
    earnPoints(s, revenue); // 會員消費累積點數（負債，兌換時才算成本）
    if (s.licenses?.length) sellLicensed(s, rng, shop, cat);
    // 服務型業態沒有庫存：耗材成本受供應商價格與供貨衝擊影響（餐飲／零售的成本在進貨時已反映）
    const consumable = categoryHasStock(cat) ? 1 : consumableCostMult(s, shop.category);
    shop.day.cost = (shop.day.cost ?? 0) + Math.round(qty * cat.refPrice * cat.costRatio * consumable); // 各店損益用
    if (hasStock) s.today.stockCost = (s.today.stockCost ?? 0) + Math.round(qty * cat.refPrice * cat.costRatio);
    if (!categoryHasStock(cat)) {
      // 服務型業態沒有庫存，變動成本即時支出
      const varCost = Math.round(qty * cat.refPrice * cat.costRatio * consumable);
      s.funds -= varCost;
      s.today.purchases += varCost;
      s.today.inTax += taxPortion(varCost, CONSUMPTION_STANDARD);
    }
  } else {
    const commission = revenue * shop.commission;
    s.today.outTax += taxPortion(commission, CONSUMPTION_STANDARD);
    s.funds += commission;
    s.today.rentIncome += commission;
    s.totalRevenue += commission;
  }

  const sat = satisfaction(s, p, shop, cat.refPrice);
  if (!quiet) recordSample(s, p, sat);
  if (!quiet && sat < 0.45) {
    // 買到了但不開心：把原因記下來，累積夠了就變成客訴
    const cause: ComplaintCause | null =
      s.cleanliness < 45 ? "dirty" : s.equipment < 45 ? "facility" : shop.price > cat.refPrice * 1.25 ? "price" : shop.freshness < 40 ? "quality" : null;
    if (cause) noteGrievance(s, rng, shop, p.id, cause);
  }
  return qty;
}

function satisfaction(s: MallState, p: PersonaDef, shop: Shop, refPrice: number): number {
  const q = shopQuality(shop) * supplierQualityFactor(s, shop.category);
  const value = clamp(refPrice / effectivePrice(s, shop), 0.5, 1.5);
  const weight = 0.1 + 0.08 * p.sensitivity;
  const base = 0.16 + 0.62 * q + weight * (value - 0.5) + promoSatBonus(s) + 0.06 * menuAppeal(shop, p.id) + techFx(s.tech.done).satBonus;
  return clamp(base * (0.75 + 0.25 * (s.cleanliness / 100)) * (0.75 + 0.25 * (s.equipment / 100)), 0, 1);
}

function recordSample(s: MallState, p: PersonaDef, sat: number): void {
  s.today.satSum[p.id] += sat;
  s.today.satN[p.id]++;
  const target = sat * 100;
  if (p.index === "both") {
    nudgeIndex(s, "localRep", target, INDEX_ALPHA / 2);
    nudgeIndex(s, "touristHeat", target, INDEX_ALPHA / 2);
  } else {
    nudgeIndex(s, p.index, target, INDEX_ALPHA);
  }
}

function nudgeIndex(s: MallState, which: IndexId, target: number, alpha: number): void {
  const cur = s[which];
  let next = cur + (target - cur) * alpha;
  if (next < cur) {
    const peak = which === "localRep" ? s.peakLocal : s.peakTourist;
    const floor = Math.max(INDEX_FLOOR_ABS, INDEX_FLOOR_RATIO * peak, s.today.startIndex[which] - INDEX_MAX_DAILY_DROP);
    next = Math.max(next, Math.min(cur, floor));
  }
  next = clamp(next, 0, 100);
  s[which] = next;
  if (which === "localRep") s.peakLocal = Math.max(s.peakLocal, next);
  else s.peakTourist = Math.max(s.peakTourist, next);
}

/** 記下今天各種天氣各出現幾個 tick（日報用） */
function noteWeather(s: MallState): void {
  const w = weatherNow(s);
  const wx = (s.today.wx ??= emptyWeatherTicks());
  wx[w.kind]++;
  s.today.temp = w.temp;
}

// ───────── 維運、固定成本、故障 ─────────
function dailyFixedCost(s: MallState): number {
  let c = dailyOverhead(s) + dailyWages(s);
  return c;
}

function upkeep(s: MallState, rng: Rng, open: boolean): void {
  const fixed = dailyFixedCost(s) / TICKS_PER_DAY;
  s.funds -= fixed;
  s.today.fixed += fixed;
  if (!open) s.today.fixedClosed = (s.today.fixedClosed ?? 0) + fixed; // 打烊時段照常支出的固定成本（讓玩家看得到它花在哪）
  s.today.fixedCredit += taxPortion(dailyOverhead(s) / TICKS_PER_DAY, CONSUMPTION_STANDARD); // 水電與清潔維護的進項稅

  const fx = techFx(s.tech.done);
  // 下雨清潔需求變多：自動模式臨時加派（多付人事費），指定人數的就吃緊
  const weather = weatherNow(s).kind;
  const extra = Math.max(0, upkeepCostPerDay(s, "cleaning", weather) - upkeepCostPerDay(s, "cleaning")) / TICKS_PER_DAY;
  if (extra > 0) {
    s.funds -= extra;
    s.today.fixed += extra;
    if (!open) s.today.fixedClosed = (s.today.fixedClosed ?? 0) + extra;
    s.today.fixedCredit += taxPortion(extra, CONSUMPTION_STANDARD);
  }
  const drift = (v: number, target: number) => clamp(v + clamp(target - v, -UPKEEP.fallPerDay / TICKS_PER_DAY, UPKEEP.risePerDay / TICKS_PER_DAY), 0, 100);
  s.cleanliness = drift(s.cleanliness, upkeepTarget(s, "cleaning", weather));
  s.equipment = drift(s.equipment, upkeepTarget(s, "maintenance"));

  const breakdownP = (s.equipment < 10 ? 0.012 : s.equipment < 30 ? 0.004 : 0) * fx.breakdownMult;
  if (breakdownP > 0 && s.shops.length > 0 && rng.chance(breakdownP)) {
    const shop = s.shops[rng.int(0, s.shops.length - 1)];
    if (shop) {
      closeShop(s, shop, s.tick + 18, "設備老舊故障，搶修中（維修費 ¥30,000）");
      noteClosure(s, shop, 18);
      s.funds -= 30_000;
      s.today.repairs += 30_000;
      addLog(s, "warn", `設備老舊出狀況，「${shop.name}」暫停營業搶修（維修費 30,000）。`);
    }
  }
}

// ───────── 擴張過快的代價 ─────────
/** 同業態飽和：第 3 間起每多一間，那種店的客流權重 ×0.85 */
const SAME_CATEGORY_DECAY = 0.85;
/** 店數超過「等級撐得起的數量」時，每多一間每天口碑 −0.03（最多 −0.4） */
export function strainShopLimit(level: number): number {
  return 8 + 6 * level;
}
function expansionStrainDaily(s: MallState): void {
  // 招商出去的店由租戶自己撐，不算擴張過快
  const over = s.shops.filter((x) => x.mode !== "lease").length - strainShopLimit(s.level);
  if (over <= 0) return;
  const drop = Math.min(0.4, over * 0.03);
  for (const which of ["localRep", "touristHeat"] as const) s[which] = Math.max(INDEX_FLOOR_ABS, s[which] - drop);
}

// ───────── 日結算 ─────────
function hqRollover(s: MallState, time: TimeInfo): void {
  // 總部地租：換月時從集團庫扣
  const hq = s.hq!;
  if (hq.rentMonth !== time.month) {
    const rent = hq.rentMonth === undefined ? 0 : hqRent(hq.pref);
    if (rent > 0) {
      s.funds -= rent;
      logFlow(s, "總部地租", -rent);
      s.today.fixed += rent;
      addLog(s, "info", `總部地租 ¥${rent.toLocaleString("en-US")} 已從集團庫扣款。`);
    }
    hq.rentMonth = time.month;
  }
  // 本部沒有客人和天氣：事業日結前填入旗下過半商場的合計
  const crowd = hq.crowd;
  if (crowd) {
    s.today.groups = crowd.groups;
    s.today.groupsByPersona = { ...s.today.groupsByPersona, ...crowd.byPersona };
    const w = crowd.weather;
    if (w) {
      s.today.wx = { clear: w.hours.clear * TICKS_PER_HOUR, cloudy: w.hours.cloudy * TICKS_PER_HOUR, rain: w.hours.rain * TICKS_PER_HOUR, storm: w.hours.storm * TICKS_PER_HOUR };
      s.today.temp = w.temp;
    }
  }
  venturesDaily(s, time);
  s.reports.push(buildReport(s));
  if (s.reports.length > MAX_REPORTS) s.reports.splice(0, s.reports.length - MAX_REPORTS);
  const closedDay = s.today;
  s.today = newDayStats(time.day, { localRep: s.localRep, touristHeat: s.touristHeat });
  // 稅從集團庫付
  s.funds += s.group?.treasury ?? 0;
  if (s.group) s.group.treasury = 0;
  taxDaily(s, time, closedDay);
  shadyDaily(s, time.day, closedDay); // 集團本部：事業捷徑
  sweepHqFunds(s);
}

/** 休館中的日結：只剩維持費（地租照開帳單），口碑慢慢掉 */
function recessRollover(s: MallState, time: TimeInfo): void {
  const cost = recessDailyCost(s);
  s.funds -= cost;
  s.today.fixed += cost;
  for (const which of ["localRep", "touristHeat"] as const) if (s[which] > EXIT.repFloor) s[which] = Math.max(EXIT.repFloor, s[which] - EXIT.repDecay);
  tracked(s, "金融（保費、還款、利息）", () => financeDaily(s));
  tracked(s, "事業結算", () => venturesDaily(s, time));
  pushReport(s);
  s.valuationAnchor = mallBookValue(s);
  const closedDay = s.today;
  s.today = newDayStats(time.day, { localRep: s.localRep, touristHeat: s.touristHeat });
  tracked(s, "稅務", () => taxDaily(s, time, closedDay));
  tracked(s, "欠薪與缺工", () => shortageDaily(s));
  tracked(s, "破產程序", () => bankruptcyDaily(s));
}

function pushReport(s: MallState): void {
  const r = buildReport(s);
  s.reports.push(r);
  if (s.reports.length > MAX_REPORTS) s.reports.splice(0, s.reports.length - MAX_REPORTS);
  s.profitHist = [...(s.profitHist ?? []), Math.round(r.profit)].slice(-EXIT.profitDays);
}

function rollover(s: MallState, time: TimeInfo): void {
  if (s.recess) return recessRollover(s, time);
  // 出租店的租金每日結算
  for (const shop of s.shops) {
    if (shop.mode === "lease") {
      s.funds += shop.rent;
      s.today.rentIncome += shop.rent;
      s.today.outTax += taxPortion(shop.rent, CONSUMPTION_STANDARD);
      s.totalRevenue += shop.rent;
    }
  }
  // 整天沒人上門：口碑慢慢被淡忘
  if (s.today.groups === 0 && s.shops.length > 0) {
    for (const which of ["localRep", "touristHeat"] as const) {
      const peak = which === "localRep" ? s.peakLocal : s.peakTourist;
      const floor = Math.max(INDEX_FLOOR_ABS, INDEX_FLOOR_RATIO * peak, s.today.startIndex[which] - INDEX_MAX_DAILY_DROP);
      s[which] = Math.max(floor, s[which] - 1.5);
    }
  }

  expansionStrainDaily(s); // 店開得比等級撐得起的多：口碑慢慢鬆動
  promoFatigueDaily(s); // 促銷疲勞慢慢消退
  workshopDaily(s); // 菜單新鮮度退流行、招牌帶來口碑
  techDaily(s); // 科技帶來的口碑、AI 副手自動更新菜單
  syncWorkshop(s);
  tracked(s, "會員兌換", () => membersDaily(s)); // 會員：新入會、兌換點數（成本）、點數失效、升級
  tracked(s, "REIT 租金", () => reitDaily(s)); // REIT：售後租回的租金（算進今天的日報）
  tracked(s, "金融（保費、還款、利息）", () => financeDaily(s)); // 金融：營業中斷險保費與理賠、貸款還款與逾期、重整（利息與理賠要算進今天的日報）
  tracked(s, "事業結算", () => venturesDaily(s, time)); // 事業：營收與成本進今天的日報（要在日報之前）
  tracked(s, "政府案件", () => govDaily(s, time.day)); // 要在事業結算之後
  tracked(s, "熟客", () => regularsDaily(s)); // 熟客：久沒上門的漸漸疏遠、老主顧帶來口碑、意見與人生大事
  generateDailyReviews(s); // 今天客人的感受 → 幾則線上評價（先於日報，才算得進去）
  pushReport(s);

  tracked(s, "目標與任務獎勵", () => metaDaily(s, time)); // 目標驗收、團隊事件、成就與線索（也在各店當日統計重置之前）
  tracked(s, "招商結算", () => leasingDaily(s)); // 招商：新品牌來洽談、租戶滿意度、續約（要在各店當日統計重置之前）
  tracked(s, "設施結算", () => facilityDaily(s)); // 設施：設備損耗、營運商租金與滿意度、新營運商上門
  checkLevelUp(s);
  tracked(s, "巡店", () => patrolDaily(s)); // 巡店：沒處理的問題造成影響、惡化、冒出新問題
  tracked(s, "法務與保險費", () => legalDaily(s)); // 保險費、管理不善的商場可能收到請求書（要在各店當日統計重置之前）
  inventoryDaily(s); // 日均銷量、放太久的貨會壞（要在各店當日統計重置之前）
  s.valuationAnchor = mallBookValue(s); // 股權估值的收盤錨點（隔天價格最多從這裡浮動 ±PRICE_DAILY_BAND）
  for (const shop of s.shops) {
    shop.day = newShopDayStats();
    shop.spentToday = 0;
    // 新鮮感慢慢退流行：需要玩家換菜單／做活動才補得回來
    shop.freshness = Math.max(FRESHNESS_FLOOR, shop.freshness - FRESHNESS_DECAY_PER_DAY);
  }
  const closedDay = s.today;
  s.today = newDayStats(time.day, { localRep: s.localRep, touristHeat: s.touristHeat });
  tracked(s, "災害", () => disasterDaily(s, time.day)); // 區域災害（大型天災與大雪、強颱；位置功能關閉時什麼都不做）
  tracked(s, "稅務", () => taxDaily(s, time, closedDay)); // 稅務：累積損益、依日曆開帳單、到期自動扣款
  tracked(s, "暗潮", () => shadyDaily(s, time.day, closedDay)); // 暗潮：短報、稅務調查、走私查扣（要在稅務之後）
  tracked(s, "欠薪與缺工", () => shortageDaily(s));
  tracked(s, "破產程序", () => bankruptcyDaily(s)); // 破產程序：支付不能的監看、預告、再生、清算、歇業（要在日報與稅務之後）
}

function checkLevelUp(s: MallState): void {
  const avg = (s.localRep + s.touristHeat) / 2;
  for (;;) {
    const next = LEVELS.find((l) => l.level === s.level + 1);
    if (!next || s.totalRevenue < next.minRevenue || avg < next.minIndexAvg) return;
    s.level = next.level;
    addLog(s, "info", `商場升到 Lv.${s.level}！新的區域與業態開放了。`);
  }
}
