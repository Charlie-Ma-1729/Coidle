// 藝人作品首發（docs/talent-media.md）：事業提申請 → 商場主同意（付宣傳費）→ 首發期每天發分成、店的需求加成。
// 握手在 media_deals 表。owner＝持有藝人事業的那一份商場狀態。「一遊戲日」用伺服器時間算。
import { MEDIA_KINDS, SIGNING_BOOST, SIGNING_EVENT, type SigningStyle, TALENT_MEDIA, TICKS_PER_DAY, debutHeat, debutRoyalty, listHeat, listRoyalty, entryKindOf, mediaBoost, mediaFee, mediaKindsOfJob, talentOf, ventureRevMult, type GState, type MallState, type MediaDealView, type MediaKind, type MediaStatus, type MediaView, type TalentWork } from "@coidle/shared";
import type { MediaDealRow, Repo } from "../db/repo";
import { ServiceError } from "../services/errors";
import { spawnEvent } from "../sim/events";
import { createRng, hash32 } from "../sim/rng";
import { credit, walletOf } from "../sim/wallet";
import type { BrandEntryHost } from "./brandEntry";
import { REAL_MS_PER_TICK } from "./nearbyEvents";

export const MEDIA_DAY_MS = TICKS_PER_DAY * REAL_MS_PER_TICK;

interface Data {
  work: TalentWork;
  kind: MediaKind;
  /** 首發開始（伺服器時間） */
  start?: number;
  /** 已經發過幾天分成 */
  paid: number;
  /** 累計分成 */
  earned: number;
  /** 簽售會的做法；還沒決定＝undefined */
  style?: SigningStyle;
  /** 上架期開始（伺服器時間）與已經發過幾天 */
  listStart?: number;
  listPaid?: number;
}

export interface MediaHooks {
  /** 簽售會影響附近的商場 */
  rivals(mallId: number, defId: string): void;
  related(a: number, b: number): boolean;
  /** NPC 商場裡自己決定上架這件作品的：每座的對應店數 */
  npcShelf(dealId: number, categories: readonly string[]): number[];
}

export class MediaService {
  constructor(
    private readonly repo: Repo,
    private readonly now: () => number,
    private readonly host: BrandEntryHost,
    private readonly hooks: MediaHooks,
  ) {}

  private assertOpen(): void {
    if (!TALENT_MEDIA.enabled) throw new ServiceError(403, "作品首發還沒有開放");
  }

  private agencies(ownerId: number): [string, GState][] {
    const all = (this.host.peek(ownerId).ventures ?? {}) as Record<string, GState | undefined>;
    return Object.entries(all).filter((e): e is [string, GState] => !!e[1] && entryKindOf(e[0]) === "talent");
  }

  private shopCount(mallId: number, kind: MediaKind): number {
    const cats = MEDIA_KINDS[kind].categories;
    return this.host.peek(mallId).shops.filter((x) => cats.includes(x.category)).length;
  }

  private expire(): void {
    this.repo.expireMediaDeals(this.now());
  }

  /** 事業對一座商場提首發申請 */
  offer(ownerId: number, userId: number, vkey: string, workId: number, kind: string, mallId: number): number {
    this.assertOpen();
    this.expire();
    this.host.assertBoss(ownerId, userId, "安排作品首發");
    const v = this.agencies(ownerId).find(([k]) => k === vkey)?.[1];
    const work = v && talentOf(v).works?.find((w) => w.id === workId);
    if (!work) throw new ServiceError(404, "找不到這件作品（可能過期了）");
    if (!mediaKindsOfJob(work.job).includes(kind as MediaKind)) throw new ServiceError(400, "這件作品不能做成這種商品");
    if (!this.host.eligibleMalls(ownerId).includes(mallId)) throw new ServiceError(403, "集團沒有持有這座商場的股份");
    if (mallId !== ownerId) {
      this.host.assertInWorld(ownerId);
      this.host.assertInWorld(mallId);
      this.host.assertCanInteract(mallId);
    }
    if (!this.shopCount(mallId, kind as MediaKind)) throw new ServiceError(409, "那座商場沒有對應的店");
    if (this.repo.mediaDealsOf(ownerId).some((r) => r.owner_mall === ownerId && r.vkey === vkey && r.work_id === workId && r.status === "open")) throw new ServiceError(409, "這件作品已經在等一座商場回覆了");
    const data: Data = { work, kind: kind as MediaKind, paid: 0, earned: 0 };
    return this.repo.addMediaDeal(ownerId, vkey, workId, mallId, data, this.now(), this.now() + TALENT_MEDIA.offerMs);
  }

  private open(viewer: number, userId: number, id: number): { row: MediaDealRow; data: Data } {
    this.assertOpen();
    this.expire();
    const row = Number.isInteger(id) ? this.repo.mediaDealById(id) : undefined;
    if (!row || (row.owner_mall !== viewer && row.mall_id !== viewer)) throw new ServiceError(404, "找不到這份申請");
    if (row.status !== "open") throw new ServiceError(409, "這份申請已經結束了");
    this.host.assertBoss(viewer, userId, "回覆首發申請");
    return { row, data: JSON.parse(row.data) as Data };
  }

  /** 商場主同意：事業付宣傳費，首發開始 */
  accept(viewer: number, userId: number, id: number): void {
    const { row, data } = this.open(viewer, userId, id);
    if (row.mall_id !== viewer) throw new ServiceError(403, "要由商場主同意");
    if (!this.host.eligibleMalls(row.owner_mall).includes(row.mall_id)) throw new ServiceError(409, "集團已經沒有這座商場的股份了");
    const v = this.agencies(row.owner_mall).find(([k]) => k === row.vkey)?.[1];
    const work = v && talentOf(v).works?.find((w) => w.id === row.work_id);
    if (!v || !work) throw new ServiceError(409, "這件作品已經過期了");
    const live = this.repo.mediaDealsByStatus("live");
    if (live.some((r) => r.mall_id === row.mall_id)) throw new ServiceError(409, "這座商場已經有一檔首發了");
    if (live.filter((r) => r.owner_mall === row.owner_mall && r.vkey === row.vkey).length >= TALENT_MEDIA.maxActive) throw new ServiceError(409, `這家事務所同時最多 ${TALENT_MEDIA.maxActive} 檔首發`);
    if (!this.shopCount(row.mall_id, data.kind)) throw new ServiceError(409, "商場裡已經沒有對應的店了");
    const fee = Math.round(mediaFee(work) * ventureRevMult("talent"));
    if (fee > walletOf(this.host.peek(row.owner_mall), v)) throw new ServiceError(402, `事業資金不足（宣傳費 ¥${fee.toLocaleString("en-US")}）`);
    this.host.mutate(row.owner_mall, (s) => {
      const mine = ((s.ventures ?? {}) as Record<string, GState>)[row.vkey]!;
      credit(s, mine, -fee);
      mine.profit -= fee;
      s.today.fixed += fee;
      const t = talentOf(mine);
      t.works = (t.works ?? []).filter((w) => w.id !== row.work_id);
    });
    this.repo.setMediaDeal(id, "live", { ...data, work, start: this.now() });
    this.host.mutate(row.mall_id, (m) => {
      delete m.world.mediaStyle;
      spawnEvent(m, SIGNING_EVENT, createRng(hash32(m.seed ^ 0x51c7, m.tick)));
    });
    this.syncMall(row.mall_id);
  }

  /** 商場婉拒，或事業收回申請 */
  decline(viewer: number, userId: number, id: number): void {
    const { data } = this.open(viewer, userId, id);
    this.repo.setMediaDeal(id, "declined", data);
  }

  /** 定期：發分成、結束首發、更新各商場的需求加成 */
  tick(): void {
    if (!TALENT_MEDIA.enabled) return;
    this.expire();
    const malls = new Set<number>();
    for (const row of this.repo.mediaDealsByStatus("live")) {
      try {
        malls.add(row.mall_id);
        this.signing(row);
        this.settle(this.repo.mediaDealById(row.id)!);
      } catch (e) {
        console.error("media settle failed", e);
      }
    }
    for (const row of this.repo.mediaDealsByStatus("listing")) {
      try {
        for (const id of this.repo.mediaListingMalls(row.id)) malls.add(id);
        this.settleListing(row);
      } catch (e) {
        console.error("media listing settle failed", e);
      }
    }
    for (const id of malls) {
      try {
        this.syncMall(id);
      } catch (e) {
        console.error("media boost sync failed", e);
      }
    }
  }

  /** 商場決定好簽售會怎麼辦之後（含逾時預設），記下做法並影響附近對手 */
  private signing(row: MediaDealRow): void {
    const data = JSON.parse(row.data) as Data;
    if (data.style) return;
    const s = this.host.peek(row.mall_id);
    if (s.pending.some((p) => p.defId === SIGNING_EVENT.id)) return;
    const style = (s.world.mediaStyle ?? "normal") as SigningStyle;
    this.repo.setMediaDeal(row.id, row.status, { ...data, style });
    if (style !== "ticket") this.hooks.rivals(row.mall_id, style === "big" ? "media_signing_big" : "media_signing");
  }

  private settle(row: MediaDealRow): void {
    const data = JSON.parse(row.data) as Data;
    const days = MEDIA_KINDS[data.kind].debutDays;
    const elapsed = Math.floor((this.now() - data.start!) / MEDIA_DAY_MS);
    const due = Math.min(days, elapsed);
    if (due <= data.paid) return;
    const shops = this.shopCount(row.mall_id, data.kind);
    let amount = 0;
    for (let i = data.paid; i < due; i++) amount += Math.round(debutRoyalty(data.work, data.kind, shops, i) * ventureRevMult("talent"));
    // 先記帳再寄信：寄信失敗頂多少發，不會重複發
    this.repo.setMediaDeal(row.id, due >= days ? "listing" : "live", { ...data, paid: due, earned: data.earned + amount, ...(due >= days ? { listStart: data.start! + days * MEDIA_DAY_MS, listPaid: 0 } : {}) });
    if (amount > 0) this.host.mail(row.owner_mall, "media_settle", { vkey: row.vkey, amount });
  }

  /** 上架期的分成：依「當天所有上架商場的對應店總數」；關係企業與沒在營業的商場不計 */
  private settleListing(row: MediaDealRow): void {
    const data = JSON.parse(row.data) as Data;
    const due = Math.min(TALENT_MEDIA.listDays, Math.floor((this.now() - data.listStart!) / MEDIA_DAY_MS));
    const paid = data.listPaid ?? 0;
    if (due <= paid) return;
    let n = this.hooks.npcShelf(row.id, MEDIA_KINDS[data.kind].categories).reduce((a, x) => a + x, 0);
    for (const id of this.repo.mediaListingMalls(row.id)) if (this.counts(row.owner_mall, id)) n += this.shopCount(id, data.kind);
    let amount = 0;
    for (let i = paid; i < due; i++) amount += Math.round(listRoyalty(data.work, n, i) * ventureRevMult("talent"));
    this.repo.setMediaDeal(row.id, due >= TALENT_MEDIA.listDays ? "done" : "listing", { ...data, listPaid: due, earned: data.earned + amount });
    if (amount > 0) this.host.mail(row.owner_mall, "media_settle", { vkey: row.vkey, amount });
  }

  private counts(ownerId: number, mallId: number): boolean {
    if (mallId === ownerId || this.hooks.related(ownerId, mallId)) return false;
    try {
      this.host.assertInWorld(mallId);
      this.host.assertCanInteract(mallId);
    } catch {
      return false;
    }
    return this.host.peek(mallId).totalRevenue > 0;
  }

  /** 商場主把一件上架期的作品擺進自己的商場 */
  shelve(viewer: number, userId: number, dealId: number): void {
    this.assertOpen();
    this.host.assertBoss(viewer, userId, "上架作品");
    const row = Number.isInteger(dealId) ? this.repo.mediaDealById(dealId) : undefined;
    if (!row || row.status !== "listing") throw new ServiceError(404, "這件作品不在上架期");
    const data = JSON.parse(row.data) as Data;
    if (this.now() - data.listStart! >= TALENT_MEDIA.listDays * MEDIA_DAY_MS) throw new ServiceError(409, "上架期已經過了");
    this.host.assertInWorld(viewer);
    this.host.assertCanInteract(viewer);
    if (!this.shopCount(viewer, data.kind)) throw new ServiceError(409, "你的商場沒有對應的店");
    if (this.repo.mediaListing(dealId, viewer)) throw new ServiceError(409, "這件作品在你的商場上架過了");
    if (this.repo.mediaListedDeals(viewer).length >= TALENT_MEDIA.listCap) throw new ServiceError(409, `每座商場同時最多上架 ${TALENT_MEDIA.listCap} 件`);
    this.repo.addMediaListing(dealId, viewer);
    this.syncMall(viewer);
  }

  unshelve(viewer: number, userId: number, dealId: number): void {
    this.assertOpen();
    this.host.assertBoss(viewer, userId, "下架作品");
    if (!this.repo.mediaListing(dealId, viewer)?.active) throw new ServiceError(404, "沒有上架這件作品");
    this.repo.removeMediaListing(dealId, viewer);
    this.syncMall(viewer);
  }

  /** 把這座商場的藝人加成重寫成現在該有的樣子（同一業態只留最高的一檔） */
  private syncMall(mallId: number): void {
    const want = new Map<string, { mult: number; poster: "gold" | "small"; queue?: SigningStyle }>();
    for (const row of this.repo.mediaDealsByStatus("live")) {
      if (row.mall_id !== mallId) continue;
      const d = JSON.parse(row.data) as Data;
      const i = Math.floor((this.now() - d.start!) / MEDIA_DAY_MS);
      const heat = debutHeat(d.kind, i);
      if (heat <= 0) continue;
      const mult = mediaBoost(d.kind, heat * SIGNING_BOOST[d.style ?? "normal"], false);
      // 首發第一天店門口有簽售隊伍
      for (const c of MEDIA_KINDS[d.kind].categories) want.set(c, { mult: Math.max(want.get(c)?.mult ?? 1, mult), poster: "gold", ...(i === 0 ? { queue: d.style ?? "normal" } : {}) });
    }
    for (const row of this.repo.mediaListedDeals(mallId)) {
      const d = JSON.parse(row.data) as Data;
      const heat = listHeat(Math.floor((this.now() - d.listStart!) / MEDIA_DAY_MS));
      if (heat <= 0) continue;
      const mult = mediaBoost(d.kind, heat, true);
      for (const c of MEDIA_KINDS[d.kind].categories) {
        const cur = want.get(c);
        want.set(c, cur ? { ...cur, mult: Math.max(cur.mult, mult) } : { mult, poster: "small" });
      }
    }
    const s = this.host.peek(mallId);
    const have = s.modifiers.filter((m) => m.kind === "demand" && m.tag === "media" && m.endTick > s.tick);
    const same =
      have.length === want.size &&
      have.every((m) => {
        if (m.kind !== "demand") return false;
        const w = want.get(m.category);
        return !!w && w.mult === m.mult && w.poster === m.poster && w.queue === m.queue && m.endTick - s.tick > TICKS_PER_DAY / 2;
      });
    if (same) return;
    this.host.mutate(mallId, (m) => {
      m.modifiers = m.modifiers.filter((x) => !(x.kind === "demand" && x.tag === "media"));
      for (const [category, w] of want) m.modifiers.push({ kind: "demand", category: category as never, ...w, endTick: m.tick + TICKS_PER_DAY, tag: "media" });
    });
  }

  list(viewer: number): MediaView {
    if (!TALENT_MEDIA.enabled) return { enabled: false, works: [], deals: [], targets: [], shelf: [] };
    this.expire();
    const mine = this.agencies(viewer);
    const works = mine.flatMap(([vkey, v]) => (talentOf(v).works ?? []).map((w) => ({ ...w, vkey, kinds: mediaKindsOfJob(w.job), fee: Math.round(mediaFee(w) * ventureRevMult("talent")) })));
    const kinds = [...new Set(works.flatMap((w) => w.kinds))];
    const targets = works.length
      ? this.host.eligibleMalls(viewer).map((mallId) => ({ mallId, name: this.host.nameOf(mallId), shops: Object.fromEntries(kinds.map((k) => [k, this.shopCount(mallId, k)])) }))
      : [];
    const deals: MediaDealView[] = this.repo.mediaDealsOf(viewer).map((r) => {
      const d = JSON.parse(r.data) as Data;
      const days = MEDIA_KINDS[d.kind].debutDays;
      return {
        id: r.id,
        status: r.status,
        vkey: r.vkey,
        side: r.mall_id === viewer ? "mall" : "agency",
        mine: r.owner_mall === viewer,
        mallId: r.mall_id,
        mallName: this.host.nameOf(r.mall_id),
        ownerName: this.host.nameOf(r.owner_mall),
        groupName: this.host.groupNameOf(r.owner_mall),
        artist: d.work.artist,
        pop: d.work.pop,
        kind: d.kind,
        shops: this.shopCount(r.mall_id, d.kind),
        boost: mediaBoost(d.kind, 1, false),
        fee: Math.round(mediaFee(d.work) * ventureRevMult("talent")),
        day: d.paid,
        days,
        earned: d.earned,
        expiresAt: r.expires_at,
        listedMalls: r.status === "listing" ? this.repo.mediaListingMalls(r.id).length + this.hooks.npcShelf(r.id, MEDIA_KINDS[d.kind].categories).length : 0,
        listDay: d.listPaid ?? 0,
      };
    });
    const shelf = this.repo.mediaDealsByStatus("listing").map((r) => {
      const d = JSON.parse(r.data) as Data;
      const i = Math.max(0, Math.floor((this.now() - d.listStart!) / MEDIA_DAY_MS));
      return {
        id: r.id,
        artist: d.work.artist,
        kind: d.kind,
        ownerName: this.host.nameOf(r.owner_mall),
        daysLeft: Math.max(0, TALENT_MEDIA.listDays - i),
        boost: mediaBoost(d.kind, listHeat(i), true),
        shops: this.shopCount(viewer, d.kind),
        listed: !!this.repo.mediaListing(r.id, viewer)?.active,
        used: !!this.repo.mediaListing(r.id, viewer),
      };
    }).filter((x) => x.daysLeft > 0);
    return { enabled: true, works, deals, targets, shelf };
  }
}
