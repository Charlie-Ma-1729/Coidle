// 特許商品競拍的伺服器流程（docs/government-tenders.md）：記納稅額、分組、收密封出價（全額圈存）、開標、發特許。
import {
  AUCTION,
  BID_TIERS,
  CATEGORY_BY_ID,
  GOV_FEATURE,
  LICENSE_BY_ID,
  LICENSE_GOODS,
  CASE_BY_ID,
  CASE_LABEL,
  CASE_LIMIT,
  COMMISSIONS,
  CERTS,
  PREFS,
  GEO_PREF_BY_ID,
  stationById,
  buildState,
  taxPortion,
  CONSUMPTION_STANDARD,
  POLICIES,
  quarterCases,
  type CaseDef,
  POLICY_MONEY,
  fiscalBand,
  mergeTaxRec,
  lotteryCases,
  registerFiscalBands,
  type FiscalBand,
  type TaxRec,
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
  type PrefId
} from "@coidle/shared";
import { h32 } from "@coidle/shared";
import type { Repo } from "../db/repo";
import { addLog } from "../sim/state";
import { govMoney, govPay } from "../sim/gov";
import { addBrand } from "../sim/groupReview";

export interface GovHost {
  serverTick(): number;
  now(): number;
  peek(mallId: number): MallState;
  mutate(mallId: number, fn: (s: MallState) => void): void;
  controllingGroup(mallId: number): number | null;
  /** 參加競拍的玩家商場與集團本部（不含測試商場） */
  mallIds(): number[];
  mallName(mallId: number): string;
  groupName(groupId: number): string | undefined;
  /** 集團本部的狀態 id；沒有本部＝null */
  hqOf(groupId: number): number | null;
}

/** 47 都道府県以外的日本領土（台灣不適用日本的地方政策） */
const OUTER_GOV: Record<string, string> = { karafuto: "樺太県", nanyo: "南洋県" };

export class GovError extends Error {}

const BOND_DAYS = AUCTION.quarterDays;

/** 含稅營收扣掉消費稅之後 */
const afterTax = (gross: number): number => Math.round(gross - taxPortion(gross, CONSUMPTION_STANDARD));

/** 這座商場該業態的自營店一天大約幾組客人（取最好的一家；沒有紀錄的新店用預設值） */
export function dailyGroups(s: MallState, category: string): number {
  const reports = s.reports.slice(-14).filter((r) => r.units > 0);
  const best = new Map<string, number>();
  const mine = new Set(s.shops.filter((x) => x.category === category && x.mode === "direct").map((x) => x.id));
  for (const r of reports) {
    for (const shop of r.shops) if (mine.has(shop.id)) best.set(shop.id, (best.get(shop.id) ?? 0) + (shop.units * (r.groups / r.units)) / reports.length);
  }
  return best.size ? Math.max(1, Math.round(Math.max(...best.values()))) : AUCTION.defaultDailyGroups;
}

/** 案件的一句說明 */
const caseNote = (c: CaseDef): string => {
  const yen = (n: number) => `¥${n.toLocaleString("en-US")}`;
  const term = `${c.days} 天`;
  if (c.reserve) return `${term}・沒有來客或收入加成`;
  if (c.fee) return `捐款 ${yen(c.fee)}・${term}內列入企業版故鄉納稅表彰`;
  if (c.bonus) return `${term}・你的事業每日利潤 +${Math.round(c.bonus * 100)}%`;
  if (c.invest) return `建設費 ${yen(c.invest)}・施工 ${c.buildDays} 天後每日收入 ${yen(c.revenue!)}`;
  if (c.revenue) return `${term}・每日營收 ${yen(c.revenue)}、成本 ${yen(c.cost ?? 0)}`;
  return `${term}・商場來客 +${Math.round(((c.traffic ?? 1) - 1) * 1000) / 10}%`;
};

/** 這座商場（或本部）的事業能不能做這案、有沒有需要的店 */
const qualifies = (s: MallState, c: CaseDef): boolean =>
  // 本部沒有客人：只加來客或只給認定的案子不給本部（贊助的品牌分由旗下商場得標時帶回集團）
  (!s.hq || !!c.needs || !!c.hqOnly || !!c.revenue) &&
  (!c.needs || Object.keys(s.ventures ?? {}).some((k) => c.needs!.some((n) => n === k.split("#")[0]))) && (!c.shop || s.shops.some((x) => x.category === c.shop)) && (!c.hqOnly || !!s.hq);

/** 底價算法的版本：改算法就加一，本季還沒人出價的項目會重算 */
const PRICING = 2;

interface QuarterData {
  v?: number;
  /** 本季抽出的其他案件 */
  cases?: string[];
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
    const hq = this.host.peek(mallId).hq?.groupId;
    return (hq ?? g) === null ? `m${mallId}` : `g${hq ?? g}`;
  }

  /** 這一季的月份（季初那天）決定季節限定商品開不開 */
  private openThisQuarter(good: LicenseGood, quarter: number): boolean {
    if (!good.months) return true;
    const start = govQuarterStart(quarter);
    const tick = this.host.serverTick() + (start - this.day()) * TICKS_PER_DAY;
    return good.months.includes(timeInfo(tick).month);
  }

  private shopsFor(s: MallState, good: LicenseGood) {
    // 特許商品要有實際的店面，集團本部不賣東西
    return s.hq ? [] : s.shops.filter((x) => x.category === good.category && x.mode === "direct");
  }

  /** 第一次用到某一季時算好分組、名額與底價，之後不再變 */
  private quarterData(quarter: number): QuarterData {
    const saved = this.repo.govQuarter(quarter);
    const old = saved ? (JSON.parse(saved) as QuarterData) : null;
    if (old?.v === PRICING) return old;
    const malls = this.host.mallIds().map((id) => ({ id, key: this.bidderOf(id), s: this.host.peek(id) }));
    const paid = new Map<string, number>(malls.map((m) => [m.key, 0]));
    for (const m of malls) paid.set(m.key, paid.get(m.key)! + this.repo.govTaxSum(m.id, quarter - 4, quarter - 1));
    // 重算時分組不變（已經公告過）
    const tiers = old ? new Map(Object.entries(old.tiers)) : bidTiers(paid);
    const data: QuarterData = { v: PRICING, tiers: Object.fromEntries(tiers), reserves: {}, slots: {} };
    const before = this.repo.govQuarter(quarter - 1);
    const unsold = new Set(before ? this.repo.govUnsold(quarter - 1) : []);
    for (const good of LICENSE_GOODS) {
      const price = CATEGORY_BY_ID[good.category]!.refPrice;
      const eligible = malls.filter((m) => this.shopsFor(m.s, good).length > 0);
      data.slots[good.id] = tierSlots(good, eligible.length, quarter);
      const estimates = eligible.map((m) => ({ tier: tiers.get(m.key), profit: licenseProfit(good, price, dailyGroups(m.s, good.category)) }));
      const all = estimates.length ? estimates.map((e) => e.profit) : [licenseProfit(good, price, AUCTION.defaultDailyGroups)];
      data.reserves[good.id] = Object.fromEntries(
        BID_TIERS.map((t) => {
          const profits = estimates.filter((e) => e.tier === t).map((e) => e.profit);
          return [t, reservePrice(profits.length ? profits : all, unsold.has(`${good.id}:${t}`))];
        }),
      ) as Record<BidTier, number>;
    }
    const running = new Set(malls.flatMap((m) => Object.keys(m.s.ventures ?? {}).map((k) => k.split("#")[0]!)));
    const start = this.host.serverTick() + (govQuarterStart(quarter) - this.day()) * TICKS_PER_DAY;
    data.cases = old?.cases ?? quarterCases(quarter, timeInfo(start).month, running);
    for (const id of data.cases) {
      const c = CASE_BY_ID[id]!;
      data.slots[id] = { large: 0, medium: 0, new: 0, [c.tier]: 1 };
      const estimates = malls.filter((m) => tiers.get(m.key) === c.tier && qualifies(m.s, c)).map((m) => this.estimate(m.s, c));
      data.reserves[id] = Object.fromEntries(BID_TIERS.map((t) => [t, c.reserve ?? reservePrice(estimates.length ? estimates : [this.estimate(null, c)], unsold.has(`${id}:${t}`))])) as Record<BidTier, number>;
    }
    // 已經有人出價的項目照他看到的底價與名額，不動
    if (old) {
      for (const b of this.repo.govBidsOfQuarter(quarter)) {
        if (old.reserves[b.good]) data.reserves[b.good] = old.reserves[b.good]!;
        if (old.slots[b.good]) data.slots[b.good] = old.slots[b.good]!;
      }
    }
    this.repo.saveGovQuarter(quarter, JSON.stringify(data));
    return data;
  }

  /** 效期內預估多賺多少（只用來定底價與給玩家參考） */
  private estimate(s: MallState | null, c: CaseDef): number {
    // 再開發：收益期總營收扣掉消費稅與建設費；設施與委託：每日淨收入扣掉消費稅
    if (c.invest) return Math.round(afterTax(c.revenue! * (c.days - c.buildDays!)) - c.invest);
    if (c.revenue) return (afterTax(c.revenue) - (c.cost ?? 0)) * c.days;
    const reports = s?.reports.slice(-14) ?? [];
    if (c.bonus) {
      const vs = Object.entries(s?.ventures ?? {}) as [string, { last?: { revenue: number; cost: number } } | undefined][];
      const daily = vs.filter(([k]) => c.needs!.some((n) => n === k.split("#")[0])).reduce((a, [, v]) => Math.max(a, (v?.last?.revenue ?? 0) - (v?.last?.cost ?? 0)), 0);
      return Math.round(afterTax(Math.max(daily, 100_000) * c.bonus) * c.days);
    }
    const revenue = reports.length ? reports.reduce((a, r) => a + r.revenue, 0) / reports.length : 500_000;
    return Math.round(revenue * ((c.traffic ?? 1) - 1) * 0.3 * c.days);
  }

  private tierOf(data: QuarterData, mallId: number): BidTier {
    return data.tiers[this.bidderOf(mallId)] ?? "new";
  }

  private caseViews(mallId: number, s: MallState, data: QuarterData, tier: BidTier, bids: { good: string; amount: number; status: string; paid: number }[], quarter: number) {
    const lots = lotteryCases(quarter, data.cases ?? []);
    return (data.cases ?? [])
      .map((id) => CASE_BY_ID[id]!)
      .filter((c) => c && c.tier === tier && qualifies(s, c))
      .map((c) => {
        const bid = bids.find((b) => b.good === c.id);
        // 品牌分只有集團拿得到：有控股集團（或本部自己）才寫
        const brand = c.brand && (s.hq || s.group || this.host.controllingGroup(mallId) !== null) ? c.brand : 0;
        return { id: c.id, cat: CASE_LABEL[c.cat], name: c.name, note: brand ? `${caseNote(c)}・集團品牌 +${brand}` : caseNote(c), brandOnly: !!c.reserve, lottery: lots.has(c.id), reserve: data.reserves[c.id]![tier], estimate: this.estimate(s, c), bid: bid ? { amount: bid.amount, status: bid.status, paid: bid.paid } : null };
      });
  }

  /** 承接政府委託（不競拍） */
  take(mallId: number, id: string): void {
    const c = COMMISSIONS.find((x) => x.id === id);
    if (!c) throw new GovError("沒有這項委託");
    const day = this.day();
    this.host.mutate(mallId, (s) => {
      if (!qualifies(s, c)) throw new GovError("商場沒有需要的店");
      const active = (s.govCases ?? []).filter((h) => h.until >= day);
      if (active.some((h) => h.id === id)) throw new GovError("已經在做這項委託");
      if (active.filter((h) => CASE_BY_ID[h.id]?.cat === "commission").length >= CASE_LIMIT.commission) throw new GovError(`同時最多接 ${CASE_LIMIT.commission} 項`);
      if (c.fee) {
        if (govMoney(s) < c.fee) throw new GovError(s.hq ? "集團庫資金不足" : "商場資金不足");
        govPay(s, -c.fee);
        s.today.purchases += c.fee;
      }
      s.govCases = [...active, { id, from: day + 1, until: day + c.days }];
      addLog(s, "info", `🏛️ 承接「${c.name}」，明天起生效。`);
    });
  }

  /** 現在是用誰的身分看／出價（畫面上一定要寫清楚） */
  private actor(mallId: number): GovView["actor"] {
    const s = this.host.peek(mallId);
    const gid = s.hq?.groupId ?? this.host.controllingGroup(mallId);
    const group = gid === null ? null : (this.host.groupName(gid) ?? s.group?.name ?? null);
    return s.hq ? { kind: "hq", name: group ?? this.host.mallName(mallId), group } : { kind: "mall", name: this.host.mallName(mallId), group };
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
        estimate: licenseProfit(g, CATEGORY_BY_ID[g.category]!.refPrice, dailyGroups(s, g.category)),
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
      actor: this.actor(mallId),
      day: inQuarter,
      bidding: inQuarter <= AUCTION.lastBidDay,
      lastBidDay: AUCTION.lastBidDay,
      openDay: AUCTION.openDay,
      nextQuarterIn: AUCTION.quarterDays - inQuarter + 1,
      tier,
      tierLabel: BID_TIER_LABEL[tier],
      funds: govMoney(s),
      goods,
      held,
      cases: this.caseViews(mallId, s, data, tier, bids, quarter),
      commissions: COMMISSIONS.filter((c) => qualifies(s, c)).map((c) => ({ id: c.id, name: c.name, note: caseNote(c), taken: (s.govCases ?? []).some((h) => h.id === c.id && h.until >= day) })),
      myCases: (s.govCases ?? []).filter((h) => h.until >= day && CASE_BY_ID[h.id]).map((h) => ({ id: h.id, name: CASE_BY_ID[h.id]!.name, note: caseNote(CASE_BY_ID[h.id]!), daysLeft: h.until - day + 1, earned: h.earned ?? 0 })),
      certs: s.hq ? [] : CERTS.map((c) => ({ id: c.id, name: c.name, note: c.note, done: !!s.certs?.includes(c.id) })),
      building: s.govBuilding ?? null,
      policies: [...this.policies(quarter), ...this.localPolicies(mallId, quarter)].map((id) => ({ id, name: POLICIES[id].name, reason: POLICIES[id].reason, mine: POLICIES[id].mine, amount: this.money(mallId, id, quarter) })),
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
  /** 持股兩成以上的人（集團投標看本部的股東） */
  private majorHolders(mallId: number): number[] {
    const rows = this.repo.holdingsOfMall(mallId);
    const total = rows.reduce((a, r) => a + r.shares, 0);
    return rows.filter((r) => r.shares >= total * 0.2 && r.shares > 0).map((r) => r.userId);
  }

  private move(mallId: number, amount: number, note?: string): void {
    this.host.mutate(mallId, (s) => {
      if (amount > 0 && govMoney(s) < amount) throw new GovError(s.hq ? "集團庫資金不足" : "商場資金不足");
      govPay(s, -amount);
      s.today.purchases += amount;
      if (note) addLog(s, "info", note);
    });
  }

  bid(mallId: number, userId: number, goodId: string, amount: number): void {
    const day = this.day();
    const quarter = govQuarterOf(day);
    const good = LICENSE_BY_ID[goodId];
    const data0 = this.quarterData(quarter);
    const kase = data0.cases?.includes(goodId) ? CASE_BY_ID[goodId] : undefined;
    if (!kase && (!good || !this.openThisQuarter(good, quarter))) throw new GovError("這一季沒有這個案件");
    if (govDayInQuarter(day) > AUCTION.lastBidDay) throw new GovError("本季出價期已經結束");
    if (!Number.isInteger(amount) || amount <= 0 || amount > 1e12) throw new GovError("金額不正確");
    if (!this.host.mallIds().includes(mallId)) throw new GovError("這座商場不能參加競拍");
    const s = this.host.peek(mallId);
    if (kase && !qualifies(s, kase)) throw new GovError("你沒有經營這案需要的事業");
    if (!kase && this.shopsFor(s, good!).length === 0) throw new GovError(`要有自營的${CATEGORY_BY_ID[good!.category]!.name}才能投`);
    const cat = kase?.cat ?? "license";
    if ((s.govBan?.[cat] ?? 0) >= day) throw new GovError("違約停權中，暫時不能投這一類");
    const data = this.quarterData(quarter);
    const tier = this.tierOf(data, mallId);
    if ((data.slots[goodId]?.[tier] ?? 0) <= 0) throw new GovError("你這一組本季沒有這個商品的名額");
    if (amount < (data.reserves[goodId]?.[tier] ?? 0)) throw new GovError("低於底價");
    if (kase && lotteryCases(quarter, data.cases ?? []).has(goodId) && amount !== (data.reserves[goodId]?.[tier] ?? 0)) throw new GovError("抽籤案只收固定的報名費");
    const bidder = this.bidderOf(mallId);
    const prev = this.repo.govBid(quarter, goodId, bidder);
    if (prev && prev.mall_id !== mallId) throw new GovError("同一個集團在同一案只能出一個價");
    if (kase) {
      const from = govQuarterStart(quarter) + AUCTION.effectiveDay - 1;
      const same = (s.govCases ?? []).filter((h) => CASE_BY_ID[h.id]?.cat === kase.cat);
      const open = this.repo.govBidsOfMall(mallId, quarter).filter((b) => b.good !== goodId && b.status === "open" && CASE_BY_ID[b.good]?.cat === kase.cat);
      if (same.filter((h) => h.until >= from).length + open.length >= CASE_LIMIT[kase.cat]) throw new GovError(`${CASE_LABEL[kase.cat]}最多同時 ${CASE_LIMIT[kase.cat]} 項`);
      if (same.filter((h) => h.id === goodId).length >= 2) throw new GovError("同一案最多連續得標 2 屆");
    }
    const owners = this.majorHolders(mallId);
    if (this.repo.govBidsOfQuarter(quarter).some((b) => b.good === goodId && b.status === "open" && b.bidder !== bidder && this.majorHolders(b.mall_id).some((u) => owners.includes(u))))
      throw new GovError("持股兩成以上的關係企業已經對這案出價了");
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

  private prefOf(s: MallState): string | null {
    const station = s.site && stationById(s.site.station);
    return station ? (GEO_PREF_BY_ID[station.pref as PrefId]?.ja ?? OUTER_GOV[station.pref] ?? null) : null;
  }

  private prefBands = new Map<string, FiscalBand>();
  /** 府縣財政：該府縣商場繳的稅＋當地競馬收益 */
  private prefBand(pref: string, quarter: number): FiscalBand {
    const key = `${pref}:${quarter}`;
    let band = this.prefBands.get(key);
    if (band) return band;
    const ids = this.host.mallIds().filter((id) => this.prefOf(this.host.peek(id)) === pref);
    const i = PREFS.indexOf(pref);
    ids.push(i >= 0 ? -(i + 1) : -(PREFS.length + 1 + Object.values(OUTER_GOV).indexOf(pref)));
    const total = (q: number) => ids.reduce((a, id) => a + this.repo.govTaxSum(id, q, q), 0);
    band = fiscalBand(fiscalIndex(total(quarter - 1), [2, 3, 4, 5].map((n) => total(quarter - n))));
    this.prefBands.set(key, band);
    return band;
  }

  /** 只跟這座商場有關的政策：府縣財政、已啟用的公共建設 */
  private localPolicies(mallId: number, quarter: number): PolicyId[] {
    const s = this.host.peek(mallId);
    const pref = this.prefOf(s);
    if (!pref) return [];
    const band = this.prefBand(pref, quarter);
    const out: PolicyId[] = band === "surplus" || band === "rich" ? ["pref_festival"] : band === "normal" ? [] : ["pref_cut"];
    if (this.built(quarter).done.length) out.push("built");
    return out;
  }

  private built(quarter: number) {
    let rich = 0;
    for (let q = quarter - 40; q <= quarter; q++) {
      const band = this.repo.govPolicy(q)?.band;
      if (band === "surplus" || band === "rich") rich++;
    }
    return buildState(rich);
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
      const local = this.localPolicies(mallId, quarter);
      const built = this.built(quarter);
      this.host.mutate(mallId, (s) => {
        s.govSeen = quarter;
        if (ids.includes("audit")) s.govAuditUntil = from + AUCTION.quarterDays - 1;
        const all = [...ids, ...local];
        s.govFx = all.flatMap((id) => {
          const p = POLICIES[id];
          const traffic = id === "built" ? 1 + 0.01 * built.done.length : p.traffic;
          return traffic ? [{ id, from, until: from + p.days! - 1, traffic }] : [];
        });
        if (built.building && !s.hq) s.govBuilding = built.building;
        else delete s.govBuilding;
        for (const id of all) {
          if (id === "routine") continue;
          const amount = this.money(mallId, id, quarter);
          govPay(s, amount);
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

  private synced = -1;
  /** 財政狀況帶進出案；每個遊戲日把旗下商場的納稅紀錄帶給集團本部 */
  private syncFiscal(quarter: number): void {
    const day = this.day();
    if (this.synced === day) return;
    this.synced = day;
    const bands: Record<string, FiscalBand> = {};
    for (const q of [quarter - 1, quarter]) {
      this.policies(q);
      const saved = this.repo.govPolicy(q);
      if (saved) bands[q] = saved.band as FiscalBand;
    }
    registerFiscalBands(bands);
    const recs = new Map<number, (TaxRec | undefined)[]>();
    const ids = this.host.mallIds();
    for (const mallId of ids) {
      const s = this.host.peek(mallId);
      if (s.hq) continue;
      const g = this.host.controllingGroup(mallId);
      if (g !== null && g !== undefined) recs.set(g, [...(recs.get(g) ?? []), s.taxRec]);
    }
    for (const mallId of ids) {
      const s = this.host.peek(mallId);
      const peer = s.hq ? mergeTaxRec(recs.get(s.hq.groupId) ?? []) : undefined;
      if (JSON.stringify(s.govBands) === JSON.stringify(bands) && JSON.stringify(s.taxPeer) === JSON.stringify(peer) && s.taxRec) continue;
      this.host.mutate(mallId, (m) => {
        m.govBands = bands;
        m.taxRec ??= { since: day };
        if (peer) m.taxPeer = peer;
        else delete m.taxPeer;
      });
    }
  }

  /** 排程：季初公告政策、公債到期、開標日開標 */
  tick(): void {
    if (!GOV_FEATURE.enabled) return;
    const day = this.day();
    const current = govQuarterOf(day);
    this.announce(current);
    this.syncFiscal(current);
    this.payBonds();
    for (const quarter of this.repo.govOpenQuarters()) {
      if (quarter < current || (quarter === current && govDayInQuarter(day) >= AUCTION.openDay)) this.resolve(quarter);
    }
  }

  private resolveCase(quarter: number, data: QuarterData, c: CaseDef, all: { good: string; bidder: string; mall_id: number; tier: string; amount: number }[]): void {
    const bids = all.filter((b) => b.good === c.id);
    if (bids.length === 0) return;
    const reserve = data.reserves[c.id]![c.tier];
    const seed = h32(quarter, [...c.id].reduce((a, ch) => h32(a, ch.charCodeAt(0)), 3));
    // 抽籤案不比價，NPC 也不搶
    const lottery = lotteryCases(quarter, data.cases ?? []).has(c.id);
    const npcs = lottery ? [] : Array.from({ length: Math.max(0, AUCTION.npcFillBelow - bids.length) }, (_, i) => ({ bidder: `npc${i}`, amount: npcBid(reserve, h32(seed, i + 1)) }));
    const winners = lottery ? [bids[h32(seed, 99) % bids.length]!.bidder] : openBids([...bids.map((b) => ({ bidder: b.bidder, amount: b.amount })), ...npcs], 1, reserve, seed).winners;
    const from = govQuarterStart(quarter) + AUCTION.effectiveDay - 1;
    for (const b of bids) {
      const won = winners.includes(b.bidder);
      this.repo.settleGovBid(quarter, c.id, b.bidder, won ? "won" : "lost", won ? b.amount : 0);
      this.host.mutate(b.mall_id, (s) => {
        if (!won) {
          govPay(s, b.amount);
          s.today.purchases -= b.amount;
          return addLog(s, "info", `🏛️ 「${c.name}」沒有得標，出價金已退回。`);
        }
        // 再開發的建設費決標後一次付清
        if (c.invest) {
          govPay(s, -c.invest);
          s.today.purchases += c.invest;
        }
        s.govCases = [...(s.govCases ?? []).filter((h) => h.until >= from - 4 * AUCTION.quarterDays), { id: c.id, from, until: from + c.days - 1 }];
        if (c.brand) addBrand(s, c.brand);
        addLog(s, "info", `🏛️ 得標「${c.name}」，出價 ¥${b.amount.toLocaleString("en-US")}。`);
      });
      if (won && c.brand) this.brandToHq(b.mall_id, c);
    }
  }

  /** 商場自己沒有集團品牌：得標的品牌分記到控股集團的本部 */
  private brandToHq(mallId: number, c: CaseDef): void {
    if (this.host.peek(mallId).group) return;
    const g = this.host.controllingGroup(mallId);
    const hq = g === null ? null : this.host.hqOf(g);
    if (hq === null) return;
    this.host.mutate(hq, (s) => {
      addBrand(s, c.brand!);
      addLog(s, "info", `🏛️ 旗下「${this.host.mallName(mallId)}」得標「${c.name}」，集團品牌 +${c.brand}。`);
    });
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
            govPay(s, back);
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
    for (const id of data.cases ?? []) this.resolveCase(quarter, data, CASE_BY_ID[id]!, all);
    this.repo.closeGovQuarter(quarter);
  }
}
