// 商場 REIT（階段 6.4 第一版：售後租回）。規則在 shared/src/game/reit.ts。
// 流程：管事的人開放認購 N 口（上限＝店面帳面價值 30%）→ 投資人先搶先贏、錢包付款（手續費離開遊戲、股款進商場現金）
// → 商場每個遊戲日付租金到在途（sim/reit.ts）→ 這裡定時按口數發給持有人（扣 20% 所得稅離開遊戲）→ 管事的人可贖回（原價，商場現金付）。
// 守恆：錢包 ＋ 商場現金 ＋ 在途租金 ＋ 離開遊戲的（手續費、稅）＝不變。
import { REIT, RELATED_STAKE_PCT, TICKS_PER_DAY, corporateCost, reitDailyRent, reitHolderCap, reitInDefault, reitMaxOffer, reitPayout, reitYieldBlocker, reitYieldOf, type MallState, type ReitState, type ReitView } from "@coidle/shared";
import type { Repo } from "../db/repo";
import { ServiceError } from "../services/errors";

export interface ReitHost {
  assertEquityMall(mallId: number): void;
  assertAuthority(mallId: number, userId: number, what: string): void;
  assertCanInteract(mallId: number): void;
  equityBlocker(userId: number): string | null;
  mallName(mallId: number): string;
  peek(mallId: number): MallState;
  mutate(mallId: number, fn: (s: MallState) => void): void;
  outstanding(mallId: number): number;
  /** 商場股份持有比例 ≥ 20% 的關聯人 */
  sharesOf(mallId: number, userId: number): number;
  userName(userId: number): string;
}

const led = (now: number, kind: "reit_buy" | "reit_rent" | "reit_redeem" | "reit_sell", note: string) => ({ kind, note, at: now });
const fresh = (): ReitState => ({ units: 0, offered: 0, unpaid: 0 });

export class ReitService {
  constructor(
    private readonly repo: Repo,
    private readonly now: () => number,
    private readonly host: ReitHost,
  ) {}

  view(mallId: number, userId?: number): ReitView {
    const s = this.host.peek(mallId);
    const r = s.reit ?? fresh();
    return {
      mallId,
      mallName: this.host.mallName(mallId),
      unitPrice: REIT.unitPrice,
      units: r.units,
      offered: r.offered,
      dailyRent: reitDailyRent(r, s.tick),
      maxOffer: reitMaxOffer(s.shops, s.equipment, r),
      holderCap: reitHolderCap(r.units + r.offered),
      ...(userId !== undefined ? { mine: { units: this.repo.reitUnitsOf(mallId, userId) } } : {}),
      rentPerUnit: Math.floor(REIT.unitPrice * reitYieldOf(r)),
      paidTotal: r.paidTotal ?? 0,
      yield: reitYieldOf(r),
      arrears: r.arrears ?? 0,
      ...(r.leaseEnd !== undefined && r.units > 0 ? { leaseDaysLeft: Math.ceil((r.leaseEnd - s.tick) / TICKS_PER_DAY) } : {}),
      inDefault: reitInDefault(r),
      ...(userId !== undefined ? { related: this.isRelated(mallId, userId) } : {}),
      asks: this.repo.reitAsks(mallId).map((a) => ({ id: a.id, mallId, mallName: this.host.mallName(mallId), sellerName: this.host.userName(a.seller), units: a.units, price: a.price, mine: a.seller === userId })),
    };
  }

  /** 關聯人：持有商場股份 ≥ 20%（定價審查：左手賣右手買，不能認購） */
  isRelated(mallId: number, userId: number): boolean {
    const total = this.host.outstanding(mallId);
    return total > 0 && this.host.sharesOf(mallId, userId) >= Math.ceil(total * RELATED_STAKE_PCT);
  }

  /** 開放認購中的 REIT（所有人看得到） */
  openOffers(userId?: number): ReitView[] {
    const out: ReitView[] = [];
    for (const m of this.repo.reitOfferingMalls()) {
      const v = this.view(m, userId);
      if (v.offered > 0) out.push(v);
    }
    return out;
  }

  /** 我持有的 */
  mine(userId: number): ReitView[] {
    return this.repo.reitUnitsOfUser(userId).map((h) => this.view(h.mallId, userId));
  }

  /** 管事的人：開放認購（可追加；總量不超過店面價值 30%） */
  offer(mallId: number, userId: number, units: number, yieldRate?: number): ReitView {
    this.host.assertEquityMall(mallId);
    this.host.assertAuthority(mallId, userId, "開放 REIT 認購");
    this.host.assertCanInteract(mallId);
    if (this.repo.isSandbox(mallId)) throw new ServiceError(403, "測試商場不能發行 REIT");
    if (!Number.isInteger(units) || units < 1) throw new ServiceError(400, "口數要是 1 以上的整數");
    const s = this.host.peek(mallId);
    if (reitInDefault(s.reit)) throw new ServiceError(409, "租金違約中，補齊欠租前不能再開放認購");
    const locked = (s.reit?.units ?? 0) + (s.reit?.offered ?? 0) > 0;
    const y = locked ? reitYieldOf(s.reit) : (yieldRate ?? REIT.dailyYield);
    if (locked && yieldRate !== undefined && Math.abs(yieldRate - y) > 1e-12) throw new ServiceError(409, "已有口數在外，租金率不能改");
    const yWhy = reitYieldBlocker(y);
    if (yWhy) throw new ServiceError(409, yWhy);
    const max = reitMaxOffer(s.shops, s.equipment, s.reit);
    if (units > max) throw new ServiceError(409, `最多還能開放 ${max.toLocaleString()} 口（店面帳面價值的 ${Math.round(REIT.maxShareOfAssets * 100)}%）`);
    this.host.mutate(mallId, (m) => {
      const r = (m.reit ??= fresh());
      r.offered += units;
      r.yield = y;
    });
    this.repo.touchReitOffering(mallId, true);
    return this.view(mallId, userId);
  }

  /** 管事的人：收回還沒賣掉的認購 */
  cancelOffer(mallId: number, userId: number): ReitView {
    this.host.assertEquityMall(mallId);
    this.host.assertAuthority(mallId, userId, "收回 REIT 認購");
    this.host.mutate(mallId, (m) => {
      if (m.reit) m.reit.offered = 0;
    });
    this.repo.touchReitOffering(mallId, false);
    return this.view(mallId, userId);
  }

  /** 投資人認購：錢包付款，股款進商場現金，手續費離開遊戲 */
  buy(userId: number, mallId: number, units: number): ReitView {
    this.host.assertEquityMall(mallId);
    this.host.assertCanInteract(mallId);
    if (!Number.isInteger(units) || units < 1) throw new ServiceError(400, "口數要是 1 以上的整數");
    if (this.repo.isSandbox(mallId)) throw new ServiceError(403, "測試商場不能發行 REIT");
    const why = this.host.equityBlocker(userId);
    if (why) throw new ServiceError(403, why);
    if (this.repo.member(mallId, userId) || this.repo.hasLeftMall(mallId, userId)) throw new ServiceError(403, "自家商場的成員與離開的人不能認購自己的 REIT");
    if (this.isRelated(mallId, userId)) throw new ServiceError(403, "持有這座商場 20% 以上股份的關聯人不能認購它的 REIT（定價審查）");
    const s = this.host.peek(mallId);
    const r = s.reit;
    if (!r || r.offered < units) throw new ServiceError(409, `開放認購的口數只剩 ${(r?.offered ?? 0).toLocaleString()}`);
    const cap = reitHolderCap(r.units + r.offered);
    const mine = this.repo.reitUnitsOf(mallId, userId);
    if (mine + units > cap) throw new ServiceError(409, `單一投資人最多持有 ${cap.toLocaleString()} 口`);
    const c = corporateCost(units, REIT.unitPrice);
    if (this.repo.walletOf(userId) < c.total) throw new ServiceError(402, `錢包不夠：${units.toLocaleString()} 口要 ${c.total.toLocaleString()}（含手續費）`);
    const name = this.host.mallName(mallId);
    this.repo.tx(() => {
      this.repo.addCash(userId, -c.total, led(this.now(), "reit_buy", `${name} 認購 REIT ${units.toLocaleString()} 口（含手續費 ${c.fee.toLocaleString()}）`));
      this.host.mutate(mallId, (m) => {
        const x = m.reit!;
        x.offered -= units;
        if (x.units <= 0) x.leaseEnd = m.tick + REIT.termDays * TICKS_PER_DAY;
        x.units += units;
        m.funds += c.amount;
      });
      this.repo.setReitUnits(mallId, userId, mine + units);
      if ((this.host.peek(mallId).reit?.offered ?? 0) <= 0) this.repo.touchReitOffering(mallId, false);
    });
    return this.view(mallId, userId);
  }

  /** 把在途租金發給持有人（扣稅）；零頭留在在途。回傳發出的毛額 */
  payout(mallId: number): number {
    const r = this.host.peek(mallId).reit;
    if (!r || r.unpaid <= 0) return 0;
    const { rows, paid } = reitPayout(r.unpaid, this.repo.reitHolders(mallId));
    if (paid <= 0) return 0;
    const name = this.host.mallName(mallId);
    this.repo.tx(() => {
      this.host.mutate(mallId, (m) => {
        m.reit!.unpaid -= paid;
      });
      for (const x of rows) this.repo.addCash(x.userId, x.net, led(this.now(), "reit_rent", `${name} REIT 租金 ${x.gross.toLocaleString()}，稅 ${x.tax.toLocaleString()}`));
    });
    return paid;
  }

  /** 管事的人：全部贖回（原價，商場現金付；欠租與在途租金先清完） */
  redeem(mallId: number, userId: number): ReitView {
    this.host.assertEquityMall(mallId);
    this.host.assertAuthority(mallId, userId, "贖回 REIT");
    this.host.assertCanInteract(mallId);
    this.redeemAll(mallId);
    return this.view(mallId, userId);
  }

  /** 持有人：租金違約（連續欠租超過門檻）後可請求強制贖回；商場要有現金 */
  forceRedeem(mallId: number, userId: number): ReitView {
    this.host.assertEquityMall(mallId);
    this.host.assertCanInteract(mallId);
    if (this.repo.reitUnitsOf(mallId, userId) <= 0) throw new ServiceError(403, "你沒有持有這座商場的 REIT");
    if (!reitInDefault(this.host.peek(mallId).reit)) throw new ServiceError(409, `商場還沒違約（連續欠租要超過 ${REIT.defaultDays} 個遊戲日）`);
    this.redeemAll(mallId);
    return this.view(mallId, userId);
  }

  private redeemAll(mallId: number): void {
    const r0 = this.host.peek(mallId).reit;
    if (!r0 || r0.units <= 0) throw new ServiceError(409, "目前沒有人持有 REIT");
    const owed = (r0.arrears ?? 0) + r0.units * REIT.unitPrice;
    if (this.host.peek(mallId).funds < owed) throw new ServiceError(402, `商場現金不夠：贖回要 ${owed.toLocaleString()}（含欠租）`);
    // 欠租先補進在途、一起發給持有人
    if ((r0.arrears ?? 0) > 0) {
      this.host.mutate(mallId, (m) => {
        const x = m.reit!;
        m.funds -= x.arrears ?? 0;
        x.unpaid += x.arrears ?? 0;
        x.arrears = 0;
        x.streak = 0;
      });
    }
    this.payout(mallId);
    const s = this.host.peek(mallId);
    const r = s.reit!;
    const cost = r.units * REIT.unitPrice;
    const holders = this.repo.reitHolders(mallId);
    const name = this.host.mallName(mallId);
    this.repo.tx(() => {
      this.host.mutate(mallId, (m) => {
        const x = m.reit!;
        m.funds += x.unpaid - cost;
        x.unpaid = 0;
        x.units = 0;
        x.offered = 0;
        delete x.leaseEnd;
        x.streak = 0;
      });
      for (const h of holders) {
        this.repo.addCash(h.userId, h.units * REIT.unitPrice, led(this.now(), "reit_redeem", `${name} 贖回 REIT ${h.units.toLocaleString()} 口`));
        this.repo.setReitUnits(mallId, h.userId, 0);
      }
      this.repo.deleteReitAsksOfMall(mallId);
      this.repo.touchReitOffering(mallId, false);
    });
  }

  // ── 二級市場：持有人掛賣、別人買（價格 50%–150% 面額；買賣各 0.5% 手續費離開遊戲）
  ask(userId: number, mallId: number, units: number, price: number): ReitView {
    this.host.assertEquityMall(mallId);
    if (!Number.isInteger(units) || units < 1) throw new ServiceError(400, "口數要是 1 以上的整數");
    if (!Number.isInteger(price) || price < REIT.unitPrice * 0.5 || price > REIT.unitPrice * 1.5) throw new ServiceError(409, `每口價格要是整數，在面額的 50%–150% 內（${REIT.unitPrice * 0.5}–${REIT.unitPrice * 1.5}）`);
    const held = this.repo.reitUnitsOf(mallId, userId);
    const asked = this.repo.reitAsks(mallId).filter((a) => a.seller === userId).reduce((x, a) => x + a.units, 0);
    if (held - asked < units) throw new ServiceError(409, `可掛賣的口數只有 ${Math.max(0, held - asked).toLocaleString()}`);
    this.repo.addReitAsk(mallId, userId, units, price, this.now());
    return this.view(mallId, userId);
  }

  cancelAsk(userId: number, askId: number): ReitView {
    const a = this.repo.reitAskById(askId);
    if (!a || a.seller !== userId) throw new ServiceError(404, "找不到這張掛賣");
    this.repo.setReitAsk(askId, 0);
    return this.view(a.mall_id, userId);
  }

  buyAsk(userId: number, askId: number, units: number): ReitView {
    const a = this.repo.reitAskById(askId);
    if (!a) throw new ServiceError(404, "這張掛賣已經不存在");
    const mallId = a.mall_id;
    this.host.assertEquityMall(mallId);
    if (!Number.isInteger(units) || units < 1 || units > a.units) throw new ServiceError(400, `口數要在 1–${a.units}`);
    if (a.seller === userId) throw new ServiceError(409, "不能買自己的掛賣");
    const why = this.host.equityBlocker(userId);
    if (why) throw new ServiceError(403, why);
    if (this.repo.member(mallId, userId) || this.repo.hasLeftMall(mallId, userId)) throw new ServiceError(403, "自家商場的成員與離開的人不能持有自己的 REIT");
    if (this.isRelated(mallId, userId)) throw new ServiceError(403, "持有這座商場 20% 以上股份的關聯人不能持有它的 REIT");
    const r = this.host.peek(mallId).reit;
    const total = (r?.units ?? 0) + (r?.offered ?? 0);
    const mine = this.repo.reitUnitsOf(mallId, userId);
    if (mine + units > reitHolderCap(total)) throw new ServiceError(409, `單一投資人最多持有 ${reitHolderCap(total).toLocaleString()} 口`);
    if (this.repo.reitUnitsOf(mallId, a.seller) < units) {
      this.repo.setReitAsk(askId, 0);
      throw new ServiceError(409, "賣方的口數已經不夠，這張掛賣作廢");
    }
    const amount = units * a.price;
    const fee = Math.ceil(amount * REIT.tradeFee);
    if (this.repo.walletOf(userId) < amount + fee) throw new ServiceError(402, `錢包不夠：要 ${(amount + fee).toLocaleString()}（含手續費）`);
    const name = this.host.mallName(mallId);
    this.repo.tx(() => {
      this.repo.addCash(userId, -(amount + fee), led(this.now(), "reit_buy", `${name} 買進 REIT ${units.toLocaleString()} 口 @ ${a.price.toLocaleString()}（含手續費 ${fee.toLocaleString()}）`));
      this.repo.addCash(a.seller, amount - fee, led(this.now(), "reit_sell", `${name} 賣出 REIT ${units.toLocaleString()} 口 @ ${a.price.toLocaleString()}（扣手續費 ${fee.toLocaleString()}）`));
      this.repo.setReitUnits(mallId, a.seller, this.repo.reitUnitsOf(mallId, a.seller) - units);
      this.repo.setReitUnits(mallId, userId, mine + units);
      this.repo.setReitAsk(askId, a.units - units);
    });
    return this.view(mallId, userId);
  }

  /** 定時呼叫：發租金；租約到期且商場有現金就自動贖回 */
  tick(): void {
    for (const m of this.repo.reitMalls()) {
      try {
        this.payout(m);
        const s = this.host.peek(m);
        const r = s.reit;
        if (r && r.units > 0 && r.leaseEnd !== undefined && s.tick >= r.leaseEnd && s.funds >= (r.arrears ?? 0) + r.units * REIT.unitPrice) this.redeemAll(m);
      } catch {
        // 單一商場出問題不影響其他
      }
    }
  }
}
