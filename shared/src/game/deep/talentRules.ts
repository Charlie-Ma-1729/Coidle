// 藝人經紀事務所（talent，階段 7.1 第 1 步）的規則：藝人屬性、案子目錄、課程、每日模擬。純函式、決定性（只看 seed 與日期）。
// 專攻槽 1：歌手或聲優擇一（約定 13，不全包）；第 2 專攻槽、多角化成本、簽約洽談等在後續步驟（見 docs/venture-talent.md）。
// 金額一律 vScale；收入係數在 economy.ts 的 VENTURE_REV.talent。名冊（名字、人設）在 talent/pool.ts，這裡完全不碰。
import { TALENT_MEDIA, mediaKindsOfJob, type TalentWork } from "./talentMedia";
import { CAREER, HIT_NAME, HIT_POP, SEQUEL_P, STAGE_NAME, cHash, hitRoll, inferStage, rankMult, skillGain, starOf, titleOf, type CareerStage, type HitLevel, type TalentShow } from "./talentCareer";
import { calendarDay } from "../calendar";
import { castFit, castingOf, profileOf, retireDayOf, RETIRE_NOTICE, type CastFit } from "./talentProfile";
import { vScale, ventureRevMult } from "../economy";
import { assetOf, lineMult, multiLineFee, priceOf, type GCtx, type GDay, type GState } from "../ventureKit";

export const SPECIALTIES = ["singer", "voice", "idol", "band", "comedian", "model", "stage", "host"] as const;
export type Specialty = (typeof SPECIALTIES)[number];
export const SPECIALTY_NAME: Record<Specialty, string> = { singer: "歌手", voice: "聲優", idol: "偶像", band: "樂團", comedian: "搞笑藝人", model: "模特兒", stage: "舞台劇演員", host: "主持人" };
/** 各領域上歌唱課／演技課的效果倍率 */
export const LESSON_FIT: Record<Specialty, { vocal: number; acting: number }> = {
  singer: { vocal: 1.2, acting: 0.8 },
  voice: { vocal: 0.8, acting: 1.2 },
  idol: { vocal: 1.1, acting: 1.0 },
  band: { vocal: 1.2, acting: 0.7 },
  comedian: { vocal: 0.7, acting: 1.2 },
  model: { vocal: 0.6, acting: 1.0 },
  stage: { vocal: 0.9, acting: 1.3 },
  host: { vocal: 0.8, acting: 1.1 },
};
/** 能組團體的領域（階段 7.1 第 3 步） */
export const GROUP_SPECIALTIES = ["idol", "band"] as const;
export const isGroupArea = (a: Specialty): boolean => (GROUP_SPECIALTIES as readonly string[]).includes(a);
export type TalentPlan = "rest" | "normal" | "push";
export type LessonKind = "vocal" | "acting" | "media";

export interface TalentArtist {
  /** 名冊 id（roster.data.json，例如 singer-007） */
  id: string;
  /** 副專長（天生或進修），接得到那些領域的案子 */
  sub?: Specialty[];
  /** 進修中 */
  study?: { area: Specialty; left: number };
  area: Specialty;
  /** 人氣 0–100 */
  pop: number;
  /** 實力 0–100（上限是素質 pot） */
  skill: number;
  /** 素質：只影響學得快慢，不是上限；畫面不顯示數字 */
  pot: number;
  stamina: number;
  morale: number;
  loyalty: number;
  /** 簽約日、合約到期日（遊戲日序） */
  since: number;
  end: number;
  plan?: TalentPlan;
  /** 已經宣布引退 */
  retiring?: boolean;
  /** 舊存檔的單一案子；讀到會併進 jobs */
  job?: TalentRun;
  /** 同時進行中的案子（每個占一些檔期格） */
  jobs?: TalentRun[];
  /** 身分階段；舊存檔沒有＝依能力推定 */
  stage?: CareerStage;
  stageSince?: number;
  /** 出道日（ランク的起算） */
  debut?: number;
  /** 出演料分給藝人的比例 */
  split?: number;
  /** 各類案子做過幾次（熟練度） */
  exp?: Record<string, number>;
  /** 付費後援會 */
  fan?: { since: number; members: number };
  /** 單曲發行中的每日收入 */
  song?: { until: number; daily: number };
  lesson?: { kind: LessonKind; until: number };
  /** 倒下後強制休養到這天 */
  hurt?: number;
  lastWork?: number;
  /** 完成的案子數、累計替事務所賺的錢 */
  done?: number;
  earned?: number;
  /** 最近做完的案子（舊的在前，最多 TALENT_PAST_KEEP 件） */
  past?: TalentPast[];
  lastQ?: number;
  /** 舊存檔的挖角邀約（已停用，讀到就清掉） */
  poach?: unknown;
  /** 累積的不滿（畫面不顯示）；滿了開始找下家 */
  grudge?: number;
  /** 正在找下家：這天找到就宣布轉籍 */
  seeking?: number;
  /** 簽的是三年長約（還剩超過一年時不太理會挖角） */
  long?: boolean;
  /** 續約談判失敗後的冷卻（遊戲日） */
  renewLock?: number;
}
export interface TalentRun {
  id: string;
  start: number;
  due: number;
  /** 開案時定下的品質係數 */
  q: number;
  /** 外部邀約的報酬倍率（沒有＝1） */
  x?: number;
  /** 續作／追加收錄：對應的作品 */
  show?: number;
  /** 這件案子到目前替事務所賺的錢（未乘營收係數） */
  got?: number;
}
/** 做完的案子：藝人資料的經歷 */
export interface TalentPast {
  job: string;
  day: number;
  income: number;
  hit: HitLevel;
  title?: string;
}
export const TALENT_PAST_KEEP = 20;
export interface TalentTryout {
  artist: string;
  job: string;
  /** 公布結果的日子 */
  due: number;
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
/** 團體（偶像團體／樂團）：成員是事務所裡同領域的藝人；chem＝默契 0–100；bal＝成員編成平衡 0–1（簽成立時由名冊特質算出） */
export interface TalentTroupe {
  /** 名冊團體 id（grp-idol-01…），決定團名 */
  id: string;
  area: "idol" | "band";
  members: string[];
  since: number;
  chem: number;
  bal: number;
  /** 周邊授權（IP）：到期日（遊戲日序） */
  merch?: { until: number };
  /** 最近一次團體案子完成日、完成案數 */
  last?: number;
  done?: number;
  /** 累計周邊授權金 */
  royalty?: number;
}
/** 外部邀約（電視、音樂祭、動畫電影…）：一段時間內有效，接下後以邀約的報酬倍率 x 計酬（每日結算，決定性） */
export interface TalentOffer {
  id: number;
  /** 外部案子的 id（JOBS 裡 ext 的那幾筆） */
  job: string;
  client: string;
  /** 報酬倍率 1.0–1.4 */
  x: number;
  /** 最晚幾號之前要回覆（遊戲日序） */
  until: number;
}
/** 自製電影：拍攝中（ready 日上映到影城）、上映中的紀錄由影城 ops.films 的 `h:` 片 id 承載 */
export interface TalentFilm {
  name: string;
  /** 主演藝人 id */
  cast: string[];
  /** 殺青上映日（遊戲日序） */
  ready: number;
  heat: number;
}
export interface TalentDeep {
  /** 拍攝中的自製電影（同時只能拍一部）、已上映部數、場地演出場次 */
  film?: TalentFilm;
  /** 上映中的自製片：片名與下檔日（影城海報、畫面用；票房由影城自己算） */
  screening?: { name: string; until: number };
  films?: number;
  venues?: number;
  /** 外部邀約箱（階段 7.1 第 5 步） */
  offers?: TalentOffer[];
  oseq?: number;
  /** 完成的外部邀約數 */
  extDone?: number;
  /** 團體（階段 7.1 第 3 步） */
  troupes?: TalentTroupe[];
  area?: Specialty;
  /** 第二專攻槽（階段 7.1 第 2 步） */
  area2?: Specialty;
  /** 第三個以後的專攻部門 */
  more?: Specialty[];
  /** 畢業生人數：提高徵選候選人的水準、降低徵選費 */
  alumni?: number;
  /** 剛離開、等著進轉籍市場（或直接到挖角方）的藝人；跨商場服務收走 */
  out?: TalentOut[];
  /** 別家出走、自己找上門的藝人 */
  walkins?: TalentWalkin[];
  walkinMonth?: number;
  /** 簽約洽談被拒的候選人 id → 幾號之前不能再談 */
  locks?: Record<string, number>;
  artists?: TalentArtist[];
  cands?: TalentCand[];
  auditionDay?: number;
  /** 徵選進行中：due 那天才看得到候選人 */
  pending?: { due: number; cands: TalentCand[] };
  /** 自動排檔：閒置的藝人自動接最划算的案子、體力低自動休養 */
  auto?: boolean;
  seq?: number;
  gigs?: number;
  /** 還在營運／可能出續作的作品 */
  shows?: TalentShow[];
  sseq?: number;
  /** 等結果的試鏡 */
  tryouts?: TalentTryout[];
  /** 還沒首發的作品（talentMedia.ts） */
  works?: TalentWork[];
  wseq?: number;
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
  /** 閒置接小通告的基準收入（每日） */
  baseline: vScale(4_000),
  rosterMaxHard: 24,
  /** 徵選：費用與一次出幾個人 */
  audition: { 1: vScale(30_000), 2: vScale(120_000), 3: vScale(450_000) } as Record<1 | 2 | 3, number>,
  candCount: 12,
  /** 徵選要幾個遊戲日（依等級） */
  auditionDays: { 1: 30, 2: 21, 3: 45 } as Record<1 | 2 | 3, number>,
  lessonDays: 30,
  lessonFee: { vocal: vScale(160_000), acting: vScale(150_000), media: vScale(200_000) } as Record<LessonKind, number>,
  /** 挖角名單的移籍金倍率 */
  poachAsk: 4,
  /** 試鏡幾天後公布、每人同時最多投幾件 */
  tryoutDays: 7,
  tryoutMax: 3,
  /** 後援會：每位會員每日貢獻、營運費、粉絲入會比例 */
  fanFee: vScale(20),
  fanUpkeep: vScale(3_000),
  fanRate: 0.08,
  fanMinPop: 20,
  /** 單曲製作費、銷售天數、各反響下每位粉絲帶來的銷售（含版稅與物販） */
  songFee: vScale(800_000),
  songDays: 60,
  songPerFan: [400, 1_100, 3_000, 9_000],
  songMinPop: 12,
  /** 個人活動：場地與製作費、票房（每位到場粉絲） */
  soloFee: vScale(600_000),
  soloTicket: vScale(800),
  soloMinPop: 20,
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
  /** 畢業：條件；徵選折扣（每位畢業生 3%，最多 30%）、候選人人氣加成（每位 +2，最多 +10） */
  gradPop: 70,
  gradDone: 10,
  /** 團體：成員數、成立費、商場等級、成員要簽滿幾天 */
  groupMin: 3,
  groupMax: 5,
  groupFee: vScale(1_500_000),
  groupMinLevel: 7,
  /** 默契：團體案子每日 +、閒置每日 +、久沒合作每日 −、成員士氣低 − */
  chemWork: 0.7,
  chemIdle: 0.08,
  chemDecay: 0.2,
  chemSour: 0.5,
  /** 團體案子的成員報酬倍率：0.9＋默契與編成的加成上限＋人數加成 */
  groupBase: 0.9,
  groupBonus: 0.5,
  groupCrowd: 0.04,
  /** 周邊授權（IP）：一期費用、天數、每位粉絲每日授權金、涵蓋的店鋪加成上限 */
  merchFee: vScale(800_000),
  merchDays: 30,
  merchPerFan: vScale(0.3),
  merchShopBonus: 0.5,
} as const;

/** 團體編成的角色（偶像：中心／舞蹈／歌唱／顏值／領袖／綜藝；樂團：主唱／吉他／貝斯／鼓／鍵盤） */
export const GROUP_ROLES: Record<"idol" | "band", string[]> = {
  idol: ["center", "dancer", "vocal", "visual", "leader", "variety"],
  band: ["vocal", "guitar", "bass", "drums", "keys"],
};
/** 編成平衡 0–1：角色覆蓋度。偶像要有中心位、樂團要有主唱與鼓手才算完整（缺了封頂 0.6） */
export function troupeBalance(area: "idol" | "band", memberTraits: string[][]): number {
  const roles = new Set<string>();
  for (const tr of memberTraits) for (const x of tr) if (GROUP_ROLES[area].includes(x)) roles.add(x);
  const want = Math.min(memberTraits.length, area === "band" ? 4 : 4);
  let b = Math.min(1, roles.size / want);
  const need = area === "band" ? ["vocal", "drums"] : ["center"];
  if (need.some((x) => !roles.has(x))) b = Math.min(b, 0.6);
  return Math.round(b * 100) / 100;
}
/** 日誌裡的團名占位（server 換成名冊團名）：`grp-idol-01` 的格式 */
const GROUP_LABEL = (g: { id: string }): string => g.id;
export const troupesOf = (v: { deep?: Record<string, unknown> }): TalentTroupe[] => talentOf(v).troupes ?? [];
export const troupeOfArtist = (v: { deep?: Record<string, unknown> }, id: string): TalentTroupe | undefined => troupesOf(v).find((g) => g.members.includes(id));
/** 團體案子的報酬倍率：默契與編成平衡越高越好，成員多一點略加成 */
export const groupMult = (g: Pick<TalentTroupe, "chem" | "bal" | "members">): number =>
  TALENT.groupBase + TALENT.groupBonus * (g.chem / 100) * (0.4 + 0.6 * g.bal) + TALENT.groupCrowd * Math.max(0, g.members.length - TALENT.groupMin);
/** 周邊授權金（每日）：成員粉絲數 × 授權金 × 默契係數 × 商場裡賣周邊／夾娃娃機的店鋪加成 */
export function merchRoyalty(g: TalentTroupe, artists: TalentArtist[], merchShops: number, day: number): number {
  if (!g.merch || g.merch.until <= day) return 0;
  const fans = artists.filter((a) => g.members.includes(a.id)).reduce((s, a) => s + fansOf(a), 0);
  const shopLift = 1 + TALENT.merchShopBonus * Math.min(1, merchShops / 4);
  return fans * TALENT.merchPerFan * (0.5 + 0.5 * (g.chem / 100)) * shopLift;
}

/** 對手事務所（虛構，沒有進企業登記簿）：挖角邀約的來源 */
export const NPC_AGENCIES = ["未來芸能", "月燈製作", "藍調企劃"] as const;
export interface TalentOut {
  a: TalentArtist;
  why: "expire" | "poach" | "unhappy" | "release";
}
/** 分成影響去留：忠誠低、又覺得分成太少，藝人自己決定走人 */
export const SPLIT_RULE = { longSplit: 0.6, longLoyalty: 60, longFee: 2.2, longDays: 360 * 3, refuseSplit: 0.55, refuseLoyalty: 45 };
/** 不滿值：分成低於期望、忠誠低、士氣差就每天累加，都顧好了慢慢消；滿 full 開始找下家，降到 calm 以下就打消念頭 */
export const GRUDGE = { full: 100, calm: 60, perSplit: 20, perLoyalty: 0.03, lowMorale: 0.5, fade: 0.8, searchMin: 10, searchMax: 30 };
export const splitOf = (a: { split?: number }): number => a.split ?? CAREER.defaultSplit;
/** 他心裡期望的分成：越紅要得越多 */
export const wantSplit = (a: { pop: number }): number => Math.round((0.55 + (Math.max(0, Math.min(100, a.pop)) / 100) * 0.15) * 20) / 20;
/** 離開的藝人記下來（最多留 12 位，市場服務收走後清空） */
export function leaveRoster(t: TalentDeep, a: TalentArtist, why: TalentOut["why"]): void {
  const { poach: _p, jobs: _j, job: _o, lesson: _l, study: _s, renewLock: _k, long: _g, grudge: _u, seeking: _e, ...rest } = a;
  t.out = [...(t.out ?? []), { a: rest as TalentArtist, why }].slice(-12);
}
/** 上門自薦：停留幾個遊戲日、簽約金倍率、虛擬事務所出身的人多久可能上門一次 */
export const WALKIN = { days: 10, fee: 1.2, npcEvery: 30 };
export interface TalentWalkin {
  a: TalentArtist;
  /** 前一家事務所 */
  from: string;
  until: number;
}
export const alumniOf = (t: { alumni?: number }): number => t.alumni ?? 0;
export const auditionDiscount = (t: { alumni?: number }): number => Math.min(0.3, 0.03 * alumniOf(t));
export const areasOf = (t: { area?: Specialty; area2?: Specialty; more?: Specialty[] }): Specialty[] => [t.area, t.area2, ...(t.more ?? [])].filter((x): x is Specialty => !!x);

/** 一位藝人最多幾個副專長、進修要幾天與多少錢 */
export const SUB = { max: 2, studyDays: 90, fee: vScale(4_000_000), load: 2, skillGap: 8 } as const;
/** 現實裡常見的跨界組合 */
export const SUB_COMPAT: Record<Specialty, Specialty[]> = {
  voice: ["singer", "idol", "stage"],
  singer: ["voice", "band", "stage"],
  idol: ["voice", "model", "singer", "stage"],
  band: ["singer"],
  comedian: ["host", "stage"],
  model: ["stage", "idol", "host"],
  stage: ["voice", "model", "singer"],
  host: ["comedian", "model", "voice"],
};
export const artistAreas = (a: { area: Specialty; sub?: Specialty[] }): Specialty[] => [a.area, ...(a.sub ?? [])];
const COMBO: Record<string, string> = { "idol+voice": "偶像聲優", "singer+voice": "聲優歌手", "band+singer": "樂團主唱", "model+idol": "偶像模特兒", "stage+voice": "舞台聲優", "comedian+host": "主持搞笑藝人" };
/** 稱呼：偶像聲優、聲優歌手…；沒有常見叫法就「主／副」 */
export function roleName(a: { area: Specialty; sub?: Specialty[] }): string {
  if (!a.sub?.length) return SPECIALTY_NAME[a.area];
  const first = a.sub[0]!;
  const combo = COMBO[`${first}+${a.area}`] ?? COMBO[`${a.area}+${first}`];
  const rest = combo ? a.sub.slice(1) : a.sub;
  return [combo ?? SPECIALTY_NAME[a.area], ...rest.map((x) => SPECIALTY_NAME[x])].join("／");
}

/** 簽約洽談：出價倍率達到這個門檻才肯簽（決定性，隨候選人與日期變） */
export function signThreshold(id: string, day: number, seed: number): number {
  return 0.82 + 0.3 * (tHash(seed ^ tStrHash(id), day * 17 + 5) / 4294967296);
}
/** 續約談判門檻：忠誠、士氣高比較好談 */
export function renewThreshold(a: Pick<TalentArtist, "id" | "loyalty" | "morale">, day: number, seed: number): number {
  return Math.max(0.7, 0.92 - (a.loyalty - 50) / 150 - (a.morale - 50) / 300 + 0.15 * (tHash(seed ^ tStrHash(a.id), day * 19 + 7) / 4294967296));
}

export const LESSONS: Record<LessonKind, { name: string; icon: string; hint: string }> = {
  vocal: { name: "歌唱・發聲課", icon: "🎤", hint: "實力＋（歌手加成、聲優打折）" },
  acting: { name: "演技・台詞課", icon: "🎭", hint: "實力＋（聲優加成、歌手打折）" },
  media: { name: "媒體應對課", icon: "📺", hint: "人氣＋、士氣＋，不長實力" },
};

export interface TalentJob {
  id: string;
  /** "any"＝外部邀約，由 ext.areas 限定可接的領域（沒寫＝任何領域） */
  area: Specialty | "any";
  /** 外部邀約：只能從邀約箱接；clients＝可能的委託方（虛構） */
  ext?: { clients: string[]; areas?: Specialty[] };
  /** 特別安排（階段 7.1 第 6 步）：venue＝商場場地演出、film＝影城自製電影；不在案子目錄、不從邀約箱來，只能由專屬按鈕排 */
  special?: "venue" | "film";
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
  /** 團體案子：只能由團體接（全員同時開案、報酬吃默契與編成） */
  group?: boolean;
  /** 占幾格檔期（沒寫依天數推定） */
  load?: number;
  /** 要先試鏡 */
  audition?: boolean;
  /** 做完之後可能回頭找：season＝出下一季／續篇、game＝營運中追加收錄、series＝長期連載 */
  show?: "season" | "game" | "series";
  /** 最低身分（預設準所屬） */
  min?: CareerStage;
  /** 要先做完其中一種作品才能接（沒有作品就沒有活動可辦） */
  needs?: string[];
  /** 不在目錄、由系統排（追加收錄） */
  auto?: boolean;
}
/** 各專攻的酬勞倍率：讓八個專攻滿配時賺得差不多（docs/balance-report.md） */
export const AREA_PAY: Record<Specialty, number> = { singer: 1, voice: 1, idol: 1, band: 1, comedian: 1, model: 1, stage: 1.3, host: 1 };
const J =(j: TalentJob): TalentJob => ({ ...j, perDay: vScale(j.perDay) * (j.area === "any" ? 1 : AREA_PAY[j.area as Specialty]) });
export const JOBS: TalentJob[] = [
  J({ id: "live", area: "singer", name: "現場演唱", icon: "🎤", days: 2, perDay: 60_000, minPop: 0, minSkill: 0, drain: 14, pop: 0.4, load: 2, hint: "小型 Live House 的現場，體力消耗大" }),
  J({ id: "radio", area: "singer", name: "電台宣傳", icon: "📻", days: 7, perDay: 45_000, minPop: 12, minSkill: 0, drain: 6, pop: 0.5, load: 1, hint: "打歌週：跑電台與節目宣傳" }),
  J({ id: "album", area: "singer", name: "專輯製作・發行", icon: "💿", days: 60, perDay: 70_000, minPop: 22, minSkill: 38, drain: 6, studio: true, pop: 3, load: 5, show: "season", hint: "選曲、錄音到發行約兩個月；賣得好就做下一張" }),
  J({ id: "festival", area: "singer", name: "音樂祭", icon: "🎪", days: 14, perDay: 110_000, minPop: 40, minSkill: 45, drain: 16, months: [7, 8, 12], pop: 2.5, load: 3, hint: "7–8 月與 12 月限定：排練兩週後登台" }),
  J({ id: "theme", area: "singer", name: "動畫主題曲", icon: "🎬", days: 21, perDay: 85_000, minPop: 50, minSkill: 55, drain: 7, studio: true, pop: 3.5, load: 3, hint: "收歌、錄音到動畫開播宣傳；要錄音室" }),
  J({ id: "demo", area: "singer", name: "試聽帶・和聲", icon: "🎙️", days: 7, perDay: 18_000, minPop: 0, minSkill: 0, drain: 3, pop: 0.3, load: 2, hint: "替作曲家唱試聽帶、幫人和聲：新人起步" }),
  J({ id: "sgsingle", area: "singer", name: "出道／新單曲", icon: "📀", days: 30, perDay: 48_000, minPop: 6, minSkill: 34, drain: 4, pop: 2.5, load: 4, studio: true, audition: true, show: "season", hint: "唱片公司點頭才能發；之後看成績出下一張" }),
  J({ id: "sgtour", area: "singer", name: "全國巡迴演唱會", icon: "🚌", days: 45, perDay: 115_000, minPop: 55, minSkill: 55, drain: 7, pop: 4, load: 6, show: "season", hint: "排練加巡演一個半月", needs: ["sgsingle", "album"] }),
  // 聲優：以動畫、遊戲、吹替、廣播劇為主；收錄在外面的錄音室，不占自家錄音室
  J({ id: "mob", area: "voice", name: "路人・群眾角色", icon: "🗣️", days: 1, perDay: 14_000, minPop: 0, minSkill: 0, drain: 2, pop: 0.3, load: 1, min: "junior", hint: "跑龍套：一句兩句的台詞，新人的起點" }),
  J({ id: "gamesmall", area: "voice", name: "手遊語音收錄", icon: "📱", days: 3, perDay: 26_000, minPop: 0, minSkill: 25, drain: 4, pop: 0.6, load: 2, min: "junior", hint: "小角色的戰鬥語音與系統台詞" }),
  J({ id: "narration", area: "voice", name: "旁白・館內導覽", icon: "📢", days: 2, perDay: 30_000, minPop: 0, minSkill: 35, drain: 3, pop: 0.4, load: 2, min: "junior", hint: "企業影片、導覽與節目旁白" }),
  J({ id: "drama", area: "voice", name: "廣播劇・Drama CD", icon: "🎧", days: 4, perDay: 45_000, minPop: 4, minSkill: 30, drain: 5, pop: 1, load: 3, audition: true, show: "series", hint: "受歡迎會長期連載" }),
  J({ id: "game", area: "voice", name: "遊戲主要角色", icon: "🎮", days: 7, perDay: 55_000, minPop: 8, minSkill: 38, drain: 6, pop: 1.8, load: 3, audition: true, show: "game", hint: "遊戲營運中會一直找你回來追加收錄" }),
  J({ id: "gameup", area: "voice", name: "遊戲追加收錄", icon: "🆕", days: 2, perDay: 42_000, minPop: 0, minSkill: 0, drain: 4, pop: 0.6, load: 2, auto: true, min: "junior", hint: "活動劇情、新卡與周年的追加台詞" }),
  J({ id: "anime", area: "voice", name: "電視動畫・配角", icon: "📺", days: 90, perDay: 32_000, minPop: 6, minSkill: 42, drain: 2, pop: 2, load: 2, audition: true, show: "season", months: [1, 4, 7, 10], hint: "一季 13 話、每週收錄；作品紅了會出下一季" }),
  J({ id: "animelead", area: "voice", name: "電視動畫・主役", icon: "⭐", days: 90, perDay: 70_000, minPop: 20, minSkill: 56, drain: 3, pop: 5, load: 4, audition: true, show: "season", months: [1, 4, 7, 10], hint: "主角很難拿，拿到就有機會一口氣紅起來" }),
  J({ id: "movie", area: "voice", name: "劇場版動畫", icon: "🎞️", days: 30, perDay: 75_000, minPop: 28, minSkill: 60, drain: 3, pop: 4, load: 4, audition: true, show: "season", hint: "收錄加上映前的舞台挨拶與宣傳" }),
  J({ id: "dubbing", area: "voice", name: "吹替・電影", icon: "🎬", days: 4, perDay: 55_000, minPop: 6, minSkill: 46, drain: 5, pop: 1.2, load: 3, audition: true, hint: "外國電影的日語版配音" }),
  J({ id: "dubseries", area: "voice", name: "吹替・海外影集", icon: "🌍", days: 60, perDay: 34_000, minPop: 12, minSkill: 50, drain: 2, pop: 2, load: 2, audition: true, show: "season", hint: "按季每週收錄，同一角色固定由你配" }),
  J({ id: "webradio", area: "voice", name: "網路廣播節目", icon: "📻", days: 90, perDay: 15_000, minPop: 18, minSkill: 25, drain: 1, pop: 1.5, load: 1, audition: true, show: "series", hint: "每週一次的冠名節目，收聽好就一直續" }),
  J({ id: "reading", area: "voice", name: "朗讀劇・舞台", icon: "🎭", days: 30, perDay: 40_000, minPop: 14, minSkill: 45, drain: 3, pop: 2, load: 3, audition: true, hint: "排練一個月後公演" }),
  J({ id: "event", area: "voice", name: "作品活動・見面會", icon: "🎟️", days: 7, perDay: 42_000, minPop: 22, minSkill: 0, drain: 3, pop: 1.5, load: 3, hint: "排練一週、活動當天上場", needs: ["animelead", "anime", "game", "movie", "drama"] }),
  J({ id: "songlive", area: "voice", name: "角色歌・演唱會", icon: "🎤", days: 30, perDay: 60_000, minPop: 30, minSkill: 45, drain: 4, pop: 3, load: 4, audition: true, hint: "聲優也要會唱：收歌、練舞、登台", needs: ["animelead", "anime", "game", "movie"] }),
  // 偶像：個人通告＋團體案子
  J({ id: "handshake", area: "idol", name: "特典會・握手會", icon: "🤝", days: 1, perDay: 45_000, minPop: 6, minSkill: 0, drain: 5, pop: 0.5, load: 2, hint: "偶像的主要收入：拍照券與握手" }),
  J({ id: "variety", area: "idol", name: "綜藝通告", icon: "📺", days: 7, perDay: 55_000, minPop: 18, minSkill: 0, drain: 5, pop: 0.8, load: 1, hint: "綜藝通告週，人氣漲得快" }),
  J({ id: "idresearch", area: "idol", name: "研究生公演・伴舞", icon: "💃", days: 7, perDay: 16_000, minPop: 0, minSkill: 0, drain: 4, pop: 0.3, load: 2, hint: "在前輩的公演後排伴舞，新人起步" }),
  J({ id: "theater", area: "idol", name: "劇場公演", icon: "🎭", days: 30, perDay: 65_000, minPop: 0, minSkill: 0, drain: 6, pop: 0.6, group: true, load: 4, show: "series", hint: "固定劇場一個月的公演檔期，好看就續演" }),
  J({ id: "single", area: "idol", name: "單曲發行", icon: "💿", days: 45, perDay: 60_000, minPop: 14, minSkill: 24, drain: 5, studio: true, pop: 2.5, group: true, load: 4, show: "season", hint: "選拔、收錄、拍 MV 到發行宣傳" }),
  J({ id: "concert", area: "idol", name: "大型演唱會", icon: "🏟️", days: 30, perDay: 100_000, minPop: 38, minSkill: 34, drain: 9, pop: 3, group: true, load: 5, hint: "排練一個月後開場", needs: ["single"] }),
  J({ id: "election", area: "idol", name: "人氣總選舉", icon: "🗳️", days: 30, perDay: 80_000, minPop: 25, minSkill: 20, drain: 6, pop: 5, load: 4, group: true, months: [5, 6], hint: "一年一次的投票拉票戰，名次好人氣大漲" }),
  // 樂團：個人樂手案＋團體案子
  J({ id: "session", area: "band", name: "錄音室樂手", icon: "🎚️", days: 7, perDay: 50_000, minPop: 6, minSkill: 24, drain: 5, studio: true, pop: 0.6, load: 2, hint: "個人接錄音室的支援演奏；要錄音室" }),
  J({ id: "cmsong", area: "band", name: "廣告歌", icon: "📻", days: 14, perDay: 60_000, minPop: 20, minSkill: 0, drain: 4, pop: 1, load: 2, show: "season", hint: "廣告配樂年約，客戶滿意就續" }),
  J({ id: "livehouse", area: "band", name: "Live House 演出", icon: "🎸", days: 14, perDay: 30_000, minPop: 0, minSkill: 0, drain: 5, pop: 2, group: true, load: 3, hint: "半個月的小場地巡場：門票先扣場租ノルマ" }),
  J({ id: "indie", area: "band", name: "獨立盤製作", icon: "📼", days: 30, perDay: 38_000, minPop: 6, minSkill: 26, drain: 4, pop: 2, load: 4, studio: true, group: true, show: "season", hint: "自費做盤，打出名聲的第一步" }),
  J({ id: "major", area: "band", name: "大公司出道專輯", icon: "💿", days: 60, perDay: 76_000, minPop: 30, minSkill: 46, drain: 5, pop: 4, load: 5, studio: true, group: true, show: "season", hint: "被唱片公司簽下後的專輯週期" }),
  J({ id: "bandfest", area: "band", name: "搖滾音樂祭", icon: "🎪", days: 14, perDay: 88_000, minPop: 34, minSkill: 40, drain: 15, months: [7, 8, 12], pop: 3, group: true, load: 3, hint: "團體案子；7–8 月與 12 月限定，高報酬" }),
  J({ id: "bandtour", area: "band", name: "全國巡迴", icon: "🚌", days: 45, perDay: 64_000, minPop: 28, minSkill: 34, drain: 7, pop: 3.5, group: true, load: 5, show: "season", hint: "一個半月的全國巡迴", needs: ["indie", "major"] }),
  // 搞笑藝人：綜藝與固定節目為主，體力負擔輕、人氣漲得快；年底有漫才大賽
  J({ id: "cbtheater", area: "comedian", name: "小劇場單元", icon: "🎤", days: 14, perDay: 14_000, minPop: 0, minSkill: 0, drain: 5, pop: 1.8, load: 2, hint: "劇場排班：低薪打底、磨段子" }),
  J({ id: "cbvariety", area: "comedian", name: "綜藝來賓", icon: "📺", days: 7, perDay: 63_000, minPop: 8, minSkill: 0, drain: 4, pop: 0.9, load: 1, audition: true, hint: "上電視綜藝節目，人氣漲得快" }),
  J({ id: "cbtour", area: "comedian", name: "全國巡演", icon: "🚌", days: 30, perDay: 78_000, minPop: 18, minSkill: 30, drain: 8, pop: 2, load: 4, hint: "六天巡迴各地劇場" }),
  J({ id: "cbregular", area: "comedian", name: "固定談話節目", icon: "🎙️", days: 90, perDay: 54_000, minPop: 32, minSkill: 36, drain: 3, pop: 2.2, load: 2, show: "series", months: [4, 10], hint: "改編期開播的固定節目，收視好就續" }),
  J({ id: "cbmanzai", area: "comedian", name: "年度漫才大賽", icon: "🏆", days: 30, perDay: 140_000, minPop: 28, minSkill: 42, drain: 12, months: [12], pop: 4, load: 3, hint: "12 月決賽：一路預賽打上去" }),
  // 模特兒：攝影棚拍攝與廣告，換季與時裝週最忙，體力負擔輕但對外型與人氣敏感
  J({ id: "mdphoto", area: "model", name: "攝影棚拍攝", icon: "📷", days: 3, perDay: 43_000, minPop: 0, minSkill: 0, drain: 4, pop: 0.6, load: 2, hint: "電商與型錄的棚拍，入門款" }),
  J({ id: "mdmagazine", area: "model", name: "雜誌專題", icon: "📖", days: 14, perDay: 61_000, minPop: 10, minSkill: 20, drain: 5, pop: 1.6, load: 2, audition: true, hint: "時尚雜誌內頁與專題" }),
  J({ id: "mdexclusive", area: "model", name: "雜誌專屬模特", icon: "📕", days: 180, perDay: 42_000, minPop: 20, minSkill: 30, drain: 2, pop: 4, load: 3, audition: true, show: "series", hint: "半年一期的專屬約，模特兒的門面工作" }),
  J({ id: "mdcommercial", area: "model", name: "廣告年約", icon: "🧴", days: 30, perDay: 76_000, minPop: 28, minSkill: 26, drain: 6, pop: 1.2, load: 2, show: "season", hint: "化妝品與飲料的廣告，表現好續約" }),
  J({ id: "mdphotobook", area: "model", name: "寫真集", icon: "🏝️", days: 30, perDay: 67_000, minPop: 22, minSkill: 30, drain: 5, pop: 2.4, load: 3, hint: "八天海外取景的長案" }),
  J({ id: "mdweek", area: "model", name: "時裝週走秀", icon: "👗", days: 14, perDay: 116_000, minPop: 38, minSkill: 44, drain: 11, months: [3, 9], pop: 3.2, load: 4, hint: "3 月與 9 月限定的高報酬" }),
  // 舞台劇演員：案子長、吃實力；演技課效果最好；春秋是公演季
  J({ id: "stworkshop", area: "stage", name: "劇團工作坊", icon: "🛠️", days: 14, perDay: 14_000, minPop: 0, minSkill: 0, drain: 5, pop: 1.4, load: 2, hint: "劇團研究生的排練與雜務，入門款" }),
  J({ id: "stensemble", area: "stage", name: "群舞・龍套", icon: "🧍", days: 30, perDay: 22_000, minPop: 0, minSkill: 20, drain: 4, pop: 2, load: 4, hint: "大製作裡的群眾角色" }),
  J({ id: "stsmall", area: "stage", name: "小劇場公演", icon: "🎭", days: 45, perDay: 48_000, minPop: 5, minSkill: 20, drain: 7, pop: 2.5, load: 5, audition: true, show: "season", hint: "排練一個月、公演兩週；口碑好會再演" }),
  J({ id: "stdrama", area: "stage", name: "連續劇客串", icon: "📺", days: 30, perDay: 71_000, minPop: 16, minSkill: 34, drain: 5, pop: 1.8, load: 2, audition: true, hint: "電視劇客串，讓更多人認識" }),
  J({ id: "stmusical", area: "stage", name: "音樂劇巡演", icon: "🎶", days: 90, perDay: 60_000, minPop: 26, minSkill: 42, drain: 6, pop: 2.8, load: 6, show: "season", hint: "排練加各地巡演一季" }),
  J({ id: "stlead", area: "stage", name: "大舞台主演", icon: "🌟", days: 75, perDay: 98_000, minPop: 42, minSkill: 54, drain: 8, months: [4, 5, 9, 10, 11], pop: 4.2, load: 7, show: "season", hint: "春秋公演季才開案，實力要夠" }),
  // 主持人：長期節目與活動，體力最輕、報酬穩；運動季有轉播
  J({ id: "hsradio", area: "host", name: "廣播節目", icon: "📻", days: 90, perDay: 40_000, minPop: 0, minSkill: 0, drain: 3, pop: 0.3, load: 2, show: "series", hint: "電台帶狀節目，收聽好就續" }),
  J({ id: "hsassist", area: "host", name: "見習・現場報幕", icon: "📋", days: 3, perDay: 15_000, minPop: 0, minSkill: 0, drain: 3, pop: 0.3, load: 2, hint: "活動的報幕與串場，新人起步" }),
  J({ id: "hsevent", area: "host", name: "活動主持", icon: "🎪", days: 1, perDay: 65_000, minPop: 12, minSkill: 0, drain: 4, pop: 0.6, load: 2, hint: "商場、發表會與婚宴主持" }),
  J({ id: "hsquiz", area: "host", name: "益智節目主持", icon: "❓", days: 90, perDay: 59_000, minPop: 32, minSkill: 38, drain: 3, pop: 2.2, load: 3, show: "series", months: [4, 10], hint: "改編期開播的帶狀節目" }),
  J({ id: "hsnews", area: "host", name: "新聞播報", icon: "🗞️", days: 180, perDay: 48_000, minPop: 24, minSkill: 46, drain: 2, pop: 1.8, load: 3, show: "series", months: [4, 10], hint: "半年一約的播報台" }),
  // 外部邀約（不在案子目錄裡，只能從邀約箱接）：電視、音樂祭、動畫電影、電視劇、廣告代言
  J({ id: "xtv", area: "any", ext: { clients: ["シティ放送", "夕凪テレビ", "サンライズTV"] }, name: "電視特別節目", icon: "📺", days: 2, perDay: 100_000, minPop: 28, minSkill: 0, drain: 8, pop: 2, load: 2, hint: "電視台的特別節目來賓／主角" }),
  J({ id: "xfest", area: "any", ext: { clients: ["湾岸ロックフェス", "夏風フェスティバル", "みなと音楽祭"], areas: ["singer", "band", "idol"] }, name: "大型音樂祭壓軸", icon: "🎆", days: 14, perDay: 145_000, minPop: 42, minSkill: 48, drain: 14, pop: 4, load: 3, hint: "大型音樂祭的壓軸場次" }),
  J({ id: "xanime", area: "any", ext: { clients: ["月影アニメーション", "ひなた制作委員会"], areas: ["voice", "singer"] }, name: "動畫電影主要角色／主題曲", icon: "🎞️", days: 30, perDay: 95_000, minPop: 38, minSkill: 52, drain: 4, studio: true, pop: 5, load: 3, hint: "要錄音室；十四天的長案" }),
  J({ id: "xdrama", area: "any", ext: { clients: ["朝霧テレビ", "日曜劇場制作部"], areas: ["stage", "model", "comedian", "idol", "host"] }, name: "電視劇固定角色", icon: "🎬", days: 60, perDay: 80_000, minPop: 34, minSkill: 40, drain: 5, pop: 3.5, load: 3, hint: "電視劇十二天的固定角色" }),
  J({ id: "xcm", area: "any", ext: { clients: ["あおぞら飲料", "みらい化粧品", "月灯ビール"] }, name: "全國廣告代言", icon: "🏷️", days: 30, perDay: 112_000, minPop: 44, minSkill: 0, drain: 5, pop: 3, load: 2, hint: "全國電視廣告與平面代言" }),
  // 特別安排：場地演出（商場活動場地／會議中心的藝人檔期）、自製電影（影城放映）
  J({ id: "xvenue", area: "any", special: "venue", name: "商場場地演出", icon: "🎪", days: 1, perDay: 70_000, minPop: 12, minSkill: 0, drain: 6, pop: 1.5, hint: "在自家商場的活動場地演出；場租進商場、演出費進事務所" }),
  J({ id: "xfilm", area: "any", special: "film", name: "自製電影拍攝", icon: "🎥", days: 10, perDay: 70_000, minPop: 20, minSkill: 0, drain: 4, pop: 3, load: 4, hint: "事務所自製的電影，拍完上映在自家影城" }),
  J({ id: "ownevent", area: "any", auto: true, name: "個人活動", icon: "🎉", days: 14, perDay: 0, minPop: 20, minSkill: 0, drain: 3, pop: 2, load: 3, hint: "事務所自辦：先付場地費，收票房，可能賠" }),
  J({ id: "hssports", area: "host", name: "賽事轉播", icon: "🏟️", days: 30, perDay: 101_000, minPop: 30, minSkill: 40, drain: 7, months: [2, 7, 8, 11], pop: 2, load: 3, hint: "冬季賽事、夏季賽事與秋季賽事的轉播" }),
];
export const JOB_BY_ID: Record<string, TalentJob> = Object.fromEntries(JOBS.map((j) => [j.id, j]));
export const jobsOf = (area: Specialty): TalentJob[] => JOBS.filter((j) => j.area === area && !j.auto);
export const loadOf = (j: TalentJob): number => j.load ?? (j.days <= 1 ? 2 : j.days <= 4 ? 4 : 5);
export const needsAudition = (j: TalentJob): boolean => j.audition ?? (!j.ext && !j.special && !j.group && !j.auto && j.minPop >= 20);
export const minStageOf = (j: TalentJob): CareerStage => j.min ?? (j.minPop === 0 && j.minSkill === 0 ? "junior" : "associate");
const STAGE_RANK: Record<CareerStage, number> = { trainee: 0, junior: 1, associate: 2, regular: 3 };
export const stageOf = (a: TalentArtist): CareerStage => a.stage ?? inferStage(a);
/** 進行中的案子（含舊存檔的單一案子） */
export const runsOf = (a: TalentArtist): TalentRun[] => a.jobs ?? (a.job ? [a.job] : []);
export const usedSlots = (a: TalentArtist): number => runsOf(a).reduce((n, r) => n + (JOB_BY_ID[r.id] ? loadOf(JOB_BY_ID[r.id]!) : 0), 0) + (a.lesson ? CAREER.lessonLoad : 0) + (a.study ? SUB.load : 0);
/** 舊存檔藝人直接併入新制（原地修改） */
export function normalizeArtist(a: TalentArtist, day: number): void {
  if (a.job) {
    a.jobs = [...(a.jobs ?? []), a.job];
    delete a.job;
  }
  if (!a.stage) {
    a.stage = inferStage(a);
    a.stageSince = day;
    if (a.stage === "associate" || a.stage === "regular") a.debut ??= a.since;
  }
}
const pushRun = (a: TalentArtist, run: TalentRun): void => {
  a.jobs = [...runsOf(a), run];
  delete a.job;
};
export const EXT_JOBS: TalentJob[] = JOBS.filter((j) => j.ext);
/** 這位藝人的領域能不能接這個案子（外部邀約看 ext.areas） */
const areaOk = (job: TalentJob, areas: Specialty[]): boolean => (job.special ? true : job.ext ? !job.ext.areas || areas.some((x) => job.ext!.areas!.includes(x)) : areas.includes(job.area as Specialty));
/** 跨界的案子實力要多一點 */
export const effSkill = (a: TalentArtist, job: TalentJob): number => (job.ext || job.special || job.area === a.area ? a.skill : a.skill - SUB.skillGap);

/** 特別安排的規則：場地演出的場租加成、自製電影的製作費／拍攝天數／上映天數 */
export const HOUSE = {
  /** 場租 = 該場地標準場租 × (1 + min(venueCap, 人氣 / venuePopDiv))；進商場營收（既有預約結算，不是新資金路徑） */
  venueCap: 2,
  venuePopDiv: 60,
  filmFee: vScale(3_000_000),
  filmMin: 1,
  filmMax: 3,
  filmDays: 10,
  /** 上映天數、熱度範圍（片熱度倍率，授權費固定 0.12） */
  filmRun: 14,
  heatMin: 0.9,
  heatMax: 1.4,
  licensePct: 0.12,
} as const;
/** 自製電影的熱度：主演藝人的平均人氣越高越熱（0.9–1.4） */
export const filmHeat = (pops: number[]): number => {
  const avg = pops.length ? pops.reduce((a, b) => a + b, 0) / pops.length : 0;
  return Math.round(Math.min(HOUSE.heatMax, HOUSE.heatMin + (avg / 100) * (HOUSE.heatMax - HOUSE.heatMin)) * 100) / 100;
};

/** 外部邀約：每日出現機率、邀約箱上限、有效天數、報酬倍率範圍 */
export const OFFER = { chance: 0.15, inbox: 4, validDays: 5, xMin: 1.0, xMax: 1.4 } as const;

/** 事務所的評價（階段 7.1 第 5 步，連動集團 IPO 估值）：每位藝人以簽約金估價的一半計入。不是現金、不能領出，只在集團公開發行（階段 6）時墊高股權估值 */
export const APPRAISAL_RATE = 0.5;
/** 簽約金估價（人氣、素質越高越貴） */
export const askOf = (pop: number, pot: number): number => Math.round((vScale(150_000) * (1 + pop / 12) * (0.6 + pot / 100)) / 1000) * 1000;
export function talentAppraisal(s: { ventures?: object }): number {
  const arts = ((s.ventures as Record<string, { deep?: Record<string, unknown> } | undefined> | undefined)?.talent?.deep?.talent as TalentDeep | undefined)?.artists ?? [];
  return Math.round(arts.reduce((sum, a) => sum + askOf(a.pop, a.pot) * APPRAISAL_RATE, 0));
}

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
export const salaryOf = (a: TalentArtist): number => CAREER.stipendDay[stageOf(a)];
/** 報酬倍率：略高於 1 持平，過 1 後客戶砍案子，1.2 以上沒有增益 */
export function feeEffect(fee: number): number {
  const f = Math.min(fee, TALENT.feeCap);
  return f * (f <= 1 ? 1 : Math.max(0.05, 1 - TALENT.feeSlope * (f - 1)));
}
export const roomsOf = (v: GState): number => assetOf(v, "rehearsal");
export const studiosOf = (v: GState): number => assetOf(v, "studio");
export const rosterMax = (v: GState): number => Math.min(TALENT.rosterMaxHard, 3 + 2 * roomsOf(v));
/** 能不能賣掉一間練習室／錄音室（回傳原因；null＝可以）。練習室至少留 1 間，賣完不能讓現有藝人、課程、錄音案擠不下 */
export function facilitySellBlocker(v: GState, id: "rehearsal" | "studio"): string | null {
  const artists = artistsOf(v);
  const left = assetOf(v, id) - 1;
  if (left < 0) return "沒有可以賣的";
  if (id === "studio") return studioBusy(artists) > left * STUDIO_SLOTS ? "錄音室裡還有案子在錄" : null;
  if (left < 1) return "練習室至少要留 1 間";
  if (artists.length > Math.min(TALENT.rosterMaxHard, 3 + 2 * left)) return "藝人太多，賣掉會超過名額";
  return lessonBusy(artists) > left * ROOM_SLOTS ? "還有課程在上" : null;
}
/** 粉絲數（畫面用；人氣的 1.6 次方） */
export const fansOf = (a: Pick<TalentArtist, "pop">): number => Math.round(Math.pow(Math.max(0, a.pop), 1.6) * 40);

/** 開案時的品質係數（0.5–1.4）：實力、士氣、體力、錄音室、決定性的運氣 */
export function jobQuality(a: TalentArtist, job: TalentJob, studios: number, seed: number, day: number): number {
  const roll = unit(seed ^ tStrHash(a.id), day * 31 + tStrHash(job.id)) * 0.24 - 0.12;
  const q = 0.65 + a.skill / 160 + (a.morale - 50) / 300 + (a.stamina - 60) / 400 + (job.studio ? Math.min(0.1, 0.04 * studios) : 0) + roll;
  return Math.round(clamp(q, 0.5, 1.4) * 1000) / 1000;
}

/** 正在占錄音室的案子數／正在上課的人數（畫面顯示用量） */
export const studioBusy = (artists: TalentArtist[], exceptId?: string): number => artists.filter((x) => x.id !== exceptId).reduce((n, x) => n + runsOf(x).filter((r) => JOB_BY_ID[r.id]?.studio).length, 0);
export const lessonBusy = (artists: TalentArtist[]): number => artists.filter((x) => x.lesson).length;
export const STUDIO_SLOTS = 3;
export const ROOM_SLOTS = 2;

/** 這位藝人現在能不能開這個案子（回傳原因；null＝可以） */
export function jobBlocker(v: GState, a: TalentArtist, job: TalentJob, day: number, via: boolean | "offer" | "special" = false): string | null {
  const artists = artistsOf(v);
  const viaGroup = via === true;
  if (!areaOk(job, artistAreas(a))) return "這個案子不是這位藝人的領域";
  if (job.ext && via !== "offer") return "外部邀約要從邀約箱接";
  if (job.special && via !== "special") return "這是特別安排，要從場地演出／自製電影的專屬按鈕排";
  if (job.group && !viaGroup) return "團體案子要由團體接";
  const stage = stageOf(a);
  if (STAGE_RANK[stage] < STAGE_RANK[minStageOf(job)]) return `${STAGE_NAME[stage]}還不能接（要${STAGE_NAME[minStageOf(job)]}）`;
  if (job.needs) {
    // 團體案子看全團：有一位帶著作品就辦得起來
    const troupe = job.group ? troupeOfArtist(v, a.id) : undefined;
    const who = troupe ? artists.filter((m) => troupe.members.includes(m.id)) : [a];
    if (!who.some((m) => job.needs!.some((id) => (m.exp?.[id] ?? 0) > 0))) return `要先有作品（做完${job.needs.map((id) => JOB_BY_ID[id]!.name).join("／")}）`;
  }
  // 聲優可以同時演好幾部；其他領域同一種案子一次一件
  if (runsOf(a).some((r) => r.id === job.id) && !(job.area === "voice" && job.show)) return "同樣的案子正在做";
  if (usedSlots(a) + loadOf(job) > CAREER.slots) return "檔期排不下了";
  if ((a.hurt ?? 0) > day) return "體力透支、正在強制休養";
  if (a.pop < job.minPop) return `人氣不到 ${job.minPop}`;
  if (effSkill(a, job) < job.minSkill) return job.area === a.area || job.ext ? `實力不到 ${job.minSkill}` : `跨界案子實力要 ${job.minSkill + SUB.skillGap}`;
  if (a.stamina < Math.min(60, job.drain * 3)) return "體力不夠，先休息";
  if (job.group && runsOf(a).some((r) => JOB_BY_ID[r.id]?.group)) return "團體案子一次只跑一件";
  if (job.months && !job.months.includes(calendarDay(day).m)) return `${job.months.join("、")} 月才開案`;
  if (job.studio && studiosOf(v) <= 0) return "需要錄音室";
  if (job.studio && !viaGroup && studioBusy(artists, a.id) >= studiosOf(v) * STUDIO_SLOTS) return "錄音室檔期滿了";
  return null;
}
/** 團體能不能接這個案子：全員都要能接；錄音室檔期要夠全員同時用 */
/** 特別安排開案（場地演出／自製電影）：days 可覆蓋，品質照一般案子算 */
export function startSpecialJob(v: GState, a: TalentArtist, job: TalentJob, day: number, seed: number, days = job.days): string | null {
  const why = jobBlocker(v, a, job, day, "special");
  if (why) return why;
  pushRun(a, { id: job.id, start: day, due: day + days, q: jobQuality(a, job, studiosOf(v), seed, day) });
  a.plan = "normal";
  return null;
}
/** 接下外部邀約：指定藝人、報酬倍率 x 記在案子上 */
export function startOfferJob(v: GState, a: TalentArtist, offer: TalentOffer, day: number, seed: number): string | null {
  const job = JOB_BY_ID[offer.job];
  if (!job) return "沒有這個邀約";
  if (offer.until < day) return "邀約已經過期";
  const why = jobBlocker(v, a, job, day, "offer");
  if (why) return why;
  pushRun(a, { id: job.id, start: day, due: day + job.days, q: jobQuality(a, job, studiosOf(v), seed, day), x: offer.x });
  a.plan = "normal";
  const t = talentOf(v);
  t.offers = (t.offers ?? []).filter((o) => o.id !== offer.id);
  return null;
}
export function groupBlocker(v: GState, g: TalentTroupe, job: TalentJob, day: number): string | null {
  if (job.area !== g.area) return "這個案子不是這個團體的領域";
  if (!job.group) return "這是個人案子";
  const members = artistsOf(v).filter((a) => g.members.includes(a.id));
  if (members.length < TALENT.groupMin) return "成員不足";
  for (const a of members) {
    const why = jobBlocker(v, a, job, day, true);
    if (why) return `成員 ${a.id}：${why}`;
  }
  if (job.studio && studioBusy(artistsOf(v)) + members.length > studiosOf(v) * STUDIO_SLOTS) return "錄音室檔期不夠全員同時用";
  return null;
}
/** 團體開案：全員同時開，每人品質各自算 */
export function startGroupJob(v: GState, g: TalentTroupe, job: TalentJob, day: number, seed: number): string | null {
  const why = groupBlocker(v, g, job, day);
  if (why) return why;
  for (const a of artistsOf(v).filter((x) => g.members.includes(x.id))) {
    pushRun(a, { id: job.id, start: day, due: day + job.days, q: jobQuality(a, job, studiosOf(v), seed, day) });
    a.plan = "normal";
  }
  return null;
}
/** 開案：定下品質、檔期（做完才會有人氣與下一個案子） */
export function startJob(v: GState, a: TalentArtist, job: TalentJob, day: number, seed: number): string | null {
  if (job.auto) return "這個案子是系統安排的";
  if (needsAudition(job)) return "這個角色要先投試鏡";
  const why = jobBlocker(v, a, job, day);
  if (why) return why;
  pushRun(a, { id: job.id, start: day, due: day + job.days, q: jobQuality(a, job, studiosOf(v), seed, day) });
  a.plan = "normal";
  return null;
}
export const canLesson = (v: GState, a: TalentArtist, day: number): string | null => {
  if (a.lesson) return "已經在上課";
  if (usedSlots(a) + CAREER.lessonLoad > CAREER.slots) return "檔期排不下（先把案子做完）";
  if ((a.hurt ?? 0) > day) return "強制休養中";
  if (lessonBusy(artistsOf(v)) >= roomsOf(v) * ROOM_SLOTS) return "練習室滿了";
  return null;
};

/** 期望每日報酬（自動排檔挑案子用） */
export const jobValue = (a: TalentArtist, job: TalentJob): number => (job.perDay * popMult(a.pop) * (0.65 + a.skill / 160)) / loadOf(job) + job.pop * vScale(1_500);

function lessonGain(a: TalentArtist, kind: LessonKind): number {
  if (kind === "media") return 0;
  return skillGain(8 * LESSON_FIT[a.area][kind], a.skill, a.pot);
}

/** 這位藝人跟這個月的徵選條件合不合 */
export const fitOf = (a: TalentArtist, job: TalentJob, day: number): CastFit =>
  castFit(profileOf(a.id, day), castingOf(job.id, job.area, day));

/** 試鏡能不能投（回傳原因） */
export function tryoutBlocker(v: GState, a: TalentArtist, job: TalentJob, day: number): string | null {
  if (!needsAudition(job)) return "這個案子不用試鏡";
  const t = talentOf(v);
  const mine = (t.tryouts ?? []).filter((x) => x.artist === a.id);
  if (mine.some((x) => x.job === job.id)) return "已經投了，等結果";
  if (mine.length >= TALENT.tryoutMax) return `同時最多投 ${TALENT.tryoutMax} 件`;
  const fit = fitOf(a, job, day);
  if (fit.blocked) return fit.blocked;
  // 開播月份限制看的是公布結果那天
  return jobBlocker(v, a, job, job.months ? day + TALENT.tryoutDays : day);
}
export function applyRole(v: GState, a: TalentArtist, job: TalentJob, day: number): string | null {
  const why = tryoutBlocker(v, a, job, day);
  if (why) return why;
  const t = talentOf(v);
  t.tryouts = [...(t.tryouts ?? []), { artist: a.id, job: job.id, due: day + TALENT.tryoutDays }];
  return null;
}
/** 試鏡合格率：實力超過門檻越多、越有名、做過同類越多越高 */
export function tryoutOdds(a: TalentArtist, job: TalentJob, day?: number): number {
  const exp = Math.min(0.15, (a.exp?.[job.id] ?? 0) * 0.03);
  const base = clamp(0.3 + (a.skill - job.minSkill) / 80 + (a.pop - job.minPop) / 250 + exp, 0.05, 0.85);
  return day === undefined ? base : clamp(base * fitOf(a, job, day).odds, 0.03, 0.92);
}

export interface TalentDayOut extends GDay {
  /** 要寫進日誌的訊息（server 負責 addLog） */
  logs: string[];
}

/**
 * 每日模擬：試鏡公布、續作回頭找人、逐一推進藝人（案子、上課、體力士氣、身分考核）、收出演料、分成與固定費。直接改 v.deep.talent。
 * 回傳的 revenue 還沒乘事業收入係數（economy.ts VENTURE_REV.talent，由 genericVenturesDaily 乘）。
 */
export function talentDay(v: GState, c: GCtx, seed: number): TalentDayOut {
  const t = ((v.deep ??= {}).talent ??= {}) as TalentDeep;
  const artists = (t.artists ??= []);
  const logs: string[] = [];
  const day = c.day;
  for (const a of artists) normalizeArtist(a, day);
  for (const a of artists) {
    if (!a.study || --a.study.left > 0) continue;
    (a.sub ??= []).push(a.study.area);
    logs.push(`🎓 ${a.id} 進修完成，現在是${roleName(a)}。`);
    delete a.study;
  }
  const active = areasOf(t).filter((x) => artists.some((a) => a.area === x));
  const feeM = feeEffect(priceOf(v, "fee"));
  const mult = (a: TalentArtist): number => feeM * lineMult(v, a.area, active);
  const studios = studiosOf(v);
  const worked = new Set<string>(); // 這次已經出過作品的團體
  if (t.works) t.works = t.works.filter((w) => day - w.made < TALENT_MEDIA.keepDays);
  let revenue = 0;
  let pay = 0;
  let upkeep = 0;
  let working = 0;
  const gone: TalentArtist[] = [];
  const troupes = (t.troupes ??= []);
  const gOf = new Map<string, TalentTroupe>();
  for (const g of troupes) for (const m of g.members) gOf.set(m, g);
  const gWork = new Map<string, number>();
  const gDone = new Set<string>();
  const byId = new Map(artists.map((a) => [a.id, a]));
  // 外部邀約：過期的收掉；每日依種子與日期決定性地出新邀約
  const offers = (t.offers ??= []).filter((o) => {
    if (o.until >= day) return true;
    logs.push(`📪 ${o.client} 的邀約「${JOB_BY_ID[o.job]?.name ?? o.job}」期限過了，沒有回覆。`);
    return false;
  });
  t.offers = offers;
  if (artists.length && offers.length < OFFER.inbox && unit(seed ^ 0x0ff3, day * 7 + 1) < OFFER.chance) {
    const cand = EXT_JOBS.filter((j) => artists.some((a) => areaOk(j, artistAreas(a)) && a.pop >= j.minPop - 12));
    if (cand.length) {
      const job = cand[tHash(seed ^ 0x0ff4, day * 11 + 3) % cand.length]!;
      const client = job.ext!.clients[tHash(seed ^ 0x0ff5, day * 13 + 5) % job.ext!.clients.length]!;
      const x = Math.round((OFFER.xMin + (OFFER.xMax - OFFER.xMin) * unit(seed ^ 0x0ff6, day * 17 + 7)) * 100) / 100;
      const o: TalentOffer = { id: (t.oseq = (t.oseq ?? 0) + 1), job: job.id, client, x, until: day + OFFER.validDays };
      offers.push(o);
      logs.push(`📨 ${client} 的邀約「${job.name}」（報酬 ×${x.toFixed(2)}，${OFFER.validDays} 天內回覆）。`);
    }
  }
  if (t.auto) {
    for (const o of [...offers]) {
      const job = JOB_BY_ID[o.job];
      const pick = job ? artists.filter((a) => a.stamina >= 60 && (a.plan ?? "normal") !== "rest" && jobBlocker(v, a, job, day, "offer") === null).sort((p, q) => q.pop - p.pop)[0] : undefined;
      if (pick && startOfferJob(v, pick, o, day, seed) === null) logs.push(`📨 自動排檔：${pick.id} 接下 ${o.client} 的「${job!.name}」。`);
    }
  }
  // 試鏡公布
  const waiting = (t.tryouts ?? []).filter((x) => x.due > day && byId.has(x.artist));
  for (const x of (t.tryouts ?? []).filter((y) => y.due <= day)) {
    const a = byId.get(x.artist);
    const job = JOB_BY_ID[x.job];
    if (!a || !job) continue;
    const u = cHash(seed ^ tStrHash(a.id), day * 41 + tStrHash(job.id));
    // 條件以投件當天公布的為準
    const asked = x.due - TALENT.tryoutDays;
    const passed = u < tryoutOdds(a, job, asked) * (0.75 + 0.25 * Math.min(1.2, starOf(seed, tStrHash(a.id))));
    if (!passed) {
      a.morale = clamp(a.morale - 1, 0, 100);
      logs.push(`📝 ${a.id} 的「${job.name}」試鏡落選。`);
    } else if (jobBlocker(v, a, job, day) !== null) {
      logs.push(`📝 ${a.id} 的「${job.name}」試鏡合格，但檔期排不下，只好讓出。`);
    } else {
      const q = Math.round(clamp(jobQuality(a, job, studios, seed, day) + fitOf(a, job, asked).q, 0.5, 1.4) * 1000) / 1000;
      pushRun(a, { id: job.id, start: day, due: day + job.days, q });
      logs.push(`🎉 ${a.id} 拿到「${job.name}」！`);
    }
  }
  t.tryouts = waiting;
  // 續作與追加收錄：舊作品回頭指名，檔期排不下就換人配
  t.shows = (t.shows ?? []).filter((sh) => byId.has(sh.artist) && (sh.next !== undefined || runsOf(byId.get(sh.artist)!).some((r) => r.show === sh.id)));
  for (const sh of t.shows) {
    if (sh.next === undefined || day < sh.next) continue;
    const a = byId.get(sh.artist)!;
    const src = JOB_BY_ID[sh.job]!;
    const job = src.show === "game" ? JOB_BY_ID.gameup! : src;
    if (sh.until !== undefined && day >= sh.until) {
      delete sh.next;
      logs.push(`🕯️「${sh.title}」停止營運了。`);
      continue;
    }
    delete sh.next;
    if (usedSlots(a) + loadOf(job) > CAREER.slots || (a.hurt ?? 0) > day) {
      logs.push(`📅 「${sh.title}」要再找 ${a.id}，但檔期排不下。`);
      if (src.show === "game") sh.next = day + 45;
      continue;
    }
    if (src.show !== "game") sh.season += 1;
    pushRun(a, { id: job.id, start: day, due: day + job.days, q: jobQuality(a, job, studios, seed, day), show: sh.id });
    if (src.show === "game") sh.next = day + 30 + Math.floor(cHash(seed, day + sh.id) * 30);
    logs.push(src.show === "game" ? `🆕 「${sh.title}」追加收錄，指名 ${a.id}。` : `🔁 「${sh.title}」第 ${sh.season} 季確定，原班人馬回歸：${a.id}。`);
  }

  for (const a of artists) {
    const roll = unit(seed ^ tStrHash(a.id), day * 7 + 3);
    const star = starOf(seed, tStrHash(a.id));
    const stage = stageOf(a);
    pay += CAREER.stipendDay[stage];
    if (stage === "trainee") revenue += CAREER.tuitionDay;
    // 合約到期：不續就離開
    if (day >= a.end) {
      gone.push(a);
      leaveRoster(t, a, "expire");
      logs.push(`📄 藝人合約到期離開事務所（${a.id}）。`);
      continue;
    }
    const retireAt = retireDayOf(a.id);
    if (day >= retireAt) {
      // 引退：不進跳槽名單
      gone.push(a);
      logs.push(`🎓 ${a.id} 引退了。辛苦了。`);
      continue;
    }
    if (!a.retiring && retireAt - day <= RETIRE_NOTICE) {
      a.retiring = true;
      logs.push(`📢 ${a.id} 宣布 ${retireAt - day} 天後引退。`);
    }
    let earned = 0;
    const hurt = (a.hurt ?? 0) > day;
    if (hurt) {
      a.stamina = Math.min(100, a.stamina + 10);
      a.morale = clamp(a.morale - 0.5, 0, 100);
    } else {
      if (a.lesson && day + 1 >= a.lesson.until) {
        if (a.lesson.kind === "media") {
          a.pop = clamp(a.pop + 1.2, 0, 100);
          a.morale = clamp(a.morale + 3, 0, 100);
        } else a.skill = clamp(a.skill + lessonGain(a, a.lesson.kind), 0, 100);
        delete a.lesson;
      }
      if (stage === "trainee" || stage === "junior") a.skill = clamp(a.skill + skillGain(stage === "trainee" ? CAREER.trainGrow : CAREER.juniorGrow, a.skill, a.pot), 0, 100);
      const runs = runsOf(a);
      let drain = a.lesson ? 2 : 0;
      const done: TalentRun[] = [];
      for (const r of runs) {
        const job = JOB_BY_ID[r.id];
        if (!job) {
          done.push(r);
          continue;
        }
        const grp = job.group ? gOf.get(a.id) : undefined;
        const fee = job.perDay * popMult(a.pop) * r.q * rankMult(a, day) * mult(a) * (grp ? groupMult(grp) : 1) * (r.x ?? 1);
        earned += fee;
        r.got = (r.got ?? 0) + fee;
        drain += job.drain * 0.5;
        if (grp) gWork.set(grp.id, (gWork.get(grp.id) ?? 0) + 1);
        if (day + 1 < r.due) continue;
        done.push(r);
        // 完工：反響看運氣
        const big = job.pop >= 1;
        const hit: HitLevel = big ? hitRoll(cHash(seed ^ tStrHash(a.id), day * 53 + tStrHash(job.id)), r.q, star) : 1;
        const weight = Math.min(1.5, job.pop / 3);
        const gain = (job.pop * 0.15 * (hit === 0 ? 0 : 1) + (big ? HIT_POP[hit] * weight : 0)) * Math.max(0, 1 - a.pop / 105) * (job.group ? 1.15 : 1);
        a.pop = clamp(a.pop + gain, 0, 100);
        a.skill = clamp(a.skill + skillGain(Math.min(2, 0.3 + job.days / 40), a.skill, a.pot), 0, 100);
        a.morale = clamp(a.morale + (hit >= 2 ? 8 : hit === 1 ? 2 : -3), 0, 100);
        a.lastQ = r.q;
        a.done = (a.done ?? 0) + 1;
        (a.exp ??= {})[job.id] = (a.exp[job.id] ?? 0) + 1;
        if (hit >= 2) logs.push(`🔥 ${a.id} 的「${job.name}」成了${HIT_NAME[hit]}！`);
        if (job.ext) t.extDone = (t.extDone ?? 0) + 1;
        t.gigs = (t.gigs ?? 0) + 1;
        if (job.id === "ownevent") {
          const crowd = fansOf(a) * (0.04 + 0.2 * cHash(seed ^ tStrHash(a.id), day * 59)) * (hit >= 2 ? 1.4 : hit === 0 ? 0.6 : 1);
          const gate = crowd * TALENT.soloTicket;
          earned += gate;
          r.got = (r.got ?? 0) + gate;
          logs.push(`🎉 ${a.id} 的個人活動來了 ${Math.round(crowd).toLocaleString("en-US")} 人。`);
        }
        // 作品：可能續作、追加收錄、續約連載
        let made: string | undefined = r.show !== undefined ? t.shows?.find((x) => x.id === r.show)?.title : undefined;
        if (job.show && r.show === undefined) {
          const id = (t.sseq = (t.sseq ?? 0) + 1);
          const title = titleOf(tHash(seed ^ tStrHash(a.id), id));
          made = title;
          const u = cHash(seed ^ tStrHash(a.id), day * 61 + id);
          const sh: TalentShow = { id, artist: a.id, job: job.id, title, hit, season: 1 };
          if (job.show === "game") {
            sh.until = day + 120 + hit * 240;
            sh.next = day + 30 + Math.floor(u * 30);
          } else if (u < SEQUEL_P[hit]) sh.next = day + (job.show === "series" ? 14 : 90 + Math.floor(cHash(seed, id) * 180));
          if (sh.next !== undefined) t.shows!.push(sh);
        } else if (r.show !== undefined && job.show && job.show !== "game") {
          const sh = t.shows!.find((x) => x.id === r.show);
          if (sh) {
            sh.hit = Math.max(sh.hit, hit) as HitLevel;
            if (cHash(seed ^ tStrHash(a.id), day * 61 + sh.id) < SEQUEL_P[hit]) sh.next = day + (job.show === "series" ? 14 : 90 + Math.floor(cHash(seed, day) * 180));
          }
        }
        a.past = [...(a.past ?? []), { job: job.id, day, income: Math.round(r.got ?? 0), hit, ...(made ? { title: made } : {}) }].slice(-TALENT_PAST_KEEP);
        if (job.group && grp && !gDone.has(grp.id)) {
          gDone.add(grp.id);
          grp.last = day;
          grp.done = (grp.done ?? 0) + 1;
        }
        // 團體案子一次只出一件作品
        if (TALENT_MEDIA.enabled && mediaKindsOfJob(job.id).length && !(job.group && grp && worked.has(grp.id))) {
          if (job.group && grp) worked.add(grp.id);
          t.wseq = (t.wseq ?? 0) + 1;
          t.works = [...(t.works ?? []), { id: t.wseq, job: job.id, artist: a.id, pay: Math.round(fee * job.days), pop: Math.round(a.pop), made: day }].slice(-TALENT_MEDIA.maxWorks);
          logs.push(`💽 ${a.id} 的新作品完成了，可以找商場首發。`);
        }
      }
      if (done.length) a.jobs = runs.filter((r) => !done.includes(r));
      const used = usedSlots(a);
      if (runs.length) {
        working++;
        a.lastWork = day;
      }
      const plan = a.plan ?? "normal";
      if (t.auto) {
        if (a.stamina < 40 && plan !== "rest") a.plan = "rest";
        else if (a.stamina >= 85 && plan === "rest") a.plan = "normal";
      }
      const p = a.plan ?? "normal";
      if (p === "rest") {
        a.stamina += 16 - drain;
        a.morale = clamp(a.morale + 1, 0, 100);
      } else {
        a.stamina += 6 + (CAREER.slots - used) * 0.8 - drain - (p === "push" ? 6 : 0);
        if (p === "push") {
          earned += TALENT.baseline * (1 + a.pop / 30) * mult(a) * (CAREER.slots - used) / CAREER.slots;
          a.morale = clamp(a.morale - 0.6, 0, 100);
        }
      }
      a.stamina = clamp(a.stamina, 0, 100);
      if (a.stamina <= 8 && runsOf(a).length) {
        a.hurt = day + 7;
        a.morale = clamp(a.morale - 10, 0, 100);
        // 倒下：短期案子丟掉，長期節目請假後繼續
        a.jobs = runsOf(a).filter((r) => (JOB_BY_ID[r.id]?.days ?? 0) >= 30);
        logs.push(`🏥 ${a.id} 體力透支倒下，短期案子中斷、強制休養。`);
      }
      // 自動排檔：研修生只上課（基礎課自動成長），其他人先投試鏡、再接不用試鏡的案子，留一點檔期
      if (t.auto && (a.plan ?? "normal") !== "rest" && (a.hurt ?? 0) <= day && stageOf(a) !== "trainee") {
        const grp = gOf.get(a.id);
        const gm = grp ? artists.filter((x) => grp.members.includes(x.id)) : [];
        const free = gm.every((x) => !runsOf(x).some((r) => JOB_BY_ID[r.id]?.group) && !x.lesson && (x.hurt ?? 0) <= day);
        const gPick = grp && free ? JOBS.filter((j) => artistAreas(a).includes(j.area as Specialty) && j.group && groupBlocker(v, grp, j, day) === null).sort((x, y) => jobValue(a, y) - jobValue(a, x))[0] : undefined;
        if (grp && gPick) startGroupJob(v, grp, gPick, day, seed);
        const list = artistAreas(a).flatMap(jobsOf)
          .filter((j) => !j.group)
          .sort((x, y) => jobValue(a, y) - jobValue(a, x));
        for (const j of list) if (needsAudition(j) && tryoutOdds(a, j, day) >= 0.25) applyRole(v, a, j, day);
        const pick = list.find((j) => !needsAudition(j) && usedSlots(a) + loadOf(j) <= CAREER.slots - 2 && jobBlocker(v, a, j, day) === null);
        if (pick) startJob(v, a, pick, day, seed);
      }
      if (a.lastWork !== undefined && day - a.lastWork > 20 && a.pop > 4) a.pop = Math.max(4, a.pop - 0.15);
    }
    // 後援會與單曲
    if (a.fan) {
      const active2 = a.lastWork !== undefined && day - a.lastWork <= 30;
      const target = fansOf(a) * (active2 ? TALENT.fanRate : TALENT.fanRate * 0.25);
      a.fan.members += (target - a.fan.members) * 0.04;
      earned += a.fan.members * TALENT.fanFee;
      upkeep += TALENT.fanUpkeep;
    }
    if (a.song) {
      if (day < a.song.until) earned += a.song.daily;
      else delete a.song;
    }
    const split = a.split ?? CAREER.defaultSplit;
    revenue += earned;
    // 分成按事務所實收算：營收結算時會乘 VENTURE_REV，分成也要乘，否則分成會吃掉全部收入
    pay += earned * split * ventureRevMult("talent");
    a.earned = (a.earned ?? 0) + earned;
    // 身分考核
    const since = a.stageSince ?? a.since;
    const now = stageOf(a);
    if ((now === "trainee" || now === "junior") && day - since >= CAREER.stageDays[now]) {
      if (a.skill >= CAREER.stageSkill[now]) {
        a.stage = now === "trainee" ? "junior" : "associate";
        a.stageSince = day;
        if (a.stage === "associate") a.debut = day;
        a.morale = clamp(a.morale + 10, 0, 100);
        logs.push(`🎓 ${a.id} 通過考核，升為${STAGE_NAME[a.stage]}！`);
      } else {
        a.stageSince = since + CAREER.retryDays;
        a.morale = clamp(a.morale - 6, 0, 100);
        logs.push(`📋 ${a.id} 考核沒過（實力 ${Math.round(a.skill)}／${CAREER.stageSkill[now]}），${CAREER.retryDays} 天後再考。`);
      }
    } else if (now === "associate" && (day - since >= CAREER.regularDays || (a.done ?? 0) >= CAREER.regularDone)) {
      a.stage = "regular";
      a.stageSince = day;
      logs.push(`🌟 ${a.id} 升為正所屬。`);
    }
    // 士氣漂移與忠誠
    const target = 52 + (runsOf(a).length ? 6 : now === "trainee" ? 2 : -6) + (a.stamina < 30 ? -22 : a.stamina > 70 ? 4 : 0);
    a.morale = clamp(a.morale + (target - a.morale) * 0.06, 0, 100);
    a.loyalty = clamp(a.loyalty + (a.morale >= 60 ? 0.05 : a.morale < 35 ? -0.2 : 0) + (split - wantSplit(a)) * 0.3, 0, 100);
    delete a.poach;
    // 不滿是慢慢累積的，不會一調低分成就走；找到下家才宣布，事前不問事務所
    const sore = Math.max(0, wantSplit(a) - split) * GRUDGE.perSplit + Math.max(0, 50 - a.loyalty) * GRUDGE.perLoyalty + (a.morale < 35 ? GRUDGE.lowMorale : 0);
    a.grudge = clamp((a.grudge ?? 0) + (sore > 0.01 ? sore : -GRUDGE.fade), 0, GRUDGE.full);
    if (a.grudge < GRUDGE.calm) delete a.seeking;
    else if (a.grudge >= GRUDGE.full && a.seeking === undefined && day >= a.since + 30) a.seeking = day + GRUDGE.searchMin + (tHash(seed ^ tStrHash(a.id), day * 13 + 9) % (GRUDGE.searchMax - GRUDGE.searchMin));
    // 三年長約期間走不掉（不滿照樣累積，約滿就走得了）
    if (a.seeking !== undefined && day >= a.seeking && !(a.long && a.end > day)) {
      gone.push(a);
      leaveRoster(t, a, "unhappy");
      logs.push(`💼 ${a.id} 找到下家，宣布離開事務所。`);
      continue;
    }
    // 小事件：感冒
    if (roll < 0.004 && !runsOf(a).length) {
      a.stamina = Math.max(5, a.stamina - 30);
      a.hurt = day + 2;
      logs.push(`🤧 ${a.id} 感冒發燒，休養 2 天。`);
    }
  }
  if (t.walkins) t.walkins = t.walkins.filter((w) => w.until > day);
  if (gone.length) t.artists = artists.filter((a) => !gone.includes(a));
  const roster = t.artists!;
  // 團體：成員離開就補不上，剩不到最少人數就解散；默契與周邊授權金
  let royalty = 0;
  for (const g of troupes) {
    const before = g.members.length;
    g.members = g.members.filter((m) => roster.some((a) => a.id === m));
    if (g.members.length < TALENT.groupMin) continue;
    if (g.members.length < before) logs.push(`💔 ${GROUP_LABEL(g)} 有成員離開了，團體剩 ${g.members.length} 人。`);
    const ms = roster.filter((a) => g.members.includes(a.id));
    const sour = ms.filter((a) => a.morale < 35).length;
    const busy = gWork.get(g.id) ?? 0;
    const stale = g.last === undefined ? day - g.since : day - g.last;
    g.chem = clamp(g.chem + (busy >= g.members.length ? TALENT.chemWork : busy > 0 ? TALENT.chemWork * 0.4 : TALENT.chemIdle) - (stale > 30 ? TALENT.chemDecay : 0) - sour * TALENT.chemSour, 0, 100);
    const m = merchRoyalty(g, roster, c.merchShops ?? 0, day);
    if (m > 0) {
      royalty += m;
      g.royalty = (g.royalty ?? 0) + m;
    } else if (g.merch && g.merch.until <= day) {
      logs.push(`🧸 ${GROUP_LABEL(g)} 的周邊授權期滿。`);
      delete g.merch;
    }
  }
  const disbanded = troupes.filter((g) => g.members.length < TALENT.groupMin);
  for (const g of disbanded) logs.push(`🎼 ${GROUP_LABEL(g)} 成員不足，團體解散。`);
  if (disbanded.length) t.troupes = troupes.filter((g) => !disbanded.includes(g));
  revenue += royalty;
  const fixed = (artists.length || t.area ? TALENT.fixedDay : 0) + roomsOf(v) * TALENT.roomDay + studios * TALENT.studioDay;
  const cost = fixed + pay + upkeep + multiLineFee(active, revenue);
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
      payroll: r(pay),
      fans: roster.reduce((s, a) => s + fansOf(a), 0),
      gigs: t.gigs ?? 0,
      royalty: r(royalty),
      troupes: (t.troupes ?? []).length,
    },
  };
}
