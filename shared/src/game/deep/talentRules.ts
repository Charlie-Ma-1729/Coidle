// 藝人經紀事務所（talent，階段 7.1 第 1 步）的規則：藝人屬性、案子目錄、課程、每日模擬。純函式、決定性（只看 seed 與日期）。
// 專攻槽 1：歌手或聲優擇一（約定 13，不全包）；第 2 專攻槽、多角化成本、簽約洽談等在後續步驟（見 docs/venture-talent.md）。
// 金額一律 vScale；收入係數在 economy.ts 的 VENTURE_REV.talent。名冊（名字、人設）在 talent/pool.ts，這裡完全不碰。
import { calendarDay } from "../calendar";
import { vScale } from "../economy";
import { assetOf, lineMult, multiLineFee, priceOf, type GCtx, type GDay, type GState } from "../ventureKit";

export const SPECIALTIES = ["singer", "voice"] as const;
export type Specialty = (typeof SPECIALTIES)[number];
export const SPECIALTY_NAME: Record<Specialty, string> = { singer: "歌手", voice: "聲優" };
export type TalentPlan = "rest" | "normal" | "push";
export type LessonKind = "vocal" | "acting" | "media";

export interface TalentArtist {
  /** 名冊 id（roster.data.json，例如 singer-007） */
  id: string;
  area: Specialty;
  /** 人氣 0–100 */
  pop: number;
  /** 實力 0–100（上限是素質 pot） */
  skill: number;
  /** 素質（成長上限）；簽約前徵選看得到 */
  pot: number;
  stamina: number;
  morale: number;
  loyalty: number;
  /** 簽約日、合約到期日（遊戲日序） */
  since: number;
  end: number;
  plan?: TalentPlan;
  /** 目前的案子：q 是開案時定下的品質係數 */
  job?: { id: string; start: number; due: number; q: number };
  lesson?: { kind: LessonKind; until: number };
  /** 倒下後強制休養到這天 */
  hurt?: number;
  lastWork?: number;
  /** 完成的案子數、累計替事務所賺的錢 */
  done?: number;
  earned?: number;
  lastQ?: number;
  /** 他社的挖角邀約：by＝NPC 事務所序號，until＝處理期限（遊戲日），raise＝對方開的薪水倍率 */
  poach?: { by: number; until: number; raise: number };
  /** 續約談判失敗後的冷卻（遊戲日） */
  renewLock?: number;
}
export interface TalentCand {
  id: string;
  area: Specialty;
  tier: 1 | 2 | 3;
  pop: number;
  skill: number;
  pot: number;
  /** 簽約金 */
  ask: number;
}
export interface TalentDeep {
  area?: Specialty;
  /** 第二專攻槽（階段 7.1 第 2 步） */
  area2?: Specialty;
  /** 畢業生人數：提高徵選候選人的水準、降低徵選費 */
  alumni?: number;
  /** 簽約洽談被拒的候選人 id → 幾號之前不能再談 */
  locks?: Record<string, number>;
  artists?: TalentArtist[];
  cands?: TalentCand[];
  auditionDay?: number;
  /** 自動排檔：閒置的藝人自動接最划算的案子、體力低自動休養 */
  auto?: boolean;
  seq?: number;
  gigs?: number;
}
export const talentOf = (v: { deep?: Record<string, unknown> }): TalentDeep => (v.deep?.talent as TalentDeep | undefined) ?? {};
export const artistsOf = (v: { deep?: Record<string, unknown> }): TalentArtist[] => talentOf(v).artists ?? [];

export const TALENT = {
  /** 開辦費（基準，登記時 ×scale×openMult） */
  openCost: 6_000_000,
  minLevel: 6,
  contractDays: 360,
  /** 事務所本體的固定費、每間練習室／錄音室的維護（每日） */
  fixedDay: vScale(22_000),
  roomDay: vScale(9_000),
  studioDay: vScale(15_000),
  /** 簽約藝人的底薪（每日）：vScale(14_000) × (1 + 人氣/60) */
  salaryDay: vScale(11_000),
  /** 閒置接小通告的基準收入（每日） */
  baseline: vScale(4_000),
  rosterMaxHard: 16,
  /** 徵選：費用與一次出幾個人 */
  audition: { 1: vScale(30_000), 2: vScale(120_000), 3: vScale(450_000) } as Record<1 | 2 | 3, number>,
  candCount: 3,
  lessonDays: 4,
  lessonFee: { vocal: vScale(50_000), acting: vScale(45_000), media: vScale(70_000) } as Record<LessonKind, number>,
  /** 解約違約金（占簽約金估價的比例） */
  releaseFee: 0.3,
  /** 報酬倍率上限；超過客戶砍案子 */
  feeCap: 1.2,
  feeSlope: 0.85,
  renewMult: 0.8,
  /** 第二專攻槽：商場等級、第一專攻至少幾位藝人、開辦費 */
  secondMinLevel: 8,
  secondMinArtists: 3,
  secondFee: vScale(30_000_000),
  /** 洽談：出價倍率範圍、被拒後的冷卻天數 */
  offerMin: 0.8,
  offerMax: 1.4,
  lockDays: 3,
  /** 挖角：回應期限、慰留金占簽約金的比例；忠誠高到這個程度不會走 */
  poachDays: 3,
  counterFee: 0.35,
  poachStay: 75,
  /** 畢業：條件；徵選折扣（每位畢業生 3%，最多 30%）、候選人人氣加成（每位 +2，最多 +10） */
  gradPop: 70,
  gradDone: 10,
} as const;

/** 對手事務所（虛構，沒有進企業登記簿）：挖角邀約的來源 */
export const NPC_AGENCIES = ["未來芸能", "月燈製作", "藍調企劃"] as const;
export const alumniOf = (t: { alumni?: number }): number => t.alumni ?? 0;
export const auditionDiscount = (t: { alumni?: number }): number => Math.min(0.3, 0.03 * alumniOf(t));
export const areasOf = (t: { area?: Specialty; area2?: Specialty }): Specialty[] => [t.area, t.area2].filter((x): x is Specialty => !!x);

/** 簽約洽談：出價倍率達到這個門檻才肯簽（決定性，隨候選人與日期變） */
export function signThreshold(id: string, day: number, seed: number): number {
  return 0.82 + 0.3 * (tHash(seed ^ tStrHash(id), day * 17 + 5) / 4294967296);
}
/** 續約談判門檻：忠誠、士氣高比較好談 */
export function renewThreshold(a: Pick<TalentArtist, "id" | "loyalty" | "morale">, day: number, seed: number): number {
  return Math.max(0.7, 0.92 - (a.loyalty - 50) / 150 - (a.morale - 50) / 300 + 0.15 * (tHash(seed ^ tStrHash(a.id), day * 19 + 7) / 4294967296));
}

export const LESSONS: Record<LessonKind, { name: string; icon: string; hint: string }> = {
  vocal: { name: "歌唱課", icon: "🎤", hint: "實力＋（歌手加成、聲優打折）" },
  acting: { name: "演技・台詞課", icon: "🎭", hint: "實力＋（聲優加成、歌手打折）" },
  media: { name: "媒體應對課", icon: "📺", hint: "人氣＋、士氣＋，不長實力" },
};

export interface TalentJob {
  id: string;
  area: Specialty;
  name: string;
  icon: string;
  days: number;
  /** 每日基準報酬（再乘人氣係數與品質）；總額 = perDay × days */
  perDay: number;
  minPop: number;
  minSkill: number;
  /** 每工作日消耗的體力 */
  drain: number;
  /** 需要錄音室 */
  studio?: boolean;
  /** 只能在這些月份開案 */
  months?: number[];
  /** 完成後的人氣增幅（依品質折算） */
  pop: number;
  hint: string;
}
const J = (j: TalentJob): TalentJob => ({ ...j, perDay: vScale(j.perDay) });
export const JOBS: TalentJob[] = [
  J({ id: "live", area: "singer", name: "現場演唱", icon: "🎤", days: 2, perDay: 60_000, minPop: 0, minSkill: 0, drain: 14, pop: 0.4, hint: "小型場地的現場演出，體力消耗大" }),
  J({ id: "radio", area: "singer", name: "電台宣傳", icon: "📻", days: 1, perDay: 45_000, minPop: 12, minSkill: 0, drain: 6, pop: 0.5, hint: "跑電台打歌，輕鬆" }),
  J({ id: "album", area: "singer", name: "專輯製作・發行", icon: "💿", days: 10, perDay: 70_000, minPop: 22, minSkill: 38, drain: 6, studio: true, pop: 3, hint: "要錄音室；十天的長案，品質吃實力" }),
  J({ id: "festival", area: "singer", name: "音樂祭", icon: "🎪", days: 3, perDay: 110_000, minPop: 40, minSkill: 45, drain: 16, months: [7, 8, 12], pop: 2.5, hint: "7–8 月夏祭與 12 月年末限定，高報酬、很累" }),
  J({ id: "theme", area: "singer", name: "動畫主題曲", icon: "🎬", days: 6, perDay: 85_000, minPop: 50, minSkill: 55, drain: 7, studio: true, pop: 3.5, hint: "要錄音室；知名度與實力都要夠" }),
  J({ id: "drama", area: "voice", name: "廣播劇錄音", icon: "🎧", days: 3, perDay: 55_000, minPop: 0, minSkill: 0, drain: 8, studio: true, pop: 0.5, hint: "要錄音室；入門案子" }),
  J({ id: "event", area: "voice", name: "聲優活動・見面會", icon: "🎟️", days: 1, perDay: 70_000, minPop: 25, minSkill: 0, drain: 6, pop: 0.8, hint: "粉絲見面，輕鬆" }),
  J({ id: "game", area: "voice", name: "遊戲角色收錄", icon: "🎮", days: 5, perDay: 70_000, minPop: 14, minSkill: 30, drain: 8, studio: true, pop: 1.2, hint: "要錄音室" }),
  J({ id: "dubbing", area: "voice", name: "外國影集配音", icon: "🌍", days: 6, perDay: 75_000, minPop: 24, minSkill: 45, drain: 8, studio: true, pop: 1.5, hint: "要錄音室；實力要求高" }),
  J({ id: "anime", area: "voice", name: "電視動畫（固定角色）", icon: "📺", days: 20, perDay: 60_000, minPop: 34, minSkill: 55, drain: 3, studio: true, months: [1, 4, 7, 10], pop: 4, hint: "要錄音室；新番季（1／4／7／10 月）才開案，二十天長案" }),
];
export const JOB_BY_ID: Record<string, TalentJob> = Object.fromEntries(JOBS.map((j) => [j.id, j]));
export const jobsOf = (area: Specialty): TalentJob[] => JOBS.filter((j) => j.area === area);

const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n));
const r = (n: number): number => Math.round(n);
/** 決定性雜湊（和 server 的 hash32 同一個演算法，shared 自己一份） */
export function tHash(a: number, b: number): number {
  let h = (a ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (b >>> 0), 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}
export function tStrHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h >>> 0;
}
const unit = (a: number, b: number): number => tHash(a, b) / 4294967296;

/** 人氣對報酬的倍率：人氣 0 → 0.7，40 → 1.5，80 → 2.3 */
export const popMult = (pop: number): number => 0.7 + pop / 50;
export const salaryOf = (a: TalentArtist): number => TALENT.salaryDay * (1 + a.pop / 60);
/** 報酬倍率：略高於 1 持平，過 1 後客戶砍案子，1.2 以上沒有增益 */
export function feeEffect(fee: number): number {
  const f = Math.min(fee, TALENT.feeCap);
  return f * (f <= 1 ? 1 : Math.max(0.05, 1 - TALENT.feeSlope * (f - 1)));
}
export const roomsOf = (v: GState): number => assetOf(v, "rehearsal");
export const studiosOf = (v: GState): number => assetOf(v, "studio");
export const rosterMax = (v: GState): number => Math.min(TALENT.rosterMaxHard, 3 + 2 * roomsOf(v));
/** 粉絲數（畫面用；人氣的 1.6 次方） */
export const fansOf = (a: Pick<TalentArtist, "pop">): number => Math.round(Math.pow(Math.max(0, a.pop), 1.6) * 40);

/** 開案時的品質係數（0.5–1.4）：實力、士氣、體力、錄音室、決定性的運氣 */
export function jobQuality(a: TalentArtist, job: TalentJob, studios: number, seed: number, day: number): number {
  const roll = unit(seed ^ tStrHash(a.id), day * 31 + tStrHash(job.id)) * 0.24 - 0.12;
  const q = 0.65 + a.skill / 160 + (a.morale - 50) / 300 + (a.stamina - 60) / 400 + (job.studio ? Math.min(0.1, 0.04 * studios) : 0) + roll;
  return Math.round(clamp(q, 0.5, 1.4) * 1000) / 1000;
}

const studioBusy = (artists: TalentArtist[], exceptId?: string): number => artists.filter((x) => x.id !== exceptId && x.job && JOB_BY_ID[x.job.id]?.studio).length;
const lessonBusy = (artists: TalentArtist[]): number => artists.filter((x) => x.lesson).length;
export const STUDIO_SLOTS = 3;
export const ROOM_SLOTS = 2;

/** 這位藝人現在能不能開這個案子（回傳原因；null＝可以） */
export function jobBlocker(v: GState, a: TalentArtist, job: TalentJob, day: number): string | null {
  const artists = artistsOf(v);
  if (job.area !== a.area) return "這個案子不是這位藝人的領域";
  if (a.job) return "已經有案子在跑";
  if (a.lesson) return "正在上課";
  if ((a.hurt ?? 0) > day) return "體力透支、正在強制休養";
  if (a.pop < job.minPop) return `人氣不到 ${job.minPop}`;
  if (a.skill < job.minSkill) return `實力不到 ${job.minSkill}`;
  if (a.stamina < Math.min(60, job.drain * 3)) return "體力不夠，先休息";
  if (job.months && !job.months.includes(calendarDay(day).m)) return `${job.months.join("、")} 月才開案`;
  if (job.studio && studiosOf(v) <= 0) return "需要錄音室";
  if (job.studio && studioBusy(artists, a.id) >= studiosOf(v) * STUDIO_SLOTS) return "錄音室檔期滿了";
  return null;
}
/** 開案：定下品質、檔期（做完才會有人氣與下一個案子） */
export function startJob(v: GState, a: TalentArtist, job: TalentJob, day: number, seed: number): string | null {
  const why = jobBlocker(v, a, job, day);
  if (why) return why;
  a.job = { id: job.id, start: day, due: day + job.days, q: jobQuality(a, job, studiosOf(v), seed, day) };
  a.plan = "normal";
  return null;
}
export const canLesson = (v: GState, a: TalentArtist, day: number): string | null => {
  if (a.job) return "正在跑案子";
  if (a.lesson) return "已經在上課";
  if ((a.hurt ?? 0) > day) return "強制休養中";
  if (lessonBusy(artistsOf(v)) >= roomsOf(v) * ROOM_SLOTS) return "練習室滿了";
  return null;
};

/** 期望每日報酬（自動排檔挑案子用） */
export const jobValue = (a: TalentArtist, job: TalentJob): number => (job.perDay * popMult(a.pop) * (0.65 + a.skill / 160)) - job.drain * 400;

function lessonGain(a: TalentArtist, kind: LessonKind): number {
  if (kind === "media") return 0;
  const fit = (kind === "vocal") === (a.area === "singer") ? 1.2 : 0.8;
  const room = Math.max(0, a.pot - a.skill);
  return Math.min(room, (3 + 5 * (1 - a.skill / 100)) * fit * Math.min(1, room / 10 + 0.2));
}

export interface TalentDayOut extends GDay {
  /** 要寫進日誌的訊息（server 負責 addLog） */
  logs: string[];
}

/**
 * 每日模擬：逐一推進藝人（工作、上課、休養、閒置）、收案子報酬、扣薪水與固定費。直接改 v.deep.talent。
 * 回傳的 revenue 還沒乘事業收入係數（economy.ts VENTURE_REV.talent，由 genericVenturesDaily 乘）。
 */
export function talentDay(v: GState, c: GCtx, seed: number): TalentDayOut {
  const t = ((v.deep ??= {}).talent ??= {}) as TalentDeep;
  const artists = (t.artists ??= []);
  const logs: string[] = [];
  const day = c.day;
  const active = areasOf(t).filter((x) => artists.some((a) => a.area === x));
  const feeM = feeEffect(priceOf(v, "fee"));
  const mult = (a: TalentArtist): number => feeM * lineMult(v, a.area, active);
  const studios = studiosOf(v);
  let revenue = 0;
  let salary = 0;
  let working = 0;
  const gone: TalentArtist[] = [];
  for (const a of artists) {
    const roll = unit(seed ^ tStrHash(a.id), day * 7 + 3);
    salary += salaryOf(a);
    // 合約到期：不續就離開（簽約洽談與續約的完整流程在第 2 步）
    if (day >= a.end) {
      gone.push(a);
      logs.push(`📄 藝人合約到期離開事務所（${a.id}）。`);
      continue;
    }
    let earnedToday = 0;
    if ((a.hurt ?? 0) > day) {
      a.stamina = Math.min(100, a.stamina + 10);
      a.morale = clamp(a.morale - 0.5, 0, 100);
    } else if (a.job) {
      const job = JOB_BY_ID[a.job.id]!;
      working++;
      earnedToday = (job.perDay * popMult(a.pop) * a.job.q * mult(a));
      a.stamina -= job.drain;
      a.lastWork = day;
      if (a.stamina <= 8) {
        a.stamina = Math.max(a.stamina, 0);
        a.hurt = day + 4;
        a.morale = clamp(a.morale - 10, 0, 100);
        delete a.job;
        logs.push(`🏥 ${a.id} 體力透支倒下，案子中斷、強制休養 3 天。`);
      } else if (day + 1 >= a.job.due) {
        const gain = job.pop * 0.7 * clamp((a.job.q - 0.7) / 0.5, -0.5, 1.2) * (1 - a.pop / 105);
        a.pop = clamp(a.pop + gain, 0, 100);
        a.morale = clamp(a.morale + (a.job.q >= 1 ? 4 : -3), 0, 100);
        a.lastQ = a.job.q;
        a.done = (a.done ?? 0) + 1;
        t.gigs = (t.gigs ?? 0) + 1;
        delete a.job;
      }
    } else if (a.lesson) {
      a.stamina = Math.max(0, a.stamina - 5);
      if (day + 1 >= a.lesson.until) {
        if (a.lesson.kind === "media") {
          a.pop = clamp(a.pop + 1.2, 0, 100);
          a.morale = clamp(a.morale + 3, 0, 100);
        } else a.skill = clamp(a.skill + lessonGain(a, a.lesson.kind), 0, a.pot);
        delete a.lesson;
      }
    } else {
      const plan = a.plan ?? "normal";
      if (t.auto) {
        if (a.stamina < 40 && plan !== "rest") a.plan = "rest";
        else if (a.stamina >= 85 && plan === "rest") a.plan = "normal";
      }
      const p = a.plan ?? "normal";
      if (p === "rest") {
        a.stamina = Math.min(100, a.stamina + 16);
        a.morale = clamp(a.morale + 1, 0, 100);
      } else {
        earnedToday = TALENT.baseline * (1 + a.pop / 30) * (p === "push" ? 1.5 : 1) * mult(a);
        a.stamina = clamp(a.stamina + (p === "push" ? -3 : 7), 0, 100);
        if (p === "push") a.morale = clamp(a.morale - 0.6, 0, 100);
        if (t.auto && p === "normal") {
          const pick = jobsOf(a.area)
            .filter((j) => jobBlocker(v, a, j, day) === null)
            .sort((x, y) => jobValue(a, y) - jobValue(a, x))[0];
          if (pick) startJob(v, a, pick, day, seed);
        }
      }
      if (a.lastWork !== undefined && day - a.lastWork > 10 && a.pop > 8) a.pop = Math.max(8, a.pop - 0.15);
    }
    revenue += earnedToday;
    a.earned = (a.earned ?? 0) + earnedToday;
    // 士氣漂移與忠誠
    const target = 52 + (a.job ? 6 : 0) + (a.stamina < 30 ? -22 : a.stamina > 70 ? 4 : 0) + ((a.lastQ ?? 1) >= 1.1 ? 8 : 0);
    a.morale = clamp(a.morale + (target - a.morale) * 0.06, 0, 100);
    a.loyalty = clamp(a.loyalty + (a.morale >= 60 ? 0.05 : a.morale < 35 ? -0.2 : 0), 0, 100);
    // 他社挖角：邀約到期，忠誠夠高就留下，否則走人
    if (a.poach && day >= a.poach.until) {
      if (a.loyalty >= TALENT.poachStay) {
        a.loyalty -= 5;
        logs.push(`🤝 ${a.id} 婉拒了 ${NPC_AGENCIES[a.poach.by]} 的挖角，留了下來。`);
      } else {
        gone.push(a);
        logs.push(`💼 ${a.id} 跳槽到 ${NPC_AGENCIES[a.poach.by]} 了。`);
      }
      delete a.poach;
      if (gone.includes(a)) continue;
    } else if (!a.poach && a.pop >= 35 && day >= a.since + 30) {
      const p = 0.004 + Math.max(0, 55 - a.loyalty) * 0.0004 + Math.max(0, 50 - a.morale) * 0.0003;
      const u = tHash(seed ^ tStrHash(a.id), day * 13 + 9) / 4294967296;
      if (u < p) {
        a.poach = { by: tHash(seed ^ tStrHash(a.id), day) % NPC_AGENCIES.length, until: day + TALENT.poachDays, raise: 1.2 + 0.3 * (u / p) };
        logs.push(`📨 ${a.id} 收到 ${NPC_AGENCIES[a.poach.by]} 的挖角邀約，${TALENT.poachDays} 天內處理（慰留或放手）。`);
      }
    }
    // 小事件：感冒、爆紅、被挖角
    if (roll < 0.006 && !a.job) {
      a.stamina = Math.max(5, a.stamina - 30);
      a.hurt = day + 2;
      logs.push(`🤧 ${a.id} 感冒發燒，休養 2 天。`);
    } else if (roll > 0.9975 && (a.lastQ ?? 1) >= 1) {
      a.pop = clamp(a.pop + 6, 0, 100);
      logs.push(`🔥 ${a.id} 的作品在網路上爆紅，人氣大漲！`);
    } else if (a.loyalty < 30 && roll > 0.985) {
      gone.push(a);
      logs.push(`💼 ${a.id} 忠誠度太低，被別家事務所挖走了。`);
    }
  }
  if (gone.length) t.artists = artists.filter((a) => !gone.includes(a));
  const roster = t.artists!;
  const fixed = (artists.length || t.area ? TALENT.fixedDay : 0) + roomsOf(v) * TALENT.roomDay + studios * TALENT.studioDay;
  const cost = fixed + salary + multiLineFee(active, revenue);
  const n = roster.length;
  const avg = (f: (a: TalentArtist) => number): number => (n ? roster.reduce((s, a) => s + f(a), 0) / n : 0);
  return {
    day,
    revenue: r(revenue),
    cost: r(cost),
    logs,
    m: {
      roster: n,
      pop: avg((a) => a.pop),
      stamina: avg((a) => a.stamina),
      morale: avg((a) => a.morale),
      busy: n ? working / n : 0,
      payroll: r(salary),
      fans: roster.reduce((s, a) => s + fansOf(a), 0),
      gigs: t.gigs ?? 0,
    },
  };
}
