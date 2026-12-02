// 事業出售：集團把旗下的事業賣給另一個玩家集團（零和）。規格見 docs/group-interaction.md「集團層決策工具」。
// 賣方先取回事業現金，事業（資產、報價、深度狀態、營運紀錄）連同新的累計損益（＝−成交價）搬到買方；成交價從買方集團庫付給賣方集團庫。
// 價格限制在估值的 60%–140%：不能拿出售當匯款管道。對 NPC 集團的出售不做（系統出錢會破壞守恆），改走「撤退」。
import {
  ALL_VENTURE_BY_KIND,
  SALE,
  SPECS,
  groupMode,
  jvAssetValue,
  jvDeepValue,
  nextInstanceKey,
  salePriceRange,
  specOfKey,
  ventureValue,
  type GState,
  type MallState,
  type SaleView,
} from "@coidle/shared";
import type { Repo, SaleRow } from "../db/repo";
import { ServiceError } from "../services/errors";
import { foundVenture, takenNames } from "../sim/ventures";
import { addLog } from "../sim/state";
import type { RelationService } from "./relations";
import type { JvHost } from "./jv";

const keyOf = (id: number): string => `m:${id}`;
const mallIdOf = (key: string): number | null => (/^m:\d+$/.test(key) ? Number(key.slice(2)) : null);
const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;
const ventures = (s: MallState): Record<string, GState> => (s.ventures ?? {}) as Record<string, GState>;
const kindOf = (key: string): string => key.split("#")[0]!;
const dayOf = (s: MallState): number => Math.floor(s.tick / 288);

/** 這個事業現在的估值（不含現金） */
export function valueOfVenture(v: GState, key: string): number {
  const spec = specOfKey(key);
  const last = v.hist.slice(-30);
  const avg = last.length === 0 ? 0 : last.reduce((a, r) => a + r.revenue - r.cost, 0) / last.length;
  return ventureValue((spec ? jvAssetValue(spec.assets, v.assets) : 0) + jvDeepValue(key, v), avg);
}

/** 能不能賣：回傳不能的理由，null＝可以 */
export function saleBlocker(s: MallState, key: string): string | null {
  const v = ventures(s)[key];
  if (!v || !SPECS[kindOf(key)]) return "沒有這個事業";
  if (!s.group || !groupMode(s)) return "要有分配制集團才能出售事業";
  if (v.jv) return "合資事業要先解散合資才能出售";
  if (kindOf(key) === "rail" && (v.deep?.rail as { line?: string } | undefined)?.line) return "私鐵路線的營業許可不能轉讓（要退出就撤退事業）";
  if (v.tn && (v.tn.contracts.length > 0 || Object.keys(v.tn.bids).length > 0)) return "還有履約中的標案合約或投標中的案子，不能出售";
  if (Object.values(s.group.tj?.bids ?? {}).some((b) => key in b.shares)) return "這個事業還在共同企業體的投標裡，不能出售";
  if (v.rv?.plan) return "這個事業有待決定的改善計畫，先決定再說";
  if (v.cmIn?.deals.length) return "這個事業還有承包中的委託，不能出售（先在「集團間往來」卡結束委託）";
  if (dayOf(s) - v.since < SALE.minAgeDays) return `開辦要滿 ${SALE.minAgeDays} 天才能出售`;
  return null;
}

export class VentureSaleService {
  constructor(
    private readonly repo: Repo,
    private readonly now: () => number,
    private readonly host: JvHost,
    private readonly relations: RelationService,
    private readonly nameOf: (mallId: number) => string,
  ) {}

  propose(seller: number, buyerKey: string, vkey: string, price: number): SaleView {
    const buyer = mallIdOf(buyerKey);
    if (buyer === null) throw new ServiceError(404, "事業只能賣給真人集團");
    if (buyer === seller) throw new ServiceError(400, "請選擇另一座商場");
    if (!this.repo.mallById(buyer)) throw new ServiceError(404, "找不到這座商場");
    this.host.assertInWorld(seller);
    this.host.assertInWorld(buyer);
    this.host.assertCanInteract?.(seller);
    if (this.host.related?.(seller, buyer)) throw new ServiceError(400, "關係企業（有共同經營者）之間不能買賣事業");
    if (this.relations.value(keyOf(seller), keyOf(buyer)) < SALE.minRelation) throw new ServiceError(400, `雙方關係值要 ${SALE.minRelation} 以上`);
    const s = this.host.peek(seller);
    const blocker = saleBlocker(s, vkey);
    if (blocker) throw new ServiceError(400, blocker);
    const { min, max } = salePriceRange(valueOfVenture(ventures(s)[vkey]!, vkey));
    if (!Number.isInteger(price) || price < min || price > max) throw new ServiceError(400, `成交價要在 ${money(min)}–${money(max)}（估值的 ${SALE.minMult * 100}%–${SALE.maxMult * 100}%）`);
    if (this.repo.salesPending().some((x) => x.seller_mall === seller && x.vkey === vkey)) throw new ServiceError(400, "這個事業已經有一份出售邀請在等回覆");
    const t = this.now();
    const lastDone = this.repo.salesOf(seller, 50).find((x) => x.seller_mall === seller && x.status === "done");
    if (lastDone && t - (lastDone.done_at ?? 0) < SALE.cooldownMs) throw new ServiceError(429, "剛賣過事業，要隔一陣子（約 30 個遊戲日）才能再賣");
    const id = this.repo.addSale(seller, buyer, vkey, kindOf(vkey), price, t, t + SALE.inviteMs);
    return this.view(this.repo.saleById(id)!, seller);
  }

  respond(mall: number, id: number, accept: boolean): SaleView {
    const d = this.deal(id);
    if (d.buyer_mall !== mall) throw new ServiceError(403, "只有被邀請的集團能回覆");
    if (d.status !== "pending") throw new ServiceError(400, "這份邀請已經處理過了");
    const t = this.now();
    if (t >= d.expires_at) {
      this.repo.setSale(id, "expired", t);
      throw new ServiceError(400, "這份邀請已經過期了");
    }
    if (!accept) {
      this.repo.setSale(id, "declined", t);
      return this.view(this.repo.saleById(id)!, mall);
    }
    this.host.assertCanInteract?.(mall);
    this.execute(d);
    return this.view(this.repo.saleById(id)!, mall);
  }

  cancel(mall: number, id: number): SaleView {
    const d = this.deal(id);
    if (d.seller_mall !== mall) throw new ServiceError(403, "只有賣方能撤回");
    if (d.status !== "pending") throw new ServiceError(400, "這份邀請已經處理過了");
    this.repo.setSale(id, "cancelled", this.now());
    return this.view(this.repo.saleById(id)!, mall);
  }

  /** 成交：賣方取回現金並把事業拿出來、收價款 → 買方付價款並接手；買方失敗就整筆還原 */
  private execute(d: SaleRow): void {
    const seller = d.seller_mall;
    const buyer = d.buyer_mall;
    this.host.assertInWorld(seller);
    this.host.assertInWorld(buyer);
    if (this.host.related?.(seller, buyer)) throw new ServiceError(400, "關係企業之間不能買賣事業");
    if (this.relations.value(keyOf(seller), keyOf(buyer)) < SALE.minRelation) throw new ServiceError(400, "雙方關係值已經低於門檻");
    const pre = this.host.peek(buyer);
    if (!pre.group || !groupMode(pre)) throw new ServiceError(400, "買方要先設立集團並啟用資金分配");
    if ((pre.group.treasury ?? 0) < d.price) throw new ServiceError(400, `集團庫不夠：成交價 ${money(d.price)}`);
    // 買方能不能多一個這種事業：用真實的開辦規則試一次（等級、同類事業多開門檻、最多幾間）
    const probe = structuredClone(pre);
    probe.group!.treasury = (probe.group!.treasury ?? 0) + ALL_VENTURE_BY_KIND[d.kind]!.cost * 10;
    const gate = foundVenture(probe, d.kind, { day: dayOf(probe) }, { from: "treasury" });
    if (gate) throw new ServiceError(400, `買方還不能再開這種事業：${gate}`);
    const sellerName = this.nameOf(seller);
    const buyerName = this.nameOf(buyer);
    let moved: GState | null = null;
    let pulledCash = 0;
    let ventureName = "";
    // 1. 賣方：再檢查一次、價格還在範圍內、取回現金、事業拿出來、收價款
    this.host.mutate(seller, (s) => {
      const blocker = saleBlocker(s, d.vkey);
      if (blocker) throw new ServiceError(400, blocker);
      const v = ventures(s)[d.vkey]!;
      const { min, max } = salePriceRange(valueOfVenture(v, d.vkey));
      if (d.price < min || d.price > max) throw new ServiceError(400, "事業的估值已經變動，成交價不在合理範圍，請賣方重新報價");
      pulledCash = Math.round(v.cash ?? 0);
      moved = structuredClone(v);
      ventureName = v.name ?? specOfKey(d.vkey)?.name ?? d.vkey;
      s.group!.treasury = (s.group!.treasury ?? 0) + pulledCash + d.price;
      delete ventures(s)[d.vkey];
      addLog(s, "info", `🏷️ 把事業「${ventureName}」賣給「${buyerName}」：成交價 ${money(d.price)}，事業現金 ${money(pulledCash)} 一併收回集團庫。`);
    });
    // 2. 買方：付價款、接手；失敗就把賣方還原
    try {
      this.host.mutate(buyer, (s) => {
        if (!s.group || (s.group.treasury ?? 0) < d.price) throw new ServiceError(400, "集團庫不夠");
        const v = structuredClone(moved!) as GState;
        const key = nextInstanceKey(s.ventures, d.kind);
        s.group.treasury! -= d.price;
        v.cash = 0;
        v.profit = -d.price;
        v.since = dayOf(s);
        delete v.tn;
        delete v.rv;
        delete v.jv;
        delete v.event;
        if (v.name && takenNames(s).has(v.name)) delete v.name;
        s.ventures ??= {};
        (s.ventures as Record<string, GState>)[key] = v;
        addLog(s, "build", `🏷️ 向「${sellerName}」買下事業「${ventureName}」，成交價 ${money(d.price)}。`);
      });
    } catch (e) {
      this.host.mutate(seller, (s) => {
        s.group!.treasury = (s.group!.treasury ?? 0) - pulledCash - d.price;
        ventures(s)[d.vkey] = moved!;
      });
      throw e;
    }
    this.repo.setSale(d.id, "done", this.now());
  }

  tick(): void {
    const t = this.now();
    for (const d of this.repo.salesPending()) if (t >= d.expires_at) this.repo.setSale(d.id, "expired", t);
  }

  private deal(id: number): SaleRow {
    const d = Number.isInteger(id) ? this.repo.saleById(id) : undefined;
    if (!d) throw new ServiceError(404, "找不到這份出售邀請");
    return d;
  }

  list(mall: number): SaleView[] {
    return this.repo.salesOf(mall).map((d) => this.view(d, mall));
  }

  /** 賣方可出售的事業與估值區間（給畫面） */
  sellable(mall: number): { vkey: string; name: string; value: number; min: number; max: number; blocker: string | null }[] {
    const s = this.host.peek(mall);
    return Object.entries(ventures(s))
      .filter(([k]) => SPECS[kindOf(k)])
      .map(([k, v]) => {
        const value = valueOfVenture(v, k);
        const r = salePriceRange(value);
        return { vkey: k, name: v.name ?? specOfKey(k)?.name ?? k, value, min: r.min, max: r.max, blocker: saleBlocker(s, k) };
      });
  }

  view(d: SaleRow, mall: number): SaleView {
    const role = d.seller_mall === mall ? "seller" : "buyer";
    return {
      id: d.id,
      role,
      status: d.status,
      kindName: ALL_VENTURE_BY_KIND[d.kind]?.name ?? d.kind,
      vkey: d.vkey,
      ventureName: role === "seller" ? ((ventures(this.host.peek(d.seller_mall))[d.vkey]?.name) ?? specOfKey(d.vkey)?.name ?? d.vkey) : specOfKey(d.vkey)?.name ?? d.vkey,
      otherName: this.nameOf(role === "seller" ? d.buyer_mall : d.seller_mall),
      price: d.price,
      createdAt: d.created_at,
      expiresAt: d.expires_at,
    };
  }
}
