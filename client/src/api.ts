import type { ExitView, ListingView } from "@coidle/shared";
import type {
  EscrowEntry,
  MediaView,
  BrandEntryView,
  BrandTarget,
  EntryOption,
  EntryTerms,
  ActivityEntry,
  ResolutionKind,
  ResolutionsView,
  InsurerView,
  LendRec,
  LenderView,
  JvView,
  PolicyView,
  RailLineView,
  SaleView,
  GroupDealView,
  GuildBoard,
  IpoOfferView,
  ReitView,
  BookView,
  BookSide,
  TobView,
  EventDef,
  RegularDef,
  DirectoryEntry,
  SeasonResult,
  Command,
  MeResponse,
  MemberInfo,
  HoldingsView,
  PermLevel,
  PermsView,
  WealthView,
  ShareOfferView,
  CapitalRequestView,
  LedgerEntry,
  CorporateView,
  FinanceView,
  BankruptcyView,
  MarketHistory,
  MarketNewsItem,
  MarketOrderView,
  MarketRange,
  MarketStatus,
  MarketView,
  StockSummaryView,
  WealthPoint,
  PersonalEquityView,
  PortfolioView,
  TradeResult,
  PublicMallState,
  RoleId,
  SpeedId, MoleReport, SocialPostView, SmearTopic, OwnBrand } from "@coidle/shared";

export interface SiteStation {
  id: string;
  name: string;
  pref: string;
  prefName: string;
  type: string;
  typeName: string;
  tier: string;
  tierName: string;
  metro: string;
  metroName: string;
  zone?: string;
  zoneName: string;
  coastal: boolean;
  capacity: number;
  used: number;
  traffic: number;
  /** 要自建軌道的站 */
  build?: "rail" | "lrt";
  built?: { mode: "rail" | "lrt"; ready: boolean; daysLeft: number; developed: boolean; builder: number } | null;
}
export interface SiteInfo {
  station: string;
  name: string;
  prefName: string;
  tierName: string;
  typeName: string;
  zoneName: string;
  sandbox: boolean;
  owned: boolean;
  /** 自有地：買下的價款；沒買＝現在的買價 */
  landPrice: number;
  monthlyRent: number;
  crowd: number;
  moves: number;
  freeMove: boolean;
  moveCost: number;
  cooldownLeft: number;
  closedDays: number;
}
export interface SiteList {
  launchMs: number;
  deadlineMs: number;
  required: boolean;
  stations: SiteStation[];
}

export interface ClockPatch {
  speed?: SpeedId;
  paused?: boolean;
  pauseOnEvents?: boolean;
  idlePauseDays?: number | null;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** 旁觀模式（Overseer 看別人的商場）：只能讀，任何會改動商場的請求在送出前就擋掉 */
let readOnly = false;
export function setReadOnly(v: boolean): void {
  readOnly = v;
}

export interface BrandEntryList {
  enabled: boolean;
  entries: BrandEntryView[];
  targets: BrandTarget[];
  options: EntryOption[];
}

export interface SocialAccount {
  key: string;
  /** 能用的帳號：目前的商場，加上管得到的集團與事業 */
  accounts?: { key: string; name: string; kind: "mall" | "group" | "venture" | "person" }[];
  /** 正在看個人帳號時：取名了沒、公開身分、下次能改名的時間 */
  person?: { named: boolean; owns?: string; renameAt: number };
  name: string;
  handle: string;
  bio: string;
  nextPostAt: number;
  posts: SocialPostView[];
}
export interface SocialProfile {
  key: string;
  name: string;
  owns?: string;
  handle: string;
  bio: string;
  following: boolean;
  posts: SocialPostView[];
  /** 還有更舊的貼文 */
  next?: { ts: number; id: number };
}

export async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  if (readOnly && method !== "GET" && url.startsWith("/api/malls/")) throw new ApiError(0, "旁觀中，這裡只能看、不能操作");
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "same-origin",
    });
  } catch {
    throw new ApiError(0, "連不到伺服器，請檢查網路");
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ApiError(res.status, data?.error ?? "發生錯誤");
  return data as T;
}

/** 町聲的頭像 [圖片編號, 第幾格] 與橫幅 */
export interface SocialFaces {
  faces: Record<string, { a?: [number, number]; b?: number }>;
  pending: ("a" | "b")[];
  rejected: ("a" | "b")[];
  reasons?: { a?: string; b?: string };
}

export interface WorldView {
  now: number;
  season: { index: number; start: number; end: number };
  entries: DirectoryEntry[];
  history: SeasonResult[];
  shields: Record<string, number>;
  events?: Record<string, { kind: string; until: number }>;
}

export interface AllianceView {
  id: number;
  status: "pending" | "active";
  direction: "in" | "out" | "both";
  partnerKey: string;
  partnerName: string;
  partnerKind: "player" | "npc";
  until: number;
  jointReadyAt: number;
}

export interface MallInfo {
  id: number;
  name: string;
  inviteCode?: string;
  members: MemberInfo[];
  /** 自己在這座商場的股數；0＝不能經營（旁觀者、舊伺服器沒有這個欄位） */
  myShares?: number;
  /** 靠集團身分管這座商場／集團本部（個人沒有股份也能經營） */
  viaGroup?: boolean;
  /** 掌權者替我設定的授權等級；沒有＝沒被限制 */
  myPerm?: { ops: PermLevel; fin: PermLevel };
}

export const api = {
  socialFeed: (id: number, tab: string, tag?: string, before?: { ts: number; id: number }) => request<{ posts: SocialPostView[]; next?: { ts: number; id: number }; trends: { tag: string; count: number }[] }>("GET", `/api/malls/${id}/social/feed?tab=${tab}${tag ? `&tag=${encodeURIComponent(tag)}` : ""}${before ? `&ts=${before.ts}&id=${before.id}` : ""}`),
  socialThread: (id: number, post: number) => request<{ post: SocialPostView; replies: SocialPostView[] }>("GET", `/api/malls/${id}/social/posts/${post}`),
  socialNotices: (id: number) => request<{ posts: SocialPostView[]; traceBusy?: string }>("GET", `/api/malls/${id}/social/notices`),
  socialAccount: (id: number, as?: string) => request<SocialAccount>("GET", `/api/malls/${id}/social/account${as ? `?as=${encodeURIComponent(as)}` : ""}`),
  socialProfile: (id: number, key: string, before?: { ts: number; id: number }, tab: string = "posts") => request<SocialProfile>("GET", `/api/malls/${id}/social/profile?key=${encodeURIComponent(key)}&tab=${tab}${before ? `&ts=${before.ts}&id=${before.id}` : ""}`),
  socialBubbles: (id: number) => request<{ bubbles: { text: string; bad: boolean }[] }>("GET", `/api/malls/${id}/social/bubbles`),
  socialPost: (id: number, input: { text: string; type?: string; replyTo?: number; quoteOf?: number; as?: string }) => request<{ id: number }>("POST", `/api/malls/${id}/social/posts`, input),
  socialReact: (id: number, post: number, kind: "like" | "repost", on: boolean) => request<{ ok: boolean }>("POST", `/api/malls/${id}/social/posts/${post}/react`, { kind, on }),
  socialFaces: (id: number, as?: string) => request<SocialFaces>("GET", `/api/malls/${id}/social/faces${as ? `?as=${encodeURIComponent(as)}` : ""}`),
  socialArt: (id: number, slot: "a" | "b", data: string | null, as?: string) => request<{ ok: boolean }>("POST", `/api/malls/${id}/social/art`, { slot, data, ...(as ? { as } : {}) }),
  socialName: (id: number, name: string, handle: string) => request<{ ok: boolean }>("POST", `/api/malls/${id}/social/me`, { name, handle }),
  socialBio: (id: number, bio: string, as?: string) => request<{ ok: boolean }>("POST", `/api/malls/${id}/social/bio`, { bio, as }),
  socialFollow: (id: number, key: string, on: boolean) => request<{ ok: boolean }>("POST", `/api/malls/${id}/social/follow`, { key, on }),
  me: () => request<MeResponse>("GET", "/api/me"),
  register: (username: string, password: string, displayName: string, signupSecret?: string) =>
    request<{ ok: true }>("POST", "/api/auth/register", { username, password, displayName, signupSecret }),
  login: (username: string, password: string) => request<{ ok: true }>("POST", "/api/auth/login", { username, password }),
  overseerLogin: (key: string) => request<{ ok: true }>("POST", "/api/auth/overseer", { key }),
  logout: () => request<{ ok: true }>("POST", "/api/auth/logout", {}),
  createMall: (name: string, station?: string) => request<{ id: number; inviteCode: string }>("POST", "/api/malls", { name, station }),
  siteInfo: (id: number) => request<{ site: SiteInfo | null }>("GET", `/api/malls/${id}/site`),
  sites: () => request<SiteList>("GET", "/api/sites"),
  stationBuild: (id: number, input: { station: string; action: "build" | "develop"; mode: "rail" | "lrt" }) => request<SiteList>("POST", `/api/malls/${id}/stations`, input),
  exitInfo: (id: number) => request<ExitView>("GET", `/api/malls/${id}/exit`),
  exitAct: (id: number, body: { action: string; keepStaff?: boolean; price?: number; keepLand?: boolean; offerId?: number }) => request<{ closed: boolean }>("POST", `/api/malls/${id}/exit`, body),
  listings: () => request<{ listings: ListingView[]; groups: { id: number; name: string; treasury: number }[] }>("GET", "/api/listings"),
  offerListing: (mallId: number, price: number, groupId?: number) => request<{ ok: boolean }>("POST", `/api/listings/${mallId}/offer`, { price, groupId }),
  chooseSite: (id: number, station: string) => request<SiteList>("POST", `/api/malls/${id}/site`, { station }),
  joinMall: (code: string, role?: RoleId, invest?: boolean) => request<{ id: number }>("POST", "/api/malls/join", { code, role, invest }),
  world: () => request<WorldView>("GET", "/api/world"),
  alliances: (id: number) => request<{ alliances: AllianceView[]; related?: string[] }>("GET", `/api/malls/${id}/world/alliances`),
  relations: (id: number) =>
    request<{ relations: { key: string; name: string; value: number; label: string; jointVenture: boolean }[]; scale: number; grouped: boolean }>("GET", `/api/malls/${id}/world/relations`),
  railLines: (id: number) => request<{ lines: RailLineView[] }>("GET", `/api/malls/${id}/world/rail-lines`),
  railClaim: (id: number, vkey: string, line: string) => request<{ lines: RailLineView[] }>("POST", `/api/malls/${id}/world/rail-lines`, { vkey, line }),
  insurers: (id: number) => request<{ insurers: InsurerView[]; mine: PolicyView[] }>("GET", `/api/malls/${id}/world/insurers`),
  chooseInsurer: (id: number, level: number, insurer: number | null) => request<{ insurers: InsurerView[] }>("POST", `/api/malls/${id}/world/insurance`, { level, insurer }),
  lenders: (id: number) => request<{ lenders: LenderView[]; mine: LendRec[] }>("GET", `/api/malls/${id}/world/lenders`),
  borrowFromPlayer: (id: number, lender: number, amount: number) => request<{ lenders: LenderView[] }>("POST", `/api/malls/${id}/world/loans`, { lender, amount }),
  repayToPlayer: (id: number, loanId: string) => request<{ lenders: LenderView[] }>("POST", `/api/malls/${id}/world/loans/repay`, { loanId }),
  jvDeals: (id: number) => request<{ deals: JvView[] }>("GET", `/api/malls/${id}/world/jv`),
  jvPropose: (id: number, target: string, kind: string, sharePct: number, total: number) => request<{ deals: JvView[] }>("POST", `/api/malls/${id}/world/jv`, { target, kind, sharePct, total }),
  jvRespond: (id: number, jid: number, accept: boolean) => request<{ deals: JvView[] }>("POST", `/api/malls/${id}/world/jv/${jid}/respond`, { accept }),
  jvCancel: (id: number, jid: number) => request<{ deals: JvView[] }>("POST", `/api/malls/${id}/world/jv/${jid}/cancel`, {}),
  jvEnd: (id: number, jid: number) => request<{ deals: JvView[] }>("POST", `/api/malls/${id}/world/jv/${jid}/end`, {}),
  jvAgree: (id: number, jid: number) => request<{ deals: JvView[] }>("POST", `/api/malls/${id}/world/jv/${jid}/agree`, {}),
  sales: (id: number) =>
    request<{ deals: SaleView[]; sellable: { vkey: string; name: string; value: number; min: number; max: number; blocker: string | null }[] }>("GET", `/api/malls/${id}/world/sales`),
  salePropose: (id: number, target: string, vkey: string, price: number) => request<{ deals: SaleView[] }>("POST", `/api/malls/${id}/world/sales`, { target, vkey, price }),
  saleRespond: (id: number, sid: number, accept: boolean) => request<{ deals: SaleView[] }>("POST", `/api/malls/${id}/world/sales/${sid}/respond`, { accept }),
  saleCancel: (id: number, sid: number) => request<{ deals: SaleView[] }>("POST", `/api/malls/${id}/world/sales/${sid}/cancel`, {}),
  media: (id: number) => request<MediaView>("GET", `/api/malls/${id}/media`),
  mediaOffer: (id: number, vkey: string, work: number, kind: string, target: number) => request<MediaView>("POST", `/api/malls/${id}/media`, { vkey, work, kind, target }),
  mediaAct: (id: number, mid: number, action: "accept" | "decline" | "list" | "delist") => request<MediaView>("POST", `/api/malls/${id}/media/${mid}/${action}`, {}),
  brandEntries: (id: number) => request<BrandEntryList>("GET", `/api/malls/${id}/brand-entries`),
  brandPropose: (id: number, target: number, vkey: string, brand: string, terms: EntryTerms) => request<BrandEntryList>("POST", `/api/malls/${id}/brand-entries`, { target, vkey, brand, ...terms }),
  ownBrands: (id: number) => request<{ brands: OwnBrand[] }>("GET", `/api/malls/${id}/own-brands`),
  openOwnBrand: (id: number, b: OwnBrand, slot: number) => request<{ brands: OwnBrand[] }>("POST", `/api/malls/${id}/own-brands`, { owner: b.owner, vkey: b.vkey, brand: b.brand, slot }),
  brandName: (id: number, vkey: string, cat: string, name: string) => request<BrandEntryList>("POST", `/api/malls/${id}/brand-names`, { vkey, cat, name }),
  brandAct: (id: number, eid: number, action: "counter" | "accept" | "leave" | "withdraw", terms?: EntryTerms) => request<BrandEntryList>("POST", `/api/malls/${id}/brand-entries/${eid}/${action}`, terms ?? {}),
  groupDeals: (id: number) => request<{ deals: GroupDealView[] }>("GET", `/api/malls/${id}/world/deals`),
  dealCommission: (id: number, target: string, kind: string, rate: number, days: number) => request<{ deals: GroupDealView[] }>("POST", `/api/malls/${id}/world/deals/commission`, { target, kind, rate, days }),
  dealJoint: (id: number, target: string, tenderId: string, price: number, ownKey: string, ownPct: number) => request<{ deals: GroupDealView[] }>("POST", `/api/malls/${id}/world/deals/joint`, { target, tenderId, price, ownKey, ownPct }),
  dealRespond: (id: number, did: number, accept: boolean, vkey?: string) => request<{ deals: GroupDealView[] }>("POST", `/api/malls/${id}/world/deals/${did}/respond`, { accept, vkey }),
  dealCancel: (id: number, did: number) => request<{ deals: GroupDealView[] }>("POST", `/api/malls/${id}/world/deals/${did}/cancel`, {}),
  tobList: () => request<{ tobs: TobView[] }>("GET", "/api/tob"),
  tobCreate: (mallId: number, kind: "friendly" | "hostile", price: number, maxShares: number, minShares: number) => request<{ tobs: TobView[] }>("POST", "/api/tob", { mallId, kind, price, maxShares, minShares }),
  tobTender: (tid: number, shares: number) => request<{ tobs: TobView[] }>("POST", `/api/tob/${tid}/tender`, { shares }),
  tobAccept: (tid: number) => request<{ tobs: TobView[] }>("POST", `/api/tob/${tid}/accept`, {}),
  tobExtend: (tid: number) => request<{ tobs: TobView[] }>("POST", `/api/tob/${tid}/extend`, {}),
  tobRaise: (tid: number, price: number) => request<{ tobs: TobView[] }>("POST", `/api/tob/${tid}/raise`, { price }),
  tobPill: (tid: number) => request<{ tobs: TobView[] }>("POST", `/api/tob/${tid}/pill`, {}),
  tobWithdraw: (tid: number) => request<{ tobs: TobView[] }>("POST", `/api/tob/${tid}/withdraw`, {}),
  bookList: () => request<{ books: BookView[] }>("GET", "/api/book"),
  bookPlace: (mallId: number, side: BookSide, shares: number, price: number, asMall?: number | null) => request<{ books: BookView[] }>("POST", `/api/book/${mallId}/order`, { side, shares, price, ...(asMall ? { asMall } : {}) }),
  bookHistory: (mallId: number, range: MarketRange = "1d") => request<MarketHistory>("GET", `/api/book/${mallId}/history?range=${range}`),
  bookCancel:(oid: number) => request<{ books: BookView[] }>("POST", `/api/book/orders/${oid}/cancel`, {}),
  resolutions: (mallId: number) => request<ResolutionsView>("GET", `/api/malls/${mallId}/resolutions`),
  resolutionPropose: (mallId: number, kind: ResolutionKind, payload: { name?: string; amount?: number; userId?: number; op?: string; price?: number; keepLand?: boolean } = {}) => request<ResolutionsView>("POST", `/api/malls/${mallId}/resolutions`, { kind, ...payload }),
  resolutionVote: (rid: number, yes: boolean) => request<ResolutionsView>("POST", `/api/resolutions/${rid}/vote`, { yes }),
  resolutionWithdraw: (rid: number) => request<ResolutionsView>("POST", `/api/resolutions/${rid}/withdraw`, {}),
  reitList: () => request<{ offers: ReitView[]; mine: ReitView[] }>("GET", "/api/reit"),
  reitBuy: (mid: number, units: number) => request<{ reit: ReitView; offers: ReitView[]; mine: ReitView[] }>("POST", `/api/reit/${mid}/buy`, { units }),
  reitForce: (mid: number) => request<{ reit: ReitView; offers: ReitView[]; mine: ReitView[] }>("POST", `/api/reit/${mid}/force`, {}),
  reitAsk: (mid: number, units: number, price: number) => request<{ reit: ReitView; offers: ReitView[]; mine: ReitView[] }>("POST", `/api/reit/${mid}/ask`, { units, price }),
  reitAskCancel: (aid: number) => request<{ reit: ReitView; offers: ReitView[]; mine: ReitView[] }>("POST", `/api/reit/ask/${aid}/cancel`, {}),
  reitAskBuy: (aid: number, units: number) => request<{ reit: ReitView; offers: ReitView[]; mine: ReitView[] }>("POST", `/api/reit/ask/${aid}/buy`, { units }),
  reitOf: (id: number) => request<{ reit: ReitView }>("GET", `/api/malls/${id}/world/reit`),
  reitOffer: (id: number, units: number, yieldRate?: number) => request<{ reit: ReitView }>("POST", `/api/malls/${id}/world/reit/offer`, { units, yield: yieldRate }),
  reitCancel: (id: number) => request<{ reit: ReitView }>("POST", `/api/malls/${id}/world/reit/cancel`, {}),
  reitRedeem: (id: number) => request<{ reit: ReitView }>("POST", `/api/malls/${id}/world/reit/redeem`, {}),
  ipoList: () => request<{ offers: IpoOfferView[] }>("GET", "/api/ipo"),
  ipoOrder: (oid: number, shares: number) => request<{ offers: IpoOfferView[] }>("POST", `/api/ipo/${oid}/order`, { shares }),
  ipoWithdraw: (oid: number) => request<{ offers: IpoOfferView[] }>("POST", `/api/ipo/${oid}/withdraw`, {}),
  ipoHistory: (id: number) => request<{ offers: IpoOfferView[] }>("GET", `/api/malls/${id}/world/ipo`),
  ipoOpen: (id: number, offered: number) => request<{ offers: IpoOfferView[] }>("POST", `/api/malls/${id}/world/ipo`, { offered }),
  ipoCancel: (id: number, oid: number) => request<{ offers: IpoOfferView[] }>("POST", `/api/malls/${id}/world/ipo/${oid}/cancel`, {}),
  guildBoard: (id: number, kind: string) => request<GuildBoard>("GET", `/api/malls/${id}/world/guild/${kind}`),
  guildJoin: (id: number, on: boolean) => request<{ joined: boolean }>("POST", `/api/malls/${id}/world/guild`, { on }),
  proposeAlliance: (id: number, target: string) => request<{ alliances: AllianceView[] }>("POST", `/api/malls/${id}/world/alliance`, { target }),
  respondAlliance: (id: number, aid: number, accept: boolean) => request<{ alliances: AllianceView[] }>("POST", `/api/malls/${id}/world/alliance/${aid}/respond`, { accept }),
  endAlliance: (id: number, aid: number) => request<{ alliances: AllianceView[] }>("POST", `/api/malls/${id}/world/alliance/${aid}/end`, {}),
  tradeFunds: (id: number, target: string, amount: number) => request<{ sent: number; received: number }>("POST", `/api/malls/${id}/world/trade/funds`, { target, amount }),
  tradeGoods: (id: number, target: string, shopId: string, qty: number) => request<{ sent: number; received: number; rescue: boolean; fee?: number; arrivesAt?: number }>("POST", `/api/malls/${id}/world/trade/goods`, { target, shopId, qty }),
  scout: (id: number, target: string) => request<{ target: string; cost: number; until: number }>("POST", `/api/malls/${id}/world/scout`, { target }),
  scouts: (id: number) => request<{ scouts: Record<string, number> }>("GET", `/api/malls/${id}/world/scouts`),
  compete: (id: number, target: string, persona: string) => request<{ cost: number; target: string; persona: string; hurt: boolean }>("POST", `/api/malls/${id}/world/compete`, { target, persona }),
  rowdy: (id: number, target: string, scale: 1 | 2 | 3 = 2) => request<{ cost: number; target: string }>("POST", `/api/malls/${id}/world/rowdy`, { target, scale }),
  smear: (id: number, target: string, topic: string) => request<{ cost: number; target: string }>("POST", `/api/malls/${id}/world/smear`, { target, topic }),
  troll: (id: number, target: string | null, scale: number = 1) => request<{ cost: number; target: string }>("POST", `/api/malls/${id}/world/troll`, { target, scale }),
  disclose: (id: number) => request<{ cost: number }>("POST", `/api/malls/${id}/world/disclose`, {}),
  leads: (id: number, target: string) => request<{ topics: SmearTopic[]; report: MoleReport | null; until: number; cases: { probe: { until: number; tier: number | null } | null; moleUntil: number; exposeUntil: number } }>("GET", `/api/malls/${id}/world/leads?target=${encodeURIComponent(target)}`),
  mole: (id: number, target: string) => request<{ cost: number; target: string; until: number }>("POST", `/api/malls/${id}/world/mole`, { target }),
  probe: (id: number, target: string) => request<{ cost: number; target: string; until: number }>("POST", `/api/malls/${id}/world/probe`, { target }),
  tip: (id: number, target: string) => request<{ target: string }>("POST", `/api/malls/${id}/world/tip`, { target }),
  special: (id: number, vkey: string, action: string, target: string) => request<{ target: string; text: string }>("POST", `/api/malls/${id}/world/special`, { vkey, action, target }),
  expose: (id: number, target: string) => request<{ target: string; until: number }>("POST", `/api/malls/${id}/world/expose`, { target }),
  sic: (id: number, target: string) => request<{ target: string }>("POST", `/api/malls/${id}/world/sic`, { target }),
  jointPromo: (id: number, aid: number) => request<{ alliances: AllianceView[]; cost: number }>("POST", `/api/malls/${id}/world/alliance/${aid}/joint`, {}),
  contentEvents: () => request<{ events: EventDef[] }>("GET", "/api/content/events"),
  contentRegulars: () => request<{ regulars: RegularDef[] }>("GET", "/api/content/regulars"),
  mall: (id: number) => request<MallInfo>("GET", `/api/malls/${id}`),
  state: (id: number) => request<PublicMallState>("GET", `/api/malls/${id}/state`),
  activity: (id: number) => request<ActivityEntry[]>("GET", `/api/malls/${id}/activity?limit=40`),
  /** 這道指令會花多少（只試算） */
  previewCost: (id: number, command: Command) => request<{ cost: number }>("POST", `/api/malls/${id}/commands/preview`, { command }),
  command: (id: number, command: Command) => request<PublicMallState>("POST", `/api/malls/${id}/commands`, { command }),
  /** 融資與保險頁：各金融機構的授信氣候與每個產品的預審 */
  finance: (id: number) => request<FinanceView>("GET", `/api/malls/${id}/finance`),
  /** 破產與重開（docs/bankruptcy.md） */
  bankruptcy: (id: number) => request<{ bankruptcy: BankruptcyView }>("GET", `/api/malls/${id}/bankruptcy`),
  bankruptcyPledge: (id: number, amount: number, relief: boolean) => request<{ bankruptcy: BankruptcyView }>("POST", `/api/malls/${id}/bankruptcy/pledge`, { amount, relief }),
  bankruptcyUnpledge: (id: number) => request<{ bankruptcy: BankruptcyView }>("POST", `/api/malls/${id}/bankruptcy/unpledge`, {}),
  bankruptcyReopen: (id: number) => request<{ bankruptcy: BankruptcyView }>("POST", `/api/malls/${id}/bankruptcy/reopen`, {}),
  clock: (id: number, patch: ClockPatch) => request<PublicMallState>("POST", `/api/malls/${id}/clock`, patch),
  setRole: (id: number, role: RoleId) => request<{ members: MemberInfo[] }>("POST", `/api/malls/${id}/role`, { role }),
  updateProfile: (displayName: string) => request<{ ok: true; displayName: string }>("POST", "/api/me/profile", { displayName }),
  changePassword: (current: string, next: string) => request<{ ok: true }>("POST", "/api/me/password", { current, next }),
  deleteAccount: (password: string) => request<{ ok: true }>("POST", "/api/me/delete", { password }),
  leaveMallServer: (id: number) => request<{ dissolved: boolean }>("POST", `/api/malls/${id}/leave`, {}),
  kickMember: (id: number, userId: number) => request<{ members: MemberInfo[] }>("POST", `/api/malls/${id}/members/${userId}/kick`, {}),
  transferOwner: (id: number, userId: number) => request<{ members: MemberInfo[] }>("POST", `/api/malls/${id}/transfer`, { userId }),
  perms: (id: number) => request<PermsView>("GET", `/api/malls/${id}/perms`),
  setPerm: (id: number, userId: number, body: { ops?: PermLevel; fin?: PermLevel; opsLimit?: number; finLimit?: number; clear?: boolean }) => request<PermsView>("POST", `/api/malls/${id}/perms/${userId}`, body),
  decideApproval: (id: number, approvalId: number, approve: boolean) => request<PermsView>("POST", `/api/malls/${id}/approvals/${approvalId}`, { approve }),
  holdings: (id: number) => request<HoldingsView>("GET", `/api/malls/${id}/holdings`),
  transferShares: (id: number, userId: number, shares: number) => request<HoldingsView>("POST", `/api/malls/${id}/shares/transfer`, { userId, shares }),
  wealth: () => request<WealthView>("GET", "/api/me/wealth"),
  myEquity: () => request<PersonalEquityView>("GET", "/api/me/equity"),
  ledger: (limit = 100) => request<{ entries: LedgerEntry[] }>("GET", `/api/me/ledger?limit=${limit}`),
  market: () => request<MarketView>("GET", "/api/market"),
  marketHistory: (key: string, range: MarketRange = "1d") => request<MarketHistory>("GET", `/api/market/${encodeURIComponent(key)}/history?range=${range}`),
  marketStatus: () => request<MarketStatus>("GET", "/api/market/status"),
  marketNews: (limit = 40) => request<{ items: MarketNewsItem[] }>("GET", `/api/market/news?limit=${limit}`),
  orderStock: (key: string, side: "buy" | "sell", shares: number) => request<MarketOrderView>("POST", `/api/market/${encodeURIComponent(key)}/order`, { side, shares }),
  cancelOrder: (id: number) => request<MarketOrderView>("POST", `/api/market/orders/${id}/cancel`),
  takeoverInfo: (id: number, sellerId: number) => request<{ dormant: boolean; room: number; price: number; perShare: number }>("GET", `/api/malls/${id}/takeover/${sellerId}`),
  takeOver: (id: number, sellerId: number, shares: number) => request<{ mallId: number; paid: number }>("POST", `/api/malls/${id}/takeover`, { sellerId, shares }),
  escrow: () => request<{ entries: EscrowEntry[] }>("GET", "/api/me/escrow"),
  claimEscrow: () => request<{ net: number; tax: number; count: number }>("POST", "/api/me/escrow/claim"),
  wealthHistory: () => request<{ points: WealthPoint[] }>("GET", "/api/me/wealth/history"),
  corporate: () => request<CorporateView>("GET", "/api/me/corporate"),
  corporateTrade: (mallId: number, key: string, side: "buy" | "sell", shares: number) => request<TradeResult>("POST", `/api/malls/${mallId}/portfolio/${encodeURIComponent(key)}/${side}`, { shares }),
  stockSummary: () => request<StockSummaryView>("GET", "/api/me/stock-summary"),
  portfolio: () => request<PortfolioView>("GET", "/api/me/portfolio"),
  buyStock: (key: string, shares: number) => request<TradeResult>("POST", `/api/market/${encodeURIComponent(key)}/buy`, { shares }),
  sellStock: (key: string, shares: number) => request<TradeResult>("POST", `/api/market/${encodeURIComponent(key)}/sell`, { shares }),
  shareOffers: (id: number) => request<{ offers: ShareOfferView[]; requests: CapitalRequestView[] }>("GET", `/api/malls/${id}/shares/offers`),
  offerShares: (id: number, userId: number, shares: number) => request<{ offers: ShareOfferView[] }>("POST", `/api/malls/${id}/shares/offer`, { userId, shares }),
  respondOffer: (offerId: number, accept: boolean) => request<{ mallId: number }>("POST", `/api/shares/offers/${offerId}/respond`, { accept }),
  buybackShares: (id: number, shares: number) => request<HoldingsView>("POST", `/api/malls/${id}/shares/buyback`, { shares }),
  declareDividend: (id: number, amount: number) => request<{ view: HoldingsView; paid: number; tax: number }>("POST", `/api/malls/${id}/dividend`, { amount }),
  requestCapital: (id: number, amount: number) => request<{ applied: boolean; shares: number }>("POST", `/api/malls/${id}/capital`, { amount }),
  respondCapital: (requestId: number, accept: boolean) => request<{ mallId: number }>("POST", `/api/capital/${requestId}/respond`, { accept }),
  renameMall: (id: number, name: string) => request<{ name: string }>("POST", `/api/malls/${id}/rename`, { name }),
  regenInvite: (id: number) => request<{ inviteCode: string }>("POST", `/api/malls/${id}/invite/regenerate`, {}),
};
