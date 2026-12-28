import { actionLabel, closeShop, techFx, type ReviewReplyId, UNDERCURRENT,
  ROWDY_MIN_LEVEL,
  SMEAR_MIN_LEVEL,
  TROLL_MIN_LEVEL,
  SMUGGLE_MIN_LEVEL,
  TAX_MIN_LEVEL,
  AMEND_RATE,
  upcomingElections,
  HQ_LEGAL,
  POLITICS,
  POLITICS_FALLBACK_DAYS,
  TIES_MIN_LEVEL,
  dayOfTick,
  mallTime,
} from "@coidle/shared";
import { cloneState } from "./clone";
import { logFlow } from "./flow";
import { specialAct } from "./special";
import { callPolice, calmRowdy } from "./rowdy";
import { groupCash, groupPay, peekTender, quitTie } from "./shady";
import {
  CATEGORY_BY_ID,
  FACILITY_BY_KIND,
  buildCancelQuote,
  canCancelBuild,
  facilityCancelQuote,
  PRICE_MIN,
  validHours,
  PRICE_HARD_MAX,
  CONCEPT_BY_ID,
  CONCEPT_COOLDOWN_TICKS,
  FAMILY_ORDER,
  MAX_SHOP_LEVEL,
  SUPPLIER_BY_ID,
  supplierState,
  ZONE_BY_ID,
  expandInfo,
  convertQuote,
  enlargeQuote,
  legacyFor,
  legacyBuildQuote,
  planResizeOccupied,
  convertTargets,
  isCategoryAvailable,
  refreshCostOf,
  REFRESH_GAIN,
  SUPPLY_LOT,
  RUSH_PREMIUM,
  currentUnitCost,
  upgradeCostOf,
  UPGRADE_TICKS,
  categoryHasStock,
  conceptChangeCost,
  cleanShopName,
  ruleNameScore,
  SHOP_NAME_MAX,
  licenseOf,
  TICKS_PER_DAY,
  SPANS,
  applyResize,
  footprintOf,
  isLiveSlot,
  moveQuote,
  slotBusy,
  slotSpan,
  openPlanEnabled,
  instantBuildEnabled,
  planResize,
  shopSpan,
  spanCostFactor,
  spanTicksFactor,
  type Span,
  type Command,
  type ConceptId,
  type MallState,
  type RestockRule,
  type Shop,
  unsafeInput,
  UPKEEP,
} from "@coidle/shared";
import { counterFacilityOffer, resolveFacilityRenewal, acceptFacilityOffer, declineFacilityOffer, endFacilityLease, maintainFacility, setFacilityOps, startFacilityBuild } from "./facilities";
import { resolveChoice, resolveSupplierSwitched } from "./events";
import { resolveInbox, walkAct, walkFloor } from "./guests";
import { autoPrepareInspections, prepareInspection } from "./inspections";
import { cancelPromo, schedulePromo } from "./promos";
import { resolveLegal, setInsurance } from "./legal";
import { setMembership } from "./members";
import { chatShop, deepenIssue, endPatrol, fixIssue, inspectSpot, startPatrol } from "./patrol";
import { resolveVoice } from "./voices";
import { regularAction } from "./regulars";
import { cancelContract, chooseSupplier, signContract } from "./suppliers";
import { isForcedLease, repayLoan, restructureBlock, setBizInsurance, takeLoan } from "./finance";
import { extendLoans, fileBankruptcy, fileRehab, insolvencyBlock, markSeen, submitPlan } from "./bankruptcy";
import { payBillNow } from "./tax";
import { rehire } from "./shortage";
import { rngForTick } from "./rng";
import { bump, checkStarters, contribute, trackActor, type Actor } from "./meta";
import { counterTenant, declineTenant, inviteTenant, resolveRenewal, resolveTenantAsk, signTenant, terminateLease, vacate, dropLegacy } from "./leasing";
import { cancelTech, startTech, techExperiment } from "./tech";
import { cancelRnd, refineDish, resolveRndEvent, discardDish, listDish, startRnd, syncWorkshop, tastingAction, unlistDish } from "./workshop";
import { addLog, isFeatureEnabled, isZoneUnlocked, nextId } from "./state";
import { completeBuilds, isOpen, placeOrder } from "./step";
import { reviewChoice, withdrawVenture } from "./groupReview";
import { groupBorrow, groupRepay } from "./groupFinance";
import { agencyCommand, opsChoice, opsSet } from "./ops";
import { foundGroup, foundVenture, groupTransfer, renameGroup, renameVenture, resolveStaffingEvent, staffingOps, upgradeGroupFunds } from "./ventures";
import { resolveVentureEvent, ventureAct, ventureOps } from "./ventureKit";
import { tenderBid, tenderWithdraw } from "./tender";
import { withOrders } from "./orders";
import { withPlaces } from "./places";

/** 「建造立刻完工」旗標：把所有施工中的案子改成現在完工並當場收尾（開店、翻新） */
function finishBuildsNow(s: MallState): void {
  for (const b of s.builds) b.completeTick = Math.min(b.completeTick, s.tick);
  completeBuilds(s);
}
import { timeInfo } from "./time";

export type { Command };

export type CommandResult = { ok: true; state: MallState } | { ok: false; error: string };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);

/** 把部分補貨規則合進現有規則；不合法回傳錯誤訊息字串 */
function mergeRestock(cur: RestockRule, r: Partial<RestockRule>): RestockRule | string {
  const next: RestockRule = { ...cur };
  if (typeof r.enabled === "boolean") next.enabled = r.enabled;
  if (typeof r.min === "number") next.min = Math.max(0, Math.round(r.min));
  if (typeof r.target === "number") next.target = Math.max(0, Math.round(r.target));
  if (typeof r.dailyBudget === "number") next.dailyBudget = Math.max(0, Math.round(r.dailyBudget));
  if (typeof r.smart === "boolean") next.smart = r.smart;
  if (typeof r.coverDays === "number") next.coverDays = Math.min(6, Math.max(1, Math.round(r.coverDays * 2) / 2));
  if (typeof r.preShock === "boolean") next.preShock = r.preShock;
  if (next.target < next.min) return "補貨目標不可低於下限";
  return next;
}

/**
 * 套用玩家指令。呼叫前請先把狀態推進到「現在」（advanceTo），
 * 才能確保指令作用在與離線結算一致的時間點上。
 * 回傳新的狀態（不修改傳入的物件）。
 */
export function applyCommand(state: MallState, cmd: Command, actor?: Actor): CommandResult {
  // 指令來自玩家：原型鏈鍵名與非有限數字一律拒收；型別亂給造成的例外也當成格式錯誤（狀態是複本，丟掉即可）
  const invalid: CommandResult = { ok: false, error: "指令格式不正確" };
  if (unsafeInput(cmd)) return invalid;
  try {
    const r = runValidated(state, cmd, actor);
    if (r.ok) {
      // 資金流水：這個指令讓資金變了多少（開店、升級、研發、進貨、還款…），記下誰做的
      const c = cmd as unknown as Record<string, unknown>;
      const detail = ["name", "category", "shopId", "id", "techId", "kind", "product", "amount"].flatMap((k) => (typeof c[k] === "string" || typeof c[k] === "number" ? [String(c[k])] : [])).slice(0, 3).join("・");
      logFlow(r.state, actionLabel(`cmd.${cmd.type}`), r.state.funds - state.funds, { note: detail || cmd.type, ...(actor ? { by: actor.name } : {}), merge: false });
    }
    return r;
  } catch (e) {
    if (!(e instanceof TypeError)) throw e;
    console.warn("指令格式錯誤", cmd.type, e.message);
    return invalid;
  }
}

function runValidated(state: MallState, cmd: Command, actor?: Actor): CommandResult {
  const s = cloneState(state);
  const err = (error: string): CommandResult => ({ ok: false, error });
  const findShop = (id: string) => s.shops.find((x) => x.id === id);
  /** 店名是否已被其他店（含施工中的新店）使用 */
  const nameTaken = (n: string, exceptShopId?: string) =>
    s.shops.some((x) => x.id !== exceptShopId && x.name === n) || s.builds.some((b) => b.name === n);

  markSeen(s);
  // 破產程序（再生保全令、清算由管財人接管、歇業）：除了 touch 與破產指令本身，大部分指令不能做
  const bkBlock = ["fileRehab", "fileBankruptcy", "submitPlan", "extendLoans"].includes(cmd.type) ? null : insolvencyBlock(s, cmd.type);
  if (bkBlock) return err(bkBlock);
  // 重整期間（逾期或接受緊急授信）：擴建、升級、興建設施、科技立項暫時凍結
  const frozenTypes: string[] = ["buildShop", "expandZone", "buildFacility", "upgradeShop", "startTech"];
  if (frozenTypes.includes(cmd.type)) {
    const frozen = restructureBlock(s);
    if (frozen) return err(frozen);
  }

  switch (cmd.type) {
    case "touch":
      break;

    case "setPrice": {
      const shop = findShop(cmd.shopId);
      if (!shop) return err("找不到這間店");
      if (typeof cmd.price !== "number" || !Number.isFinite(cmd.price)) return err("價格無效");
      const cat = CATEGORY_BY_ID[shop.category];
      if (!cat) return err("業態無效");
      shop.price = clamp(Math.round(cmd.price), PRICE_MIN, PRICE_HARD_MAX);
      if (techFx(s.tech.done).autoPricing) shop.autoPriceOff = true; // 手動改價就不再自動蓋掉
      break;
    }

    case "setPriceBulk": {
      if (!["all", "zone", "group"].includes(cmd.scope)) return err("範圍無效");
      if (!isInt(cmd.pct) || cmd.pct < 10 || cmd.pct > 500) return err("請輸入 10–500 之間的整數百分比");
      const auto = techFx(s.tech.done).autoPricing;
      let n = 0;
      for (const shop of s.shops) {
        const cat = CATEGORY_BY_ID[shop.category];
        if (!cat || shop.mode !== "direct") continue;
        if (cmd.scope === "zone" && cat.zone !== cmd.key) continue;
        if (cmd.scope === "group" && cat.group !== cmd.key) continue;
        shop.price = clamp(Math.round((cat.refPrice * cmd.pct) / 1000) * 10, PRICE_MIN, PRICE_HARD_MAX); // 取到 ¥10
        if (auto) shop.autoPriceOff = true;
        n++;
      }
      if (n === 0) return err("這個範圍沒有直營店");
      break;
    }

    case "setAutoPrice": {
      const shop = findShop(cmd.shopId);
      if (!shop) return err("找不到這間店");
      if (!techFx(s.tech.done).autoPricing) return err("要先研發「AI 動態定價」");
      if (cmd.on) delete shop.autoPriceOff;
      else shop.autoPriceOff = true;
      break;
    }

    case "setHours": {
      if (!validHours(cmd.open, cmd.close)) {
        return err("營業時間至少 4 小時、最多 24 小時；開門 0–23 點，打烊最晚隔天 05:00（可以跨午夜，例如 05:00–03:00）");
      }
      s.hours = cmd.offDay ? { ...s.hours, holiday: { open: cmd.open, close: cmd.close } } : { ...s.hours, open: cmd.open, close: cmd.close };
      break;
    }

    case "setConcept": {
      const def = typeof cmd.id === "string" ? CONCEPT_BY_ID[cmd.id as ConceptId] : undefined;
      if (!def) return err("找不到這個定位");
      if (def.id === (s.concept?.id ?? "general")) return err("目前就是這個定位");
      // 第一次選免費；之後每次要付改裝與宣傳的費用，而且要隔一段時間才能再換
      const first = s.concept === undefined;
      if (!first) {
        const left = s.concept!.since + CONCEPT_COOLDOWN_TICKS - s.tick;
        if (left > 0) return err(`剛換過定位，還要 ${Math.ceil(left / TICKS_PER_DAY)} 個遊戲日才能再換`);
      }
      const cost = first ? 0 : conceptChangeCost(s.level);
      if (s.funds < cost) return err("資金不足");
      s.funds -= cost;
      s.concept = { id: def.id, since: s.tick };
      addLog(s, "info", `商場重新定位為「${def.name}」${cost > 0 ? `（花費 ¥${cost.toLocaleString("en-US")}）` : ""}。`);
      break;
    }

    case "setRestock": {
      const shop = findShop(cmd.shopId);
      if (!shop) return err("找不到這間店");
      const next = mergeRestock(shop.restock, cmd.rule);
      if (typeof next === "string") return err(next);
      shop.restock = next;
      break;
    }

    // 統一補貨頁：一次把同一組規則套到多間店（分樓層設定）。有進貨需求且非出租的店才會套用
    case "setRestockMany": {
      if (!Array.isArray(cmd.shopIds) || cmd.shopIds.length === 0 || cmd.shopIds.length > 200) return err("沒有選到店");
      const targets = cmd.shopIds.map(findShop);
      if (targets.some((x) => !x)) return err("找不到這間店");
      const done: Shop[] = [];
      for (const shop of targets as Shop[]) {
        const cat = CATEGORY_BY_ID[shop.category];
        if (!cat || !categoryHasStock(cat) || shop.mode === "lease") continue;
        const next = mergeRestock(shop.restock, cmd.rule);
        if (typeof next === "string") return err(`「${shop.name}」：${next}`);
        done.push(shop);
        shop.restock = next;
      }
      if (done.length === 0) return err("這些店都不需要自己補貨");
      break;
    }

    // 統一預算：依新舊倍率等比例縮放每間店的每日預算（各店個別微調的比例保留）
    case "setRestockBudget": {
      if (typeof cmd.mult !== "number" || !Number.isFinite(cmd.mult) || cmd.mult < 0.5 || cmd.mult > 20) return err("倍率要在 0.5 到 20 之間");
      const mult = Math.round(cmd.mult * 20) / 20;
      const ratio = mult / (s.supply.budgetMult ?? 1);
      for (const shop of s.shops) {
        const cat = CATEGORY_BY_ID[shop.category];
        if (!cat || !categoryHasStock(cat) || shop.mode === "lease") continue;
        shop.restock.dailyBudget = Math.max(0, Math.round((shop.restock.dailyBudget * ratio) / 1000) * 1000);
      }
      s.supply.budgetMult = mult;
      break;
    }

    case "orderStock": {
      const shop = findShop(cmd.shopId);
      if (!shop) return err("找不到這間店");
      const cat = CATEGORY_BY_ID[shop.category];
      if (!cat || !categoryHasStock(cat)) return err("這種店不需要進貨");
      if (shop.mode === "lease") return err("出租的店由租戶自行進貨");
      if (!isInt(cmd.qty) || cmd.qty < SUPPLY_LOT || cmd.qty % SUPPLY_LOT !== 0 || cmd.qty > 2000) {
        return err(`進貨量須為 ${SUPPLY_LOT} 的倍數（最多 2000）`);
      }
      if (cmd.rush !== undefined && typeof cmd.rush !== "boolean") return err("設定無效");
      // 手動進貨要付得起（自動補貨有供應商賒帳額度，手動沒有）：資金不夠就不能再把帳拉得更深
      const estimate = currentUnitCost(s, shop.category) * cmd.qty * (cmd.rush ? RUSH_PREMIUM : 1);
      if (s.funds < estimate) return err(`資金不足：這批約需 ¥${Math.round(estimate).toLocaleString("en-US")}`);
      const before = shop.incoming.reduce((a, b) => a + b.qty, 0);
      if (!placeOrder(s, shop, cmd.qty, { rush: !!cmd.rush })) return err("下不了單：倉庫已滿、供應商不能出貨，或進不到貨");
      const got = shop.incoming.reduce((a, b) => a + b.qty, 0) - before;
      addLog(s, "order", `${cmd.rush ? "急件" : "手動"}向盤商訂購「${shop.name}」${cmd.qty} 份${got < cmd.qty ? `（實際進貨 ${got} 份）` : ""}。`);
      break;
    }

    case "setCleaning":
      if (![0, 1, 2].includes(cmd.level)) return err("等級無效");
      s.cleaningLevel = cmd.level;
      delete s.crew?.cleaners; // 選等級＝回到自動
      break;

    case "setGuard":
      if (!UNDERCURRENT.enabled) return err("尚未開放");
      if (![0, 1, 2, 3].includes(cmd.level)) return err("等級無效");
      if (s.level < ROWDY_MIN_LEVEL) return err(`商場 Lv.${ROWDY_MIN_LEVEL} 才能設保全部`);
      s.guard = cmd.level;
      break;

    case "rowdyPolice":
    case "rowdyCalm": {
      const why = cmd.type === "rowdyPolice" ? callPolice(s) : calmRowdy(s);
      if (why) return err(why);
      break;
    }

    case "setPr":
    case "setIntel": {
      if (!UNDERCURRENT.enabled) return err("尚未開放");
      if (!(cmd.type === "setPr" ? [0, 1, 2, 3] : [0, 1, 2]).includes(cmd.level)) return err("等級無效");
      if (s.level < SMEAR_MIN_LEVEL) return err(`商場 Lv.${SMEAR_MIN_LEVEL} 才能設這個部門`);
      if (cmd.type === "setPr") s.pr = cmd.level;
      else s.intel = cmd.level;
      break;
    }

    case "setLegal":
      if (!UNDERCURRENT.enabled) return err("尚未開放");
      if (![0, 1, 2].includes(cmd.level)) return err("等級無效");
      if (s.level < TROLL_MIN_LEVEL) return err(`商場 Lv.${TROLL_MIN_LEVEL} 才能設法務部`);
      s.legalDept = cmd.level;
      break;

    case "setShady": {
      if (!UNDERCURRENT.enabled) return err("尚未開放");
      if (!["evade", "smuggle", "acct"].includes(cmd.what)) return err("指令格式不正確");
      if (!(cmd.what === "acct" ? [0, 1, 2] : [0, 1, 2, 3]).includes(cmd.level)) return err("等級無效");
      const need = cmd.what === "smuggle" ? SMUGGLE_MIN_LEVEL : TAX_MIN_LEVEL;
      if (s.level < need) return err(`商場 Lv.${need} 才能調整`);
      s.shady = { ...s.shady, [cmd.what]: cmd.level };
      break;
    }

    case "amendTax": {
      const hidden = s.shady?.hidden ?? 0;
      if (!UNDERCURRENT.enabled || hidden <= 0) return err("沒有需要修正的帳");
      const pay = Math.round(hidden * AMEND_RATE);
      if (s.funds < pay) return err("現金不足，補繳不了");
      s.funds -= pay;
      s.shady = { ...s.shady, hidden: 0, hiddenTier: 0 };
      break;
    }

    case "joinTie":
    case "quitTie": {
      if (!UNDERCURRENT.enabled) return err("尚未開放");
      if (!["gang", "official", "guild"].includes(cmd.kind)) return err("指令格式不正確");
      const day = dayOfTick(s.tick);
      if (cmd.type === "quitTie") {
        if (cmd.kind === "gang" ? s.ties?.gang === undefined : !s.ties?.[cmd.kind]) return err("目前沒有這層往來");
        quitTie(s, cmd.kind, day, cmd.confess === true);
        break;
      }
      if (s.level < TIES_MIN_LEVEL) return err(`商場 Lv.${TIES_MIN_LEVEL} 才會有人找上門`);
      if (cmd.kind === "guild") {
        if (s.ties?.gang !== undefined || s.ties?.official) return err("自治會不收和這些人來往的商場");
        s.ties = { ...s.ties, guild: true };
      } else if (cmd.kind === "gang") s.ties = { ...s.ties, gang: s.ties?.gang ?? day, guild: false };
      else s.ties = { ...s.ties, official: true, guild: false };
      break;
    }

    case "ventureSpecial": {
      if (!UNDERCURRENT.enabled) return err("尚未開放");
      if (typeof cmd.vkey !== "string" || typeof cmd.action !== "string") return err("指令格式不正確");
      const e = specialAct(s, cmd.vkey, cmd.action, typeof cmd.arg === "number" ? cmd.arg : 0, dayOfTick(s.tick));
      if (e) return err(e);
      break;
    }

    case "setPolitics": {
      if (!UNDERCURRENT.enabled) return err("尚未開放");
      if (!s.group) return err("要先設立集團");
      const def = Number.isInteger(cmd.level) ? POLITICS[cmd.level] : undefined;
      if (!def) return err("指令格式不正確");
      if (cmd.level === 0) {
        delete s.politics;
        break;
      }
      const day = dayOfTick(s.tick);
      if (s.politics && s.politics.until > day && s.politics.level >= cmd.level) return err("這一屆已經打點過了");
      if (groupCash(s) < def.cost) return err("資金不足");
      groupPay(s, def.cost);
      s.politics = { level: cmd.level, until: upcomingElections(day + 1, 12).find((e) => e.kind !== "by")?.vote ?? day + POLITICS_FALLBACK_DAYS };
      break;
    }

    case "setHqLegal": {
      if (!UNDERCURRENT.enabled) return err("尚未開放");
      if (!s.group) return err("要先設立集團");
      if (![0, 1, 2].includes(cmd.level)) return err("指令格式不正確");
      s.hqLegal = cmd.level;
      break;
    }

    case "tenderPeek": {
      if (!UNDERCURRENT.enabled) return err("尚未開放");
      if (typeof cmd.kind !== "string" || typeof cmd.tenderId !== "string") return err("指令格式不正確");
      const e = peekTender(s, cmd.kind, cmd.tenderId, dayOfTick(s.tick));
      if (e) return err(e);
      break;
    }

    case "setMaintenance":
      if (![0, 1, 2].includes(cmd.level)) return err("等級無效");
      s.maintenanceLevel = cmd.level;
      delete s.crew?.techs;
      break;

    case "setCrew":
      if ((cmd.kind !== "cleaning" && cmd.kind !== "maintenance") || !Number.isInteger(cmd.staff) || cmd.staff < 0 || cmd.staff > UPKEEP.maxStaff) return err("人數無效");
      (s.crew ??= {})[cmd.kind === "cleaning" ? "cleaners" : "techs"] = cmd.staff;
      break;

    case "buildShop": {
      const slot = s.slots[cmd.slot];
      const cat = CATEGORY_BY_ID[cmd.category];
      if (!slot || !cat) return err("店面或業態無效");
      if (cat.facility) return err("這是大型設施，請改用「設施」興建，不佔店面格");
      if (cat.zone !== slot.zone) return err("這個業態不能開在這個區域");
      if (!isZoneUnlocked(s, slot.zone)) return err("這個區域尚未解鎖");
      if (!isCategoryAvailable(s, cat.id)) return err(`這個業態要商場 Lv.${cat.minLevel ?? 1} 才能開`);
      if (slot.shopId || s.builds.some((b) => b.slot === slot.id)) return err("這個店面已被使用或正在施工");
      if (!isLiveSlot(slot)) return err("店面無效");
      // 大小（階段 C，樓層空地化）：旗標關閉時只能 1 格，行為與以前完全相同
      const span: Span = cmd.span ?? 1;
      if (span !== 1) {
        if (!openPlanEnabled(s)) return err("大店尚未開放");
        if (!SPANS.includes(span)) return err("大小無效");
        if (!footprintOf(cat).options.includes(span)) return err("這個業態不能開這個大小");
      }
      if (cmd.cells !== undefined && (!Array.isArray(cmd.cells) || !cmd.cells.every((c) => isInt(c) && c >= 0))) return err("選的格子無效");
      const rp = planResize(s, slot.id, span, cmd.cells);
      if (!rp.ok) return err(rp.error ?? "放不下這個大小");
      const lic = licenseOf(cat.id); // 許認可：規費與審查時間
      const legacy = legacyFor(slot, cat.id, span);
      const reuse = legacy ? legacyBuildQuote(cat, span, legacy) : null;
      const total = reuse ? reuse.cost : cat.buildCost * spanCostFactor(span) + (lic?.fee ?? 0);
      let name: string | undefined;
      if (cmd.name !== undefined && cmd.name !== "") {
        const n = cleanShopName(cmd.name);
        if (!n) return err(`店名要 1–${SHOP_NAME_MAX} 個字`);
        if (nameTaken(n)) return err("已經有同名的店了");
        name = n;
      }
      if (s.funds < total) return err("資金不足");
      s.funds -= total;
      delete slot.legacy;
      applyResize(s, slot.id, span, rp); // 先把格子留給這間店（吸收旁邊的空格）
      s.builds.push({
        id: nextId(s, "bld"),
        kind: "open",
        slot: slot.id,
        category: cat.id,
        completeTick: s.tick + (reuse ? reuse.ticks : Math.round(cat.buildTicks * spanTicksFactor(span)) + (lic?.extraTicks ?? 0)),
        ...(legacy ? { level: legacy.level, legacy } : {}),
        startTick: s.tick,
        cost: total,
        ...(name ? { name } : {}),
      });
      addLog(s, "build", `開始興建「${cat.name}」。${lic ? `（同步辦理：${lic.name}）` : ""}`);
      if (instantBuildEnabled(s)) finishBuildsNow(s);
      break;
    }

    case "cancelBuild": {
      let q;
      let name: string;
      if (cmd.facility !== undefined) {
        q = facilityCancelQuote(s, cmd.facility);
        const f = s.facilities?.find((x) => x.kind === cmd.facility);
        if (!q || !f) return err("沒有施工中的設施");
        delete f.building;
        name = FACILITY_BY_KIND[f.kind]?.name ?? "設施";
      } else {
        const b = s.builds.find((x) => x.id === cmd.buildId);
        if (!b) return err("找不到這項工程（可能已經完工）");
        if (!canCancelBuild(b)) return err("租戶的工程不能取消");
        q = buildCancelQuote(s, b);
        const shop = b.shopId ? findShop(b.shopId) : undefined;
        name = shop?.name ?? b.name ?? CATEGORY_BY_ID[b.category ?? ""]?.name ?? "新店";
        s.builds = s.builds.filter((x) => x.id !== b.id);
        if (b.kind === "open" && b.legacy) s.slots[b.slot]!.legacy = b.legacy; // 舊裝潢放回去（大小不變）
        else if (b.kind === "open" && slotSpan(s.slots[b.slot]!) > 1) {
          const rp = planResize(s, b.slot, 1);
          if (rp.ok) applyResize(s, b.slot, 1, rp); // 把先留下的格子還給樓板
        }
        if ((b.kind === "convert" || b.kind === "enlarge") && shop && shop.closedUntilTick <= b.completeTick) shop.closedUntilTick = s.tick; // 照原樣營業
        if (b.kind === "enlarge") {
          const rp = planResizeOccupied(s, b.slot, 1);
          if (rp.ok) applyResize(s, b.slot, 1, rp);
        }
        if (b.kind === "move") {
          if (shop && shop.closedUntilTick <= b.completeTick) shop.closedUntilTick = s.tick; // 留在原店面，恢復營業
          s.today.repairs -= q.refund; // 搬遷費記在修繕支出，退款沖回
        }
      }
      s.funds += q.refund;
      addLog(s, "build", `「${name}」的工程取消了（進度 ${Math.floor(q.progress * 100)}%，退回 ¥${q.refund.toLocaleString("en-US")}）。`);
      break;
    }

    case "expandZone": {
      const z = ZONE_BY_ID[cmd.zone];
      if (!z) return err("區域無效");
      if (!isZoneUnlocked(s, z.id)) return err("這個區域尚未解鎖");
      const info = expandInfo(s, z.id);
      if (!info.canBuy) return err(info.reason ?? "目前不能擴建");
      s.funds -= info.cost;
      s.slots.push({ id: s.slots.length, zone: z.id, shopId: null });
      addLog(s, "build", `「${z.name}」擴建完成，多了一個店面（第 ${info.n + 1}／${info.max} 次擴建）。`);
      break;
    }

    case "buildFacility": {
      const e = startFacilityBuild(s, cmd.kind);
      if (e) return err(e);
      break;
    }

    case "setFacilityOps": {
      const e = setFacilityOps(s, cmd);
      if (e) return err(e);
      break;
    }

    case "maintainFacility": {
      const e = maintainFacility(s, cmd.kind);
      if (e) return err(e);
      break;
    }

    case "acceptFacilityOffer": {
      const e = acceptFacilityOffer(s, cmd.kind, cmd.offerId);
      if (e) return err(e);
      break;
    }

    case "declineFacilityOffer": {
      const e = declineFacilityOffer(s, cmd.kind, cmd.offerId);
      if (e) return err(e);
      break;
    }

    case "counterFacilityOffer": {
      const e = counterFacilityOffer(s, cmd.kind, cmd.offerId, cmd.mult);
      if (e) return err(e);
      break;
    }

    case "resolveFacilityRenewal": {
      const e = resolveFacilityRenewal(s, cmd.kind, cmd.action);
      if (e) return err(e);
      break;
    }

    case "endFacilityLease": {
      const e = endFacilityLease(s, cmd.kind);
      if (e) return err(e);
      break;
    }

    case "upgradeShop": {
      const shop = findShop(cmd.shopId);
      if (!shop) return err("找不到這間店");
      if (shop.level >= MAX_SHOP_LEVEL) return err("已達最高等級");
      if (s.builds.some((b) => b.shopId === shop.id)) return err("正在翻新中");
      if (shop.mode === "lease" && shop.tenant) return err("出租中的店由租戶自己升級（客人超過容量時）；想自己升級請先收回自營");
      const cost = upgradeCostOf(shop);
      if (s.funds < cost) return err("資金不足");
      s.funds -= cost;
      s.builds.push({
        id: nextId(s, "bld"),
        kind: "upgrade",
        slot: shop.slot,
        shopId: shop.id,
        completeTick: s.tick + UPGRADE_TICKS,
        startTick: s.tick,
        cost,
      });
      addLog(s, "build", `「${shop.name}」開始翻新。`);
      if (instantBuildEnabled(s)) finishBuildsNow(s);
      break;
    }

    case "clearLegacy": {
      if (!isInt(cmd.slot) || !s.slots[cmd.slot]?.legacy) return err("這個店面沒有舊裝潢");
      dropLegacy(s, cmd.slot);
      break;
    }

    case "enlargeShop": {
      const shop = findShop(cmd.shopId);
      if (!shop) return err("找不到這間店");
      if (shop.mode === "lease") return err("出租中的店不能擴建");
      if (shopSpan(shop) !== 1) return err("這間已經是大店了");
      if (s.builds.some((b) => b.shopId === shop.id)) return err("施工中的店不能擴建");
      if (!openPlanEnabled(s)) return err("大店尚未開放");
      if (!footprintOf({ id: shop.category }).options.includes(2)) return err("這個業態沒有大店");
      const rp = planResizeOccupied(s, shop.slot, 2);
      if (!rp.ok) return err(rp.error ?? "沒有空間可以擴建");
      const q = enlargeQuote(shop);
      if (s.funds < q.cost) return err(`資金不足（擴建費 ¥${q.cost.toLocaleString("en-US")}）`);
      s.funds -= q.cost;
      applyResize(s, shop.slot, 2, rp); // 先把旁邊的空格留給這間店
      const completeTick = s.tick + q.ticks;
      s.builds.push({ id: nextId(s, "bld"), kind: "enlarge", slot: shop.slot, shopId: shop.id, completeTick, startTick: s.tick, cost: q.cost });
      closeShop(s, shop, completeTick, "原地擴建大店施工中");
      addLog(s, "build", `「${shop.name}」開始原地擴成大店（擴建費 ¥${q.cost.toLocaleString("en-US")}，施工期間歇業）。`);
      if (instantBuildEnabled(s)) finishBuildsNow(s);
      break;
    }

    case "convertShop": {
      const shop = findShop(cmd.shopId);
      if (!shop) return err("找不到這間店");
      if (shop.mode === "lease") return err("出租中的店不能改建");
      if (s.builds.some((b) => b.shopId === shop.id)) return err("施工中的店不能改建");
      if (s.workshop.jobs.some((j) => j.shopId === shop.id)) return err("這間店正在研發，等完成或取消後再改建");
      const to = convertTargets(shop).find((c) => c.id === cmd.category);
      if (!to) return err("只能改成同一大類、這個樓層能開、且放得下這個大小的業態");
      if (!isCategoryAvailable(s, to.id)) return err(`這個業態要商場 Lv.${to.minLevel ?? 1} 才能開`);
      const q = convertQuote(shop, to);
      if (s.funds < q.cost) return err(`資金不足（改建費 ¥${q.cost.toLocaleString("en-US")}）`);
      s.funds -= q.cost;
      const completeTick = s.tick + q.ticks;
      s.builds.push({ id: nextId(s, "bld"), kind: "convert", slot: shop.slot, shopId: shop.id, category: to.id, completeTick, startTick: s.tick, cost: q.cost });
      closeShop(s, shop, completeTick, `改建成「${to.name}」施工中`);
      addLog(s, "build", `「${shop.name}」開始改建成「${to.name}」（改建費 ¥${q.cost.toLocaleString("en-US")}，施工期間歇業）。`);
      if (instantBuildEnabled(s)) finishBuildsNow(s);
      break;
    }

    case "moveShop": {
      const shop = findShop(cmd.shopId);
      if (!shop) return err("找不到這間店");
      if (shop.mode === "lease") return err("出租中的店不能搬遷");
      if (shopSpan(shop) !== 1) return err("大店牽涉併格，要搬請先歇業，再到空地重蓋");
      if (s.builds.some((b) => b.shopId === shop.id)) return err("施工中的店不能搬遷");
      const from = s.slots[shop.slot];
      const to = s.slots[cmd.toSlot];
      const cat = CATEGORY_BY_ID[shop.category];
      if (!from || !to || !cat) return err("店面無效");
      if (to.id === from.id) return err("已經在這個店面了");
      if (!isLiveSlot(to) || slotSpan(to) !== 1) return err("目的地不是一般店面");
      if (slotBusy(s, to)) return err("目的地已被使用或正在施工");
      if (to.zone !== from.zone) return err("只能搬到同一層樓的店面");
      const q = moveQuote(cat.buildCost, cat.buildTicks, 1);
      if (s.funds < q.cost) return err(`資金不足（搬遷費 ¥${q.cost.toLocaleString("en-US")}）`);
      s.funds -= q.cost;
      s.today.repairs += q.cost;
      const completeTick = s.tick + q.ticks;
      s.builds.push({ id: nextId(s, "bld"), kind: "move", slot: to.id, fromSlot: from.id, shopId: shop.id, completeTick, startTick: s.tick, cost: q.cost });
      closeShop(s, shop, completeTick, "搬遷中");
      addLog(s, "build", `「${shop.name}」開始搬遷（搬遷費 ¥${q.cost.toLocaleString("en-US")}，搬遷期間歇業）。`);
      if (instantBuildEnabled(s)) finishBuildsNow(s);
      break;
    }

    case "refreshShop": {
      const shop = findShop(cmd.shopId);
      if (!shop) return err("找不到這間店");
      if (shop.mode === "lease") return err("出租的店由租戶自行更新");
      if (shop.freshness >= 90) return err("才剛更新過，客人還很新鮮");
      const cost = refreshCostOf(shop.level, shop.freshness);
      if (s.funds < cost) return err("資金不足");
      s.funds -= cost;
      s.today.purchases += cost; // 算進當日損益（和 AI 副手辦活動一致），自營要一直拉新鮮度的成本才看得到
      shop.freshness = Math.min(100, shop.freshness + REFRESH_GAIN);
      addLog(s, "info", `「${shop.name}」辦了一場新鮮活動，新鮮感回升了。`);
      break;
    }

    case "refreshMany": {
      if (!Array.isArray(cmd.shopIds) || cmd.shopIds.length === 0 || cmd.shopIds.length > 200) return err("沒有選到店");
      const targets = cmd.shopIds.map(findShop);
      if (targets.some((x) => !x)) return err("找不到這間店");
      let n = 0;
      let spent = 0;
      for (const shop of targets as Shop[]) {
        if (shop.mode === "lease" || shop.freshness >= 90) continue;
        const cost = refreshCostOf(shop.level, shop.freshness);
        if (s.funds < cost) break;
        s.funds -= cost;
        s.today.purchases += cost;
        spent += cost;
        shop.freshness = Math.min(100, shop.freshness + REFRESH_GAIN);
        n++;
      }
      if (n === 0) return err("這些店都還很新鮮，或資金不足");
      addLog(s, "info", `一次辦了 ${n} 場新鮮活動，共花 ${Math.round(spent).toLocaleString("en-US")}。`);
      break;
    }

    case "resolveEvent": {
      if (!resolveChoice(s, cmd.uid, cmd.optionId, rngForTick(s.seed, s.tick ^ 0x5bd1e995))) {
        return err("事件不存在或選項無效");
      }
      break;
    }

    case "resolveAllDefault": {
      // 把所有待決事件與稽查預告都採預設處理（遇事暫停時「採預設處理並恢復」用）
      const unprepared = s.inspections.pending.some((p) => p.prep === null);
      if (s.pending.length === 0 && !unprepared) return err("沒有待處理的事件");
      const rng = rngForTick(s.seed, s.tick ^ 0x5bd1e995);
      for (const p of s.pending.slice()) resolveChoice(s, p.uid, null, rng);
      autoPrepareInspections(s);
      break;
    }

    case "schedulePromo": {
      const r = schedulePromo(s, cmd.defId, cmd.startTick);
      if (!r.ok) return err(r.error);
      bump(s, "promos");
      break;
    }

    case "cancelPromo": {
      const r = cancelPromo(s, cmd.uid);
      if (!r.ok) return err(r.error);
      break;
    }

    case "prepareInspection": {
      const r = prepareInspection(s, cmd.uid, cmd.level);
      if (!r.ok) return err(r.error);
      break;
    }

    case "regularVoice": {
      const r = resolveVoice(s, cmd.uid, cmd.optionId);
      if (!r.ok) return err(r.error);
      addLog(s, "info", `🏮 ${r.note}`);
      bump(s, "handled");
      break;
    }

    case "setMembership": {
      const r = setMembership(s, cmd.rate);
      if (!r.ok) return err(r.error);
      break;
    }

    case "legalAction": {
      const r = resolveLegal(s, cmd.uid, cmd.optionId);
      if (!r.ok) return err(r.error);
      addLog(s, "info", `⚖️ ${r.note}`);
      bump(s, "handled");
      break;
    }

    case "setInsurance": {
      const r = setInsurance(s, cmd.level);
      if (!r.ok) return err(r.error);
      break;
    }

    case "resolveInbox": {
      const r = resolveInbox(s, cmd.uid, cmd.optionId);
      if (!r.ok) return err(r.error);
      bump(s, "handled");
      break;
    }

    case "walkFloor": {
      const r = walkFloor(s, rngForTick(s.seed, s.tick ^ 0x3c6ef372), isOpen(s, mallTime(s.site, s.tick)));
      if (!r.ok) return err(r.error);
      bump(s, "walks");
      break;
    }

    case "walkAct": {
      const r = walkAct(s, cmd.voiceId, cmd.optionId);
      if (!r.ok) return err(r.error);
      break;
    }

    case "patrolStart": {
      const r = startPatrol(s, isOpen(s, mallTime(s.site, s.tick)));
      if (!r.ok) return err(r.error);
      break;
    }
    case "patrolInspect": {
      const r = inspectSpot(s, cmd.shopId, cmd.spot);
      if (!r.ok) return err(r.error);
      addLog(s, "info", `🚶 ${r.note}`);
      break;
    }
    case "patrolChat": {
      const r = chatShop(s, cmd.shopId, rngForTick(s.seed, s.tick ^ 0x7a1c3d5b));
      if (!r.ok) return err(r.error);
      break;
    }
    case "patrolDeepen": {
      const r = deepenIssue(s, cmd.issueId);
      if (!r.ok) return err(r.error);
      addLog(s, "info", `🚶 ${r.note}`);
      break;
    }
    case "patrolFix": {
      const r = fixIssue(s, cmd.issueId, cmd.option);
      if (!r.ok) return err(r.error);
      bump(s, "handled");
      break;
    }
    case "patrolEnd": {
      const r = endPatrol(s);
      if (!r.ok) return err(r.error);
      break;
    }

    case "chooseSupplier": {
      const r = chooseSupplier(s, cmd.family, cmd.supplierId);
      if (!r.ok) return err(r.error);
      resolveSupplierSwitched(s, cmd.family, rngForTick(s.seed, s.tick ^ 0x5bd1e995)); // 供應商事件等著你換人，換了就解掉
      break;
    }

    case "signContract": {
      const r = signContract(s, cmd.supplierId, cmd.days);
      if (!r.ok) return err(r.error);
      break;
    }

    case "cancelContract": {
      const r = cancelContract(s, cmd.supplierId);
      if (!r.ok) return err(r.error);
      break;
    }

    case "setSupplyPrefs": {
      if (cmd.autoFallback !== undefined) {
        if (typeof cmd.autoFallback !== "boolean") return err("設定無效");
        s.supply.autoFallback = cmd.autoFallback;
      }
      if (cmd.backup !== undefined) {
        const fam = FAMILY_ORDER.find((f) => f === cmd.backup!.family);
        if (!fam) return err("貨品類別無效");
        if (cmd.backup.supplierId === null) {
          if (s.supply.backup) delete s.supply.backup[fam];
        } else {
          const def = SUPPLIER_BY_ID[cmd.backup.supplierId];
          const st = supplierState(s, cmd.backup.supplierId);
          if (!def || def.family !== fam) return err("供應商與貨品不符");
          if (!st?.discovered) return err("你還不認識這家供應商");
          if (s.supply.choice[fam] === def.id) return err("他已經是主力供應商了");
          s.supply.backup = { ...(s.supply.backup ?? {}), [fam]: def.id };
        }
      }
      break;
    }

    case "regularAction": {
      const r = regularAction(s, cmd.regularId, cmd.action);
      if (!r.ok) return err(r.error);
      break;
    }

    case "startRnd": {
      const r = startRnd(s, cmd.shopId, cmd.picks ?? {}, { auto: cmd.auto === true, pace: cmd.pace, briefId: cmd.briefId });
      if (!r.ok) return err(r.error);
      break;
    }

    case "refineDish": {
      const r = refineDish(s, cmd.shopId, cmd.dishId, cmd.topic);
      if (!r.ok) return err(r.error);
      break;
    }

    case "cancelRnd": {
      const r = cancelRnd(s, cmd.shopId);
      if (!r.ok) return err(r.error);
      break;
    }

    case "foundGroup": {
      const e = foundGroup(s, cmd.name);
      if (e) return err(e);
      break;
    }

    case "renameGroup": {
      const e = renameGroup(s, cmd.name);
      if (e) return err(e);
      break;
    }

    case "foundVenture": {
      const e = foundVenture(s, cmd.kind, { day: dayOfTick(s.tick) }, { name: cmd.name, from: cmd.from });
      if (e) return err(e);
      break;
    }

    case "renameVenture": {
      const e = renameVenture(s, cmd.kind, cmd.name);
      if (e) return err(e);
      break;
    }

    case "reviewChoice": {
      const e = reviewChoice(s, String(cmd.kind), cmd.choice, dayOfTick(s.tick));
      if (e) return err(e);
      break;
    }

    case "withdrawVenture": {
      const e = withdrawVenture(s, String(cmd.kind));
      if (e) return err(e);
      break;
    }

    case "groupBorrow": {
      const e = groupBorrow(s, cmd.kind, cmd.amount, dayOfTick(s.tick));
      if (e) return err(e);
      break;
    }

    case "groupRepay": {
      const e = groupRepay(s, cmd.id, cmd.amount);
      if (e) return err(e);
      break;
    }

    case "agency": {
      const e = agencyCommand(s, String(cmd.key), cmd.op, String(cmd.brand), cmd.level, dayOfTick(s.tick));
      if (e) return err(e);
      break;
    }

    case "opsSet": {
      const e = opsSet(s, String(cmd.key), cmd.what, String(cmd.target), String(cmd.value), dayOfTick(s.tick));
      if (e) return err(e);
      break;
    }

    case "opsChoice": {
      const e = opsChoice(s, String(cmd.key), cmd.id, String(cmd.option));
      if (e) return err(e);
      break;
    }

    case "groupTransfer": {
      const e = groupTransfer(s, String(cmd.from), String(cmd.to), cmd.amount);
      if (e) return err(e);
      break;
    }

    case "upgradeGroupFunds": {
      const e = upgradeGroupFunds(s);
      if (e) return err(e);
      break;
    }

    case "staffingOps": {
      const e = withOrders(s, "staffing", () => staffingOps(s, cmd));
      if (e) return err(e);
      break;
    }

    case "ventureOps": {
      const e = withPlaces(s, cmd.kind, cmd.station, () => withOrders(s, cmd.kind, () => ventureOps(s, cmd)));
      if (e) return err(e);
      break;
    }

    case "resolveVentureEvent": {
      const e = resolveVentureEvent(s, cmd.kind, cmd.optionId, dayOfTick(s.tick));
      if (e) return err(e);
      break;
    }

    case "ventureAct": {
      const e = withPlaces(s, cmd.kind, cmd.args?.station, () => withOrders(s, cmd.kind, () => ventureAct(s, cmd, dayOfTick(s.tick))));
      if (e) return err(e);
      break;
    }

    case "tenderBid": {
      const e = tenderBid(s, cmd, dayOfTick(s.tick));
      if (e) return err(e);
      break;
    }

    case "tenderWithdraw": {
      const e = tenderWithdraw(s, cmd, dayOfTick(s.tick));
      if (e) return err(e);
      break;
    }

    case "resolveStaffingEvent": {
      const e = resolveStaffingEvent(s, cmd.optionId, { day: dayOfTick(s.tick) });
      if (e) return err(e);
      break;
    }

    case "resolveRndEvent": {
      const r = resolveRndEvent(s, cmd.shopId, cmd.optionId);
      if (!r.ok) return err(r.error);
      break;
    }

    case "tastingAction": {
      if (!["list", "keep", "discard"].includes(cmd.action)) return err("操作無效");
      const r = tastingAction(s, cmd.uid, cmd.action, cmd.slotIndex);
      if (!r.ok) return err(r.error);
      break;
    }

    case "listDish": {
      const r = listDish(s, cmd.shopId, cmd.dishId, cmd.slotIndex);
      if (!r.ok) return err(r.error);
      break;
    }

    case "unlistDish": {
      const r = unlistDish(s, cmd.shopId, cmd.slotIndex);
      if (!r.ok) return err(r.error);
      break;
    }

    case "discardDish": {
      const r = discardDish(s, cmd.dishId);
      if (!r.ok) return err(r.error);
      break;
    }

    case "setGuestPrefs": {
      const okCap = (v: unknown) => v === undefined || (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1_000_000_000_000);
      if (cmd.complaintStance !== undefined) {
        if (!["soft", "balanced", "firm"].includes(cmd.complaintStance)) return err("處理偏好無效");
        s.guestPrefs.complaintStance = cmd.complaintStance;
      }
      if (cmd.autoReplyReviews !== undefined) {
        if (typeof cmd.autoReplyReviews !== "boolean") return err("設定無效");
        s.guestPrefs.autoReplyReviews = cmd.autoReplyReviews;
      }
      if (cmd.reviewByStars !== undefined) {
        const out: Record<string, ReviewReplyId> = {};
        for (const [k, v] of Object.entries(cmd.reviewByStars)) {
          if (!["1", "2", "3", "4", "5"].includes(k) || !["polite", "funny", "sincere", "ignore"].includes(v)) return err("評價設定無效");
          out[k] = v;
        }
        s.guestPrefs.reviewByStars = out;
      }
      if (cmd.complaint !== undefined) {
        const c = cmd.complaint;
        const okOpt = (v: unknown) => v === undefined || ["apologize", "comp", "refund", "decline"].includes(v as string);
        if (typeof c !== "object" || c === null || !okOpt(c.normal) || !okOpt(c.demanding) || !okCap(c.cap)) return err("客訴設定無效");
        s.guestPrefs.complaint = { normal: c.normal, demanding: c.demanding, cap: c.cap ? Math.round(c.cap) : undefined };
      }
      if (cmd.legal !== undefined) {
        const l = cmd.legal;
        const okPlan = (v: unknown) => v === undefined || ["settle", "self", "lawyer", "hard"].includes(v as string);
        if (typeof l !== "object" || l === null || !okPlan(l.small) || !okPlan(l.mid) || !okPlan(l.large) || !okCap(l.cap)) return err("法律糾紛設定無效");
        s.guestPrefs.legal = { small: l.small, mid: l.mid, large: l.large, cap: l.cap ? Math.round(l.cap) : undefined };
      }
      break;
    }

    case "contribute": {
      const r = contribute(s, cmd.taskId, actor);
      if (!r.ok) return err(r.error);
      break;
    }

    case "startTech": {
      const r = startTech(s, cmd.id, cmd.plan);
      if (!r.ok) return err(r.error);
      break;
    }

    case "techExperiment": {
      const r = techExperiment(s, cmd.id, cmd.optionId, cmd.analysis);
      if (!r.ok) return err(r.error);
      bump(s, "handled");
      break;
    }

    case "cancelTech": {
      const r = cancelTech(s, cmd.id);
      if (!r.ok) return err(r.error);
      break;
    }

    case "signTenant": {
      const r = signTenant(s, cmd.candidateId, cmd.slot);
      if (!r.ok) return err(r.error);
      break;
    }

    case "counterTenant": {
      const r = counterTenant(s, cmd.candidateId, cmd.rentMult);
      if (!r.ok) return err(r.error);
      break;
    }

    case "declineTenant": {
      const r = declineTenant(s, cmd.candidateId);
      if (!r.ok) return err(r.error);
      break;
    }

    case "resolveTenantAsk": {
      const r = resolveTenantAsk(s, cmd.id, cmd.accept === true);
      if (!r.ok) return err(r.error);
      break;
    }

    case "resolveRenewal": {
      if (!["renew", "raise", "release"].includes(cmd.action)) return err("操作無效");
      const r = resolveRenewal(s, cmd.uid, cmd.action);
      if (!r.ok) return err(r.error);
      break;
    }

    case "terminateLease": {
      const r = terminateLease(s, cmd.shopId);
      if (!r.ok) return err(r.error);
      break;
    }

    case "inviteTenant": {
      const r = inviteTenant(s, String(cmd.category), cmd.span, cmd.shopId === undefined ? undefined : String(cmd.shopId));
      if (!r.ok) return err(r.error);
      break;
    }

    case "renameShop": {
      const shop = findShop(cmd.shopId);
      if (!shop) return err("找不到這間店");
      if (shop.mode === "lease") return err("出租中的店名稱由租戶品牌決定");
      const n = cleanShopName(cmd.name);
      if (!n) return err(`店名要 1–${SHOP_NAME_MAX} 個字`);
      if (nameTaken(n, shop.id)) return err("已經有同名的店了");
      shop.name = n;
      shop.nameScore = { name: n, score: ruleNameScore(n, CATEGORY_BY_ID[shop.category]?.name ?? ""), by: "rule" };
      break;
    }

    case "closeShop": {
      const shop = findShop(cmd.shopId);
      if (!shop) return err("找不到這間店");
      if (shop.mode === "lease") return err("出租中的店請用「解約」或「收回自營」");
      if (s.builds.some((b) => b.shopId === shop.id)) return err("翻新施工中，完工後才能歇業");
      if (s.shops.length <= 1) return err("商場至少要留一間店");
      const old = shop.name;
      vacate(s, shop);
      addLog(s, "build", `「${old}」歇業了，店面空出來了。`);
      break;
    }

    case "setLease": {
      // 「改為出租」已移除（只有直營與招商）；改回直營一律可以（舊的自行出租店、重整時銀行強制轉出租的店）
      if (cmd.enabled) return err("「改為出租」已取消，要出租請用招商");
      const shop = findShop(cmd.shopId);
      if (!shop) return err("找不到這間店");
      if (shop.tenant && !shop.tenant.own) return err("這是簽約的租戶，要解約請到「開發 → 招商」（有違約金）");
      if (isForcedLease(s, shop.id)) return err("重整期間，這間店是銀行要求轉成出租的，還清貸款後才能改回直營");
      // 租戶自己出錢升的級（含施工中的）不會留給房東
      const paid = shop.tenant?.paidLevel;
      s.builds = s.builds.filter((b) => !(b.shopId === shop.id && b.kind === "upgrade" && b.cost === 0));
      if (paid !== undefined && shop.level > paid) {
        shop.level = paid;
        addLog(s, "build", `「${shop.name}」收回自營，租戶出錢加裝的部分撤走，回到 Lv.${paid}。`);
      }
      shop.mode = "direct";
      shop.tenant = null;
      break;
    }

    case "takeLoan": {
      const r = takeLoan(s, cmd.product, cmd.amount, cmd.terms?.climate);
      if (!r.ok) return err(r.error);
      break;
    }

    case "repayLoan": {
      const r = repayLoan(s, cmd.loanId, cmd.amount);
      if (!r.ok) return err(r.error);
      break;
    }

    case "fileRehab": {
      const r = fileRehab(s);
      if (!r.ok) return err(r.error);
      break;
    }

    case "fileBankruptcy": {
      const r = fileBankruptcy(s);
      if (!r.ok) return err(r.error);
      break;
    }

    case "submitPlan": {
      const r = submitPlan(s, cmd.rate);
      if (!r.ok) return err(r.error);
      break;
    }

    case "extendLoans": {
      const r = extendLoans(s);
      if (!r.ok) return err(r.error);
      break;
    }

    case "setBizInsurance": {
      const r = setBizInsurance(s, cmd.level);
      if (!r.ok) return err(r.error);
      break;
    }

    case "rehire": {
      const r = rehire(s, cmd.shopId);
      if (!r.ok) return err(r.error);
      break;
    }
    case "payBill": {
      const r = payBillNow(s, cmd.uid);
      if (!r.ok) return err(r.error);
      break;
    }

    default:
      return err("未知的指令");
  }

  syncWorkshop(s); // 指令可能解鎖新素材或線索（刺探情報、簽約…）
  trackActor(s, actor, cmd.type);
  bump(s, `cmd_${cmd.type}`);
  checkStarters(s);
  return { ok: true, state: s };
}
