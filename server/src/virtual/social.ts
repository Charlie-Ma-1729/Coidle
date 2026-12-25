import { CATEGORY_BY_ID, JOINT_PROMO_COOLDOWN_MS, PERSONAS, categoryHasStock, npcAcceptsAlliance, type DirectoryEntry, type PostType, type VirtualPersona, UNDERCURRENT, ROWDY_MIN_LEVEL, SMEAR_MIN_LEVEL, TROLL_MIN_LEVEL, TAX_MIN_LEVEL } from "@coidle/shared";
import type { Repo } from "../db/repo";
import type { MallService } from "../services/mallService";
import { ServiceError } from "../services/errors";

// 虛擬玩家的社交行為（取代舊 npcActor 的出手）：搶客、邀請聯名、辦聯名活動、對缺貨的商場送貨救援、結束舊協議，
// 以及回敬被搶客、回禮收到的資金。全部走真人用的同一批 API（compete／alliances／trade），所以冷卻、保護期、
// 每日上限、手續費與費用（花的是虛擬玩家自己商場的錢）自動和真人一樣。

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** 玩家搶虛擬商場的客之後，回敬的機率（沿用舊 NPC） */
export const RETALIATE_P = 0.15;
/** 收到資金後回禮的機率與比例（永遠小於收到的，不會變成賺錢管道） */
export const RECIPROCATE_P = 0.2;
export const RECIPROCATE_SHARE = 0.4;
/** 每位虛擬玩家平均每真實日出手幾次（舊 NPC 約每 3 天一次；強度高的多一點） */
const PER_DAY: Record<VirtualPersona["policy"], number> = { diligent: 0.5, periodic: 0.33, lazy: 0.18, chaotic: 0.25 };

interface Pending {
  at: number;
  mallId: number;
  kind: "retaliate" | "reciprocate";
  target: number;
  persona?: string;
  amount?: number;
}

const VIRTUAL_POSTS: Record<PostType, string[]> = {
  promo: ["這週有新菜色跟小活動，歡迎下班繞過來看看！", "週末限定的優惠開跑了，數量不多喔。 #好康", "新進的貨剛上架，店員私心推薦中。"],
  notice: ["提醒大家：今天人比較多，結帳請稍候一下。", "洗手間清掃時間調整了，造成不便請見諒。", "最近早晚溫差大，來逛街記得多帶件外套。"],
  apology: ["前幾天讓大家久等了，我們已經調整人手。", "有客人反映服務不周，真的很抱歉，會改進。"],
  talk: ["人少的時段走廊很安靜，有點喜歡這個時候。 #日常", "員工今天的午餐又是咖哩，第三天了。", "大家下雨天都怎麼打發時間呢？"],
};

export class VirtualSocial {
  private queue: Pending[] = [];
  constructor(
    private readonly repo: Repo,
    private readonly svc: MallService,
    private readonly now: () => number,
    private readonly log: (userId: number, mallId: number, action: string, detail: string) => void,
    private readonly ownerOf: (mallId: number) => number | null,
  ) {}

  private isVirtual(mallId: number): boolean {
    return this.repo.isVirtualMall(mallId);
  }

  /** 真人商場的名錄資料（虛擬商場之間不互相搶，只對真人出手；聯名則兩者都可以） */
  private entries(): DirectoryEntry[] {
    return this.svc.world.playerEntries();
  }
  private realEntries(): DirectoryEntry[] {
    return this.entries().filter((e) => !this.isVirtual(Number(e.key.slice(2))));
  }

  /** 虛擬經營者也用官方帳號發文（跟玩家同一套冷卻與審核） */
  private chat(userId: number, mallId: number, rnd: () => number): void {
    const draft = this.svc.community.virtualDraft(mallId, VIRTUAL_POSTS);
    if (!draft) return;
    try {
      const id = this.svc.community.post({ userId, mallId }, draft);
      this.svc.community.draftVirtual(id, mallId, draft);
    } catch {
      // 還在冷卻、被停權：略過
    }
  }

  /** 一次上線時，依人格機率決定要不要「出手」，出手就挑一件事做（權重同舊 NPC） */
  act(userId: number, mallId: number, p: VirtualPersona, visitsPerDay: number, rnd: () => number): void {
    const perVisit = Math.min(0.7, PER_DAY[p.policy] / Math.max(0.3, visitsPerDay));
    if (rnd() >= perVisit) {
      if (rnd() < 0.2) this.chat(userId, mallId, rnd);
      return;
    }
    const t = this.now();
    const me = this.entries().find((e) => e.key === `m:${mallId}`);
    if (!me) return;
    const real = this.realEntries();
    const pick = <T>(xs: T[]): T => xs[Math.floor(rnd() * xs.length) % xs.length]!;
    const cands: { w: number; name: string; run: () => string }[] = [];

    const hit = real.filter((e) => !this.svc.compete.blocker(mallId, e, this.levelOf(mallId)));
    if (hit.length > 0 && p.policy !== "lazy") {
      cands.push({
        w: 30,
        name: "poach",
        run: () => {
          const target = pick(hit);
          const persona = pick(PERSONAS).id;
          this.svc.compete.attack(mallId, target.key, persona);
          return `搶 ${persona} → ${target.name}`;
        },
      });
    }

    if (UNDERCURRENT.enabled && (p.policy === "chaotic" || p.policy === "diligent") && this.levelOf(mallId) >= ROWDY_MIN_LEVEL) {
      const marks = hit.filter((e) => e.level >= ROWDY_MIN_LEVEL && this.fresh(e.key));
      if (marks.length > 0) {
        cands.push({
          w: p.policy === "chaotic" ? 12 : 4,
          name: "rowdy",
          run: () => {
            const target = pick(marks);
            this.svc.compete.rowdy(mallId, target.key, userId, rnd() < 0.3 ? 1 : 2);
            this.markCovert(target.key);
            // 一半的機會順手把自己鬧出來的事寫出去
            if (this.levelOf(mallId) >= SMEAR_MIN_LEVEL && target.level >= SMEAR_MIN_LEVEL && rnd() < 0.5) {
              try {
                this.svc.compete.smear(mallId, target.key, "rowdy", userId);
                return `鬧場＋爆料 → ${target.name}`;
              } catch {
                // 錢不夠等：只算鬧場
              }
            }
            return `鬧場 → ${target.name}`;
          },
        });
      }
    }

    const mine = this.svc.peek(mallId);
    if (UNDERCURRENT.enabled && mine && mine.level >= SMEAR_MIN_LEVEL && (p.policy === "chaotic" || p.policy === "diligent")) {
      const marks = hit.filter((e) => e.level >= SMEAR_MIN_LEVEL && this.fresh(e.key) && this.svc.compete.leads(mallId, e.key).topics.length > 0);
      if (marks.length > 0) {
        cands.push({
          w: p.policy === "chaotic" ? 8 : 3,
          name: "smear",
          run: () => {
            const target = pick(marks);
            const topic = pick(this.svc.compete.leads(mallId, target.key).topics);
            this.svc.compete.smear(mallId, target.key, topic, userId);
            this.markCovert(target.key);
            return `爆料 ${topic} → ${target.name}`;
          },
        });
      }
    }

    if (UNDERCURRENT.enabled && mine && mine.level >= TROLL_MIN_LEVEL && p.policy === "chaotic") {
      const marks = hit.filter((e) => e.level >= TROLL_MIN_LEVEL && this.fresh(e.key));
      cands.push({
        w: 6,
        name: "troll",
        run: () => {
          const target = marks.length > 0 && rnd() < 0.5 ? pick(marks) : null;
          this.svc.compete.troll(mallId, target?.key ?? null, userId);
          if (target) this.markCovert(target.key);
          return target ? `洗負評 → ${target.name}` : "灌好評";
        },
      });
    }

    if (UNDERCURRENT.enabled && mine && mine.level >= TAX_MIN_LEVEL && p.policy === "diligent") {
      // 之前查到有問題的，回報到了就去檢舉
      const caught = hit.find((e) => (this.svc.compete.cases(mallId, e.key).probe?.tier ?? 0) >= 2);
      if (caught) {
        cands.push({
          w: 3,
          name: "tip",
          run: () => {
            this.svc.compete.tip(mallId, caught.key);
            return `檢舉 → ${caught.name}`;
          },
        });
      }
      const marks = hit.filter((e) => e.level >= TAX_MIN_LEVEL && this.fresh(e.key));
      if (marks.length > 0) {
        cands.push({
          w: 3,
          name: "probe",
          run: () => {
            const target = pick(marks);
            this.svc.compete.probe(mallId, target.key, userId);
            this.markCovert(target.key);
            return `查帳 → ${target.name}`;
          },
        });
      }
    }

    const views = this.svc.alliances.list(mallId);
    const known = new Set(views.map((v) => v.partnerKey));
    const friends = this.entries().filter((e) => e.key !== me.key && !known.has(e.key) && npcAcceptsAlliance(me.score, e.score) && Math.abs(e.score - me.score) <= 8);
    if (friends.length > 0 && views.length < 3) {
      cands.push({
        w: 25,
        name: "propose",
        run: () => {
          const target = pick(friends);
          this.svc.alliances.propose(mallId, target.key);
          return `邀請聯名 → ${target.name}`;
        },
      });
    }
    const ready = views.filter((v) => v.status === "active" && v.jointReadyAt <= t);
    if (ready.length > 0) {
      cands.push({
        w: 20,
        name: "joint",
        run: () => {
          const a = pick(ready);
          this.svc.alliances.joint(mallId, a.id);
          return `與「${a.partnerName}」辦聯名活動`;
        },
      });
    }
    const needy = real.filter((e) => e.stockouts > 0 && (e.stockoutCats?.length ?? 0) > 0);
    const s = this.svc.peek(mallId);
    if (needy.length > 0 && s) {
      const target = pick(needy);
      const shop = s.shops.find((x) => x.mode === "direct" && x.tenant === null && CATEGORY_BY_ID[x.category] && categoryHasStock(CATEGORY_BY_ID[x.category]!) && target.stockoutCats?.includes(CATEGORY_BY_ID[x.category]!.name) && x.stock >= 80);
      if (shop) {
        cands.push({
          w: 15,
          name: "rescue",
          run: () => {
            const qty = 60 + Math.floor(rnd() * 40);
            this.svc.trade.sendGoods(mallId, target.key, shop.id, qty);
            return `送貨 ${qty} → ${target.name}`;
          },
        });
      }
    }
    const old = views.filter((v) => v.status === "active" && t - (v.jointReadyAt - JOINT_PROMO_COOLDOWN_MS) > 6 * DAY);
    if (old.length > 0 && rnd() < 0.3) {
      cands.push({
        w: 5,
        name: "end",
        run: () => {
          const a = pick(old);
          this.svc.alliances.end(mallId, a.id);
          return `結束與「${a.partnerName}」的聯名`;
        },
      });
    }
    if (cands.length === 0) return;
    const total = cands.reduce((a, c) => a + c.w, 0);
    let r = rnd() * total;
    const chosen = cands.find((c) => (r -= c.w) < 0) ?? cands[cands.length - 1]!;
    try {
      this.log(userId, mallId, chosen.name, chosen.run());
    } catch (e) {
      if (!(e instanceof ServiceError)) console.error("virtual social failed", e);
    }
  }

  /** 同一座真人商場每真實日最多被虛擬玩家暗算一次（所有虛擬玩家合計） */
  private fresh(key: string): boolean {
    return this.now() - Number(this.repo.getMeta(`uc_covert:${key}`) ?? -DAY) >= DAY;
  }
  private markCovert(key: string): void {
    this.repo.setMeta(`uc_covert:${key}`, String(this.now()));
  }

  private levelOf(mallId: number): number {
    return this.svc.peek(mallId)?.level ?? 1;
  }

  /** 每次排程：掃新的「被搶客」與「收到資金」紀錄、排回敬與回禮，再把到時間的做掉 */
  react(): void {
    const mallIds = this.repo.virtualRows().flatMap((r) => (r.state === "active" ? this.repo.virtualMallIds(r.user_id) : []));
    if (mallIds.length === 0) return;
    const set = new Set(mallIds);
    const t = this.now();
    const lastA = Number(this.repo.getMeta("virtual_react_last") ?? 0);
    const attacks = this.repo.attacksAgainstMalls(lastA, mallIds);
    if (attacks.length > 0) this.repo.setMeta("virtual_react_last", String(attacks[attacks.length - 1]!.id));
    for (const a of attacks) {
      const mallId = Number(a.target_key.slice(2));
      if (!set.has(mallId) || this.isVirtual(a.attacker) || a.attacker <= 0) continue;
      if (["rowdy", "smear", "troll", "mole", "tip", "special"].includes(a.persona)) continue; // 鬧場與爆料是匿名的，不知道是誰就不會回敬
      if (this.hash(a.id, 33) % 1000 >= RETALIATE_P * 1000) continue;
      this.queue.push({ at: a.ts + (1 + (this.hash(a.id, 44) % 5)) * HOUR, mallId, kind: "retaliate", target: a.attacker, persona: a.persona });
    }
    const lastT = Number(this.repo.getMeta("virtual_trade_last") ?? 0);
    const gifts = this.repo.fundsGiftsToMalls(lastT, mallIds);
    if (gifts.length > 0) this.repo.setMeta("virtual_trade_last", String(gifts[gifts.length - 1]!.id));
    for (const g of gifts) {
      if (!set.has(g.to_mall) || this.isVirtual(g.from_mall) || g.from_mall <= 0) continue;
      if (this.hash(g.id, 55) % 100 >= RECIPROCATE_P * 100) continue;
      this.queue.push({ at: g.ts + (1 + (this.hash(g.id, 66) % 5)) * HOUR, mallId: g.to_mall, kind: "reciprocate", target: g.from_mall, amount: Math.floor(g.amount * 0.95 * RECIPROCATE_SHARE) });
    }
    const due = this.queue.filter((q) => q.at <= t);
    this.queue = this.queue.filter((q) => q.at > t);
    for (const q of due) {
      const owner = this.ownerOf(q.mallId);
      try {
        if (q.kind === "retaliate") {
          this.svc.compete.attack(q.mallId, `m:${q.target}`, q.persona ?? PERSONAS[0]!.id);
          if (owner) this.log(owner, q.mallId, "retaliate", `回敬 ${q.persona} → #${q.target}`);
        } else {
          this.svc.trade.sendFunds(q.mallId, `m:${q.target}`, q.amount ?? 0);
          if (owner) this.log(owner, q.mallId, "reciprocate", `回禮 ${q.amount} → #${q.target}`);
        }
      } catch (e) {
        if (!(e instanceof ServiceError)) console.error("virtual react failed", e);
      }
    }
  }

  private hash(a: number, b: number): number {
    let h = (a ^ Math.imul(b, 0x9e3779b1)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
  }

  pendingCount(): number {
    return this.queue.length;
  }
}
