// 股東會（階段 6.2）：持股 ≥ 5% 的股東可以提議案，所有個人股東照持股比例投票；規則在 shared/src/game/shareholder.ts。
// 議案四種：集團改名、發放股利、選任管事者（沒人持股過半時）、解散集團（特別決議）。通過就由 host 執行。
// 沒有設立集團的商場也有股東會，但只能提「選任管事者」（不然沒人過半時，大股東沒有任何換掉管事者的辦法）。
// 公司（商場）持有的股份不投票（只領股利與清算款）；庫藏股不算。表決權重＝結算當下每位投票人的持股（投完票再把股份轉走，權重跟著走，不會重複計）。
import { dormancyOf, RESOLUTION, RESOLUTION_KIND, canPropose, resolutionPayloadError, tally, type ResolutionKind, type ResolutionView, type ResolutionsView } from "@coidle/shared";
import type { Repo, ResolutionRow } from "../db/repo";
import { ServiceError } from "../services/errors";

export interface ResolutionHost {
  assertEquityMall(mallId: number): void;
  hasGroup(mallId: number): boolean;
  /** 被某個集團持股過半（由集團掌權者管事，選任沒有意義） */
  groupRun(mallId: number): boolean;
  outstanding(mallId: number): number;
  /** 表決權：個人持股＋自己掌權的集團持股 */
  votingShares(mallId: number, userId: number): number;
  controllerOf(mallId: number): number | null;
  isMember(mallId: number, userId: number): boolean;
  userName(userId: number): string;
  equityBlocker(userId: number): string | null;
  /** 執行：丟出 ServiceError 表示這件議案現在做不了（議案標成 failed） */
  rename(mallId: number, name: string): void;
  dividend(mallId: number, amount: number, proposer: number): void;
  appoint(mallId: number, userId: number): void;
  dissolve(mallId: number, proposer: number): void;
  exit(mallId: number, proposer: number, payload: { op?: string; price?: number; keepLand?: boolean }): void;
  log(mallId: number, text: string): void;
}

const parse = (r: ResolutionRow): ResolutionView["payload"] => {
  try {
    return JSON.parse(r.payload) as ResolutionView["payload"];
  } catch {
    return {};
  }
};

export class ResolutionService {
  constructor(
    private readonly repo: Repo,
    private readonly now: () => number,
    private readonly host: ResolutionHost,
  ) {}

  /** 有投票權的股數：流通股 − 公司持有 */
  eligible(mallId: number): number {
    // 長期未上線（≥ 10 天）的個人股東這段期間不計入分母：他們沒辦法投票，不該讓活躍股東的議案永遠過不了（docs/group-inactive-holders.md 第二期 B）
    const dormant = this.repo.holdingsOfMall(mallId).filter((h) => dormancyOf(this.repo.lastSeenOf(h.userId), this.now()) === "dormant").reduce((a, h) => a + h.shares, 0);
    return Math.max(1, this.host.outstanding(mallId) - this.repo.mallSharesTotal(`m:${mallId}`) - dormant);
  }

  private counts(r: ResolutionRow): { yes: number; no: number } {
    let yes = 0;
    let no = 0;
    for (const v of this.repo.votesOf(r.id)) {
      const w = this.host.votingShares(r.mall_id, v.userId);
      if (v.yes) yes += w;
      else no += w;
    }
    return { yes, no };
  }

  /** 沒有集團、又沒人持股過半的商場：股東會只用來選任管事者 */
  private appointOnly(mallId: number): boolean {
    return !this.host.hasGroup(mallId) && !this.host.groupRun(mallId) && this.host.controllerOf(mallId) === null;
  }

  private blockerFor(mallId: number, userId: number, kind?: ResolutionKind): string | null {
    // 出讓／撤店一律要表決（即使有人持股過半）
    if (kind !== "exit" && !this.host.hasGroup(mallId) && !this.appointOnly(mallId)) return "已經有人持股過半，由他管事，不需要開股東會";
    const mine = this.host.votingShares(mallId, userId);
    if (mine <= 0) return "你不是這座商場的股東";
    if (!canPropose(mine, this.eligible(mallId))) return `提案要持股至少 ${RESOLUTION.proposePct}%`;
    if (this.repo.openResolutions(mallId).length >= RESOLUTION.maxOpen) return "已經有一件議案在投票中，等它結束";
    return null;
  }

  view(mallId: number, userId: number): ResolutionsView {
    // 撤店表決通過後商場就不存在了
    if (!this.repo.mallById(mallId)) return { mallId, canPropose: false, proposeBlocked: "這座商場已經撤店", eligible: 0, list: [], appointOnly: false };
    const blocked = this.blockerFor(mallId, userId);
    const list = this.repo.resolutionsOfMall(mallId).map((r): ResolutionView => {
      const c = this.counts(r);
      const p = parse(r);
      const def = RESOLUTION_KIND[r.kind as ResolutionKind] ?? { name: r.kind, icon: "📄", special: false };
      const mineVote = this.repo.votesOf(r.id).find((v) => v.userId === userId);
      return {
        id: r.id,
        mallId,
        kind: r.kind as ResolutionKind,
        kindName: def.name,
        icon: def.icon,
        special: def.special,
        payload: { ...p, ...(p.userId ? { userName: this.host.userName(p.userId) } : {}) },
        proposer: r.proposer,
        proposerName: this.host.userName(r.proposer),
        createdAt: r.created_at,
        closesAt: r.closes_at,
        status: r.status,
        closedAt: r.closed_at,
        note: r.note,
        yes: c.yes,
        no: c.no,
        eligible: this.eligible(mallId),
        mine: mineVote ? mineVote.yes : null,
        myShares: this.host.votingShares(mallId, userId),
        mineProposal: r.proposer === userId,
      };
    });
    const appointOnly = !this.host.hasGroup(mallId) && (this.appointOnly(mallId) || list.some((r) => r.status === "open"));
    return { mallId, canPropose: blocked === null, proposeBlocked: blocked, eligible: this.eligible(mallId), list, appointOnly };
  }

  propose(userId: number, mallId: number, kind: ResolutionKind, payload: { name?: string; amount?: number; userId?: number; op?: string; price?: number; keepLand?: boolean }): ResolutionsView {
    this.host.assertEquityMall(mallId);
    if (!(kind in RESOLUTION_KIND)) throw new ServiceError(400, "不認得這種議案");
    const why = this.host.equityBlocker(userId);
    if (why) throw new ServiceError(403, why);
    const blocked = this.blockerFor(mallId, userId, kind);
    if (blocked) throw new ServiceError(blocked.startsWith("已經有一件") ? 429 : 403, blocked);
    if (kind !== "appoint" && kind !== "exit" && !this.host.hasGroup(mallId)) throw new ServiceError(403, "沒有設立集團的商場，股東會只能選任管事者");
    const bad = resolutionPayloadError(kind, payload);
    if (bad) throw new ServiceError(400, bad);
    if (kind === "appoint") {
      if (this.host.controllerOf(mallId) !== null) throw new ServiceError(409, "已經有人持股過半，他就是管事的人，不需要選任");
      if (!this.host.isMember(mallId, payload.userId!)) throw new ServiceError(404, "只能選任這座商場的現任成員");
    }
    const failed = this.repo.lastFailedResolutionAt(mallId, kind);
    if (failed !== null && this.now() - failed < RESOLUTION.cooldownMs) throw new ServiceError(429, `這類議案剛被否決，約 ${Math.ceil((RESOLUTION.cooldownMs - (this.now() - failed)) / 3_600_000)} 小時後才能再提`);
    const clean = kind === "rename" ? { name: payload.name!.trim() } : kind === "dividend" ? { amount: payload.amount } : kind === "appoint" ? { userId: payload.userId } : kind === "exit" ? { op: payload.op, price: payload.price, keepLand: payload.keepLand } : {};
    const id = this.repo.addResolution({ mallId, kind, payload: JSON.stringify(clean), proposer: userId, at: this.now(), closesAt: this.now() + RESOLUTION.voteMs });
    this.host.log(mallId, `${this.host.userName(userId)} 提出股東會議案「${RESOLUTION_KIND[kind].name}」，投票期 1 真實日`);
    // 提案人預設投贊成
    this.repo.putVote(id, userId, true, this.now());
    this.evaluate(id);
    return this.view(mallId, userId);
  }

  vote(userId: number, resolutionId: number, yes: boolean): ResolutionsView {
    const r = this.repo.resolutionById(resolutionId);
    if (!r || r.status !== "open") throw new ServiceError(404, "這件議案已經結束了");
    this.host.assertEquityMall(r.mall_id);
    if (this.host.votingShares(r.mall_id, userId) <= 0) throw new ServiceError(403, "只有股東可以投票");
    const why = this.host.equityBlocker(userId);
    if (why) throw new ServiceError(403, why);
    this.repo.putVote(resolutionId, userId, yes, this.now());
    this.evaluate(resolutionId);
    return this.view(r.mall_id, userId);
  }

  /** 提案人撤回（只能撤自己的、還在投票中的） */
  withdraw(userId: number, resolutionId: number): ResolutionsView {
    const r = this.repo.resolutionById(resolutionId);
    if (!r || r.status !== "open") throw new ServiceError(404, "這件議案已經結束了");
    if (r.proposer !== userId) throw new ServiceError(403, "只有提案人可以撤回");
    this.repo.closeResolution(r.id, "withdrawn", this.now(), "提案人撤回");
    return this.view(r.mall_id, userId);
  }

  /** 計票：定局（含提前定局）就結案並執行 */
  evaluate(resolutionId: number): void {
    const r = this.repo.resolutionById(resolutionId);
    if (!r || r.status !== "open") return;
    const c = this.counts(r);
    const kind = r.kind as ResolutionKind;
    const t = tally({ kind, yes: c.yes, no: c.no, eligible: this.eligible(r.mall_id), ended: this.now() >= r.closes_at });
    if (t.status === "open") return;
    const p = parse(r);
    const def = RESOLUTION_KIND[kind];
    if (t.status === "rejected") {
      this.repo.closeResolution(r.id, this.now() >= r.closes_at && !t.quorum ? "expired" : "rejected", this.now(), t.why);
      this.host.log(r.mall_id, `股東會議案「${def.name}」未通過：${t.why}（贊成 ${c.yes.toLocaleString()}／反對 ${c.no.toLocaleString()}）`);
      return;
    }
    try {
      if (kind === "rename") this.host.rename(r.mall_id, String(p.name));
      else if (kind === "dividend") this.host.dividend(r.mall_id, Number(p.amount), r.proposer);
      else if (kind === "appoint") this.host.appoint(r.mall_id, Number(p.userId));
      else if (kind === "exit") this.host.exit(r.mall_id, r.proposer, p as { op?: string; price?: number; keepLand?: boolean });
      else this.host.dissolve(r.mall_id, r.proposer);
      this.repo.closeResolution(r.id, "passed", this.now(), t.why);
      this.host.log(r.mall_id, `股東會議案「${def.name}」通過並已執行（贊成 ${c.yes.toLocaleString()}／反對 ${c.no.toLocaleString()}）`);
    } catch (e) {
      const msg = e instanceof ServiceError ? e.message : "執行失敗";
      this.repo.closeResolution(r.id, "failed", this.now(), `通過但無法執行：${msg}`);
      this.host.log(r.mall_id, `股東會議案「${def.name}」通過，但現在沒辦法執行：${msg}`);
    }
  }

  /** 定時呼叫：結算到期的議案 */
  tick(): void {
    for (const r of this.repo.openResolutions()) {
      try {
        this.evaluate(r.id);
      } catch {
        // 單件出問題不影響其他；下次 tick 再試
      }
    }
  }
}
