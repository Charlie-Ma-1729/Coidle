// 藝人經紀事務所（talent，階段 7.1 第 1 步）的規則：藝人屬性、案子目錄、課程、每日模擬。純函式、決定性（只看 seed 與日期）。
// 專攻槽 1：歌手或聲優擇一（約定 13，不全包）；第 2 專攻槽、多角化成本、簽約洽談等在後續步驟（見 docs/venture-talent.md）。
// 金額一律 vScale；收入係數在 economy.ts 的 VENTURE_REV.talent。名冊（名字、人設）在 talent/pool.ts，這裡完全不碰。
import { TALENT_MEDIA, mediaKindsOfJob, type TalentWork } from "./talentMedia";
import { calendarDay } from "../calendar";
import { vScale } from "../economy";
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
  job?: { id: string; start: number; due: number; q: number; /** 外部邀約的報酬倍率（沒有＝1） */ x?: number };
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
  /** 畢業生人數：提高徵選候選人的水準、降低徵選費 */
  alumni?: number;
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
  /** 簽約藝人的底薪（每日）：vScale(14_000) × (1 + 人氣/60) */
  salaryDay: vScale(11_000),
  /** 閒置接小通告的基準收入（每日） */
  baseline: vScale(4_000),
  rosterMaxHard: 16,
  /** 徵選：費用與一次出幾個人 */
  audition: { 1: vScale(30_000), 2: vScale(120_000), 3: vScale(450_000) } as Record<1 | 2 | 3, number>,
  candCount: 3,
  /** 徵選要幾個遊戲日（依等級） */
  auditionDays: { 1: 1, 2: 2, 3: 3 } as Record<1 | 2 | 3, number>,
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
}
const J =(j: TalentJob): TalentJob => ({ ...j, perDay: vScale(j.perDay) });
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
  // 偶像：個人通告＋團體案子
  J({ id: "handshake", area: "idol", name: "握手會", icon: "🤝", days: 1, perDay: 45_000, minPop: 6, minSkill: 0, drain: 5, pop: 0.5, hint: "粉絲見面，個人也能接，輕鬆" }),
  J({ id: "variety", area: "idol", name: "綜藝通告", icon: "📺", days: 1, perDay: 55_000, minPop: 18, minSkill: 0, drain: 5, pop: 0.8, hint: "上電視節目，人氣漲得快" }),
  J({ id: "theater", area: "idol", name: "劇場公演", icon: "🎭", days: 2, perDay: 65_000, minPop: 0, minSkill: 0, drain: 12, pop: 0.6, group: true, hint: "團體案子：固定劇場的公演，入門款" }),
  J({ id: "single", area: "idol", name: "單曲發行", icon: "💿", days: 8, perDay: 60_000, minPop: 14, minSkill: 24, drain: 5, studio: true, pop: 2.5, group: true, hint: "團體案子；要錄音室，八天長案" }),
  J({ id: "concert", area: "idol", name: "大型演唱會", icon: "🏟️", days: 4, perDay: 100_000, minPop: 38, minSkill: 34, drain: 15, pop: 3, group: true, hint: "團體案子；高報酬、很累" }),
  // 樂團：個人樂手案＋團體案子
  J({ id: "session", area: "band", name: "錄音室樂手", icon: "🎚️", days: 3, perDay: 50_000, minPop: 8, minSkill: 24, drain: 5, studio: true, pop: 0.6, hint: "個人接錄音室的支援演奏；要錄音室" }),
  J({ id: "cmsong", area: "band", name: "廣告歌", icon: "📻", days: 2, perDay: 60_000, minPop: 20, minSkill: 0, drain: 4, pop: 1, hint: "個人／成員接廣告配樂，輕鬆" }),
  J({ id: "livehouse", area: "band", name: "Live House 演出", icon: "🎸", days: 2, perDay: 52_000, minPop: 0, minSkill: 0, drain: 12, pop: 0.6, group: true, hint: "團體案子：小型場地的現場，入門款" }),
  J({ id: "bandfest", area: "band", name: "搖滾音樂祭", icon: "🎪", days: 3, perDay: 88_000, minPop: 34, minSkill: 40, drain: 15, months: [7, 8, 12], pop: 3, group: true, hint: "團體案子；7–8 月與 12 月限定，高報酬" }),
  J({ id: "bandtour", area: "band", name: "全國巡迴", icon: "🚌", days: 8, perDay: 64_000, minPop: 28, minSkill: 34, drain: 9, pop: 3.5, group: true, hint: "團體案子；八天長案，人氣漲幅最大" }),
  // 搞笑藝人：綜藝與固定節目為主，體力負擔輕、人氣漲得快；年底有漫才大賽
  J({ id: "cbtheater", area: "comedian", name: "小劇場單元", icon: "🎤", days: 1, perDay: 43_000, minPop: 0, minSkill: 0, drain: 5, pop: 0.4, hint: "站上小劇場說段子，入門款" }),
  J({ id: "cbvariety", area: "comedian", name: "綜藝來賓", icon: "📺", days: 1, perDay: 63_000, minPop: 14, minSkill: 0, drain: 4, pop: 0.9, hint: "上電視綜藝節目，人氣漲得快" }),
  J({ id: "cbtour", area: "comedian", name: "全國巡演", icon: "🚌", days: 6, perDay: 78_000, minPop: 24, minSkill: 30, drain: 8, pop: 2, hint: "六天巡迴各地劇場" }),
  J({ id: "cbregular", area: "comedian", name: "固定談話節目", icon: "🎙️", days: 14, perDay: 54_000, minPop: 32, minSkill: 36, drain: 3, pop: 2.2, hint: "十四天的長案，體力負擔很輕" }),
  J({ id: "cbmanzai", area: "comedian", name: "年度漫才大賽", icon: "🏆", days: 3, perDay: 140_000, minPop: 28, minSkill: 42, drain: 12, months: [12], pop: 4, hint: "12 月限定，高報酬，奪冠人氣大漲" }),
  // 模特兒：攝影棚拍攝與廣告，換季與時裝週最忙，體力負擔輕但對外型與人氣敏感
  J({ id: "mdphoto", area: "model", name: "攝影棚拍攝", icon: "📷", days: 1, perDay: 43_000, minPop: 0, minSkill: 0, drain: 4, pop: 0.3, hint: "電商與型錄的棚拍，入門款" }),
  J({ id: "mdmagazine", area: "model", name: "雜誌專題", icon: "📖", days: 2, perDay: 61_000, minPop: 16, minSkill: 20, drain: 5, pop: 0.9, hint: "時尚雜誌內頁與專題" }),
  J({ id: "mdcommercial", area: "model", name: "商品廣告", icon: "🧴", days: 3, perDay: 76_000, minPop: 28, minSkill: 26, drain: 6, pop: 1.2, hint: "化妝品與飲料的廣告拍攝" }),
  J({ id: "mdphotobook", area: "model", name: "寫真集", icon: "🏝️", days: 8, perDay: 67_000, minPop: 22, minSkill: 30, drain: 5, pop: 2.4, hint: "八天海外取景的長案" }),
  J({ id: "mdweek", area: "model", name: "時裝週走秀", icon: "👗", days: 4, perDay: 116_000, minPop: 38, minSkill: 44, drain: 11, months: [3, 9], pop: 3.2, hint: "3 月與 9 月限定的高報酬" }),
  // 舞台劇演員：案子長、吃實力；演技課效果最好；春秋是公演季
  J({ id: "stworkshop", area: "stage", name: "劇團工作坊", icon: "🛠️", days: 2, perDay: 35_000, minPop: 0, minSkill: 0, drain: 5, pop: 0.3, hint: "劇團的排練工作坊，入門款" }),
  J({ id: "stsmall", area: "stage", name: "小劇場公演", icon: "🎭", days: 5, perDay: 48_000, minPop: 8, minSkill: 20, drain: 7, pop: 1, hint: "小劇場的短期公演" }),
  J({ id: "stdrama", area: "stage", name: "連續劇客串", icon: "📺", days: 4, perDay: 71_000, minPop: 22, minSkill: 34, drain: 5, pop: 1.8, hint: "電視劇客串，讓更多人認識" }),
  J({ id: "stmusical", area: "stage", name: "音樂劇巡演", icon: "🎶", days: 12, perDay: 60_000, minPop: 26, minSkill: 42, drain: 6, pop: 2.8, hint: "十二天的長案" }),
  J({ id: "stlead", area: "stage", name: "大舞台主演", icon: "🌟", days: 10, perDay: 98_000, minPop: 42, minSkill: 54, drain: 8, months: [4, 5, 9, 10, 11], pop: 4.2, hint: "春秋公演季才開案，實力要夠" }),
  // 主持人：長期節目與活動，體力最輕、報酬穩；運動季有轉播
  J({ id: "hsradio", area: "host", name: "廣播節目", icon: "📻", days: 1, perDay: 40_000, minPop: 0, minSkill: 0, drain: 3, pop: 0.3, hint: "電台的帶狀節目，入門款" }),
  J({ id: "hsevent", area: "host", name: "活動主持", icon: "🎪", days: 1, perDay: 65_000, minPop: 12, minSkill: 0, drain: 4, pop: 0.6, hint: "商場、發表會與婚宴主持" }),
  J({ id: "hsquiz", area: "host", name: "益智節目主持", icon: "❓", days: 10, perDay: 59_000, minPop: 32, minSkill: 38, drain: 3, pop: 2.2, hint: "十天的錄影週期" }),
  J({ id: "hsnews", area: "host", name: "新聞播報", icon: "🗞️", days: 20, perDay: 48_000, minPop: 24, minSkill: 46, drain: 2, pop: 1.8, hint: "二十天的長案，體力負擔最小" }),
  // 外部邀約（不在案子目錄裡，只能從邀約箱接）：電視、音樂祭、動畫電影、電視劇、廣告代言
  J({ id: "xtv", area: "any", ext: { clients: ["シティ放送", "夕凪テレビ", "サンライズTV"] }, name: "電視特別節目", icon: "📺", days: 2, perDay: 100_000, minPop: 28, minSkill: 0, drain: 8, pop: 2, hint: "電視台的特別節目來賓／主角" }),
  J({ id: "xfest", area: "any", ext: { clients: ["湾岸ロックフェス", "夏風フェスティバル", "みなと音楽祭"], areas: ["singer", "band", "idol"] }, name: "大型音樂祭壓軸", icon: "🎆", days: 3, perDay: 145_000, minPop: 42, minSkill: 48, drain: 14, pop: 4, hint: "大型音樂祭的壓軸場次" }),
  J({ id: "xanime", area: "any", ext: { clients: ["月影アニメーション", "ひなた制作委員会"], areas: ["voice", "singer"] }, name: "動畫電影主要角色／主題曲", icon: "🎞️", days: 14, perDay: 95_000, minPop: 38, minSkill: 52, drain: 4, studio: true, pop: 5, hint: "要錄音室；十四天的長案" }),
  J({ id: "xdrama", area: "any", ext: { clients: ["朝霧テレビ", "日曜劇場制作部"], areas: ["stage", "model", "comedian", "idol", "host"] }, name: "電視劇固定角色", icon: "🎬", days: 12, perDay: 80_000, minPop: 34, minSkill: 40, drain: 5, pop: 3.5, hint: "電視劇十二天的固定角色" }),
  J({ id: "xcm", area: "any", ext: { clients: ["あおぞら飲料", "みらい化粧品", "月灯ビール"] }, name: "全國廣告代言", icon: "🏷️", days: 5, perDay: 112_000, minPop: 44, minSkill: 0, drain: 5, pop: 3, hint: "全國電視廣告與平面代言" }),
  // 特別安排：場地演出（商場活動場地／會議中心的藝人檔期）、自製電影（影城放映）
  J({ id: "xvenue", area: "any", special: "venue", name: "商場場地演出", icon: "🎪", days: 1, perDay: 70_000, minPop: 12, minSkill: 0, drain: 6, pop: 1.5, hint: "在自家商場的活動場地演出；場租進商場、演出費進事務所" }),
  J({ id: "xfilm", area: "any", special: "film", name: "自製電影拍攝", icon: "🎥", days: 10, perDay: 70_000, minPop: 20, minSkill: 0, drain: 4, pop: 3, hint: "事務所自製的電影，拍完上映在自家影城" }),
  J({ id: "hssports", area: "host", name: "賽事轉播", icon: "🏟️", days: 3, perDay: 101_000, minPop: 30, minSkill: 40, drain: 7, months: [2, 7, 8, 11], pop: 2, hint: "冬季賽事、夏季賽事與秋季賽事的轉播" }),
];
export const JOB_BY_ID: Record<string, TalentJob> = Object.fromEntries(JOBS.map((j) => [j.id, j]));
export const jobsOf = (area: Specialty): TalentJob[] => JOBS.filter((j) => j.area === area);
export const EXT_JOBS: TalentJob[] = JOBS.filter((j) => j.ext);
/** 這位藝人的領域能不能接這個案子（外部邀約看 ext.areas） */
const areaOk = (job: TalentJob, area: Specialty): boolean => (job.special ? true : job.ext ? !job.ext.areas || job.ext.areas.includes(area) : job.area === area);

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
export const salaryOf = (a: TalentArtist): number => TALENT.salaryDay * (1 + a.pop / 60);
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

const studioBusy = (artists: TalentArtist[], exceptId?: string): number => artists.filter((x) => x.id !== exceptId && x.job && JOB_BY_ID[x.job.id]?.studio).length;
const lessonBusy = (artists: TalentArtist[]): number => artists.filter((x) => x.lesson).length;
export const STUDIO_SLOTS = 3;
export const ROOM_SLOTS = 2;

/** 這位藝人現在能不能開這個案子（回傳原因；null＝可以） */
export function jobBlocker(v: GState, a: TalentArtist, job: TalentJob, day: number, via: boolean | "offer" | "special" = false): string | null {
  const artists = artistsOf(v);
  const viaGroup = via === true;
  if (!areaOk(job, a.area)) return "這個案子不是這位藝人的領域";
  if (job.ext && via !== "offer") return "外部邀約要從邀約箱接";
  if (job.special && via !== "special") return "這是特別安排，要從場地演出／自製電影的專屬按鈕排";
  if (job.group && !viaGroup) return "團體案子要由團體接";
  if (a.job) return "已經有案子在跑";
  if (a.lesson) return "正在上課";
  if ((a.hurt ?? 0) > day) return "體力透支、正在強制休養";
  if (a.pop < job.minPop) return `人氣不到 ${job.minPop}`;
  if (a.skill < job.minSkill) return `實力不到 ${job.minSkill}`;
  if (a.stamina < Math.min(60, job.drain * 3)) return "體力不夠，先休息";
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
  a.job = { id: job.id, start: day, due: day + days, q: jobQuality(a, job, studiosOf(v), seed, day) };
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
  a.job = { id: job.id, start: day, due: day + job.days, q: jobQuality(a, job, studiosOf(v), seed, day), x: offer.x };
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
    a.job = { id: job.id, start: day, due: day + job.days, q: jobQuality(a, job, studiosOf(v), seed, day) };
    a.plan = "normal";
  }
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
  const fit = LESSON_FIT[a.area][kind];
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
  const worked = new Set<string>(); // 這次已經出過作品的團體
  if (t.works) t.works = t.works.filter((w) => day - w.made < TALENT_MEDIA.keepDays);
  let revenue = 0;
  let salary = 0;
  let working = 0;
  const gone: TalentArtist[] = [];
  const troupes = (t.troupes ??= []);
  const gOf = new Map<string, TalentTroupe>();
  for (const g of troupes) for (const m of g.members) gOf.set(m, g);
  const gWork = new Map<string, number>();
  const gDone = new Set<string>();
  // 外部邀約：過期的收掉；每日依種子與日期決定性地出新邀約（只出領域對得上、人氣不太離譜的）；自動排檔開著就直接派人
  const offers = (t.offers ??= []).filter((o) => {
    if (o.until >= day) return true;
    logs.push(`📪 ${o.client} 的邀約「${JOB_BY_ID[o.job]?.name ?? o.job}」期限過了，沒有回覆。`);
    return false;
  });
  t.offers = offers;
  if (artists.length && offers.length < OFFER.inbox && unit(seed ^ 0x0ff3, day * 7 + 1) < OFFER.chance) {
    const cand = EXT_JOBS.filter((j) => artists.some((a) => areaOk(j, a.area) && a.pop >= j.minPop - 12));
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
      const grp = job.group ? gOf.get(a.id) : undefined;
      earnedToday = job.perDay * popMult(a.pop) * a.job.q * mult(a) * (grp ? groupMult(grp) : 1) * (a.job.x ?? 1);
      if (grp) gWork.set(grp.id, (gWork.get(grp.id) ?? 0) + 1);
      a.stamina -= job.drain;
      a.lastWork = day;
      if (a.stamina <= 8) {
        a.stamina = Math.max(a.stamina, 0);
        a.hurt = day + 4;
        a.morale = clamp(a.morale - 10, 0, 100);
        delete a.job;
        logs.push(`🏥 ${a.id} 體力透支倒下，案子中斷、強制休養 3 天。`);
      } else if (day + 1 >= a.job.due) {
        const gain = job.pop * 0.7 * clamp((a.job.q - 0.7) / 0.5, -0.5, 1.2) * (1 - a.pop / 105) * (job.group ? 1.15 : 1);
        if (job.group && grp && !gDone.has(grp.id)) {
          gDone.add(grp.id);
          grp.last = day;
          grp.done = (grp.done ?? 0) + 1;
        }
        a.pop = clamp(a.pop + gain, 0, 100);
        a.morale = clamp(a.morale + (a.job.q >= 1 ? 4 : -3), 0, 100);
        a.lastQ = a.job.q;
        a.done = (a.done ?? 0) + 1;
        if (job.ext) t.extDone = (t.extDone ?? 0) + 1;
        t.gigs = (t.gigs ?? 0) + 1;
        // 團體案子一次只出一件作品
        if (TALENT_MEDIA.enabled && mediaKindsOfJob(job.id).length && !(job.group && grp && worked.has(grp.id))) {
          if (job.group && grp) worked.add(grp.id);
          t.wseq = (t.wseq ?? 0) + 1;
          t.works = [...(t.works ?? []), { id: t.wseq, job: job.id, artist: a.id, pay: Math.round(earnedToday * job.days), pop: Math.round(a.pop), made: day }].slice(-TALENT_MEDIA.maxWorks);
          logs.push(`💽 ${a.id} 的新作品完成了，可以找商場首發。`);
        }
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
          const grp = gOf.get(a.id);
          const gm = grp ? artists.filter((x) => grp.members.includes(x.id)) : [];
          const allFree = gm.every((x) => !x.job && !x.lesson && (x.hurt ?? 0) <= day && (x.plan ?? "normal") === "normal");
          const gPick = grp && allFree ? jobsOf(a.area).filter((j) => j.group && groupBlocker(v, grp, j, day) === null).sort((x, y) => jobValue(a, y) - jobValue(a, x))[0] : undefined;
          if (grp && gPick) startGroupJob(v, grp, gPick, day, seed);
          else if (!grp || allFree) {
            const pick = jobsOf(a.area)
              .filter((j) => !j.group && jobBlocker(v, a, j, day) === null)
              .sort((x, y) => jobValue(a, y) - jobValue(a, x))[0];
            if (pick) startJob(v, a, pick, day, seed);
          }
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
  // 團體：成員離開就補不上，剩不到最少人數就解散；默契與周邊授權金
  let royalty = 0;
  for (const g of troupes) {
    const before = g.members.length;
    g.members = g.members.filter((m) => roster.some((a) => a.id === m));
    if (g.members.length < TALENT.groupMin) continue;
    if (g.members.length < before) logs.push(`💔 ${GROUP_LABEL(g)} 有成員離開了，團體剩 ${g.members.length} 人。`);
    const ms = roster.filter((a) => g.members.includes(a.id));
    const sour = ms.filter((a) => a.morale < 35).length;
    const working = gWork.get(g.id) ?? 0;
    const stale = g.last === undefined ? day - g.since : day - g.last;
    g.chem = clamp(g.chem + (working >= g.members.length ? TALENT.chemWork : working > 0 ? TALENT.chemWork * 0.4 : TALENT.chemIdle) - (stale > 10 ? TALENT.chemDecay : 0) - sour * TALENT.chemSour, 0, 100);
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
      royalty: r(royalty),
      troupes: (t.troupes ?? []).length,
    },
  };
}
