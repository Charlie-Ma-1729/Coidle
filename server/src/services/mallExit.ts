// 商場的休館、營業權讓渡與撤店（規則在 shared/src/game/site/exit.ts）。
import {
  EXIT, INITIAL_SHARES, TICKS_PER_DAY, ageDays, billOutstanding, closureQuote, dailyWages, dayOfTick, goodwillValue, npcBuyBid, profitAverage, recessDailyCost, saleBand, siteMonthlyRent, siteRentScale, stationById, workingCapital,
  type ExitView, type ListingView, type MallState,
} from "@coidle/shared";
import type { Repo } from "../db/repo";
import { ServiceError } from "./errors";

export interface MallExitHost {
  repo: Repo;
  sync(mallId: number): MallState;
  mutate(mallId: number, fn: (s: MallState) => void): void;
  assertAuthority(mallId: number, userId: number, what: string): void;
  assertCanInteract(mallId: number): void;
  serverTick(): number;
  log(mallId: number, text: string): void;
  /** 股權交易門檻（擋分身互送錢）；null＝可以 */
  userBlocker(userId: number): string | null;
  controlledGroups(userId: number): { id: number; name: string; treasury: number }[];
  mail(mallId: number, amount: number, label: string): void;
  groupsOfMall(mallId: number): number[];
  controllerOf(groupId: number): number | null;
  hqOfGroup(groupId: number): number | null;
  groupTreasury(groupId: number): number;
  addGroupTreasury(groupId: number, delta: number): void;
  addGroupMall(groupId: number, mallId: number): void;
  /** 把一筆錢按持股分給這座商場的股東（個人、公司、集團） */
  distribute(mallId: number, amount: number, what: string): void;
  /** 清掉所有成員、持股與出價 */
  clearOwners(mallId: number): void;
  removeMall(mallId: number): void;
}

interface Listing {
  mall_id: number;
  price: number;
  keep_land: number;
  created_tick: number;
  expires_tick: number;
}
interface Offer {
  id: number;
  mall_id: number;
  user_id: number | null;
  group_id: number | null;
  price: number;
  visible_tick: number;
}

/** 決定性亂數（同一次掛牌重算結果相同） */
const roll = (a: number, b: number, c: number): number => {
  const x = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453;
  return x - Math.floor(x);
};

export class MallExit {
  constructor(private host: MallExitHost) {}

  private get db() {
    return this.host.repo.db;
  }
  private listing(mallId: number): Listing | undefined {
    const l = this.db.prepare("SELECT * FROM mall_listings WHERE mall_id = ?").get(mallId) as Listing | undefined;
    return l && l.expires_tick > this.host.serverTick() ? l : undefined;
  }
  private drop(mallId: number): void {
    this.db.prepare("DELETE FROM mall_offers WHERE mall_id = ?").run(mallId);
    this.db.prepare("DELETE FROM mall_listings WHERE mall_id = ?").run(mallId);
  }
  private offers(mallId: number): Offer[] {
    return this.db.prepare("SELECT * FROM mall_offers WHERE mall_id = ? AND visible_tick <= ? ORDER BY price DESC, id").all(mallId, this.host.serverTick()) as unknown as Offer[];
  }
  private offerName(o: Offer): string {
    if (o.group_id !== null) return this.host.repo.mallById(this.host.hqOfGroup(o.group_id) ?? 0)?.name ?? "某集團";
    if (o.user_id !== null) return this.host.repo.userById(o.user_id)?.display_name ?? "某玩家";
    return "流通業者";
  }
  private age(mallId: number): number {
    const row = this.host.repo.mallById(mallId)!;
    return ageDays(this.host.serverTick(), this.host.repo.serverTick(row.created_at));
  }
  private debts(s: MallState): { bills: number; loans: number } {
    return { bills: s.tax.bills.reduce((a, b) => a + billOutstanding(b), 0), loans: (s.finance?.loans ?? []).reduce((a, l) => a + l.outstanding, 0) };
  }
  private blocked(mallId: number, s: MallState): string | null {
    if (this.host.repo.groupOfHq(mallId) !== null) return "集團本部不能出讓或撤店";
    if (this.host.repo.isSandbox(mallId)) return "測試商場不能出讓或撤店";
    if (s.insolvency) return "破產程序進行中";
    if (s.finance?.restructure) return "重整期間不能出讓或撤店";
    if ((s.finance?.peer ?? []).some((l) => l.outstanding > 0)) return "先還清向玩家金融業借的款";
    if (s.group || Object.keys(s.ventures ?? {}).length > 0) return "這座商場還掛著集團事業，先撤掉";
    if ((s.reit?.units ?? 0) > 0) return "先買回證券化（REIT）的資產";
    if ((s.holdMark ?? 0) > 0) return "先賣掉商場持有的股票";
    return null;
  }
  private needsVote(mallId: number): boolean {
    return this.host.repo.holdingsOfMall(mallId).length > 1;
  }

  view(mallId: number): ExitView {
    const s = this.host.sync(mallId);
    const value = goodwillValue(s);
    const d = this.debts(s);
    const l = this.listing(mallId);
    const r = s.recess;
    return {
      recess: r
        ? {
            keepStaff: r.keepStaff,
            days: ageDays(s.tick, r.since),
            canReopen: r.reopenAt === undefined && ageDays(s.tick, r.since) >= EXIT.recessMinDays,
            reopening: r.reopenAt === undefined ? null : Math.max(1, Math.ceil((r.reopenAt - s.tick) / TICKS_PER_DAY)),
            dailyCost: recessDailyCost(s),
          }
        : null,
      value,
      band: saleBand(value),
      ageDays: this.age(mallId),
      blocked: this.blocked(mallId, s),
      needsVote: this.needsVote(mallId),
      closure: closureQuote(s, d.bills, d.loans),
      listing: l
        ? {
            price: l.price,
            daysLeft: Math.ceil((l.expires_tick - this.host.serverTick()) / TICKS_PER_DAY),
            keepLand: !!l.keep_land,
            offers: this.offers(mallId).map((o) => ({ id: o.id, from: this.offerName(o), price: o.price })),
          }
        : null,
      ownLand: !!s.site?.owned,
    };
  }

  market(): ListingView[] {
    const now = this.host.serverTick();
    const rows = this.db.prepare("SELECT * FROM mall_listings WHERE expires_tick > ? ORDER BY created_tick DESC").all(now) as unknown as Listing[];
    return rows.map((l) => {
      const s = this.host.sync(l.mall_id);
      return {
        mallId: l.mall_id,
        name: this.host.repo.mallById(l.mall_id)!.name,
        station: stationById(s.site?.station)?.name ?? "",
        price: l.price,
        value: goodwillValue(s),
        working: workingCapital(s),
        avgProfit: Math.round(profitAverage(s)),
        daysLeft: Math.ceil((l.expires_tick - now) / TICKS_PER_DAY),
        land: this.landInSale(s, l),
      };
    });
  }

  private landInSale(s: MallState, l: Pick<Listing, "keep_land">): number {
    return s.site?.owned && !l.keep_land ? (s.site.landPrice ?? 0) : 0;
  }

  /** 這位玩家能代表出價的集團 */
  buyers(userId: number): { id: number; name: string; treasury: number }[] {
    return this.host.controlledGroups(userId);
  }

  startRecess(mallId: number, userId: number, keepStaff: boolean): void {
    this.host.assertAuthority(mallId, userId, "讓商場休館");
    this.host.assertCanInteract(mallId);
    const s = this.host.sync(mallId);
    if (this.host.repo.groupOfHq(mallId) !== null) throw new ServiceError(409, "集團本部不能休館");
    if (s.recess) throw new ServiceError(409, "已經在休館了");
    if (s.insolvency) throw new ServiceError(409, "破產程序進行中");
    const pay = keepStaff ? 0 : Math.round(dailyWages(s) * EXIT.severanceDays);
    if (s.funds < pay) throw new ServiceError(402, `資遣要付 ¥${pay.toLocaleString("en-US")}，商場資金不足`);
    this.host.mutate(mallId, (m) => {
      m.funds -= pay;
      m.today.repairs += pay;
      m.recess = { since: m.tick, keepStaff };
    });
    this.host.log(mallId, keepStaff ? "商場開始休館（員工留用）" : `商場開始休館（資遣員工，支付 ¥${pay.toLocaleString("en-US")}）`);
  }

  reopen(mallId: number, userId: number): void {
    this.host.assertAuthority(mallId, userId, "重新開館");
    this.host.assertCanInteract(mallId);
    const s = this.host.sync(mallId);
    const r = s.recess;
    if (!r) throw new ServiceError(409, "沒有在休館");
    if (r.reopenAt !== undefined) throw new ServiceError(409, "已經在準備重開了");
    const left = EXIT.recessMinDays - ageDays(s.tick, r.since);
    if (left > 0) throw new ServiceError(409, `休館至少 ${EXIT.recessMinDays} 天，還要 ${left} 天`);
    const pay = r.keepStaff ? 0 : Math.round(dailyWages(s) * EXIT.rehireDays);
    if (s.funds < pay) throw new ServiceError(402, `重新招募要 ¥${pay.toLocaleString("en-US")}，商場資金不足`);
    this.host.mutate(mallId, (m) => {
      m.funds -= pay;
      m.today.repairs += pay;
      m.recess!.reopenAt = m.tick + EXIT.reopenDays * TICKS_PER_DAY;
    });
    this.host.log(mallId, `商場開始準備重開（${EXIT.reopenDays} 天後開門）`);
  }

  /** byVote＝股東會已通過（不再檢查掌權者） */
  list(mallId: number, userId: number, price: number, keepLand: boolean, byVote = false): void {
    if (!byVote) this.assertDecide(mallId, userId, "出讓商場");
    this.host.assertCanInteract(mallId);
    const s = this.host.sync(mallId);
    const why = this.blocked(mallId, s);
    if (why) throw new ServiceError(409, why);
    if (this.listing(mallId)) throw new ServiceError(409, "已經在掛牌了");
    const age = this.age(mallId);
    if (age < EXIT.saleMinAgeDays) throw new ServiceError(409, `開幕滿 ${EXIT.saleMinAgeDays} 天才能出讓（還要 ${EXIT.saleMinAgeDays - age} 天）`);
    const [lo, hi] = saleBand(goodwillValue(s));
    if (!Number.isInteger(price) || price < lo || price > hi) throw new ServiceError(400, `開價要在 ${lo.toLocaleString("en-US")}–${hi.toLocaleString("en-US")} 之間`);
    const now = this.host.serverTick();
    this.drop(mallId);
    this.db.prepare("INSERT INTO mall_listings (mall_id, price, keep_land, created_tick, expires_tick) VALUES (?, ?, ?, ?, ?)").run(mallId, price, keepLand && s.site?.owned && this.host.groupsOfMall(mallId).length > 0 ? 1 : 0, now, now + EXIT.listDays * TICKS_PER_DAY);
    const npc = npcBuyBid(s, [roll(mallId, now, 1), roll(mallId, now, 2), roll(mallId, now, 3)]);
    if (npc) this.db.prepare("INSERT INTO mall_offers (mall_id, user_id, group_id, price, visible_tick) VALUES (?, NULL, NULL, ?, ?)").run(mallId, Math.min(price, npc.price), now + npc.days * TICKS_PER_DAY);
    this.host.log(mallId, `商場掛牌出讓營業權，開價 ¥${price.toLocaleString("en-US")}`);
  }

  private assertUser(userId: number): void {
    const why = this.host.userBlocker(userId);
    if (why) throw new ServiceError(403, why);
  }

  private assertDecide(mallId: number, userId: number, what: string): void {
    this.host.assertAuthority(mallId, userId, what);
    if (this.needsVote(mallId)) throw new ServiceError(409, "股東不只一位：要到股東會提案，三分之二同意才行");
  }

  unlist(mallId: number, userId: number): void {
    this.host.assertAuthority(mallId, userId, "取消出讓");
    this.drop(mallId);
    this.host.log(mallId, "取消出讓掛牌");
  }

  offer(userId: number, mallId: number, price: number, groupId: number | null): void {
    const l = this.listing(mallId);
    if (!l) throw new ServiceError(404, "這座商場沒有在出讓");
    const s = this.host.sync(mallId);
    const [lo, hi] = saleBand(goodwillValue(s));
    if (!Number.isInteger(price) || price < lo || price > hi) throw new ServiceError(400, `出價要在 ${lo.toLocaleString("en-US")}–${hi.toLocaleString("en-US")} 之間`);
    const need = price + this.landInSale(s, l) + workingCapital(s);
    this.assertUser(userId);
    if (this.host.repo.member(mallId, userId) || this.host.repo.sharesOf(mallId, userId) > 0) throw new ServiceError(409, "這本來就是你的商場");
    if (groupId !== null) {
      if (this.host.controllerOf(groupId) !== userId) throw new ServiceError(403, "只有集團掌權者可以代表集團出價");
      if (this.host.groupsOfMall(mallId).includes(groupId)) throw new ServiceError(409, "這本來就是你們的商場");
      if (this.host.groupTreasury(groupId) < need) throw new ServiceError(402, `集團庫要有 ¥${need.toLocaleString("en-US")}（含周轉金）`);
    } else {
      if (this.host.repo.walletOf(userId) < need) throw new ServiceError(402, `錢包要有 ¥${need.toLocaleString("en-US")}（含周轉金）`);
    }
    this.db.prepare("DELETE FROM mall_offers WHERE mall_id = ? AND user_id = ?").run(mallId, userId);
    this.db.prepare("INSERT INTO mall_offers (mall_id, user_id, group_id, price, visible_tick) VALUES (?, ?, ?, ?, ?)").run(mallId, userId, groupId, price, this.host.serverTick());
    this.host.log(mallId, `收到一筆出價 ¥${price.toLocaleString("en-US")}`);
  }

  accept(mallId: number, userId: number, offerId: number): void {
    this.host.assertAuthority(mallId, userId, "成交");
    this.assertUser(userId);
    this.host.assertCanInteract(mallId);
    const l = this.listing(mallId);
    const o = this.offers(mallId).find((x) => x.id === offerId);
    if (!l || !o) throw new ServiceError(404, "這筆出價已經不在了");
    const s = this.host.sync(mallId);
    const why = this.blocked(mallId, s);
    if (why) throw new ServiceError(409, why);
    const land = this.landInSale(s, l);
    const working = workingCapital(s);
    const d = this.debts(s);
    const proceeds = Math.floor(o.price + land + s.funds - d.bills - d.loans);
    if (proceeds < 0) throw new ServiceError(409, "成交價還不夠付清帳單與借款");
    const sellerGroups = this.host.groupsOfMall(mallId);
    const landlord = l.keep_land && sellerGroups.length > 0 ? this.host.hqOfGroup(sellerGroups[0]!) : null;
    this.host.repo.tx(() => {
      const need = o.price + land + working;
      if (o.group_id !== null) {
        if (this.host.groupTreasury(o.group_id) < need) throw new ServiceError(409, "買方現在付不出來");
        this.host.addGroupTreasury(o.group_id, -need);
      } else if (o.user_id !== null) {
        if (this.host.repo.walletOf(o.user_id) < need) throw new ServiceError(409, "買方現在付不出來");
        this.host.repo.addCash(o.user_id, -need, { kind: "share_buy", note: `受讓「${this.host.repo.mallById(mallId)!.name}」`, at: Date.now() });
      }
      this.host.distribute(mallId, proceeds, "營業權讓渡款");
      this.host.mutate(mallId, (m) => {
        m.funds = working;
        m.tax.bills = m.tax.bills.filter((b) => billOutstanding(b) === 0);
        if (m.finance) m.finance.loans = [];
        if (m.site && landlord !== null) {
          delete m.site.owned;
          delete m.site.landPrice;
          m.site.landlord = landlord;
        }
      });
      this.drop(mallId);
      this.host.clearOwners(mallId);
      if (o.group_id !== null) {
        this.host.addGroupMall(o.group_id, mallId);
      } else if (o.user_id !== null) {
        this.host.repo.addMember(mallId, o.user_id, "gm", true, Date.now());
        this.host.repo.setAllShares(mallId, o.user_id, INITIAL_SHARES);
        this.host.repo.bumpFounded(o.user_id);
      }
    });
    this.host.log(mallId, `營業權以 ¥${o.price.toLocaleString("en-US")} 讓渡給${this.offerName(o)}`);
  }

  /** 撤店退租：付清欠款後把剩下的錢分給股東，車站名額空出來 */
  close(mallId: number, userId: number, byVote = false): number {
    if (!byVote) this.assertDecide(mallId, userId, "撤店退租");
    this.assertUser(userId);
    this.host.assertCanInteract(mallId);
    const s = this.host.sync(mallId);
    const why = this.blocked(mallId, s);
    if (why) throw new ServiceError(409, why);
    const d = this.debts(s);
    const q = closureQuote(s, d.bills, d.loans);
    if (q.net < 0) throw new ServiceError(402, `撤店還差 ¥${(-q.net).toLocaleString("en-US")}，先補足資金`);
    this.host.repo.tx(() => {
      this.host.distribute(mallId, q.net, "撤店清算款");
      this.drop(mallId);
      this.host.clearOwners(mallId);
      this.host.removeMall(mallId);
    });
    return q.net;
  }

  /** 每個遊戲月：轉讓時留下土地的集團收地租 */
  chargeRent(): void {
    const month = Math.floor(dayOfTick(this.host.serverTick()) / 30);
    for (const row of this.host.repo.allSites()) {
      const s = this.host.sync(row.mallId);
      const hq = s.site?.landlord;
      if (hq === undefined || s.site!.rentMonth === month) continue;
      const first = s.site!.rentMonth === undefined;
      this.host.mutate(row.mallId, (m) => void (m.site!.rentMonth = month));
      const st = stationById(row.station);
      if (first || !st || !this.host.repo.mallById(hq)) continue;
      const rent = siteMonthlyRent(siteRentScale(s.level), st, dayOfTick(s.tick), s.site!.crowd ?? 0);
      if (rent > 0) this.host.mail(hq, rent, `${st.name}站土地的地租收入`);
    }
  }
}
