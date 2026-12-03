// 玩家保險（階段 8.1b）的伺服器端：玩家金融業開保險公司，承保其他玩家商場的營業中斷險。規格見 docs/venture-finance.md。
// 資金路徑（equity.md 第十一條）：保費＝被保商場現金 → 保險公司事業現金；理賠＝保險公司事業現金 → 被保商場（被保人先在自己帳上領到、
// 伺服器隨後讓保險公司照付）；保險公司付不起時由系統再保險墊付（唯一的系統發放，記成債務、日後還款時離開遊戲）。
// 兩邊商場各有自己的時鐘，所以收付都走「模擬端寫 outbox → 這裡取走並清空 → 直接在對方商場上做同步修改」：寧可漏寄也不重寄。
import {
  BIZ_INSURANCE,
  exposureLimit,
  exposureOf,
  insView,
  lossRatio,
  underwriteBlock,
  cardView,
  insOf,
  reserveOf,
  type GState,
  type InsOut,
  type InsurerView,
  type MallState,
  type PolicyView,
} from "@coidle/shared";
import type { Repo } from "../db/repo";
import { ServiceError } from "../services/errors";
import { addLog } from "../sim/state";
import { payClaim, receivePremium } from "../sim/deep/financeIns";

export interface InsHost {
  peek(mallId: number): MallState;
  mutate(mallId: number, fn: (s: MallState) => void): void;
  related?(a: number, b: number): boolean;
  assertInWorld(mallId: number): void;
  assertCanInteract?(mallId: number): void;
}

const META = "ins_registry";
const META_INSURED = "ins_insured";
const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;
const ventures = (s: MallState): Record<string, GState> => (s.ventures ?? {}) as Record<string, GState>;
/** 金融業事業的實例鍵與狀態（一座商場一間） */
export function financeVentureOf(s: MallState): { key: string; v: GState } | null {
  for (const [key, v] of Object.entries(ventures(s))) if (key === "finance" || key.startsWith("finance")) return { key, v };
  return null;
}

export class InsuranceService {
  constructor(
    private readonly repo: Repo,
    private readonly now: () => number,
    private readonly host: InsHost,
    private readonly nameOf: (mallId: number) => string,
  ) {}

  // ───────── 登記簿：哪些商場開了保險業務 ─────────
  private registry(): number[] {
    try {
      const raw = this.repo.getMeta(META);
      const a = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(a) ? a.filter((x): x is number => Number.isInteger(x)) : [];
    } catch {
      return [];
    }
  }
  private saveRegistry(ids: number[]): void {
    this.repo.setMeta(META, JSON.stringify([...new Set(ids)].sort((a, b) => a - b)));
  }
  /** 保險公司開放／關閉承保後呼叫（也可以在每次 tick 自動補） */
  register(mallId: number): void {
    const ids = this.registry();
    if (!ids.includes(mallId)) this.saveRegistry([...ids, mallId]);
  }

  // ───────── 被保人這一側：查詢可選的保險公司 ─────────
  insurers(forMall: number): InsurerView[] {
    const out: InsurerView[] = [];
    for (const id of this.registry()) {
      if (id === forMall) continue;
      try {
        out.push(this.viewOf(id, forMall));
      } catch {
        /* 商場不見了就略過 */
      }
    }
    return out;
  }

  private viewOf(insurer: number, forMall: number): InsurerView {
    const s = this.host.peek(insurer);
    const fv = financeVentureOf(s);
    if (!fv) throw new ServiceError(404, "這家保險公司已經不在了");
    const ins = insView(fv.v);
    const reserve = reserveOf(fv.v);
    const liab = cardView(fv.v).liab;
    const related = this.host.related?.(forMall, insurer) ?? false;
    const block: Record<number, string | null> = {};
    for (const level of [1, 2]) block[level] = related ? "關係企業之間不能互保" : underwriteBlock(ins, reserve, liab, level, String(forMall));
    return {
      mallId: insurer,
      mallName: this.nameOf(insurer),
      ventureName: fv.v.name ?? "保險公司",
      exposure: exposureOf(ins),
      limit: Math.min(ins.maxExposure, exposureLimit(reserve, liab)),
      policies: Object.keys(ins.policies).length,
      lossRatio: lossRatio(ins),
      block,
    };
  }

  /** 保險公司這一側：自己的保單清單 */
  policiesOf(insurer: number): PolicyView[] {
    const fv = financeVentureOf(this.host.peek(insurer));
    if (!fv) return [];
    return Object.entries(insView(fv.v).policies).map(([k, p]) => ({
      insured: p.npc ? -p.since : Number(k), // 虛擬被保人用負數當清單鍵
      insuredName: p.npc?.name ?? this.nameOf(Number(k)),
      level: p.level,
      levelName: BIZ_INSURANCE[p.level]?.name ?? "",
      premiums: p.premiums,
      claims: p.claims,
    }));
  }

  /** 管理室稽核：每家保險公司的承保額度、損失率、最近 7 天保費與理賠淨流量、系統墊付；只讀 */
  adminView(): {
    mallId: number;
    mallName: string;
    open: boolean;
    exposure: number;
    limit: number;
    policies: number;
    premiums: number;
    claims: number;
    lossRatio: number;
    advance: number;
    advancedTotal: number;
    repaidTotal: number;
    week: { prem: number; claim: number; net: number };
  }[] {
    const out = [];
    for (const id of this.registry()) {
      try {
        const fv = financeVentureOf(this.host.peek(id));
        if (!fv) continue;
        const ins = insView(fv.v);
        const week = ins.recent.slice(-7).reduce((a, r) => ({ prem: a.prem + r.prem, claim: a.claim + r.claim }), { prem: 0, claim: 0 });
        out.push({
          mallId: id,
          mallName: this.nameOf(id),
          open: ins.open,
          exposure: exposureOf(ins),
          limit: Math.min(ins.maxExposure, exposureLimit(reserveOf(fv.v), cardView(fv.v).liab)),
          policies: Object.keys(ins.policies).length,
          premiums: ins.premiums,
          claims: ins.claims,
          lossRatio: lossRatio(ins),
          advance: ins.advance,
          advancedTotal: ins.advancedTotal ?? 0,
          repaidTotal: ins.repaidTotal ?? 0,
          week: { ...week, net: week.claim - week.prem },
        });
      } catch {
        /* 商場不見了 */
      }
    }
    return out;
  }

  // ───────── 投保／退保 ─────────
  /** 被保商場選一家玩家保險公司（level 1|2）。insurer = null ＝ 改回系統的霞生命保険 */
  choose(insured: number, level: number, insurer: number | null): void {
    this.host.assertInWorld(insured);
    this.host.assertCanInteract?.(insured);
    if (insurer === null) {
      this.leave(insured);
      return;
    }
    if (!Number.isInteger(insurer) || insurer === insured) throw new ServiceError(400, "請選擇另一座商場的保險公司");
    if (level !== 1 && level !== 2) throw new ServiceError(400, "保險方案要是 1 或 2");
    this.host.assertInWorld(insurer);
    if (this.host.related?.(insured, insurer)) throw new ServiceError(400, "關係企業（有共同經營者）與同集團之間不能互保");
    const sIns = this.host.peek(insurer);
    const fv = financeVentureOf(sIns);
    if (!fv) throw new ServiceError(404, "這家保險公司已經不在了");
    const sInd = this.host.peek(insured);
    if (sInd.finance?.restructure) throw new ServiceError(400, "重整期間不能更換保險");
    const why = underwriteBlock(insView(fv.v), reserveOf(fv.v), cardView(fv.v).liab, level, String(insured));
    if (why) throw new ServiceError(400, why);
    // 舊的玩家保險公司先退保
    const old = sInd.finance?.insurerMall;
    if (old !== undefined && old !== insurer) this.dropPolicy(old, insured);
    const tick = sInd.tick;
    this.host.mutate(insurer, (x) => {
      const f2 = financeVentureOf(x);
      if (!f2) throw new ServiceError(404, "這家保險公司已經不在了");
      const d = insOf(f2.v);
      // 在保險公司的最新狀態上再檢查一次（同步修改，避免兩個人同時搶最後一個額度）
      const w = underwriteBlock(d, reserveOf(f2.v), cardView(f2.v).liab, level, String(insured));
      if (w) throw new ServiceError(400, w);
      d.policies[String(insured)] = { level, since: tick, premiums: d.policies[String(insured)]?.premiums ?? 0, claims: d.policies[String(insured)]?.claims ?? 0 };
      addLog(x, "info", `🛡️ 新承保：「${this.nameOf(insured)}」（${BIZ_INSURANCE[level]!.name}）。`);
    });
    this.host.mutate(insured, (x) => {
      const f = (x.finance ??= { loans: [], history: [], score: 60, clearedAt: {}, insurance: 0, claims: {}, restructure: null, totalInterest: 0, totalClaimed: 0, nextId: 1 });
      f.insurance = level;
      f.insurerMall = insurer;
      addLog(x, "info", `🛡️ 營業中斷險改向「${this.nameOf(insurer)}」投保（${BIZ_INSURANCE[level]!.name}）。`);
    });
    this.register(insurer);
    this.saveInsured([...this.insuredList(), insured]);
  }

  /** 改回霞生命保険（方案等級維持不變） */
  leave(insured: number): void {
    const s = this.host.peek(insured);
    const old = s.finance?.insurerMall;
    if (old === undefined) throw new ServiceError(400, "目前就是向霞生命保険投保");
    this.flushOne(insured); // 先把已經產生的保費與理賠結清
    this.dropPolicy(old, insured);
    this.host.mutate(insured, (x) => {
      if (x.finance) delete x.finance.insurerMall;
      addLog(x, "info", "🛡️ 營業中斷險改回霞生命保険。");
    });
  }

  private dropPolicy(insurer: number, insured: number): void {
    try {
      this.host.mutate(insurer, (x) => {
        const fv = financeVentureOf(x);
        if (fv) delete insOf(fv.v).policies[String(insured)];
      });
    } catch {
      /* 保險公司已經不在 */
    }
  }

  // ───────── 排程：每次 tickAll ─────────
  tick(): void {
    // 被保人一側：結清保費與理賠；保險公司不見了／保單被取消就改回系統保險
    for (const insured of this.insuredList()) {
      try {
        this.tickInsured(insured);
      } catch (e) {
        console.error(`insurance tick failed for insured ${insured}`, e);
      }
    }
    // 保險公司一側：保單對不上（被保人換了方案或離開）就取消
    for (const insurer of this.registry()) {
      try {
        this.tickInsurer(insurer);
      } catch (e) {
        console.error(`insurance tick failed for insurer ${insurer}`, e);
      }
    }
  }

  private insuredList(): number[] {
    try {
      const a = JSON.parse(this.repo.getMeta(META_INSURED) ?? "[]") as unknown;
      return Array.isArray(a) ? a.filter((x): x is number => Number.isInteger(x)) : [];
    } catch {
      return [];
    }
  }
  private saveInsured(ids: number[]): void {
    this.repo.setMeta(META_INSURED, JSON.stringify([...new Set(ids)].sort((a, b) => a - b)));
  }

  private tickInsured(insured: number): void {
    const s = this.host.peek(insured);
    const insurer = s.finance?.insurerMall;
    if (insurer === undefined) {
      this.flushOne(insured);
      this.saveInsured(this.insuredList().filter((x) => x !== insured));
      return;
    }
    const sIns = (() => {
      try {
        return this.host.peek(insurer);
      } catch {
        return null;
      }
    })();
    const fv = sIns ? financeVentureOf(sIns) : null;
    const policy = fv ? insView(fv.v).policies[String(insured)] : undefined;
    if (!fv || !policy) {
      // 保險公司不見了或保單被取消：先結清，再改回系統保險
      this.flushOne(insured);
      this.host.mutate(insured, (x) => {
        if (x.finance) delete x.finance.insurerMall;
        addLog(x, "warn", "🛡️ 原本的保險公司已經停止承保，營業中斷險改回霞生命保険。");
      });
      return;
    }
    this.flushOne(insured);
  }

  private tickInsurer(insurer: number): void {
    const s = this.host.peek(insurer);
    const fv = financeVentureOf(s);
    if (!fv) {
      this.saveRegistry(this.registry().filter((x) => x !== insurer));
      return;
    }
    for (const k of Object.keys(insView(fv.v).policies)) {
      if (insView(fv.v).policies[k]!.npc) continue; // 虛擬被保人在模擬端自己收付
      const insured = Number(k);
      try {
        const si = this.host.peek(insured);
        const p = insView(fv.v).policies[k]!;
        if (si.finance?.insurerMall !== insurer || si.finance.insurance !== p.level) this.dropPolicy(insurer, insured); // 被保人自己換了方案或離開
      } catch {
        this.dropPolicy(insurer, insured); // 被保人的商場不在了
      }
    }
  }

  /** 把被保商場產生的保費與理賠，一筆一筆在保險公司的商場上入帳／付款 */
  flushOne(insured: number): void {
    const s = this.host.peek(insured);
    if (!s.finance?.insOut?.length) return;
    let taken: InsOut[] = [];
    this.host.mutate(insured, (x) => {
      taken = x.finance?.insOut ?? [];
      if (x.finance) x.finance.insOut = [];
    });
    for (const e of taken) this.apply(insured, e);
  }

  private apply(insured: number, e: InsOut): void {
    try {
      let missing = false;
      this.host.mutate(e.to, (x) => {
        const fv = financeVentureOf(x);
        if (!fv || !insView(fv.v).policies[String(insured)]) {
          missing = true;
          return;
        }
        if (e.k === "prem") receivePremium(x, fv.v, insured, e.amount, e.day);
        else {
          const r = payClaim(x, fv.v, insured, e.amount, e.day);
          addLog(x, "info", `🛡️ 理賠「${this.nameOf(insured)}」${money(e.amount)}${r.advanced > 0 ? `（其中 ${money(r.advanced)} 由系統再保險墊付）` : ""}。`);
        }
      });
      // 保險公司已經不在或保單被取消：保費退回被保人（錢不消失）；理賠沒有保險公司可扣，視同系統保險給付（被保人已領到）
      if (missing && e.k === "prem") {
        this.host.mutate(insured, (x) => {
          x.funds += e.amount;
          x.today.fixed -= e.amount;
        });
      }
    } catch (err) {
      console.error("insurance apply failed", err);
    }
  }
}
