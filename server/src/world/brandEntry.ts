// 外食自有品牌進駐商場：申請與雙方議價（規則在 shared/src/game/brandEntry.ts）。握手在 brand_entries 表。
// owner＝持有外食事業的那一份商場狀態（集團本部，或沒有集團時玩家自己的商場）。
import { BRAND_ENTRY, ENTRY, type OwnBrand, ENTRY_LOSS_DAYS, ENTRY_RENEW_DAYS, TICKS_PER_DAY, type EntryOption, type FoodStore, type EntryVenture, ENTRY_TARGETS, checkTerms, cleanShopName, entryCatName, entryFacilityFitout, entryFacilityQuote, facilityBaselineRevenue, facilityOf, isFacilityEntry, FACILITY_BY_KIND, entryFitout, entryKindOf, entryOptions, entryQuality, entryQuote, entryStores, foodOf, isCategoryAvailable, setEntryStores, type BrandEntryView, type BrandTarget, type EntrySide, type EntryTerms, type GState, type MallState } from "@coidle/shared";
import type { BrandEntryRow, Repo } from "../db/repo";
import { ServiceError } from "../services/errors";
import { chainBuild, chainShop, chainTenant, chainWithdrawPenalty, closeChain, drainChainNotes, facilityChainBlocker, openChainStore } from "../sim/chainStore";
import { credit, walletOf } from "../sim/wallet";

export interface BrandEntryHost {
  peek(mallId: number): MallState;
  assertInWorld(mallId: number): void;
  assertCanInteract(mallId: number): void;
  /** 這個人是不是這一份狀態的經營者（本部＝集團掌權者）；不是就丟 ServiceError */
  assertBoss(mallId: number, userId: number, what: string): void;
  /** owner 可以申請進駐的商場（集團持股 ≥1 股；沒有集團＝自己） */
  eligibleMalls(ownerId: number): number[];
  /** 商場自己，加上持股這座商場的集團本部 */
  ownersOf(mallId: number): number[];
  nameOf(mallId: number): string;
  /** 這一份狀態是集團本部時的集團名稱 */
  groupNameOf(ownerId: number): string | undefined;
  mutate(mallId: number, fn: (s: MallState) => void): void;
  /** 寄一封在現在伺服器 tick 生效的信並讓對方收下 */
  mail(mallId: number, kind: string, payload: unknown): void;
}

interface Data {
  cat: string;
  name: string;
  fame: number;
  quality: number;
  quote: { rent: number; commission: number };
  offer: EntryTerms;
  turn: EntrySide;
}

/** 自己商場直接進駐的租期 */
const OWN_TERM_DAYS = 60;

export class BrandEntryService {
  constructor(
    private readonly repo: Repo,
    private readonly now: () => number,
    private readonly host: BrandEntryHost,
  ) {}

  private assertOpen(): void {
    if (!BRAND_ENTRY.enabled) throw new ServiceError(403, "自有品牌進駐還沒有開放");
  }

  private ventures(ownerId: number): Record<string, GState> {
    return (this.host.peek(ownerId).ventures ?? {}) as Record<string, GState>;
  }

  /** 有開放進駐的事業 */
  private entryVentures(ownerId: number): [string, GState][] {
    return Object.entries(this.ventures(ownerId)).filter(([k, v]) => !!v && BRAND_ENTRY.kinds[entryKindOf(k)]);
  }

  private brandOfEntry(ownerId: number, vkey: string, brandId: string): { v: GState; b: EntryOption } | undefined {
    const v = this.entryVentures(ownerId).find(([k]) => k === vkey)?.[1];
    if (!v) return undefined;
    const b = entryOptions(vkey, v as EntryVenture).find((x) => x.brand === brandId && x.name);
    return b ? { v, b } : undefined;
  }

  /** 幫某個業態的自有品牌取名（外食的品牌名在研發室決定，不走這裡） */
  nameBrand(ownerId: number, userId: number, vkey: string, cat: string, raw: unknown): void {
    this.assertOpen();
    this.host.assertBoss(ownerId, userId, "替品牌取名");
    const kind = entryKindOf(vkey);
    if (!this.entryVentures(ownerId).some(([k]) => k === vkey) || !ENTRY_TARGETS[kind]?.includes(cat)) throw new ServiceError(404, "這個事業沒有這種品牌");
    const name = cleanShopName(raw);
    if (!name) throw new ServiceError(400, "品牌名要 1–12 個字");
    this.expire();
    if (this.repo.brandEntriesOf(ownerId).some((r) => r.owner_mall === ownerId && r.vkey === vkey && r.brand === cat && (r.status === "open" || r.status === "agreed"))) throw new ServiceError(409, "這個品牌正在議價或已經進駐，不能改名");
    this.host.mutate(ownerId, (s) => {
      const v = (s.ventures as unknown as Record<string, EntryVenture>)[vkey]!;
      ((v.entry ??= {}).names ??= {})[cat] = name;
    });
  }

  private assertCapacity(vkey: string, o: EntryOption): void {
    if (o.max !== null && o.used >= o.max) throw new ServiceError(409, o.max === 0 ? `事業規模還不夠，不能進駐${entryCatName(o.cat)}` : `以事業現在的規模，${entryCatName(o.cat)}最多進駐 ${o.max} 間`);
  }

  private expire(): void {
    this.repo.expireBrandEntries(this.now());
  }

  propose(ownerId: number, userId: number, vkey: string, brandId: string, mallId: number, terms: EntryTerms): number {
    this.assertOpen();
    this.expire();
    this.host.assertBoss(ownerId, userId, "替品牌申請進駐");
    const found = this.brandOfEntry(ownerId, vkey, brandId);
    if (!found) throw new ServiceError(404, "找不到這個品牌");
    const cat = found.b.cat;
    if (!this.host.eligibleMalls(ownerId).includes(mallId)) throw new ServiceError(403, "集團沒有持有這座商場的股份");
    if (mallId !== ownerId) {
      this.host.assertInWorld(ownerId);
      this.host.assertInWorld(mallId);
      this.host.assertCanInteract(mallId);
    }
    const facility = isFacilityEntry(cat);
    if (!facility && !isCategoryAvailable(this.host.peek(mallId), cat as never)) throw new ServiceError(409, `那座商場還不能開${entryCatName(cat)}`);
    const rows = this.repo.brandEntriesOf(ownerId).filter((r) => r.owner_mall === ownerId && r.vkey === vkey && r.brand === brandId && r.mall_id === mallId);
    if (rows.some((r) => r.status === "open")) throw new ServiceError(409, "這個品牌和這座商場已經在談了");
    if (rows.some((r) => r.status === "agreed" && !this.renewable(r))) throw new ServiceError(409, "這個品牌已經進駐這座商場了（租約快到期才能重新議價）");
    if (rows.some((r) => r.status === "left" && (r.done_at ?? 0) + ENTRY.cooldownMs > this.now())) throw new ServiceError(409, "剛沒談成，過一天再申請");
    if (!rows.some((r) => r.status === "agreed")) this.assertCapacity(vkey, found.b);
    const fame = found.b.fame;
    if (facility && !rows.some((r) => r.status === "agreed")) {
      const blocked = facilityChainBlocker(this.host.peek(mallId), cat);
      if (blocked) throw new ServiceError(409, blocked);
    }
    const quote = facility ? entryFacilityQuote(this.baseline(mallId, cat), fame) : entryQuote(cat, fame);
    const err = checkTerms(quote, terms);
    if (err) throw new ServiceError(400, err);
    const data: Data = { cat, name: found.b.name, fame, quality: entryQuality(found.b.q), quote, offer: terms, turn: "mall" };
    return this.repo.addBrandEntry(ownerId, vkey, brandId, mallId, data, this.now(), this.now() + ENTRY.ttlMs);
  }

  private baseline(mallId: number, kind: string): number {
    return facilityBaselineRevenue(this.host.peek(mallId), FACILITY_BY_KIND[kind]!);
  }

  /** 取出還在談的一份，並確認呼叫者是哪一邊的經營者 */
  private table(viewer: number, userId: number, id: number): { row: BrandEntryRow; data: Data; side: EntrySide } {
    this.assertOpen();
    this.expire();
    const row = Number.isInteger(id) ? this.repo.brandEntryById(id) : undefined;
    if (!row || (row.owner_mall !== viewer && row.mall_id !== viewer)) throw new ServiceError(404, "找不到這份申請");
    if (row.status !== "open") throw new ServiceError(409, "這份申請已經結束了");
    const data = JSON.parse(row.data) as Data;
    const side: EntrySide = row.owner_mall === row.mall_id ? data.turn : viewer === row.owner_mall ? "brand" : "mall";
    this.host.assertBoss(viewer, userId, "議價");
    return { row, data, side };
  }

  counter(viewer: number, userId: number, id: number, terms: EntryTerms): void {
    const { data, side } = this.table(viewer, userId, id);
    if (data.turn !== side) throw new ServiceError(409, "還沒輪到你，等對方回應");
    const err = checkTerms(data.quote, terms);
    if (err) throw new ServiceError(400, err);
    data.offer = terms;
    data.turn = side === "mall" ? "brand" : "mall";
    // 期限從提出申請起算，還價不延長
    this.repo.setBrandEntry(id, "open", null, data);
  }

  accept(viewer: number, userId: number, id: number, slot?: number): void {
    const { row, data, side } = this.table(viewer, userId, id);
    if (data.turn !== side) throw new ServiceError(409, "只能接受對方開的條件");
    if (!this.host.eligibleMalls(row.owner_mall).includes(row.mall_id)) throw new ServiceError(409, "集團已經沒有這座商場的股份了");
    const found = this.brandOfEntry(row.owner_mall, row.vkey, row.brand);
    if (!found) throw new ServiceError(409, "這個品牌已經停掉了");
    const live = this.repo.brandEntriesOf(row.owner_mall).find((r) => r.id !== id && r.status === "agreed" && r.owner_mall === row.owner_mall && r.vkey === row.vkey && r.brand === row.brand && r.mall_id === row.mall_id);
    if (live) {
      // 續約：新條件在原租期結束後生效，這份申請併回原本那一份
      this.host.mutate(row.mall_id, (s) => {
        const t = chainTenant(s, live.id);
        if (!t) throw new ServiceError(409, "原本的店已經收掉了");
        t.next = { rent: data.offer.rent, commission: data.offer.commission, termDays: data.offer.termDays };
      });
      this.repo.setBrandEntry(id, "ended", this.now(), data);
      return;
    }
    this.assertCapacity(row.vkey, found.b);
    const fitout = isFacilityEntry(data.cat) ? entryFacilityFitout(data.cat, facilityOf(this.host.peek(row.mall_id), data.cat)?.units ?? 0) : entryFitout(data.cat);
    if (fitout > walletOf(this.host.peek(row.owner_mall), found.v)) throw new ServiceError(402, `事業資金不足（開店裝潢費 ¥${fitout.toLocaleString("en-US")}）`);
    const fame = found.b.fame;
    this.host.mutate(row.mall_id, (s) => {
      const err = openChainStore(s, { chain: { entry: id, owner: row.owner_mall, vkey: row.vkey, brand: row.brand }, name: data.name, cat: data.cat, ...data.offer, quality: entryQuality(found.b.q), fame, ...(slot === undefined ? {} : { slot }) });
      if (err) throw new ServiceError(409, err);
    });
    this.host.mutate(row.owner_mall, (s) => {
      const v = ((s.ventures ?? {}) as Record<string, GState>)[row.vkey]!;
      credit(s, v, -fitout);
      v.profit -= fitout;
      s.today.fixed += fitout;
      setEntryStores(row.vkey, v as EntryVenture, [...entryStores(row.vkey, v as EntryVenture), { entry: id, mall: row.mall_id, mallName: this.host.nameOf(row.mall_id), brand: row.brand }]);
    });
    this.repo.setBrandEntry(id, "agreed", this.now(), data);
  }

  private isBoss(ownerId: number, userId: number): boolean {
    try {
      this.host.assertBoss(ownerId, userId, "招商");
      return true;
    } catch {
      return false;
    }
  }

  /** 這座商場可以直接招進來的自有品牌：商場自己的事業，加上持股本商場、由我掌權的集團事業 */
  ownBrands(mallId: number, userId: number): OwnBrand[] {
    if (!BRAND_ENTRY.enabled || !this.isBoss(mallId, userId)) return [];
    this.expire();
    return this.host.ownersOf(mallId).filter((owner) => this.isBoss(owner, userId)).flatMap((owner) => {
      const here = new Set(this.repo.brandEntriesOf(owner).filter((r) => r.owner_mall === owner && r.mall_id === mallId && (r.status === "open" || r.status === "agreed")).map((r) => `${r.vkey}:${r.brand}`));
      return this.entryVentures(owner).flatMap(([k, v]) =>
        entryOptions(k, v as EntryVenture)
          .filter((o) => !isFacilityEntry(o.cat))
          .map((o) => ({ ...o, owner, here: here.has(`${o.vkey}:${o.brand}`), fitout: entryFitout(o.cat), quote: entryQuote(o.cat, o.fame) })),
      );
    });
  }

  /** 自己的商場招自己的品牌：照行情直接進駐，不用議價 */
  openOwn(mallId: number, userId: number, owner: number, vkey: string, brandId: string, slot: number): void {
    this.assertOpen();
    this.host.assertBoss(mallId, userId, "招商");
    if (!this.host.ownersOf(mallId).includes(owner)) throw new ServiceError(403, "這不是自己旗下的品牌");
    const found = this.brandOfEntry(owner, vkey, brandId);
    if (!found) throw new ServiceError(404, "找不到這個品牌");
    const quote = entryQuote(found.b.cat, found.b.fame);
    const id = this.propose(owner, userId, vkey, brandId, mallId, { rent: quote.rent, commission: quote.commission, termDays: OWN_TERM_DAYS });
    try {
      // 雙方都是自己：直接由商場這邊接受
      this.accept(mallId, userId, id, slot);
    } catch (e) {
      const row = this.repo.brandEntryById(id);
      if (row?.status === "open") this.repo.setBrandEntry(id, "ended", this.now(), JSON.parse(row.data) as Data);
      throw e;
    }
  }

  private renewable(r: BrandEntryRow): boolean {
    const s = this.host.peek(r.mall_id);
    const t = chainTenant(s, r.id);
    return !!t && !t.next && t.endTick - s.tick <= ENTRY_RENEW_DAYS * TICKS_PER_DAY;
  }

  /** 品牌方主動撤櫃：鎖定期後賠違約金給商場 */
  withdraw(viewer: number, userId: number, id: number): void {
    this.assertOpen();
    const row = Number.isInteger(id) ? this.repo.brandEntryById(id) : undefined;
    if (!row || row.owner_mall !== viewer || row.status !== "agreed") throw new ServiceError(404, "找不到這間進駐店");
    this.host.assertBoss(viewer, userId, "撤櫃");
    const q = chainWithdrawPenalty(this.host.peek(row.mall_id), id);
    if ("error" in q) throw new ServiceError(409, q.error);
    const v = this.ventures(viewer)[row.vkey];
    if (v && q.penalty > walletOf(this.host.peek(viewer), v)) throw new ServiceError(402, `事業資金不足（違約金 ¥${q.penalty.toLocaleString("en-US")}）`);
    this.close(row, q.penalty);
  }

  /** 收掉一間進駐店：penalty 由品牌方付給商場 */
  private close(row: BrandEntryRow, penalty: number): void {
    this.host.mutate(row.mall_id, (s) => {
      closeChain(s, row.id);
      s.funds += penalty;
      s.today.rentIncome += penalty;
    });
    this.host.mutate(row.owner_mall, (s) => {
      const v = ((s.ventures ?? {}) as Record<string, GState | undefined>)[row.vkey];
      if (!v) return;
      if (penalty > 0) {
        credit(s, v, -penalty);
        v.profit -= penalty;
        s.today.fixed += penalty;
      }
      const list = entryStores(row.vkey, v as EntryVenture);
      if (list.length) setEntryStores(row.vkey, v as EntryVenture, list.filter((x) => x.entry !== row.id));
    });
    this.repo.setBrandEntry(row.id, "ended", this.now(), JSON.parse(row.data));
  }

  /** 定期：寄結算、同步知名度與品質、收掉撐不下去或已經不在的店 */
  tick(): void {
    if (!BRAND_ENTRY.enabled) return;
    this.expire();
    const rows = this.repo.brandEntriesByStatus("agreed");
    for (const mallId of new Set(rows.map((r) => r.mall_id))) {
      try {
        if (!this.host.peek(mallId).leasing.chainOutbox?.length) continue;
        let notes: ReturnType<typeof drainChainNotes> = [];
        this.host.mutate(mallId, (s) => {
          notes = drainChainNotes(s);
        });
        for (const n of notes) this.host.mail(n.owner, "brand_settle", n);
      } catch (e) {
        console.error("brand settle failed", e);
      }
    }
    for (const row of rows) {
      try {
        const s = this.host.peek(row.mall_id);
        const tenant = chainTenant(s, row.id);
        const found = this.brandOfEntry(row.owner_mall, row.vkey, row.brand);
        const store: FoodStore | undefined = found && entryStores(row.vkey, found.v as EntryVenture).find((x) => x.entry === row.id);
        // 店不在了（解約、到期、撤櫃），或事業／品牌不在了，或事業長期付不出虧損
        if ((!tenant && !chainBuild(s, row.id)) || !found || (store?.lossDays ?? 0) >= ENTRY_LOSS_DAYS) {
          this.close(row, 0);
          continue;
        }
        if (!tenant) continue;
        const fill = entryKindOf(row.vkey) === "food" ? foodOf(found.v).storeFill ?? 1 : 1;
        // 事業縮小到撐不起這麼多間時，品質打折
        const stretched = found.b.max !== null && found.b.used > found.b.max;
        const quality = Math.round(Math.max(0.5, entryQuality(found.b.q) * (0.7 + 0.3 * fill) * (found.v.slump ? 0.85 : 1) * (stretched ? 0.7 : 1)) * 100) / 100;
        const fame = found.b.fame;
        if (tenant.quality !== quality || tenant.fame !== fame) {
          this.host.mutate(row.mall_id, (m) => {
            const t = chainTenant(m, row.id)!;
            t.quality = quality;
            t.fame = fame;
          });
        }
      } catch (e) {
        console.error("brand store sync failed", e);
      }
    }
  }

  /** 商場「不接受」／事業「取消進駐」：任一方隨時可以結束議價（不用輪到自己） */
  leave(viewer: number, userId: number, id: number): void {
    const { data } = this.table(viewer, userId, id);
    this.repo.setBrandEntry(id, "left", this.now(), data);
  }

  list(viewer: number): { enabled: boolean; entries: BrandEntryView[]; targets: BrandTarget[]; options: EntryOption[] } {
    if (!BRAND_ENTRY.enabled) return { enabled: false, entries: [], targets: [], options: [] };
    this.expire();
    const entries = this.repo.brandEntriesOf(viewer).map((r) => {
      const d = JSON.parse(r.data) as Data;
      const side: EntrySide = r.owner_mall === r.mall_id ? d.turn : viewer === r.owner_mall ? "brand" : "mall";
      return {
        id: r.id,
        vkey: r.vkey,
        ...(r.owner_mall === viewer && r.status === "agreed" ? { store: this.storeView(r) } : {}),
        status: r.status,
        turn: d.turn,
        side,
        ownerName: this.host.nameOf(r.owner_mall),
        groupName: this.host.groupNameOf(r.owner_mall),
        mallId: r.mall_id,
        mallName: this.host.nameOf(r.mall_id),
        brand: r.brand,
        brandName: d.name,
        cat: d.cat,
        catName: entryCatName(d.cat),
        fame: d.fame,
        quality: d.quality,
        quote: d.quote,
        offer: d.offer,
        expiresAt: r.expires_at,
        ...(r.status === "agreed" && this.renewable(r) ? { renewable: true } : {}),
      };
    });
    const mine = this.entryVentures(viewer);
    const options = mine.flatMap(([k, v]) => entryOptions(k, v as EntryVenture));
    const kinds = [...new Set(options.map((o) => o.cat).filter(isFacilityEntry))];
    const targets: BrandTarget[] = mine.length
      ? this.host.eligibleMalls(viewer).map((mallId) => {
          if (!kinds.length) return { mallId, name: this.host.nameOf(mallId) };
          const s = this.host.peek(mallId);
          const facility = Object.fromEntries(
            kinds.map((kind) => {
              const blocked = facilityChainBlocker(s, kind);
              return [kind, blocked ? { blocked } : { base: this.baseline(mallId, kind), fitout: entryFacilityFitout(kind, facilityOf(s, kind)!.units) }];
            }),
          );
          return { mallId, name: this.host.nameOf(mallId), facility };
        })
      : [];
    return { enabled: true, entries, targets, options };
  }

  private storeView(r: BrandEntryRow): { units?: number; revenue?: number; net?: number } | undefined {
    const v = this.ventures(r.owner_mall)[r.vkey];
    const st = v ? entryStores(r.vkey, v as EntryVenture).find((x) => x.entry === r.id) : undefined;
    return st && st.revenue !== undefined ? { units: st.units, revenue: st.revenue, net: st.net } : undefined;
  }
}
