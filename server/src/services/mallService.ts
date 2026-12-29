import { SportsPress } from "../world/sportsPress";
import { cloneState, serializeState } from "../sim/clone";
import { LevyService } from "../special/levy";
import { specialBase, specialMoney, specialWallet } from "../sim/special";
import { randomInt } from "node:crypto";
import { MALL_RENAME, mallRenameCost, timeInfo,
  CATEGORY_BY_ID,
  CORPORATE_STAKE_CAP_PCT,
  CORPORATE_TOTAL_CAP_PCT,
  DISCLOSURE_PCT,
  corporateCap,
  corporateRoomValue,
  disclosureCrossing,
  financeBlocker,
  CLIMATES,
  LENDERS,
  LENDER_ORDER,
  PRODUCTS,
  PRODUCT_ORDER,
  creditClimate,
  underwrite,
  underwriteInput,
  type Climate,
  type FinanceView,
  MARKET_FEE_RATE,
  MARKET_TAX_RATE,
  buyQuote,
  corporateSellQuote,
  OPEN_PLAN_FLAG,
  openPlanEnabled,
  stockGroupOf,
  type CorporateAccount,
  type CorporateHolding,
  type CorporateView,
  type TradeResult,
  dayOfGstep,
  gstepAt,
  gstepOf,
  realMsOfGstep,
  AM_OPEN,
  STEPS_PER_DAY,
  stepOfDayOf,
  INSPECTIONS,
  PRESENCE_WINDOW_MS,
  PROMO_BY_ID,
  REGULAR_BY_ID,
  SUPPLIER_BY_ID,
  LEVELS,
  STARTER_QUESTS,
  TECHS,
  TECH_BY_ID,
  ZONES,
  ZONE_BY_ID,
  FACILITY_BY_KIND,
  ROLE_IDS,
  categoryHasStock,
  publicPatrol,
  mallScore,
  mallStars,
  isPaused,
  reanchor,
  DEFAULT_CATCHUP_SPEED,
  DEFAULT_SERVER_CLOCK,
  REAL_HOURS_PER_GAME_DAY,
  SLOWEST_SPEED,
  TENDER,
  TICKS_PER_DAY,
  RELATED_TAIL_MS,
  BUYBACK_MAX_CASH_PCT,
  EQUITY_MIN_ACTIVE_DAYS,
  EQUITY_MIN_MALL_REVENUE,
  equityBlocker,
  dayOfTick,
  artistsOf,
  JOB_BY_ID,
  SPECIALTY_NAME,
  CONTROLLER_TITLE,
  DIVIDEND_COOLDOWN_MS,
  DORMANT_DAYS,
  DORMANT_WARN_DAYS,
  TAKEOVER,
  dormancyOf,
  CAPITAL_REQUEST_TTL_MS,
  capitalDirectOpen,
  capitalDirectRoom,
  takeoverRoom,
  DIVIDEND_MAX_CASH_PCT,
  DIVIDEND_MIN,
  FOUNDING_COST,
  ventureBookValue,
  specOfKey,
  finRecordBlockers,
  type PersonaId,
  foundingFee,
  GROUP_HOLDING,
  HOLDING,
  exceedsHoldingCap,
  INITIAL_FUNDS,
  INITIAL_SHARES,
  NEW_MALL,
  localsOf,
  TIME_SCALE,
  TICK_MINUTES,
  GAME_UTC_OFFSET_HOURS,
  type Resident,
  MEDIA_ACCOUNT,
  MAX_TOTAL_SHARES,
  OFFER_TTL_MS,
  RELATED_STAKE_PCT,
  buybackPrice,
  clampToAnchor,
  scandalMult,
  UNDERCURRENT,
  specialValueMult,
  specialDirty,
  specialKindOf,
  marketConfidence,
  mallBookValue,
  ALL_VENTURE_BY_KIND,
  conservativePrice,
  corpDividendGross,
  dividendExemptRatio,
  wouldCycle,
  netAssets,
  groupCashOf,
  baseKind,
  deepOf,
  APPROVAL_TTL_MS,
  DAILY_LIMIT_MULT,
  DEFAULT_LIMIT,
  LIMIT_MAX,
  PERM_DOMAIN_NAME,
  PERM_LEVEL_NAME,
  effectiveLimit,
  isPermLevel,
  scopeOf,
  type CommandScope,
  type ApprovalView,
  type PermDomain,
  type PermLevel,
  type PermsView,
  isBigStake,
  isControlling,
  issuePrice,
  sharePct,
  sharesForCapital,
  splitDividend,
  stakeValue,
  type CapitalRequestView,
  type HoldingsView,
  type LedgerKind,
  type PersonalEquityView,
  type ShareOfferView,
  type WealthView,
  CONCEPT_BY_ID,
  type ConceptId,
  interactBlocker,
  hoursRangeLabel,
  presetOfSpeed,
  speedPreset,
  tickAt,
  type NotifyAlert,
  type MallState,
  type ServerClock,
  type MemberInfo,
  type PublicMallState,
  FACILITY_DEFS,
  type RoleId,
  type ServerMessage,
  type SpeedId,
  type GState,
  type GuildBoard,
  type IpoFacts,
  guildScore,
  rankGuild,
  INDEX_START,
  billOutstanding,
  SITE,
  siteMonthlyRent,
  siteRentScale,
  SITE_ANNOUNCE_MS,
  SITE_FEATURE,
  SITE_TRIAL_STATION,
  START_HEAT_BY_TYPE,
  siteLandPrice,
  recentDailyProfit,
  siteMoveCost,
  STATIONS,
  SITE_TIER,
  autoPickStation,
  npcOccupancy,
  stationById,
  GEO_PREF_BY_ID,
  PREFS,
  stationCapacity,
  stationZone,
  SITE_ZONES,
  STATION_TYPE_NAME,
  STATION_TIER_NAME,
  METRO_NAME,
  prefName,
  marketFee,
  authorityMember,
  BUYBACK_DISCOUNT,
  basisFor,
  bookSaleTax, pillBonus, mergedShare, TOB,
  gameYearAt,
  giftTax,
  withdrawBlocker,
  withdrawDiscount,
  liquidate,
  guardOf,
  GUARDS,
  LEGAL_DEPTS,
  legalOf,
  PR_DEPTS,
  INTEL_DEPTS,
  prOf,
  intelOf,
  smearTrue, outOfStock, SMEAR_TOPICS,
  placeName,
  type PrefId
} from "@coidle/shared";
import { newInviteCode } from "../auth/password";
import { addLog } from "../sim/state";
import { ensureWorldSalt } from "../sim/deep/salt";
import { ventureLab } from "../sim/ventureLab";
import { applyMail } from "../sim/mail";
import { tracked } from "../sim/flow";
import { deriveAlerts } from "../sim/alerts";
import { WorldService } from "../world/world";
import { MallExit } from "./mallExit";
import { claimEscrow, escrowViews, offlineOf, payDividendLines, sweepEscrow } from "../world/escrow";
import { AllianceService } from "../world/alliances";
import { TradeService } from "../world/trade";
import { isOpen } from "../sim/step";
import { CommunityService, type BrandAccount, type VentureTalk } from "../world/community";
import type { ArtistTalk } from "../world/artistTalk";
import { talentById } from "../../../shared/src/game/talent/pool";
import { insiderReport } from "../world/insider";
import { CompeteService } from "../world/compete";
import { NpcActor } from "../world/npcActor";
import { VirtualService } from "../virtual/virtualService";
import { RelationService } from "../world/relations";
import { JvService } from "../world/jv";
import { VentureSaleService, valueOfVenture } from "../world/ventureSale";
import { TenderRivalService } from "../world/tenderRivals";
import { NearbyEventService } from "../world/nearbyEvents";
import { GroupDealService } from "../world/groupDeals";
import { NAME_SCORE_VERSION, ruleNameScore } from "@coidle/shared";
import { GROUP_CARD, MEMBER_RATES, newMemberState, poolNow, poolOf, splitClearing, techFx, type GroupCardRow } from "@coidle/shared";
import { BrandEntryService, type BrandEntryHost } from "../world/brandEntry";
import { MediaService } from "../world/media";
import { TalentMarketService } from "../world/talentMarket";
import { hash32 } from "../sim/rng";
import { IpoService } from "../world/ipo";
import { HoldingService } from "../world/holding";
import type { CorpHost } from "../world/book";
import { ReitService } from "../world/reit";
import { BankruptcyService } from "../world/bankruptcy";
import { BookService } from "../world/book";
import { ResolutionService } from "../world/resolutions";
import { renameGroup } from "../sim/ventures";
import { withdrawVenture } from "../sim/groupReview";
import { TobService } from "../world/tob";
import { InsuranceService } from "../world/insurance";
import { LendingService } from "../world/lending";
import { drainRivalNotes } from "../sim/tender";
import { GovService } from "../world/gov";
import { KeibaService } from "../world/keiba";
import { SportsService } from "../world/sports";
import { testModeEnabled } from "../dev/testServer";
import { keibaSiteOf, serverRealMsAt, type KeibaBirth, type Venue } from "@coidle/shared";
import { govQuarterOf } from "@coidle/shared";
import { RailLineService } from "../world/railLines";
import { MarketService } from "../world/market";
import { StationBuild } from "./stationBuild";
import { ServiceError } from "./errors";
import { balanceRow } from "./balance";
import type { Repo } from "../db/repo";
import { advanceTo, applyCommand, createInitialState, migrateState, type Command, type CommandResult } from "../sim";

export { ServiceError };

export type Broadcast = (mallId: number, msg: ServerMessage) => void;

/** 事件導致暫停時要「跳通知」。實際的推播實作在 push.ts，這裡只依賴介面。 */
export interface Notifier {
  notifyAlerts(mallId: number, alerts: NotifyAlert[]): void;
}

type PermGate =
  | { kind: "pass"; finDecider?: boolean; spend?: { domain: PermDomain; cost: number; day: number } }
  | { kind: "deny"; error: string }
  | { kind: "queued"; error: string };

export function toPublic(s: MallState, serverTick?: number): PublicMallState {
  const { seed: _seed, cooldowns: _cooldowns, grievances: _grievances, patrol, ...rest } = s;
  // 巡店：還沒被發現的問題不能外流；只有線索的問題不透露種類與嚴重度
  const open = patrol ? { ...rest, patrol: publicPatrol(patrol) } : rest;
  return serverTick === undefined ? open : { ...open, serverTick };
}

/** 把指令轉成給隊友看的動態文字 */
export function describeCommand(s: MallState, cmd: Command, actor: string): string | null {
  const shopName = (id: string) => s.shops.find((x) => x.id === id)?.name ?? "某間店";
  switch (cmd.type) {
    case "setPr":
      return `${actor} 把公關部調成「${PR_DEPTS[cmd.level]?.name ?? ""}」`;
    case "setIntel":
      return `${actor} 把情報室調成「${INTEL_DEPTS[cmd.level]?.name ?? ""}」`;
    case "setLegal":
      return `${actor} 把法務部調成「${LEGAL_DEPTS[cmd.level]?.name ?? ""}」`;
    case "setShady":
    case "ventureSpecial":
    case "setPolitics":
    case "setHqLegal":
    case "tenderPeek":
    case "joinTie":
    case "quitTie":
      return null; // 帳務與貨源不寫進隊友動態
    case "amendTax":
      return `${actor} 做了修正申告，補繳稅款`;
    case "rowdyPolice":
      return `${actor} 打 110 報警`;
    case "rowdyCalm":
      return `${actor} 讓店長出面安撫鬧事的人`;
    case "setGuard":
      return `${actor} 把保全部調成「${GUARDS[cmd.level]?.name ?? ""}」`;
    case "touch":
      return null;
    case "setPrice":
      return `${actor} 調整了「${shopName(cmd.shopId)}」的售價`;
    case "setHours":
      return `${actor} 把${cmd.offDay ? "假日" : "平日"}營業時間改為 ${hoursRangeLabel(cmd.open, cmd.close)}`;
    case "setConcept":
      return `${actor} 把商場的定位改為「${CONCEPT_BY_ID[cmd.id as ConceptId]?.name ?? "新定位"}」`;
    case "setRestock":
      return `${actor} 修改了「${shopName(cmd.shopId)}」的自動補貨規則`;
    case "setRestockBudget":
      return `${actor} 把全商場的補貨預算倍率調成 ×${cmd.mult}`;
    case "setRestockMany":
      return `${actor} 批次修改了 ${cmd.shopIds.length} 間店的自動補貨規則`;
    case "orderStock":
      return `${actor} 為「${shopName(cmd.shopId)}」${cmd.rush ? "急件" : "手動"}進貨 ${cmd.qty} 份`;
    case "setCleaning":
      return `${actor} 把清潔等級調到 ${cmd.level}`;
    case "setCrew":
      return `${actor} 把${cmd.kind === "cleaning" ? "清潔員" : "維修技師"}調成 ${cmd.staff} 人`;
    case "setMaintenance":
      return `${actor} 把設備維護等級調到 ${cmd.level}`;
    case "buildShop":
      return `${actor} 開始興建「${CATEGORY_BY_ID[cmd.category]?.name ?? "新店"}」`;
    case "cancelBuild":
      return `${actor} 取消了一項施工`;
    case "expandZone":
      return `${actor} 擴建了「${ZONE_BY_ID[cmd.zone]?.name ?? "區域"}」`;
    case "buildFacility":
      return `${actor} 開始興建「${FACILITY_BY_KIND[cmd.kind]?.name ?? "設施"}」的下一${FACILITY_BY_KIND[cmd.kind]?.unit ?? "單位"}`;
    case "setFacilityOps":
      return `${actor} 調整了「${FACILITY_BY_KIND[cmd.kind]?.name ?? "設施"}」的營運設定`;
    case "maintainFacility":
      return `${actor} 維護了「${FACILITY_BY_KIND[cmd.kind]?.name ?? "設施"}」`;
    case "acceptFacilityOffer":
      return `${actor} 把「${FACILITY_BY_KIND[cmd.kind]?.name ?? "設施"}」交給營運商經營`;
    case "declineFacilityOffer":
      return `${actor} 婉拒了「${FACILITY_BY_KIND[cmd.kind]?.name ?? "設施"}」的營運商`;
    case "counterFacilityOffer":
      return `${actor} 向「${FACILITY_BY_KIND[cmd.kind]?.name ?? "設施"}」的營運商還價`;
    case "resolveFacilityRenewal":
      return `${actor} 處理了「${FACILITY_BY_KIND[cmd.kind]?.name ?? "設施"}」的續約`;
    case "endFacilityLease":
      return `${actor} 收回「${FACILITY_BY_KIND[cmd.kind]?.name ?? "設施"}」自營`;
    case "upgradeShop":
      return `${actor} 讓「${shopName(cmd.shopId)}」開始翻新`;
    case "setPriceBulk":
      return `${actor} 把一批店面的標價設成參考價的 ${Number(cmd.pct)}%`;
    case "setAutoPrice":
      return `${actor} ${cmd.on ? "開啟" : "關閉"}了一間店的自動定價`;
    case "clearLegacy":
      return `${actor} 清掉了一個店面的舊裝潢`;
    case "enlargeShop":
      return `${actor} 把「${shopName(cmd.shopId)}」原地擴成大店`;
    case "convertShop":
      return `${actor} 把「${shopName(cmd.shopId)}」改建成${CATEGORY_BY_ID[cmd.category]?.name ?? "別的業態"}`;
    case "moveShop":
      return `${actor} 讓「${shopName(cmd.shopId)}」開始搬遷`;
    case "refreshShop":
      return `${actor} 幫「${shopName(cmd.shopId)}」辦了一場新鮮活動`;
    case "refreshMany":
      return `${actor} 一次幫 ${cmd.shopIds.length} 間店辦新鮮活動`;
    case "resolveEvent":
      return `${actor} 處理了一個待決事件`;
    case "resolveAllDefault":
      return `${actor} 把待決事件全部採預設處理`;
    case "setLease":
      return `${actor} 調整了「${shopName(cmd.shopId)}」的出租設定`;
    case "resolveInbox": {
      const item = s.inbox.find((i) => i.uid === cmd.uid);
      return item?.kind === "review" ? `${actor} 回覆了一則評價` : `${actor} 處理了一則客訴`;
    }
    case "patrolStart":
      return `${actor} 開始巡店`;
    case "patrolInspect":
    case "patrolChat":
    case "patrolDeepen":
      return null; // 巡店中的檢查動作不洗版團隊動態
    case "patrolFix":
      return `${actor} 處理了一個巡店發現的問題`;
    case "patrolEnd":
      return `${actor} 結束了巡店`;
    case "walkFloor":
      return `${actor} 巡了一圈場`;
    case "walkAct":
      return null; // 巡場中的小動作不洗版團隊動態
    case "setGuestPrefs":
      return `${actor} 調整了客人互動的處理偏好`;
    case "chooseSupplier":
      return `${actor} 把${SUPPLIER_BY_ID[cmd.supplierId] ? `「${SUPPLIER_BY_ID[cmd.supplierId]!.name}」` : "供應商"}設為主力供應商`;
    case "signContract":
      return `${actor} 和「${SUPPLIER_BY_ID[cmd.supplierId]?.name ?? "供應商"}」簽了 ${cmd.days} 天長約`;
    case "cancelContract":
      return `${actor} 提前解除了與「${SUPPLIER_BY_ID[cmd.supplierId]?.name ?? "供應商"}」的長約`;
    case "regularVoice":
      return `${actor} 回應了熟客的一則話`;
    case "setMembership":
      return `${actor} 調整了會員點數的回饋率`;
    case "legalAction":
      return `${actor} 處理了一件法律糾紛`;
    case "setInsurance":
      return `${actor} 調整了賠償責任保險`;
    case "takeLoan":
      return `${actor} 向金融機構申請了「${PRODUCTS[cmd.product]?.name ?? "貸款"}」`;
    case "repayLoan":
      return `${actor} 還了一筆貸款`;
    case "setBizInsurance":
      return `${actor} 調整了營業中斷險`;
    case "fileRehab":
      return `${actor} 向法院申請了民事再生`;
    case "fileBankruptcy":
      return `${actor} 申請了破產`;
    case "submitPlan":
      return `${actor} 提出了再生計畫（清償率 ${cmd.rate}%）`;
    case "extendLoans":
      return `${actor} 與銀行協商了展期`;
    case "rehire":
      return `${actor} 招募了店員`;
    case "payBill":
      return `${actor} 提前繳了一筆稅金／帳單`;
    case "setSupplyPrefs":
      return `${actor} 調整了供應商的自動備援${cmd.backup ? "與首選備用供應商" : ""}設定`;
    case "schedulePromo": {
      const name = PROMO_BY_ID[cmd.defId]?.name ?? "活動";
      return cmd.startTick === undefined || cmd.startTick <= s.tick ? `${actor} 開辦了「${name}」` : `${actor} 排程了「${name}」`;
    }
    case "cancelPromo": {
      const sc = s.promos.scheduled.find((x) => x.uid === cmd.uid);
      return `${actor} 取消了排程的「${(sc && PROMO_BY_ID[sc.defId]?.name) ?? "活動"}」`;
    }
    case "prepareInspection": {
      const n = s.inspections.pending.find((x) => x.uid === cmd.uid);
      const kind = n ? INSPECTIONS[n.kind].name : "稽查";
      return `${actor} 為${kind}做了準備（${{ none: "照常營業", basic: "例行整理", full: "全力備戰" }[cmd.level]}）`;
    }
    case "contribute":
      return `${actor} 認領了團隊事件的一項任務`;
    case "startTech":
      return `${actor} 開始研發科技「${TECH_BY_ID[cmd.id]?.name ?? "新科技"}」`;
    case "techExperiment":
      return `${actor} 處理了一個科研實驗事件`;
    case "cancelTech":
      return `${actor} 取消了科技「${TECH_BY_ID[cmd.id]?.name ?? "新科技"}」的研發`;
    case "signTenant": {
      const c = s.leasing.candidates.find((x) => x.id === cmd.candidateId);
      return `${actor} 和品牌「${c?.brand ?? "新租戶"}」簽了租約`;
    }
    case "counterTenant":
      return `${actor} 向候選品牌還價`;
    case "declineTenant":
      return null;
    case "resolveRenewal":
      return `${actor} 處理了一份租約續約`;
    case "resolveTenantAsk":
      return `${actor} 回覆了租戶的小請求`;
    case "inviteTenant":
      return `${actor} 發出了招商邀約`;
    case "terminateLease":
      return `${actor} 提前解除了「${shopName(cmd.shopId)}」的租約`;
    case "renameShop":
      return `${actor} 把「${shopName(cmd.shopId)}」改名為「${String(cmd.name).slice(0, 12)}」`;
    case "closeShop":
      return `${actor} 讓「${shopName(cmd.shopId)}」歇業了`;
    case "startRnd":
      return `${actor} 讓「${shopName(cmd.shopId)}」開始研發新作品`;
    case "refineDish":
      return `${actor} 讓「${shopName(cmd.shopId)}」精進了一道作品`;
    case "cancelRnd":
      return `${actor} 取消了「${shopName(cmd.shopId)}」的研發`;
    case "foundGroup":
      return `${actor} 設立了集團「${String(cmd.name).slice(0, 16)}」`;
    case "renameGroup":
      return `${actor} 把集團改名為「${String(cmd.name).slice(0, 16)}」`;
    case "foundVenture":
      return `${actor} 開辦了新事業`;
    case "staffingOps":
      return `${actor} 調整了人力派遣・教育的經營`;
    case "renameVenture":
      return `${actor} 把事業改名為「${String(cmd.name).slice(0, 16)}」`;
    case "reviewChoice":
      return `${actor} 對事業的改善計畫做了決定（${cmd.choice === "withdraw" ? "撤退" : "改善"}）`;
    case "withdrawVenture":
      return `${actor} 撤退了一個事業`;
    case "groupTransfer":
      return `${actor} 在集團內撥款 ¥${Math.round(cmd.amount).toLocaleString("en-US")}`;
    case "groupBorrow":
      return `${actor} 代表集團借款 ¥${Math.round(cmd.amount).toLocaleString("en-US")}`;
    case "groupRepay":
      return `${actor} 提前償還集團借款`;
    case "opsSet":
      return `${actor} 調整了事業的經營方針`;
    case "agency":
      return `${actor} 調整了品牌代理`;
    case "opsChoice":
      return `${actor} 裁決了事業的一件事`;
    case "upgradeGroupFunds":
      return `${actor} 把集團改成資金分配制`;
    case "ventureOps":
      return `${actor} 調整了事業的經營`;
    case "resolveVentureEvent":
      return `${actor} 處理了事業的狀況`;
    case "ventureAct":
      return `${actor} 在事業裡執行了「${deepOf(baseKind(String(cmd.kind)))?.actions[String(cmd.action)]?.label ?? "專屬動作"}」`;
    case "tenderBid":
      return `${actor} 替事業投了政府標案`;
    case "tenderWithdraw":
      return `${actor} 撤回了一份政府標案的投標`;
    case "resolveStaffingEvent":
      return `${actor} 處理了人力派遣・教育的狀況`;
    case "resolveRndEvent":
      return `${actor} 處理了「${shopName(cmd.shopId)}」研發途中的狀況`;
    case "tastingAction":
      return `${actor} 處理了一份研發成果`;
    case "listDish":
      return `${actor} 把新作品上架到「${shopName(cmd.shopId)}」`;
    case "unlistDish":
      return `${actor} 調整了「${shopName(cmd.shopId)}」的上架作品`;
    case "discardDish":
      return null;
    case "regularAction": {
      const name = REGULAR_BY_ID[cmd.regularId]?.name ?? "常客";
      const verb = { greet: "聊了聊", remember: "記住了喜好", gift: "送了小禮" }[cmd.action];
      return `${actor} 和常客「${name}」${cmd.action === "greet" ? verb : `：${verb}`}`;
    }
  }
}

export interface ClockPatch {
  speed?: SpeedId;
  paused?: boolean;
  pauseOnEvents?: boolean;
  /** 1–14 天；null＝關閉 */
  idlePauseDays?: number | null;
}

/**
 * 商場服務：把「真實時間 → 這座商場的 tick」「模擬引擎」「資料庫」「即時推播」串起來。
 * 所有操作都是同步的（node:sqlite），所以同一座商場不會有交錯的競態。
 */
/** 集團本部能下的指令：事業、集團庫、標案 */
const HQ_COMMANDS = new Set<Command["type"]>(["renameGroup", "foundVenture", "renameVenture", "reviewChoice", "withdrawVenture", "groupTransfer", "groupBorrow", "groupRepay", "opsChoice", "agency", "opsSet", "staffingOps", "ventureOps", "resolveVentureEvent", "ventureAct", "tenderBid", "tenderWithdraw", "resolveStaffingEvent", "ventureSpecial", "setPolitics", "setHqLegal", "tenderPeek"]);

export class MallService {
  private cache = new Map<number, MallState>();
  private lastEmittedTick = new Map<number, number>();
  private listeners = new Set<Broadcast>();
  /** 每座商場目前有幾個 WebSocket 連線（用來判斷「有沒有人在場」） */
  private connections = new Map<number, number>();
  /** 商場 → 成員 → 目前連線數（只含真的成員，旁觀的 Overseer 不算） */
  private presence = new Map<number, Map<number, number>>();
  /** 跨商場世界：公開名錄、賽季 */
  readonly world: WorldService;
  /** 聯名協議（跨商場合作） */
  readonly alliances: AllianceService;
  /** 貿易（調貨與支援） */
  readonly trade: TradeService;
  /** 商戰搶客 */
  readonly compete: CompeteService;
  /** 虛擬社群「町聲」 */
  readonly community: CommunityService;
  readonly press: SportsPress;
  readonly levy: LevyService;
  readonly nearby: NearbyEventService;
  /** NPC 商場的自動出手與回覆 */
  readonly npcActor: NpcActor;
  /** 虛擬玩家（docs/virtual-players.md）：對外沒有任何標示，只有管理室看得到 */
  readonly virtual: VirtualService;
  readonly relations: RelationService;
  /** 合資事業 */
  readonly jv: JvService;
  readonly insurance: InsuranceService;
  readonly lending: LendingService;
  /** 事業出售 */
  readonly sales: VentureSaleService;
  readonly tenderRivals: TenderRivalService;
  readonly deals: GroupDealService;
  readonly brandEntries: BrandEntryService;
  readonly media: MediaService;
  readonly talentMarket: TalentMarketService;
  readonly ipo: IpoService;
  readonly holding: HoldingService;
  readonly reit: ReitService;
  readonly bankruptcy: BankruptcyService;
  readonly book: BookService;
  readonly resolutions: ResolutionService;
  readonly tob: TobService;
  readonly railLines: RailLineService;
  /** 股票市場：玩家用個人錢包買賣虛構集團的股票（和商場無關） */
  readonly market: MarketService;
  private lastSnapshotDay = -1;
  private lastDirectory = new Map<number, number>();

  constructor(
    readonly repo: Repo,
    private readonly now: () => number = Date.now,
    private notifier: Notifier | null = null,
  ) {
    this.initServerClock();
    ensureWorldSalt(repo);
    this.market = new MarketService(repo, now, () => this.serverClock);
    this.market.setGroupNamer((key) => {
      const gid = MallService.groupIdOf(key);
      return gid === null ? null : this.listingOf(gid).name;
    });
    this.market.setCorporateSink((mallId, gross, exempt, note) => {
      this.mutate(mallId, (s) => {
        // 配息不當場扣稅：全額入公司資金、算進今天的投資損益；益金不算入的部分決算時不課稅
        s.funds += gross;
        s.today.invest = (s.today.invest ?? 0) + gross;
        s.today.investExempt = (s.today.investExempt ?? 0) + exempt;
      });
      this.logActivity(mallId, "投資", note);
    });
    this.world = new WorldService(repo, now);
    this.alliances = new AllianceService(repo, this.world, now, {
      snapshot: (id) => {
        const s = this.sync(id);
        return { level: s.level, score: Math.round(mallScore(s) * 10) / 10, funds: s.funds };
      },
      spend: (id, amount) => this.spend(id, amount),
      deliver: (id) => {
        this.sync(id);
      },
      assertCanInteract: (id) => this.assertCanInteract(id),
      related: (a, b) => this.related(a, b),
    });
    const residents = () => repo.allMallIds().filter((id) => !repo.isSandbox(id) && repo.groupOfHq(id) === null).slice(0, 16).flatMap((id) => localsOf(`m:${id}`));
    const moment = (at: number) => timeInfo(repo.serverTick(at));
    const reply = (to: number, by: Resident, text: string, at: number) => this.community.db.add({ ts: at, visible_at: at, author_key: by.key, author_name: by.name, handle: by.handle, author_kind: "resident", kind: "reply", reply_to: to, text, reviewed: 1, base_likes: Math.floor(Math.random() * 18) });
    this.press = new SportsPress({
      getMeta: (k) => repo.getMeta(k),
      setMeta: (k, v) => repo.setMeta(k, v),
      now,
      moment,
      reply,
      residents,
      world: () => this.sports.world(),
      gameAt: (day, hour) => this.gameAt(day, hour),
      skip: (c) => !!c.owner && repo.isSandbox(c.owner.mall),
      post: (text, at, ai) => this.community.db.add({ ts: at, visible_at: at, author_key: MEDIA_ACCOUNT.key, author_name: MEDIA_ACCOUNT.name, handle: MEDIA_ACCOUNT.handle, author_kind: "media", kind: "news", text, reviewed: ai ? 0 : 1, base_likes: 30 + Math.floor(Math.random() * 90), base_reposts: 8 + Math.floor(Math.random() * 30) }),
    });
    this.levy = new LevyService({
      now: () => this.now(),
      serverTick: () => this.serverTick(),
      getMeta: (k) => repo.getMeta(k),
      setMeta: (k, v) => repo.setMeta(k, v),
      exists: (id) => !!repo.mallById(id),
      nameOf: (id) => this.mallNameOf(id),
      openMalls: () =>
        repo.allMallIds().flatMap((id) => {
          if (repo.isSandbox(id) || repo.groupOfHq(id) !== null) return [];
          const stage = this.load(id).insolvency?.stage;
          return stage === "bankrupt" || stage === "closed" ? [] : [{ id, name: this.mallNameOf(id) }];
        }),
      ownedBy: (id, username) => !!repo.mallById(id) && repo.members(id).some((m) => m.isOwner && repo.userById(m.userId)?.username === username),
      state: (id) => this.load(id),
      issue: (id, amount, dueTick) =>
        this.mutate(id, (s) => {
          s.tax.bills.push({ uid: `levy-${id}`, kind: "founding_levy", label: "營業登記開辦規費（追徵）", amount, createdTick: s.tick, dueTick, paid: 0, lateFee: 0 });
          addLog(s, "warn", `📑 商場營業登記所送達追徵催告書：開辦規費 ¥${amount.toLocaleString("en-US")}，請到稅務頁查看。`);
        }),
      post: (text, visibleAt) => void this.community.db.add({ ts: visibleAt, visible_at: visibleAt, author_key: MEDIA_ACCOUNT.key, author_name: MEDIA_ACCOUNT.name, handle: MEDIA_ACCOUNT.handle, author_kind: "media", kind: "news", text, reviewed: 1, base_likes: 120, base_reposts: 60 }),
      newsPosts: () => this.community.db.newsBy(MEDIA_ACCOUNT.key),
      reply,
      moment,
      residents,
    });
    this.community = new CommunityService(repo, now, {
      cashTalk: () => repo.allMallIds().flatMap((mallId) => {
        const t = this.load(mallId).cashTrouble?.talk;
        return t ? [{ mallId, ...t }] : [];
      }),
      stocks: this.market.stockBoard(),
      entries: () => this.world.view().entries,
      resolve: (key) => this.world.resolve(key),
      ventures: () => this.ventureTalk(),
      artists: () => this.artistTalk(),
      brands: () => this.brandAccounts(),
      groupOf: (userId) => this.holding.db.groups().find((g) => this.holding.controllerOf(g.id) === userId)?.name,
      canOperate: (userId, id) => !!this.repo.member(id, userId) && (this.repo.sharesOf(id, userId) >= 1 || this.groupAccess(id, userId) !== null),
      brandEffect: (stateId, data) => {
        if (!this.repo.mallById(stateId)) return;
        const t = now();
        this.repo.addMail(stateId, "social_effect", { type: "brand", ...data }, t, t, this.repo.serverTick(t));
      },
      groupMalls: (stateId) => {
        const gid = this.repo.groupOfHq(stateId);
        return gid === null ? [stateId] : this.holding.db.mallsOfGroup(gid).map((x) => x.mall_id);
      },
      bizTag: (id) => this.bizTag(id),
      openNow: (id) => {
        const st = this.peek(id);
        return !!st && isOpen(st, timeInfo(st.tick));
      },
      issuesOf: (id) => {
        const st = this.peek(id);
        return st ? SMEAR_TOPICS.filter((t) => smearTrue(st, t.id)).map((t) => t.id) : [];
      },
      lacking: (id) => [...new Set((this.peek(id)?.shops ?? []).filter(outOfStock).map((x) => CATEGORY_BY_ID[x.category]!.name))].slice(0, 4),
      allies: (id) => (repo.alliancesOf(`m:${id}`, ["active"]) as { a_key: string; b_key: string }[]).map((r) => (r.a_key === `m:${id}` ? r.b_key : r.a_key)).filter((k) => k.startsWith("m:")).map((k) => Number(k.slice(2))),
      sameOwner: (a, b) => this.related(a, b),
      virtual: (id) => repo.isVirtualMall(id),
      effect: (id, type, bonus) => {
        if (!repo.mallById(id)) return; // 已經收掉的商場
        const t = now();
        repo.addMail(id, "social_effect", { type, ...bonus }, t, t, repo.serverTick(t));
        this.sync(id);
      },
    });
    this.compete = new CompeteService(repo, this.world, now, {
      evidence: (key) => this.community.evidence(key),
      moles: () => this.community.db,
      insider: (id) => insiderReport(this.sync(id)),
      chatter: (e) => (e.kind === "troll" ? this.community.trollBurst(e.targetKey, e.good === true, e.posts) : e.kind === "exposed" ? this.community.exposedPost(e.targetKey) : this.community.smearPost(e.targetKey, e.topic!, e.weekly === true)),
      snapshot: (id) => ({ level: this.sync(id).level }),
      spend: (id, amount) => this.spend(id, amount),
      deliver: (id) => {
        this.sync(id);
      },
      assertCanInteract: (id) => this.assertCanInteract(id),
      related: (a, b) => this.related(a, b),
      tech: (id) => techFx(this.sync(id).tech.done),
      guardLevel: (id) => guardOf(this.sync(id)),
      rowdyState: (id) => this.sync(id).rowdy,
      intelLevel: (id) => intelOf(this.sync(id)),
      prLevel: (id) => prOf(this.sync(id)),
      smearTrue: (id, topic) => smearTrue(this.sync(id), topic),
      legalLevel: (id) => legalOf(this.sync(id)),
      evadeTier: (id) => this.sync(id).shady?.hiddenTier ?? 0,
      ties: (id) => this.sync(id).ties ?? {},
      inGroup: (id) => this.inGroup(id),
      groupDirt: (id) => this.groupDirt(id),
    });
    this.nearby = new NearbyEventService(repo, this.world, now, {
      deliver: (id) => {
        this.sync(id);
      },
      related: (a, b) => this.related(a, b),
    });
    this.trade = new TradeService(
      repo,
      now,
      {
        peek: (id) => this.sync(id),
        mutate: (id, fn) => this.mutate(id, fn),
        deliver: (id) => {
          this.sync(id);
        },
        assertCanInteract: (id) => this.assertCanInteract(id),
        related: (a, b) => this.related(a, b),
      },
      (id) => this.repo.mallById(id)?.name ?? "友好商場",
      (npcId) => (this.world.npc.isHidden(npcId) ? null : this.world.npc.entryAny(npcId)?.name ?? null),
    );
    this.npcActor = new NpcActor(repo, this.world, this.alliances, this.compete, now, {
      peek: (id) => this.sync(id),
      deliver: (id) => {
        this.sync(id);
      },
    });
    this.npcActor.nearby = this.nearby;
    this.virtual = new VirtualService(repo, this, now);
    this.relations = new RelationService(repo, now);
    this.relations.expand = (key) => this.groupKeys(key);
    this.npcActor.relationOf = (a, b) => this.relations.value(a, b);
    this.jv = new JvService(
      repo,
      now,
      {
        peek: (id) => this.sync(id),
        mutate: (id, fn) => this.mutate(id, fn),
        deliver: (id) => {
          this.sync(id);
        },
        assertCanInteract: (id) => this.assertCanInteract(id),
        related: (a, b) => this.related(a, b),
        assertInWorld: (id) => this.assertInWorld(id),
      },
      this.relations,
      (id) => this.repo.mallById(id)?.name ?? "合資夥伴",
    );
    this.insurance = new InsuranceService(
      repo,
      now,
      {
        peek: (id) => this.sync(id),
        mutate: (id, fn) => this.mutate(id, fn),
        related: (a, b) => this.related(a, b),
        assertInWorld: (id) => this.assertInWorld(id),
        assertCanInteract: (id) => this.assertCanInteract(id),
      },
      (id) => this.repo.mallById(id)?.name ?? "保險公司",
    );
    this.lending = new LendingService(
      repo,
      now,
      {
        peek: (id) => this.sync(id),
        mutate: (id, fn) => this.mutate(id, fn),
        related: (a, b) => this.related(a, b),
        assertInWorld: (id) => this.assertInWorld(id),
        assertCanInteract: (id) => this.assertCanInteract(id),
        serverTick: () => this.serverTick(),
      },
      (id) => this.repo.mallById(id)?.name ?? "金融業",
    );
    this.sales = new VentureSaleService(
      repo,
      now,
      {
        peek: (id) => this.sync(id),
        mutate: (id, fn) => this.mutate(id, fn),
        deliver: (id) => {
          this.sync(id);
        },
        assertCanInteract: (id) => this.assertCanInteract(id),
        related: (a, b) => this.related(a, b),
        assertInWorld: (id) => this.assertInWorld(id),
      },
      this.relations,
      (id) => this.repo.mallById(id)?.name ?? "買方",
    );
    this.tenderRivals = new TenderRivalService(
      repo,
      now,
      { related: (a, b) => this.related(a, b), assertInWorld: (id) => this.assertInWorld(id) },
      (id) => this.repo.mallById(id)?.name ?? "其他集團",
    );
    const entryHost: BrandEntryHost = {
      peek: (id) => this.sync(id),
      assertInWorld: (id) => this.assertInWorld(id),
      assertCanInteract: (id) => this.assertCanInteract(id),
      assertBoss: (id, uid, what) => {
        const gid = this.repo.groupOfHq(id);
        if (gid === null) this.assertAuthority(id, uid, what);
        else if (this.holding.controllerOf(gid) !== uid) throw new ServiceError(403, `只有集團掌權者可以${what}`);
      },
      eligibleMalls: (owner) => {
        const gid = this.repo.groupOfHq(owner);
        return gid === null ? [owner] : this.holding.db.mallsOfGroup(gid).filter((x) => x.shares > 0).map((x) => x.mall_id);
      },
      ownersOf: (mallId) => [...new Set([mallId, ...this.holding.db.groupsOfMall(mallId).filter((x) => x.shares > 0).flatMap((x) => this.repo.hqOfGroup(x.group_id) ?? [])])],
      nameOf: (id) => this.mallNameOf(id),
      groupNameOf: (owner) => {
        const gid = this.repo.groupOfHq(owner);
        return gid === null ? undefined : this.holding.db.group(gid)?.name;
      },
      mutate: (id, fn) => this.mutate(id, fn),
      mail: (id, kind, payload) => {
        const t = this.now();
        this.repo.addMail(id, kind, payload, t, t, this.repo.serverTick(t));
        this.sync(id);
      },
    };
    this.brandEntries = new BrandEntryService(repo, now, entryHost);
    this.media = new MediaService(repo, now, entryHost, {
      rivals: (id, defId) => {
        this.nearby.hold(`m:${id}`, this.mallNameOf(id), { defId });
      },
      related: (a, b) => this.related(a, b),
      // NPC 商場：主力業態對得上的上架（2 間），大型的另有四分之一會進貨（1 間）
      npcShelf: (dealId, cats) =>
        this.world.npc.entries(this.now()).flatMap((e) => {
          if (cats.includes(e.topCategory)) return [2];
          return e.level >= 6 && hash32(dealId, [...e.key].reduce((a, c) => hash32(a, c.charCodeAt(0)), 0)) % 4 === 0 ? [1] : [];
        }),
    });
    this.talentMarket = new TalentMarketService(repo, now, entryHost, { read: (id) => this.peek(id) });
    this.sports = new SportsService(repo, {
      day: () => dayOfTick(this.serverTick()),
      read: (id) => this.peek(id),
      mutate: (id, fn) => void this.mutate(id, fn),
      mallIds: () => repo.allMallIds(),
      relaxed: testModeEnabled(),
      now,
      prefOf: (s) => stationById(s.site?.station)?.pref,
      gameAt: (day, hour) => this.gameAt(day, hour),
    });
    this.deals = new GroupDealService(
      repo,
      now,
      {
        peek: (id) => this.sync(id),
        mutate: (id, fn) => this.mutate(id, fn),
        deliver: (id) => {
          this.sync(id);
        },
        assertCanInteract: (id) => this.assertCanInteract(id),
        related: (a, b) => this.related(a, b),
        assertInWorld: (id) => this.assertInWorld(id),
      },
      this.relations,
      (id) => this.repo.mallById(id)?.name ?? "其他集團",
      this.tenderRivals,
      () => dayOfTick(this.serverTick()),
    );
    this.holding = new HoldingService(repo, now, {
      hqId: (gid) => this.repo.hqOfGroup(gid),
      createHq: (gid, name, founderId) => this.createHq(gid, name, founderId),
      syncHqMembers: (gid, ids) => this.syncHqMembers(gid, ids),
      venturesValue: (gid) => {
        const hq = this.repo.hqOfGroup(gid);
        if (hq === null) return 0;
        return Object.entries((this.sync(hq).ventures ?? {}) as Record<string, GState | undefined>).reduce((a, [key, v]) => a + (v ? ventureBookValue(v, key) : 0), 0);
      },
      cash: (gid) => {
        const hq = this.repo.hqOfGroup(gid);
        return hq === null ? 0 : Math.floor(this.sync(hq).group?.treasury ?? 0);
      },
      addCash: (gid, delta) => this.addGroupTreasury(gid, delta),
      tickHqs: (gids) => {
        for (const gid of gids) {
          const hq = this.repo.hqOfGroup(gid);
          if (hq !== null) this.sync(hq);
        }
      },
      mallName: (id) => this.mallNameOf(id),
      outstanding: (id) => this.outstanding(id),
      facts: (id) => {
        const s = this.sync(id);
        return { level: s.level, totalRevenue: s.totalRevenue ?? 0, funds: Math.floor(s.funds) };
      },
      value: (id) => this.valueOf(id),
      entryValue: (id) => this.entryValueOf(id),
      nav: (id) => this.navOf(id),
      payFromMall: (id, amount, text) => {
        this.mutate(id, (s) => {
          if (s.funds < amount) throw new ServiceError(409, "商場現金不足");
          s.funds -= amount;
          s.today.fixed += amount;
        });
        this.logActivity(id, "股權", text);
      },
      changing: (id, fn) => {
        const before = this.controllerOf(id);
        fn();
        this.noteControl(id, before);
      },
      equityBlocker: (uid) => this.equityBlockerOf(uid),
      log: (id, actor, text) => this.logActivity(id, actor, text),
    });
    this.ipo = new IpoService(repo, now, {
      assertEquityMall: (id) => {
        this.assertEquityMall(id);
        if (this.holding.controllingGroupOfMall(id) !== null) throw new ServiceError(409, "集團旗下的商場不能自己發行新股，請由集團發行");
      },
      assertAuthority: (id, uid, what) => this.assertAuthority(id, uid, what),
      assertCanInteract: (id) => this.assertCanInteract(id),
      assertCap: (id, uid, after, total) => this.assertHoldingCap(id, uid, after, total),
      quote: (id) => this.ipoQuote(id),
      issue: (id, buyers, issuerFee) => this.ipoIssue(id, buyers, issuerFee),
      mallName: (id) => this.mallNameOf(id),
      listing: (id) => this.listingOf(id),
      equityBlocker: (uid) => this.equityBlockerOf(uid),
      outstanding: (id) => this.outstanding(id),
    });
    this.bankruptcy = new BankruptcyService(repo, now, {
      peek: (id) => this.sync(id),
      mutate: (id, fn) => this.mutate(id, fn),
      mallName: (id) => this.mallNameOf(id),
      controllerOf: (id) => this.controllerOf(id),
      assertAuthority: (id, uid, what) => this.assertAuthority(id, uid, what),
      log: (id, actor, text) => this.logActivity(id, actor, text),
      afterReopen: (id) => {
        this.announceMembers(id);
        this.refreshDirectory(id, this.load(id), this.now(), true);
      },
    });
    this.reit = new ReitService(repo, now, {
      assertEquityMall: (id) => this.assertEquityMall(id),
      assertAuthority: (id, uid, what) => this.assertAuthority(id, uid, what),
      assertCanInteract: (id) => this.assertCanInteract(id),
      equityBlocker: (uid) => this.equityBlockerOf(uid),
      mallName: (id) => this.mallNameOf(id),
      peek: (id) => this.sync(id),
      mutate: (id, fn) => this.mutate(id, fn),
      outstanding: (id) => this.outstanding(id),
      sharesOf: (id, uid) => this.repo.sharesOf(id, uid),
      userName: (uid) => this.repo.userById(uid)?.display_name ?? "投資人",
    });
    this.gov = new GovService(repo, {
      now: () => this.now(),
      serverTick: () => this.serverTick(),
      peek: (id) => this.sync(id),
      mutate: (id, fn) => this.mutate(id, fn),
      controllingGroup: (id) => this.holding.controllingGroupOfMall(id),
      mallIds: () => repo.playerStateIds(),
      mallName: (id) => this.mallNameOf(id),
      groupName: (gid) => this.holding.db.group(gid)?.name,
      hqOf: (gid) => repo.hqOfGroup(gid),
    });
    this.keiba = new KeibaService(repo, { now: () => this.now(), serverTick: () => this.serverTick(), realMsAtTick: (tick) => serverRealMsAt(tick, repo.serverClock()), playerVenues: () => this.keibaVenues(), raceDay: (venues, day) => this.markRaceDay(venues, day), treasury: (amount, day) => repo.addGovTax(0, govQuarterOf(day), amount), prefecture: (pref, amount, day) => repo.addGovTax(-(PREFS.indexOf(pref) + 1), govQuarterOf(day), amount) });
    this.market.setTaxSink((tax) => this.toTreasury(tax));
    this.book = new BookService(repo, now, {
      assertEquityMall: (id) => this.assertEquityMall(id),
      sellBanned: (id, uid) => this.tobSellBanned(id, uid),
      assertCap: (id, uid, after, total) => this.assertHoldingCap(id, uid, after, total),
      equityBlocker: (uid) => this.equityBlockerOf(uid),
      mallName: (id) => this.mallNameOf(id),
      listing: (id) => this.listingOf(id),
      corp: this.corpHost(),
      clock: () => this.serverClock,
      market: () => {
        const st = this.market.status(); // 含管理室臨時暫停
        const sessionStarted = st.session === "am" || st.session === "lunch" || st.session === "pm" || st.session === "after";
        return {
          open: st.open,
          nextOpenAt: st.nextOpenAt,
          dayOpenMs: sessionStarted && !st.halted ? realMsOfGstep(gstepOf(st.day, AM_OPEN), this.serverClock) : null,
          reason: st.reason,
        };
      },
      move: (id, from, to, shares) => this.bookMove(id, from, to, shares),
      outstanding: (id) => this.outstanding(id),
    });
    this.resolutions = new ResolutionService(repo, now, {
      // 集團本部的股份就是集團股份：商場的股東會（含解散集團）不能用在它身上
      assertEquityMall: (id) => (this.assertNotHqEquity(id), this.assertEquityMall(id)),
      hasGroup: (id) => !!this.sync(id).group,
      groupRun: (id) => this.holding.controllingGroupOfMall(id) !== null,
      outstanding: (id) => this.outstanding(id),
      votingShares: (id, uid) => this.votingShares(id, uid),
      controllerOf: (id) => this.activeControllerOf(id),
      isMember: (id, uid) => !!this.repo.member(id, uid),
      userName: (uid) => this.repo.userById(uid)?.display_name ?? "股東",
      equityBlocker: (uid) => this.equityBlockerOf(uid),
      rename: (id, name) => this.renameGroupByVote(id, name),
      dividend: (id, amount, proposer) => {
        this.declareDividend(id, proposer, amount, true);
      },
      appoint: (id, uid) => this.appointExec(id, uid),
      dissolve: (id, proposer) => this.dissolveGroup(id, proposer),
      exit: (id, proposer, p) => {
        if (p.op === "close") this.exit.close(id, proposer, true);
        else this.exit.list(id, proposer, Number(p.price), !!p.keepLand, true);
      },
      log: (id, text) => this.logActivity(id, "股東會", text),
    });
    this.tob = new TobService(repo, now, {
      assertEquityMall: (id) => this.assertEquityMall(id),
      assertCap: (id, uid, after, total) => this.assertHoldingCap(id, uid, after, total),
      equityBlocker: (uid) => this.equityBlockerOf(uid),
      mallName: (id) => this.mallNameOf(id),
      userName: (uid) => this.repo.userById(uid)?.display_name ?? "收購方",
      outstanding: (id) => this.outstanding(id),
      authorityOf: (id) => this.authorityOf(id),
      refPrice: (id) => this.book.refPrice(id),
      move: (id, from, to, shares) => this.bookMove(id, from, to, shares),
      saleTax: (id, seller, buyer, shares, proceeds) => {
        const basis = basisFor(this.repo.basisOf(id, seller), this.repo.sharesOf(id, seller), shares, this.repo.lastIpoPrice(id) ?? 0);
        this.repo.basisReduce(id, seller, shares);
        this.repo.basisAdd(id, buyer, shares, proceeds, this.now());
        return this.invTax(seller, bookSaleTax(proceeds, 0, basis).gain);
      },
      marketShare: (id, bidder) => this.tobMarketShare(id, bidder),
      log: (id, text) => this.logActivity(id, "股權", text),
      pillQuote: (id) => this.pillQuote(id),
      poisonPill: (id, bidder, by) => this.poisonPill(id, bidder, by),
    });
    this.railLines = new RailLineService(
      repo,
      now,
      {
        peek: (id) => this.sync(id),
        mutate: (id, fn) => this.mutate(id, fn),
        deliver: (id) => {
          this.sync(id);
        },
        assertCanInteract: (id) => this.assertCanInteract(id),
        related: (a, b) => this.related(a, b),
        assertInWorld: (id) => this.assertInWorld(id),
      },
      (id) => this.repo.mallById(id)?.name ?? "某集團",
    );
  }

  /**
   * 第一次啟動時決定伺服器基準時鐘。新資料庫用預設錨點；已經有商場的舊資料庫，
   * 把伺服器時間設在「最前面那座商場的 tick」——沒有商場領先，其他商場就是落後、會自動加速追趕。
   */
  private initServerClock(): void {
    if (this.repo.hasServerClock()) return;
    const max = this.repo.maxMallTick();
    this.repo.setServerClock(max === null ? DEFAULT_SERVER_CLOCK : { anchorRealMs: this.now(), anchorTick: max });
  }

  /** 伺服器基準時鐘 */
  get serverClock(): ServerClock {
    return this.repo.serverClock();
  }

  /** 目前的伺服器基準 tick */
  serverTick(): number {
    return this.repo.serverTick(this.now());
  }

  /** 玩家競馬場開催：同府縣站前的商場當天來客增加 */
  /** 個人的證券稅、配當稅入國庫（退稅是負數） */
  private toTreasury(tax: number): void {
    if (tax) this.repo.addGovTax(0, govQuarterOf(dayOfTick(this.serverTick())), tax);
  }

  private invTax(userId: number, gain: number): number {
    const tax = this.repo.settleInvTax(userId, gameYearAt(this.now(), this.serverClock), gain);
    this.toTreasury(tax);
    return tax;
  }

  private markRaceDay(venues: Venue[], day: number): void {
    const prefs = new Set(venues.map((v) => v.pref));
    for (const id of this.repo.playerStateIds()) {
      const s = this.sync(id);
      const station = s.site && stationById(s.site.station);
      if (!station || s.raceDay === day || !prefs.has(GEO_PREF_BY_ID[station.pref as PrefId]?.ja ?? "")) continue;
      this.mutate(id, (m) => void (m.raceDay = day));
    }
  }

  /** 玩家的競馬場（已選用地、蓋好跑道；測試商場不算）。快取 5 秒，避免每次查賽程都讀全部商場 */
  /** 賽馬事業牧場出的馬：取走清單、登記進全服名冊 */
  private drainKeibaBirths(): void {
    for (const id of this.repo.playerStateIds()) {
      const s = this.sync(id);
      const d = s.ventures?.keiba?.deep?.keiba as { outbox?: KeibaBirth[] } | undefined;
      if (!d?.outbox?.length) continue;
      this.keiba.addBred(d.outbox.splice(0));
      this.persist(id, s);
    }
  }

  private keibaCache: { at: number; venues: Venue[] } | null = null;
  keibaVenues(): Venue[] {
    if (this.keibaCache && Math.abs(this.now() - this.keibaCache.at) < 5000) return this.keibaCache.venues;
    const venues = this.repo.playerStateIds().flatMap((id) => {
      const v = this.sync(id).ventures?.keiba;
      const site = v && keibaSiteOf(v);
      return site && (v.assets.course ?? 0) > 0 ? [{ id: `p${id}`, name: site.name, pref: site.pref, kind: "local" as const, lap: 1400, straight: 310, turn: site.turn, hostDays: site.days }] : [];
    });
    this.keibaCache = { at: this.now(), venues };
    return venues;
  }

  /** 國家更新：特許競拍（docs/government-tenders.md） */
  readonly gov: GovService;
  readonly keiba: KeibaService;
  readonly sports: SportsService;

  /** 遊戲日 day 的 hour 點是現實的哪一刻 */
  private gameAt(day: number, hour: number): number {
    const start = Math.ceil((day * 86_400_000 - GAME_UTC_OFFSET_HOURS * 3_600_000) / (TICK_MINUTES * 60_000));
    return this.now() + ((start + (hour * 60) / TICK_MINUTES - this.serverTick()) * TICK_MINUTES * 60_000) / TIME_SCALE;
  }

  /** 給玩家的狀態：附上「這一刻」的伺服器 tick，畫面才能算出商場與伺服器差多少（測試商場不受夾限，不附） */
  private pub(mallId: number, s: MallState): PublicMallState {
    const pub = toPublic(s, this.serverFor(mallId) ? this.serverTick() : undefined);
    return UNDERCURRENT.enabled && !s.group && this.holding.controllingGroupOfMall(mallId) !== null ? { ...pub, inGroup: true } : pub;
  }

  /** 這座商場套用的伺服器時鐘；測試商場也一樣受夾限（只是不進名錄／賽季／聯名／貿易／搶客，也不記平衡數據），
   * 否則暫停久了時間脫鉤，測試的行為（離線追趕、落後擋住的操作）就和真實商場不一樣 */
  private serverFor(_mallId: number): ServerClock | undefined {
    return this.serverClock;
  }

  /** 發起跨商場互動前的共用檢查：落後伺服器基準時間太多就擋下 */
  assertCanInteract(mallId: number): void {
    const s = this.sync(mallId);
    const why = interactBlocker(this.serverTick() - s.tick);
    if (why) throw new ServiceError(400, why);
  }

  /**
   * 兩座商場是不是關係企業：有同一位玩家是現任成員，或最近（一個賽季內）離開過。
   * 關係企業之間不能聯名、貿易、搶客，擋掉左手轉右手的作帳、掏空與刷榜。
   */
  related(a: number, b: number): boolean {
    return this.repo.areRelated(a, b, this.now() - RELATED_TAIL_MS);
  }

  /** 這座商場的所有關係企業編號（給畫面標示用） */
  relatedMalls(mallId: number): number[] {
    return this.repo.relatedMalls(mallId, this.now() - RELATED_TAIL_MS);
  }

  /** 關係企業預設合作導流：座數（不含 sandbox）和商場狀態裡記的不同，就寄一封信更新（離開滿 28 天自然會減少） */
  private syncAffiliates(ids: number[]): void {
    const t = this.now();
    for (const id of ids) {
      if (this.repo.isSandbox(id)) continue;
      const n = this.relatedMalls(id).filter((o) => !this.repo.isSandbox(o)).length;
      const have = this.sync(id).world.affiliates ?? 0;
      if (n === have) continue;
      this.repo.addMail(id, "affiliate_set", { count: n }, t, t);
      this.sync(id);
    }
  }

  /** 商場多了一位經營者之後：和它變成關係企業的商場，既有的聯名協議一律結束 */
  private afterMemberAdded(mallId: number): void {
    this.alliances.endRelated(mallId);
  }

  /** 還沒有 AI 評分的自訂店名（只看記憶體裡已載入的商場、直營、非預設名、非連鎖品牌；一次最多 limit 個，給 AI 離線批次評分用） */
  nameScoreJobs(limit = 12): { mallId: number; shopId: string; name: string; categoryName: string }[] {
    const out: { mallId: number; shopId: string; name: string; categoryName: string }[] = [];
    for (const [mallId, s] of this.cache) {
      if (this.repo.isSandbox(mallId)) continue;
      for (const sh of s.shops) {
        if (sh.mode !== "direct" || sh.tenant) continue;
        const cat = CATEGORY_BY_ID[sh.category];
        if (!cat || ruleNameScore(sh.name, cat.name) === 0) continue; // 預設名、連鎖品牌不用評
        if (sh.nameScore?.by === "ai" && sh.nameScore.name === sh.name && (sh.nameScore.v ?? 1) >= NAME_SCORE_VERSION) continue;
        out.push({ mallId, shopId: sh.id, name: sh.name, categoryName: cat.name });
        if (out.length >= limit) return out;
      }
    }
    return out;
  }

  /** 把 AI 的店名評分寫回商場（名字已經又改過就略過）；回傳套用幾間 */
  applyNameScores(items: { mallId: number; shopId: string; name: string; score: number; note?: string }[]): number {
    let n = 0;
    for (const it of items) {
      const sh = this.cache.get(it.mallId)?.shops.find((x) => x.id === it.shopId);
      if (!sh || sh.name !== it.name) continue;
      this.mutate(it.mallId, (m) => {
        const t = m.shops.find((x) => x.id === it.shopId);
        if (t && t.name === it.name) t.nameScore = { name: it.name, score: it.score, by: "ai", v: NAME_SCORE_VERSION, ...(it.note ? { note: it.note } : {}) };
      });
      n++;
    }
    return n;
  }

  /** 對商場做一次同步修改（複製→修改→存檔→廣播）；fn 丟出錯誤就整個取消 */
  private mutate(mallId: number, fn: (s: MallState) => void): void {
    const next = cloneState(this.sync(mallId));
    fn(next);
    this.cache.set(mallId, next);
    this.persist(mallId, next);
    this.emit(mallId, { type: "state", mallId, state: this.pub(mallId, next) });
  }

  /** 從商場扣款（同步、原子，給伺服器層的跨商場行動用）；錢不夠回傳 false */
  private spend(mallId: number, amount: number): boolean {
    const s = this.sync(mallId);
    if (s.funds < amount) return false;
    const next = cloneState(s);
    next.funds -= amount;
    next.today.purchases += amount;
    this.cache.set(mallId, next);
    this.persist(mallId, next);
    this.emit(mallId, { type: "state", mallId, state: this.pub(mallId, next) });
    return true;
  }

  setNotifier(n: Notifier | null): void {
    this.notifier = n;
  }

  subscribe(fn: Broadcast): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(mallId: number, msg: ServerMessage): void {
    for (const fn of this.listeners) fn(mallId, msg);
  }

  /** WebSocket 連線數增減 */
  /** 目前有人在場（非旁觀連線）的商場數 */
  presentMalls(): number {
    return this.connections.size;
  }

  /** 管理用：每座商場目前的連線人數 */
  connectionsOf(mallId: number): number {
    return this.connections.get(mallId) ?? 0;
  }

  /**
   * 成員在場紀錄：某位玩家連上「這座」商場（WebSocket）才算在場；開著別座商場、或只在世界頁都不算。
   * 同一人開多個分頁以連線數計，最後一個關掉才算離開。
   */
  memberConnected(mallId: number, userId: number): void {
    let room = this.presence.get(mallId);
    if (!room) this.presence.set(mallId, (room = new Map()));
    const n = room.get(userId) ?? 0;
    room.set(userId, n + 1);
    this.repo.touchMember(mallId, userId, this.now());
    if (n === 0) this.emit(mallId, { type: "members", mallId, members: this.members(mallId) });
  }

  /** 還連著的時候定期記一筆（伺服器當機或斷網時，「上次在場」不會差太多） */
  memberBeat(mallId: number, userId: number): void {
    try {
      this.repo.touchMember(mallId, userId, this.now());
    } catch {
      // 同上：關閉中的資料庫就算了
    }
  }

  memberDisconnected(mallId: number, userId: number): void {
    const room = this.presence.get(mallId);
    const n = (room?.get(userId) ?? 0) - 1;
    if (!room) return;
    if (n > 0) room.set(userId, n);
    else room.delete(userId);
    if (room.size === 0) this.presence.delete(mallId);
    try {
      this.repo.touchMember(mallId, userId, this.now());
      if (n <= 0) this.emit(mallId, { type: "members", mallId, members: this.members(mallId) });
    } catch {
      // 伺服器關閉時連線才陸續斷開，資料庫可能已經先關了；在場紀錄只是參考，不影響其他事
    }
  }

  addConnection(mallId: number, delta: 1 | -1): void {
    const n = Math.max(0, (this.connections.get(mallId) ?? 0) + delta);
    if (n === 0) this.connections.delete(mallId);
    else this.connections.set(mallId, n);
  }

  /** 沒有連線，而且最近一段時間也沒有任何成員操作過 */
  private nobodyPresentFor(mallId: number, s: MallState): boolean {
    return (this.connections.get(mallId) ?? 0) === 0 && this.now() - s.clock.lastVisitRealMs > PRESENCE_WINDOW_MS;
  }

  // ── 建立／加入
  createMall(userId: number, name: string, inviteCodeOverride?: string, opts: { bare?: boolean; byGroup?: boolean } = {}): { mallId: number; inviteCode: string } {
    const seed = randomInt(1, 2 ** 31);
    const code = inviteCodeOverride ?? newInviteCode();
    const nowMs = this.now();
    const mallId = this.repo.createMall(name, code, seed, nowMs);
    this.repo.addMember(mallId, userId, "gm", true, nowMs);
    this.repo.setFounder(mallId, userId);
    // 集團開的商場：股份歸集團（呼叫端記），不算這個人自己開過的座數
    if (!opts.byGroup) {
      this.repo.setAllShares(mallId, userId, INITIAL_SHARES); // 創辦人起初持有全部股份
      this.repo.bumpFounded(userId);
    }
    const state = createInitialState(seed, this.repo.serverTick(nowMs), nowMs, opts);
    state.clock.speed = DEFAULT_CATCHUP_SPEED; // 落後時自動全速追趕；已追上就是 1×
    state.clock.lag = 0;
    this.cache.set(mallId, state);
    this.persist(mallId, state);
    this.refreshDirectory(mallId, state, nowMs, true);
    return { mallId, inviteCode: code };
  }

  // ── 集團本部：事業與集團庫放在一份不對外的資料裡，沿用商場的時鐘、存檔、指令（docs/group-holding.md）
  private createHq(groupId: number, name: string, founderId: number): void {
    const seed = randomInt(1, 2 ** 31);
    const nowMs = this.now();
    const id = this.repo.createMall(name, newInviteCode(), seed, nowMs);
    this.repo.setHq(id, groupId);
    this.repo.setTotalShares(id, HOLDING.shares);
    this.repo.addMember(id, founderId, "gm", true, nowMs);
    this.repo.setFounder(id, founderId);
    const s = createInitialState(seed, this.repo.serverTick(nowMs), nowMs, { bare: true });
    s.hq = { groupId, malls: 0 };
    s.group = { name, foundedTick: s.tick, treasury: 0 };
    s.funds = 0;
    s.totalRevenue = 0;
    s.shops = [];
    for (const slot of s.slots) slot.shopId = null;
    delete s.site;
    s.clock.speed = DEFAULT_CATCHUP_SPEED;
    s.clock.lag = 0;
    s.clock.idlePauseDays = null;
    s.clock.pauseOnEvents = false;
    this.cache.set(id, s);
    this.persist(id, s);
  }

  /**
   * 集團用集團庫開新商場（docs/group-holding.md 第 5 節）：掌權者決定；開出來是空商場、現金 FOUNDING_COST，集團持股 100%。
   * 費用按這個集團開過第幾座算（foundingFee，沒有免費的那座：集團庫的錢換成商場現金，不憑空生錢），超過的部分是規費。
   */
  openGroupMall(groupId: number, userId: number, name: string, station?: string): { mallId: number } {
    if (!GROUP_HOLDING.enabled) throw new ServiceError(403, "集團控股公司還沒有開放");
    const hq = this.repo.hqOfGroup(groupId);
    if (hq === null) throw new ServiceError(404, "找不到集團本部");
    if (this.holding.controllerOf(groupId) !== userId) throw new ServiceError(403, "只有集團掌權者可以做這件事");
    const why = this.equityBlockerOf(userId);
    if (why) throw new ServiceError(403, why);
    this.siteAssertOpen(station);
    const fee = foundingFee(this.holding.db.mallsFounded(groupId) + 1);
    const cash = this.sync(hq).group?.treasury ?? 0;
    if (cash < fee) throw new ServiceError(402, `集團庫不夠：開這座要 ${fee.toLocaleString()}，目前有 ${Math.floor(cash).toLocaleString()}`);
    const { mallId } = this.createMall(userId, name, undefined, { bare: true, byGroup: true });
    this.repo.tx(() => {
      this.addGroupTreasury(groupId, -fee);
      this.holding.db.addMallShares(groupId, mallId, INITIAL_SHARES);
      this.holding.db.bumpMallsFounded(groupId);
    });
    this.holding.syncMembers(groupId);
    if (station && SITE_FEATURE.enabled) this.chooseSite(mallId, userId, station);
    // 本部立刻重算並推給在線上的股東（不等下一個 tick）
    this.mutate(hq, (s) => void Object.assign(s, this.refreshHq(s)));
    return { mallId };
  }

  /**
   * 持股 100% 商場可上繳的金額：現金扣掉待繳帳單與未還借款（銀行＋玩家金融業），避免借了錢搬走再倒債。
   * 累積虧損（併入集團後的損益扣掉先前的虧損扣除額）未彌補時不能上繳。
   */
  private upstreamOf(m: MallState): { free: number; loss: boolean } {
    const bills = m.tax.bills.reduce((a, b) => a + billOutstanding(b), 0);
    const debts = [...(m.finance?.loans ?? []), ...(m.finance?.peer ?? [])].reduce((a, l) => a + l.outstanding, 0);
    const loss = (m.consolidatedProfit ?? 0) - (m.tax.lossCarry ?? 0) < 0;
    return { free: loss ? 0 : Math.max(0, Math.floor(m.funds - bills - debts)), loss };
  }

  /** 集團與 100% 子公司之間的資金：up＝上繳（配当，不課稅）、down＝撥入（増資，不課稅）。只有掌權者 */
  transferGroupFunds(groupId: number, userId: number, mallId: number, dir: "up" | "down", amount: number): void {
    if (!GROUP_HOLDING.enabled) throw new ServiceError(403, "集團控股公司還沒有開放");
    const hq = this.repo.hqOfGroup(groupId);
    if (hq === null) throw new ServiceError(404, "找不到集團本部");
    if (this.holding.controllerOf(groupId) !== userId) throw new ServiceError(403, "只有集團掌權者可以做這件事");
    const why = this.equityBlockerOf(userId);
    if (why) throw new ServiceError(403, why);
    if (!Number.isInteger(amount) || amount < 1) throw new ServiceError(400, "金額要是 1 以上的整數");
    const held = this.holding.db.mallsOfGroup(groupId).find((x) => x.mall_id === mallId);
    if (!held || held.shares !== this.outstanding(mallId)) throw new ServiceError(409, "只有集團持股 100% 的商場可以直接撥款");
    this.assertCanInteract(mallId);
    const mall = this.sync(mallId);
    if (dir === "up") {
      const u = this.upstreamOf(mall);
      if (u.loss) throw new ServiceError(409, "這座商場還有未彌補的虧損，不能上繳");
      if (amount > u.free) throw new ServiceError(409, `最多只能上繳 ${u.free.toLocaleString()}（要留下待繳帳單與未還借款）`);
    } else if (amount > Math.floor(this.sync(hq).group?.treasury ?? 0)) throw new ServiceError(402, "集團庫不夠");
    const sign = dir === "up" ? 1 : -1;
    this.repo.tx(() => {
      this.mutate(mallId, (s) => void (s.funds -= sign * amount));
      this.addGroupTreasury(groupId, sign * amount);
    });
    this.mutate(hq, (s) => void Object.assign(s, this.refreshHq(s)));
    this.logActivity(mallId, "集團", dir === "up" ? `上繳集團 ${amount.toLocaleString()}（配当）` : `收到集團撥入 ${amount.toLocaleString()}（増資）`);
  }

  /** 掌權者選總部所在縣 */
  setHqPref(groupId: number, userId: number, pref: string): void {
    if (!GROUP_HOLDING.enabled) throw new ServiceError(403, "集團控股公司還沒有開放");
    const hq = this.repo.hqOfGroup(groupId);
    if (hq === null) throw new ServiceError(404, "找不到集團本部");
    if (this.holding.controllerOf(groupId) !== userId) throw new ServiceError(403, "只有集團掌權者可以做這件事");
    if (!this.sync(hq).hq?.prefs?.includes(pref)) throw new ServiceError(409, "旗下沒有商場在這個縣");
    this.mutate(hq, (s) => {
      s.hq!.pref = pref;
      s.hq!.needPref = false;
    });
    this.sync(hq);
  }

  private groupKeys(key: string): string[] {
    const id = /^m:(\d+)$/.exec(key)?.[1];
    const gid = id === undefined ? null : this.repo.groupOfHq(Number(id));
    if (gid === null) return [key];
    return [key, ...this.holding.db.mallsOfGroup(gid).filter((x) => x.shares * 2 > this.outstanding(x.mall_id)).map((x) => `m:${x.mall_id}`)];
  }

  /** 事業類的跨集團往來：指到集團過半的商場時，對象是那個集團（本部） */
  groupTarget(key: string): string {
    const id = /^m:(\d+)$/.exec(key)?.[1];
    const gid = id === undefined ? null : this.holding.controllingGroupOfMall(Number(id));
    const hq = gid === null ? null : this.repo.hqOfGroup(gid);
    return hq === null ? key : `m:${hq}`;
  }

  /** 聯名、貿易、搶客是商場的事 */
  assertNotHq(mallId: number): void {
    if (this.repo.groupOfHq(mallId) !== null) throw new ServiceError(409, "這是商場的事，請從商場操作");
  }

  /** 集團股份的持股上限：已掌權另一個集團的人最多 50%（商場股份不受限） */
  private assertHoldingCap(mallId: number, userId: number, sharesAfter: number, totalAfter: number): void {
    const gid = this.repo.groupOfHq(mallId);
    if (gid === null) return;
    const other = this.holding.db.groups().some((g) => g.id !== gid && this.holding.controllerOf(g.id) === userId);
    if (exceedsHoldingCap(sharesAfter, totalAfter, other)) throw new ServiceError(409, "已經掌權另一個集團的人，在這個集團最多持股 50%");
  }

  /** 集團本部的股權變動走「集團」分頁（成立比例、鎖定與折價規則不同） */
  private assertNotHqEquity(mallId: number): void {
    if (this.repo.groupOfHq(mallId) !== null) throw new ServiceError(409, "集團股份請從「個人財務 → 集團」操作");
  }

  private addGroupTreasury(groupId: number, delta: number): void {
    const hq = this.repo.hqOfGroup(groupId);
    if (hq === null) throw new ServiceError(409, "找不到集團本部");
    this.mutate(hq, (s) => {
      const next = (s.group!.treasury ?? 0) + delta;
      if (delta < 0 && next < 0) throw new ServiceError(409, "集團庫不足");
      s.group!.treasury = next;
    });
  }

  private syncHqMembers(groupId: number, holderIds: number[]): void {
    const hq = this.repo.hqOfGroup(groupId);
    if (hq === null) return;
    const keep = new Set(holderIds);
    for (const m of this.repo.members(hq)) if (!keep.has(m.userId)) this.repo.removeMember(hq, m.userId, this.now());
    for (const id of keep) if (!this.repo.member(hq, id)) this.repo.addMember(hq, id, "ops", false, this.now());
  }

  /** 本部每次推進前：過半商場合計（等級取最高、店面與營收加總）。沒有過半商場就保留上次的數字，只把座數歸零 */
  private refreshHq(s: MallState): MallState {
    const gid = s.hq!.groupId;
    const ids = this.holding.db
      .mallsOfGroup(gid)
      .filter((x) => x.shares * 2 > this.outstanding(x.mall_id))
      .map((x) => x.mall_id);
    const malls = ids.map((id) => this.load(id));
    const next = cloneState(s);
    next.hq = { ...s.hq!, groupId: gid, malls: malls.length };
    next.hq.openNo = this.holding.db.mallsFounded(gid) + 1;
    next.hq.wholly = this.holding.db
      .mallsOfGroup(gid)
      .filter((x) => x.shares === this.outstanding(x.mall_id))
      .map((x) => {
        const m = this.load(x.mall_id);
        return { id: x.mall_id, name: this.mallNameOf(x.mall_id), funds: Math.floor(m.funds), ...this.upstreamOf(m), ...(m.site ? { site: structuredClone(m.site) } : {}) };
      });
    const cardRows: GroupCardRow[] = ids.map((id) => {
      const m = this.load(id);
      const mm = m.members;
      return { id, name: this.mallNameOf(id), count: mm?.count ?? 0, pool: poolNow(mm?.link, m.tick, TICKS_PER_DAY), points: Math.round(mm?.points ?? 0), issued: mm?.lastDayIssued ?? 0, redeemed: mm?.lastDayRedeemed ?? 0, cross: mm?.lastDayCross ?? 0, cleared: mm?.lastDayCleared ?? 0, linked: !!mm?.link };
    });
    next.hq.cardMallMembers = cardRows.reduce((a, r) => a + r.count, 0);
    if ((next.hq.cardRate ?? 0) > 0 || cardRows.some((r) => r.count > 0)) next.hq.card = cardRows;
    else delete next.hq.card;
    next.hq.list = this.holding.db
      .mallsOfGroup(gid)
      .filter((x) => x.shares * 2 > this.outstanding(x.mall_id))
      .map((x) => {
        const m = this.load(x.mall_id);
        return { id: x.mall_id, name: this.mallNameOf(x.mall_id), level: m.level, shops: m.shops.length, pending: m.pending.length + m.inspections.pending.filter((n) => n.prep === null).length };
      });
    // 總部：旗下（不管持股多少）有商場的縣才能設；第一次自動放在等級最高那座的縣
    const sited = this.holding.db
      .mallsOfGroup(gid)
      .map((x) => this.load(x.mall_id))
      .filter((x) => x.site)
      .sort((a, b) => b.level - a.level);
    const prefOf = (x: MallState) => stationById(x.site!.station)?.pref;
    next.hq.prefs = [...new Set(sited.map(prefOf).filter((p): p is NonNullable<typeof p> => !!p))];
    next.hq.pref ??= next.hq.prefs[0];
    next.hq.needPref = !!next.hq.pref && !next.hq.prefs.includes(next.hq.pref);
    const hqMall = sited.find((x) => prefOf(x) === next.hq!.pref);
    if (hqMall) next.site = structuredClone(hqMall.site!);
    if (malls.length > 0) {
      const top = [...malls].sort((a, b) => b.level - a.level)[0]!;
      next.level = top.level;
      next.totalRevenue = malls.reduce((a, x) => a + (x.totalRevenue ?? 0), 0);
      next.shops = structuredClone(malls.flatMap((x) => x.shops));
      next.workshop.dishes = structuredClone(malls.flatMap((x) => x.workshop.dishes));
      if (next.members) next.members.count = malls.reduce((a, x) => a + (x.members?.count ?? 0), 0);
      else if (top.members) next.members = structuredClone(top.members);
      for (const id of Object.keys(top.flags)) next.flags[id] = top.flags[id]!;
      // 事業日結要用的來客、天氣與不良紀錄（本部自己沒有）
      const byPersona: Partial<Record<PersonaId, number>> = {};
      let groups = 0;
      for (const m of malls) {
        const last = m.reports.at(-1);
        groups += last?.groups ?? 0;
        for (const [p, n] of Object.entries(last?.groupsByPersona ?? {})) byPersona[p as PersonaId] = (byPersona[p as PersonaId] ?? 0) + n;
      }
      const head = hqMall && malls.some((m) => m.seed === hqMall.seed) ? hqMall : top;
      const weather = head.reports.at(-1)?.weather;
      next.hq.crowd = { groups, byPersona, ...(weather ? { weather } : {}) };
      next.hq.gate = malls.flatMap((m, i) => finRecordBlockers(m).map((why) => `「${this.mallNameOf(ids[i]!)}」${why}`));
    }
    // 合併申報：把持股 100% 商場併出來的損益，按差額認到本部的會計年度
    const seen = { ...(s.hq!.taxSeen ?? {}) };
    let add = 0;
    for (const x of this.holding.db.mallsOfGroup(gid)) {
      const total = this.load(x.mall_id).consolidatedProfit;
      if (total === undefined) continue;
      add += total - (seen[x.mall_id] ?? 0);
      seen[x.mall_id] = total;
    }
    if (add !== 0) {
      next.hq.taxSeen = seen;
      next.tax.fy.profit += add;
    }
    // 沒變化就沿用原物件，避免每次同步都寫資料庫
    const sig = (x: MallState) => JSON.stringify([x.hq, x.level, x.totalRevenue, x.shops.length, x.workshop.dishes.length, x.members?.count, x.site]);
    return sig(next) === sig(s) ? s : next;
  }

  /** 集團共用會員（docs/group-membership.md）：把集團的回饋率與友店加成寫進商場的 members.link；不再過半或集團關掉就拿掉 */
  private refreshGroupCard(mallId: number, s: MallState): MallState {
    const gid = this.holding.controllingGroupOfMall(mallId);
    const hq = gid === null ? null : this.repo.hqOfGroup(gid);
    const rate = hq === null ? 0 : (this.load(hq).hq?.cardRate ?? 0);
    const cur = s.members?.link;
    if (gid === null || rate <= 0) {
      if (!cur && !s.members?.outbox) return s;
      const off = cloneState(s);
      delete off.members!.link;
      delete off.members!.outbox; // 還沒寄出的友店清算作廢：那筆錢本來就當折扣吸收掉了
      return off;
    }
    const peers = this.holding.db
      .mallsOfGroup(gid)
      .filter((x) => x.mall_id !== mallId && x.shares * 2 > this.outstanding(x.mall_id))
      .map((x) => this.load(x.mall_id).members?.count ?? 0);
    for (const [k, v] of Object.entries(this.load(hq!).ventures ?? {})) if (k.split("#")[0] === "pharma") peers.push((v as { deep?: { pharma?: { cardMembers?: number } } }).deep?.pharma?.cardMembers ?? 0);
    const pool = poolOf(s.members?.count ?? 0, peers);
    // 供託金門檻按集團合計：把同集團其他共用會員商場的未使用點數也算進來
    const peerPoints = Math.round(
      this.holding.db
        .mallsOfGroup(gid)
        .filter((x) => x.mall_id !== mallId && x.shares * 2 > this.outstanding(x.mall_id))
        .reduce((a, x) => a + Math.max(0, this.load(x.mall_id).members?.points ?? 0), 0),
    );
    const same = cur?.groupId === gid;
    if (cur && same && cur.rate === rate && Math.abs(cur.pool - pool) < Math.max(5, cur.pool * 0.02) && Math.abs((cur.peerPoints ?? 0) - peerPoints) < Math.max(200_000, (cur.peerPoints ?? 0) * 0.05)) return s;
    const next = cloneState(s);
    next.members ??= newMemberState();
    next.members.link = { groupId: gid, rate, pool, since: cur && same ? cur.since : next.tick, peerPoints };
    return next;
  }

  /** 掌權者設定集團共用會員的回饋率（0＝關閉）。調整後各過半商場下次同步時生效 */
  setGroupCard(groupId: number, userId: number, rate: number): void {
    if (!GROUP_HOLDING.enabled) throw new ServiceError(403, "集團控股公司還沒有開放");
    const hq = this.repo.hqOfGroup(groupId);
    if (hq === null) throw new ServiceError(404, "找不到集團本部");
    if (this.holding.controllerOf(groupId) !== userId) throw new ServiceError(403, "只有集團掌權者可以做這件事");
    if (!(MEMBER_RATES as readonly number[]).includes(rate)) throw new ServiceError(400, "回饋率無效");
    const cur = this.sync(hq).hq;
    if ((cur?.cardRate ?? 0) === rate) throw new ServiceError(409, "已經是這個回饋率了");
    const now = this.repo.serverTick(this.now());
    if (cur?.cardAt !== undefined && now < cur.cardAt + GROUP_CARD.rateCooldownDays * TICKS_PER_DAY) throw new ServiceError(409, "回饋率剛調整過，隔一個遊戲日才能再調");
    const ids = this.holding.db.mallsOfGroup(groupId).filter((x) => x.shares * 2 > this.outstanding(x.mall_id)).map((x) => x.mall_id);
    if (ids.length === 0) throw new ServiceError(409, "旗下沒有持股過半的商場");
    if (rate > 0 && !ids.some((id) => {
      const m = this.load(id);
      return techFx(m.tech.done).memberCard || (m.members?.count ?? 0) > 0 || (m.members?.rate ?? 0) > 0;
    })) throw new ServiceError(409, "旗下至少要有一座商場研發過「會員與點數系統」");
    this.mutate(hq, (s) => {
      s.hq!.cardRate = rate;
      s.hq!.cardAt = now;
      s.today.systemNotes.length < 8 && s.today.systemNotes.push(rate === 0 ? "集團共用會員停止發放點數。" : `集團共用會員回饋率調整為 ${rate}%。`);
    });
    for (const id of ids) this.logActivity(id, "集團", rate === 0 ? "集團停止共用會員點數（各店退回自己的設定）" : `集團共用會員回饋率 ${rate}%`);
    for (const id of ids) this.sync(id);
    this.sync(hq);
  }

  /** 共用會員的跨店清算：各店在友店兌換的部分，按友店會員數分給友店（沒有友店就退回自己），寄帶 at_tick 的信 */
  private settleGroupCards(): void {
    if (!GROUP_HOLDING.enabled) return;
    for (const g of this.holding.db.groups()) {
      try {
        const ids = this.holding.db.mallsOfGroup(g.id).filter((x) => x.shares * 2 > this.outstanding(x.mall_id)).map((x) => x.mall_id);
        for (const id of ids) {
          if (!(this.load(id).members?.outbox ?? 0)) continue;
          let amount = 0;
          this.mutate(id, (s) => {
            amount = s.members?.outbox ?? 0;
            if (s.members) delete s.members.outbox;
          });
          if (amount <= 0) continue;
          const peers = ids.filter((x) => x !== id);
          const targets = peers.length > 0 ? peers : [id];
          const parts = splitClearing(amount, targets.map((t) => this.load(t).members?.count ?? 0));
          const t = this.now();
          targets.forEach((to, i) => {
            if (parts[i]! > 0) this.repo.addMail(to, "gcard_clear", { amount: parts[i] }, t, t, this.repo.serverTick(t));
          });
        }
      } catch (e) {
        console.error("group card settle failed", e);
      }
    }
  }

  /** 持股過半的集團的事業快照（一個遊戲日更新一次）；不再過半就拿掉 */
  private refreshGroupVentures(mallId: number, s: MallState): MallState {
    const gid = this.holding.controllingGroupOfMall(mallId);
    const hq = gid === null ? null : this.repo.hqOfGroup(gid);
    const src = hq === null ? undefined : this.load(hq).ventures;
    const full = gid !== null && this.holding.db.groupsOfMall(mallId).some((x) => x.group_id === gid && x.shares === this.outstanding(mallId));
    if (JSON.stringify(src) === JSON.stringify(s.groupVentures) && full === !!s.consolidated) return s;
    const next = cloneState(s);
    if (full) next.consolidated = true;
    else delete next.consolidated;
    if (src) next.groupVentures = structuredClone(src);
    else delete next.groupVentures;
    return next;
  }

  /**
   * 管理指令用：替某位使用者開一座「全開」的測試商場——最高等級、所有區域與功能旗標開放、
   * 所有科技完成、新手任務全部完成、資金充足。是一座全新的商場（伺服器的快取裡還沒有它），
   * 所以可以在伺服器執行中直接建立，下次有人連線時才會被載入。
   */
  adminCreateTestMall(userId: number, name: string): { mallId: number; inviteCode: string } {
    const made = this.createMall(userId, name);
    const s = cloneState(this.load(made.mallId));
    const top = LEVELS[LEVELS.length - 1]!;
    s.level = top.level;
    s.totalRevenue = Math.max(s.totalRevenue, top.minRevenue);
    s.localRep = Math.max(s.localRep, 75);
    s.touristHeat = Math.max(s.touristHeat, 75);
    s.funds = Math.max(s.funds, 100_000_000);
    for (const z of ZONES) s.flags[`zone:${z.id}`] = true;
    s.flags["feature:lease"] = true;
    // 全開：大型設施也全部蓋好（方便直接看各設施樓層與營運設定）
    s.facilities = FACILITY_DEFS.map((d) => ({ kind: d.kind, units: d.units.length }));
    s.tech.done = TECHS.map((t) => t.id);
    s.tech.jobs = [];
    for (const q of STARTER_QUESTS) s.meta.achievements[q.id] ??= s.tick;
    this.cache.set(made.mallId, s);
    this.persist(made.mallId, s);
    this.refreshDirectory(made.mallId, s, this.now(), true);
    return made;
  }

  /**
   * 管理用：把一座商場變成「獨立測試商場」——不進名錄／排行／賽季、不能聯名／貿易／搶客、
   * 擁有者換成 Overseer、其他成員全部移除。沒給編號就新開一座全開商場。
   */
  adminMakeSandbox(ownerId: number, mallId?: number): { mallId: number; name: string; created: boolean; removed: string[] } {
    let created = false;
    if (mallId === undefined) {
      mallId = this.adminCreateTestMall(ownerId, "測試全開商場").mallId;
      created = true;
    }
    const id = mallId;
    if (this.repo.groupOfHq(id) !== null || this.holding.db.groupsOfMall(id).length > 0) throw new ServiceError(409, "集團本部與集團持股的商場不能轉成測試商場");
    // 先同步到現在，再把速度改成 1×、錨點移到現在（時間不跳動；測試商場一樣受伺服器時鐘夾限，會自己追趕）
    this.mutate(id, (s) => {
      s.clock.speed = 1;
      delete s.clock.lag;
      reanchor(s.clock, s.tick, this.now());
    });
    if (!this.repo.member(id, ownerId)) this.repo.addMember(id, ownerId, "gm", true, this.now());
    const removed: string[] = [];
    for (const m of this.repo.members(id)) {
      if (m.userId === ownerId) continue;
      this.repo.removeMember(id, m.userId);
      removed.push(m.displayName);
    }
    this.repo.setOwner(id, ownerId, true);
    this.repo.setAllShares(id, ownerId, INITIAL_SHARES);
    this.repo.setSandbox(id, true);
    this.repo.removeDirectory(id);
    this.alliances.dropMall(id);
    this.lastDirectory.delete(id);
    this.announceMembers(id);
    return { mallId: id, name: this.repo.mallById(id)?.name ?? "", created, removed };
  }

  /** 還沒到 NEW_MALL.untilLevel 的一般商場（測試商場、集團本部、集團持股的不算） */
  private isNewMall(mallId: number): boolean {
    if (this.repo.isSandbox(mallId) || this.repo.groupOfHq(mallId) !== null || this.holding.db.groupsOfMall(mallId).length > 0) return false;
    return this.load(mallId).level < NEW_MALL.untilLevel;
  }

  /** 已經有自己的商場：自己開過，或現在是某座一般商場的創辦人 */
  private hasOwnMall(userId: number): boolean {
    return this.repo.mallsFounded(userId) > 0 || this.repo.mallsOfUser(userId).some((m) => m.founder === 1 && !this.repo.isSandbox(m.id) && this.repo.groupOfHq(m.id) === null);
  }

  joinMall(code: string, userId: number, role: RoleId | undefined, maxMembers: number, opts: { invest?: boolean } = {}): number {
    const mall = this.repo.mallByCode(code.trim().toUpperCase());
    if (!mall) throw new ServiceError(404, "邀請碼不存在");
    if (this.repo.isSandbox(mall.id)) throw new ServiceError(403, "這是測試商場，不開放加入");
    if (this.repo.member(mall.id, userId)) throw new ServiceError(409, "你已經在這座商場裡了");
    if (this.repo.memberCount(mall.id) >= maxMembers) throw new ServiceError(409, "這座商場的成員已滿");
    const r = role && ROLE_IDS.includes(role) ? role : "ops";
    if (this.isNewMall(mall.id) && this.repo.userById(userId)?.role !== "overseer" && this.hasOwnMall(userId)) {
      const need = NEW_MALL.joinCapital;
      const cash = this.repo.walletOf(userId);
      if (cash < need) throw new ServiceError(402, `你已經有自己的商場；加入還沒到 Lv${NEW_MALL.untilLevel} 的新商場要從個人錢包注資 ¥${need.toLocaleString("en-US")}，你目前有 ¥${cash.toLocaleString("en-US")}`);
      if (!opts.invest) throw new ServiceError(428, `你已經有自己的商場；加入這座新商場要從個人錢包注資 ¥${need.toLocaleString("en-US")} 換股份，確定嗎？`);
      this.applyCapital(mall.id, userId, need);
    }
    this.repo.addMember(mall.id, userId, r, false, this.now());
    this.afterMemberAdded(mall.id);
    this.emit(mall.id, { type: "members", mallId: mall.id, members: this.members(mall.id) });
    return mall.id;
  }

  /** 成員名單（含此刻是否在這座商場）；給玩家看的一律走這裡 */
  members(mallId: number): MemberInfo[] {
    const room = this.presence.get(mallId);
    // 集團控股過半時，實際控制人是集團掌權者（和 authorityOf 一致），不看個人持股
    const gid = this.repo.groupOfHq(mallId) ?? this.holding.controllingGroupOfMall(mallId);
    const boss = gid === null ? null : this.holding.controllerOf(gid);
    const list = this.repo.members(mallId).map((m) => (gid === null ? m : { ...m, isController: m.userId === boss }));
    const sleeping = gid === null && list.some((m) => m.isController && this.isDormant(m.userId));
    const acting = sleeping ? this.authorityOf(mallId) : null;
    return list.map((m) => ({
      ...m,
      online: (room?.get(m.userId) ?? 0) > 0,
      ...(m.isController && sleeping && this.isDormant(m.userId) ? { dormant: true } : {}),
      ...(acting !== null && m.userId === acting ? { acting: true } : {}),
    }));
  }

  // ── 帳號與團隊管理
  private forget(mallId: number): void {
    this.cache.delete(mallId);
    this.lastEmittedTick.delete(mallId);
    this.connections.delete(mallId);
    this.presence.delete(mallId);
  }

  announceMembersOf(mallId: number): void {
    this.announceMembers(mallId);
  }

  private announceMembers(mallId: number): void {
    this.emit(mallId, { type: "members", mallId, members: this.members(mallId) });
  }

  /** 離開商場：最後一個人離開＝解散商場 */
  leaveMall(mallId: number, userId: number): { dissolved: boolean } {
    if (this.repo.groupOfHq(mallId) !== null) throw new ServiceError(409, "集團本部的成員跟著集團股份走，不能自己退出");
    const m = this.repo.member(mallId, userId);
    if (!m) throw new ServiceError(404, "你不在這座商場裡");
    if (m.is_owner && this.levy.held(mallId)) throw new ServiceError(409, "這座商場有開辦規費追徵案，繳清前不能離開或解散");
    const count = this.repo.memberCount(mallId);
    if (count <= 1) {
      if (this.holding.db.groupsOfMall(mallId).length > 0) throw new ServiceError(409, "集團持有這座商場的股份，不能解散");
      this.alliances.dropMall(mallId);
      this.repo.deleteMall(mallId);
      this.forget(mallId);
      return { dissolved: true };
    }
    // 退出要結清：股份先賣給其他股東或請商場回購，不能帶著股份走（被請出的才會留著股份）
    if (this.repo.sharesOf(mallId, userId) > 0 && this.sync(mallId).insolvency?.stage !== "closed") throw new ServiceError(409, "離開前要先處理你的股份：賣給其他股東，或請商場回購");
    const before = this.controllerOf(mallId);
    this.repo.dropPendingOf(mallId, userId);
    this.repo.removeMember(mallId, userId, this.now());
    this.passRepresentative(mallId);
    this.noteControl(mallId, before);
    this.announceMembers(mallId);
    return { dissolved: false };
  }

  /**
   * 現在管事的人：持股過半的實際控制人（要還是現任成員）；沒有就是創辦人。
   * 請成員離開、改名、換邀請碼、發股利、核准注資都歸他。
   */
  authorityOf(mallId: number): number | null {
    // 集團本部：管事的是集團掌權者
    const hqGroup = this.repo.groupOfHq(mallId);
    if (hqGroup !== null) return this.holding.controllerOf(hqGroup);
    // 持股過半的集團：它的掌權者就是這座商場的管事者（docs/group-holding.md 第 4 節）
    const gid = this.holding.controllingGroupOfMall(mallId);
    if (gid !== null) return this.holding.controllerOf(gid);
    // 實際控制人長期未上線（≥ 10 天）時視同不在：股東會選任者（沒有就創辦人）先管事；他一上線就自動恢復（docs/group-inactive-holders.md 第二期 B）
    const ms = this.repo.members(mallId).map((m) => (m.isController && this.isDormant(m.userId) ? { ...m, isController: false } : m));
    return authorityMember(ms)?.userId ?? null; // 實際控制人 → 股東會選任的管事者（必須還是現任成員）→ 創辦人
  }

  private isDormant(userId: number): boolean {
    return dormancyOf(this.repo.lastSeenOf(userId), this.now()) === "dormant";
  }

  /** 實際控制人，但長期未上線的當作沒有（股東會「選任管事者」可以提案與執行） */
  private activeControllerOf(mallId: number): number | null {
    const c = this.controllerOf(mallId);
    return c !== null && this.isDormant(c) ? null : c;
  }

  /** 要有權限才能做：有實際控制人就是他，沒有就是股東會選任的管事者，再沒有就是創辦人 */
  /** 營業中斷險改向玩家保險公司投保（insurer＝null 改回霞生命保険）：花公司的錢，只有管事的人 */
  chooseInsurer(mallId: number, userId: number, level: number, insurer: number | null): void {
    this.assertAuthority(mallId, userId, "投保營業中斷險");
    this.insurance.choose(mallId, level, insurer);
  }

  /** 向玩家金融業借款／提前還款：花公司的錢，只有管事的人 */
  borrowFromPlayer(mallId: number, userId: number, lender: number, amount: number): void {
    this.assertAuthority(mallId, userId, "向玩家金融業借款");
    this.lending.borrow(mallId, lender, amount);
  }

  repayToPlayer(mallId: number, userId: number, loanId: string): void {
    this.assertAuthority(mallId, userId, "還款");
    this.lending.repay(mallId, loanId);
  }

  private assertAuthority(mallId: number, userId: number, what: string): void {
    if (this.authorityOf(mallId) === userId) return;
    const members = this.repo.members(mallId);
    const hasController = members.some((m) => m.isController);
    const hasExec = !hasController && members.some((m) => m.isExec);
    throw new ServiceError(403, hasController ? `只有${CONTROLLER_TITLE}可以${what}` : hasExec ? `只有股東會選任的管事者可以${what}` : `只有創辦人可以${what}`);
  }

  /** 股東會通過「選任管事者」：只在沒人持股過半時有意義；之後有人持股過半，他自然優先（authorityOf 先看實際控制人） */
  private appointExec(mallId: number, userId: number): void {
    if (this.activeControllerOf(mallId) !== null) throw new ServiceError(409, "已經有人持股過半，不需要選任");
    if (!this.repo.member(mallId, userId)) throw new ServiceError(409, "被選任的人已經不是現任成員");
    this.repo.setExec(mallId, userId, this.now());
    const name = this.repo.userById(userId)?.display_name ?? "成員";
    this.logActivity(mallId, "股東會", `股東會選任 ${name} 為管事者（取代創辦人；之後有人持股過半時由他管事）`);
    this.announceMembers(mallId);
  }

  /** 股東會通過「集團改名」 */
  private renameGroupByVote(mallId: number, name: string): void {
    let err: string | null = null;
    this.mutate(mallId, (s) => {
      err = renameGroup(s, name);
      if (err) throw new ServiceError(409, err);
    });
  }

  /**
   * 股東會特別決議：解散集團（階段 6.3）。撤退全部事業（回收價值併回集團庫，規則同撤退）→ 集團庫整筆按持股分給股東
   * （個人扣所得稅 20% 離開遊戲、公司股東全額進公司現金）→ 取消簿上的單並退款 → 下市；商場本身照舊營運、股份照舊在股東手上。
   * 先在複本上試跑，不能撤退的（合資、標案、委託）整件不動。
   */
  private dissolveGroup(mallId: number, proposer: number): void {
    const st = this.sync(mallId);
    if (!st.group) throw new ServiceError(409, "這座商場已經沒有集團了");
    if (this.repo.ipoOffers("open").some((o) => o.mall_id === mallId)) throw new ServiceError(409, "公開發行進行中，不能解散");
    if (this.repo.tobActive(mallId).length > 0) throw new ServiceError(409, "公開收購進行中，不能解散");
    if (Object.keys(st.group.jvStakes ?? {}).length > 0) throw new ServiceError(409, "集團還有合資持分，要先結束合資");
    const trial = cloneState(st);
    for (const key of Object.keys(trial.ventures ?? {})) {
      const e = withdrawVenture(trial, key);
      if (e) throw new ServiceError(409, `事業「${key}」不能撤退：${e}`);
    }
    const total = this.outstanding(mallId);
    const plan = liquidate({
      pool: Math.max(0, trial.group?.treasury ?? 0),
      outstanding: total,
      holders: this.repo.holdingsOfMall(mallId),
      corps: this.repo.mallHoldersOf(`m:${mallId}`).map((c) => ({ mallId: c.mallId, shares: c.shares })),
    });
    const poolPaid = plan.paid;
    this.repo.tx(() => {
      this.mutate(mallId, (s) => {
        for (const key of Object.keys(s.ventures ?? {})) {
          const e = withdrawVenture(s, key);
          if (e) throw new ServiceError(409, e);
        }
        const pool = Math.max(0, Math.floor(s.group?.treasury ?? 0));
        s.funds += pool - poolPaid; // 發不完的零頭與負債式的庫（<0）併回商場現金
        delete s.group;
        delete s.ventures;
      });
      const name = this.mallNameOf(mallId);
      for (const c of plan.corps) {
        const exempt = Math.floor(c.gross * dividendExemptRatio(this.repo.mallHoldersOf(`m:${mallId}`).find((x) => x.mallId === c.mallId)?.shares ?? 0, total));
        this.mutate(c.mallId, (s) => {
          s.funds += c.gross;
          s.today.invest = (s.today.invest ?? 0) + c.gross;
          s.today.investExempt = (s.today.investExempt ?? 0) + exempt;
        });
      }
      for (const l of plan.persons) this.repo.addCash(l.userId, l.net, this.ledger("liquidation", `${name} 集團解散清算（稅前 ${l.gross.toLocaleString()}，扣稅 ${l.tax.toLocaleString()}）`));
      // 下市：取消簿上所有單並退款，已完成的發行改標成下市
      for (const o of this.repo.bookOpen(mallId)) {
        if (o.side === "buy" && o.reserved > 0) {
          if (o.owner_mall) this.mutate(o.owner_mall, (s) => void (s.funds += o.reserved));
          else this.repo.addCash(o.user_id, o.reserved, this.ledger("book_refund", `${name} 下市：退回買單預扣`));
        }
        this.repo.updateBookOrder(o.id, o.remaining, 0, "cancelled");
      }
      this.repo.delistMall(mallId);
      this.repo.setExec(mallId, null, this.now());
    });
    const by = this.repo.userById(proposer)?.display_name ?? "股東";
    this.logActivity(mallId, "股東會", `集團解散：清算 ${plan.paid.toLocaleString()} 分給股東（個人股東共扣稅 ${plan.tax.toLocaleString()}），已下市，商場照常營運（提案人 ${by}）`);
    this.announceMembers(mallId);
  }

  /** 股東會畫面：議案清單、我能不能提案 */
  resolutionsOf(mallId: number, userId: number) {
    return this.resolutions.view(mallId, userId);
  }

  kickMember(mallId: number, ownerId: number, targetId: number): void {
    this.assertAuthority(mallId, ownerId, "請成員離開");
    if (ownerId === targetId) throw new ServiceError(400, "不能請自己離開，要走請用「離開商場」");
    if (!this.repo.member(mallId, targetId)) throw new ServiceError(404, "找不到這位成員");
    this.repo.dropPendingOf(mallId, targetId);
    this.repo.removeMember(mallId, targetId, this.now());
    this.passRepresentative(mallId);
    this.announceMembers(mallId);
  }

  /** 代表（沒有實際控制人與股東會選任者時代管的人）離開後，交給還在的人裡最早加入的那位。創辦人不受影響 */
  private passRepresentative(mallId: number): void {
    const ms = this.repo.members(mallId);
    if (ms.length && !ms.some((m) => m.isOwner)) this.repo.setOwner(mallId, ms[0]!.userId, true);
  }

  renameMall(mallId: number, ownerId: number, name: string): void {
    this.assertAuthority(mallId, ownerId, "改商場名稱");
    if (this.repo.mallById(mallId)?.name === name) return;
    const key = `mall_renamed:${mallId}`;
    const wait = Number(this.repo.getMeta(key) ?? 0) + MALL_RENAME.cooldownMs - this.now();
    if (wait > 0) throw new ServiceError(400, `剛改過名，還要等 ${wait > 86_400_000 ? `${Math.ceil(wait / 86_400_000)} 天` : `${Math.ceil(wait / 3_600_000)} 小時`}`);
    const cost = mallRenameCost(this.sync(mallId).level);
    if (!this.spend(mallId, cost)) throw new ServiceError(400, `改名要 ¥${cost.toLocaleString("en-US")}，商場資金不足`);
    this.repo.setMeta(key, String(this.now()));
    this.repo.renameMall(mallId, name);
    this.refreshDirectory(mallId, this.load(mallId), this.now(), true);
    this.announceMembers(mallId);
  }

  // ── 商場位置（階段 7.5c）
  /** 上線（公告期起點）：第一次被問到時記下，之後不變 */
  siteLaunchMs(): number {
    const v = this.repo.getMeta("site_launch_ms");
    if (v) return Number(v);
    const n = this.now();
    this.repo.setMeta("site_launch_ms", String(n));
    return n;
  }
  /** 公告期已過：之後新商場必須選站，沒選站的舊商場會被自動分配 */
  siteRequired(): boolean {
    if (!SITE_FEATURE.enabled) return false;
    return this.now() >= this.siteLaunchMs() + SITE_ANNOUNCE_MS;
  }
  /** 虛擬玩家選站用：各站使用數 */
  virtualSiteUsed(): Record<string, number> {
    return this.siteUsed();
  }
  /** 虛擬玩家回填歷史後，把算好的狀態放進這座商場（快取＋存檔＋名錄） */
  installState(mallId: number, s: MallState): void {
    this.cache.set(mallId, s);
    this.persist(mallId, s);
    this.refreshDirectory(mallId, s, this.now(), true);
  }
  /** 自建軌道（施工、通車、使用費） */
  private stationBuild?: StationBuild;
  private exitSvc?: MallExit;
  get exit(): MallExit {
    return (this.exitSvc ??= new MallExit({
      repo: this.repo,
      sync: (id) => this.sync(id),
      mutate: (id, fn) => this.mutate(id, fn),
      assertAuthority: (id, userId, what) => this.assertAuthority(id, userId, what),
      assertCanInteract: (id) => this.assertCanInteract(id),
      serverTick: () => this.serverTick(),
      log: (id, text) => this.logActivity(id, "出讓", text),
      userBlocker: (uid) => this.equityBlockerOf(uid),
      controlledGroups: (uid) =>
        this.holding.db.groups().flatMap((g) => {
          const hq = this.holding.controllerOf(g.id) === uid ? this.repo.hqOfGroup(g.id) : null;
          return hq === null ? [] : [{ id: g.id, name: this.mallNameOf(hq), treasury: Math.floor(this.sync(hq).group?.treasury ?? 0) }];
        }),
      mail: (id, amount, label) => {
        this.mutate(id, (s) => {
          s.funds += amount;
          s.today.rentIncome += amount;
          addLog(s, "info", `${label} ¥${amount.toLocaleString("en-US")}`);
        });
      },
      groupsOfMall: (id) => this.holding.db.groupsOfMall(id).map((g) => g.group_id),
      controllerOf: (gid) => this.holding.controllerOf(gid),
      hqOfGroup: (gid) => this.repo.hqOfGroup(gid),
      groupTreasury: (gid) => {
        const hq = this.repo.hqOfGroup(gid);
        return hq === null ? 0 : Math.floor(this.sync(hq).group?.treasury ?? 0);
      },
      addGroupTreasury: (gid, delta) => this.addGroupTreasury(gid, delta),
      addGroupMall: (gid, mallId) => {
        this.holding.db.addMallShares(gid, mallId, INITIAL_SHARES);
        this.holding.db.bumpMallsFounded(gid);
        this.repo.setTotalShares(mallId, INITIAL_SHARES);
        this.holding.syncMembers(gid);
        const hq = this.repo.hqOfGroup(gid)!;
        this.mutate(hq, (s) => void Object.assign(s, this.refreshHq(s)));
      },
      distribute: (id, amount, what) => this.distributeProceeds(id, amount, what),
      clearOwners: (id) => {
        const groups = this.holding.db.groupsOfMall(id);
        for (const g of groups) this.repo.db.prepare("DELETE FROM hgroup_malls WHERE group_id = ? AND mall_id = ?").run(g.group_id, id);
        for (const c of this.repo.mallHoldersOf(`m:${id}`)) this.repo.setMallPosition(c.mallId, `m:${id}`, 0, 0);
        for (const t of ["memberships", "holdings", "share_offers", "capital_requests"]) this.repo.db.prepare(`DELETE FROM ${t} WHERE mall_id = ?`).run(id);
        this.repo.db.prepare("UPDATE malls SET treasury_shares = 0, total_shares = ? WHERE id = ?").run(INITIAL_SHARES, id);
        for (const g of groups) {
          this.holding.syncMembers(g.group_id);
          const hq = this.repo.hqOfGroup(g.group_id);
          if (hq !== null) this.mutate(hq, (s) => void Object.assign(s, this.refreshHq(s)));
        }
      },
      removeMall: (id) => {
        this.alliances.dropMall(id);
        this.repo.deleteMall(id);
        this.forget(id);
      },
    }));
  }

  /** 出讓或撤店的款項：按持股分給股東（個人扣所得稅、集團與公司股東全額入帳） */
  private distributeProceeds(mallId: number, amount: number, what: string): void {
    if (amount <= 0) return;
    const total = this.outstanding(mallId);
    const name = this.mallNameOf(mallId);
    const split = splitDividend(amount, total, this.repo.holdingsOfMall(mallId));
    for (const c of this.repo.mallHoldersOf(`m:${mallId}`)) {
      const gross = corpDividendGross(amount, c.shares, total);
      if (gross <= 0) continue;
      this.mutate(c.mallId, (s) => {
        s.funds += gross;
        s.today.invest = (s.today.invest ?? 0) + gross;
      });
      this.logActivity(c.mallId, "投資", `收到 ${name} 的${what} ¥${gross.toLocaleString()}`);
    }
    for (const g of this.holding.db.groupsOfMall(mallId)) {
      const gross = corpDividendGross(amount, g.shares, total);
      if (gross > 0) this.addGroupTreasury(g.group_id, gross);
    }
    payDividendLines(this.repo, `m:${mallId}`, name, split.lines, this.now(), (l) => `${name} ${what}（稅前 ${l.gross.toLocaleString()}，扣稅 ${l.tax.toLocaleString()}）`, (l) => this.repo.recordPayout(mallId, l.userId, "dividend", l.net, this.now()));
  }

  get stations(): StationBuild {
    return (this.stationBuild ??= new StationBuild({
    repo: this.repo,
    sync: (id) => this.sync(id),
    mutate: (id, fn) => this.mutate(id, fn),
    assertAuthority: (id, userId, what) => this.assertAuthority(id, userId, what),
    serverTick: () => this.repo.serverTick(this.now()),
    mail: (id, amount, label, venture) => {
      const t = this.now();
      this.repo.addMail(id, "station_fee", { amount, label, ...(venture ? { venture } : {}) }, t, t, this.repo.serverTick(t));
    },
  }));
  }
  /** 各站使用數（真人商場＋NPC） */
  private siteUsed(): Record<string, number> {
    const used = { ...this.repo.siteCounts() };
    for (const [k, n] of Object.entries(npcOccupancy())) used[k] = (used[k] ?? 0) + n;
    return used;
  }
  /** 站清單（容量、使用數、站型、氣候區）；給選站畫面 */
  siteList(): { launchMs: number; deadlineMs: number; required: boolean; stations: Record<string, unknown>[] } {
    const used = this.siteUsed();
    const launchMs = this.siteLaunchMs();
    const built = this.stations.view();
    return {
      launchMs,
      deadlineMs: launchMs + SITE_ANNOUNCE_MS,
      required: this.siteRequired(),
      stations: STATIONS.map((st) => {
        const z = stationZone(st);
        return {
          id: st.id,
          name: st.name,
          pref: st.pref,
          prefName: placeName(st.pref),
          type: st.type,
          typeName: STATION_TYPE_NAME[st.type],
          tier: st.tier,
          tierName: STATION_TIER_NAME[st.tier],
          metro: st.metro,
          metroName: METRO_NAME[st.metro],
          zone: z,
          zoneName: z ? SITE_ZONES[z].name : "",
          coastal: st.coastal,
          capacity: stationCapacity(st),
          used: used[st.id] ?? 0,
          traffic: SITE_TIER[st.tier].traffic,
          ...(st.build ? { build: st.build, built: built[st.id] ?? null } : {}),
        };
      }),
    };
  }
  /** 商場的位置、月租與搬遷條件（給「位置」卡片） */
  siteInfo(mallId: number): Record<string, unknown> | null {
    const s = this.sync(mallId);
    const st = stationById(s.site?.station);
    if (!st || !s.site) return null;
    const days = (s.tick - s.site.since) / TICKS_PER_DAY;
    const free = !this.siteRequired() && !s.site.freeMoveUsed && !s.site.moves;
    return {
      station: st.id,
      name: st.name,
      prefName: placeName(st.pref),
      tierName: STATION_TIER_NAME[st.tier],
      typeName: STATION_TYPE_NAME[st.type],
      zoneName: SITE_ZONES[stationZone(st)!].name,
      sandbox: this.repo.isSandbox(mallId),
      owned: !!s.site.owned,
      landPrice: s.site.owned ? (s.site.landPrice ?? 0) : siteLandPrice(st, dayOfTick(s.tick), s.site.crowd ?? 0),
      monthlyRent: this.repo.isSandbox(mallId) || s.site.owned ? 0 : siteMonthlyRent(siteRentScale(s.level), st, dayOfTick(s.tick), s.site.crowd ?? 0),
      crowd: s.site.crowd ?? 0,
      moves: s.site.moves ?? 0,
      freeMove: free,
      moveCost: free ? 0 : siteMoveCost(mallBookValue(s), recentDailyProfit(s.reports)),
      cooldownLeft: free ? 0 : Math.max(0, Math.ceil(SITE.move.cooldownDays - days)),
      closedDays: SITE.move.closedDays,
    };
  }
  /** 指派位置（容量在資料庫交易內檢查）；已有位置就是搬遷 */
  chooseSite(mallId: number, userId: number, stationId: string): void {
    if (!SITE_FEATURE.enabled) throw new ServiceError(403, "選擇車站還沒開放");
    this.assertAuthority(mallId, userId, "選擇商場位置");
    if (this.repo.isSandbox(mallId)) throw new ServiceError(403, "測試商場使用固定的試用站");
    const st = stationById(stationId);
    if (!st) throw new ServiceError(400, "沒有這個車站");
    this.stations.assertOpen(st.id);
    const cur = this.repo.siteOf(mallId);
    if (cur) return this.moveSite(mallId, st);
    this.assignSite(mallId, st.id);
  }
  /** 搬遷：公告期內有一次免費；之後花估值 15%、停業 3 遊戲日、口碑減半、觀光熱度歸零，30 遊戲日冷卻 */
  private moveSite(mallId: number, to: NonNullable<ReturnType<typeof stationById>>): void {
    const cur = this.sync(mallId);
    const site = cur.site!;
    if (site.station === to.id) throw new ServiceError(409, "已經在這一站了");
    if (site.owned) throw new ServiceError(409, "這塊地是自己的，要先請不動產事業賣回土地才能搬遷");
    const free = !this.siteRequired() && !site.freeMoveUsed && !site.moves;
    const cost = free ? 0 : siteMoveCost(mallBookValue(cur), recentDailyProfit(cur.reports));
    if (!free) {
      const days = (cur.tick - site.since) / TICKS_PER_DAY;
      if (days < SITE.move.cooldownDays) throw new ServiceError(409, `剛搬來不久，還要 ${Math.ceil(SITE.move.cooldownDays - days)} 遊戲日才能再搬`);
      if (cur.tax.bills.some((b) => b.kind === "site_rent" && billOutstanding(b) > 0)) throw new ServiceError(409, "還有未繳的地租，繳清才能搬遷");
      if (cur.funds < cost) throw new ServiceError(402, `搬遷費用 ¥${cost.toLocaleString()}，商場資金不足`);
    }
    if ((this.siteUsed()[to.id] ?? 0) >= stationCapacity(to)) throw new ServiceError(409, `${to.name}站的名額已滿`);
    if (!this.repo.claimSite(mallId, to.id, cur.tick, stationCapacity(to), npcOccupancy()[to.id] ?? 0)) throw new ServiceError(409, `${to.name}站的名額已滿`);
    this.mutate(mallId, (s) => {
      const fromName = stationById(s.site!.station)?.name ?? "";
      s.funds -= cost;
      const tier = this.stations.assertOpen(to.id);
      s.site = { station: to.id, since: s.tick, ...(tier ? { tier } : {}), moves: (s.site!.moves ?? 0) + (free ? 0 : 1), freeMoveUsed: free ? true : s.site!.freeMoveUsed };
      if (!free) {
        s.localRep *= SITE.move.goodwillKeep;
        s.touristHeat = START_HEAT_BY_TYPE[to.type] ?? INDEX_START;
        s.modifiers.push({ kind: "traffic", persona: "all", mult: 0.02, endTick: s.tick + SITE.move.closedDays * TICKS_PER_DAY });
      }
      addLog(s, "info", `📍 商場從 ${fromName} 站搬到 ${to.name} 站${free ? "（免費重選）" : `，搬遷費用 ¥${cost.toLocaleString()}，停業 ${SITE.move.closedDays} 遊戲日重新開幕`}。`);
    });
    this.refreshDirectory(mallId, this.load(mallId), this.now(), true);
  }
  /** 開商場前先檢查：站存在、還有名額（沒給站時，公告期過後一律要選） */
  siteAssertOpen(stationId: string | undefined): void {
    if (!SITE_FEATURE.enabled) return;
    if (stationId === undefined) {
      if (this.siteRequired()) throw new ServiceError(400, "請先選擇商場所在的車站");
      return;
    }
    const st = stationById(stationId);
    if (!st) throw new ServiceError(400, "沒有這個車站");
    this.stations.assertOpen(st.id);
    if ((this.siteUsed()[st.id] ?? 0) >= stationCapacity(st)) throw new ServiceError(409, `${st.name}站的名額已滿`);
  }
  private assignSite(mallId: number, stationId: string): void {
    const st = stationById(stationId)!;
    const npcAt = npcOccupancy()[st.id] ?? 0;
    const since = this.sync(mallId).tick;
    if (!this.repo.claimSite(mallId, st.id, since, stationCapacity(st), npcAt)) throw new ServiceError(409, `${st.name}站的名額已滿`);
    this.mutate(mallId, (s) => {
      const tier = this.stations.assertOpen(st.id);
      s.site = { station: st.id, since, ...(tier ? { tier } : {}) };
      // 觀光熱度起點依站型（觀光站高、住宅站低），只在還沒累積過（仍是起始值）時套用，不動既有玩家的熱度
      if (s.touristHeat === INDEX_START) s.touristHeat = START_HEAT_BY_TYPE[st.type] ?? s.touristHeat;
    });
    this.refreshDirectory(mallId, this.load(mallId), this.now(), true);
  }
  /** 排程：沙盒補試用站；公告期過了就替還沒選的商場自動分配 */
  private siteTick(): void {
    if (!SITE_FEATURE.enabled) {
      // 功能關閉：把已有的位置（含測試商場的試用站）全部清掉，沒有位置＝全國均值；沒繳的地租帳單作廢
      for (const id of this.repo.allSiteMallIds()) {
        this.repo.clearSite(id);
        this.mutate(id, (s) => {
          delete s.site;
          s.tax.bills = s.tax.bills.filter((b) => b.kind !== "site_rent");
        });
        this.refreshDirectory(id, this.load(id), this.now(), true);
      }
      for (const id of this.repo.allMallIds()) {
        const s = this.load(id);
        if (s.site) this.mutate(id, (m) => void delete m.site);
      }
      return;
    }
    this.stations.chargeFees();
    for (const id of this.repo.sandboxIds()) {
      if (!this.load(id).site) this.mutate(id, (s) => void (s.site = { station: SITE_TRIAL_STATION, since: s.tick }));
    }
    // 同站擁擠度（地租的擁擠係數）：只在變動時才寫回商場
    const used = this.siteUsed();
    for (const row of this.repo.allSites()) {
      const crowd = Math.max(0, (used[row.station] ?? 1) - 1);
      const s = this.load(row.mallId);
      if (s.site && (s.site.crowd ?? 0) !== crowd) this.mutate(row.mallId, (m) => void (m.site && (m.site.crowd = crowd)));
    }
    if (!this.siteRequired()) return;
    for (const id of this.repo.mallsWithoutSite()) {
      const pick = autoPickStation(id, this.siteUsed());
      if (!pick) continue;
      try {
        this.assignSite(id, pick);
      } catch (e) {
        console.error(`site auto-assign failed for mall ${id}`, e);
      }
    }
  }

  /** 刪除帳號：自己是唯一成員的商場一併解散；還有別人的商場要先轉讓 */
  /** 刪帳號前先整批檢查，避免刪到一半才被擋下 */
  private assertLeavable(userId: number): void {
    if (this.holding.db.groupIdsOfUser(userId).length > 0) throw new ServiceError(409, "你還持有集團股份，請先賣掉或讓集團回購");
    for (const m of this.repo.mallsOfUser(userId)) {
      if (this.repo.memberCount(m.id) <= 1 && this.holding.db.groupsOfMall(m.id).length > 0) throw new ServiceError(409, `集團持有「${m.name}」的股份，不能解散`);
    }
  }

  deleteAccount(userId: number): void {
    this.assertLeavable(userId);
    if (this.repo.mallsOfUser(userId).some((x) => x.founder === 1 && this.levy.held(x.id))) throw new ServiceError(409, "你名下的商場有開辦規費追徵案，繳清前不能刪除帳號");
    this.settleDeparture(userId);
    this.handOverShares(userId); // 錢包的錢隨帳號一起消失
    for (const m of this.repo.mallsOfUser(userId)) this.leaveMall(m.id, userId);
    this.repo.deleteUser(userId);
  }

  /** 刪帳號前：他創辦的新商場解散；他用一次性起始資金投進別人商場的錢收回（不讓免費資金留給別人） */
  private settleDeparture(userId: number): void {
    for (const m of this.repo.mallsOfUser(userId)) if (m.founder === 1 && this.isNewMall(m.id)) this.dissolveNewMall(m.id, userId);
    const ids = new Set([...this.repo.mallsOfUser(userId).map((m) => m.id), ...this.repo.holdingsOfUser(userId).map((h) => h.mallId)]);
    for (const id of ids) {
      const amount = this.load(id).grants?.[userId];
      if (!amount || !this.repo.members(id).some((x) => x.userId !== userId)) continue;
      this.mutate(id, (s) => {
        s.funds -= Math.min(amount, Math.max(0, s.funds));
        delete s.grants![userId];
      });
      this.logActivity(id, "商場", `成員刪除帳號，收回他投入的起始資金 ${amount.toLocaleString("en-US")}`);
    }
  }

  /** 解散新商場：其他股東拿回自己從錢包出過的錢（不超過持股比例分得的現金） */
  private dissolveNewMall(mallId: number, leaverId: number): void {
    const mall = this.repo.mallById(mallId)!;
    const cash = Math.max(0, Math.floor(this.sync(mallId).funds));
    const total = this.outstanding(mallId);
    for (const h of this.repo.holdingsOfMall(mallId)) {
      if (h.userId === leaverId) continue;
      const back = Math.min(this.repo.capitalPaidInto(h.userId, mall.name, mall.created_at), Math.floor((cash * h.shares) / total));
      if (back > 0) this.repo.addCash(h.userId, back, this.ledger("capital", `${mall.name} 解散退款`));
    }
    this.alliances.dropMall(mallId);
    this.repo.deleteMall(mallId);
    this.forget(mallId);
  }

  /** 這個人離開遊戲（刪帳號）：他握有的股份歸還給各商場現在管事的人，總股數不變、股份不會憑空消失 */
  private handOverShares(userId: number): void {
    for (const h of this.repo.holdingsOfUser(userId)) {
      const others = this.repo.members(h.mallId).filter((x) => x.userId !== userId);
      const heir = others.find((x) => x.isController) ?? others.find((x) => x.isOwner) ?? others[0];
      if (!heir) continue; // 唯一成員：商場一起解散
      const before = this.controllerOf(h.mallId);
      this.repo.setShares(h.mallId, userId, 0);
      this.repo.setShares(h.mallId, heir.userId, this.repo.sharesOf(h.mallId, heir.userId) + h.shares);
      this.noteControl(h.mallId, before);
    }
  }

  // ── 股權
  /** 持股過半的人（不論是不是成員）；沒有就是 null */
  private controllerOf(mallId: number): number | null {
    const total = this.outstanding(mallId);
    return this.repo.holdingsOfMall(mallId).find((h) => isControlling(h.shares, total))?.userId ?? null;
  }

  /** 股份動過之後：實際控制人換人了就記進動態、通知成員 */
  private noteControl(mallId: number, before: number | null): void {
    const after = this.controllerOf(mallId);
    if (after !== before) {
      if (after !== null) {
        const name = this.repo.userById(after)?.display_name ?? "股東";
        this.logActivity(mallId, name, `${name} 持股過半，成為${CONTROLLER_TITLE}`);
      } else {
        this.logActivity(mallId, "商場", `沒有人持股過半了，由創辦人管事`);
      }
    }
    this.announceMembers(mallId);
  }

  /** 持股比例掉到關係企業門檻以下的那一刻要留下紀錄，一個賽季內仍算——不然可以「兩邊都持股 → 互相貿易 → 立刻賣掉」 */
  private trailIfDropped(mallId: number, userId: number, before: number, after: number, totalBefore: number, totalAfter: number): void {
    if (isBigStake(before, totalBefore) && !isBigStake(after, totalAfter)) this.repo.addTrail(mallId, userId, this.now());
  }

  /** 流通在外的股數＝已發行 − 商場自己持有的庫藏股。持股比例、控制權、股利、帳面價值、價格全都用它算 */
  private outstanding(mallId: number): number {
    return Math.max(1, this.repo.totalSharesOf(mallId) - this.repo.treasuryOf(mallId));
  }

  private cashOf(mallId: number): number {
    return Math.round(this.summary(mallId)?.funds ?? 0);
  }

  /**
   * 商場的股權估值（淨資產＋獲利溢價，再夾進前一個遊戲日收盤估值的 ±PRICE_DAILY_BAND，最後乘上市場信心係數，見 valuation.ts）。
   * 回購、注資換股、出價、持股價值都用它；股利與回購的「上限」仍以現金為準。不推進時間；傳 s 就用那份已同步的狀態。
   */
  private valueOf(mallId: number, s?: MallState): number {
    const gid = this.repo.groupOfHq(mallId);
    if (gid !== null) return Math.round(this.holding.valueOf(gid) * this.scandalOf(mallId, s) * this.cookedOf(mallId, s)); // 集團股份的價值＝旗下商場持股＋事業（本部）＋集團庫
    try {
      const st = s ?? this.load(mallId);
      return Math.round(clampToAnchor(mallBookValue(st), st.valuationAnchor) * marketConfidence(this.market.marketTrend()) * scandalMult(st.scandal, dayOfTick(st.tick)) * specialValueMult(st.special, dayOfTick(st.tick)));
    } catch {
      return 0;
    }
  }

  private scandalOf(mallId: number, s?: MallState): number {
    try {
      const st = s ?? this.load(mallId);
      return scandalMult(st.scandal, dayOfTick(st.tick));
    } catch {
      return 1;
    }
  }

  private cookedOf(mallId: number, s?: MallState): number {
    const st = s ?? this.load(mallId);
    return specialValueMult(st.special, dayOfTick(st.tick));
  }

  /** 這座商場是不是某個集團的一部分 */
  private inGroup(mallId: number): boolean {
    return !!this.sync(mallId).group || this.holding.controllingGroupOfMall(mallId) !== null;
  }

  /** 事業招式裡「針對某個對手」的部分：錢從事業出、跟系統往來，只有醜聞會落到對方頭上 */
  specialTarget(mallId: number, vkey: string, action: string, targetKey: string): { target: string; text: string } {
    if (!UNDERCURRENT.enabled) throw new ServiceError(400, "尚未開放");
    const kind = specialKindOf(vkey);
    const allowed: Record<string, string> = { leak: "talent", secret: "hotel", hack: "tech", spy: "staffing" };
    if (!kind || allowed[action] !== kind) throw new ServiceError(400, "指令格式不正確");
    const target = this.world.entries().find((e) => e.key === targetKey);
    const targetId = targetKey.startsWith("m:") ? Number(targetKey.slice(2)) : null;
    if (!target || targetId === null) throw new ServiceError(404, "找不到這座商場");
    if (targetId === mallId) throw new ServiceError(400, "不能對自己出手");
    this.assertCanInteract(mallId);
    const why = this.compete.blocker(mallId, target, this.sync(mallId).level);
    if (why) throw new ServiceError(400, why);
    if ((action === "leak" || action === "secret") && !this.inGroup(targetId)) throw new ServiceError(400, "對方不是集團企業，沒有媒體想寫");

    let problem = null as string | null;
    this.mutate(mallId, (s) => {
      const day = dayOfTick(s.tick);
      const v = (s.ventures as unknown as Record<string, { cash?: number; last?: { revenue?: number } }> | undefined)?.[vkey];
      const x = { ...s.special?.[vkey] };
      if (!v) return void (problem = "沒有這個事業");
      if (x.day === day) return void (problem = "今天已經出手過了");
      if (action === "secret") {
        if (!x.stock) return void (problem = "手上沒有把柄");
        x.stock -= 1;
      } else {
        const cost = specialBase(s, vkey);
        if (specialWallet(s, v) < cost) return void (problem = "資金不足");
        specialMoney(s, v, -cost);
      }
      x.day = day;
      s.special = { ...s.special, [vkey]: x };
    });
    if (problem) throw new ServiceError(400, problem);
    this.repo.addAttack(this.now(), mallId, targetKey, "special");

    const t = this.sync(targetId);
    let text: string;
    if (action === "hack") {
      text = `帳務：走私第 ${t.shady?.smuggle ?? 0} 級、逃稅第 ${t.shady?.evade ?? 0} 級，帳外還沒補的稅約 ¥${Math.round(t.shady?.hidden ?? 0).toLocaleString("en-US")}。`;
    } else if (action === "spy") {
      const ties = [t.ties?.gang !== undefined ? "道上" : "", t.ties?.official ? "官員" : "", t.ties?.guild ? "自治會" : ""].filter(Boolean).join("、") || "沒有";
      text = `內部：保全 ${t.guard ?? 0}、公關 ${t.pr ?? 0}、情報 ${t.intel ?? 0}、法務 ${t.legalDept ?? 0} 級，往來：${ties}。`;
    } else if (this.groupDirt(targetId)) {
      const at = this.now();
      this.repo.addMail(targetId, "scandal", { real: true }, at, at, this.repo.serverTick(at));
      this.sync(targetId);
      text = "料是真的，已經見報。";
    } else {
      text = "查了半天，沒有能寫的東西。";
    }
    return { target: target.name, text };
  }

  /** 爆得出料嗎：商場本身或集團本部有見不得人的事 */
  private groupDirt(mallId: number): boolean {
    const gid = this.holding.controllingGroupOfMall(mallId);
    const hq = gid === null ? null : this.repo.hqOfGroup(gid);
    return [mallId, ...(hq !== null && hq !== mallId ? [hq] : [])].some((id) => {
      const x = this.sync(id);
      return specialDirty(x.special) || x.ties?.gang !== undefined || !!x.ties?.official || x.politics?.level === 2 || (x.shady?.hiddenTier ?? 0) > 0 || (x.shady?.smuggle ?? 0) > 0;
    });
  }

  /** 商場淨資產（不含獲利溢價、不夾浮動帶）：撤資價的上限用它。傳 s 就用那份已同步的狀態 */
  private navOf(mallId: number, s?: MallState): number {
    const gid = this.repo.groupOfHq(mallId);
    if (gid !== null) return this.holding.valueOf(gid, "nav");
    try {
      return Math.max(0, Math.round(netAssets(s ?? this.load(mallId))));
    } catch {
      return 0;
    }
  }

  /** 注資換股用的估值：不低於淨資產（浮動帶落後時也不能用低於淨資產的價格買進），和撤資價上限配成「撤資再注資不獲利」 */
  private entryValueOf(mallId: number, s?: MallState): number {
    const st = s ?? this.sync(mallId);
    const sports = st.sportsStock && dayOfTick(st.tick) <= st.sportsStock.until ? st.sportsStock.mult : 1;
    return Math.max(this.valueOf(mallId, st), this.navOf(mallId, st)) * sports;
  }

  private assertEquityMall(mallId: number): void {
    if (!this.repo.mallById(mallId)) throw new ServiceError(404, "找不到這座商場");
    if (this.repo.isSandbox(mallId) && this.repo.groupOfHq(mallId) === null) throw new ServiceError(403, "測試商場沒有股權");
  }

  private static wholeShares(n: unknown, what = "股數"): number {
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1) throw new ServiceError(400, `${what}要是 1 以上的整數`);
    return n;
  }

  /** 這座商場的股權表：所有股東（含被請出的），持股多的在前；也帶出回購、股利、注資要用的價格 */
  holdings(mallId: number): HoldingsView {
    const total = this.outstanding(mallId);
    const cash = this.cashOf(mallId);
    const value = this.valueOf(mallId);
    const last = this.repo.lastDividendAt(mallId);
    const readyAt = last > 0 ? last + DIVIDEND_COOLDOWN_MS : 0;
    const ready = this.now() >= readyAt;
    const holders = this.repo.holdingsOfMall(mallId);
    const people = new Map<number, { userId: number; displayName: string; isMember: boolean }>();
    for (const m of this.repo.members(mallId)) people.set(m.userId, { userId: m.userId, displayName: m.displayName, isMember: true });
    for (const h of holders) if (!people.has(h.userId)) people.set(h.userId, { userId: h.userId, displayName: h.displayName, isMember: h.isMember });
    return {
      total,
      relatedAt: Math.ceil(total * RELATED_STAKE_PCT),
      holders: holders.map((h) => ({ ...h, pct: sharePct(h.shares, total), isController: isControlling(h.shares, total), ...offlineOf(this.repo, h.userId, this.now()) })),
      people: [...people.values()],
      treasury: this.repo.treasuryOf(mallId),
      ...(this.repo.mallHoldersOf(`m:${mallId}`).length > 0 ? { corporate: this.repo.mallHoldersOf(`m:${mallId}`).map((c) => ({ mallId: c.mallId, mallName: this.mallNameOf(c.mallId), shares: c.shares, pct: sharePct(c.shares, total) })) } : {}),
      ...(this.holding.db.groupsOfMall(mallId).length > 0
        ? {
            holdingGroups: this.holding.db.groupsOfMall(mallId).map((g) => {
              const boss = this.holding.controllingGroupOfMall(mallId) === g.group_id ? this.holding.controllerOf(g.group_id) : null;
              return { groupId: g.group_id, name: this.holding.db.group(g.group_id)?.name ?? "集團", shares: g.shares, pct: sharePct(g.shares, total), ...(boss === null ? {} : { controller: this.repo.userById(boss)?.display_name ?? "股東" }) };
            }),
          }
        : {}),
      mallCash: cash,
      equityValue: value,
      netAssetsValue: this.navOf(mallId),
      sharePrice: Math.round(issuePrice(value, total) * 100) / 100,
      dividendMax: ready ? Math.max(0, Math.floor(this.dividendPoolOf(this.load(mallId)) * DIVIDEND_MAX_CASH_PCT)) : 0,
      dividendReadyAt: ready ? 0 : readyAt,
    };
  }

  /** 股權變現門檻（轉讓、出價、同意買進、撤資）：帳號夠老、且在某座商場真的有在營運。who 是錯誤訊息的主詞 */
  equityBlockerOf(userId: number): string | null {
    return equityBlocker(this.repo.equityStanding(userId, { days: EQUITY_MIN_ACTIVE_DAYS, revenue: EQUITY_MIN_MALL_REVENUE }), this.now());
  }
  private assertEquityEligible(userId: number, who: string): void {
    const why = this.equityBlockerOf(userId);
    if (why) throw new ServiceError(403, who === "你" ? why : `${who}：${why}`);
  }

  /** 把自己的股份無償轉給這座商場的現任成員（整數股，不能轉給自己、不能超過持有） */
  transferShares(mallId: number, fromId: number, toId: number, shares: number): HoldingsView {
    this.assertNotHqEquity(mallId);
    this.assertEquityMall(mallId);
    this.assertEquityOpen(mallId);
    MallService.wholeShares(shares);
    if (this.isNewMall(mallId)) throw new ServiceError(403, `商場到 Lv${NEW_MALL.untilLevel} 之前不能無償轉讓股份；要給對方可以用出價賣給他`);
    if (fromId === toId) throw new ServiceError(400, "不能轉給自己");
    const held = this.repo.sharesOf(mallId, fromId);
    if (held <= 0) throw new ServiceError(403, "你沒有這座商場的股份");
    if (shares > held) throw new ServiceError(400, `你只有 ${held.toLocaleString()} 股`);
    if (!this.repo.member(mallId, toId)) throw new ServiceError(404, "股份只能轉給這座商場的現任成員");
    this.assertEquityEligible(fromId, "你");
    this.assertEquityEligible(toId, "對方");
    const total = this.outstanding(mallId);
    const before = this.controllerOf(mallId);
    // 6.3：上市後的股份無償轉讓要課贈與稅（受贈人付、離開遊戲；估值＝轉讓當下的股權價值）；取得成本與取得時間隨股份轉過去，贈與躲不掉證券所得稅與撤資鎖定
    const listed = this.repo.lastIpoPrice(mallId) !== null;
    const gift = listed ? giftTax(stakeValue(shares, this.valueOf(mallId), total)) : 0;
    if (gift > 0 && this.repo.walletOf(toId) < gift) throw new ServiceError(402, `這筆轉讓要課贈與稅 ${gift.toLocaleString()}，由受贈人從錢包付，對方的錢包不夠`);
    this.moveShares(mallId, fromId, toId, shares, total);
    if (gift > 0) {
      this.repo.addCash(toId, -gift, this.ledger("gift_tax", `${this.mallNameOf(mallId)} 受贈 ${shares.toLocaleString()} 股的贈與稅`));
      this.repo.addGovTax(mallId, govQuarterOf(dayOfTick(this.serverTick())), gift);
    }
    if (listed) {
      const fromAcq = this.repo.basisOf(mallId, fromId);
      const moved = this.repo.basisReduce(mallId, fromId, shares);
      const fall = shares - moved.shares; // 沒有紀錄的部分以發行價為成本
      const cost = moved.cost + Math.round(fall * (this.repo.lastIpoPrice(mallId) ?? 0));
      this.repo.basisAdd(mallId, toId, shares, cost, fromAcq && fromAcq.shares > 0 ? fromAcq.acquiredAt : this.now());
    }
    const from = this.repo.userById(fromId)?.display_name ?? "股東";
    const to = this.repo.userById(toId)?.display_name ?? "成員";
    this.logActivity(mallId, from, `${from} 把 ${shares.toLocaleString()} 股（${sharePct(shares, total)}%）轉給了 ${to}`);
    this.noteControl(mallId, before);
    return this.holdings(mallId);
  }

  private moveShares(mallId: number, fromId: number, toId: number, shares: number, total: number): void {
    const held = this.repo.sharesOf(mallId, fromId);
    this.repo.setShares(mallId, fromId, held - shares);
    const toHeld = this.repo.sharesOf(mallId, toId);
    this.repo.setShares(mallId, toId, toHeld + shares);
    this.trailIfDropped(mallId, fromId, held, held - shares, total, total);
    this.discloseHolder(mallId, fromId, held, held - shares, total);
    this.discloseHolder(mallId, toId, toHeld, toHeld + shares, total);
  }

  /** 大量持有揭露（上市的玩家集團）：個人持股跨過或跌破 5% 時公告，和 40 檔、公司持股同一份名單 */
  private discloseHolder(mallId: number, userId: number, before: number, after: number, total: number): void {
    if (this.repo.lastIpoPrice(mallId) === null) return;
    const kind = disclosureCrossing(before, after, total);
    if (!kind) return;
    this.repo.addDisclosure({ company: `m:${mallId}`, holder: this.repo.userById(userId)?.display_name ?? "股東", pct: (after / total) * 100, kind: kind === "up" ? "cross" : "drop", at: this.now() });
  }

  /** 反壟斷用的市占：目標（集團本部＝集團過半的商場）＋收購方管事的商場，只看名錄公開欄位 */
  private tobMarketShare(mallId: number, bidder: number): number {
    const entries = this.world.entries();
    const gid = this.repo.groupOfHq(mallId);
    const targets = gid === null ? [`m:${mallId}`] : this.holding.db.mallsOfGroup(gid).filter((x) => x.shares * 2 > this.outstanding(x.mall_id)).map((x) => `m:${x.mall_id}`);
    const mine = entries.filter((e) => e.key.startsWith("m:") && this.authorityOf(Number(e.key.slice(2))) === bidder).map((e) => e.key);
    return mergedShare(entries, mine, targets);
  }

  private pillQuote(mallId: number): { blocker: string | null; cost: number } {
    const cost = Math.ceil(this.book.refPrice(mallId) * this.outstanding(mallId) * TOB.pillCostRate);
    if (this.repo.groupOfHq(mallId) !== null) return { blocker: "集團本部沒有毒藥丸", cost };
    if (this.repo.ipoOffers("open").some((o) => o.mall_id === mallId)) return { blocker: "公開發行進行中，不能配股", cost };
    if (this.sync(mallId).funds < cost) return { blocker: `商場現金不夠付發動費用 ¥${cost.toLocaleString()}`, cost };
    return { blocker: null, cost };
  }

  /** 毒藥丸：收購方（以及收購方管事的公司帳戶）以外的股東每 4 股無償配 1 股。呼叫端在交易內 */
  private poisonPill(mallId: number, bidder: number, by: number): { added: number; cost: number } {
    const { cost } = this.pillQuote(mallId);
    const before = this.controllerOf(mallId);
    let added = 0;
    for (const h of this.repo.holdingsOfMall(mallId)) {
      const n = pillBonus(h.shares);
      if (h.userId === bidder || n < 1) continue;
      this.repo.basisBonus(mallId, h.userId, n);
      this.repo.setShares(mallId, h.userId, h.shares + n);
      added += n;
    }
    const key = `m:${mallId}`;
    for (const c of this.repo.mallHoldersOf(key)) {
      const n = pillBonus(c.shares);
      if (this.authorityOf(c.mallId) === bidder || n < 1) continue;
      this.repo.setMallPosition(c.mallId, key, c.shares + n, this.repo.mallPositionOf(c.mallId, key).costTotal);
      added += n;
    }
    this.repo.setTotalShares(mallId, this.repo.totalSharesOf(mallId) + added);
    this.noteControl(mallId, before);
    this.mutate(mallId, (s) => {
      s.funds -= cost;
    });
    this.logActivity(mallId, "股權", `發動毒藥丸：無償配股 ${added.toLocaleString()} 股（費用 ¥${cost.toLocaleString()}，${this.repo.userById(by)?.display_name ?? "管事者"}）`);
    return { added, cost };
  }

  /** 公開收購進行中：應賣的股份鎖住；友好邀請的目標方內部人不能出脫自家股票 */
  private assertSharesFree(mallId: number, userId: number, shares: number): void {
    if (this.tobSellBanned(mallId, userId)) throw new ServiceError(403, "這座商場正在友好公開收購中，管事的人與關係人在結束前不能賣出自家股票");
    const locked = this.repo.tobLocked(mallId, userId);
    if (locked > 0 && this.repo.sharesOf(mallId, userId) - locked < shares) throw new ServiceError(409, `其中 ${locked.toLocaleString()} 股已經應賣，收購結束前不能轉走`);
  }

  private tobSellBanned(mallId: number, userId: number): boolean {
    return this.repo.tobActive(mallId).some((t) => t.kind === "friendly" && t.bidder !== userId) && (this.authorityOf(mallId) === userId || !!this.repo.member(mallId, userId));
  }

  // ── 賣給其他股東（出價 → 對方同意且付得起才成交，照出價當下的帳面價值）
  offerShares(mallId: number, fromId: number, toId: number, shares: number): ShareOfferView[] {
    this.assertNotHqEquity(mallId);
    this.assertEquityMall(mallId);
    this.assertEquityOpen(mallId);
    MallService.wholeShares(shares);
    if (fromId === toId) throw new ServiceError(400, "不能賣給自己");
    if (this.repo.sharesOf(mallId, fromId) < shares) throw new ServiceError(400, `你只有 ${this.repo.sharesOf(mallId, fromId).toLocaleString()} 股`);
    this.assertSharesFree(mallId, fromId, shares);
    if (!this.repo.member(mallId, toId) && this.repo.sharesOf(mallId, toId) <= 0) throw new ServiceError(404, "只能賣給這座商場的成員或股東");
    this.assertEquityEligible(fromId, "你");
    this.assertEquityEligible(toId, "對方");
    if (this.repo.openOfferCount(mallId, fromId, this.now()) >= 5) throw new ServiceError(429, "你同時最多只能有 5 份出價，先取消幾份");
    const price = stakeValue(shares, this.valueOf(mallId), this.outstanding(mallId));
    this.repo.addOffer({ mallId, fromId, toId, shares, price, expiresAt: this.now() + OFFER_TTL_MS });
    return this.offers(mallId, fromId);
  }

  offers(mallId: number, userId: number): ShareOfferView[] {
    return this.repo.offersOfUser(mallId, userId, this.now()).map((o) => ({
      id: o.id,
      mallId,
      fromId: o.from_id,
      fromName: o.from_name,
      toId: o.to_id,
      toName: o.to_name,
      shares: o.shares,
      price: o.price,
      expiresAt: o.expires_at,
    }));
  }

  /** 買方同意：股份過去、錢（從買方錢包到賣方錢包）過來。任一方都可以取消或拒絕 */
  respondOffer(offerId: number, userId: number, accept: boolean): { mallId: number } {
    const o = this.repo.offerById(offerId);
    if (!o || o.expires_at <= this.now()) {
      if (o) this.repo.deleteOffer(offerId);
      throw new ServiceError(404, "這份出價不存在或已經過期");
    }
    if (o.from_id !== userId && o.to_id !== userId) throw new ServiceError(403, "這不是你的出價");
    if (accept) this.assertEquityOpen(o.mall_id);
    if (!accept) {
      this.repo.deleteOffer(offerId);
      return { mallId: o.mall_id };
    }
    if (o.to_id !== userId) throw new ServiceError(403, "要由被出價的人同意");
    const mallId = o.mall_id;
    this.assertEquityMall(mallId);
    this.assertEquityEligible(o.from_id, "賣方");
    this.assertEquityEligible(userId, "你");
    if (this.repo.sharesOf(mallId, o.from_id) < o.shares) {
      this.repo.deleteOffer(offerId);
      throw new ServiceError(409, "賣方已經沒有這麼多股份了，出價作廢");
    }
    this.assertSharesFree(mallId, o.from_id, o.shares);
    if (this.repo.walletOf(userId) < o.price) throw new ServiceError(402, `你的錢包只有 ${this.repo.walletOf(userId).toLocaleString()}，不夠付 ${o.price.toLocaleString()}`);
    const total = this.outstanding(mallId);
    const before = this.controllerOf(mallId);
    const mallName = this.mallNameOf(mallId);
    // 6.3：上市之後，股東之間議價成交的賣方一樣課證券所得稅（成本同二級市場；沒上市的商場維持原樣不課稅）
    const issuePx = this.repo.lastIpoPrice(mallId);
    let saleTax = 0;
    if (issuePx !== null) {
      const gain = bookSaleTax(o.price, 0, basisFor(this.repo.basisOf(mallId, o.from_id), this.repo.sharesOf(mallId, o.from_id), o.shares, issuePx)).gain;
      saleTax = this.invTax(o.from_id, gain);
      this.repo.basisReduce(mallId, o.from_id, o.shares);
      this.repo.basisAdd(mallId, userId, o.shares, o.price, this.now());
    }
    this.repo.addCash(userId, -o.price, this.ledger("share_buy", `${mallName} ${o.shares.toLocaleString()} 股`));
    this.repo.addCash(o.from_id, o.price - saleTax, this.ledger("share_sale", `${mallName} ${o.shares.toLocaleString()} 股${saleTax > 0 ? `（證券所得稅 ${saleTax.toLocaleString()}）` : saleTax < 0 ? `（退稅 ${(-saleTax).toLocaleString()}）` : ""}`));
    this.moveShares(mallId, o.from_id, userId, o.shares, total);
    this.repo.deleteOffer(offerId);
    const seller = this.repo.userById(o.from_id)?.display_name ?? "股東";
    const buyer = this.repo.userById(userId)?.display_name ?? "股東";
    this.logActivity(mallId, buyer, `${buyer} 向 ${seller} 買下 ${o.shares.toLocaleString()} 股（${sharePct(o.shares, total)}%），價款 ${o.price.toLocaleString()}`);
    this.noteControl(mallId, before);
    return { mallId };
  }

  // ── 商場回購：股份變成庫藏股，錢從商場進個人錢包（帳面價值 9 折、一次最多動用商場現金的一半）
  buybackShares(mallId: number, userId: number, shares: number): HoldingsView {
    this.assertNotHqEquity(mallId);
    this.assertEquityMall(mallId);
    this.assertEquityOpen(mallId);
    MallService.wholeShares(shares);
    if (this.levy.unpaid(mallId)) throw new ServiceError(409, "追徵的開辦規費繳清前不能把股份賣回給商場");
    const held = this.repo.sharesOf(mallId, userId);
    if (held < shares) throw new ServiceError(400, held > 0 ? `你只有 ${held.toLocaleString()} 股` : "你沒有這座商場的股份");
    this.assertEquityEligible(userId, "你");
    this.assertSharesFree(mallId, userId, shares);
    this.assertCanInteract(mallId);
    // 6.3：買進／認購的股份有鎖定期、撤資之間有冷卻、持有未滿 28 遊戲日折數較低（創辦人等沒有取得紀錄的股份不受限）
    const basis = this.repo.basisOf(mallId, userId);
    const acquiredAt = basis && basis.shares > 0 ? basis.acquiredAt : null;
    const blocked = withdrawBlocker(acquiredAt, basis?.lastWithdrawAt ?? null, this.now());
    if (blocked) throw new ServiceError(409, blocked);
    const total = this.outstanding(mallId);
    const holders = this.repo.holdingsOfMall(mallId);
    if (!holders.some((h) => (h.userId === userId ? held - shares : h.shares) > 0) && this.holding.db.groupsOfMall(mallId).length === 0) throw new ServiceError(409, "商場至少要留一位股東，不能把股份全部回購");
    const st = this.sync(mallId);
    const funds = Math.floor(st.funds);
    const price = Math.floor((buybackPrice(shares, this.valueOf(mallId, st), total, Math.max(0, netAssets(st))) * withdrawDiscount(acquiredAt, this.now())) / BUYBACK_DISCOUNT);
    if (price <= 0) throw new ServiceError(409, "商場估值不足，沒辦法回購");
    if (price > funds * BUYBACK_MAX_CASH_PCT) throw new ServiceError(409, `一次回購最多只能動用商場現金的一半（約 ${Math.floor(funds * BUYBACK_MAX_CASH_PCT).toLocaleString()}）；請分次賣，或賣給其他股東`);
    const before = this.controllerOf(mallId);
    this.mutate(mallId, (s) => {
      if (s.funds < price) throw new ServiceError(409, "商場現金不足，沒辦法回購");
      s.funds -= price;
    });
    this.repo.addCash(userId, price, this.ledger("buyback", `${this.mallNameOf(mallId)} ${shares.toLocaleString()} 股`));
    this.repo.recordPayout(mallId, userId, "buyback", price, this.now()); // 否認權：破產前 28 遊戲日內的撤資可追回
    this.repo.setShares(mallId, userId, held - shares);
    this.repo.basisReduce(mallId, userId, shares);
    this.repo.setLastWithdraw(mallId, userId, this.now());
    this.repo.setTreasury(mallId, this.repo.treasuryOf(mallId) + shares);
    this.trailIfDropped(mallId, userId, held, held - shares, total, total - shares);
    const name = this.repo.userById(userId)?.display_name ?? "股東";
    this.logActivity(mallId, name, `${name} 把 ${shares.toLocaleString()} 股（${sharePct(shares, total)}%）賣回給商場，商場付出 ${price.toLocaleString()}`);
    this.noteControl(mallId, before);
    return this.holdings(mallId);
  }

  /** 破產程序與重整期間：股利、撤資、股份轉讓與出價全部暫停（保全；不讓人在倒閉前把錢抽走） */
  private assertEquityOpen(mallId: number): void {
    const s = this.sync(mallId);
    if (s.insolvency) throw new ServiceError(409, "破產程序進行中（預告、再生、清算或歇業），股利、撤資、股份轉讓與出價暫停");
    if (s.finance?.restructure) throw new ServiceError(409, "重整期間不能發股利、撤資或轉讓股份，還清貸款後才解除");
  }

  /** 可分配給股東的現金：商場現金加集團庫（分配制集團）；事業自己的現金不算 */
  private dividendPoolOf(s: MallState): number {
    return Math.max(0, Math.floor(s.funds)) + (s.group && s.group.treasury !== undefined ? Math.max(0, Math.floor(s.group.treasury)) : 0);
  }

  // ── 股利：管事的人宣布，按持股分給每位股東，收到時扣所得稅；支出＝各股東稅前加總（先扣集團庫、再扣商場現金）
  declareDividend(mallId: number, userId: number, amount: number, byVote = false): { view: HoldingsView; paid: number; tax: number } {
    this.assertNotHqEquity(mallId);
    this.assertEquityMall(mallId);
    this.assertEquityOpen(mallId);
    if (this.levy.unpaid(mallId)) throw new ServiceError(409, "追徵的開辦規費繳清前不能發股利");
    if (!byVote) this.assertAuthority(mallId, userId, "宣布發股利"); // 股東會決議通過的股利由提案人名義發，不需要管事的權限（上限與冷卻照舊）
    if (typeof amount !== "number" || !Number.isInteger(amount) || amount < DIVIDEND_MIN) throw new ServiceError(400, `股利一次至少 ${DIVIDEND_MIN.toLocaleString()}（整數）`);
    this.assertCanInteract(mallId);
    sweepEscrow(this.repo, `m:${mallId}`, this.now(), (g) => this.mutate(mallId, (s) => { s.funds += g; })); // 逾期未領的休眠股利退回商場
    const last = this.repo.lastDividendAt(mallId);
    if (last > 0 && this.now() < last + DIVIDEND_COOLDOWN_MS) throw new ServiceError(409, "還在冷卻中，兩次股利之間要隔 2 天（約 12 遊戲日）");
    const cap = Math.floor(this.dividendPoolOf(this.sync(mallId)) * DIVIDEND_MAX_CASH_PCT);
    if (amount > cap) throw new ServiceError(409, `一次最多發可分配現金（商場現金加集團庫）的 30%（目前 ${cap.toLocaleString()}）`);
    const total = this.outstanding(mallId);
    const split = splitDividend(amount, total, this.repo.holdingsOfMall(mallId));
    // 公司股東（別的集團用公司資金持有的股份）：同一個比例，不當場扣稅、益金不算入的部分決算時不課稅（法人投資同款）
    const corpLines = this.repo
      .mallHoldersOf(`m:${mallId}`)
      .map((c) => ({ mallId: c.mallId, shares: c.shares, gross: corpDividendGross(amount, c.shares, total) }))
      .filter((c) => c.gross > 0);
    const groupLines = this.holding.db
      .groupsOfMall(mallId)
      .map((g) => ({ groupId: g.group_id, gross: corpDividendGross(amount, g.shares, total) }))
      .filter((g) => g.gross > 0);
    const paidAll = split.paid + corpLines.reduce((a, c) => a + c.gross, 0) + groupLines.reduce((a, g) => a + g.gross, 0);
    if (paidAll <= 0) throw new ServiceError(409, "金額太小，分不到任何一位股東");
    this.mutate(mallId, (s) => {
      if (this.dividendPoolOf(s) < paidAll) throw new ServiceError(409, "可分配現金不足");
      // 分配制集團：股利先從集團庫出（股權估值裡的錢本來就在那），不夠再扣商場現金；事業自己的現金不動
      const fromTreasury = s.group && s.group.treasury !== undefined ? Math.min(Math.max(0, s.group.treasury), paidAll) : 0;
      if (fromTreasury > 0) s.group!.treasury! -= fromTreasury;
      s.funds -= paidAll - fromTreasury;
    });
    for (const c of corpLines) {
      const exempt = Math.floor(c.gross * dividendExemptRatio(c.shares, total));
      this.mutate(c.mallId, (s) => {
        s.funds += c.gross;
        s.today.invest = (s.today.invest ?? 0) + c.gross;
        s.today.investExempt = (s.today.investExempt ?? 0) + exempt;
      });
      this.logActivity(c.mallId, "投資", `收到 ${this.listingOf(mallId).name} 的股利 ¥${c.gross.toLocaleString()}（持股 ${c.shares.toLocaleString()} 股；不當場扣稅，併入年度所得決算）`);
    }
    for (const g of groupLines) this.addGroupTreasury(g.groupId, g.gross);
    const mallName = this.mallNameOf(mallId);
    // 長期未上線（≥ 10 天）的股東：股利進託管、回來才能領（docs/group-inactive-holders.md）
    const pay = payDividendLines(this.repo, `m:${mallId}`, mallName, split.lines, this.now(), (l) => `${mallName}（稅前 ${l.gross.toLocaleString()}，扣稅 ${l.tax.toLocaleString()}）`, (l) =>
      this.repo.recordPayout(mallId, l.userId, "dividend", l.net, this.now()), // 否認權
    );
    this.repo.setLastDividendAt(mallId, this.now());
    const name = this.repo.userById(userId)?.display_name ?? "管理者";
    this.logActivity(mallId, name, `${name} 宣布發放股利 ${paidAll.toLocaleString()}（個人股東共扣所得稅 ${pay.tax.toLocaleString()}${pay.escrowCount > 0 ? `；${pay.escrowCount} 位長期未上線的股東股利 ${pay.escrowed.toLocaleString()} 進託管` : ""}${corpLines.length > 0 ? `；另有 ${corpLines.length} 家公司股東` : ""}）`);
    return { view: this.holdings(mallId), paid: paidAll, tax: pay.tax };
  }

  private readonly reminded = new Set<string>();
  /** 7 天沒上線的股東：對每座持股的商場送一次提醒（要玩家自己開「你有一陣子沒上線了」這一類推播；同一次離線只提醒一次） */
  private remindDormant(): void {
    const now = this.now();
    const DAY = 86_400_000;
    for (const r of this.repo.holdersLastSeenBetween(now - DORMANT_DAYS * DAY, now - DORMANT_WARN_DAYS * DAY)) {
      const key = `${r.userId}:${r.lastSeen}`;
      if (this.reminded.has(`${key}:${r.mallId}`)) continue;
      this.reminded.add(`${key}:${r.mallId}`);
      this.notifier?.notifyAlerts(r.mallId, this.tagAlerts(r.mallId, [{ cat: "dormancy", userId: r.userId, title: "💤 你有 7 天沒上線了", body: `再 ${DORMANT_DAYS - DORMANT_WARN_DAYS} 天沒上線，你的股利會先由系統保管，股份也可能被活躍的股東承接。` }]));
    }
    if (this.reminded.size > 5000) this.reminded.clear();
  }

  // ── 長期未上線股東的股利託管（docs/group-inactive-holders.md）
  escrowOf(userId: number) {
    this.sweepEscrowFor(userId);
    return escrowViews(this.repo, userId);
  }

  /** 逾期（180 天）的託管整筆退回原商場／集團（領取與查看前先做，所以逾期的一定領不到） */
  private sweepEscrowFor(userId: number): void {
    for (const scope of new Set(this.repo.escrowOfUser(userId).map((e) => e.scope))) {
      const id = Number(scope.slice(2));
      if (scope.startsWith("m:")) sweepEscrow(this.repo, scope, this.now(), (g) => this.mutate(id, (s) => { s.funds += g; }));
      else if (scope.startsWith("g:")) sweepEscrow(this.repo, scope, this.now(), (g) => this.holding.returnEscrow(id, g));
    }
  }

  claimEscrow(userId: number): { net: number; tax: number; count: number } {
    this.sweepEscrowFor(userId);
    return claimEscrow(this.repo, userId, this.now(), (scope, net) => {
      if (scope.startsWith("m:")) this.repo.recordPayout(Number(scope.slice(2)), userId, "dividend", net, this.now()); // 否認權
    });
  }

  // ── 休眠股優先承接（docs/group-inactive-holders.md 第二期 E）
  /** 這位休眠股東的持股現在還能被承接多少股 */
  takeoverInfo(mallId: number, sellerId: number, buyerId: number): { dormant: boolean; room: number; price: number; perShare: number } {
    const total = this.outstanding(mallId);
    const seen = this.repo.lastSeenOf(sellerId);
    const scope = `m:${mallId}`;
    const hold = this.repo.sharesOf(mallId, sellerId);
    const r = takeoverRoom(hold, this.repo.takenSince(scope, sellerId, seen), this.repo.takenSince(scope, sellerId, Math.max(seen, this.now() - 86_400_000), buyerId), total);
    const perShare = stakeValue(1, this.valueOf(mallId), total);
    return { dormant: this.isDormant(sellerId), room: r.room, price: perShare, perShare };
  }

  takeOverDormant(mallId: number, buyerId: number, sellerId: number, shares: number): { mallId: number; paid: number } {
    this.assertNotHqEquity(mallId);
    this.assertEquityMall(mallId);
    this.assertEquityOpen(mallId);
    MallService.wholeShares(shares);
    if (buyerId === sellerId) throw new ServiceError(400, "不能承接自己的股份");
    if (!this.isDormant(sellerId)) throw new ServiceError(409, `對方不是長期未上線的股東（要連續 ${DORMANT_DAYS} 天以上沒上線）`);
    const buyer = this.repo.member(mallId, buyerId);
    if (!buyer) throw new ServiceError(403, "只有這座商場的成員可以承接");
    const mine = this.repo.members(mallId).find((m) => m.userId === buyerId);
    if (!mine || this.now() - (mine.lastActiveAt ?? 0) > TAKEOVER.buyerOpsDays * 86_400_000) throw new ServiceError(403, `承接者要近 ${TAKEOVER.buyerOpsDays} 天內在這座商場下過營運指令`);
    this.assertEquityEligible(buyerId, "你");
    this.assertSharesFree(mallId, sellerId, shares);
    const info = this.takeoverInfo(mallId, sellerId, buyerId);
    if (info.room <= 0) throw new ServiceError(409, "這位股東的持股目前沒有可承接的額度（持股要 ≥ 5%；每天最多 10%、整段休眠期最多 50%）");
    if (shares > info.room) throw new ServiceError(409, `一次最多只能承接 ${info.room.toLocaleString()} 股`);
    const total = this.outstanding(mallId);
    const price = stakeValue(shares, this.valueOf(mallId), total);
    if (this.repo.walletOf(buyerId) < price) throw new ServiceError(402, `你的錢包只有 ${this.repo.walletOf(buyerId).toLocaleString()}，不夠付 ${price.toLocaleString()}`);
    const before = this.controllerOf(mallId);
    const mallName = this.mallNameOf(mallId);
    // 已上市商場：賣方的證券所得稅照一般成交算（沒上市不課）
    const issuePx = this.repo.lastIpoPrice(mallId);
    let saleTax = 0;
    if (issuePx !== null) {
      const gain = bookSaleTax(price, 0, basisFor(this.repo.basisOf(mallId, sellerId), this.repo.sharesOf(mallId, sellerId), shares, issuePx)).gain;
      saleTax = this.invTax(sellerId, gain);
      this.repo.basisReduce(mallId, sellerId, shares);
      this.repo.basisAdd(mallId, buyerId, shares, price, this.now());
    }
    this.repo.addCash(buyerId, -price, this.ledger("share_buy", `${mallName} ${shares.toLocaleString()} 股（承接長期未上線股東）`));
    this.repo.addEscrow(`m:${mallId}`, sellerId, Math.max(0, price - saleTax), `${mallName} ${shares.toLocaleString()} 股被承接的價款`, this.now(), "sale");
    this.moveShares(mallId, sellerId, buyerId, shares, total);
    this.repo.addTakeover(`m:${mallId}`, sellerId, buyerId, shares, price, this.now());
    const seller = this.repo.userById(sellerId)?.display_name ?? "股東";
    const name = this.repo.userById(buyerId)?.display_name ?? "股東";
    this.logActivity(mallId, name, `${name} 承接長期未上線的 ${seller} 的 ${shares.toLocaleString()} 股（${sharePct(shares, total)}%），價款 ${price.toLocaleString()} 進對方的託管（回來才能領）`);
    this.noteControl(mallId, before);
    return { mallId, paid: price };
  }

  // ── 注資換股：成員從個人錢包拿錢投入商場，照帳面價值每股的價格換股份
  capitalRequests(mallId: number): CapitalRequestView[] {
    const value = this.entryValueOf(mallId);
    const total = this.outstanding(mallId);
    return this.repo.capitalRequests(mallId, this.now()).map((r) => ({
      id: r.id,
      mallId,
      userId: r.user_id,
      userName: r.user_name,
      amount: r.amount,
      expiresAt: r.expires_at,
      estShares: sharesForCapital(r.amount, value, total).shares,
    }));
  }

  /** 申請注資；申請人自己就是管事的人，就直接成交。回傳是否已成交 */
  requestCapital(mallId: number, userId: number, amount: number): { applied: boolean; shares: number } {
    this.assertNotHqEquity(mallId);
    this.assertEquityMall(mallId);
    if (!this.repo.member(mallId, userId)) throw new ServiceError(403, "只有商場成員可以注資");
    if (typeof amount !== "number" || !Number.isInteger(amount) || amount < 1) throw new ServiceError(400, "金額要是 1 以上的整數");
    if (this.repo.walletOf(userId) < amount) throw new ServiceError(402, `你的錢包只有 ${this.repo.walletOf(userId).toLocaleString()}，不夠投入 ${amount.toLocaleString()}`);
    const est = sharesForCapital(amount, this.entryValueOf(mallId), this.outstanding(mallId));
    if (est.shares < 1) throw new ServiceError(400, `這筆錢換不到 1 股（每股約 ${Math.ceil(est.price).toLocaleString()}）`);
    const auth = this.authorityOf(mallId);
    if (auth === userId) return { applied: true, shares: this.applyCapital(mallId, userId, amount) };
    // 管事的人離線 ≥ 3 天：現有股東在每日額度內的注資免核准，直接成交
    const room = this.capitalDirectRoom(mallId, userId);
    if (room !== null && amount <= room) {
      const shares = this.applyCapital(mallId, userId, amount);
      this.repo.addDirectCapital(`m:${mallId}`, userId, amount, this.now());
      return { applied: true, shares };
    }
    this.repo.setCapitalRequest(mallId, userId, amount, this.now() + CAPITAL_REQUEST_TTL_MS);
    return { applied: false, shares: est.shares };
  }

  /** 這位股東今天還能免核准直接注入多少；管事的人沒離線太久、或他不是股東就是 null */
  capitalDirectRoom(mallId: number, userId: number): number | null {
    const auth = this.authorityOf(mallId);
    if (auth === null || auth === userId || this.repo.sharesOf(mallId, userId) < 1) return null;
    if (!capitalDirectOpen(this.repo.lastSeenOf(auth), this.now())) return null;
    return capitalDirectRoom(this.entryValueOf(mallId), this.repo.directCapitalSince(`m:${mallId}`, userId, this.now() - 86_400_000));
  }

  /** 管事的人核准或拒絕。申請人也可以自己撤回（拒絕＝撤回） */
  respondCapital(requestId: number, userId: number, accept: boolean): { mallId: number } {
    const r = this.repo.capitalRequestById(requestId);
    if (!r || r.expires_at <= this.now()) {
      if (r) this.repo.deleteCapitalRequest(requestId);
      throw new ServiceError(404, "這份注資申請不存在或已經過期");
    }
    if (!accept && r.user_id === userId) {
      this.repo.deleteCapitalRequest(requestId);
      return { mallId: r.mall_id };
    }
    this.assertAuthority(r.mall_id, userId, accept ? "核准注資" : "回覆注資申請");
    this.repo.deleteCapitalRequest(requestId);
    if (!accept) return { mallId: r.mall_id };
    if (!this.repo.member(r.mall_id, r.user_id)) throw new ServiceError(409, "申請人已經不在商場裡了");
    if (this.repo.walletOf(r.user_id) < r.amount) throw new ServiceError(409, "申請人的錢包已經不夠了");
    this.applyCapital(r.mall_id, r.user_id, r.amount);
    return { mallId: r.mall_id };
  }

  /** 二級市場成交：股份從賣方移到買方（總股數不變），並處理控制權與大股東離開紀錄 */
  private bookMove(mallId: number, fromId: number, toId: number, shares: number): void {
    const total = this.outstanding(mallId);
    const before = this.controllerOf(mallId);
    this.moveShares(mallId, fromId, toId, shares, total);
    this.noteControl(mallId, before);
  }

  /** IPO 用：目前的發行價（和注資換股同一個估值）、資格要看的事實、商場落後伺服器多少 tick */
  private ipoQuote(mallId: number): { price: number; outstanding: number; facts: IpoFacts; lagTicks: number } {
    const st = this.sync(mallId);
    const outstanding = this.outstanding(mallId);
    const price = Math.round(issuePrice(this.entryValueOf(mallId, st), outstanding) * 100) / 100;
    // 集團：全集團最近 7 個營業日＝本部（事業）加上過半商場的日損益
    const gid = this.repo.groupOfHq(mallId);
    const others = gid === null ? [] : this.holding.db.mallsOfGroup(gid).filter((x) => x.shares * 2 > this.outstanding(x.mall_id)).map((x) => this.load(x.mall_id));
    const recent = st.reports.slice(-7).map((r) => ({ profit: r.profit + others.reduce((a, o) => a + (o.reports.find((x) => x.day === r.day)?.profit ?? 0), 0) }));
    return {
      price,
      outstanding,
      facts: {
        hasGroup: !!st.group,
        totalRevenue: st.totalRevenue ?? 0,
        groupDays: st.group ? (st.tick - st.group.foundedTick) / TICKS_PER_DAY : 0,
        ventureCount: st.group ? (st.hq ? st.hq.malls : 1) + Object.values(st.ventures ?? {}).filter(Boolean).length : 0, // 商場本身算一個
        profitDays: recent.filter((r) => r.profit > 0).length,
        outstanding,
      },
      lagTicks: Math.max(0, this.serverTick() - st.tick),
    };
  }

  /**
   * IPO 配售：把股款記進商場現金、股份記給投資人（先用庫藏股、不夠再發新股）。錢包已在認購時預扣，這裡不動錢包。
   * 呼叫端（IpoService）在同一個資料庫交易內處理退款與認購單。
   */
  private ipoIssue(mallId: number, buyers: { userId: number; shares: number; cost: number }[], issuerFee = 0): void {
    const shares = buyers.reduce((a, b) => a + b.shares, 0);
    const cost = buyers.reduce((a, b) => a + b.cost, 0);
    if (shares < 1) return;
    const issuedTotal = this.repo.totalSharesOf(mallId);
    const total = this.outstanding(mallId);
    const treasury = this.repo.treasuryOf(mallId);
    const fromTreasury = Math.min(treasury, shares);
    const issued = shares - fromTreasury;
    if (issuedTotal + issued > MAX_TOTAL_SHARES) throw new ServiceError(409, "這座商場的股數已達上限，不能再發新股");
    const before = this.controllerOf(mallId);
    const holders = this.repo.holdingsOfMall(mallId);
    this.mutate(mallId, (s) => {
      // 分配制集團：募到的錢進集團庫；舊集團沒有集團庫，進商場現金
      // 發行費（承銷與上市費）離開遊戲：從募得的錢裡扣，剩下的才入帳
      const net = cost - issuerFee;
      if (s.group && s.group.treasury !== undefined) s.group.treasury += net;
      else s.funds += net;
    });
    this.repo.setTreasury(mallId, treasury - fromTreasury);
    this.repo.setTotalShares(mallId, issuedTotal + issued);
    for (const b of buyers) {
      const had = this.repo.sharesOf(mallId, b.userId);
      this.repo.setShares(mallId, b.userId, had + b.shares);
      this.discloseHolder(mallId, b.userId, had, had + b.shares, total + shares);
      this.repo.basisAdd(mallId, b.userId, b.shares, b.cost + marketFee(b.cost), this.now()); // 認購成本（含手續費）：之後賣出課證券所得稅、撤資看鎖定
    }
    const buyerIds = new Set(buyers.map((b) => b.userId));
    for (const h of holders) if (!buyerIds.has(h.userId)) this.trailIfDropped(mallId, h.userId, h.shares, h.shares, total, total + shares);
    this.logActivity(mallId, "IPO", `公開發行完成：${buyers.length} 位投資人認購 ${shares.toLocaleString()} 股，募得 ${cost.toLocaleString()}、扣發行費 ${issuerFee.toLocaleString()}（其中新發 ${issued.toLocaleString()} 股）`);
    this.noteControl(mallId, before);
  }

  /** 成交：先賣庫藏股、不夠再發新股；價格是成交當下的帳面價值每股（原股東被稀釋，但每股帳面價值不變） */
  private applyCapital(mallId: number, userId: number, amount: number, source: "wallet" | "grant" = "wallet"): number {
    this.assertCanInteract(mallId);
    const issuedTotal = this.repo.totalSharesOf(mallId); // 已發行（含庫藏股）
    const total = this.outstanding(mallId); // 流通在外：比例、價格都用它（庫藏股是商場自己的，不算）
    const { shares, cost } = sharesForCapital(amount, this.entryValueOf(mallId, this.sync(mallId)), total);
    if (shares < 1) throw new ServiceError(400, "這筆錢換不到 1 股");
    const treasury = this.repo.treasuryOf(mallId);
    const fromTreasury = Math.min(treasury, shares);
    const issued = shares - fromTreasury;
    if (issuedTotal + issued > MAX_TOTAL_SHARES) throw new ServiceError(409, "這座商場的股數已達上限，不能再發新股");
    const before = this.controllerOf(mallId);
    const holders = this.repo.holdingsOfMall(mallId);
    this.mutate(mallId, (s) => {
      s.funds += cost;
      if (source === "grant") s.grants = { ...s.grants, [userId]: cost };
    });
    if (source === "wallet") this.repo.addCash(userId, -cost, this.ledger("capital", `${this.mallNameOf(mallId)} 取得 ${shares.toLocaleString()} 股`)); // 起始資金（grant）不從錢包扣：那是這位玩家一次性的創業資金
    this.repo.setTreasury(mallId, treasury - fromTreasury);
    this.repo.setTotalShares(mallId, issuedTotal + issued);
    this.repo.setShares(mallId, userId, this.repo.sharesOf(mallId, userId) + shares);
    // 流通股數變多了（買庫藏股或新發都是）：有人因此掉到關係企業門檻以下，一樣要留紀錄
    for (const h of holders) if (h.userId !== userId) this.trailIfDropped(mallId, h.userId, h.shares, h.shares, total, total + shares);
    const name = this.repo.userById(userId)?.display_name ?? "成員";
    this.logActivity(
      mallId,
      name,
      `${name} ${source === "grant" ? "投入起始資金" : "注資"} ${cost.toLocaleString()}，取得 ${shares.toLocaleString()} 股（${sharePct(shares, total + shares)}%）${issued > 0 ? `，其中新發 ${issued.toLocaleString()} 股` : "，全部來自庫藏股"}`,
    );
    this.noteControl(mallId, before);
    return shares;
  }

  /**
   * 加入商場時，把自己一次性的起始資金（INITIAL_FUNDS）投進這座商場，照當下的帳面價值換股份——
   * 起始資金是「每位玩家一次」：五個人合開的商場就有五人份的資金，不是一人份。已經用過（開過或加入過商場）就什麼都不做。
   * 由 API 路由在加入成功後呼叫；失敗（例如商場落後伺服器時間太多）就不扣，下次再試。
   */
  contributeGrant(mallId: number, userId: number): { contributed: boolean; shares: number } {
    if (this.repo.foundedCount(userId) > 0 || this.repo.isSandbox(mallId) || !this.repo.member(mallId, userId)) return { contributed: false, shares: 0 };
    const shares = this.applyCapital(mallId, userId, INITIAL_FUNDS, "grant");
    this.repo.bumpFounded(userId);
    return { contributed: true, shares };
  }

  /**
   * 管理用、只跑一次：把「已經在營運中、成員沒各自投入起始資金」的商場補成「每人一份」。
   * 每位還沒用過起始資金的成員補一份 INITIAL_FUNDS 進商場，並讓所有人（含創辦人）均分股份——
   * 是「大家一起創業、各出一份」的算法，不是照目前的帳面價值買進。只在創辦人還持有全部股份時才做，已經分過股的商場請手動處理。
   */
  adminSettleGrants(mallId: number): { topUp: number; grantees: string[]; each: number; total: number } {
    this.assertEquityMall(mallId);
    const members = this.repo.members(mallId);
    const total = this.repo.totalSharesOf(mallId);
    const holders = this.repo.holdingsOfMall(mallId);
    const owner = holders.length === 1 && holders[0]!.shares === total && this.repo.treasuryOf(mallId) === 0 ? holders[0]! : null;
    const grantees = members.filter((m) => m.userId !== owner?.userId && this.repo.foundedCount(m.userId) === 0);
    if (grantees.length === 0) return { topUp: 0, grantees: [], each: 0, total };
    if (!owner) throw new ServiceError(409, "這座商場的股份已經分過了，請手動處理");
    const k = grantees.length + 1;
    const each = Math.floor(total / k);
    const before = this.controllerOf(mallId);
    const topUp = grantees.length * INITIAL_FUNDS;
    this.mutate(mallId, (s) => {
      s.funds += topUp;
    });
    for (const g of grantees) {
      this.repo.setShares(mallId, g.userId, each);
      this.repo.bumpFounded(g.userId);
    }
    this.repo.setShares(mallId, owner.userId, total - each * grantees.length);
    this.logActivity(mallId, "商場", `補上 ${grantees.length} 位成員各一份起始資金（共 ${topUp.toLocaleString()}），${k} 人均分股份，每人約 ${sharePct(each, total)}%`);
    this.noteControl(mallId, before);
    return { topUp, grantees: grantees.map((g) => g.displayName), each, total };
  }

  /**
   * 開新商場：每位玩家只有第一座商場是免費的起始資金（INITIAL_FUNDS，視為創辦人投入），
   * 之後每開一座就要從個人錢包出資（foundingFee：第 5 座起遞增，多出的部分是規費），不然多開商場就等於憑空生錢。
   * 回傳 true＝這次有收費（開的是空商場）。同時記下「實際開過幾座」。
   * 由 API 路由呼叫（測試與管理用的直接建立不收費）。
   */
  chargeFounding(userId: number): boolean {
    if (this.repo.foundedCount(userId) === 0) {
      this.repo.bumpMallsFounded(userId);
      return false;
    }
    const no = this.repo.mallsFounded(userId) + 1;
    const fee = Math.round(foundingFee(no) * this.bankruptcy.foundingMult(userId)); // 破產紀錄期內開辦費 +25%
    const cash = this.repo.walletOf(userId);
    if (cash < fee) throw new ServiceError(402, `你已經用過免費的起始資金了；再開一座商場要自己出資 ${fee.toLocaleString()}（從個人錢包），你目前有 ${cash.toLocaleString()}`);
    const levy = fee - FOUNDING_COST;
    this.repo.addCash(userId, -fee, this.ledger("founding", levy > 0 ? `開第 ${no} 座商場：創業資金 ${FOUNDING_COST.toLocaleString()}、規費 ${levy.toLocaleString()}` : "開新商場的創業資金"));
    this.repo.bumpMallsFounded(userId);
    return true;
  }

  /** 錢包流水的標記（種類、備註、現在時間）；所有動錢包的地方都要帶上，個人財務頁的「明細」才完整 */
  private ledger(kind: LedgerKind, note: string): { kind: LedgerKind; note: string; at: number } {
    return { kind, note, at: this.now() };
  }

  private mallNameOf(mallId: number): string {
    return this.repo.mallById(mallId)?.name ?? `商場 #${mallId}`;
  }

  /** 掛牌用的名稱與主力事業：有集團就用集團名；主力事業＝商場本身與各事業（估值＋現金）裡最大的一個。不推進時間 */
  private listingOf(mallId: number): { name: string; main?: string } {
    const fallback = this.mallNameOf(mallId);
    try {
      const s = this.load(mallId);
      if (!s.group) return { name: fallback };
      let best = { label: "商場", value: Math.max(0, mallBookValue({ ...s, group: undefined, ventures: undefined })) };
      for (const [key, raw] of Object.entries((s.ventures ?? {}) as Record<string, GState | undefined>)) {
        if (!raw) continue;
        const v = Math.max(0, valueOfVenture(raw, key)) + Math.max(0, raw.cash ?? 0);
        if (v > best.value) best = { label: raw.name ?? ALL_VENTURE_BY_KIND[key.split("#")[0]!]?.name ?? "事業", value: v };
      }
      return { name: s.group.name || fallback, main: best.label };
    } catch {
      return { name: fallback };
    }
  }

  /** 一位玩家的持股與帳面價值：持股比例 × 商場帳上現金，加上個人錢包（不推進時間，只看目前存檔／快取） */
  wealth(userId: number): WealthView {
    const stakes = this.repo.holdingsOfUser(userId).filter((h) => this.repo.groupOfHq(h.mallId) === null).map((h) => {
      const cash = this.cashOf(h.mallId);
      const total = this.outstanding(h.mallId);
      return { mallId: h.mallId, mallName: h.mallName, shares: h.shares, pct: sharePct(h.shares, total), mallCash: cash, value: stakeValue(h.shares, this.valueOf(h.mallId), total), isMember: h.isMember };
    });
    const cash = this.repo.walletOf(userId);
    const portfolio = this.market.portfolio(userId).value;
    // 商場持有的股票（法人投資）的市價已併入商場估值（holdMark），所以 stakes 已經包含它；
    // corporate 只是「其中屬於法人持股的部分」，給畫面拆開顯示，不重複加進 totalValue
    const corporate = this.repo
      .holdingsOfUser(userId)
      .reduce((a, h) => a + (this.repo.isSandbox(h.mallId) ? 0 : stakeValue(h.shares, this.corporateValueOf(h.mallId), this.outstanding(h.mallId))), 0);
    const groups = GROUP_HOLDING.enabled ? this.holding.stakesOfUser(userId) : [];
    return {
      stakes,
      ...(groups.length > 0 ? { groups } : {}),
      foundCost: this.repo.foundedCount(userId) === 0 ? 0 : foundingFee(this.repo.mallsFounded(userId) + 1),
      foundNo: this.repo.mallsFounded(userId) + 1,
      cash,
      portfolio,
      corporate,
      totalValue: stakes.reduce((a, x) => a + x.value, 0) + groups.reduce((a, x) => a + x.value, 0) + portfolio + cash,
    };
  }

  // ───────── 法人投資：商場用公司資金買賣上市股票 ─────────

  /** 一座商場持有的股票「市價淨值」（扣一次賣出手續費；估值用，`MallState.holdMark`） */
  private holdingsNet(mallId: number): number {
    return this.repo.mallPositions(mallId).reduce((a, p) => a + corporateSellQuote(this.positionPrice(p.company), p.shares, { shares: p.shares, costTotal: p.costTotal }).net, 0);
  }

  /** 把持股市價淨值寫進商場狀態（估值與日終錨點用）；沒有持股也沒有舊值就不碰狀態。變動夠大才寫（避免每次價格跳動都存檔） */
  private markHoldings(mallId: number, s: MallState, force = false): boolean {
    if (s.holdMark === undefined && this.repo.mallPositions(mallId).length === 0) return false;
    const hn = this.holdingsNet(mallId);
    const cur = s.holdMark ?? 0;
    if (!force && Math.abs(hn - cur) <= Math.max(1000, cur * 0.02) && !(hn === 0 && cur !== 0)) return false;
    s.holdMark = hn;
    return true;
  }

  /** 一座商場持有的股票現值 */
  private corporateValueOf(mallId: number): number {
    return this.repo.mallPositions(mallId).reduce((a, p) => a + this.positionPrice(p.company) * p.shares, 0);
  }

  private corporateAccount(mallId: number): CorporateAccount {
    const s = this.sync(mallId);
    const funds = Math.round(s.funds);
    const holdings: CorporateHolding[] = this.repo.mallPositions(mallId).flatMap((p) => {
      const gid = MallService.groupIdOf(p.company);
      if (gid !== null) {
        const price = this.groupMarkPrice(gid);
        const value = price * p.shares;
        return [{ key: p.company, name: this.listingOf(gid).name, sector: "グロース", shares: p.shares, cost: p.costTotal, price, value, pnl: value - p.costTotal, pct: Math.round((p.shares / this.outstanding(gid)) * 10_000) / 100 }];
      }
      const g = stockGroupOf(p.company);
      if (!g) return [];
      const price = this.market.price(p.company);
      const value = price * p.shares;
      return [{ key: p.company, name: g.name, sector: g.sector, shares: p.shares, cost: p.costTotal, price, value, pnl: value - p.costTotal, pct: Math.round((p.shares / g.shares) * 10_000) / 100 }];
    });
    const value = holdings.reduce((a, h) => a + h.value, 0);
    const blocked = financeBlocker(this.serverTick() - s.tick);
    return { mallId, mallName: this.mallNameOf(mallId), funds, holdings, value, cost: holdings.reduce((a, h) => a + h.cost, 0), room: corporateRoomValue(funds, value), canTrade: blocked === null, blocked };
  }

  /** 我管事的商場（非測試商場）的法人投資帳戶 */
  corporateView(userId: number): CorporateView {
    const accounts = this.repo
      .mallsOfUser(userId)
      .filter((m) => !this.repo.isSandbox(m.id) && this.authorityOf(m.id) === userId)
      .map((m) => this.corporateAccount(m.id));
    return { accounts, singleCap: CORPORATE_STAKE_CAP_PCT, totalCap: CORPORATE_TOTAL_CAP_PCT, disclosurePct: DISCLOSURE_PCT, feeRate: MARKET_FEE_RATE, taxRate: MARKET_TAX_RATE };
  }

  /** 商場用公司資金買進／賣出上市股票（只有管事的人；開市中、價格是現價；上限見 shared/src/game/corporate.ts） */
  corporateTrade(userId: number, mallId: number, key: string, side: "buy" | "sell", sharesIn: unknown): TradeResult & { mallId: number } {
    if (this.repo.isSandbox(mallId)) throw new ServiceError(403, "測試商場不能做投資");
    if (!this.repo.mallById(mallId)) throw new ServiceError(404, "找不到這座商場");
    this.assertAuthority(mallId, userId, "動用公司資金投資");
    if (MallService.groupIdOf(key) !== null) throw new ServiceError(400, "玩家集團的股份要在股市頁「グロース」區用限價單買賣（公司資金帳戶）");
    const g = stockGroupOf(key);
    if (!g) throw new ServiceError(404, "找不到這檔股票");
    if (typeof sharesIn !== "number" || !Number.isInteger(sharesIn) || sharesIn < 1 || sharesIn > 1_000_000_000) throw new ServiceError(400, "股數要是 1 以上的整數");
    const shares = sharesIn;
    this.market.settle();
    const acct = this.corporateAccount(mallId);
    if (acct.blocked) throw new ServiceError(400, acct.blocked);
    const price = this.market.livePrice(key);
    const pos = this.repo.mallPositionOf(mallId, key);
    const at = this.now();
    const name = this.mallNameOf(mallId);
    if (side === "buy") {
      const cap = corporateCap({ outstanding: g.shares, held: pos.shares, price, mallCash: acct.funds, portfolioValue: acct.value });
      if (shares > cap.maxShares) {
        const why =
          cap.binding === "stock"
            ? `單一集團最多持有流通股的 ${CORPORATE_STAKE_CAP_PCT * 100}%，這檔還能買 ${cap.byStock.toLocaleString()} 股`
            : cap.binding === "total"
              ? `全部投資的市值最多占公司現金的 ${CORPORATE_TOTAL_CAP_PCT * 100}%，這檔最多還能買 ${cap.byTotal.toLocaleString()} 股`
              : `公司資金不足（最多買 ${cap.byCash.toLocaleString()} 股）`;
        throw new ServiceError(409, why);
      }
      const q = buyQuote(price, shares);
      this.repo.tx(() => {
        this.mutate(mallId, (s) => {
          if (s.funds < q.total) throw new ServiceError(409, "公司資金不足");
          s.funds -= q.total;
        });
        this.repo.setMallPosition(mallId, key, pos.shares + shares, pos.costTotal + q.total);
        this.market.recordFlow(key, price * shares);
        if (disclosureCrossing(pos.shares, pos.shares + shares, g.shares) === "up") this.repo.addDisclosure({ company: key, holder: name, pct: ((pos.shares + shares) / g.shares) * 100, kind: "cross", at });
      });
      this.logActivity(mallId, "投資", `買進 ${g.name} ${shares.toLocaleString()} 股 @ ${price.toLocaleString()}（含手續費 ¥${q.total.toLocaleString()}）`);
      this.mutate(mallId, (s) => void this.markHoldings(mallId, s, true));
      return { mallId, key, side, shares, price, fee: q.fee, tax: 0, cash: -q.total, gain: 0 };
    }
    if (pos.shares < shares) throw new ServiceError(409, pos.shares > 0 ? `公司只有 ${pos.shares.toLocaleString()} 股` : "公司沒有這檔股票");
    const q = corporateSellQuote(price, shares, { shares: pos.shares, costTotal: pos.costTotal });
    this.repo.tx(() => {
      this.mutate(mallId, (s) => {
        s.funds += q.net;
        s.today.invest = (s.today.invest ?? 0) + q.gain; // 稅前已實現損益併入日報與年度所得（虧損可結轉）
      });
      this.repo.setMallPosition(mallId, key, pos.shares - shares, pos.costTotal - q.costBasis);
      this.market.recordFlow(key, -price * shares);
      if (disclosureCrossing(pos.shares, pos.shares - shares, g.shares) === "down") this.repo.addDisclosure({ company: key, holder: name, pct: ((pos.shares - shares) / g.shares) * 100, kind: "drop", at });
    });
    this.logActivity(mallId, "投資", `賣出 ${g.name} ${shares.toLocaleString()} 股 @ ${price.toLocaleString()}（${q.gain >= 0 ? `獲利 ¥${q.gain.toLocaleString()}` : `虧損 ¥${(-q.gain).toLocaleString()}`}，併入年度所得決算課稅）`);
    this.mutate(mallId, (s) => void this.markHoldings(mallId, s, true));
    return { mallId, key, side, shares, price, fee: q.fee, tax: q.tax, cash: q.net, gain: q.gain };
  }

  // ───────── 公司資金買賣玩家集團（docs/group-ma.md §10） ─────────

  /** `m:<編號>` → 編號；不是玩家集團的鍵回 null */
  private static groupIdOf(company: string): number | null {
    return /^m:\d+$/.test(company) ? Number(company.slice(2)) : null;
  }

  /** 公允價（估值÷流通股）與流通股數；不推進時間 */
  private fairOf(targetId: number): { price: number; outstanding: number } {
    const outstanding = this.outstanding(targetId);
    return { price: Math.round(issuePrice(this.valueOf(targetId), outstanding) * 100) / 100, outstanding };
  }

  /** 玩家集團股份的持股市價（估值用）：最近成交價與公允價取小，避免用拉抬成交價墊高自己的估值 */
  private groupMarkPrice(targetId: number): number {
    return conservativePrice(this.repo.lastBookPrice(targetId), this.fairOf(targetId).price);
  }

  /** 一檔持倉的現價：40 檔用股市價，玩家集團用保守價 */
  private positionPrice(company: string): number {
    const gid = MallService.groupIdOf(company);
    return gid !== null ? this.groupMarkPrice(gid) : this.market.price(company);
  }

  /** 這個人是不是這座商場的關係人：現任成員、離開過、持股 ≥ 20% */
  private userRelatedTo(mallId: number, userId: number): boolean {
    if (this.repo.member(mallId, userId) || this.repo.hasLeftMall(mallId, userId)) return true;
    return this.repo.sharesOf(mallId, userId) >= Math.ceil(this.outstanding(mallId) * RELATED_STAKE_PCT);
  }

  /** 限價簿用的公司帳戶操作：動公司現金、持倉、持股市價；每一步都在 BookService 的資料庫交易內 */
  private corpHost(): CorpHost {
    const holds = (m: number): number[] => this.repo.mallPositions(m).flatMap((p) => MallService.groupIdOf(p.company) ?? []);
    return {
      accountsOf: (userId) =>
        this.repo
          .mallsOfUser(userId)
          .filter((m) => !this.repo.isSandbox(m.id) && this.authorityOf(m.id) === userId)
          .map((m) => ({ mallId: m.id, mallName: this.mallNameOf(m.id), funds: this.cashOf(m.id) })),
      assertCanTrade: (mallId, userId) => {
        if (this.repo.isSandbox(mallId)) throw new ServiceError(403, "測試商場不能做投資");
        if (!this.repo.mallById(mallId)) throw new ServiceError(404, "找不到這座商場");
        this.assertAuthority(mallId, userId, "動用公司資金投資");
        const blocked = financeBlocker(this.serverTick() - this.sync(mallId).tick);
        if (blocked) throw new ServiceError(400, blocked);
      },
      funds: (mallId) => Math.floor(this.sync(mallId).funds),
      portfolioValue: (mallId) => this.corporateValueOf(mallId),
      position: (mallId, target) => this.repo.mallPositionOf(mallId, `m:${target}`),
      related: (a, b) => this.related(a, b),
      userRelated: (mallId, userId) => this.userRelatedTo(mallId, userId),
      cyclic: (buyer, target) => wouldCycle(holds, buyer, target),
      fair: (target) => this.fairOf(target),
      reserve: (mallId, amount) =>
        this.mutate(mallId, (s) => {
          if (s.funds < amount) throw new ServiceError(409, "公司資金不足");
          s.funds -= amount;
        }),
      refund: (mallId, amount) =>
        this.mutate(mallId, (s) => {
          s.funds += amount;
        }),
      buyFill: (mallId, target, shares, spend) => {
        const key = `m:${target}`;
        const pos = this.repo.mallPositionOf(mallId, key);
        const total = this.outstanding(target);
        this.repo.setMallPosition(mallId, key, pos.shares + shares, pos.costTotal + spend);
        if (disclosureCrossing(pos.shares, pos.shares + shares, total) === "up") this.repo.addDisclosure({ company: key, holder: this.mallNameOf(mallId), pct: ((pos.shares + shares) / total) * 100, kind: "cross", at: this.now() });
        this.mutate(mallId, (s) => void this.markHoldings(mallId, s, true));
        this.logActivity(mallId, "投資", `買進 ${this.listingOf(target).name} ${shares.toLocaleString()} 股（含手續費 ¥${spend.toLocaleString()}）`);
      },
      sellFill: (mallId, target, shares, net) => {
        const key = `m:${target}`;
        const pos = this.repo.mallPositionOf(mallId, key);
        const total = this.outstanding(target);
        const costBasis = pos.shares > 0 ? Math.round((pos.costTotal * shares) / pos.shares) : 0;
        const gain = net - costBasis;
        this.repo.setMallPosition(mallId, key, pos.shares - shares, pos.costTotal - costBasis);
        if (disclosureCrossing(pos.shares, pos.shares - shares, total) === "down") this.repo.addDisclosure({ company: key, holder: this.mallNameOf(mallId), pct: ((pos.shares - shares) / total) * 100, kind: "drop", at: this.now() });
        this.mutate(mallId, (s) => {
          s.funds += net;
          s.today.invest = (s.today.invest ?? 0) + gain; // 稅前已實現損益併入日報與年度所得（虧損可結轉）
        });
        this.mutate(mallId, (s) => void this.markHoldings(mallId, s, true));
        this.logActivity(mallId, "投資", `賣出 ${this.listingOf(target).name} ${shares.toLocaleString()} 股（${gain >= 0 ? `獲利 ¥${gain.toLocaleString()}` : `虧損 ¥${(-gain).toLocaleString()}`}，併入年度所得決算課稅）`);
      },
      moveToCorp: (target, fromUser, shares) => {
        const before = this.controllerOf(target);
        const total = this.outstanding(target);
        const held = this.repo.sharesOf(target, fromUser);
        this.repo.setShares(target, fromUser, held - shares);
        this.trailIfDropped(target, fromUser, held, held - shares, total, total);
        this.discloseHolder(target, fromUser, held, held - shares, total);
        this.noteControl(target, before);
      },
      moveFromCorp: (target, toUser, shares) => {
        const before = this.controllerOf(target);
        const toHeld = this.repo.sharesOf(target, toUser);
        this.repo.setShares(target, toUser, toHeld + shares);
        this.discloseHolder(target, toUser, toHeld, toHeld + shares, this.outstanding(target));
        this.noteControl(target, before);
      },
    };
  }

  /** 個人財務頁：我在所有商場的持股、和我有關的出價（收到的與送出的）、需要我處理（或我送出）的注資申請 */
  personalEquity(userId: number): PersonalEquityView {
    const stakes = this.wealth(userId).stakes;
    const mallIds = new Set([...this.repo.mallsOfUser(userId).map((m) => m.id), ...stakes.map((s) => s.mallId)]);
    const offers: ShareOfferView[] = [];
    const requests: CapitalRequestView[] = [];
    for (const id of mallIds) {
      if (this.repo.isSandbox(id)) continue;
      offers.push(...this.offers(id, userId));
      const all = this.capitalRequests(id);
      requests.push(...(this.authorityOf(id) === userId ? all : all.filter((r) => r.userId === userId)));
    }
    return { stakes, offers, requests };
  }

  /** 管理用：商場的簡要狀況（不推進時間，只讀目前的快取或存檔） */
  summary(mallId: number): { level: number; funds: number; tick: number; day: number; flags: Record<string, boolean>; lag: number | null; paused: boolean } | null {
    try {
      const s = this.load(mallId);
      // 落後伺服器基準時間幾個 tick；測試商場不受夾限，沒有這個概念（null）
      const lag = this.serverFor(mallId) ? Math.max(0, this.serverTick() - s.tick) : null;
      return { level: s.level, funds: Math.round(s.funds), tick: s.tick, day: Math.floor((s.tick - s.meta.startTick) / 288), flags: s.flags, lag, paused: isPaused(s.clock) };
    } catch {
      return null;
    }
  }

  /** 管理用（唯讀）：每個集團本部旗下的事業現況 */
  adminVentures(): { groupId: number; group: string; treasury: number; malls: number; ventures: { key: string; name: string; cash: number; profit: number; assets: number; revenue: number; cost: number }[] }[] {
    return this.repo.allMallIds().flatMap((id) => {
      const groupId = this.repo.groupOfHq(id);
      if (groupId === null) return [];
      const s = this.sync(id);
      const ventures = Object.entries((s.ventures ?? {}) as Record<string, GState | undefined>).flatMap(([key, v]) =>
        v
          ? [{ key, name: v.name ?? specOfKey(key)?.name ?? key, cash: Math.floor(v.cash ?? 0), profit: Math.floor(v.profit ?? 0), assets: Object.values(v.assets ?? {}).reduce((a, n) => a + n, 0), revenue: v.last?.revenue ?? 0, cost: v.last?.cost ?? 0 }]
          : [],
      );
      return [{ groupId, group: s.group?.name ?? `#${groupId}`, treasury: Math.floor(s.group?.treasury ?? 0), malls: s.hq?.malls ?? 0, ventures }];
    });
  }

  /** 管理用：解散商場 */
  dissolveMall(mallId: number): void {
    if (this.repo.groupOfHq(mallId) !== null) throw new ServiceError(409, "這是集團本部，不能解散");
    if (this.holding.db.groupsOfMall(mallId).length > 0) throw new ServiceError(409, "集團持有這座商場的股份，不能解散");
    this.alliances.dropMall(mallId);
      this.repo.deleteMall(mallId);
    this.forget(mallId);
  }

  /** 管理用：強制刪除使用者 */
  adminDeleteUser(userId: number): void {
    this.assertLeavable(userId);
    this.settleDeparture(userId);
    this.handOverShares(userId);
    for (const m of this.repo.mallsOfUser(userId)) {
      this.leaveMall(m.id, userId);
    }
    this.repo.deleteUser(userId);
  }

  // ── 狀態
  private load(mallId: number): MallState {
    const cached = this.cache.get(mallId);
    if (cached) return cached;
    const json = this.repo.loadState(mallId);
    if (!json) throw new ServiceError(404, "商場不存在");
    const s = migrateState(JSON.parse(json), this.now());
    this.cache.set(mallId, s);
    return s;
  }

  private persist(mallId: number, s: MallState): void {
    // 資金流水：搬進資料庫再清空暫存（測試商場不記，直接丟掉）
    if (s.flows?.length) {
      try {
        if (!this.repo.isSandbox(mallId)) this.repo.addMallFlows(mallId, s.flows);
        s.flows = [];
      } catch (e) {
        console.error(`mall flows save failed for ${mallId}`, e);
      }
    }
    // 納稅額：搬進國庫帳（測試商場不記）
    if (s.govTax) {
      if (!this.repo.isSandbox(mallId) || this.repo.groupOfHq(mallId) !== null) this.repo.addGovTax(mallId, govQuarterOf(dayOfTick(s.tick)), s.govTax);
      delete s.govTax;
    }
    this.talentMarket?.collect(mallId, s);
    this.repo.saveState(mallId, s.tick, serializeState(s), this.now());
    this.recordBalance(mallId, s);
    this.onPersist?.(mallId, s);
  }

  /** 追蹤器掛在這裡（app.ts） */
  onPersist?: (mallId: number, s: MallState) => void;

  /** 唯讀：記憶體或資料庫裡現在的狀態，不推進時鐘 */
  private bizTag(mallId: number): string {
    const gid = this.holding.controllingGroupOfMall(mallId);
    return gid === null ? `biz:m${mallId}` : `biz:g${gid}`;
  }

  /** 町聲用：各集團的事業名稱與近況（只有名字、種類、有沒有狀況） */
  private ventureTalk(): VentureTalk[] {
    const sandbox = new Set(this.repo.sandboxIds());
    const listed = new Set(this.world.view().entries.map((e) => e.key));
    const out: VentureTalk[] = [];
    for (const id of this.repo.allMallIds()) {
      if (sandbox.has(id)) continue;
      const s = this.peek(id);
      const list = Object.entries(s?.ventures ?? {}) as [string, { name?: string; event?: unknown }][];
      if (!s?.group || list.length === 0) continue;
      // 集團本部沒有名錄帳號：用旗下任一座商場附近的居民
      const gid = this.repo.groupOfHq(id);
      const home = (gid === null ? [id] : this.holding.db.mallsOfGroup(gid).map((m) => m.mall_id)).find((m) => listed.has(`m:${m}`));
      if (home === undefined) continue;
      for (const [key, v] of list) {
        const kind = key.split("#")[0]!;
        const label = ALL_VENTURE_BY_KIND[kind]?.name ?? "事業";
        out.push({ kind, name: v.name ?? `${s.group.name}的${label}`, tag: gid === null ? `biz:m${id}` : `biz:g${gid}`, mallKey: `m:${home}`, trouble: !!v.event });
      }
    }
    return out;
  }

  /** 町聲用：各藝人事務所旗下藝人的現況 */
  private artistTalk(): ArtistTalk[] {
    const out: ArtistTalk[] = [];
    for (const b of this.brandAccounts()) {
      if (b.kind !== "venture" || b.venture!.split("#")[0] !== "talent") continue;
      const s = this.peek(b.stateId);
      const v = (s?.ventures as Record<string, GState> | undefined)?.[b.venture!];
      if (!s || !v) continue;
      const day = dayOfTick(s.tick);
      for (const a of artistsOf(v)) {
        const t = talentById(a.id);
        if (!t) continue;
        out.push({ key: `${b.stateId}:${b.venture}:${a.id}`, agency: b.key, agencyName: b.name, name: t.name, persona: t.persona, area: SPECIALTY_NAME[a.area], job: a.job ? (JOB_BY_ID[a.job.id]?.name ?? null) : null, done: a.done ?? 0, tired: (a.hurt ?? 0) > day || a.stamina < 25, morale: a.morale, pop: a.pop, mallKey: `m:${b.home}`, tag: this.bizTag(b.home) });
      }
    }
    return out;
  }

  /** 町聲的集團與事業官方帳號（一分鐘內沿用同一份） */
  private brandCache: { at: number; list: BrandAccount[] } = { at: -Infinity, list: [] };
  private brandAccounts(): BrandAccount[] {
    if (this.now() - this.brandCache.at < 60_000) return this.brandCache.list;
    const sandbox = new Set(this.repo.sandboxIds());
    const listed = new Set(this.world.view().entries.map((e) => e.key));
    const list: BrandAccount[] = [];
    for (const id of this.repo.allMallIds()) {
      if (sandbox.has(id)) continue;
      const s = this.peek(id);
      if (!s?.group) continue;
      // 集團本部沒有名錄帳號：居民與地區用旗下任一座商場的
      const gid = this.repo.groupOfHq(id);
      const home = (gid === null ? [id] : this.holding.db.mallsOfGroup(gid).map((m) => m.mall_id)).find((m) => listed.has(`m:${m}`));
      if (home === undefined) continue;
      list.push({ key: `g:${id}`, name: s.group.name, handle: `group${id}`, kind: "group", stateId: id, home });
      for (const [venture, v] of Object.entries(s.ventures ?? {}) as [string, { name?: string; event?: unknown }][]) {
        const [kind, nth] = venture.split("#");
        list.push({ key: `v:${id}:${venture}`, name: v.name ?? `${s.group.name}的${ALL_VENTURE_BY_KIND[kind!]?.name ?? "事業"}`, handle: `${kind}${id}${nth ? `_${nth}` : ""}`, kind: "venture", stateId: id, home, venture, trouble: !!v.event });
      }
    }
    this.brandCache = { at: this.now(), list };
    return list;
  }

  peek(mallId: number): MallState | null {
    const cached = this.cache.get(mallId);
    if (cached) return cached;
    const json = this.repo.loadState(mallId);
    return json ? migrateState(JSON.parse(json), this.now()) : null;
  }

  /** 平衡分析：每份新的日報存成永久的一列（第一次載入時順便補進商場還留著的最近 30 天；測試商場不記） */
  private balanceLast = new Map<number, number>();
  private recordBalance(mallId: number, s: MallState): void {
    const newest = s.reports[s.reports.length - 1];
    if (!newest) return;
    let last = this.balanceLast.get(mallId);
    if (last === undefined) {
      last = this.repo.lastBalanceDay(mallId);
      this.balanceLast.set(mallId, last);
    }
    if (newest.day <= last || this.repo.isSandbox(mallId) || this.repo.isVirtualMall(mallId)) return; // 虛擬玩家不進平衡數據
    const members = this.repo.memberCount(mallId);
    for (const r of s.reports) {
      if (r.day > last) this.repo.addBalanceDay(balanceRow(mallId, r, s, members, r === newest, this.now()));
    }
    this.balanceLast.set(mallId, newest.day);
  }

  /** 依這座商場的時鐘，把狀態推進到「現在」 */
  private advanceNow(mallId: number, s: MallState, atMs: number): MallState {
    const server = this.serverFor(mallId);
    const target = tickAt(s.clock, atMs, server);
    const ctx = { nobodyPresent: this.nobodyPresentFor(mallId, s) };
    // 帶生效 tick 的信（聯名、搶客、貿易…）：推進到那個 tick 才套用，落後的商場不會把效果套在自己的過去。
    // 中途被重要事件停住、或這一輪的工作量到上限時，來不及到達的信留在信箱，下次再收。
    let cur = s;
    for (const m of this.repo.dueTimedMail(mallId, atMs, target)) {
      if (m.atTick > cur.tick) {
        if (isPaused(cur.clock)) break; // 暫停中（或被事件停住）：時間不走，信先放著
        cur = advanceTo(cur, m.atTick, ctx, server);
      }
      if (cur.tick < m.atTick) break;
      if (cur === s) cur = cloneState(s);
      tracked(cur, "往來與貿易（信件）", () => applyMail(cur, m));
      this.repo.markMailDelivered([m.id]);
    }
    return isPaused(cur.clock) ? cur : advanceTo(cur, target, ctx, server);
  }

  /**
   * 把商場推進到「現在」；有進展就存檔並廣播。
   * 處理兩種自動暫停：沒人在場時遇到重要事件（在 advanceTo 內攔下）、全員久未上線。
   */
  sync(mallId: number): MallState {
    const before = this.load(mallId);
    const nowMs = this.now();
    let s = before;
    // 團隊事件需要知道有幾位成員
    const size = Math.max(1, this.repo.members(mallId).length);
    if (s.meta.team.size !== size) s.meta.team.size = size;

    // 跨商場的信件：到期的先交給商場（賽季獎勵等），再往下推進
    const due = this.repo.dueMail(mallId, nowMs);
    if (due.length > 0) {
      s = cloneState(s);
      for (const m of due) tracked(s, "往來與貿易（信件）", () => applyMail(s, m));
      this.repo.markMailDelivered(due.map((m) => m.id));
    }

    // 集團本部讀過半商場的合計；過半商場讀本部事業的快照
    if (s.hq) s = this.refreshHq(s);
    else if (GROUP_HOLDING.enabled || s.groupVentures) s = this.refreshGroupVentures(mallId, s);
    // 集團共用會員：持股過半的集團有開時，寫入統一的回饋率與友店加成；不再過半就拿掉
    if (!s.hq && (GROUP_HOLDING.enabled || s.members?.link)) s = this.refreshGroupCard(mallId, s);

    // 自癒：暫停清單裡的事件／稽查預告已經不存在（被別的路徑處理掉了），就不該繼續卡著；
    // 否則「恢復」按鈕只清手動暫停，這座商場會永遠停住、也沒有任何東西可以處理
    if (s.clock.holds.events.length > 0) {
      const live = (u: string) => s.pending.some((p) => p.uid === u) || s.inspections.pending.some((n) => n.uid === u);
      if (s.clock.holds.events.some((u) => !live(u))) {
        s = s === before ? cloneState(s) : s;
        s.clock.holds.events = s.clock.holds.events.filter(live);
        if (!isPaused(s.clock)) reanchor(s.clock, s.tick, nowMs);
      }
    }
    // 久未上線：在「最後一次造訪 + N 天」那個精確時間點暫停
    const days = s.clock.idlePauseDays;
    if (days !== null && !isPaused(s.clock) && (this.connections.get(mallId) ?? 0) === 0) {
      const threshold = s.clock.lastVisitRealMs + days * 86_400_000;
      if (nowMs > threshold) {
        s = this.advanceNow(mallId, s, threshold);
        if (!isPaused(s.clock)) {
          s = cloneState(s);
          s.clock.holds.idle = true;
          reanchor(s.clock, s.tick, threshold);
        }
      }
    }
    // 樓層空地化（階段 C）：已對全服開放（大店）；載入時把旗標補給還沒有的商場
    if (!openPlanEnabled(s)) {
      s = s === before ? cloneState(s) : s;
      s.flags[OPEN_PLAN_FLAG] = true;
    }
    // 法人持股的市價淨值寫進狀態（併入股權估值與日終錨點；只有持股的商場才會動到）
    if (!this.repo.isSandbox(mallId)) {
      const probe = { ...s };
      if (this.markHoldings(mallId, probe)) {
        s = s === before ? cloneState(s) : s;
        s.holdMark = probe.holdMark;
      }
    }
    s = this.advanceNow(mallId, s, nowMs);
    if (this.serverFor(mallId)) {
      // 舊版有比伺服器同速更慢的檔位（悠閒、現實…）；現在最慢就是 1×（暫停才是慢慢玩的方式）。
      // 檔位也一律對齊到現有的幾檔；從現在起生效，不會讓時間跳動
      const snapped = Math.max(SLOWEST_SPEED, presetOfSpeed(s.clock.speed).mult);
      if (s.clock.speed > 0 && s.clock.speed !== snapped) {
        s = s === before ? cloneState(s) : s;
        s.clock.speed = snapped;
        if (!isPaused(s.clock)) reanchor(s.clock, s.tick, nowMs);
      }
      // 落後伺服器基準時間幾個 tick：畫面據此顯示「追趕中」。沒有其他變化時，變動夠大才寫入，避免暫停中的商場一直寫資料庫
      const lag = Math.max(0, this.repo.serverTick(nowMs) - s.tick);
      if (s.clock.lag === undefined || s !== before || Math.abs(lag - s.clock.lag) >= TICKS_PER_DAY / 2) {
        s = s === before ? cloneState(s) : s;
        s.clock.lag = lag;
      }
    }

    this.refreshDirectory(mallId, s, nowMs);
    if (s !== before) {
      this.cache.set(mallId, s);
      this.persist(mallId, s);
      this.announceAlerts(mallId, before, s);
      if (this.lastEmittedTick.get(mallId) !== s.tick) {
        this.lastEmittedTick.set(mallId, s.tick);
        this.emit(mallId, { type: "state", mallId, state: this.pub(mallId, s) });
      }
      this.broadcastPromos(mallId, s);
    }
    // 對外送活動時別座商場可能回寄信件給我們，回傳最新的那份
    return this.cache.get(mallId) ?? s;
  }

  /** 行銷活動開始了（立即、排程或 AI 副手辦的）：附近的商場會被吸走一些客人 */
  private broadcastPromos(mallId: number, s: MallState): void {
    if (s.promos.active.length === 0 || this.repo.isSandbox(mallId)) return;
    try {
      this.nearby.fromPlayer(mallId, this.repo.mallById(mallId)?.name ?? "對面的商場", s);
    } catch (e) {
      console.error("nearby event failed", e);
    }
  }

  /** 更新這座商場在公開名錄裡的資料（最多每分鐘一次）；只寫公開欄位 */
  private refreshDirectory(mallId: number, s: MallState, nowMs: number, force = false): void {
    if (!force && nowMs - (this.lastDirectory.get(mallId) ?? 0) < 60_000) return;
    const row = this.repo.mallById(mallId);
    if (!row) return;
    this.lastDirectory.set(mallId, nowMs);
    if (this.repo.isSandbox(mallId)) {
      this.repo.removeDirectory(mallId); // 測試商場獨立於世界之外：不進名錄、排行與賽季
      return;
    }
    const counts = new Map<string, number>();
    for (const sh of s.shops) counts.set(sh.category, (counts.get(sh.category) ?? 0) + 1);
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    const out = s.shops.filter((x) => x.mode === "direct" && x.tenant === null && CATEGORY_BY_ID[x.category] && categoryHasStock(CATEGORY_BY_ID[x.category]!) && x.stock < 1);
    const stockoutCats = [...new Set(out.map((x) => CATEGORY_BY_ID[x.category]!.name))].slice(0, 6);
    const revenue30 = s.reports.slice(-30).reduce((a, r) => a + r.revenue + r.rentIncome, 0);
    // 控股公司旗下的商場：集團名稱不在商場狀態裡，要查持股過半的集團
    const held = this.holding.controllingGroupOfMall(mallId);
    this.repo.upsertDirectory({
      mallId,
      name: row.name,
      level: s.level,
      stars: mallStars(s),
      score: Math.round(mallScore(s) * 10) / 10,
      localRep: Math.round(s.localRep * 10) / 10,
      touristHeat: Math.round(s.touristHeat * 10) / 10,
      revenue30: Math.round(revenue30),
      shops: s.shops.length,
      topCategory: top ? CATEGORY_BY_ID[top]?.name ?? "" : "",
      stockouts: out.length,
      stockoutCats,
      groupName: (held === null ? undefined : this.holding.db.group(held)?.name) ?? s.group?.name ?? "",
      createdAt: row.created_at,
      updatedAt: nowMs,
    });
  }

  /** 這段時間新發生的事 → 依每位玩家的通知設定推播（預設全關） */
  private announceAlerts(mallId: number, before: MallState, after: MallState): void {
    if (!this.notifier || this.repo.isSandbox(mallId)) return;
    const alerts = deriveAlerts(before, after);
    if (alerts.length > 0) this.notifier.notifyAlerts(mallId, this.tagAlerts(mallId, alerts));
  }

  /** 推播標題冠上商場名（【商場名】…），多商場玩家一眼分辨是哪一家 */
  private tagAlerts(mallId: number, alerts: NotifyAlert[]): NotifyAlert[] {
    const name = this.mallNameOf(mallId);
    return alerts.map((a) => ({ ...a, title: `【${name}】${a.title}` }));
  }

  /** 玩家開啟畫面：記下造訪；若是因為久未上線而暫停，現在恢復（不補算暫停期間） */
  private visit(mallId: number, s: MallState): MallState {
    const nowMs = this.now();
    s.clock.lastVisitRealMs = nowMs;
    if (s.clock.holds.idle) {
      s.clock.holds.idle = false;
      if (!isPaused(s.clock)) reanchor(s.clock, s.tick, nowMs);
      s.log.push({ tick: s.tick, kind: "info", text: "歡迎回來！時間從你離開的地方繼續。" });
      this.cache.set(mallId, s);
      this.persist(mallId, s);
      this.emit(mallId, { type: "state", mallId, state: this.pub(mallId, s) });
    }
    return s;
  }

  /** 某家金融機構現在的授信氣候：看它自己的股價與大盤（三檔金融股平均）相對近一個月均價的偏離。每分鐘最多重算一次 */
  private climateCache = new Map<string, { at: number; value: { level: Climate; note: string } }>();
  private climateOf(lender: keyof typeof LENDERS): { level: Climate; note: string } {
    const nowMs = this.now();
    const hit = this.climateCache.get(lender);
    if (hit && nowMs - hit.at < 60_000) return hit.value;
    let value: { level: Climate; note: string };
    try {
      const own = this.market.trend(LENDERS[lender].stock);
      const all = LENDER_ORDER.map((k) => this.market.trend(LENDERS[k].stock));
      value = creditClimate(own, all.reduce((a, b) => a + b, 0) / all.length);
    } catch {
      value = { level: "normal", note: "市場資料暫時取不到，授信照常" }; // 股市還沒啟動（測試或剛開站）：不擋借款
    }
    this.climateCache.set(lender, { at: nowMs, value });
    return value;
  }

  /** 融資與保險頁：各機構的授信氣候與每個產品的預審（不扣任何東西） */
  financeView(mallId: number, userId: number): FinanceView {
    const s = this.sync(mallId);
    const blocked = this.serverFor(mallId) ? financeBlocker(this.serverTick() - s.tick) : null;
    const input = underwriteInput(s);
    const climates = {} as FinanceView["climates"];
    for (const id of LENDER_ORDER) {
      const c = this.climateOf(id);
      climates[id] = { level: c.level, label: CLIMATES[c.level].label, note: c.note };
    }
    const quotes = PRODUCT_ORDER.map((p) => underwrite(input, p, climates[PRODUCTS[p].lender].level, s.finance));
    return { climates, quotes, canTake: blocked === null, blocked, isAuthority: this.authorityOf(mallId) === userId };
  }

  getState(mallId: number, touch: boolean): PublicMallState {
    let s = this.sync(mallId);
    if (touch) s = this.visit(mallId, s);
    return this.pub(mallId, s);
  }

  runCommand(mallId: number, user: { id: number; displayName: string }, cmd: Command, opts: { skipPerm?: boolean } = {}): CommandResult & { publicState?: PublicMallState } {
    let current = this.sync(mallId);
    if (current.hq && !HQ_COMMANDS.has(cmd.type)) return { ok: false, error: "集團本部只能操作事業與集團庫" };
    if (GROUP_HOLDING.enabled && !current.hq && (cmd.type === "foundGroup" || cmd.type === "foundVenture")) return { ok: false, error: "事業改由集團控股公司開辦（個人財務的「集團」分頁）" };
    current = this.visit(mallId, current);
    // 商場內授權：被授權的成員只能在自己的職能與額度內行動（沒被授權的維持現狀）
    // 職業運動：聯賽是全服共用的，先在副本上試做算出花費，指令（含權限）通過才提交
    let sportsDone: (() => void) | undefined;
    if (cmd.type === "ventureAct" && ["baseball", "soccer"].includes(baseKind(cmd.kind))) {
      const p = this.sports.prepare(mallId, current, cmd.kind, cmd.action, cmd.args ?? {});
      if (p.error) return { ok: false, error: p.error };
      cmd = { ...cmd, args: { ...cmd.args, _cost: p.cost ?? 0 } };
      sportsDone = p.commit;
    }
    const gate: PermGate = opts.skipPerm ? { kind: "pass" } : this.permGate(mallId, user, current, cmd);
    if (gate.kind === "deny") throw new ServiceError(403, gate.error);
    if (gate.kind === "queued") return { ok: false, error: gate.error };
    if ((cmd.type === "takeLoan" || cmd.type === "setBizInsurance") && !gate.finDecider) {
      // 借款與投保花公司的錢：只有管事的人；借款還要追上伺服器時間（避免用舊資訊套利）
      this.assertAuthority(mallId, user.id, cmd.type === "takeLoan" ? "向金融機構借款" : "投保營業中斷險");
    }
    if (cmd.type === "foundGroup" || cmd.type === "renameGroup" || cmd.type === "foundVenture") {
      // 設立集團、改名、開辦事業是「改變規模與方向」的決定：只有掌權者（持股過半的實際控制人，沒有就是創辦人）
      this.assertAuthority(mallId, user.id, cmd.type === "foundVenture" ? "開辦事業" : cmd.type === "foundGroup" ? "設立集團" : "替集團改名");
    }
    if (cmd.type === "takeLoan") {
      const blocked = this.serverFor(mallId) ? financeBlocker(this.serverTick() - current.tick) : null;
      if (blocked) return { ok: false, error: blocked };
      // 授信氣候由伺服器依該機構的股價走勢決定，前端送的 terms 一律覆蓋
      const product = PRODUCTS[cmd.product];
      cmd = { ...cmd, terms: { climate: product ? this.climateOf(product.lender).level : "normal" } };
    }
    if ((cmd.type === "tenderBid" || cmd.type === "tenderWithdraw") && this.serverFor(mallId) && this.serverTick() - current.tick > TENDER.maxLagTicks) {
      return { ok: false, error: "標案是全服一起競爭的：商場時間要追上伺服器（落後不到 1 個遊戲日）才能投標或撤標" }; // 落後的商場看不到別人的投標，開標會對不起來
    }
    // 本部買賣某座商場的地：那座商場要追得上伺服器時間（地租從現在起算）
    const land = current.hq && cmd.type === "ventureAct" && (cmd.action === "buyMallLand" || cmd.action === "sellMallLand") ? Number(cmd.args?.mallId) : null;
    if (land !== null && current.hq!.wholly?.some((w) => w.id === land)) this.assertCanInteract(land);
    if (cmd.type === "ventureAct" && String(cmd.kind).split("#")[0] === "keiba" && cmd.action === "site") {
      const bad = this.keiba.siteError(String(cmd.args?.pref ?? ""), String(cmd.args?.name ?? "").trim(), Number(cmd.args?.days));
      if (bad) return { ok: false, error: bad };
    }
    const result = applyCommand(current, cmd, { id: String(user.id), name: user.displayName });
    if (result.ok && cmd.type === "ventureAct") this.keibaCache = null;
    if (!result.ok) return result;
    const after = result.state;
    const rivalNotes = cmd.type === "tenderBid" || cmd.type === "tenderWithdraw" ? drainRivalNotes(after) : [];
    if (gate.kind === "pass" && gate.spend) {
      const viaGroup = this.repo.sharesOf(mallId, user.id) < 1 ? this.groupAccess(mallId, user.id) : null;
      if (viaGroup !== null) this.holding.db.addPermSpend(viaGroup, user.id, gate.spend.domain, gate.spend.day, gate.spend.cost);
      else this.repo.addPermSpend(mallId, user.id, gate.spend.domain, gate.spend.day, gate.spend.cost);
    }
    // 股權變現門檻的「活躍遊戲日」：用伺服器時間的遊戲日，同一天只算一次（狂點沒用）
    this.repo.recordActiveDay(mallId, user.id, dayOfTick(this.serverTick()));
    // 處理完重要事件、時鐘從暫停回到運轉：錨點移到現在，暫停期間不補算
    if (isPaused(current.clock) && !isPaused(after.clock)) reanchor(after.clock, after.tick, this.now());
    this.cache.set(mallId, after);
    this.persist(mallId, after);
    sportsDone?.();
    // 地的所有權記在商場上（本部的 wholly 只是快照）
    const site = land === null ? undefined : after.hq?.wholly?.find((w) => w.id === land)?.site;
    if (land !== null && site) {
      this.mutate(land, (m) => {
        if (!m.site || m.site.station !== site.station) throw new ServiceError(409, "商場剛搬過站，請重新整理再試");
        if (site.owned) m.site = { ...m.site, owned: true, landPrice: site.landPrice };
        else {
          delete m.site.owned;
          delete m.site.landPrice;
        }
      });
    }
    this.emit(mallId, { type: "state", mallId, state: this.pub(mallId, after) });
    // 開放保險業務：登記進保險公司名錄（被保人才選得到）
    if (cmd.type === "ventureAct" && cmd.kind.startsWith("finance") && cmd.action === "setIns") this.insurance.register(mallId);
    if (cmd.type === "ventureAct" && cmd.kind.startsWith("finance") && cmd.action === "setLend") this.lending.register(mallId);
    this.broadcastPromos(mallId, after);
    if (rivalNotes.length > 0) this.tenderRivals.publish(mallId, rivalNotes); // 通知其他玩家集團（D3 互搶）
    const text = describeCommand(current, cmd, user.displayName);
    if (text) this.logActivity(mallId, user.displayName, text);
    return { ...result, state: after, publicState: this.pub(mallId, after) };
  }

  /** 事業指令會花多少（只試算、不套用）；不能做的指令回 0，讓真正送出時回報原因 */
  previewCost(mallId: number, user: { id: number; displayName: string }, cmd: Command): number {
    if (cmd.type !== "ventureOps" && cmd.type !== "ventureAct" && cmd.type !== "ventureSpecial") return 0;
    const current = this.sync(mallId);
    if (cmd.type === "ventureAct" && ["baseball", "soccer"].includes(baseKind(cmd.kind))) return this.sports.prepare(mallId, current, cmd.kind, cmd.action, cmd.args ?? {}).cost ?? 0;
    const r = applyCommand(current, cmd, { id: String(user.id), name: user.displayName });
    if (!r.ok) return 0;
    const total = (x: MallState) => x.funds + groupCashOf(x);
    return Math.max(0, Math.round(total(current) - total(r.state)));
  }

  // ───────── 商場內授權（階段 3 的 0b） ─────────
  /** 這個成員能不能下這道指令。pass（附這筆要記的額度花費）、deny（403）、queued（超過額度，已送待核准） */
  private permGate(mallId: number, user: { id: number; displayName: string }, current: MallState, cmd: Command): PermGate {
    if (this.authorityOf(mallId) === user.id) return { kind: "pass" };
    // 沒有個人股份、靠集團身分管商場的人：看集團給的授權，沒有設定就只能看
    const viaGroup = this.repo.sharesOf(mallId, user.id) < 1 ? this.groupAccess(mallId, user.id) : null;
    // 本部沒有個人股份：沒被授權的股東一律只能看（groupPerm 的預設）
    const perm = viaGroup !== null ? this.groupPerm(viaGroup, user.id) : this.repo.memberPerm(mallId, user.id);
    if (!perm) return { kind: "pass" }; // 沒有被授權＝維持現狀
    const scope = cmd.type === "ventureAct" ? ((deepOf(baseKind(String(cmd.kind)))?.actions[String(cmd.action)]?.scope as CommandScope | undefined) ?? "ops") : scopeOf(cmd.type);
    if (scope === "free") return { kind: "pass" };
    if (scope === "authority") return { kind: "deny", error: `開店、關店、擴建、蓋設施這類改變規模與方向的決定，只有${CONTROLLER_TITLE}可以做` };
    const level = perm[scope];
    if (level === "view" || level === "none") return { kind: "deny", error: `你在「${PERM_DOMAIN_NAME[scope]}」只有檢視權限，請${CONTROLLER_TITLE}提升你的授權` };
    if (level === "decide") return { kind: "pass", finDecider: scope === "fin" };
    // 經辦：用試算的資金變化當成這筆的金額，超過額度（單筆或一天累計）就送待核准
    const r = applyCommand(current, cmd, { id: String(user.id), name: user.displayName });
    if (!r.ok) return { kind: "pass" }; // 這道指令本來就不能做，交給後面回報原本的錯誤
    // 金額＝商場現金＋集團庫＋各事業現金的減少量（集團內撥款是零和，另外以撥款金額計）
    const total = (x: MallState) => x.funds + groupCashOf(x);
    const cost = cmd.type === "groupTransfer" ? Math.max(0, Math.round(cmd.amount)) : Math.max(0, Math.round(total(current) - total(r.state)));
    const day = dayOfTick(this.serverTick());
    const limit = effectiveLimit(scope === "ops" ? perm.opsLimit : perm.finLimit, current.funds);
    const spent = perm.spentDay === day ? (scope === "ops" ? perm.opsSpent : perm.finSpent) : 0;
    const yen = (n: number) => `¥${n.toLocaleString("en-US")}`;
    if (cost > limit || spent + cost > limit * DAILY_LIMIT_MULT) {
      const label = describeCommand(current, cmd, user.displayName)?.replace(`${user.displayName} `, "") ?? cmd.type;
      this.repo.addApproval({ mallId, userId: user.id, domain: scope, label, cmdJson: JSON.stringify(cmd), cost, now: this.now() });
      this.logActivity(mallId, user.displayName, `申請「${label}」（約 ${yen(cost)}，超過核決額度，等${CONTROLLER_TITLE}核准）`);
      const boss = this.authorityOf(mallId);
      if (boss !== null) this.notifyUser(mallId, boss, "有申請等你核准", `${user.displayName}：${label}（約 ${yen(cost)}）`);
      return { kind: "queued", error: `金額約 ${yen(cost)}，超過你的${PERM_DOMAIN_NAME[scope]}核決額度（單筆 ${yen(limit)}、一天 ${yen(limit * DAILY_LIMIT_MULT)}），已送${CONTROLLER_TITLE}核准` };
    }
    return { kind: "pass", spend: cost > 0 ? { domain: scope, cost, day } : undefined };
  }

  /** 推播給一個人（他要在通知設定開「核決申請」） */
  private notifyUser(mallId: number, userId: number, title: string, body: string): void {
    if (this.repo.isSandbox(mallId)) return;
    this.notifier?.notifyAlerts(mallId, this.tagAlerts(mallId, [{ cat: "approval", title, body, userId }]));
  }

  /** 我被限制時的授權等級（掌權者與沒被授權的人回 undefined＝畫面照常） */
  permLevels(mallId: number, userId: number): { ops: PermLevel; fin: PermLevel } | undefined {
    if (this.authorityOf(mallId) === userId) return undefined;
    const viaGroup = this.repo.sharesOf(mallId, userId) < 1 ? this.groupAccess(mallId, userId) : null;
    const p = viaGroup !== null ? this.groupPerm(viaGroup, userId) : this.repo.memberPerm(mallId, userId);
    return p ? { ops: p.ops, fin: p.fin } : undefined;
  }

  /** 這個人能不能靠集團身分管這座商場：回傳集團 id（集團在商場過半、他是集團股東） */
  groupAccess(mallId: number, userId: number): number | null {
    const gid = this.repo.groupOfHq(mallId) ?? this.holding.controllingGroupOfMall(mallId);
    return gid !== null && this.holding.db.holder(gid, userId) ? gid : null;
  }

  private groupPerm(groupId: number, userId: number): { ops: PermLevel; fin: PermLevel; opsLimit: number; finLimit: number; spentDay: number; opsSpent: number; finSpent: number } {
    const p = this.holding.db.perms(groupId).find((x) => x.user_id === userId);
    return p
      ? { ops: p.ops, fin: p.fin, opsLimit: p.ops_limit, finLimit: p.fin_limit, spentDay: p.spent_day, opsSpent: p.ops_spent, finSpent: p.fin_spent }
      : { ops: "view", fin: "view", opsLimit: 0, finLimit: 0, spentDay: 0, opsSpent: 0, finSpent: 0 };
  }

  /** 股東會的表決權：個人持股＋自己掌權的集團持股 */
  votingShares(mallId: number, userId: number): number {
    const own = this.repo.sharesOf(mallId, userId);
    if (!GROUP_HOLDING.enabled) return own;
    return own + this.holding.db.groupsOfMall(mallId).reduce((a, g) => a + (this.holding.controllerOf(g.group_id) === userId ? g.shares : 0), 0);
  }

  /** 掌權者替一位成員設定授權；perm 為 null＝取消授權（回到維持現狀） */
  setMemberPerm(mallId: number, actorId: number, targetId: number, perm: { ops: PermLevel; fin: PermLevel; opsLimit?: number; finLimit?: number } | null): PermsView {
    this.assertAuthority(mallId, actorId, "設定成員的授權");
    if (targetId === actorId) throw new ServiceError(400, `${CONTROLLER_TITLE}本來就有全部權限，不需要授權自己`);
    if (!this.repo.member(mallId, targetId)) throw new ServiceError(404, "找不到這位成員");
    if (perm !== null && this.repo.sharesOf(mallId, targetId) < 1) throw new ServiceError(409, "對方沒有這座商場的股份，不能授權（至少要 1 股）");
    const all = this.repo.members(mallId);
    const name = all.find((m) => m.userId === targetId)?.displayName ?? "成員";
    const actor = all.find((m) => m.userId === actorId)?.displayName ?? CONTROLLER_TITLE;
    if (perm === null) {
      this.repo.clearMemberPerm(mallId, targetId, this.now());
      this.logActivity(mallId, actor, `取消了 ${name} 的授權（回到一般成員）`);
    } else {
      if (!isPermLevel(perm.ops) || !isPermLevel(perm.fin)) throw new ServiceError(400, "權限等級無效");
      const lim = (v: number | undefined, d: number) => {
        if (v === undefined) return d;
        if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > LIMIT_MAX) throw new ServiceError(400, "額度無效");
        return Math.round(v);
      };
      this.repo.setMemberPerm(mallId, { userId: targetId, ops: perm.ops, fin: perm.fin, opsLimit: lim(perm.opsLimit, DEFAULT_LIMIT.ops), finLimit: lim(perm.finLimit, DEFAULT_LIMIT.fin) }, this.now());
      this.logActivity(mallId, actor, `把 ${name} 的授權設為：營運「${PERM_LEVEL_NAME[perm.ops]}」、財務「${PERM_LEVEL_NAME[perm.fin]}」`);
    }
    return this.permsView(mallId, actorId);
  }

  permsView(mallId: number, userId: number): PermsView {
    this.repo.expireApprovals(mallId, this.now() - APPROVAL_TTL_MS);
    const isAuthority = this.authorityOf(mallId) === userId;
    const members = this.repo.members(mallId);
    const perms = new Map(this.repo.memberPerms(mallId).map((p) => [p.userId, p]));
    const names = new Map(members.map((m) => [m.userId, m.displayName]));
    const rows = this.repo.approvals(mallId, 30, isAuthority ? undefined : userId);
    return {
      isAuthority,
      mine: perms.get(userId) ?? null,
      members: isAuthority ? members.filter((m) => m.userId !== userId && this.repo.sharesOf(mallId, m.userId) > 0).map((m) => ({ userId: m.userId, displayName: m.displayName, perm: perms.get(m.userId) ?? null })) : [],
      approvals: rows.map((r) => ({ id: r.id, userId: r.user_id, userName: names.get(r.user_id) ?? "（已離開）", domain: r.domain, label: r.label, cost: r.cost, createdAt: r.created_at, status: r.status as ApprovalView["status"], ...(r.note ? { note: r.note } : {}) })),
    };
  }

  /** 掌權者核准或駁回待核准的指令；核准就用申請人的身分執行（照常檢查，不再受額度限制） */
  decideApproval(mallId: number, actorId: number, approvalId: number, approve: boolean): PermsView {
    this.assertAuthority(mallId, actorId, "核准或駁回申請");
    const row = this.repo.approval(approvalId);
    if (!row || row.mall_id !== mallId) throw new ServiceError(404, "找不到這份申請");
    if (row.status !== "pending") throw new ServiceError(400, "這份申請已經處理過了");
    const now = this.now();
    if (!approve) {
      this.repo.decideApproval(approvalId, "rejected", actorId, now);
      this.notifyUser(mallId, row.user_id, "申請被駁回", row.label);
      return this.permsView(mallId, actorId);
    }
    if (row.created_at < now - APPROVAL_TTL_MS) {
      this.repo.decideApproval(approvalId, "expired", actorId, now, "逾期沒人處理");
      throw new ServiceError(400, "這份申請已經逾期");
    }
    const requester = this.repo.members(mallId).find((m) => m.userId === row.user_id);
    if (!requester) {
      this.repo.decideApproval(approvalId, "expired", actorId, now, "申請人已離開");
      throw new ServiceError(400, "申請人已經不在這座商場了");
    }
    const r = this.runCommand(mallId, { id: row.user_id, displayName: requester.displayName }, JSON.parse(row.cmd_json) as Command, { skipPerm: true });
    if (!r.ok) {
      this.repo.decideApproval(approvalId, "failed", actorId, now, r.error);
      throw new ServiceError(422, `核准了，但現在做不到：${r.error}`);
    }
    this.repo.decideApproval(approvalId, "approved", actorId, now);
    this.notifyUser(mallId, row.user_id, "申請已核准並執行", row.label);
    return this.permsView(mallId, actorId);
  }

  /** 調整時間流速、暫停、遇事暫停、久未上線暫停（任何成員都可以） */
  setClock(mallId: number, user: { id: number; displayName: string }, patch: ClockPatch): PublicMallState {
    let s = this.sync(mallId);
    if (s.hq) throw new ServiceError(409, "集團本部固定跟著伺服器時間走");
    s = this.visit(mallId, s);
    const nowMs = this.now();
    const next = cloneState(s);
    const notes: string[] = [];

    if (patch.speed !== undefined) {
      const preset = speedPreset(patch.speed);
      if (!preset) throw new ServiceError(400, "流速檔位無效");
      next.clock.speed = preset.mult;
      next.clock.holds.manual = false; // 選了速度就是要讓時間走
      notes.push(`把追趕速度調成「${preset.name}」（落後伺服器時間時用；已追上就和伺服器同速，真實 ${REAL_HOURS_PER_GAME_DAY} 小時＝1 遊戲日）`);
    }
    if (patch.paused !== undefined) {
      next.clock.holds.manual = patch.paused;
      notes.push(patch.paused ? "暫停了時間" : "恢復了時間");
    }
    if (patch.pauseOnEvents !== undefined) {
      next.clock.pauseOnEvents = patch.pauseOnEvents;
      notes.push(patch.pauseOnEvents ? "開啟了「遇到重要事件自動暫停」" : "關閉了「遇到重要事件自動暫停」");
    }
    if (patch.idlePauseDays !== undefined) {
      const d = patch.idlePauseDays;
      if (d !== null && (!Number.isInteger(d) || d < 1 || d > 14)) throw new ServiceError(400, "天數需在 1–14 之間");
      next.clock.idlePauseDays = d;
      notes.push(d === null ? "關閉了「久未上線自動暫停」" : `設定「全員 ${d} 天沒上線就自動暫停」`);
    }
    if (notes.length === 0) throw new ServiceError(400, "沒有要變更的設定");

    next.clock.holds.idle = false;
    reanchor(next.clock, next.tick, nowMs);
    this.cache.set(mallId, next);
    this.persist(mallId, next);
    this.emit(mallId, { type: "state", mallId, state: this.pub(mallId, next) });
    this.logActivity(mallId, user.displayName, `${user.displayName} ${notes.join("、")}`);
    return this.pub(mallId, next);
  }

  /** 團隊動態：跨商場行動（聯名等）留下紀錄 */
  // ── 管理用（Overseer）：直接改商場與成員。每一個都由呼叫端負責寫稽核紀錄。
  adminRenameMall(mallId: number, name: string): void {
    if (!this.repo.mallById(mallId)) throw new ServiceError(404, "找不到這座商場");
    this.repo.renameMall(mallId, name);
    this.lastDirectory.delete(mallId);
    this.refreshDirectory(mallId, this.load(mallId), this.now(), true);
    this.announceMembers(mallId);
  }

  adminSetFunds(mallId: number, funds: number): void {
    if (!Number.isFinite(funds) || Math.abs(funds) > 1e12) throw new ServiceError(400, "金額不正確");
    this.mutate(mallId, (s) => {
      s.funds = Math.round(funds);
    });
  }

  adminSetLevel(mallId: number, level: number): void {
    if (!Number.isInteger(level) || level < 1 || level > LEVELS.length) throw new ServiceError(400, `等級要在 1–${LEVELS.length} 之間`);
    this.mutate(mallId, (s) => {
      s.level = level;
      const need = LEVELS.find((l) => l.level === level)!;
      if (s.totalRevenue < need.minRevenue) s.totalRevenue = need.minRevenue; // 不然下一次結算會覺得等級「不對」
    });
  }

  adminAddMember(mallId: number, userId: number, role: RoleId = "ops"): void {
    if (!this.repo.mallById(mallId)) throw new ServiceError(404, "找不到這座商場");
    const u = this.repo.userById(userId);
    if (!u) throw new ServiceError(404, "找不到這位使用者");
    if (u.role === "overseer") throw new ServiceError(400, "Overseer 不加入商場；要看請用旁觀");
    if (this.repo.member(mallId, userId)) throw new ServiceError(409, "他已經在這座商場裡了");
    this.repo.addMember(mallId, userId, ROLE_IDS.includes(role) ? role : "ops", this.repo.memberCount(mallId) === 0, this.now());
    if (this.repo.holdingsOfMall(mallId).length === 0) this.repo.setAllShares(mallId, userId, INITIAL_SHARES); // 沒有任何股東的商場，第一位成員拿全部
    this.afterMemberAdded(mallId);
    this.announceMembers(mallId);
  }

  /** 移出成員；如果他是代表，自動交給最早加入的其他成員；最後一人不能移出（要解散請用解散商場） */
  adminRemoveMember(mallId: number, userId: number): void {
    const m = this.repo.member(mallId, userId);
    if (!m) throw new ServiceError(404, "他不在這座商場裡");
    const rest = this.repo.members(mallId).filter((x) => x.userId !== userId);
    if (rest.length === 0) throw new ServiceError(409, "這是最後一位成員，要移除請改用「解散商場」");
    this.repo.removeMember(mallId, userId, this.now());
    this.passRepresentative(mallId);
    this.announceMembers(mallId);
  }

  adminSetOwner(mallId: number, userId: number): void {
    if (!this.repo.member(mallId, userId)) throw new ServiceError(404, "他不在這座商場裡");
    for (const m of this.repo.members(mallId)) this.repo.setOwner(mallId, m.userId, m.userId === userId);
    this.announceMembers(mallId);
  }

  /** 管理用：替一批商場寄一封信（天氣、事件…）並立刻交給商場；回傳實際寄出的商場數。"all" 不含測試商場 */
  adminBroadcast(malls: "all" | number[], kind: string, payload: Record<string, unknown>): number {
    const ids = malls === "all" ? this.repo.allMalls().filter((m) => !m.sandbox).map((m) => m.id) : malls.filter((id) => this.repo.mallById(id));
    const t = this.now();
    for (const id of ids) {
      this.repo.addMail(id, kind, payload, t, t);
      this.sync(id);
    }
    return ids.length;
  }

  /** 寄一則通知給商場（出現在待辦與日誌裡） */
  adminNotice(mallId: number, text: string): void {
    if (!this.repo.mallById(mallId)) throw new ServiceError(404, "找不到這座商場");
    const t = this.now();
    this.repo.addMail(mallId, "notice", { text }, t, t);
    this.sync(mallId);
  }

  /** 世界功能（聯名、貿易、搶客）：測試商場不參與 */
  assertInWorld(mallId: number): void {
    if (this.repo.groupOfHq(mallId) !== null) return; // 集團本部代表集團做標案、合資、出售、保險與放款
    if (this.repo.isSandbox(mallId)) throw new ServiceError(403, "測試商場獨立於世界之外，不能聯名、貿易或搶客");
  }

  /** 業界公會：加入／退出（同意公開集團名與事業近 7 日平均日利潤） */
  setGuild(mallId: number, on: boolean): void {
    this.assertInWorld(mallId);
    if (!this.sync(mallId).group) throw new ServiceError(400, "要先開設集團");
    this.mutate(mallId, (s) => {
      if (!s.group) return;
      if (on) s.group.guild = true;
      else delete s.group.guild;
    });
  }

  /** 業界公會排行：只讀已存的狀態（不替每座商場補時鐘），只列自願加入的集團 */
  guildBoard(mallId: number, kind: string): GuildBoard {
    const mine = this.sync(mallId);
    const rows: { group: string; venture: string; avgProfit: number; mine?: boolean }[] = [];
    let members = 0;
    for (const m of this.repo.allMalls()) {
      if (m.sandbox && this.repo.groupOfHq(m.id) === null) continue;
      const s = m.id === mallId ? mine : this.load(m.id);
      if (!s.group?.guild) continue;
      const sc = guildScore(s.group, s.ventures as Record<string, GState> | undefined, kind);
      if (!sc) continue;
      members++;
      rows.push({ group: s.group.name, venture: sc.venture, avgProfit: sc.avgProfit, ...(m.id === mallId ? { mine: true } : {}) });
    }
    return { kind, members, entries: rankGuild(rows), joined: !!mine.group?.guild };
  }

  logWorld(mallId: number, actor: string, text: string): void {
    this.logActivity(mallId, actor, `${actor} ${text}`);
  }

  private logActivity(mallId: number, actor: string, text: string): void {
    if (!this.repo.mallById(mallId)) return; // 撤店後就沒有地方記了
    const entry = this.repo.addActivity(mallId, this.now(), actor, text);
    this.emit(mallId, { type: "activity", mallId, entry });
  }

  /** Overseer 的測試商場專用：事業實驗室（開集團與四個事業並模擬 N 天，見 sim/ventureLab.ts） */
  runVentureLab(mallId: number, days: number): { notes: string[]; state: PublicMallState } {
    if (!this.repo.isSandbox(mallId)) throw new ServiceError(403, "只有測試商場可以用事業實驗室");
    const r = ventureLab(cloneState(this.sync(mallId)), days);
    this.cache.set(mallId, r.state);
    this.persist(mallId, r.state);
    const state = this.pub(mallId, r.state);
    this.emit(mallId, { type: "state", mallId, state });
    return { notes: r.notes, state };
  }

  /** 開發用：設定功能／區域旗標（需 ADMIN_TOKEN） */
  setFlag(mallId: number, flag: string, value: boolean): PublicMallState {
    const s = cloneState(this.sync(mallId));
    s.flags[flag] = value;
    this.cache.set(mallId, s);
    this.persist(mallId, s);
    this.emit(mallId, { type: "state", mallId, state: this.pub(mallId, s) });
    return this.pub(mallId, s);
  }

  /** 股市排程：處理預約單與配息，並在每個遊戲日 16:00（JST）之後為每位玩家記一筆資產快照（資產走勢用） */
  tickMarket(): void {
    this.market.tick();
    const g = gstepAt(this.now(), this.serverClock);
    const day = dayOfGstep(g);
    if (stepOfDayOf(g) < (STEPS_PER_DAY * 2) / 3 || this.lastSnapshotDay === day) return; // 16:00
    for (const id of this.repo.playerIds()) {
      if (this.repo.hasWealthSnapshot(id, day)) continue;
      try {
        const w = this.wealth(id);
        this.repo.saveWealthSnapshot(id, day, { cash: w.cash, stakes: Math.max(0, w.stakes.reduce((a, s) => a + s.value, 0) - w.corporate), stocks: w.portfolio, corporate: w.corporate, total: w.totalValue });
      } catch (e) {
        console.error(`wealth snapshot failed for user ${id}`, e);
      }
    }
    this.lastSnapshotDay = day;
  }

  /** 排程呼叫：把所有商場推進到現在（離線期間也會賺錢的關鍵） */
  tickAll(): void {
    try {
      this.siteTick();
    } catch (e) {
      console.error("site tick failed", e);
    }
    const ids = this.repo.allMallIds();
    const run = () => {
      for (const id of ids) {
        try {
          this.sync(id);
        } catch (e) {
          console.error(`tick failed for mall ${id}`, e);
        }
      }
    };
    run();
    try {
      this.syncAffiliates(ids);
    } catch (e) {
      console.error("affiliate sync failed", e);
    }
    try {
      // 賽季結算要用剛更新過的名錄；有發出獎勵就立刻讓各商場收下
      if (this.world.settleSeasons().length > 0) run();
      this.alliances.tick();
      this.jv.tick();
      this.insurance.tick();
      this.lending.tick();
      this.sales.tick();
      this.deals.tick();
      this.brandEntries.tick();
      this.media.tick();
      this.talentMarket.tick();
      this.sports.tick();
      this.press.step();
      this.ipo.tick();
      this.holding.tick();
      this.settleGroupCards();
      this.book.tick();
      this.resolutions.tick();
      this.remindDormant();
      this.reit.tick();
      this.bankruptcy.tick();
      this.exit.chargeRent();
      this.tob.tick();
      this.npcActor.tick();
      this.compete.tickIncidents();
      this.compete.tickMoles();
      this.community.tick();
      this.levy.step();
      this.virtual.tick();
      this.gov.tick();
      this.drainKeibaBirths();
      this.keiba.tick();
    } catch (e) {
      console.error("world tick failed", e);
    }
  }
}
