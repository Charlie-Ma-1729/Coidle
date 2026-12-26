// 特許商品競拍的伺服器流程（docs/government-tenders.md）：記納稅額、分組、收密封出價（全額圈存）、開標、發特許。
import {
  AUCTION,
  BID_TIERS,
  CATEGORY_BY_ID,
  GOV_FEATURE,
  LICENSE_BY_ID,
  LICENSE_GOODS,
  POLICIES,
  POLICY_MONEY,
  fiscalBand,
  fiscalIndex,
  quarterPolicies,
  type PolicyId,
  BID_TIER_LABEL,
  bidTiers,
  dayOfTick,
  govDayInQuarter,
  govQuarterOf,
  govQuarterStart,
  licenseProfit,
  npcBid,
  openBids,
  reservePrice,
  tierSlots,
  timeInfo,
  TICKS_PER_DAY,
  type BidTier,
  type GovView,
  type LicenseGood,
  type MallState,
} from "@coidle/shared";
import { h32 } from "@coidle/shared";
import type { Repo } from "../db/repo";
import { addLog } from "../sim/state";

export interface GovHost {
  serverTick(): number;
  now(): number;
  peek(mallId: number): MallState;
  mutate(mallId: number, fn: (s: MallState) => void): void;
  controllingGroup(mallId: number): number | null;
  /** 參加競拍的玩家商場（不含測試商場與集團本部） */
  mallIds(): number[];
}

export class GovError extends Error {}

const BOND_DAYS = AUCTION.quarterDays;

interface QuarterData {
  tiers: Record<string, BidTier>;
  /** good → tier → 底價 */
  reserves: Record<string, Record<BidTier, number>>;
  /** good → tier → 名額 */
  slots: Record<string, Record<BidTier, number>>;
}

export class GovService {
  /** 這一季已經確認收過政策的商場（避免每次排程都掃一遍） */
  private told = { quarter: -1, malls: new Set<number>() };

  constructor(
    private readonly repo: Repo,
    private readonly host: GovHost,
  ) {}

  private day(): number {
    return dayOfTick(this.host.serverTick());
  }

  private bidderOf(mallId: number): string {
    const g = this.host.controllingGroup(mallId);
    return g === null ? `m${mallId}` : `g${g}`;
  }

  /** 這一季的月份（季初那天）決定季節限定商品開不開 */
  private openThisQuarter(good: LicenseGood, quarter: number): boolean {
    if (!good.months) return true;
    const start = govQuarterStart(quarter);
    const tick = this.host.serverTick() + (start - this.day()) * TICKS_PER_DAY;
    return good.months.includes(timeInfo(tick).month);
  }

  private shopsFor(s: MallState, good: LicenseGood) {
    return s.shops.filter((x) => x.category === good.category && x.mode === "direct");
  }

  /** 第一次用到某一季時算好分組、名額與底價，之後不再變 */
  private quarterData(quarter: number): QuarterData {
    const saved = this.repo.govQuarter(quarter);
    if (saved) return JSON.parse(saved) as QuarterData;
    const malls = this.host.mallIds().map((id) => ({ id, key: this.bidderOf(id), s: this.host.peek(id) }));
    const paid = new Map<string, number>(malls.map((m) => [m.key, 0]));
    for (const m of malls) paid.set(m.key, paid.get(m.key)! + this.repo.govTaxSum(m.id, quarter - 4, quarter - 1));
    const tiers = bidTiers(paid);
    const data: QuarterData = { tiers: Object.fromEntries(tiers), reserves: {}, slots: {} };
    const before = this.repo.govQuarter(quarter - 1);
    const unsold = new Set(before ? this.repo.govUnsold(quarter - 1) : []);
    for (const good of LICENSE_GOODS) {
      const price = CATEGORY_BY_ID[good.category]!.refPrice;
      const eligible = malls.filter((m) => this.shopsFor(m.s, good).length > 0);
      data.slots[good.id] = tierSlots(good, eligible.length, quarter);
      const estimate = licenseProfit(good, price, AUCTION.defaultDailyGroups);
      data.reserves[good.id] = Object.fromEntries(
        BID_TIERS.map((t) => {
          const profits = eligible.filter((m) => tiers.get(m.key) === t).map(() => estimate);
          return [t, reservePrice(profits.length ? profits : [estimate], unsold.has(`${good.id}:${t}`))];
        }),
      ) as Record<BidTier, number>;
    }
    this.repo.saveGovQuarter(quarter, JSON.stringify(data));
    return data;
  }

  private tierOf(data: QuarterData, mallId: number): BidTier {
    return data.tiers[this.bidderOf(mallId)] ?? "new";
  }

  view(mallId: number, userId: number): GovView {
    const day = this.day();
    const quarter = govQuarterOf(day);
    const inQuarter = govDayInQuarter(day);
    const data = this.quarterData(quarter);
    const tier = this.tierOf(data, mallId);
    const s = this.host.peek(mallId);
    const bids = this.repo.govBidsOfMall(mallId, quarter);
    const goods = LICENSE_GOODS.filter((g) => this.shopsFor(s, g).length > 0 && this.openThisQuarter(g, quarter)).map((g) => {
      const bid = bids.find((b) => b.good === g.id);
      return {
        id: g.id,
        name: g.name,
        basis: g.basis,
        kind: g.kind,
        category: CATEGORY_BY_ID[g.category]!.name,
        slots: data.slots[g.id]?.[tier] ?? 0,
        reserve: data.reserves[g.id]?.[tier] ?? 0,
        estimate: licenseProfit(g, CATEGORY_BY_ID[g.category]!.refPrice, AUCTION.defaultDailyGroups),
        bid: bid ? { amount: bid.amount, status: bid.status, paid: bid.paid } : null,
      };
    });
    const held = (s.licenses ?? [])
      .filter((h) => h.until >= day && LICENSE_BY_ID[h.good])
      .map((h) => {
        const g = LICENSE_BY_ID[h.good]!;
        return { good: h.good, name: g.name, shopId: h.shopId, shops: this.shopsFor(s, g).map((x) => ({ id: x.id, name: x.name })), startsIn: Math.max(0, h.from - day), daysLeft: h.until - Math.max(day, h.from) + 1, earned: h.earned ?? 0 };
      });
    return {
      enabled: GOV_FEATURE.enabled,
      day: inQuarter,
      bidding: inQuarter <= AUCTION.lastBidDay,
      lastBidDay: AUCTION.lastBidDay,
      openDay: AUCTION.openDay,
      nextQuarterIn: AUCTION.quarterDays - inQuarter + 1,
      tier,
      tierLabel: BID_TIER_LABEL[tier],
      funds: s.funds,
      goods,
      held,
      policies: this.policies(quarter).map((id) => ({ id, name: POLICIES[id].name, reason: POLICIES[id].reason, mine: POLICIES[id].mine, amount: this.money(mallId, id, quarter) })),
      bonds: {
        open: this.policies(quarter).includes("bond"),
        rate: POLICY_MONEY.bondRate,
        min: POLICY_MONEY.bondMin,
        wallet: this.repo.walletOf(userId),
        mine: this.repo.govBondsOf(userId).map((b) => ({ amount: b.amount, daysLeft: b.due_day - day })),
      },
    };
  }

  /** 從商場資金圈存（正數）或退還（負數）；視同費用入帳 */
  private move(mallId: number, amount: number, note?: string): void {
    this.host.mutate(mallId, (s) => {
      if (amount > 0 && s.funds < amount) throw new GovError("商場資金不足");
      s.funds -= amount;
      s.today.purchases += amount;
      if (note) addLog(s, "info", note);
    });
  }

  bid(mallId: number, userId: number, goodId: string, amount: number): void {
    const day = this.day();
    const quarter = govQuarterOf(day);
    const good = LICENSE_BY_ID[goodId];
    if (!good || !this.openThisQuarter(good, quarter)) throw new GovError("這一季沒有這個案件");
    if (govDayInQuarter(day) > AUCTION.lastBidDay) throw new GovError("本季出價期已經結束");
    if (!Number.isInteger(amount) || amount <= 0 || amount > 1e12) throw new GovError("金額不正確");
    if (!this.host.mallIds().includes(mallId)) throw new GovError("這座商場不能參加競拍");
    const s = this.host.peek(mallId);
    if (this.shopsFor(s, good).length === 0) throw new GovError(`要有自營的${CATEGORY_BY_ID[good.category]!.name}才能投`);
    const data = this.quarterData(quarter);
    const tier = this.tierOf(data, mallId);
    if ((data.slots[goodId]?.[tier] ?? 0) <= 0) throw new GovError("你這一組本季沒有這個商品的名額");
    if (amount < (data.reserves[goodId]?.[tier] ?? 0)) throw new GovError("低於底價");
    const bidder = this.bidderOf(mallId);
    const prev = this.repo.govBid(quarter, goodId, bidder);
    if (prev && prev.mall_id !== mallId) throw new GovError("同一個集團在同一案只能出一個價");
    const nextFrom = govQuarterStart(quarter) + AUCTION.effectiveDay - 1;
    const holding = new Set((s.licenses ?? []).filter((h) => h.until >= nextFrom && h.good !== goodId).map((h) => h.good));
    for (const b of this.repo.govBidsOfMall(mallId, quarter)) if (b.good !== goodId && b.status === "open") holding.add(b.good);
    if (holding.size >= AUCTION.perMallMax) throw new GovError(`一座商場最多同時持有 ${AUCTION.perMallMax} 種特許商品`);
    this.move(mallId, amount - (prev?.amount ?? 0));
    this.repo.saveGovBid(quarter, goodId, bidder, mallId, userId, tier, amount);
  }

  withdraw(mallId: number, goodId: string): void {
    const day = this.day();
    const quarter = govQuarterOf(day);
    if (govDayInQuarter(day) > AUCTION.lastBidDay) throw new GovError("本季出價期已經結束");
    const bidder = this.bidderOf(mallId);
    const prev = this.repo.govBid(quarter, goodId, bidder);
    if (!prev || prev.mall_id !== mallId) throw new GovError("沒有出價紀錄");
    this.repo.deleteGovBid(quarter, goodId, bidder);
    this.move(mallId, -prev.amount);
  }

  setShop(mallId: number, goodId: string, shopId: string): void {
    const good = LICENSE_BY_ID[goodId];
    this.host.mutate(mallId, (s) => {
      const held = s.licenses?.find((h) => h.good === goodId && h.until >= this.day());
      if (!good || !held) throw new GovError("沒有這項特許");
      if (!this.shopsFor(s, good).some((x) => x.id === shopId)) throw new GovError("這家店不能賣這項商品");
      held.shopId = shopId;
    });
  }

  /** 本季政策：由上一季的稅收決定，第一次用到時定下來 */
  private policies(quarter: number): PolicyId[] {
    const saved = this.repo.govPolicy(quarter);
    if (saved) return JSON.parse(saved.ids) as PolicyId[];
    const index = fiscalIndex(this.repo.govTaxTotal(quarter - 1), [2, 3, 4, 5].map((n) => this.repo.govTaxTotal(quarter - n)));
    const band = fiscalBand(index);
    const ids = quarterPolicies(band, quarter);
    this.repo.saveGovPolicy(quarter, band, JSON.stringify(ids));
    return ids;
  }

  private averageTax(mallId: number, quarter: number): number {
    return this.repo.govTaxSum(mallId, quarter - 4, quarter - 1) / 4;
  }

  private money(mallId: number, id: PolicyId, quarter: number): number {
    const rate = id === "refund" ? POLICY_MONEY.refundRate : id === "subsidy" ? POLICY_MONEY.subsidyRate : 0;
    return Math.round(this.averageTax(mallId, quarter) * rate);
  }

  /** 把本季政策送到每座商場（每座一次），支援金同一時間發給活躍的個人 */
  private announce(quarter: number): void {
    const ids = this.policies(quarter);
    const from = govQuarterStart(quarter);
    let first = false;
    if (this.told.quarter !== quarter) this.told = { quarter, malls: new Set() };
    for (const mallId of this.host.mallIds()) {
      if (this.told.malls.has(mallId)) continue;
      this.told.malls.add(mallId);
      if (this.host.peek(mallId).govSeen === quarter) continue;
      first = true;
      this.host.mutate(mallId, (s) => {
        s.govSeen = quarter;
        s.govFx = ids.flatMap((id) => {
          const p = POLICIES[id];
          return p.traffic ? [{ id, from, until: from + p.days! - 1, traffic: p.traffic }] : [];
        });
        for (const id of ids) {
          if (id === "routine") continue;
          const amount = this.money(mallId, id, quarter);
          s.funds += amount;
          addLog(s, "info", `🏛️ ${POLICIES[id].name}（${POLICIES[id].reason}）：${POLICIES[id].mine}${amount ? ` ¥${amount.toLocaleString("en-US")}` : ""}。`);
        }
      });
    }
    // 支援金：以「這一季第一次公告」為準，只發一次
    if (first && ids.includes("handout") && !this.repo.getMeta(`gov_handout_${quarter}`)) {
      this.repo.setMeta(`gov_handout_${quarter}`, "1");
      const now = this.host.now();
      for (const userId of this.repo.activeHolders(now - POLICY_MONEY.activeRealDays * 86_400_000)) {
        this.repo.addCash(userId, POLICY_MONEY.handoutCash, { kind: "gov_handout", note: "普發生活支援金", at: now });
      }
    }
  }

  buyBond(userId: number, amount: number): void {
    const quarter = govQuarterOf(this.day());
    if (!this.policies(quarter).includes("bond")) throw new GovError("本季沒有發行公債");
    if (!Number.isInteger(amount) || amount < POLICY_MONEY.bondMin) throw new GovError(`公債最少買 ¥${POLICY_MONEY.bondMin.toLocaleString("en-US")}`);
    const held = this.repo.govBondsOf(userId).reduce((a, b) => a + b.amount, 0);
    if (held + amount > POLICY_MONEY.bondMaxPerUser) throw new GovError("超過每人可持有的公債上限");
    if (this.repo.walletOf(userId) < amount) throw new GovError("錢包現金不足");
    this.repo.addCash(userId, -amount, { kind: "gov_bond", note: "公債", at: this.host.now() });
    this.repo.buyGovBond(userId, quarter, amount, this.day() + BOND_DAYS);
  }

  private payBonds(): void {
    for (const b of this.repo.govBondsDue(this.day())) {
      this.repo.payGovBond(b.id);
      this.repo.addCash(b.user_id, Math.round(b.amount * (1 + POLICY_MONEY.bondRate)), { kind: "gov_bond_pay", note: "公債到期", at: this.host.now() });
    }
  }

  /** 排程：季初公告政策、公債到期、開標日開標 */
  tick(): void {
    if (!GOV_FEATURE.enabled) return;
    const day = this.day();
    const current = govQuarterOf(day);
    this.announce(current);
    this.payBonds();
    for (const quarter of this.repo.govOpenQuarters()) {
      if (quarter < current || (quarter === current && govDayInQuarter(day) >= AUCTION.openDay)) this.resolve(quarter);
    }
  }

  private resolve(quarter: number): void {
    const data = this.quarterData(quarter);
    const all = this.repo.govBidsOfQuarter(quarter).filter((b) => b.status === "open");
    const from = govQuarterStart(quarter) + AUCTION.effectiveDay - 1;
    const until = from + AUCTION.quarterDays - 1;
    for (const good of LICENSE_GOODS) {
      for (const tier of BID_TIERS) {
        const bids = all.filter((b) => b.good === good.id && b.tier === tier);
        if (bids.length === 0) continue;
        const reserve = data.reserves[good.id]![tier];
        const seed = h32(h32(quarter, LICENSE_GOODS.indexOf(good)), BID_TIERS.indexOf(tier));
        const npcs = Array.from({ length: Math.max(0, AUCTION.npcFillBelow - bids.length) }, (_, i) => ({ bidder: `npc${i}`, amount: npcBid(reserve, h32(seed, i + 1)) }));
        const { winners, price } = openBids([...bids.map((b) => ({ bidder: b.bidder, amount: b.amount })), ...npcs], data.slots[good.id]![tier], reserve, seed);
        for (const b of bids) {
          const won = winners.includes(b.bidder);
          this.repo.settleGovBid(quarter, good.id, b.bidder, won ? "won" : "lost", won ? price : 0);
          this.host.mutate(b.mall_id, (s) => {
            const back = won ? b.amount - price : b.amount;
            s.funds += back;
            s.today.purchases -= back;
            if (!won) return addLog(s, "info", `📜 「${good.name}」特許沒有得標，出價金已退回。`);
            const rest = (s.licenses ?? []).filter((h) => h.until >= from - AUCTION.quarterDays && !(h.good === good.id && h.from === from));
            const old = rest.find((h) => h.good === good.id);
            rest.push({ good: good.id, shopId: old?.shopId ?? this.shopsFor(s, good)[0]?.id ?? null, from, until });
            s.licenses = rest;
            addLog(s, "info", `📜 得標「${good.name}」特許，得標價 ¥${price.toLocaleString("en-US")}。`);
          });
        }
      }
    }
    this.repo.closeGovQuarter(quarter);
  }
}
