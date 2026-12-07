import { noteChainDay } from "./chainStore";
import {
  CANDIDATE_MAX,
  CANDIDATE_TTL,
  CATEGORIES,
  CATEGORY_BY_ID,
  COUNTER_STEPS,
  FITOUT_TICKS,
  INVITE_DELAY,
  INVITE_FAME_MULT,
  INVITE_CHOICES,
  EARLY_INVITE_FAME_MULT,
  PASSIVE_LEASE_LEVEL,
  passiveLeaseEnabled,
  LEASE_BURDEN_OK,
  inviteFee,
  slotSpan,
  TAKEOVER_INVITE_RATE,
  LEGACY_DAYS,
  legacyTicksRate,
  legacyFor,
  footprintOf,
  leaseLockDays,
  leaseSpanMult,
  openPlanEnabled,
  SPANS,
  type Span,
  LEASE_TERMS,
  LOW_SAT,
  LOW_SAT_DAYS,
  MAX_LEASE_LOG,
  MAX_SHOP_LEVEL,
  RENEW_EARLY_DAYS, RENEWAL_TTL,
  TENANT_UPGRADE,
  TERMINATE_PENALTY,
  UPGRADE_TICKS,
  TICKS_PER_DAY,
  applyResize,
  planResize,
  baselineRevenue,
  brandName,
  brandsOfCategory,
  isCategoryAvailable,
  isZoneUnlocked,
  leaseEnabled,
  leaseRemainingRent,
  tenantStrikes,
  marketRent,
  capLeaseOffer,
  techFx,
  type CategoryDef,
  isLiveSlot,
  type MallState,
  type Shop,
  type Tenant,
  type TenantCandidate,
} from "@coidle/shared";
import { applyIndexDelta } from "./events";
import type { GuestResult } from "./guests";
import { createRng, hash32, type Rng } from "./rng";
import { bump } from "./meta";
import { flavor } from "./flavor";
import { addLog, nextId } from "./state";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;

export function newLeasingState(startTick: number) {
  return { candidates: [] as TenantCandidate[], renewals: [], nextAt: startTick + 2 * TICKS_PER_DAY, log: [] as { tick: number; text: string }[] };
}

function logLease(s: MallState, text: string): void {
  s.leasing.log.unshift({ tick: s.tick, text });
  if (s.leasing.log.length > MAX_LEASE_LOG) s.leasing.log.length = MAX_LEASE_LOG;
  addLog(s, "info", `🏪 ${text}`);
}

/** 這個大小放得下的空店面（1 格＝所有空店面；大店要同區有相鄰空格） */
export function fitSlots(s: MallState, zone: string, span: Span): number[] {
  const free = emptySlots(s, zone);
  return span === 1 ? free : free.filter((id) => planResize(s, id, span).ok);
}

function emptySlots(s: MallState, zone: string): number[] {
  return s.slots.filter((x) => x.zone === zone && isLiveSlot(x) && !x.shopId && !s.builds.some((b) => b.slot === x.id) && isZoneUnlocked(s, x.zone)).map((x) => x.id);
}

// ───────── 候選品牌 ─────────
function makeCandidate(s: MallState, rng: Rng, forCategory?: string, wantSpan: Span = 1, takeover = false): TenantCandidate | null {
  const cats = CATEGORIES.filter((c) => isCategoryAvailable(s, c.id) && (takeover || fitSlots(s, c.zone, wantSpan).length > 0) && (forCategory === undefined || c.id === forCategory));
  if (cats.length === 0) return null;
  const have = new Set(s.shops.map((x) => x.category));
  const pending = new Set(s.leasing.candidates.map((c) => c.category));
  const weights = cats.map((c) => (pending.has(c.id) ? 0.2 : have.has(c.id) ? 1 : 2.5));
  const cat = cats[rng.weighted(weights)] as CategoryDef | undefined;
  if (!cat) return null;
  const invited = forCategory !== undefined;
  // 大店（樓層空地化開了才有）：被動上門的品牌，業態預設是大店的、同區放得下，有四成想開大店
  let span: Span = wantSpan;
  if (!invited && openPlanEnabled(s) && footprintOf(cat).default === 2 && fitSlots(s, cat.zone, 2).length > 0 && rng.chance(0.4)) span = 2;
  const fx = techFx(s.tech.done);
  const taken = new Set([...s.shops.map((x) => x.name), ...s.leasing.candidates.map((c) => c.brand), ...s.builds.map((x) => x.name ?? "")]);
  // 品牌目錄裡這個業態還沒進駐本商場的品牌：七成機率從裡面挑（連鎖品牌，知名度與品質依目錄）
  const catalog = brandsOfCategory(cat.id).filter((x) => !taken.has(x.name));
  const fromCatalog = catalog.length > 0 && rng.chance(0.7) ? catalog[rng.int(0, catalog.length - 1)]! : null;
  const rawFame = fromCatalog ? fromCatalog.fame : clamp(Math.round(20 + rng.next() * 70), 0, 100);
  const fame = invited ? Math.round(rawFame * (s.level < PASSIVE_LEASE_LEVEL ? EARLY_INVITE_FAME_MULT : INVITE_FAME_MULT)) : rawFame;
  const quality = fromCatalog
    ? Math.round(clamp(fromCatalog.quality + fx.candidateQuality, 0.5, 0.95) * 100) / 100
    : Math.round(clamp(0.5 + rng.next() * 0.35 + fx.candidateQuality + s.level * 0.01, 0.5, 0.95) * 100) / 100;
  const rent = Math.max(1000, Math.round((marketRent(cat.id) * leaseSpanMult(span, cat.id) * (1.15 - 0.35 * (fame / 100)) * (0.9 + 0.2 * rng.next())) / 100) * 100);
  let brand = fromCatalog?.name ?? "";
  let blurb: string | undefined = fromCatalog?.blurb;
  // 內容池裡有 AI 想的品牌名時，一半的機率用它（池子是空的就完全不動亂數，結果和以前一樣）
  const pool = fromCatalog ? [] : (flavor().brands?.(cat.id) ?? []).filter((b) => !taken.has(b.name));
  if (fromCatalog) {
    // 已從品牌目錄決定
  } else if (pool.length > 0 && rng.chance(0.5)) {
    const pick = pool[rng.int(0, pool.length - 1)]!;
    brand = pick.name;
    blurb = pick.blurb;
  } else {
    for (let i = 0; i < 12; i++) {
      brand = brandName(cat.group, rng.int(0, 999), rng.int(0, 999));
      if (!taken.has(brand)) break;
    }
  }
  if (taken.has(brand)) return null;
  const offer = {
    id: nextId(s, "tc"),
    brand,
    ...(blurb ? { blurb } : {}),
    category: cat.id,
    quality,
    fame,
    rent,
    commission: Math.round((0.08 + 0.06 * rng.next()) * 100) / 100,
    termDays: LEASE_TERMS[rng.int(0, LEASE_TERMS.length - 1)]!,
    eagerness: Math.round((0.3 + rng.next() * 0.6) * 100) / 100,
    createdTick: s.tick,
    expireTick: s.tick + CANDIDATE_TTL,
    countered: false,
    ...(invited ? { invited: true } : {}),
    ...(span > 1 ? { span } : {}),
  };
  return { ...offer, ...capLeaseOffer(cat.id, offer.rent, offer.commission, span) };
}

/** 主動招商：付洽談費邀請某業態的品牌，約 1.5 遊戲日後才有回覆（變成候選品牌） */
/** 可以被招商接手的直營店 */
function takeoverShop(s: MallState, shopId: string): Shop | null {
  const shop = s.shops.find((x) => x.id === shopId);
  return shop && shop.mode === "direct" ? shop : null;
}

export function inviteTenant(s: MallState, category: string, spanIn?: number, shopId?: string): GuestResult {
  if (!leaseEnabled(s)) return { ok: false, error: "招商功能尚未開放" };
  const target = shopId === undefined ? null : takeoverShop(s, shopId);
  if (shopId !== undefined && !target) return { ok: false, error: "只有直營店可以改招商" };
  if (target && s.builds.some((b) => b.shopId === target.id)) return { ok: false, error: "施工中的店不能招商" };
  if (target) {
    category = target.category;
    spanIn = target.span ?? 1;
  }
  const cat = CATEGORY_BY_ID[category];
  const invites = (s.leasing.invites ??= []);
  if (!cat || cat.facility || !isCategoryAvailable(s, cat.id)) return { ok: false, error: "這個業態還不能招商" };
  const span: Span = spanIn === undefined ? 1 : (spanIn as Span);
  if (span !== 1 && !target) {
    if (!openPlanEnabled(s)) return { ok: false, error: "大店尚未開放" };
    if (!SPANS.includes(span) || !footprintOf(cat).options.includes(span)) return { ok: false, error: "這個業態不能開這個大小" };
  }
  if (!target && emptySlots(s, cat.zone).length === 0) return { ok: false, error: "這個區域沒有空店面了" };
  if (!target && fitSlots(s, cat.zone, span).length === 0) return { ok: false, error: "這個區域放不下大店（要有相鄰的空格，且版面還能再併）" };
  if (invites.some((i) => i.category === cat.id)) return { ok: false, error: "這個業態已經發出邀約了" };
  if (s.leasing.candidates.some((c) => c.category === cat.id)) return { ok: false, error: "已經有這個業態的品牌在洽談了" };
  const reuse = !target && emptySlots(s, cat.zone).some((id) => legacyFor(s.slots[id], cat.id, span));
  const fee = target || reuse ? Math.round((inviteFee(cat.id, span, s.level) * TAKEOVER_INVITE_RATE) / 1000) * 1000 : inviteFee(cat.id, span, s.level);
  if (s.funds < fee) return { ok: false, error: `資金不足（洽談費 ${money(fee)}）` };
  s.funds -= fee;
  s.today.repairs += fee;
  invites.push({ id: nextId(s, "iv"), category: cat.id, fee, createdTick: s.tick, readyTick: s.tick + INVITE_DELAY, ...(span > 1 ? { span } : {}), ...(target ? { takeover: target.id } : {}) });
  logLease(s, `付洽談費 ${money(fee)}，向${cat.name}品牌發出${span > 1 ? `${span} 格大店的` : ""}招商邀約。`);
  return { ok: true, note: `已發出邀約，約 1.5 天後會有最多 ${INVITE_CHOICES} 家回覆` };
}

// ───────── 玩家操作 ─────────
export function signTenant(s: MallState, candidateId: string, slotId?: number): GuestResult {
  if (!leaseEnabled(s)) return { ok: false, error: "招商功能尚未開放" };
  const c = s.leasing.candidates.find((x) => x.id === candidateId);
  const cat = c && CATEGORY_BY_ID[c.category];
  if (!c || !cat) return { ok: false, error: "這個品牌已經不在洽談名單了" };
  const span: Span = c.span ?? 1;
  const old = c.takeover ? takeoverShop(s, c.takeover) : null;
  if (c.takeover && (!old || old.category !== c.category || (old.span ?? 1) !== span)) return { ok: false, error: "原本要接手的店已經不在了" };
  if (old && (s.builds.some((b) => b.shopId === old.id) || s.workshop.jobs.some((j) => j.shopId === old.id))) return { ok: false, error: "這間店正在施工或研發，完成後才能交給租戶" };
  const free = old ? [old.slot] : fitSlots(s, cat.zone, span);
  const preferred = free.find((x) => legacyFor(s.slots[x], c.category, span));
  const slot = old ? free[0] : slotId === undefined ? (preferred ?? free[0]) : free.find((x) => x === slotId);
  if (slot === undefined) return { ok: false, error: span > 1 ? "這個區域放不下大店了（要有相鄰的空格，且版面還能再併）" : "這個區域沒有空店面了" };
  if (old) {
    // 原店收攤、格子（含大店併掉的格）原封不動交給租戶裝修
    s.slots[slot]!.shopId = null;
    s.shops = s.shops.filter((x) => x.id !== old.id);
  }
  const legacy = old ? null : legacyFor(s.slots[slot], c.category, span);
  if (!old) {
    delete s.slots[slot]!.legacy;
    applyResize(s, slot, span, planResize(s, slot, span)); // 空格調成租戶要的大小
  }
  const start = s.tick + (legacy ? Math.round(FITOUT_TICKS * legacyTicksRate(legacy)) : FITOUT_TICKS);
  const tenant: Tenant = {
    brand: c.brand,
    quality: c.quality,
    fame: c.fame,
    rent: c.rent,
    commission: c.commission,
    startTick: start,
    endTick: start + c.termDays * TICKS_PER_DAY,
    lockEndTick: start + leaseLockDays(c.termDays) * TICKS_PER_DAY,
    satisfaction: 60,
    lowDays: 0,
    // 房東出過錢的部分記下來（之後解約接手時用）
    paidLevel: old ? old.level : legacy ? (legacy.paid ?? legacy.level) : 1,
    ...(old || (legacy && !legacy.tenantBuilt) ? { playerBuilt: true } : {}),
  };
  s.builds.push({ id: nextId(s, "bld"), kind: "open", slot, category: c.category, completeTick: start, startTick: s.tick, cost: 0, tenant, ...(old ? { level: old.level } : legacy ? { level: legacy.level, legacy } : {}) });
  // 同一次邀約只能挑一家：其他兩家一起離開
  s.leasing.candidates = s.leasing.candidates.filter((x) => x.id !== c.id && (!c.group || x.group !== c.group));
  bump(s, "tenants");
  logLease(s, `與「${c.brand}」（${cat.name}）簽下 ${c.termDays} 天租約：每日租金 ${money(c.rent)}、抽成 ${Math.round(c.commission * 100)}%。`);
  maybeAsk(s, c, start);
  return { ok: true, note: `簽約完成，「${c.brand}」開始裝修` };
}

/** 答應請求的滿意度加成（之後照常每天往目標值靠，影響只在開幕初期，不動租金） */
export const ASK_SAT = 8;

/** 一半的簽約會在裝修期間提一個小請求（用固定雜湊決定，不動亂數序列） */
function maybeAsk(s: MallState, c: TenantCandidate, deadlineTick: number): void {
  const h = hash32(s.seed ^ 0x6a5c, s.tick + c.id.length * 313 + c.rent);
  if (h % 2 !== 0) return;
  const kind = (["sign", "storage", "opening"] as const)[(h >>> 3) % 3]!;
  (s.leasing.asks ??= []).push({ id: nextId(s, "ask"), brand: c.brand, kind, cost: c.rent * 2, deadlineTick });
}

export function resolveTenantAsk(s: MallState, id: string, accept: boolean): GuestResult {
  const a = s.leasing.asks?.find((x) => x.id === id);
  const t = a && (s.builds.find((b) => b.tenant?.brand === a.brand)?.tenant ?? s.shops.find((x) => x.tenant?.brand === a.brand)?.tenant);
  if (!a || !t || a.deadlineTick < s.tick) return { ok: false, error: "這個請求已經過期了" };
  if (accept && s.funds < a.cost) return { ok: false, error: `資金不足（${money(a.cost)}）` };
  s.leasing.asks = s.leasing.asks!.filter((x) => x.id !== id);
  if (!accept) return { ok: true, note: "回絕了" };
  s.funds -= a.cost;
  s.today.repairs += a.cost;
  t.satisfaction = Math.min(100, t.satisfaction + ASK_SAT);
  logLease(s, `答應「${a.brand}」的請求（花 ${money(a.cost)}），對方很滿意。`);
  return { ok: true, note: "答應了" };
}

/** 還價：把租金加 10–30%。越想進駐的品牌越可能答應；不答應就轉身離開。只能還一次。 */
export function counterTenant(s: MallState, candidateId: string, mult: number): GuestResult {
  if (!leaseEnabled(s)) return { ok: false, error: "招商功能尚未開放" };
  const c = s.leasing.candidates.find((x) => x.id === candidateId);
  if (!c) return { ok: false, error: "這個品牌已經不在洽談名單了" };
  if (c.countered) return { ok: false, error: "已經還過價了，只能還一次" };
  if (!(COUNTER_STEPS as readonly number[]).includes(mult)) return { ok: false, error: "還價幅度無效" };
  c.countered = true;
  const p = clamp(c.eagerness * 1.15 - (mult - 1) * 2.2 + 0.2, 0.05, 0.95);
  const roll = (hash32(s.seed ^ 0x2c1b, s.tick + candidateId.length * 977 + Math.round(mult * 100)) % 1000) / 1000;
  if (roll < p) {
    c.rent = Math.round((c.rent * mult) / 100) * 100;
    return { ok: true, note: `「${c.brand}」答應了，租金調到每日 ${money(c.rent)}` };
  }
  s.leasing.candidates = s.leasing.candidates.filter((x) => x.id !== c.id);
  logLease(s, `「${c.brand}」覺得租金太高，轉身去找別的商場了。`);
  return { ok: true, note: `「${c.brand}」不接受，離開了` };
}

export function declineTenant(s: MallState, candidateId: string): GuestResult {
  const c = s.leasing.candidates.find((x) => x.id === candidateId);
  if (!c) return { ok: false, error: "這個品牌已經不在洽談名單了" };
  s.leasing.candidates = s.leasing.candidates.filter((x) => x.id !== c.id);
  return { ok: true, note: `婉拒了「${c.brand}」` };
}

/** 清掉舊裝潢：大店併掉的格子還回樓板 */
export function dropLegacy(s: MallState, slotId: number): void {
  const slot = s.slots[slotId];
  if (!slot?.legacy) return;
  delete slot.legacy;
  if (!slot.shopId && !s.builds.some((b) => b.slot === slotId) && slotSpan(slot) > 1) {
    const rp = planResize(s, slotId, 1);
    if (rp.ok) applyResize(s, slotId, 1, rp);
  }
}

export function vacate(s: MallState, shop: Shop): void {
  const slot = s.slots[shop.slot];
  if (slot) {
    slot.shopId = null;
    // 內裝留著一陣子（含大店的 2 格），同業態重開可以沿用
    const t = shop.mode === "lease" ? shop.tenant : null;
    const paid = t ? Math.min(shop.level, t.paidLevel ?? (t.own ? shop.level : 1)) : shop.level;
    slot.legacy = {
      category: shop.category,
      level: shop.level,
      expireTick: s.tick + LEGACY_DAYS * TICKS_PER_DAY,
      ...(paid < shop.level ? { paid } : {}),
      ...(t ? { fromLease: true } : {}),
      ...(t && !t.own && !t.playerBuilt ? { tenantBuilt: true } : {}),
    };
  }
  s.shops = s.shops.filter((x) => x.id !== shop.id);
  s.workshop.jobs = s.workshop.jobs.filter((j) => j.shopId !== shop.id);
}

export function terminateLease(s: MallState, shopId: string): GuestResult {
  const shop = s.shops.find((x) => x.id === shopId);
  if (!shop || shop.mode !== "lease") return { ok: false, error: "這間店不是出租中的店" };
  const t = shop.tenant;
  // 租戶負評太多或出事：不受鎖定期限制，也不用付違約金
  const breach = !!t && !t.own && tenantStrikes(t, s.tick).breach;
  if (t && !t.own && !breach && t.lockEndTick !== undefined && s.tick < t.lockEndTick) {
    return { ok: false, error: `簽約鎖定期內不能解約，還要 ${Math.ceil((t.lockEndTick - s.tick) / TICKS_PER_DAY)} 天` };
  }
  const penalty = t && !breach ? Math.round(leaseRemainingRent(t.rent, t.endTick, s.tick) * TERMINATE_PENALTY) : 0;
  if (s.funds < penalty) return { ok: false, error: `資金不足（違約金 ${money(penalty)}）` };
  s.funds -= penalty;
  s.today.repairs += penalty;
  s.leasing.renewals = s.leasing.renewals.filter((r) => r.shopId !== shopId);
  vacate(s, shop);
  logLease(s, `提前解除與「${t?.brand ?? shop.name}」的租約${breach ? "（對方負評／糾紛過多，免付違約金）" : ""}${penalty > 0 ? `，付違約金 ${money(penalty)}` : ""}，店面空出來了。`);
  return { ok: true, note: "已解約" };
}

export function resolveRenewal(s: MallState, uid: string, action: "renew" | "raise" | "release"): GuestResult {
  const r = s.leasing.renewals.find((x) => x.uid === uid);
  const shop = r && s.shops.find((x) => x.id === r.shopId);
  const t = shop?.tenant;
  if (!r || !shop || !t) return { ok: false, error: "這份續約已經處理過了" };
  s.leasing.renewals = s.leasing.renewals.filter((x) => x.uid !== uid);
  // 還沒到期：先記下結果，原租期走完才生效
  if (t.endTick > s.tick) {
    const leave = action === "release" || (action === "raise" && t.satisfaction < 65);
    const rent = action === "raise" ? Math.round((r.rent * 1.1) / 100) * 100 : r.rent;
    t.next = leave ? { rent: t.rent, termDays: 0, leave: true } : { rent, termDays: r.termDays };
    const note = !leave ? "續約完成，原租期結束後生效" : action === "raise" ? `「${t.brand}」不接受加租，租約到期後搬走` : "不續約，做到租約到期";
    logLease(s, leave ? `「${t.brand}」${action === "raise" ? "不接受加租" : "確定不續約"}，做到租約到期就搬走。` : `與「${t.brand}」提前續約 ${r.termDays} 天，原租期結束後每日租金 ${money(rent)}。`);
    return { ok: true, note };
  }
  if (action === "release") {
    vacate(s, shop);
    logLease(s, `不再與「${t.brand}」續約，店面空出來了。`);
    return { ok: true, note: "不續約" };
  }
  if (action === "raise") {
    // 要求加租 10%：滿意度夠高才肯，不然乾脆走人
    if (t.satisfaction < 65) {
      vacate(s, shop);
      logLease(s, `「${t.brand}」不接受加租，搬走了。`);
      return { ok: true, note: `「${t.brand}」不接受加租，搬走了` };
    }
    t.rent = Math.round((r.rent * 1.1) / 100) * 100;
  } else {
    t.rent = r.rent;
  }
  t.startTick = s.tick;
  t.endTick = s.tick + r.termDays * TICKS_PER_DAY;
  shop.rent = t.rent;
  logLease(s, `與「${t.brand}」續約 ${r.termDays} 天，每日租金 ${money(t.rent)}。`);
  return { ok: true, note: "續約完成" };
}

// ───────── 每日 ─────────
/** 租戶今天的滿意度目標：有沒有客人、租金會不會太重、館內環境、整體口碑 */
export function tenantTarget(s: MallState, shop: Shop, t: Tenant): number {
  const base = baselineRevenue(shop.category) * leaseSpanMult(shop.span, shop.category);
  const rev = shop.day.revenue;
  const traffic = base > 0 ? clamp((rev / (base * 0.8) - 1) * 20, -25, 20) : 0;
  const burden = rev > 0 ? (t.rent + t.commission * rev) / rev : 1;
  const burdenTerm = -clamp((burden - LEASE_BURDEN_OK) * 60, 0, 60);
  const env = (s.cleanliness - 60) * 0.15 + (s.equipment - 60) * 0.1 + ((s.localRep + s.touristHeat) / 2 - 50) * 0.2;
  return clamp(55 + traffic + burdenTerm + env + techFx(s.tech.done).tenantSat, 0, 100);
}

/** 租戶看到客人超過容量，會自己出錢把店面翻新升級（房東不用管，但每日租金會上調） */
function tenantSelfUpgrade(s: MallState, shop: Shop, t: Tenant): void {
  const U = TENANT_UPGRADE;
  const seen = shop.day.groups + shop.day.lost;
  const over = shop.day.lost >= U.minLost && seen > 0 && shop.day.lost / seen >= U.overRatio;
  t.overDays = over ? (t.overDays ?? 0) + 1 : Math.max(0, (t.overDays ?? 0) - 1);
  if (t.overDays < U.days || shop.level >= MAX_SHOP_LEVEL || t.next?.leave) return;
  const endTick = t.endTick + (t.next?.termDays ?? 0) * TICKS_PER_DAY; // 提前續約的租期也算
  // 自己出租的店（匿名租戶）沒有滿意度與租約的限制：客人多到排不下，租戶就自己翻新
  if (!t.own && (t.satisfaction < U.minSat || endTick - s.tick < U.minTermDays * TICKS_PER_DAY)) return;
  if (s.builds.some((b) => b.kind === "upgrade" && b.shopId === shop.id)) return;
  t.overDays = 0;
  if (t.own) t.paidLevel ??= shop.level;
  s.builds.push({ id: nextId(s, "bld"), kind: "upgrade", slot: shop.slot, shopId: shop.id, completeTick: s.tick + UPGRADE_TICKS, startTick: s.tick, cost: 0 });
  const before = t.rent;
  t.rent = Math.round((t.rent * (1 + U.rentUp)) / 100) * 100;
  if (t.own) shop.rent = t.rent;
  if (t.next && !t.next.leave) t.next.rent = Math.round((t.next.rent * (1 + U.rentUp)) / 100) * 100;
  logLease(s, `「${t.brand}」客人多到忙不過來，自己出錢翻新擴編（Lv.${shop.level}→Lv.${shop.level + 1}），每日租金 ${money(before)}→${money(t.rent)}。`);
}

/** 邀約最快多久後可能有回音（遊戲 tick）；之後每個 tick 有固定機率回覆，最晚 INVITE_DELAY 一定回覆 */
export const INVITE_MIN_DELAY = Math.round(0.2 * TICKS_PER_DAY);
export const INVITE_TICK_CHANCE = 0.012;

/** 處理回音：到期（或 early 抽中）的邀約變成候選品牌；沒有空店面或找不到品牌就退洽談費 */
function resolveInvites(s: MallState, early: boolean): void {
  const L = s.leasing;
  if (!L.invites || L.invites.length === 0) return;
  for (const iv of L.invites.slice()) {
    // 店面已經租掉或蓋滿：招商結束，邀約立刻撤掉並退費，不用掛到期限
    const zone = CATEGORY_BY_ID[iv.category]?.zone;
    const gone = iv.takeover ? takeoverShop(s, iv.takeover)?.category !== iv.category : !!zone && fitSlots(s, zone, (iv.span ?? 1) as Span).length === 0;
    if (gone) {
      L.invites = L.invites.filter((x) => x.id !== iv.id);
      s.funds += iv.fee;
      s.today.repairs -= iv.fee;
      logLease(s, `${CATEGORY_BY_ID[iv.category]!.name}的區域已經沒有可用店面，邀約取消，洽談費 ${money(iv.fee)} 已退回。`);
      continue;
    }
    if (iv.readyTick > s.tick) {
      if (!early || s.tick < iv.createdTick + INVITE_MIN_DELAY) continue;
      if (createRng(hash32(s.seed ^ 0x3c11, s.tick + iv.id.length * 977)).next() >= INVITE_TICK_CHANCE) continue;
    }
    L.invites = L.invites.filter((x) => x.id !== iv.id);
    // 一次邀約最多回 3 家，玩家挑 1 家（撞名時 makeCandidate 回 null，所以多試幾次）
    const rng = createRng(hash32(s.seed ^ 0x7a31, s.tick + iv.id.length * 131));
    const replies: TenantCandidate[] = [];
    for (let i = 0; i < 12 && replies.length < INVITE_CHOICES; i++) {
      const c = makeCandidate(s, rng, iv.category, iv.span ?? 1, !!iv.takeover);
      if (!c) continue;
      if (iv.takeover) c.takeover = iv.takeover;
      c.group = iv.id;
      replies.push(c);
      L.candidates.push(c); // 先放進名單，下一家才不會撞名
    }
    const name = CATEGORY_BY_ID[iv.category]?.name ?? "";
    if (replies.length > 0) {
      logLease(s, `收到邀約的回音：${replies.map((c) => `「${c.brand}」`).join("、")}（${name}）想進駐，挑一家簽約。`);
    } else {
      s.funds += iv.fee;
      s.today.repairs -= iv.fee;
      logLease(s, `${name}的邀約沒有品牌回覆（店面已滿或品牌用完），洽談費 ${money(iv.fee)} 已退回。`);
    }
  }
}

/** 被動上門的新品牌：到了 nextAt 就來，不必等日結算 */
function passiveArrival(s: MallState, rng: ReturnType<typeof createRng>): void {
  const L = s.leasing;
  if (s.tick < L.nextAt || !passiveLeaseEnabled(s)) return;
  L.nextAt = s.tick + Math.round(TICKS_PER_DAY * (0.8 + rng.next() * 1.6));
  // 同一次邀約的幾家只算一個名額，才不會擠掉主動上門的品牌
  if (new Set(L.candidates.map((c) => c.group ?? c.id)).size < CANDIDATE_MAX) {
    const c = makeCandidate(s, rng);
    if (c) {
      L.candidates.push(c);
      logLease(s, `新品牌「${c.brand}」（${CATEGORY_BY_ID[c.category]?.name}）想進駐，來洽談了。`);
    }
  }
}

/** 每個 tick 呼叫：邀約的回音與新品牌隨時可能出現，不必等到日結算或期限最後一刻 */
export function leasingTick(s: MallState): void {
  if (!leaseEnabled(s)) return;
  resolveInvites(s, true);
  // 要接手的店不在了（歇業、改建）：那幾家跟著離開
  s.leasing.candidates = s.leasing.candidates.filter((c) => !c.takeover || takeoverShop(s, c.takeover)?.category === c.category);
  if (s.tick >= s.leasing.nextAt) passiveArrival(s, createRng(hash32(s.seed ^ 0x51d8, s.tick)));
}

/** 日結算（要在各店的當日統計重置之前呼叫） */
export function leasingDaily(s: MallState): void {
  if (!leaseEnabled(s)) return;
  const rng = createRng(hash32(s.seed ^ 0x51d7, s.tick));
  const L = s.leasing;
  L.candidates = L.candidates.filter((c) => c.expireTick > s.tick);
  if (L.asks) L.asks = L.asks.filter((a) => a.deadlineTick >= s.tick);

  // 主動邀約：最晚到期限一定回覆（平常每個 tick 就有機率提早回覆，見 leasingTick）
  resolveInvites(s, false);
  passiveArrival(s, rng);

  let fameIdx = 0;
  for (const shop of s.shops.slice()) {
    const t = shop.tenant;
    if (shop.mode === "lease" && t?.chain) noteChainDay(s, shop, t);
    if (shop.mode === "lease" && t?.own) tenantSelfUpgrade(s, shop, t);
    if (shop.mode !== "lease" || !t || t.own || t.startTick > s.tick) continue;
    t.satisfaction = Math.round((t.satisfaction * 0.8 + tenantTarget(s, shop, t) * 0.2) * 10) / 10;
    t.lowDays = t.satisfaction < LOW_SAT ? t.lowDays + 1 : Math.max(0, t.lowDays - 1);
    fameIdx += (t.fame / 100) * 0.02;
    if (!t.chain) tenantSelfUpgrade(s, shop, t); // 進駐店的條件只能重新議價
    if (t.lowDays >= LOW_SAT_DAYS) {
      vacate(s, shop);
      applyIndexDelta(s, "localRep", -0.3);
      s.leasing.renewals = s.leasing.renewals.filter((r) => r.shopId !== shop.id);
      logLease(s, `「${t.brand}」對經營環境很不滿意，提前撤櫃了！（口碑小幅下滑）`);
      if (s.today.systemNotes.length < 8) s.today.systemNotes.push(`租戶「${t.brand}」撤櫃`);
      continue;
    }
    // 提前續約談好的結果：原租期走完才生效
    if (t.next && t.endTick <= s.tick) {
      const next = t.next;
      delete t.next;
      if (next.leave) {
        vacate(s, shop);
        logLease(s, `「${t.brand}」租約到期，搬走了。`);
        continue;
      }
      t.startTick = t.endTick;
      t.endTick += next.termDays * TICKS_PER_DAY;
      t.rent = next.rent;
      shop.rent = next.rent;
      if (next.commission !== undefined) shop.commission = t.commission = next.commission;
      logLease(s, `「${t.brand}」的新租期開始，每日租金 ${money(next.rent)}。`);
    }
    // 進駐店不走一般續約洽談：到期前沒有重新議價成功就退場
    if (t.chain) {
      if (t.endTick <= s.tick) {
        vacate(s, shop);
        logLease(s, `「${t.brand}」租約到期，退櫃了。`);
      }
      continue;
    }
    // 快到期：先給一份續約洽談
    if (!t.next && t.endTick - s.tick <= RENEW_EARLY_DAYS * TICKS_PER_DAY && !L.renewals.some((r) => r.shopId === shop.id)) {
      let rent = Math.max(1000, Math.round((t.rent * (1 + clamp((t.satisfaction - 55) / 300, -0.05, 0.1))) / 100) * 100);
      // 大店：舊版用 3 倍估租金（實測營收只有 1.3 倍上下），續約時租金不超過新行情（同知名度、同升級次數），只降不升
      if (shop.span && shop.span > 1) {
        const fair = marketRent(shop.category) * leaseSpanMult(shop.span, shop.category) * (1.15 - 0.35 * (t.fame / 100)) * (1 + TENANT_UPGRADE.rentUp) ** Math.max(0, shop.level - 1);
        rent = Math.max(1000, Math.min(rent, Math.round(fair / 100) * 100));
      }
      L.renewals.push({ uid: nextId(s, "rn"), shopId: shop.id, brand: t.brand, rent, termDays: 60, deadlineTick: Math.max(t.endTick, s.tick + RENEWAL_TTL) });
      logLease(s, `「${t.brand}」的租約快到期了，來談續約（每日租金 ${money(rent)}）。`);
    }
  }
  if (fameIdx > 0) applyIndexDelta(s, "touristHeat", Math.min(0.3, fameIdx));

  // 逾期沒處理的續約：滿意度夠就自動續，不夠就讓他走
  for (const r of L.renewals.slice()) {
    if (r.deadlineTick > s.tick) continue;
    const shop = s.shops.find((x) => x.id === r.shopId);
    resolveRenewal(s, r.uid, shop?.tenant && shop.tenant.satisfaction >= 40 ? "renew" : "release");
  }
}

/** 招商簽約的店面完工：開成租戶的店 */
export function applyTenantToShop(shop: Shop, tenant: Tenant): void {
  shop.mode = "lease";
  shop.tenant = { ...tenant };
  shop.name = tenant.brand;
  shop.rent = tenant.rent;
  shop.commission = tenant.commission;
  shop.stock = 0;
}
