// 集團控股公司（docs/group-holding.md 第 1–4 節）：成立、加入、退出、股利、旗下商場的持股。
// 規則在 shared/src/game/holding.ts。集團在商場裡是「一位股東」，持股記在 hgroup_malls（不在 holdings）。
// 錢的去處：設立費（錢包預扣／商場現金）離開遊戲；注資、股利、回購都只在錢包 ↔ 集團庫之間移動。
import { DORMANT_DAYS, capitalDirectOpen, capitalDirectRoom, dormancyOf, proxyOf, takeoverRoom } from "@coidle/shared";
import { offlineOf, payDividendLines, sweepEscrow } from "./escrow";
import {
  BUYBACK_DISCOUNT,
  BUYBACK_MAX_CASH_PCT,
  DIVIDEND_COOLDOWN_MS,
  DIVIDEND_MAX_CASH_PCT,
  DIVIDEND_MIN,
  GROUP_HOLDING,
  HOLDING,
  buybackPrice,
  exceedsHoldingCap,
  holdingController,
  isPermLevel,
  sharePct,
  splitByValue,
  splitDividend,
  withdrawBlocker,
  withdrawDiscount,
  DEFAULT_LIMIT,
  LIMIT_MAX,
  type Contribution,
  type HoldingAppView,
  type HoldingOverview,
  type HoldingView,
  type LedgerKind,
  type PermLevel,
} from "@coidle/shared";
import { HoldingRepo, type HGroupRow, type HRequestRow } from "../db/holdingRepo";
import type { Repo } from "../db/repo";
import { ServiceError } from "../services/errors";

export interface HoldingHost {
  /** 開集團本部（成立時） */
  hqId(groupId: number): number | null;
  createHq(groupId: number, name: string, founderId: number): void;
  /** 本部成員＝目前的集團股東 */
  syncHqMembers(groupId: number, holderIds: number[]): void;
  /** 集團庫（放在本部） */
  cash(groupId: number): number;
  /** 本部事業的帳面價值合計（可能因負債小於 0） */
  venturesValue(groupId: number): number;
  addCash(groupId: number, delta: number): void;
  /** 推進各集團本部的時間 */
  tickHqs(groupIds: number[]): void;
  mallName(mallId: number): string;
  outstanding(mallId: number): number;
  /** 同步後的商場資料（成立資格與付費用） */
  facts(mallId: number): { level: number; totalRevenue: number; funds: number };
  /** 估值（entry＝換股進場用，不低於淨資產）與淨資產 */
  value(mallId: number): number;
  entryValue(mallId: number): number;
  nav(mallId: number): number;
  /** 商場現金付設立費（要在交易內呼叫） */
  payFromMall(mallId: number, amount: number, text: string): void;
  /** 包住持股變動：記實際控制人換人、通知成員 */
  changing(mallId: number, fn: () => void): void;
  equityBlocker(userId: number): string | null;
  log(mallId: number, actor: string, text: string): void;
}

interface AppData {
  name: string;
  /** 邀請名單（含發起人） */
  members: { userId: number; contributions: Contribution[]; value: number; confirmed: boolean; reserved: number }[];
  mallPay: { mallId: number; amount: number; consents: number[] }[];
}
interface SaleData {
  to: number;
  shares: number;
  price: number;
  /** 掌權者同意（買方已經是股東就不需要） */
  ctrlOk: boolean;
}

const fail = (status: number, msg: string): never => {
  throw new ServiceError(status, msg);
};
const whole = (n: unknown, what: string, min = 1): number => (typeof n === "number" && Number.isInteger(n) && n >= min ? n : fail(400, `${what}要是 ${min} 以上的整數`));
const yen = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;

export class HoldingService {
  readonly db: HoldingRepo;

  constructor(
    private readonly repo: Repo,
    private readonly now: () => number,
    private readonly host: HoldingHost,
  ) {
    this.db = new HoldingRepo(repo.db);
  }

  private assertOn(): void {
    if (!GROUP_HOLDING.enabled) fail(403, "集團控股功能還沒有開放");
  }
  private ledger(kind: LedgerKind, note: string) {
    return { kind, note, at: this.now() };
  }
  private userName(userId: number): string {
    return this.repo.userById(userId)?.display_name ?? "玩家";
  }
  private gate(userId: number): void {
    const why = this.host.equityBlocker(userId);
    if (why) fail(403, why);
  }
  private mustGroup(id: number): HGroupRow {
    return this.db.group(id) ?? fail(404, "找不到這個集團");
  }

  // ───────── 查詢 ─────────
  controllerOf(groupId: number): number | null {
    const g = this.db.group(groupId);
    if (!g) return null;
    return holdingController(this.db.holders(groupId).map((h) => ({ userId: h.user_id, shares: h.shares })), g.total_shares, g.founder_id);
  }
  private controlsOther(userId: number, except?: number): boolean {
    return this.db.groups().some((g) => g.id !== except && this.controllerOf(g.id) === userId);
  }
  private isController(groupId: number, userId: number): void {
    if (this.controllerOf(groupId) !== userId) fail(403, "只有集團掌權者可以做這件事");
  }
  /** 掌權者長期未上線（≥ 10 天）時的代行者：只能做發股利與核准加入／出讓申請（docs/group-inactive-holders.md 第二期 B） */
  proxyOf(groupId: number): number | null {
    const g = this.db.group(groupId);
    if (!g) return null;
    const holders = this.db.holders(groupId).map((h) => ({ userId: h.user_id, shares: h.shares, lastSeenAt: this.repo.lastSeenOf(h.user_id) }));
    return proxyOf(this.controllerOf(groupId), holders, g.total_shares, this.now());
  }
  private isControllerOrProxy(groupId: number, userId: number): void {
    if (this.controllerOf(groupId) === userId || this.proxyOf(groupId) === userId) return;
    fail(403, "只有集團掌權者（或掌權者長期未上線時的代行者）可以做這件事");
  }

  /** 承接長期未上線（≥ 10 天）的集團股東的股份；價格＝集團估值每股，價款進對方的託管（docs/group-inactive-holders.md 第二期 E） */
  takeoverInfo(groupId: number, sellerId: number, buyerId: number): { dormant: boolean; room: number; perShare: number } {
    const g = this.mustGroup(groupId);
    const scope = `g:${groupId}`;
    const seen = this.repo.lastSeenOf(sellerId);
    const hold = this.db.holder(groupId, sellerId)?.shares ?? 0;
    const room = takeoverRoom(hold, this.repo.takenSince(scope, sellerId, seen), this.repo.takenSince(scope, sellerId, Math.max(seen, this.now() - 86_400_000), buyerId), g.total_shares).room;
    return { dormant: dormancyOf(seen, this.now()) === "dormant", room, perShare: this.valueOf(groupId) / g.total_shares };
  }

  takeOverDormant(groupId: number, buyerId: number, sellerId: number, shares: number): { paid: number } {
    this.assertOn();
    const g = this.mustGroup(groupId);
    this.gate(buyerId);
    whole(shares, "股數");
    if (buyerId === sellerId) fail(400, "不能承接自己的股份");
    const info = this.takeoverInfo(groupId, sellerId, buyerId);
    if (!info.dormant) fail(409, `對方不是長期未上線的股東（要連續 ${DORMANT_DAYS} 天以上沒上線）`);
    const me = this.db.holder(groupId, buyerId);
    if (!me) fail(403, "只有集團股東可以承接");
    if (dormancyOf(this.repo.lastSeenOf(buyerId), this.now()) !== "active") fail(403, "承接者自己也要近期上線");
    if (info.room <= 0) fail(409, "這位股東的持股目前沒有可承接的額度（持股要 ≥ 5%；每天最多 10%、整段休眠期最多 50%）");
    if (shares > info.room) fail(409, `一次最多只能承接 ${info.room.toLocaleString()} 股`);
    const price = Math.floor((this.valueOf(groupId) * shares) / g.total_shares);
    if (this.repo.walletOf(buyerId) < price) fail(402, "你的錢包不夠");
    const have = me!.shares;
    const sellerShares = this.db.holder(groupId, sellerId)?.shares ?? 0;
    this.assertCap(groupId, buyerId, have + shares, g.total_shares);
    this.repo.tx(() => {
      this.repo.addCash(buyerId, -price, this.ledger("share_buy", `承接集團「${g.name}」${shares} 股（長期未上線股東）`));
      this.repo.addEscrow(`g:${groupId}`, sellerId, price, `集團「${g.name}」${shares} 股被承接的價款`, this.now(), "sale");
      this.db.setHolder(groupId, sellerId, sellerShares - shares);
      this.db.setHolder(groupId, buyerId, have + shares, this.now());
      this.repo.addTakeover(`g:${groupId}`, sellerId, buyerId, shares, price, this.now());
    });
    this.syncMembers(groupId);
    return { paid: price };
  }

  /** 在這座商場持股過半的集團（總開關關閉＝沒有） */
  controllingGroupOfMall(mallId: number): number | null {
    if (!GROUP_HOLDING.enabled) return null;
    const total = this.host.outstanding(mallId);
    return this.db.groupsOfMall(mallId).find((x) => x.shares * 2 > total)?.group_id ?? null;
  }

  /** 各商場持股估值＋事業＋集團庫 */
  valueOf(groupId: number, how: "value" | "entry" | "nav" = "value"): number {
    const g = this.mustGroup(groupId);
    const per = (mallId: number) => (how === "value" ? this.host.value(mallId) : how === "entry" ? this.host.entryValue(mallId) : this.host.nav(mallId));
    return this.host.cash(g.id) + this.host.venturesValue(g.id) + this.db.mallsOfGroup(groupId).reduce((a, m) => a + Math.floor((per(m.mall_id) * m.shares) / this.host.outstanding(m.mall_id)), 0);
  }

  view(groupId: number, userId: number): HoldingView {
    const g = this.mustGroup(groupId);
    const holders = this.db.holders(groupId);
    const ctrl = this.controllerOf(groupId);
    const malls = this.db.mallsOfGroup(groupId).map((m) => {
      const total = this.host.outstanding(m.mall_id);
      return { mallId: m.mall_id, mallName: this.host.mallName(m.mall_id), shares: m.shares, pct: sharePct(m.shares, total), value: Math.floor((this.host.value(m.mall_id) * m.shares) / total), controlled: m.shares * 2 > total };
    });
    return {
      id: g.id,
      hqId: this.host.hqId(g.id),
      name: g.name,
      total: g.total_shares,
      cash: this.host.cash(g.id),
      value: this.host.cash(g.id) + malls.reduce((a, m) => a + m.value, 0),
      controllerId: ctrl,
      holders: holders.map((h) => ({ userId: h.user_id, name: h.name, shares: h.shares, pct: sharePct(h.shares, g.total_shares), isController: h.user_id === ctrl, ...offlineOf(this.repo, h.user_id, this.now()) })),
      malls,
      myShares: holders.find((h) => h.user_id === userId)?.shares ?? 0,
      dividendReadyAt: g.last_dividend_at > 0 && this.now() < g.last_dividend_at + DIVIDEND_COOLDOWN_MS ? g.last_dividend_at + DIVIDEND_COOLDOWN_MS : 0,
      ...(this.capitalDirectInfo(g.id, userId) ? { capitalRoom: this.capitalDirectInfo(g.id, userId)!.room } : {}),
    };
  }

  groupsOfUser(userId: number): HoldingView[] {
    this.assertOn();
    return this.db.groupIdsOfUser(userId).map((id) => this.view(id, userId));
  }

  /** 個人財務：各集團持股的價值 */
  stakesOfUser(userId: number): { groupId: number; name: string; shares: number; pct: number; value: number }[] {
    return this.db.groupIdsOfUser(userId).map((id) => {
      const g = this.mustGroup(id);
      const shares = this.db.holder(id, userId)?.shares ?? 0;
      return { groupId: id, name: g.name, shares, pct: sharePct(shares, g.total_shares), value: Math.floor((this.valueOf(id) * shares) / g.total_shares) };
    });
  }

  /** 畫面要用的全部資料：我的集團、成立申請、給我的出價、可放入的商場、可邀請的人 */
  overview(userId: number): HoldingOverview {
    const groups = this.groupsOfUser(userId).map((g) => {
      const decides = g.controllerId === userId || this.proxyOf(g.id) === userId;
      const waiting = decides ? this.requests(g.id, userId).filter((r) => r.userId !== userId && !(r.kind === "sale" && (r.data as SaleData).ctrlOk)).length : 0;
      return { ...g, waiting };
    });
    const apps = this.appsOfUser(userId);
    const sales = this.db.salesTo(userId, this.now()).map((r) => {
      const d = JSON.parse(r.data_json) as SaleData;
      const g = this.db.group(r.group_id);
      return { id: r.id, groupName: g?.name ?? "集團", fromName: this.userName(r.user_id), shares: d.shares, pct: g ? sharePct(d.shares, g.total_shares) : 0, price: d.price, ctrlOk: d.ctrlOk };
    });
    const mine = this.repo.holdingsOfUser(userId).filter((h) => h.shares > 0 && !this.repo.isSandbox(h.mallId) && this.repo.groupOfHq(h.mallId) === null);
    const options = mine.map((h) => {
      const f = this.host.facts(h.mallId);
      const total = this.host.outstanding(h.mallId);
      return { mallId: h.mallId, name: h.mallName, shares: h.shares, total, level: f.level, revenue: f.totalRevenue, funds: Math.floor(f.funds), value: Math.floor((this.host.entryValue(h.mallId) * h.shares) / total) };
    });
    return { groups, apps, sales, options, friends: this.friendsOf(userId) };
  }

  /** 和我同一座商場或同一個集團的人 */
  friendsOf(userId: number): { userId: number; name: string }[] {
    const out = new Map<number, string>();
    // 用成員資格而不是持股：成立集團後自己的商場持股會是 0
    for (const mall of this.repo.mallsOfUser(userId)) {
      if (this.repo.isSandbox(mall.id)) continue;
      for (const m of this.repo.members(mall.id)) out.set(m.userId, m.displayName);
    }
    for (const id of this.db.groupIdsOfUser(userId)) for (const h of this.db.holders(id)) out.set(h.user_id, h.name);
    out.delete(userId);
    return [...out].map(([id, name]) => ({ userId: id, name }));
  }

  // ───────── 成立 ─────────
  private loadApp(appId: number): { founderId: number; expiresAt: number; data: AppData } {
    const r = this.db.app(appId) ?? fail(404, "這份成立申請不存在或已經作廢");
    if (r.expires_at <= this.now()) {
      this.dropApp(appId);
      fail(404, "這份成立申請已經過期，預扣已退回");
    }
    return { founderId: r.founder_id, expiresAt: r.expires_at, data: JSON.parse(r.data_json) as AppData };
  }
  private memberOfApp(data: AppData, userId: number) {
    return data.members.find((m) => m.userId === userId) ?? fail(403, "你不在這份申請裡");
  }

  private checkContributions(userId: number, list: Contribution[]): { contributions: Contribution[]; value: number } {
    const seen = new Set<number>();
    let value = 0;
    const contributions = list.map((c) => {
      const mallId = whole(c.mallId, "商場");
      const shares = whole(c.shares, "股數");
      if (seen.has(mallId)) fail(400, "同一座商場只能列一次");
      seen.add(mallId);
      if (!this.repo.mallById(mallId) || this.repo.isSandbox(mallId)) fail(404, "找不到這座商場");
      if (this.repo.sharesOf(mallId, userId) < shares) fail(409, `${this.userName(userId)} 在「${this.host.mallName(mallId)}」沒有這麼多股`);
      value += Math.floor((this.host.entryValue(mallId) * shares) / this.host.outstanding(mallId));
      return { mallId, shares };
    });
    return { contributions, value };
  }

  /** 依目前的名單算：集團股份、各人要從錢包付的設立費 */
  private split(founderId: number, data: AppData): { shares: number[]; fees: number[] } | null {
    const first = data.members.findIndex((m) => m.userId === founderId);
    const shares = splitByValue(data.members.map((m) => m.value), HOLDING.shares, first);
    if (!shares) return null;
    const rest = Math.max(0, HOLDING.fee - data.mallPay.reduce((a, p) => a + p.amount, 0));
    const fees = splitByValue(shares, rest, first)!;
    return { shares, fees };
  }

  /** 要同意「用商場資金付」的人：商場的個人股東，加上持股集團的掌權者 */
  private consentersOf(mallId: number): number[] {
    const ids = new Set(this.repo.holdingsOfMall(mallId).map((h) => h.userId));
    for (const g of this.db.groupsOfMall(mallId)) {
      const c = this.controllerOf(g.group_id);
      if (c !== null) ids.add(c);
    }
    return [...ids];
  }

  private blocker(founderId: number, data: AppData): string | null {
    if (data.members.some((m) => m.contributions.length === 0)) return "每個人都要放入至少一份商場持股";
    const split = this.split(founderId, data);
    if (!split) return "放入的持股估值是 0，無法分配股份";
    const eligible = data.members.some((m) =>
      m.contributions.some((c) => {
        const f = this.host.facts(c.mallId);
        return f.level >= HOLDING.minLevel && f.totalRevenue >= HOLDING.minRevenue;
      }),
    );
    if (!eligible) return `放入的商場裡至少要有一座達到 Lv.${HOLDING.minLevel} 且累計營收 ${yen(HOLDING.minRevenue)}`;
    if (this.controlsOther(founderId)) return "發起人已經在掌權另一個集團";
    for (let i = 0; i < data.members.length; i++) {
      const m = data.members[i]!;
      if (exceedsHoldingCap(split.shares[i]!, HOLDING.shares, this.controlsOther(m.userId))) return `${this.userName(m.userId)} 已經在掌權另一個集團，不能分到超過 50%`;
    }
    return null;
  }

  createApp(userId: number, name: string, inviteeIds: number[]): number {
    this.assertOn();
    this.gate(userId);
    const clean = name.trim();
    if (!clean || clean.length > HOLDING.nameMax) fail(400, `集團名稱要 1–${HOLDING.nameMax} 個字`);
    if (this.controlsOther(userId)) fail(409, "你已經在掌權另一個集團，不能再發起");
    if (this.db.apps().some((a) => a.founder_id === userId && a.expires_at > this.now())) fail(409, "你已經有一份進行中的成立申請");
    const ids = [userId, ...new Set(inviteeIds.filter((x) => x !== userId))];
    for (const id of ids) if (!this.repo.userById(id)) fail(404, "找不到受邀的玩家");
    const data: AppData = { name: clean, members: ids.map((id) => ({ userId: id, contributions: [], value: 0, confirmed: false, reserved: 0 })), mallPay: [] };
    return this.db.addApp(userId, this.now() + HOLDING.appTtlMs, JSON.stringify(data));
  }

  /** 退回所有預扣、清掉確認（在交易內呼叫） */
  private unconfirm(data: AppData): void {
    for (const m of data.members) {
      if (m.reserved > 0) this.repo.addCash(m.userId, m.reserved, this.ledger("group_refund", `集團「${data.name}」設立費預扣退回`));
      m.reserved = 0;
      m.confirmed = false;
    }
  }

  setContributions(appId: number, userId: number, list: Contribution[]): void {
    this.assertOn();
    const a = this.loadApp(appId);
    const me = this.memberOfApp(a.data, userId);
    const next = this.checkContributions(userId, list);
    this.repo.tx(() => {
      this.unconfirm(a.data);
      me.contributions = next.contributions;
      me.value = next.value;
      this.db.setApp(appId, JSON.stringify(a.data));
    });
  }

  /** 指定（amount>0）或取消（0）用某座商場的資金付一部分設立費；提的人要是那座商場的股東，提了就算他同意 */
  setMallPay(appId: number, userId: number, mallId: number, amount: number): void {
    this.assertOn();
    const a = this.loadApp(appId);
    this.memberOfApp(a.data, userId);
    whole(amount, "金額", 0);
    if (!this.consentersOf(mallId).includes(userId)) fail(403, "只有這座商場的股東可以提議用商場資金付");
    const others = a.data.mallPay.filter((p) => p.mallId !== mallId);
    if (others.reduce((x, p) => x + p.amount, 0) + amount > HOLDING.fee) fail(409, "超過設立費了");
    if (amount > 0 && this.host.facts(mallId).funds < amount) fail(409, "商場現金不足");
    this.repo.tx(() => {
      this.unconfirm(a.data);
      a.data.mallPay = amount > 0 ? [...others, { mallId, amount, consents: [userId] }] : others;
      this.db.setApp(appId, JSON.stringify(a.data));
    });
  }

  consentMallPay(appId: number, userId: number, mallId: number): number | null {
    this.assertOn();
    const a = this.loadApp(appId);
    const pay = a.data.mallPay.find((p) => p.mallId === mallId) ?? fail(404, "這座商場沒有被指定付款");
    if (!this.consentersOf(mallId).includes(userId)) fail(403, "只有這座商場的股東可以同意");
    if (!pay.consents.includes(userId)) pay.consents.push(userId);
    this.db.setApp(appId, JSON.stringify(a.data));
    return this.tryFound(appId);
  }

  /** 確認：預扣自己要付的設立費。全部到齊就成立，回傳集團 id */
  confirm(appId: number, userId: number): number | null {
    this.assertOn();
    const a = this.loadApp(appId);
    const me = this.memberOfApp(a.data, userId);
    if (me.confirmed) return this.tryFound(appId);
    this.gate(userId);
    const why = this.blocker(a.founderId, a.data);
    if (why) fail(409, why);
    const fee = this.split(a.founderId, a.data)!.fees[a.data.members.indexOf(me)]!;
    if (this.repo.walletOf(userId) < fee) fail(402, `你的錢包不夠付設立費分攤 ${yen(fee)}`);
    this.repo.tx(() => {
      if (fee > 0) this.repo.addCash(userId, -fee, this.ledger("group_fee", `集團「${a.data.name}」設立費分攤`));
      me.reserved = fee;
      me.confirmed = true;
      this.db.setApp(appId, JSON.stringify(a.data));
    });
    return this.tryFound(appId);
  }

  private tryFound(appId: number): number | null {
    const a = this.loadApp(appId);
    const { data, founderId } = a;
    if (!data.members.every((m) => m.confirmed)) return null;
    if (data.mallPay.some((p) => this.consentersOf(p.mallId).some((id) => !p.consents.includes(id)))) return null;
    const why = this.blocker(founderId, data);
    if (why) fail(409, why);
    // 確認之後持股或商場現金可能變了：任何一項不夠就整筆不動
    for (const m of data.members) for (const c of m.contributions) if (this.repo.sharesOf(c.mallId, m.userId) < c.shares) fail(409, `${this.userName(m.userId)} 的持股已經不夠了`);
    for (const p of data.mallPay) if (this.host.facts(p.mallId).funds < p.amount) fail(409, `「${this.host.mallName(p.mallId)}」現金不足`);
    const { shares } = this.split(founderId, data)!;
    const id = this.repo.tx(() => {
      const gid = this.db.addGroup(data.name, founderId, HOLDING.shares, this.now());
      this.host.createHq(gid, data.name, founderId); // 股權表掛在本部上，要先建
      for (const p of data.mallPay) this.host.payFromMall(p.mallId, p.amount, `支付集團「${data.name}」設立費 ${yen(p.amount)}`);
      data.members.forEach((m, i) => {
        this.db.setHolder(gid, m.userId, shares[i]!);
        for (const c of m.contributions) this.moveIntoGroup(gid, m.userId, c);
      });
      this.db.deleteApp(appId);
      return gid;
    });
    this.syncMembers(id);
    for (const m of this.db.mallsOfGroup(id)) this.host.log(m.mall_id, "股權", `集團「${data.name}」成立，持有本商場 ${sharePct(m.shares, this.host.outstanding(m.mall_id))}%`);
    return id;
  }

  private moveIntoGroup(groupId: number, userId: number, c: Contribution): void {
    this.host.changing(c.mallId, () => {
      this.repo.setShares(c.mallId, userId, this.repo.sharesOf(c.mallId, userId) - c.shares);
      this.repo.basisReduce(c.mallId, userId, c.shares);
      this.db.addMallShares(groupId, c.mallId, c.shares);
    });
  }

  /** 掌權者要是每座旗下商場的成員（投票、看得到）；其他股東要是集團過半商場的成員（能依授權操作） */
  syncMembers(groupId: number): void {
    const ctrl = this.controllerOf(groupId);
    const holders = this.db.holders(groupId);
    this.host.syncHqMembers(groupId, holders.map((h) => h.user_id));
    for (const m of this.db.mallsOfGroup(groupId)) {
      const controlled = m.shares * 2 > this.host.outstanding(m.mall_id);
      for (const h of holders) {
        if ((h.user_id === ctrl || controlled) && !this.repo.member(m.mall_id, h.user_id)) this.repo.addMember(m.mall_id, h.user_id, "ops", false, this.now());
      }
    }
  }

  private dropApp(appId: number): void {
    const r = this.db.app(appId);
    if (!r) return;
    const data = JSON.parse(r.data_json) as AppData;
    this.repo.tx(() => {
      this.unconfirm(data);
      this.db.deleteApp(appId);
    });
  }

  decline(appId: number, userId: number): void {
    this.assertOn();
    this.memberOfApp(this.loadApp(appId).data, userId);
    this.dropApp(appId);
  }

  /** 定時呼叫：過期的申請作廢退款（總開關關掉後也照樣退） */
  tick(): void {
    for (const a of this.db.apps()) if (a.expires_at <= this.now()) this.dropApp(a.id);
    if (GROUP_HOLDING.enabled) {
      for (const g of this.db.groups()) {
        this.db.reconcile(g.id, this.now());
        this.syncMembers(g.id); // 市場成交換了股東
      }
      this.host.tickHqs(this.db.groups().map((g) => g.id));
    }
  }

  appsOfUser(userId: number): HoldingAppView[] {
    this.assertOn();
    this.tick();
    return this.db.apps().flatMap((r) => {
      const data = JSON.parse(r.data_json) as AppData;
      const mallPay = data.mallPay.map((p) => ({ mallId: p.mallId, mallName: this.host.mallName(p.mallId), amount: p.amount, waiting: this.consentersOf(p.mallId).filter((id) => !p.consents.includes(id)).map((id) => this.userName(id)) }));
      const involved = data.members.some((m) => m.userId === userId) || data.mallPay.some((p) => this.consentersOf(p.mallId).includes(userId));
      if (!involved) return [];
      const split = this.split(r.founder_id, data);
      return [
        {
          id: r.id,
          name: data.name,
          founderId: r.founder_id,
          expiresAt: r.expires_at,
          mallPay,
          blocker: this.blocker(r.founder_id, data),
          members: data.members.map((m, i) => ({
            userId: m.userId,
            name: this.userName(m.userId),
            contributions: m.contributions.map((c) => ({ ...c, mallName: this.host.mallName(c.mallId) })),
            value: m.value,
            groupShares: split?.shares[i] ?? 0,
            fee: split?.fees[i] ?? 0,
            confirmed: m.confirmed,
          })),
        },
      ];
    });
  }

  // ───────── 加入：買股、注資換股、放持股換股（都要掌權者同意） ─────────
  private assertCap(groupId: number, userId: number, sharesAfter: number, totalAfter: number): void {
    if (exceedsHoldingCap(sharesAfter, totalAfter, this.controlsOther(userId, groupId))) fail(409, "已經掌權另一個集團的人，在這個集團最多持股 50%");
  }

  requests(groupId: number, userId: number): { id: number; kind: HRequestRow["kind"]; userId: number; userName: string; data: unknown; expiresAt: number }[] {
    this.assertOn();
    const ctrl = this.controllerOf(groupId);
    const mayDecide = ctrl === userId || this.proxyOf(groupId) === userId;
    return this.db
      .requests(groupId, this.now())
      .filter((r) => mayDecide || r.user_id === userId || (r.kind === "sale" && (JSON.parse(r.data_json) as SaleData).to === userId))
      .map((r) => ({ id: r.id, kind: r.kind, userId: r.user_id, userName: this.userName(r.user_id), data: JSON.parse(r.data_json) as unknown, expiresAt: r.expires_at }));
  }

  /** 賣股份給別人（出價；買方同意才成交。買方還不是股東時另外要掌權者同意） */
  offerSale(groupId: number, userId: number, to: number, shares: number, price: number): number {
    this.assertOn();
    this.mustGroup(groupId);
    this.gate(userId);
    whole(shares, "股數");
    whole(price, "價金", 0);
    if (to === userId) fail(400, "不能賣給自己");
    if (!this.repo.userById(to)) fail(404, "找不到這位玩家");
    if ((this.db.holder(groupId, userId)?.shares ?? 0) < shares) fail(409, "你沒有這麼多股");
    const ctrlOk = !!this.db.holder(groupId, to) || this.controllerOf(groupId) === userId;
    return this.db.addRequest(groupId, userId, "sale", JSON.stringify({ to, shares, price, ctrlOk } satisfies SaleData), this.now() + HOLDING.appTtlMs);
  }

  requestCapital(groupId: number, userId: number, amount: number): void {
    this.assertOn();
    this.mustGroup(groupId);
    this.gate(userId);
    whole(amount, "金額");
    if (this.repo.walletOf(userId) < amount) fail(402, "你的錢包不夠");
    const id = this.db.addRequest(groupId, userId, "capital", JSON.stringify({ amount }), this.now() + HOLDING.appTtlMs);
    if (this.controllerOf(groupId) === userId) {
      this.approve(id, userId, true);
      return;
    }
    // 掌權者離線 ≥ 3 天：現有股東在每日額度內的注資免核准，直接成交
    const ctrl = this.controllerOf(groupId);
    if (ctrl !== null && this.db.holder(groupId, userId) && capitalDirectOpen(this.repo.lastSeenOf(ctrl), this.now())) {
      const scope = `g:${groupId}`;
      const room = capitalDirectRoom(this.valueOf(groupId, "entry"), this.repo.directCapitalSince(scope, userId, this.now() - 86_400_000));
      if (amount <= room) {
        this.approve(id, userId, true, true);
        this.repo.addDirectCapital(scope, userId, amount, this.now());
      }
    }
  }

  /** 現有股東今天還能免核准直接注入多少（掌權者離線 ≥ 3 天才有；否則 null） */
  capitalDirectInfo(groupId: number, userId: number): { room: number } | null {
    const ctrl = this.controllerOf(groupId);
    if (ctrl === null || ctrl === userId || !this.db.holder(groupId, userId) || !capitalDirectOpen(this.repo.lastSeenOf(ctrl), this.now())) return null;
    return { room: capitalDirectRoom(this.valueOf(groupId, "entry"), this.repo.directCapitalSince(`g:${groupId}`, userId, this.now() - 86_400_000)) };
  }

  requestContribute(groupId: number, userId: number, list: Contribution[]): void {
    this.assertOn();
    this.mustGroup(groupId);
    this.gate(userId);
    if (list.length === 0) fail(400, "請選要放入的持股");
    const { contributions } = this.checkContributions(userId, list);
    const id = this.db.addRequest(groupId, userId, "contribute", JSON.stringify({ contributions }), this.now() + HOLDING.appTtlMs);
    if (this.controllerOf(groupId) === userId) this.approve(id, userId, true);
  }

  private mustRequest(id: number): HRequestRow {
    const r = this.db.request(id);
    if (!r || r.expires_at <= this.now()) fail(404, "這份申請不存在或已經過期");
    return r!;
  }

  /** 掌權者同意或拒絕；申請人自己拒絕＝撤回 */
  approve(requestId: number, userId: number, accept: boolean, direct = false): void {
    this.assertOn();
    const r = this.mustRequest(requestId);
    const sale = r.kind === "sale" ? (JSON.parse(r.data_json) as SaleData) : null;
    if (!accept && (r.user_id === userId || sale?.to === userId)) {
      this.db.deleteRequest(r.id);
      return;
    }
    if (!direct) this.isControllerOrProxy(r.group_id, userId); // direct 只由 requestCapital 在離線規則成立時內部呼叫
    if (!accept) {
      this.db.deleteRequest(r.id);
      return;
    }
    if (sale) {
      this.db.setRequest(r.id, JSON.stringify({ ...sale, ctrlOk: true }));
      return;
    }
    const g = this.mustGroup(r.group_id);
    const worth = this.valueOf(g.id, "entry");
    if (worth <= 0) fail(409, "集團估值是 0，無法定價");
    const have = this.db.holder(g.id, r.user_id)?.shares ?? 0;
    if (r.kind === "capital") {
      const { amount } = JSON.parse(r.data_json) as { amount: number };
      const shares = Math.floor((amount * g.total_shares) / worth);
      if (shares < 1) fail(400, "這筆錢換不到 1 股");
      const cost = Math.ceil((shares * worth) / g.total_shares);
      if (this.repo.walletOf(r.user_id) < cost) fail(409, "申請人的錢包已經不夠了");
      this.assertCap(g.id, r.user_id, have + shares, g.total_shares + shares);
      this.repo.tx(() => {
        this.repo.addCash(r.user_id, -cost, this.ledger("group_capital", `注資集團「${g.name}」換 ${shares} 股`));
        this.host.addCash(g.id, cost);
        this.db.setTotal(g.id, g.total_shares + shares);
        this.db.setHolder(g.id, r.user_id, have + shares, this.now());
        this.db.deleteRequest(r.id);
      });
    } else {
      const { contributions } = JSON.parse(r.data_json) as { contributions: Contribution[] };
      const { value } = this.checkContributions(r.user_id, contributions);
      const shares = Math.floor((value * g.total_shares) / worth);
      if (shares < 1) fail(400, "這些持股換不到 1 股");
      this.assertCap(g.id, r.user_id, have + shares, g.total_shares + shares);
      this.repo.tx(() => {
        for (const c of contributions) this.moveIntoGroup(g.id, r.user_id, c);
        this.db.setTotal(g.id, g.total_shares + shares);
        this.db.setHolder(g.id, r.user_id, have + shares, this.now());
        this.db.deleteRequest(r.id);
      });
    }
    this.syncMembers(g.id);
  }

  acceptSale(requestId: number, userId: number): void {
    this.assertOn();
    const r = this.mustRequest(requestId);
    const sale = r.kind === "sale" ? (JSON.parse(r.data_json) as SaleData) : null;
    if (!sale || sale.to !== userId) fail(403, "這份出價不是給你的");
    const { shares, price, ctrlOk } = sale!;
    this.gate(userId);
    const g = this.mustGroup(r.group_id);
    const isHolder = !!this.db.holder(g.id, userId);
    if (!isHolder && !ctrlOk) fail(409, "還在等集團掌權者同意");
    const sellerShares = this.db.holder(g.id, r.user_id)?.shares ?? 0;
    if (sellerShares < shares) fail(409, "賣方的股份已經不夠了");
    const have = this.db.holder(g.id, userId)?.shares ?? 0;
    this.assertCap(g.id, userId, have + shares, g.total_shares);
    if (this.repo.walletOf(userId) < price) fail(402, "你的錢包不夠");
    this.repo.tx(() => {
      if (price > 0) {
        this.repo.addCash(userId, -price, this.ledger("share_buy", `買進集團「${g.name}」${shares} 股`));
        this.repo.addCash(r.user_id, price, this.ledger("share_sale", `賣出集團「${g.name}」${shares} 股`));
      }
      this.db.setHolder(g.id, r.user_id, sellerShares - shares);
      this.db.setHolder(g.id, userId, have + shares, this.now());
      this.db.deleteRequest(r.id);
    });
    this.syncMembers(g.id);
  }

  // ───────── 退出與股利 ─────────
  buyback(groupId: number, userId: number, shares: number): number {
    this.db.reconcile(groupId, this.now());
    this.assertOn();
    const g = this.mustGroup(groupId);
    this.gate(userId);
    whole(shares, "股數");
    const me = this.db.holder(groupId, userId);
    if (!me || me.shares < shares) fail(409, "你沒有這麼多股");
    const acquired = me!.acquired_at;
    const blocked = withdrawBlocker(acquired, me!.last_withdraw_at, this.now());
    if (blocked) fail(409, blocked.replace("商場", "集團"));
    if (shares >= g.total_shares) fail(409, "集團至少要留一位股東");
    const price = Math.floor((buybackPrice(shares, this.valueOf(groupId), g.total_shares, this.valueOf(groupId, "nav")) * withdrawDiscount(acquired, this.now())) / BUYBACK_DISCOUNT);
    if (price <= 0) fail(409, "集團估值不足，沒辦法回購");
    if (price > this.host.cash(groupId) * BUYBACK_MAX_CASH_PCT) fail(409, `一次回購最多只能動用集團庫的一半（約 ${yen(Math.floor(this.host.cash(groupId) * BUYBACK_MAX_CASH_PCT))}）`);
    const totalAfter = g.total_shares - shares;
    for (const h of this.db.holders(groupId)) if (h.user_id !== userId) this.assertCap(groupId, h.user_id, h.shares, totalAfter);
    this.repo.tx(() => {
      this.host.addCash(groupId, -price);
      this.repo.addCash(userId, price, this.ledger("buyback", `集團「${g.name}」回購 ${shares} 股`));
      this.db.setHolder(groupId, userId, me!.shares - shares);
      this.db.setLastWithdraw(groupId, userId, this.now());
      this.db.setTotal(groupId, totalAfter);
    });
    this.syncMembers(groupId);
    return price;
  }

  declareDividend(groupId: number, userId: number, amount: number): { paid: number; tax: number } {
    this.assertOn();
    const g = this.mustGroup(groupId);
    this.isControllerOrProxy(groupId, userId);
    if (whole(amount, "金額") < DIVIDEND_MIN) fail(400, `股利一次至少 ${yen(DIVIDEND_MIN)}`);
    if (g.last_dividend_at > 0 && this.now() < g.last_dividend_at + DIVIDEND_COOLDOWN_MS) fail(409, "還在冷卻中，兩次股利之間要隔 2 天（真實時間）");
    sweepEscrow(this.repo, `g:${groupId}`, this.now(), (b) => this.returnEscrow(groupId, b)); // 逾期未領的休眠股利退回集團庫
    const cap = Math.floor(this.host.cash(groupId) * DIVIDEND_MAX_CASH_PCT);
    if (amount > cap) fail(409, `一次最多發集團庫的 30%（目前 ${yen(cap)}）`);
    const split = splitDividend(amount, g.total_shares, this.db.holders(groupId).map((h) => ({ userId: h.user_id, shares: h.shares })));
    if (split.paid <= 0) fail(409, "金額太小，分不到任何一位股東");
    let tax = 0;
    this.repo.tx(() => {
      this.host.addCash(groupId, -split.paid);
      // 長期未上線（≥ 10 天）的股東：股利進託管、回來才能領（docs/group-inactive-holders.md）
      tax = payDividendLines(this.repo, `g:${groupId}`, `集團「${g.name}」`, split.lines, this.now(), (l) => `集團「${g.name}」（稅前 ${l.gross.toLocaleString()}，扣稅 ${l.tax.toLocaleString()}）`).tax;
      this.db.setLastDividend(groupId, this.now());
    });
    return { paid: split.paid, tax };
  }

  /** 逾期未領的託管股利退回集團庫（錢本來就是集團庫付出的） */
  returnEscrow(groupId: number, gross: number): void {
    if (gross > 0) this.host.addCash(groupId, gross);
  }

  // ───────── 授權 ─────────
  setPerm(groupId: number, actorId: number, targetId: number, perm: { ops: PermLevel; fin: PermLevel; opsLimit?: number; finLimit?: number } | null): void {
    this.assertOn();
    this.isController(groupId, actorId);
    if (targetId === actorId) fail(400, "掌權者本來就有全部權限");
    if (!this.db.holder(groupId, targetId)) fail(404, "對方不是集團股東");
    if (!perm) return this.db.setPerm(groupId, targetId, null);
    if (!isPermLevel(perm.ops) || !isPermLevel(perm.fin)) fail(400, "權限等級無效");
    const lim = (v: number | undefined, d: number) => (v === undefined ? d : Number.isFinite(v) && v >= 0 && v <= LIMIT_MAX ? Math.round(v) : fail(400, "額度無效"));
    this.db.setPerm(groupId, targetId, { ops: perm.ops, fin: perm.fin, opsLimit: lim(perm.opsLimit, DEFAULT_LIMIT.ops), finLimit: lim(perm.finLimit, DEFAULT_LIMIT.fin) });
  }
}
