// 商場 REIT（階段 6.4 第一版：售後租回）。規則在 shared/src/game/reit.ts。
// 流程：管事的人開放認購 N 口（上限＝店面帳面價值 30%）→ 投資人先搶先贏、錢包付款（手續費離開遊戲、股款進商場現金）
// → 商場每個遊戲日付租金到在途（sim/reit.ts）→ 這裡定時按口數發給持有人（扣 20% 所得稅離開遊戲）→ 管事的人可贖回（原價，商場現金付）。
// 守恆：錢包 ＋ 商場現金 ＋ 在途租金 ＋ 離開遊戲的（手續費、稅）＝不變。
import { REIT, corporateCost, reitDailyRent, reitHolderCap, reitMaxOffer, reitPayout, type MallState, type ReitState, type ReitView } from "@coidle/shared";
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
}

const led = (now: number, kind: "reit_buy" | "reit_rent" | "reit_redeem", note: string) => ({ kind, note, at: now });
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
      dailyRent: reitDailyRent(r),
      maxOffer: reitMaxOffer(s.shops, s.equipment, r),
      holderCap: reitHolderCap(r.units + r.offered),
      ...(userId !== undefined ? { mine: { units: this.repo.reitUnitsOf(mallId, userId) } } : {}),
      rentPerUnit: Math.floor(REIT.unitPrice * REIT.dailyYield),
      paidTotal: r.paidTotal ?? 0,
    };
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
  offer(mallId: number, userId: number, units: number): ReitView {
    this.host.assertEquityMall(mallId);
    this.host.assertAuthority(mallId, userId, "開放 REIT 認購");
    this.host.assertCanInteract(mallId);
    if (this.repo.isSandbox(mallId)) throw new ServiceError(403, "測試商場不能發行 REIT");
    if (!Number.isInteger(units) || units < 1) throw new ServiceError(400, "口數要是 1 以上的整數");
    const s = this.host.peek(mallId);
    const max = reitMaxOffer(s.shops, s.equipment, s.reit);
    if (units > max) throw new ServiceError(409, `最多還能開放 ${max.toLocaleString()} 口（店面帳面價值的 ${Math.round(REIT.maxShareOfAssets * 100)}%）`);
    this.host.mutate(mallId, (m) => {
      const r = (m.reit ??= fresh());
      r.offered += units;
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

  /** 管事的人：全部贖回（原價，商場現金付；先把在途租金發完，零頭回商場） */
  redeem(mallId: number, userId: number): ReitView {
    this.host.assertEquityMall(mallId);
    this.host.assertAuthority(mallId, userId, "贖回 REIT");
    this.host.assertCanInteract(mallId);
    const r0 = this.host.peek(mallId).reit;
    if (!r0 || r0.units <= 0) throw new ServiceError(409, "目前沒有人持有 REIT");
    this.payout(mallId);
    const s = this.host.peek(mallId);
    const r = s.reit!;
    const cost = r.units * REIT.unitPrice;
    if (s.funds < cost) throw new ServiceError(402, `商場現金不夠：贖回要 ${cost.toLocaleString()}`);
    const holders = this.repo.reitHolders(mallId);
    const name = this.host.mallName(mallId);
    this.repo.tx(() => {
      this.host.mutate(mallId, (m) => {
        const x = m.reit!;
        m.funds += x.unpaid - cost;
        x.unpaid = 0;
        x.units = 0;
        x.offered = 0;
      });
      for (const h of holders) {
        this.repo.addCash(h.userId, h.units * REIT.unitPrice, led(this.now(), "reit_redeem", `${name} 贖回 REIT ${h.units.toLocaleString()} 口`));
        this.repo.setReitUnits(mallId, h.userId, 0);
      }
      this.repo.touchReitOffering(mallId, false);
    });
    return this.view(mallId, userId);
  }

  /** 定時呼叫：發租金 */
  tick(): void {
    for (const m of this.repo.reitMalls()) {
      try {
        this.payout(m);
      } catch {
        // 單一商場出問題不影響其他
      }
    }
  }
}
