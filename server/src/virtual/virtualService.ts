import { TECHS, techBlocker,
  GROUP_FEE,
  GROUP_MIN_LEVEL,
  GROUP_MIN_REVENUE,
  NPC_CONVERTED,
  NPC_MALLS,
  NPC_STATION,
  SITE_FEATURE,
  STATIONS,
  TICKS_PER_DAY,
  VIRTUAL,
  foundingFee,
  makeDisplayName,
  makeGroupName,
  makeMallName,
  makePersona,
  mulberry,
  nextVisitAt,
  scriptOf,
  type NameStyle,
  type GState,
  SPECS,
  dayOfTick,
  openOn,
  npcAcceptsAlliance,
  reanchor,
  stationCapacity,
  stationById,
  DEFAULT_CATCHUP_SPEED,
  findBrandWord,
  type MallState,
  type VirtualPersona,
  type VirtualPolicy,
} from "@coidle/shared";
import { randomBytes } from "node:crypto";
import { planVisit } from "../bots/bots";
import type { Repo } from "../db/repo";
import type { MallService } from "../services/mallService";
import { ServiceError } from "../services/errors";
import { VirtualSocial } from "./social";
import { advanceTo, applyCommand, createInitialState, createRng, type Command } from "../sim";
import { shadowPlan } from "./shadowPlan";

// 虛擬玩家服務（docs/virtual-players.md）：帳號是 role='virtual' 的 users，商場與集團是真正的商場與集團，
// 由這裡的控制器照人格「上線」下指令（走 MallService.runCommand，和真人同一條路）。畫面不會有任何「虛擬」字樣。

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** 真實時間 4 小時 = 1 遊戲日（TIME_SCALE=6） */
const REAL_MS_PER_GAME_DAY = DAY / 6;
const SETTINGS_KEY = "virtual:settings";

export interface VirtualSettings {
  enabled: boolean;
  maxPlayers: number;
  joinPerDay: number;
}

export interface VirtualRowView {
  userId: number;
  displayName: string;
  state: string;
  source: string;
  legacyNpc: string | null;
  persona: VirtualPersona;
  bornAt: number;
  nextAt: number;
  lastSeenAt: number;
  malls: { id: number; name: string; level: number; shops: number; funds: number; station?: string }[];
  groups: string[];
  wallet: number;
}

interface Job {
  persona: VirtualPersona;
  displayName: string;
  mallName: string;
  days: number;
  seed: number;
  state: MallState;
  d: number;
  rnd: () => number;
  source: string;
  legacyNpc?: string;
  startMs: number;
  /** 做完後落後伺服器的遊戲日數（之後靠追趕速度追上） */
  lagDays: number;
  /** 重建既有舊 NPC 的歷史：做完只換狀態，不建新帳號 */
  rebuild?: { userId: number; mallId: number; persona: VirtualPersona };
}

/** meta 鍵前綴：已用新規則重建過歷史的舊 NPC */
const REBUILT_KEY = "virtual:legacyRebuilt:";

const clampInt =(v: unknown, lo: number, hi: number, fallback: number): number => {
  const n = typeof v === "number" && Number.isFinite(v) ? Math.round(v) : fallback;
  return Math.min(hi, Math.max(lo, n));
};

export class VirtualService {
  /** 回填歷史的工作（記憶體；伺服器重啟會重新排） */
  private jobs: Job[] = [];
  private seq = 0;
  private starterChecked = false;
  private nextSweepAt = 0;
  /** 測試用：可注入亂數 */
  rng: () => number = Math.random;
  readonly social: VirtualSocial;
  /** 起始 10 位的自動建立：正式啟動（index.ts）才打開，測試預設關著（回填要跑好幾十遊戲日，很吃 CPU） */
  autoStart = false;
  /** 測試用：指定舊 NPC 回填的遊戲日範圍（並且不落後）；正式環境留 null＝依伺服器已營運的天數回填，再隨機落後 */
  legacyDays: [number, number] | null = null;
  /** 舊 NPC 轉換後落後伺服器的遊戲日範圍（之後以追趕速度追上，讓他們有等級差距） */
  legacyLag: [number, number] = [5, 80];
  /** 舊 NPC 回填天數上限（回填很吃 CPU） */
  legacyAgeCap = 300;
  /** 起始（非舊 NPC）玩家的回填遊戲日上限 */
  starterDays = 20;

  constructor(
    private readonly repo: Repo,
    private readonly svc: MallService,
    private readonly now: () => number,
  ) {
    this.syncConverted();
    this.social = new VirtualSocial(repo, svc, now, (u, m, a, d) => this.log(u, m, a, d), (mallId) => this.ownerOfMall(mallId));
  }

  /** 這座商場的創辦人（虛擬玩家）；不是虛擬玩家的就是 null */
  private ownerOfMall(mallId: number): number | null {
    const r = this.repo.virtualRows().find((v) => this.repo.virtualMallIds(v.user_id).includes(mallId));
    return r ? r.user_id : null;
  }

  // ───────── 設定（存資料庫，熱更新） ─────────
  settings(): VirtualSettings {
    let raw: Partial<VirtualSettings> = {};
    try {
      raw = JSON.parse(this.repo.getMeta(SETTINGS_KEY) ?? "{}") as Partial<VirtualSettings>;
    } catch {
      raw = {};
    }
    return {
      enabled: typeof raw.enabled === "boolean" ? raw.enabled : VIRTUAL.enabled,
      maxPlayers: clampInt(raw.maxPlayers, 0, VIRTUAL.hardMax, VIRTUAL.maxPlayers),
      joinPerDay: clampInt(raw.joinPerDay, 0, VIRTUAL.joinPerDayMax, VIRTUAL.joinPerDay),
    };
  }

  setSettings(patch: Partial<VirtualSettings>): VirtualSettings {
    const cur = this.settings();
    const next: VirtualSettings = {
      enabled: typeof patch.enabled === "boolean" ? patch.enabled : cur.enabled,
      maxPlayers: patch.maxPlayers === undefined ? cur.maxPlayers : clampInt(patch.maxPlayers, 0, VIRTUAL.hardMax, cur.maxPlayers),
      joinPerDay: patch.joinPerDay === undefined ? cur.joinPerDay : clampInt(patch.joinPerDay, 0, VIRTUAL.joinPerDayMax, cur.joinPerDay),
    };
    this.repo.setMeta(SETTINGS_KEY, JSON.stringify(next));
    return next;
  }

  /** 已轉成虛擬玩家的舊 NPC：不再用固定表佔車站名額、也不再出現在舊的 NPC 名錄 */
  private syncConverted(): void {
    try {
      for (const r of this.repo.virtualRows()) if (r.legacy_npc) NPC_CONVERTED.add(r.legacy_npc);
    } catch {
      // 資料表還沒建好（舊資料庫第一次啟動前）
    }
  }

  // ───────── 排程 ─────────
  /** 每次 tickAll 呼叫：先處理回填，再讓到時間的虛擬玩家上線，最後依機率讓新玩家加入 */
  tick(): void {
    const set = this.settings();
    if (!set.enabled) return;
    try {
      this.ensureStarters(set);
      this.stepJobs(2500);
      this.sweepClocks();
      this.visitDue(set);
      this.social.react();
      this.maybeJoin(set);
    } catch (e) {
      console.error("virtual tick failed", e);
    }
  }

  private activeRows() {
    return this.repo.virtualRows().filter((r) => r.state === "active");
  }

  /** 起始 10 位：8 位舊 NPC 就地轉換＋補足到 startCount（只做一次；已轉換的不重做） */
  private ensureStarters(set: VirtualSettings): void {
    if (this.starterChecked || !this.autoStart) return;
    this.starterChecked = true;
    const have = this.repo.virtualRows();
    const done = new Set(have.map((r) => r.legacy_npc).filter((x): x is string => !!x));
    for (const def of NPC_MALLS) {
      if (done.has(def.id) || this.jobs.some((j) => j.legacyNpc === def.id)) continue;
      const r = mulberry(this.mix(def.id));
      const { days, lagDays } = this.legacySpan(def.id);
      this.enqueue({ source: "legacy", days, lagDays, legacyNpc: def.id, mallName: def.name, policy: def.id === "skyline" || def.id === "harbor" ? "diligent" : undefined });
    }
    // 先前用舊規則（只回填 30～60 日）轉換的舊 NPC：用新規則重建一次歷史（保留帳號、商場、位置，只換遊戲狀態）
    for (const row of have) {
      if (!row.legacy_npc || this.repo.getMeta(`${REBUILT_KEY}${row.legacy_npc}`)) continue;
      const mallId = this.repo.virtualMallIds(row.user_id)[0];
      if (mallId === undefined) continue;
      const { days, lagDays } = this.legacySpan(row.legacy_npc);
      this.enqueue({ source: "legacy", days, lagDays, legacyNpc: row.legacy_npc, rebuild: { userId: row.user_id, mallId, persona: JSON.parse(row.persona_json) as VirtualPersona } });
    }
    const target = Math.min(VIRTUAL.startCount, set.maxPlayers);
    const pending = this.jobs.length;
    for (let i = have.length + pending; i < target; i++) this.enqueue({ source: "starter", days: Math.floor(this.rng() * (this.starterDays + 1)) });
  }

  /** 舊 NPC 轉換要回填幾日、之後落後幾日 */
  private legacySpan(id: string): { days: number; lagDays: number } {
    const r = mulberry(this.mix(id));
    if (this.legacyDays) return { days: this.legacyDays[0] + Math.floor(r() * (this.legacyDays[1] - this.legacyDays[0] + 1)), lagDays: 0 };
    // 活滿伺服器已營運的天數（以最早的商場為準），再落後 5～80 天：轉換後等級不會突然掉光，彼此也有差距
    const first = this.repo.allMalls().filter((m) => !m.sandbox).reduce((a, m) => Math.min(a, m.created_at), this.now());
    const age = Math.min(this.legacyAgeCap, Math.max(30, Math.floor((this.now() - first) / REAL_MS_PER_GAME_DAY)));
    const lag = Math.min(this.legacyLag[0] + Math.floor(r() * (this.legacyLag[1] - this.legacyLag[0] + 1)), Math.max(0, age - 10));
    return { days: age - lag, lagDays: lag };
  }

  private mix(s: string): number {
    let h = 2166136261;
    for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
    return h;
  }

  /** 排一份「先在記憶體裡玩 N 遊戲日」的工作；做完才建立帳號與商場，所以名錄上不會出現玩到一半的狀態 */
  private enqueue(o: { source: string; days: number; lagDays?: number; rebuild?: Job["rebuild"]; legacyNpc?: string; mallName?: string; policy?: VirtualPolicy; strong?: boolean; displayName?: string }): void {
    const seed = (this.mix(`${o.source}:${o.legacyNpc ?? this.seq}:${this.now()}`) ^ ++this.seq) >>> 0;
    const rnd = mulberry(seed);
    const persona = o.rebuild?.persona ?? makePersona(rnd, { policy: o.policy, strong: o.strong, lifespanPool: this.retention().pool });
    const names = o.rebuild ? { displayName: "", mallName: "" } : this.freshNames(rnd, o.mallName, o.displayName);
    const nowMs = this.now();
    const lagDays = o.lagDays ?? 0;
    const startMs = nowMs - (o.days + lagDays) * REAL_MS_PER_GAME_DAY;
    const startTick = this.repo.serverTick(nowMs) - (o.days + lagDays) * TICKS_PER_DAY;
    const state = createInitialState(seed, startTick, startMs);
    state.clock.speed = DEFAULT_CATCHUP_SPEED;
    state.clock.pauseOnEvents = false; // 離線照常，不因事件停下來等人
    // 每個工作自己的亂數序列
    const r = createRng(seed ^ 0x9e3779b9);
    this.jobs.push({ persona, displayName: names.displayName, mallName: names.mallName, days: o.days, seed, state, d: 0, rnd: () => r.next(), source: o.source, legacyNpc: o.legacyNpc, startMs, lagDays, rebuild: o.rebuild });
  }

  private freshNames(rnd: () => number, mallName?: string, displayName?: string): { displayName: string; mallName: string } {
    const mallNames = new Set(this.repo.allMalls().map((m) => m.name));
    const userNames = new Set(this.repo.allUsers().map((u) => u.display_name));
    let mall = mallName ?? makeMallName(rnd);
    for (let i = 0; i < 30 && (mallNames.has(mall) || (!mallName && findBrandWord(mall))); i++) mall = makeMallName(rnd);
    let disp = displayName ?? makeDisplayName(rnd, this.retention().nameStyle);
    for (let i = 0; i < 30 && (userNames.has(disp) || (!displayName && findBrandWord(disp))); i++) disp = makeDisplayName(rnd, this.retention().nameStyle);
    return { displayName: disp, mallName: mall };
  }

  /** 在時間預算內把回填工作往前推；做完的建立帳號與商場 */
  private stepJobs(budgetMs: number): void {
    const t0 = Date.now();
    while (this.jobs.length > 0 && Date.now() - t0 < budgetMs) {
      const job = this.jobs[0]!;
      while (job.d < job.days && Date.now() - t0 < budgetMs) this.simulateDay(job);
      if (job.d >= job.days) {
        this.jobs.shift();
        try {
          this.finishJob(job);
        } catch (e) {
          console.error("virtual finish failed", e);
        }
      }
    }
  }

  /** 回填的一遊戲日：和 `npm run sim` 的機器人一樣的決策（planVisit），只是照人格的上線頻率才動手 */
  private simulateDay(job: Job): void {
    const p = job.persona;
    const gap = Math.max(1, Math.round(6 / Math.max(0.2, p.visitsPerDay)));
    const present = job.d % gap === 0;
    let s = job.state;
    if (job.d === 0) {
      const r = applyCommand(s, { type: "setGuestPrefs", complaintStance: p.stance, autoReplyReviews: p.autoReply }, { id: "virtual", name: "v" });
      if (r.ok) s = r.state;
    }
    if (present) {
      for (const cmd of planVisit(p.policy, s, job.rnd)) {
        if (job.rnd() < p.mistake) continue;
        const r = applyCommand(s, cmd, { id: "virtual", name: "v" });
        if (r.ok) s = r.state;
      }
    }
    const end = s.tick + TICKS_PER_DAY;
    let guard = 0;
    while (s.tick < end && guard++ < 40) {
      s = advanceTo(s, end, { nobodyPresent: !present });
      if (s.clock.holds.events.length > 0) {
        const r = applyCommand(s, { type: "resolveAllDefault" }, { id: "virtual", name: "v" });
        if (r.ok) s = r.state;
        s.clock.holds.events = [];
      }
    }
    job.state = s;
    job.d++;
  }

  private finishJob(job: Job): void {
    const nowMs = this.now();
    const spanMs = (job.days + job.lagDays) * REAL_MS_PER_GAME_DAY;
    if (job.rebuild) {
      const { userId, mallId } = job.rebuild;
      const s = job.state;
      s.clock.speed = DEFAULT_CATCHUP_SPEED;
      s.clock.lag = job.lagDays * TICKS_PER_DAY;
      reanchor(s.clock, s.tick, nowMs);
      this.svc.installState(mallId, s);
      this.repo.backdate(userId, mallId, nowMs - spanMs);
      this.repo.setVirtualBorn(userId, nowMs - spanMs);
      if (job.legacyNpc) this.repo.setMeta(`${REBUILT_KEY}${job.legacyNpc}`, String(nowMs));
      this.log(userId, mallId, "join", `重建歷史 ${job.days} 遊戲日、落後 ${job.lagDays} 日追趕（${job.persona.policy}）`);
      return;
    }
    const userId = this.createAccount(job.displayName, nowMs - spanMs);
    if (job.legacyNpc) {
      NPC_CONVERTED.add(job.legacyNpc);
      this.retireLegacy(job.legacyNpc);
    }
    const station = job.legacyNpc && NPC_STATION[job.legacyNpc] && SITE_FEATURE.enabled ? NPC_STATION[job.legacyNpc] : undefined;
    const { mallId } = this.svc.createMall(userId, job.mallName);
    const s = job.state;
    s.clock.speed = DEFAULT_CATCHUP_SPEED;
    s.clock.lag = job.lagDays * TICKS_PER_DAY;
    reanchor(s.clock, s.tick, nowMs);
    this.svc.installState(mallId, s);
    this.repo.backdate(userId, mallId, nowMs - spanMs);
    this.repo.setLastSeen(userId, nowMs - Math.floor(job.rnd() * 3 * HOUR));
    this.pickSite(mallId, userId, station);
    this.repo.insertVirtual({ userId, persona: job.persona, nextAt: nextVisitAt(job.persona, nowMs, this.rng), bornAt: nowMs - spanMs, source: job.source, legacyNpc: job.legacyNpc });
    this.log(userId, mallId, "join", `${job.source}${job.legacyNpc ? `:${job.legacyNpc}` : ""} 回填 ${job.days} 遊戲日${job.lagDays ? `、落後 ${job.lagDays} 日追趕` : ""}（${job.persona.policy}）`);
  }

  private createAccount(displayName: string, createdAt: number): number {
    let name = "";
    for (let i = 0; i < 20; i++) {
      name = `v${randomBytes(4).toString("hex")}`;
      if (!this.repo.userByName(name)) break;
    }
    const id = this.repo.createVirtualUser(name, displayName, createdAt);
    return id;
  }

  /** 舊 NPC 轉換後：從舊名錄隱藏，並結束對它的協議與邀請（舊的 n: 代號已經不存在） */
  private retireLegacy(npcId: string): void {
    try {
      this.svc.world.npc.set(npcId, { hidden: true });
    } catch (e) {
      console.error("hide legacy npc failed", e);
    }
    const key = `n:${npcId}`;
    try {
      for (const p of this.svc.alliances.pendingForNpc()) if (p.npcKey === key) this.svc.alliances.npcRespond(p.id, false);
      for (const a of this.svc.alliances.activeWithNpc()) if (a.npcKey === key) this.svc.alliances.npcEnd(a.id);
    } catch (e) {
      console.error("end legacy alliances failed", e);
    }
  }

  // ───────── 選車站：每站虛擬占比 ≤ 40%、至少留 2 個名額給真人 ─────────
  private pickSite(mallId: number, userId: number, prefer?: string): void {
    if (!SITE_FEATURE.enabled) return;
    const used = this.svc.virtualSiteUsed();
    const virtualMalls = new Set<number>();
    for (const r of this.repo.virtualRows()) for (const id of this.repo.virtualMallIds(r.user_id)) virtualMalls.add(id);
    const virtualAt: Record<string, number> = {};
    for (const x of this.repo.allSites()) if (virtualMalls.has(x.mallId)) virtualAt[x.station] = (virtualAt[x.station] ?? 0) + 1;
    const ok = (id: string, relax = false): boolean => {
      const st = stationById(id);
      if (!st) return false;
      const cap = stationCapacity(st);
      const u = used[id] ?? 0;
      if (u >= cap) return false;
      if (relax) return true;
      return cap - u > VIRTUAL.stationKeepFree && (virtualAt[id] ?? 0) + 1 <= Math.max(1, Math.floor(cap * VIRTUAL.stationShare));
    };
    const pool = STATIONS.filter((st) => ok(st.id));
    const choice = prefer && ok(prefer, true) ? prefer : pool.length > 0 ? pool[Math.floor(this.rng() * pool.length)]!.id : undefined;
    if (!choice) return;
    try {
      this.svc.chooseSite(mallId, userId, choice);
    } catch (e) {
      console.error("virtual site failed", e);
    }
  }

  // ───────── 加入 ─────────
  /** 自動加入：每次排程抽一次，平均每真實日 joinMeanPerDay 位；受人數上限、每日上限與名錄占比限制 */
  private maybeJoin(set: VirtualSettings): void {
    if (set.joinPerDay <= 0 || this.jobs.length > 0) return;
    const active = this.activeRows();
    if (active.length >= set.maxPlayers) return;
    const nowMs = this.now();
    const todays = this.repo.virtualRows().filter((r) => r.source === "auto" && r.born_at > nowMs - DAY).length;
    if (todays >= set.joinPerDay) return;
    // tickAll 約每 30 秒一次：一天 2880 次
    if (this.rng() < VIRTUAL.joinMeanPerDay / 2880) this.enqueue({ source: "auto", days: 0 });
  }

  /** 管理室手動加入（不計入每日自動額度，但受人數上限限制）。回傳新玩家的編號 */
  addManual(o: { policy?: VirtualPolicy; displayName?: string; mallName?: string; malls?: number } = {}): number {
    const set = this.settings();
    if (this.activeRows().length >= set.maxPlayers) throw new ServiceError(409, `已達虛擬玩家人數上限 ${set.maxPlayers}（可以先在上限欄調高）`);
    const nowMs = this.now();
    const seed = (this.mix(`manual:${this.seq}:${nowMs}`) ^ ++this.seq) >>> 0;
    const rnd = mulberry(seed);
    const persona = makePersona(rnd, { policy: o.policy, lifespanPool: this.retention().pool });
    if (o.malls !== undefined) persona.maxMalls = clampInt(o.malls, 1, VIRTUAL.maxMallsHard, 1);
    const names = this.freshNames(rnd, o.mallName?.trim() || undefined, o.displayName?.trim() || undefined);
    const userId = this.createAccount(names.displayName, nowMs);
    const { mallId } = this.svc.createMall(userId, names.mallName);
    this.pickSite(mallId, userId);
    this.repo.insertVirtual({ userId, persona, nextAt: nowMs + 60_000, bornAt: nowMs, source: "manual" });
    this.setPrefs(mallId, userId, names.displayName, persona);
    this.log(userId, mallId, "join", `manual（${persona.policy}）`);
    return userId;
  }

  private setPrefs(mallId: number, userId: number, displayName: string, p: VirtualPersona): void {
    try {
      this.svc.runCommand(mallId, { id: userId, displayName }, { type: "setGuestPrefs", complaintStance: p.stance, autoReplyReviews: p.autoReply });
    } catch {
      // 偏好設不上就用預設
    }
  }

  // ───────── 上線 ─────────
  private visitDue(set: VirtualSettings): void {
    const nowMs = this.now();
    const due = this.activeRows().filter((r) => r.next_at <= nowMs).slice(0, VIRTUAL.maxPerTick);
    void set;
    for (const r of due) {
      try {
        this.visit(r.user_id);
      } catch (e) {
        console.error(`virtual visit failed for ${r.user_id}`, e);
        this.repo.setVirtualNext(r.user_id, nowMs + HOUR);
      }
    }
  }

  /** 一次「上線」：替名下每座商場照人格下指令，再看要不要發股利、開新商場、成立集團 */
  visit(userId: number): { commands: number; malls: number } {
    const row = this.repo.virtualRows().find((r) => r.user_id === userId);
    if (!row) throw new ServiceError(404, "找不到這位玩家");
    const nowMs = this.now();
    const persona = JSON.parse(row.persona_json) as VirtualPersona;
    // 棄坑：停止下指令，商場照引擎的預設離線處理（客訴等依離線偏好）
    if (persona.lifespanDays > 0 && nowMs - row.born_at > persona.lifespanDays * DAY && row.source !== "legacy") {
      this.repo.setVirtualState(userId, "abandoned");
      this.log(userId, 0, "abandon", `${persona.lifespanDays} 天後棄坑`);
      return { commands: 0, malls: 0 };
    }
    this.repo.vouchUser(userId);
    const user = { id: userId, displayName: row.display_name };
    const rnd = mulberry((this.mix(`${userId}:${nowMs}`) ^ row.next_at) >>> 0);
    let commands = 0;
    const mallIds = this.repo.virtualMallIds(userId).filter((id) => this.repo.groupOfHq(id) === null);
    for (const mallId of mallIds) {
      this.keepRunning(mallId, user);
      const s = this.svc.sync(mallId);
      const plan = [...planVisit(persona.policy, s, rnd), ...shadowPlan(persona.policy, s)];
      for (const cmd of plan) {
        if (rnd() < persona.mistake) continue;
        try {
          const r = this.svc.runCommand(mallId, user, cmd);
          if (r.ok) commands++;
        } catch {
          // 沒權限、被擋下：和真人一樣就是做不成
        }
      }
      this.maybeDefend(mallId, user);
      this.answerAlliances(mallId, rnd);
      this.maybeDividend(mallId, userId, rnd);
      this.social.act(userId, mallId, persona, persona.visitsPerDay, rnd);
    }
    this.repo.touchSeen(userId, nowMs);
    this.repo.setLastSeen(userId, nowMs);
    this.maybeExpand(userId, user, persona, mallIds, rnd);
    this.maybeInvest(userId, persona, rnd);
    this.maybeGroup(userId, persona, mallIds);
    this.driveGroup(userId, user, rnd);
    this.repo.setVirtualNext(userId, nextVisitAt(persona, nowMs, rnd));
    this.log(userId, mallIds[0] ?? 0, "visit", `${commands} 個指令，${mallIds.length} 座商場`);
    return { commands, malls: mallIds.length };
  }

  /**
   * 讓虛擬商場「離線照常」：不要遇到事件／稽查就停下來等人（真人多半也是這樣設），
   * 並解開已經卡住的暫停（事件、稽查預告、手動暫停）。否則商場會一直停到下次上線，落後越拉越大。
   */
  private keepRunning(mallId: number, user: { id: number; displayName: string }): void {
    try {
      let s = this.svc.sync(mallId);
      if (s.clock.pauseOnEvents) this.svc.setClock(mallId, user, { pauseOnEvents: false });
      s = this.svc.sync(mallId);
      if (s.clock.holds.events.length > 0 || s.pending.length > 0) this.svc.runCommand(mallId, user, { type: "resolveAllDefault" });
      s = this.svc.sync(mallId);
      if (s.clock.holds.manual || s.clock.holds.idle || s.clock.holds.events.length > 0) this.svc.setClock(mallId, user, { paused: false });
    } catch {
      // 集團本部之類不能調時鐘的：略過
    }
  }

  /** 每小時掃一次所有虛擬商場，解開卡住的暫停（不用等到下次上線） */
  private sweepClocks(): void {
    const nowMs = this.now();
    if (nowMs < this.nextSweepAt) return;
    this.nextSweepAt = nowMs + HOUR;
    for (const r of this.activeRows()) {
      const user = { id: r.user_id, displayName: r.display_name };
      for (const mallId of this.repo.virtualMallIds(r.user_id).filter((id) => this.repo.groupOfHq(id) === null)) this.keepRunning(mallId, user);
    }
  }

  /** 虛擬商場也會研發公關與資安科技，免得只有真人吃得到 */
  private maybeDefend(mallId: number, user: { id: number; displayName: string }): void {
    const s = this.svc.sync(mallId);
    const next = TECHS.find((t) => t.branch === "pr" && !techBlocker(s, t) && s.funds > t.cost * 4);
    if (!next) return;
    try {
      this.svc.runCommand(mallId, user, { type: "startTech", id: next.id });
    } catch {
      // 和真人一樣就是做不成
    }
  }

  /** 回覆別人（真人或虛擬）的聯名邀請：過一陣子、依人格機率答應 */
  private answerAlliances(mallId: number, rnd: () => number): void {
    try {
      const entries = this.svc.world.playerEntries();
      const me = entries.find((e) => e.key === `m:${mallId}`);
      for (const a of this.svc.alliances.list(mallId)) {
        if (a.status !== "pending" || a.direction !== "in") continue;
        // 和舊 NPC 一樣：對方分數不能比自己低太多，再加一點個性（85%）
        const partner = entries.find((e) => e.key === a.partnerKey);
        const fits = !!me && !!partner && npcAcceptsAlliance(me.score, partner.score);
        this.svc.alliances.respond(mallId, a.id, fits && rnd() < 0.85);
      }
    } catch {
      // 邀請剛被取消或過期
    }
  }

  /** 商場現金很多時，管事的虛擬玩家會發股利（真人也是這樣把錢拿出來開新商場） */
  private maybeDividend(mallId: number, userId: number, rnd: () => number): void {
    const s = this.svc.peek(mallId);
    if (!s || s.funds < 30_000_000 || rnd() > 0.5) return;
    try {
      this.svc.declareDividend(mallId, userId, Math.floor(s.funds * 0.2));
    } catch {
      // 冷卻中或上限
    }
  }

  /**
   * 買賣股票：錢包扣掉「下一座商場的開辦費」後的閒錢才動，每天最多用 10%（VIRTUAL.buyCapShare），
   * 只買已上市的個股，休市就不動；賺超過 25% 或虧超過 20% 時有一半機率賣掉一檔。和真人走同一條 buy／sell。
   */
  private maybeInvest(userId: number, p: VirtualPersona, rnd: () => number): void {
    if (rnd() > 0.35 + p.ambition * 0.3) return;
    const market = this.svc.market;
    try {
      if (!market.status().open) return;
      const view = market.list(userId);
      const reserve = p.maxMalls > this.repo.virtualMallIds(userId).length ? foundingFee(this.repo.mallsFounded(userId) + 1) * 1.3 : 0;
      const idle = view.wallet - reserve;
      const room = view.wallet * VIRTUAL.buyCapShare - view.boughtToday;
      const budget = Math.min(idle, room);
      const pf = market.portfolio(userId);
      const loser = pf.positions.find((x) => (x.pnlPct >= 25 || x.pnlPct <= -20) && rnd() < 0.5);
      if (loser) {
        market.sell(userId, loser.key, loser.shares);
        this.log(userId, 0, "stock", `賣 ${loser.name} ${loser.shares} 股（${loser.pnlPct}%）`);
        return;
      }
      if (budget < 50_000) return;
      const cands = view.rows.filter((r) => r.listed && r.price > 0 && r.price * 10 <= budget);
      if (cands.length === 0) return;
      const r = cands[Math.floor(rnd() * cands.length) % cands.length]!;
      const shares = Math.max(1, Math.min(1000, Math.floor((budget * (0.3 + rnd() * 0.5)) / r.price)));
      market.buy(userId, r.key, shares);
      this.log(userId, 0, "stock", `買 ${r.name} ${shares} 股`);
    } catch (e) {
      if (!(e instanceof ServiceError)) console.error("virtual invest failed", e);
    }
  }

  /** 個人錢包夠就多開一座商場（費用與真人相同：第 2～4 座各 ¥400 萬，第 5 座起遞增；開的是空商場） */
  private maybeExpand(userId: number, user: { id: number; displayName: string }, p: VirtualPersona, mallIds: number[], rnd: () => number): void {
    if (mallIds.length >= Math.min(p.maxMalls, VIRTUAL.maxMallsHard) || rnd() > 0.4) return;
    const fee = foundingFee(this.repo.mallsFounded(userId) + 1);
    if (this.repo.walletOf(userId) < fee * 1.3) return;
    try {
      const names = this.freshNames(rnd);
      const paid = this.svc.chargeFounding(userId);
      const { mallId } = this.svc.createMall(userId, names.mallName, undefined, { bare: paid });
      this.pickSite(mallId, userId);
      this.setPrefs(mallId, userId, user.displayName, p);
      this.log(userId, mallId, "open", `開第 ${mallIds.length + 1} 座商場`);
    } catch (e) {
      if (!(e instanceof ServiceError)) console.error("virtual expand failed", e);
    }
  }

  /** 條件夠（Lv.5、累計營收、設立費）時成立集團：走真正的成立流程（獨資） */
  private maybeGroup(userId: number, p: VirtualPersona, mallIds: number[]): void {
    if (!p.wantsGroup || this.repo.walletOf(userId) < GROUP_FEE) return;
    try {
      if (this.svc.holding.groupsOfUser(userId).length > 0) return;
      const best = mallIds.map((id) => ({ id, s: this.svc.peek(id) })).find((x) => x.s && x.s.level >= GROUP_MIN_LEVEL && x.s.totalRevenue >= GROUP_MIN_REVENUE);
      if (!best) return;
      const name = makeGroupName(mulberry(this.mix(`g:${userId}`)));
      if (findBrandWord(name)) return;
      const app = this.svc.holding.createApp(userId, name, []);
      this.svc.holding.setContributions(app, userId, [{ mallId: best.id, shares: this.repo.sharesOf(best.id, userId) }]);
      this.svc.holding.confirm(app, userId);
      this.log(userId, best.id, "group", `成立集團「${name}」`);
    } catch (e) {
      if (!(e instanceof ServiceError)) console.error("virtual group failed", e);
    }
  }

  /**
   * 集團事業：總部商場的集團庫夠錢就依序開辦物流／廣告／旅宿／電力，撥款並買起步資產（和事業實驗室同一套指令、
   * 同樣經過 runCommand 的權限與規則，被擋就等下次）。每次上線最多推進一步，且只有 40% 機率動手，節奏近似真人。
   */
  private driveGroup(userId: number, user: { id: number; displayName: string }, rnd: () => number): void {
    const hq = this.repo.virtualMallIds(userId).find((id) => this.repo.groupOfHq(id) !== null);
    if (hq === undefined || rnd() > 0.4) return;
    const run = (cmd: Command): boolean => {
      try {
        return this.svc.runCommand(hq, user, cmd).ok;
      } catch {
        return false;
      }
    };
    const s = this.svc.peek(hq);
    if (!s?.group) return;
    const ventures = (s.ventures ?? {}) as Record<string, GState>;
    const kinds = ["logistics", "ads", "hotel", "energy"] as const;
    const next = kinds.find((k) => !ventures[k]);
    if (next) {
      if (run({ type: "foundVenture", kind: next })) this.log(userId, hq, "venture", `開辦事業 ${next}`);
      return;
    }
    // 已開辦的事業：缺資金就從集團庫撥一筆，再買起步資產
    for (const k of kinds) {
      const v = (this.svc.peek(hq)?.ventures as Record<string, GState> | undefined)?.[k];
      if (!v) continue;
      const treasury = this.svc.peek(hq)?.group?.treasury ?? 0;
      if (treasury > 0 && (v.cash ?? 0) < 50_000_000 && run({ type: "groupTransfer", from: "treasury", to: k, amount: Math.floor(treasury * 0.25) })) {
        this.log(userId, hq, "venture", `撥款給 ${k}`);
        return;
      }
      const assets: Record<string, number> | undefined = k === "logistics" ? { trucks: 6 } : k === "ads" ? { screens: 6 } : undefined;
      if (assets && Object.values(v.assets ?? {}).every((n) => !n) && run({ type: "ventureOps", kind: k, assets })) {
        this.log(userId, hq, "venture", `添購 ${k} 資產`);
        return;
      }
      // 日常經營：報價調到略高於基準（客人在 ×1.2 內都接受，見 PRICE_TOLERANCE），現金寬裕就加買一單位資產（買到規模上限為止）
      const spec = SPECS[k];
      if (!spec) continue;
      const cur = this.svc.peek(hq)?.ventures as Record<string, GState> | undefined;
      const vs = cur?.[k];
      if (!vs) continue;
      const want = Object.fromEntries(spec.prices.map((x) => [x.id, 1.1 + Math.floor(rnd() * 3) * 0.04]));
      if (spec.prices.some((x) => Math.abs((vs.prices?.[x.id] ?? 1) - want[x.id]!) > 0.05) && run({ type: "ventureOps", kind: k, prices: want })) {
        this.log(userId, hq, "venture", `調整 ${k} 報價`);
        return;
      }
      // 標案：有開放的標案就照預算的 80%～95% 投一份（不談合；被規則擋下就等下次）
      const stNow = this.svc.peek(hq);
      const day = stNow ? dayOfTick(stNow.tick) : 0;
      const open = openOn(day, k).filter((t) => !vs.tn?.bids?.[t.id]);
      if (open.length > 0 && rnd() < 0.5) {
        const t = open[Math.floor(rnd() * open.length) % open.length]!;
        for (const f of [0.8 + rnd() * 0.15, 0.95]) {
          if (run({ type: "tenderBid", kind: k, tenderId: t.id, price: Math.round(t.budget * f) })) {
            this.log(userId, hq, "venture", `投標「${t.title}」`);
            return;
          }
        }
      }
      const grow = spec.assets.find((a) => (vs.assets?.[a.id] ?? 0) > 0 && (vs.assets?.[a.id] ?? 0) < a.max(this.svc.peek(hq)?.level ?? 1) && (vs.cash ?? 0) > a.cost * 3);
      if (grow && run({ type: "ventureOps", kind: k, assets: { [grow.id]: (vs.assets[grow.id] ?? 0) + 1 } })) {
        this.log(userId, hq, "venture", `加買 ${k} ${grow.name}`);
        return;
      }
    }
  }

  // ───────── 管理室 ─────────
  private log(userId: number, mallId: number, action: string, detail: string): void {
    this.repo.addVirtualAction({ ts: this.now(), userId, mallId, action, detail });
  }

  pending(): { name: string; days: number; done: number; source: string }[] {
    return this.jobs.map((j) => ({ name: j.mallName, days: j.days, done: j.d, source: j.source }));
  }

  /**
   * 真人留存追蹤：每位真人玩家「註冊到最後上線」的天數。7 天內還上線的算還在玩（棄坑日 0＝長期），
   * 其餘算已離開（棄坑日＝玩了幾天，至少 2）。真人 ≥20 位且已離開 ≥8 位時，新虛擬玩家的棄坑日改從這份分布抽，
   * 不夠時沿用預設比例。每 10 分鐘重算一次。
   */
  retention(): { players: number; active: number; churned: number; calibrated: boolean; medianDays: number; leave14d: number; leave60d: number; pool: number[]; nameStyle?: NameStyle; names: { n: number; latin: number; kana: number; han: number; avgLen: number } } {
    const t = this.now();
    if (this.retCache && t - this.retCache.at < 600_000) return this.retCache.v;
    const rows = this.repo.realPlayerSpans();
    const DAYMS = 86_400_000;
    const pool: number[] = [];
    const lifes: number[] = [];
    let active = 0;
    for (const r of rows) {
      const idle = (t - r.last_seen_at) / DAYMS;
      const life = Math.max(0, (r.last_seen_at - r.created_at) / DAYMS);
      if (idle <= 7) {
        active++;
        pool.push(0);
      } else {
        lifes.push(life);
        pool.push(Math.max(2, Math.round(life)));
      }
    }
    lifes.sort((a, b) => a - b);
    const churned = lifes.length;
    const calibrated = rows.length >= 20 && churned >= 8;
    // 真人暱稱風格：字種分布與平均長度（≥20 位才用來校正新虛擬玩家的暱稱）
    const real = this.repo.realDisplayNames();
    const cnt = { latin: 0, kana: 0, han: 0 };
    for (const n of real) cnt[scriptOf(n)]++;
    const names = { n: real.length, ...cnt, avgLen: real.length ? Math.round((real.reduce((a, s) => a + [...s].length, 0) / real.length) * 10) / 10 : 0 };
    const v = {
      names,
      nameStyle: real.length >= 20 ? cnt : undefined,
      players: rows.length,
      active,
      churned,
      calibrated,
      medianDays: churned ? Math.round(lifes[Math.floor(churned / 2)]! * 10) / 10 : 0,
      leave14d: rows.length ? Math.round((lifes.filter((x) => x <= 14).length / rows.length) * 100) : 0,
      leave60d: rows.length ? Math.round((lifes.filter((x) => x <= 60).length / rows.length) * 100) : 0,
      pool: calibrated ? pool : [],
    };
    this.retCache = { at: t, v };
    return v;
  }
  private retCache: { at: number; v: ReturnType<VirtualService["retention"]> } | null = null;

  list(): VirtualRowView[] {
    return this.repo.virtualRows().map((r) => {
      const malls = this.repo.virtualMallIds(r.user_id).map((id) => {
        const s = this.svc.peek(id);
        return { id, name: this.repo.mallById(id)?.name ?? `#${id}`, level: s?.level ?? 0, shops: s?.shops.length ?? 0, funds: Math.round(s?.funds ?? 0), station: s?.site?.station, hq: this.repo.groupOfHq(id) !== null };
      });
      return {
        userId: r.user_id,
        displayName: r.display_name,
        state: r.state,
        source: r.source,
        legacyNpc: r.legacy_npc,
        persona: JSON.parse(r.persona_json) as VirtualPersona,
        bornAt: r.born_at,
        nextAt: r.next_at,
        lastSeenAt: r.last_seen_at,
        malls: malls.filter((m) => !m.hq),
        groups: this.svc.holding.groupsOfUser(r.user_id).map((g) => (g as { name?: string }).name ?? "集團"),
        wallet: this.repo.walletOf(r.user_id),
      };
    });
  }

  /** 管理室：凍結／解除／淘汰 */
  setState(userId: number, state: "active" | "idle" | "retired"): void {
    if (!this.repo.virtualRows().some((r) => r.user_id === userId)) throw new ServiceError(404, "找不到這位玩家");
    this.repo.setVirtualState(userId, state);
    this.log(userId, 0, "state", state);
  }

  /** 讓某位現在就上線一次（管理室測試） */
  visitNow(userId: number): { commands: number; malls: number } {
    return this.visit(userId);
  }

  recent(limit = 100): { id: number; ts: number; userId: number; mallId: number; action: string; detail: string }[] {
    return this.repo.virtualActions(limit).map((r) => ({ id: r.id, ts: r.ts, userId: r.user_id, mallId: r.mall_id, action: r.action, detail: r.detail }));
  }
}
