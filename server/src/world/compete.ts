import type { SocialRepo } from "../db/socialRepo";
import {
  COMPETE_COOLDOWN_MS,
  COMPETE_MAX_ON_TARGET_PER_DAY,
  COMPETE_MAX_PER_DAY,
  COMPETE_NEWBIE_MS,
  COMPETE_SELF_MULT,
  COMPETE_SHIELD_MS,
  COMPETE_TARGET_MULT,
  COMPETE_TICKS,
  PERSONA_BY_ID,
  RELATED_BLOCK_TEXT,
  canCompete,
  COMPETE_SCOUT_COST,
  COMPETE_SCOUT_MS,
  competeCostScouted,
  npcNumericId,
  publicKey,
  type DirectoryEntry,
  type PersonaId,
  ROWDY,
  ROWDY_SCALES,
  type RowdyScale,
  type MallState,
  UNDERCURRENT,
  POLICE_MS,
  PROBE_MS,
  MOLE_SETTLE_MS,
  EXPOSE_VERIFY_MS,
  TAX_OFFICE_MS,
  POLICE_SOLVE_P,
  ROWDY_MIN_LEVEL,
  rowdyCost,
  STAGED_CAUGHT_TRACE,
  STAGED_MS,
  SMEAR_TOPICS,
  SMEAR_MIN_LEVEL,
  smearCost,
  WEEKLY_P,
  INTEL_DEPTS,
  PR_DEPTS,
  type SmearTopic,
  TROLL_MIN_LEVEL,
  trollCost,
  TROLL_SCALES,
  type TechSummary,
  type TrollScale,
  TROLL_PRAISE_TRACE_P,
  TROLL_TRACE_MULT,
  LEGAL_DEPTS,
  DISCLOSE_COST,
  DISCLOSE_WINDOW_MS,
  DISCLOSE_MS,
  moleCost,
  MOLE_SUCCESS_P,
  MOLE_EXPOSE_P,
  MOLE_HIT_BOOST,
  MOLE_MAX,
  MOLE_STAY_MS,
  MOLE_TRACE_MULT,
  type MoleReport,
  type TiesState,
  GANG_ROWDY_BOOST,
  GANG_TRACE_MULT,
  GUILD_DAMAGE_MULT,
  EXPOSE_GROUP_COST,
  EXPOSE_GROUP_FINE,
  SIC_COST,
  TAX_MIN_LEVEL,
  probeCost,
  PROBE_MAX_PER_DAY,
  PROBE_P,
} from "@coidle/shared";
import type { Repo } from "../db/repo";
import { ServiceError } from "../services/errors";
import { siteCompeteExposure } from "@coidle/shared";
import { competeCoef, stationOfKey } from "./siteDist";
import type { WorldService } from "./world";

// 商戰搶客：對任何商場（含 NPC）辦一場針對某類客人的促銷。
// 只能找「等級相差不遠」或「比自己大」的對象——大打小一律不行；
// 效果有界（±8%、約 12 遊戲小時），有發動冷卻、每日次數、被打到後的保護期、每天被針對的上限、新手保護。
// NPC 商場是純函式（不存狀態），所以被搶客時沒有實際損失；它只讓發動方拿到那一類客人的加成。
// NPC 商場也會（低機率）對真人商場出手，守一樣的規則：等級資格、冷卻、每日次數、對方的保護期與每日被針對上限、新手保護。

export interface CompeteHost {
  /** 町聲上跟著冒出的貼文 */
  /** 社群上最近抱怨得到的把柄（免費線索） */
  evidence?(targetKey: string): SmearTopic[];
  /** 町聲的資料表：內線潛伏名單放這裡 */
  moles?(): SocialRepo;
  /** 內線看得到的內部情報 */
  insider?(targetId: number): Omit<MoleReport, "topics" | "guard" | "pr" | "intel">;
  chatter?(e: { kind: "troll" | "smear" | "exposed"; targetKey: string; good?: boolean; posts?: number; topic?: SmearTopic; weekly?: boolean }): void;
  snapshot(mallId: number): { level: number };
  spend(mallId: number, amount: number): boolean;
  deliver(mallId: number): void;
  /** 發起方落後伺服器基準時間太多時丟出 ServiceError（沒給就不檢查） */
  assertCanInteract?(mallId: number): void;
  /** 兩座真人商場是不是關係企業（有共同的經營者）；沒給就不檢查 */
  related?(a: number, b: number): boolean;
  /** 這座商場的公關與資安科技 */
  tech?(mallId: number): Pick<TechSummary, "rowdyCatch" | "rumorMult" | "discloseBonus">;
  /** 這座商場保全部的級別（暗潮湧動） */
  rowdyState?(mallId: number): MallState["rowdy"];
  guardLevel?(mallId: number): number;
  intelLevel?(mallId: number): number;
  prLevel?(mallId: number): number;
  legalLevel?(mallId: number): number;
  /** 這座商場帳外沒被查到的最高逃稅階級 */
  evadeTier?(mallId: number): number;
  /** 和官員、幫派、自治會的關係 */
  ties?(mallId: number): TiesState;
  inGroup?(mallId: number): boolean;
  groupDirt?(mallId: number): boolean;
  /** 爆料內容在這座商場是否屬實 */
  smearTrue?(mallId: number, topic: SmearTopic): boolean;
  /** 保全抓人、警方偵辦用的亂數（測試可換掉） */
  rnd?(): number;
}

export interface CompeteResult {
  cost: number;
  target: string;
  persona: PersonaId;
  /** 對方是真人商場時才有實際損失（對外一律回 true：介面不區分真人與 NPC） */
  hurt: boolean;
}

/** attacks 表裡鬧場那一筆的客群欄（只用來算冷卻與保護期） */
export const ROWDY_PERSONA = "rowdy";
export const SMEAR_PERSONA = "smear";
export const TROLL_PERSONA = "troll";
export const MOLE_PERSONA = "mole";
export const TIP_PERSONA = "tip";

const keyToId = (key: string): number | null => (/^m:\d+$/.test(key) ? Number(key.slice(2)) : null);

export class CompeteService {
  constructor(
    private readonly repo: Repo,
    private readonly world: WorldService,
    private readonly now: () => number,
    private readonly host: CompeteHost,
  ) {}

  private rnd(): number {
    return this.host.rnd ? this.host.rnd() : Math.random();
  }

  /** 能不能對這座商場發動？回傳 null＝可以，否則回傳原因（前後端共用同一套說明） */
  blocker(attackerMall: number, target: DirectoryEntry, attackerLevel: number): string | null {
    const t = this.now();
    if (target.key === `m:${attackerMall}`) return "不能對自己的商場出手";
    const targetMall = keyToId(target.key);
    if (targetMall !== null && this.host.related?.(attackerMall, targetMall)) return RELATED_BLOCK_TEXT;
    if (!canCompete(attackerLevel, target.level)) return `你們（Lv.${attackerLevel}）比「${target.name}」（Lv.${target.level}）大太多了——商戰只能找等級相近的商場，或是以小打大`;
    const ally = (this.repo.alliancesOf(`m:${attackerMall}`, ["active"]) as { a_key: string; b_key: string }[]).some((r) => r.a_key === target.key || r.b_key === target.key);
    if (ally) return "你們有聯名協議，不能對盟友出手";
    const mine = this.repo.attacksBy(attackerMall, t - 86_400_000);
    if (t - mine.last < COMPETE_COOLDOWN_MS && mine.n > 0) return "剛出過手，還在冷卻中";
    if (mine.n >= COMPETE_MAX_PER_DAY) return "今天出手的次數已經到上限了";
    if (target.kind === "player") {
      const id = keyToId(target.key);
      const row = id === null ? undefined : this.repo.mallById(id);
      if (!row) return "找不到這座商場";
      if (t - row.created_at < COMPETE_NEWBIE_MS) return "對方是剛開張的商場，還在新手保護期";
      const on = this.repo.attacksOn(target.key, t - 86_400_000);
      if (t - on.last < COMPETE_SHIELD_MS && on.n > 0) return "對方剛被針對過，還在保護期";
      if (on.n >= COMPETE_MAX_ON_TARGET_PER_DAY) return "對方今天已經被針對太多次了";
    }
    return null;
  }

  /** 刺探一座商場：花錢換 8 小時內搶客費用 8 折（真人與 NPC 規則一樣，沒有其他資訊洩漏） */
  scout(mallId: number, targetKey: string): { target: string; cost: number; until: number } {
    const target = this.world.entries().find((e) => e.key === targetKey);
    if (!target) throw new ServiceError(404, "找不到這座商場");
    this.host.assertCanInteract?.(mallId);
    if (target.key === `m:${mallId}`) throw new ServiceError(400, "不能刺探自己的商場");
    const t = this.now();
    if ((this.repo.scoutsOf(mallId, t)[target.key] ?? 0) > 0) throw new ServiceError(400, "已經掌握他們的情報了");
    if (!this.host.spend(mallId, COMPETE_SCOUT_COST)) throw new ServiceError(400, "資金不足");
    const until = t + COMPETE_SCOUT_MS;
    this.repo.setScout(mallId, target.key, until);
    this.host.deliver(mallId);
    return { target: target.name, cost: COMPETE_SCOUT_COST, until };
  }

  scouts(mallId: number): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(this.repo.scoutsOf(mallId, this.now()))) out[publicKey(k)] = v;
    return out;
  }

  attack(mallId: number, targetKey: string, persona: string): CompeteResult {
    if (!(persona in PERSONA_BY_ID)) throw new ServiceError(400, "請選擇一種客人");
    const target = this.world.entries().find((e) => e.key === targetKey);
    if (!target) throw new ServiceError(404, "找不到這座商場");
    this.host.assertCanInteract?.(mallId);
    const me = this.host.snapshot(mallId);
    const why = this.blocker(mallId, target, me.level);
    if (why) throw new ServiceError(400, why);
    const cost = competeCostScouted(me.level, (this.repo.scoutsOf(mallId, this.now())[target.key] ?? 0) > 0);
    if (!this.host.spend(mallId, cost)) throw new ServiceError(400, "資金不足");

    const t = this.now();
    // 雙方的效果都從「伺服器基準時間的現在」起算 COMPETE_TICKS，落後的商場模擬到那個 tick 才套用
    const atTick = this.repo.serverTick(t);
    this.repo.addAttack(t, mallId, targetKey, persona);
    const myName = this.repo.mallById(mallId)?.name ?? "對面的商場";
    // 發動的一方拿到加成
    // 距離係數（7.5e）：只縮放效果幅度（同站 1、遠距離 0.1），沒有位置時 c＝1、與以前相同
    const c = competeCoef(this.repo, `m:${mallId}`, targetKey);
    const selfMult = 1 + (COMPETE_SELF_MULT - 1) * c;
    const hitMult = 1 - (1 - COMPETE_TARGET_MULT) * c * siteCompeteExposure(stationOfKey(this.repo, targetKey));
    this.repo.addMail(mallId, "poach_gain", { persona, mult: selfMult, ticks: COMPETE_TICKS, who: target.name }, t, t, atTick);
    // 真人商場被搶的一方受到有界的損失
    const targetId = keyToId(targetKey);
    if (targetId !== null) {
      this.repo.addMail(targetId, "poach_hit", { persona, mult: hitMult, ticks: COMPETE_TICKS, who: myName, key: `m:${mallId}` }, t, t, atTick);
      this.host.deliver(targetId);
    }
    this.host.deliver(mallId);
    return { cost, target: target.name, persona: persona as PersonaId, hurt: true };
  }

  /** 派人鬧場（暗潮湧動）：和搶客共用冷卻、每日次數與對方的保護期。出手者匿名。 */
  rowdy(mallId: number, targetKey: string, userId = 0, scale: RowdyScale = 2): { cost: number; target: string } {
    if (!UNDERCURRENT.enabled) throw new ServiceError(400, "尚未開放");
    const target = this.world.entries().find((e) => e.key === targetKey);
    if (!target) throw new ServiceError(404, "找不到這座商場");
    this.host.assertCanInteract?.(mallId);
    const me = this.host.snapshot(mallId);
    if (me.level < ROWDY_MIN_LEVEL) throw new ServiceError(400, `商場 Lv.${ROWDY_MIN_LEVEL} 才能派人鬧場`);
    if (target.level < ROWDY_MIN_LEVEL) throw new ServiceError(400, "對方是剛起步的小商場，不能鬧場");
    const why = this.blocker(mallId, target, me.level);
    if (why) throw new ServiceError(400, why);
    const cost = Math.round(rowdyCost(me.level) * ROWDY_SCALES[scale].cost);
    if (!this.host.spend(mallId, cost)) throw new ServiceError(400, "資金不足");

    const t = this.now();
    this.repo.addAttack(t, mallId, targetKey, ROWDY_PERSONA);
    const targetId = keyToId(targetKey);
    const gang = this.host.ties?.(mallId).gang !== undefined;
    // 有沒有抓到、查不查得出來，要看對方怎麼應對：收場後在 tickIncidents 決定
    const id = this.repo.addIncident({ ts: t, kind: "rowdy", attacker: mallId, userId, targetKey, cost, caught: false, solveAt: 0 });
    this.repo.setIncidentScale(id, scale);
    if (targetId !== null) {
      const c = competeCoef(this.repo, `m:${mallId}`, targetKey);
      const boost = (gang ? GANG_ROWDY_BOOST : 1) * (this.host.ties?.(targetId).guild ? GUILD_DAMAGE_MULT : 1);
      this.repo.addMail(targetId, "rowdy_hit", { id, scale, c, boost, gang }, t, t, this.repo.serverTick(t));
      this.host.deliver(targetId);
    }
    return { cost, target: target.name };
  }

  /** 這座商場當下可以被做文章的狀況（NPC 商場沒有內部狀況，一律沒有） */
  smearIssues(targetKey: string): SmearTopic[] {
    const id = keyToId(targetKey);
    if (!UNDERCURRENT.enabled || id === null) return [];
    return SMEAR_TOPICS.filter((x) => this.host.smearTrue?.(id, x.id)).map((x) => x.id);
  }

  /** 正在對方那裡潛伏中 */
  planted(mallId: number, targetKey: string): boolean {
    return !!this.host.moles?.().infiltrationsOf(mallId, this.now()).some((x) => x.target_key === targetKey);
  }

  private reportOn(targetKey: string): MoleReport {
    const id = keyToId(targetKey);
    const inside = id === null ? undefined : this.host.insider?.(id);
    return {
      topics: this.smearIssues(targetKey),
      guard: id === null ? 0 : (this.host.guardLevel?.(id) ?? 0),
      pr: id === null ? 0 : (this.host.prLevel?.(id) ?? 0),
      intel: id === null ? 0 : (this.host.intelLevel?.(id) ?? 0),
      legal: inside?.legal ?? 0,
      details: inside?.details ?? [],
      plans: inside?.plans ?? [],
      crews: inside?.crews ?? [],
      shady: inside?.shady ?? [],
    };
  }

  /** 我方剛派人鬧過這裡、還沒寫成文章 */
  private staged(mallId: number, targetKey: string): { caught: boolean } | null {
    const hit = this.repo.lastIncident(mallId, targetKey, "rowdy", this.now() - STAGED_MS);
    if (!hit) return null;
    const written = this.repo.lastIncident(mallId, targetKey, "smear", hit.ts - 1);
    return written ? null : { caught: hit.caught };
  }

  /** 這家目前在跑的查帳／內線／爆料：畫面用來顯示「還要多久」與查帳結果 */
  cases(mallId: number, targetKey: string): { probe: { until: number; tier: number | null } | null; moleUntil: number; exposeUntil: number } {
    const since = this.now() - DISCLOSE_WINDOW_MS;
    const pending = (kind: string) => {
      const c = this.repo.latestCase(mallId, targetKey, kind, since);
      return c && !c.done ? c.solve_at : 0;
    };
    const p = this.repo.latestCase(mallId, targetKey, "probe", since);
    return { probe: p ? { until: p.solve_at, tier: p.done ? p.scale : null } : null, moleUntil: pending("mole"), exposeUntil: pending("expose") };
  }

  /** 對這座商場手上有的線索：社群抱怨＋潛伏中的內線情報 */
  leads(mallId: number, targetKey: string): { topics: SmearTopic[]; report: MoleReport | null; until: number } {
    const row = this.host.moles?.().infiltrationsOf(mallId, this.now()).find((x) => x.target_key === targetKey);
    const report = row ? this.reportOn(targetKey) : null;
    const own: SmearTopic[] = this.staged(mallId, targetKey) ? ["rowdy"] : [];
    return { topics: [...new Set([...own, ...(this.host.evidence?.(targetKey) ?? []), ...(report?.topics ?? [])])], report, until: row?.until_ts ?? 0 };
  }

  /** 每個遊戲日抽一次曝光；時間到就撤出 */
  tickMoles(): void {
    const db = this.host.moles?.();
    if (!UNDERCURRENT.enabled || !db) return;
    const t = this.now();
    for (const m of db.infiltrationsDue(t - 4 * 3_600_000)) {
      if (m.until_ts <= t) {
        db.endInfiltration(m.attacker, m.target_key);
        continue;
      }
      db.checkInfiltration(m.attacker, m.target_key, t);
      if (this.rnd() >= MOLE_EXPOSE_P) continue;
      db.endInfiltration(m.attacker, m.target_key);
      const targetId = keyToId(m.target_key);
      const who = targetId === null ? "" : (this.repo.mallById(targetId)?.name ?? "");
      this.repo.addMail(m.attacker, "rowdy_exposed", { kind: "mole", who }, t, t, this.repo.serverTick(t));
      this.host.deliver(m.attacker);
      this.host.chatter?.({ kind: "exposed", targetKey: `m:${m.attacker}` });
    }
  }

  /** 做文章（爆料）：拿對方的狀況放大。和搶客共用冷卻、每日次數與對方的保護期。出手者匿名。 */
  smear(mallId: number, targetKey: string, topic: string, userId = 0): { cost: number; target: string } {
    if (!UNDERCURRENT.enabled) throw new ServiceError(400, "尚未開放");
    const def = SMEAR_TOPICS.find((x) => x.id === topic);
    if (!def) throw new ServiceError(400, "請選擇要爆什麼料");
    const target = this.world.entries().find((e) => e.key === targetKey);
    if (!target) throw new ServiceError(404, "找不到這座商場");
    this.host.assertCanInteract?.(mallId);
    const me = this.host.snapshot(mallId);
    if (me.level < SMEAR_MIN_LEVEL) throw new ServiceError(400, `商場 Lv.${SMEAR_MIN_LEVEL} 才能做文章`);
    if (target.level < SMEAR_MIN_LEVEL) throw new ServiceError(400, "對方規模還太小，沒有媒體會理");
    // 把自己鬧出來的事寫出去：和那次鬧場算同一件事，不再看冷卻與保護期
    const staged = def.id === "rowdy" ? this.staged(mallId, targetKey) : null;
    const why = staged ? null : this.blocker(mallId, target, me.level);
    if (why) throw new ServiceError(400, why);
    // 要有線索（社群抱怨或內線）才知道往哪打，免得亂試套出對方的狀況
    if (!staged && !this.leads(mallId, targetKey).topics.includes(def.id)) throw new ServiceError(400, `手上沒有「${def.name}」的線索：先看社群上有沒有人抱怨，或收買內線`);
    // 沒有這個狀況就做不了文章（不收費、不佔冷卻）
    if (!staged && !this.smearIssues(targetKey).includes(def.id)) throw new ServiceError(400, `對方現在沒有「${def.name}」的狀況，沒有料可寫`);
    const cost = smearCost(me.level);
    if (!this.host.spend(mallId, cost)) throw new ServiceError(400, "資金不足");

    const t = this.now();
    if (!staged) this.repo.addAttack(t, mallId, targetKey, SMEAR_PERSONA);
    const targetId = keyToId(targetKey);
    const weekly = this.rnd() < WEEKLY_P;
    const planted = this.planted(mallId, targetKey);
    const traceP = INTEL_DEPTS[targetId !== null ? (this.host.intelLevel?.(targetId) ?? 0) : 0]!.traceP * (planted ? MOLE_TRACE_MULT : 1) + (staged?.caught ? STAGED_CAUGHT_TRACE : 0);
    const traced = targetId !== null && this.rnd() < traceP;
    this.repo.addIncident({ ts: t, kind: "smear", attacker: mallId, userId, targetKey, cost, caught: traced, solveAt: traced ? t + POLICE_MS : 0 });
    if (targetId !== null) {
      const c = competeCoef(this.repo, `m:${mallId}`, targetKey);
      const damage = PR_DEPTS[this.host.prLevel?.(targetId) ?? 0]!.damage * (this.host.ties?.(targetId).guild ? GUILD_DAMAGE_MULT : 1) * (this.host.tech?.(targetId).rumorMult ?? 1);
      this.repo.addMail(targetId, "smear_hit", { topic: def.id, weekly, damage, c: c * (planted ? MOLE_HIT_BOOST : 1) }, t, t, this.repo.serverTick(t));
      this.host.chatter?.({ kind: "smear", targetKey, topic: def.id, weekly });
      this.host.deliver(targetId);
    }
    return { cost, target: target.name };
  }

  /** 水軍：沒給對象＝灌自己好評（每真實日一次）；給對象＝灌負評（和搶客共用冷卻與保護期） */
  troll(mallId: number, targetKey: string | null, userId = 0, scale: TrollScale = 1): { cost: number; target: string } {
    if (!UNDERCURRENT.enabled) throw new ServiceError(400, "尚未開放");
    this.host.assertCanInteract?.(mallId);
    const me = this.host.snapshot(mallId);
    if (me.level < TROLL_MIN_LEVEL) throw new ServiceError(400, `商場 Lv.${TROLL_MIN_LEVEL} 才能用水軍`);
    const t = this.now();
    const size = TROLL_SCALES[scale];
    const cost = Math.round(trollCost(me.level) * size.cost);
    if (targetKey === null) {
      if (this.repo.countIncidents(mallId, "troll_praise", t - 86_400_000) > 0) throw new ServiceError(400, "今天已經灌過好評了，太密集會穿幫");
      if (!this.host.spend(mallId, cost)) throw new ServiceError(400, "資金不足");
      const traced = this.rnd() < TROLL_PRAISE_TRACE_P * size.trace;
      this.repo.addIncident({ ts: t, kind: "troll_praise", attacker: mallId, userId, targetKey: `m:${mallId}`, cost, caught: traced, solveAt: traced ? t + POLICE_MS : 0 });
      this.repo.addMail(mallId, "troll_praise", { scale }, t, t, this.repo.serverTick(t));
      this.host.chatter?.({ kind: "troll", targetKey: `m:${mallId}`, good: true, posts: size.posts });
      this.host.deliver(mallId);
      return { cost, target: "" };
    }
    const target = this.world.entries().find((e) => e.key === targetKey);
    if (!target) throw new ServiceError(404, "找不到這座商場");
    if (target.level < TROLL_MIN_LEVEL) throw new ServiceError(400, "對方規模還太小，沒有多少評價可以洗");
    const why = this.blocker(mallId, target, me.level);
    if (why) throw new ServiceError(400, why);
    if (!this.host.spend(mallId, cost)) throw new ServiceError(400, "資金不足");
    this.repo.addAttack(t, mallId, targetKey, TROLL_PERSONA);
    const targetId = keyToId(targetKey);
    const planted = this.planted(mallId, targetKey);
    const traced = targetId !== null && this.rnd() < INTEL_DEPTS[this.host.intelLevel?.(targetId) ?? 0]!.traceP * TROLL_TRACE_MULT * size.trace * (planted ? MOLE_TRACE_MULT : 1);
    this.repo.addIncident({ ts: t, kind: "troll", attacker: mallId, userId, targetKey, cost, caught: traced, solveAt: traced ? t + POLICE_MS : 0 });
    if (targetId !== null) {
      const damage = PR_DEPTS[this.host.prLevel?.(targetId) ?? 0]!.damage * (this.host.tech?.(targetId).rumorMult ?? 1);
      this.repo.addMail(targetId, "troll_hit", { scale, damage, c: competeCoef(this.repo, `m:${mallId}`, targetKey) * (planted ? MOLE_HIT_BOOST : 1) }, t, t, this.repo.serverTick(t));
      this.host.chatter?.({ kind: "troll", targetKey, good: false, posts: size.posts });
      this.host.deliver(targetId);
    }
    return { cost, target: target.name };
  }

  /** 律師還在查上一件（回傳要擋的原因；沒在查是空字串） */
  traceBusy(mallId: number): string {
    return this.now() < Number(this.repo.getMeta(`trace_until:${mallId}`) ?? 0) ? "律師還在查上一件，有結果會通知" : "";
  }

  /** 發信者情報開示：玩家覺得有人在搞鬼就能委任，有沒有、查不查得到事後才知道。照樣收費 */
  disclose(mallId: number): { cost: number } {
    if (!UNDERCURRENT.enabled) throw new ServiceError(400, "尚未開放");
    const me = this.host.snapshot(mallId);
    if (me.level < TROLL_MIN_LEVEL) throw new ServiceError(400, `商場 Lv.${TROLL_MIN_LEVEL} 才能走法律途徑`);
    const t = this.now();
    const busy = this.traceBusy(mallId);
    if (busy) throw new ServiceError(400, busy);
    if (!this.host.spend(mallId, DISCLOSE_COST)) throw new ServiceError(400, "資金不足");
    this.repo.setMeta(`trace_until:${mallId}`, String(t + DISCLOSE_MS));
    const hit = this.repo.openAttack(`m:${mallId}`, t - DISCLOSE_WINDOW_MS);
    const found = !!hit && this.rnd() < Math.min(0.95, LEGAL_DEPTS[this.host.legalLevel?.(mallId) ?? 0]!.discloseP + (this.host.tech?.(mallId).discloseBonus ?? 0));
    // 沒查到也不取消警方原本的結果；查到就取比較快的那個
    if (hit) this.repo.askIncident(hit.id, found ? Math.min(Number(hit.solve_at) || Infinity, t + DISCLOSE_MS) : Number(hit.solve_at));
    // 「沒有人搞鬼」和「查不到」回報同一句，不洩漏有沒有被攻擊
    if (!found) this.repo.addMail(mallId, "trace_none", {}, t, t, this.repo.serverTick(t + DISCLOSE_MS));
    return { cost: DISCLOSE_COST };
  }

  /** 內鬼：收買對方員工打聽內情。失敗就是被抓包，出手者曝光 */
  mole(mallId: number, targetKey: string, userId = 0): { cost: number; target: string; until: number } {
    if (!UNDERCURRENT.enabled) throw new ServiceError(400, "尚未開放");
    const target = this.world.entries().find((e) => e.key === targetKey);
    if (!target) throw new ServiceError(404, "找不到這座商場");
    this.host.assertCanInteract?.(mallId);
    const me = this.host.snapshot(mallId);
    if (me.level < TROLL_MIN_LEVEL) throw new ServiceError(400, `商場 Lv.${TROLL_MIN_LEVEL} 才能安排內鬼`);
    if (target.level < TROLL_MIN_LEVEL) throw new ServiceError(400, "對方規模還太小，沒有什麼好打聽的");
    const why = this.blocker(mallId, target, me.level);
    if (why) throw new ServiceError(400, why);
    const planted = this.host.moles?.().infiltrationsOf(mallId, this.now()) ?? [];
    const settling = this.repo.pendingCases(mallId, "mole");
    if (settling.includes(targetKey)) throw new ServiceError(400, "人還在想辦法混熟，等回報");
    if (planted.some((x) => x.target_key === targetKey)) throw new ServiceError(400, "內線還在對方那裡");
    if (planted.length + settling.length >= MOLE_MAX) throw new ServiceError(400, `最多同時安插 ${MOLE_MAX} 家`);
    const cost = moleCost(me.level);
    if (!this.host.spend(mallId, cost)) throw new ServiceError(400, "資金不足");
    const t = this.now();
    this.repo.addAttack(t, mallId, targetKey, MOLE_PERSONA);
    // 成不成當下就定了，但要等人混熟（或露餡）才知道
    const ok = this.rnd() < MOLE_SUCCESS_P;
    this.repo.addIncident({ ts: t, kind: "mole", attacker: mallId, userId, targetKey, cost, caught: !ok, solveAt: t + MOLE_SETTLE_MS });
    return { cost, target: target.name, until: t + MOLE_SETTLE_MS };
  }

  /** 查帳：請徵信社查某座商場的帳，不保證查得出來。不算出手，對方不會知道 */
  probe(mallId: number, targetKey: string, userId = 0): { cost: number; target: string; until: number } {
    if (!UNDERCURRENT.enabled) throw new ServiceError(400, "尚未開放");
    const target = this.world.entries().find((e) => e.key === targetKey);
    if (!target) throw new ServiceError(404, "找不到這座商場");
    if (targetKey === `m:${mallId}`) throw new ServiceError(400, "不能查自己");
    this.host.assertCanInteract?.(mallId);
    const me = this.host.snapshot(mallId);
    if (me.level < TAX_MIN_LEVEL) throw new ServiceError(400, `商場 Lv.${TAX_MIN_LEVEL} 才能查帳`);
    const t = this.now();
    if (this.repo.countIncidents(mallId, "probe", t - 86_400_000) >= PROBE_MAX_PER_DAY) throw new ServiceError(400, "徵信社今天接不了更多案子");
    if (this.repo.pendingCases(mallId, "probe").includes(targetKey)) throw new ServiceError(400, "徵信社還在查這家，等回報");
    const cost = probeCost(me.level);
    if (!this.host.spend(mallId, cost)) throw new ServiceError(400, "資金不足");
    const targetId = keyToId(targetKey);
    const real = targetId === null ? 0 : (this.host.evadeTier?.(targetId) ?? 0);
    const tier = real > 0 && this.rnd() < PROBE_P[real]! ? real : 0;
    const id = this.repo.addIncident({ ts: t, kind: "probe", attacker: mallId, userId, targetKey, cost, caught: tier > 0, solveAt: t + PROBE_MS });
    this.repo.setIncidentScale(id, tier);
    return { cost, target: target.name, until: t + PROBE_MS };
  }

  /** 向國稅局檢舉：要先查到東西。受保護期與每日被針對次數限制 */
  tip(mallId: number, targetKey: string): { target: string } {
    if (!UNDERCURRENT.enabled) throw new ServiceError(400, "尚未開放");
    const target = this.world.entries().find((e) => e.key === targetKey);
    if (!target) throw new ServiceError(404, "找不到這座商場");
    const t = this.now();
    const hit = this.repo.openProbe(mallId, targetKey, t - DISCLOSE_WINDOW_MS);
    if (!hit) throw new ServiceError(400, "手上沒有可以檢舉的證據");
    const why = this.blocker(mallId, target, this.host.snapshot(mallId).level);
    if (why) throw new ServiceError(400, why);
    this.repo.askIncident(hit.id, 0);
    this.repo.addAttack(t, mallId, targetKey, TIP_PERSONA);
    const targetId = keyToId(targetKey);
    if (targetId !== null) {
      this.repo.addMail(targetId, "tax_tip", {}, t, t, this.repo.serverTick(t + TAX_OFFICE_MS));
      this.host.deliver(targetId);
    }
    return { target: target.name };
  }

  /** 透過熟識的官員讓對方被查：帳上真的有問題才查得出來 */
  sic(mallId: number, targetKey: string): { target: string } {
    if (!UNDERCURRENT.enabled) throw new ServiceError(400, "尚未開放");
    const target = this.world.entries().find((e) => e.key === targetKey);
    if (!target) throw new ServiceError(404, "找不到這座商場");
    this.host.assertCanInteract?.(mallId);
    if (!this.host.ties?.(mallId).official) throw new ServiceError(400, "你在公部門沒有熟人");
    const why = this.blocker(mallId, target, this.host.snapshot(mallId).level);
    if (why) throw new ServiceError(400, why);
    if (!this.host.spend(mallId, SIC_COST)) throw new ServiceError(400, "資金不足");
    const t = this.now();
    this.repo.addAttack(t, mallId, targetKey, TIP_PERSONA);
    const targetId = keyToId(targetKey);
    if (targetId !== null) {
      this.repo.addMail(targetId, "tax_tip", { official: true }, t, t, this.repo.serverTick(t + TAX_OFFICE_MS));
      this.host.deliver(targetId);
    }
    return { target: target.name };
  }

  /** 爆對手集團的黑料：是真的就壓低對方股權估值，是假的自己賠錢上新聞 */
  expose(mallId: number, targetKey: string): { target: string; until: number } {
    if (!UNDERCURRENT.enabled) throw new ServiceError(400, "尚未開放");
    const target = this.world.entries().find((e) => e.key === targetKey);
    if (!target) throw new ServiceError(404, "找不到這座商場");
    this.host.assertCanInteract?.(mallId);
    if (!this.host.inGroup?.(mallId)) throw new ServiceError(400, "要有集團才有媒體願意接你的料");
    const targetId = keyToId(targetKey);
    if (targetId === null || !this.host.inGroup(targetId)) throw new ServiceError(400, "對方不是集團企業");
    const why = this.blocker(mallId, target, this.host.snapshot(mallId).level);
    if (why) throw new ServiceError(400, why);
    if (this.repo.pendingCases(mallId, "expose").includes(targetKey)) throw new ServiceError(400, "媒體還在查證上一份料");
    if (!this.host.spend(mallId, EXPOSE_GROUP_COST)) throw new ServiceError(400, "資金不足");
    const t = this.now();
    this.repo.addAttack(t, mallId, targetKey, SMEAR_PERSONA);
    this.repo.addIncident({ ts: t, kind: "expose", attacker: mallId, userId: 0, targetKey, cost: EXPOSE_GROUP_COST, caught: false, solveAt: t + EXPOSE_VERIFY_MS });
    return { target: target.name, until: t + EXPOSE_VERIFY_MS };
  }

  /** 查帳、內線、爆料的回報時間到了。回傳 true＝處理完了 */
  private settleCase(i: { kind: string; attacker: number; target_key: string; caught: number; user_id: number }, targetId: number): boolean {
    const t = this.now();
    const who = this.repo.mallById(targetId)?.name ?? this.world.entries().find((e) => e.key === i.target_key)?.name ?? "對方";
    const tell = (text: string) => {
      this.repo.addMail(i.attacker, "intel", { text }, t, t, this.repo.serverTick(t));
      this.host.deliver(i.attacker);
    };
    if (i.kind === "probe") {
      tell(i.caught ? `🧾 徵信社回報：「${who}」的帳很可疑，可以拿去檢舉。` : `🧾 徵信社回報：「${who}」的帳沒查到東西。`);
      return true;
    }
    if (i.kind === "mole" && !i.caught) {
      this.host.moles?.().infiltrate(i.attacker, i.target_key, i.user_id, t, t + MOLE_STAY_MS);
      tell(`🕵️ 內線在「${who}」混熟了，回報開始進來。`);
      return true;
    }
    if (i.kind === "expose") {
      const real = this.host.groupDirt?.(targetId) ?? false;
      const victim = real ? targetId : i.attacker;
      if (!real) this.host.spend(i.attacker, EXPOSE_GROUP_FINE);
      this.repo.addMail(victim, "scandal", { real }, t, t, this.repo.serverTick(t));
      this.host.deliver(victim);
      tell(real ? `📰 媒體查證屬實，「${who}」集團的事見報了。` : `📰 媒體查不出「${who}」有這回事，反過來登了我們亂爆料。`);
      return true;
    }
    return false;
  }

  /** 排程：警方偵辦有結果的案子 */
  tickIncidents(): void {
    if (!UNDERCURRENT.enabled) return;
    const t = this.now();
    this.settleRowdy();
    for (const i of this.repo.incidentsDue(t)) {
      this.repo.closeIncident(i.id);
      const targetId = keyToId(i.target_key);
      const attacker = this.repo.mallById(i.attacker);
      if (!attacker) continue;
      // NPC 商場沒有對應的真人商場，回報照樣要寄給出手的人
      if (this.settleCase(i, targetId ?? -1)) continue;
      if (targetId === null) continue;
      if (i.kind === "rowdy" && i.result.endsWith("-cold")) {
        this.tellMall(targetId, "🚔 偵辦結束：抓到的人不肯供出主使，也查不到金流，這次查不出是誰。");
        continue;
      }
      // 灌自己好評被揭發：只有自己受罰
      if (i.kind === "troll_praise") {
        this.repo.addMail(i.attacker, "rowdy_exposed", { kind: i.kind }, t, t, this.repo.serverTick(t));
        this.host.deliver(i.attacker);
        continue;
      }
      const amount = Math.round(i.cost * LEGAL_DEPTS[this.host.legalLevel?.(targetId) ?? 0]!.damages);
      const comp = this.host.spend(i.attacker, amount) ? amount : 0;
      const at = this.repo.serverTick(t);
      this.repo.addMail(targetId, "rowdy_solved", { who: attacker.name, comp, kind: i.kind }, t, t, at);
      this.repo.addMail(i.attacker, "rowdy_exposed", { who: this.repo.mallById(targetId)?.name ?? "", kind: i.kind }, t, t, at);
      this.host.deliver(targetId);
      this.host.deliver(i.attacker);
    }
  }

  private tellMall(mallId: number, text: string): void {
    const t = this.now();
    this.repo.addMail(mallId, "intel", { text }, t, t, this.repo.serverTick(t));
    this.host.deliver(mallId);
  }

  /** 鬧場收場了：抓到人或留下錄影的，警方有機會查出主使（之後走一般的偵辦流程） */
  private settleRowdy(): void {
    const t = this.now();
    for (const i of this.repo.rowdyOpen()) {
      const targetId = keyToId(i.target_key);
      const r = targetId === null ? undefined : this.host.rowdyState?.(targetId);
      if (targetId === null || r?.id !== i.id) {
        // NPC 商場沒有現場；對方暫停很久、或被別件事蓋掉的，放一週後結掉
        if (targetId === null || t - i.ts > 7 * 86_400_000) this.repo.settleRowdy(i.id, "left", false, 0);
        continue;
      }
      if (!r.done || r.returnAt !== undefined) continue;
      const base = r.done === "arrested" ? ROWDY.solve.arrested : r.record ? ROWDY.solve.record : 0;
      // 監視器以上留得住畫面
      const camera = (this.host.guardLevel?.(targetId) ?? 0) >= 2 ? 1.25 : 1;
      const p = Math.min(0.9, base * ROWDY_SCALES[(i.scale as RowdyScale)]?.trace * camera * (r.gang ? GANG_TRACE_MULT : 1));
      // 有線索就會查到底：成不成當下已定（result 加 -cold＝查不出），時間到才告訴受害者
      const hit = this.rnd() < p;
      this.repo.settleRowdy(i.id, base > 0 && !hit ? `${r.done}-cold` : r.done, r.done === "arrested", base > 0 ? t + POLICE_MS : 0);
      this.tellMall(targetId, base > 0 ? `🚔 警方正在偵辦是誰指使這場鬧事，約 ${POLICE_MS / 3_600_000} 小時後有結果。` : "🚔 這次鬧事沒留下可以追查的紀錄，查不出是誰指使的。");
    }
  }

  /** NPC 能不能對這座真人商場出手？回傳 null＝可以，否則回傳原因 */
  npcBlocker(npc: DirectoryEntry, target: DirectoryEntry, opts: { ignoreLimits?: boolean } = {}): string | null {
    const t = this.now();
    if (target.kind !== "player") return "只能對真人商場出手";
    if (!canCompete(npc.level, target.level)) return `「${npc.name}」（Lv.${npc.level}）比「${target.name}」（Lv.${target.level}）大太多了`;
    const ally = (this.repo.alliancesOf(npc.key, ["active"]) as { a_key: string; b_key: string }[]).some((r) => r.a_key === target.key || r.b_key === target.key);
    if (ally) return "雙方有聯名協議，不會出手";
    if (opts.ignoreLimits) return null;
    const me = npcNumericId(npc.key.slice(2));
    const mine = this.repo.attacksBy(me, t - 86_400_000);
    if (t - mine.last < COMPETE_COOLDOWN_MS && mine.n > 0) return "剛出過手，還在冷卻中";
    if (mine.n >= COMPETE_MAX_PER_DAY) return "今天出手的次數已經到上限了";
    const id = keyToId(target.key);
    const row = id === null ? undefined : this.repo.mallById(id);
    if (!row) return "找不到這座商場";
    if (t - row.created_at < COMPETE_NEWBIE_MS) return "對方是剛開張的商場，還在新手保護期";
    const on = this.repo.attacksOn(target.key, t - 86_400_000);
    if (t - on.last < COMPETE_SHIELD_MS && on.n > 0) return "對方剛被針對過，還在保護期";
    if (on.n >= COMPETE_MAX_ON_TARGET_PER_DAY) return "對方今天已經被針對太多次了";
    return null;
  }

  /** NPC 對真人商場辦一場搶客促銷：寄一封 poach_hit（效果有界，和玩家出手一樣）；對方可以反擊 */
  npcAttack(npc: DirectoryEntry, target: DirectoryEntry, persona: string, opts: { ignoreLimits?: boolean; deliverAt?: number } = {}): void {
    if (!(persona in PERSONA_BY_ID)) throw new ServiceError(400, "請選擇一種客人");
    const why = this.npcBlocker(npc, target, opts);
    if (why) throw new ServiceError(400, why);
    const targetId = keyToId(target.key)!;
    const t = this.now();
    this.repo.addAttack(t, npcNumericId(npc.key.slice(2)), target.key, persona);
    const at = Math.max(t, opts.deliverAt ?? t);
    const hitMult = 1 - (1 - COMPETE_TARGET_MULT) * competeCoef(this.repo, npc.key, target.key) * siteCompeteExposure(stationOfKey(this.repo, target.key));
    this.repo.addMail(targetId, "poach_hit", { persona, mult: hitMult, ticks: COMPETE_TICKS, who: npc.name, key: publicKey(npc.key) }, t, at, this.repo.serverTick(at));
    if (at <= t) this.host.deliver(targetId);
  }
}
