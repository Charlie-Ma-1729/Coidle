// 藝人作品 × 商場店鋪（docs/talent-media.md）：首發（一間、要商場主同意、辦活動）→ 上架（任何商場）。純規則與資料。

/** 總開關：關閉時不產生作品、不能首發或上架 */
import type { EventDef } from "../types";
import { EVENT_BY_ID, TICKS_PER_DAY } from "../data";

export const TALENT_MEDIA = {
  enabled: false,
  /** 作品沒首發保留幾遊戲日、最多留幾件 */
  keepDays: 10,
  maxWorks: 6,
  /** 事務所同時首發中的上限 */
  maxActive: 2,
  /** 首發申請沒回覆就作廢（真實毫秒） */
  offerMs: 24 * 3_600_000,
  /** 宣傳費＝作品總報酬的幾成 */
  fee: 0.25,
  debutShare: 0.4,
  listShare: 0.8,
  /** 上架分成的飽和點：全部上架商場的對應店數 N 取 N/(N+half) */
  half: 12,
  listDays: 15,
  /** 每座商場同時最多上架幾件 */
  listCap: 3,
  /** 大型宣傳的活動費（商場付） */
  eventCost: 300_000,
};

export type MediaKind = "record" | "song" | "goods" | "photobook" | "comeback";

export interface MediaKindDef {
  id: MediaKind;
  name: string;
  icon: string;
  /** 完成哪些案子會得到這種作品 */
  jobs: readonly string[];
  categories: readonly string[];
  debutDays: number;
  boost: number;
}

export const MEDIA_KINDS: Record<MediaKind, MediaKindDef> = {
  record: { id: "record", name: "唱片", icon: "💿", jobs: ["album", "single"], categories: ["vinyl"], debutDays: 10, boost: 1.25 },
  song: { id: "song", name: "熱門歌", icon: "🎤", jobs: ["album", "theme"], categories: ["karaoke"], debutDays: 20, boost: 1.1 },
  goods: { id: "goods", name: "角色商品", icon: "🧸", jobs: ["anime", "game"], categories: ["anime_goods", "gamestore"], debutDays: 14, boost: 1.2 },
  photobook: { id: "photobook", name: "寫真集・場刊", icon: "📖", jobs: ["mdphotobook", "stmusical"], categories: ["bookstore"], debutDays: 7, boost: 1.25 },
  comeback: { id: "comeback", name: "凱旋公演", icon: "🎸", jobs: ["livehouse"], categories: ["live_house"], debutDays: 3, boost: 1.3 },
};

export const mediaKindsOfJob = (job: string): MediaKind[] => Object.values(MEDIA_KINDS).filter((k) => k.jobs.includes(job)).map((k) => k.id);

/** 一件還沒首發的作品 */
export interface TalentWork {
  id: number;
  job: string;
  /** 做這件作品的藝人（名冊 id） */
  artist: string;
  /** 案子總報酬（宣傳費與分成的基準） */
  pay: number;
  pop: number;
  /** 完成的遊戲日 */
  made: number;
}

export const mediaFee = (w: { pay: number }): number => Math.round(w.pay * TALENT_MEDIA.fee);
const popFactor = (pop: number): number => 0.5 + Math.min(100, Math.max(0, pop)) / 100;

/** 熱度：第 i 天（0 起）／共 days 天，從 1 等量降到 end；期滿＝0 */
export function mediaHeat(i: number, days: number, end: number): number {
  if (i < 0 || i >= days) return 0;
  return days <= 1 ? 1 : 1 - ((1 - end) * i) / (days - 1);
}
export const debutHeat = (kind: MediaKind, i: number): number => mediaHeat(i, MEDIA_KINDS[kind].debutDays, 0.6);
export const listHeat = (i: number): number => mediaHeat(i, TALENT_MEDIA.listDays, 0.2);

/** 需求加成：加成部分乘熱度；上架是首發的一半 */
export const mediaBoost = (kind: MediaKind, heat: number, listing: boolean): number => Math.round((1 + (MEDIA_KINDS[kind].boost - 1) * heat * (listing ? 0.5 : 1)) * 1000) / 1000;

/** 首發當天的銷售分成（shops＝首發商場的對應店數） */
export function debutRoyalty(w: { pay: number; pop: number }, kind: MediaKind, shops: number, i: number): number {
  return Math.round((w.pay * TALENT_MEDIA.debutShare * popFactor(w.pop) * Math.min(1, shops / 3) * debutHeat(kind, i)) / MEDIA_KINDS[kind].debutDays);
}

/** 上架期某一天的銷售分成（n＝所有上架商場的對應店總數） */
export function listRoyalty(w: { pay: number; pop: number }, n: number, i: number): number {
  if (n <= 0) return 0;
  return Math.round((w.pay * TALENT_MEDIA.listShare * popFactor(w.pop) * (n / (n + TALENT_MEDIA.half)) * listHeat(i)) / TALENT_MEDIA.listDays);
}

/** open＝等商場回覆；live＝首發中；listing＝上架期 */
export type MediaStatus = "open" | "live" | "listing" | "done" | "declined" | "expired";

export interface MediaDealView {
  id: number;
  status: MediaStatus;
  vkey: string;
  /** 看的人是不是被申請的那座商場 */
  side: "mall" | "agency";
  /** 事業是不是看的人的 */
  mine: boolean;
  mallId: number;
  mallName: string;
  ownerName: string;
  groupName?: string;
  artist: string;
  pop: number;
  kind: MediaKind;
  shops: number;
  boost: number;
  fee: number;
  day: number;
  days: number;
  earned: number;
  expiresAt: number;
  /** 上架期：上架中的商場數、已經過幾天 */
  listedMalls: number;
  listDay: number;
}

export interface MediaShelfItem {
  id: number;
  artist: string;
  kind: MediaKind;
  ownerName: string;
  daysLeft: number;
  boost: number;
  /** 看的人的商場裡對應的店數 */
  shops: number;
  listed: boolean;
  /** 上架過（下架後不能再上） */
  used: boolean;
}

export interface MediaView {
  enabled: boolean;
  works: (TalentWork & { vkey: string; kinds: MediaKind[]; fee: number })[];
  deals: MediaDealView[];
  targets: { mallId: number; name: string; shops: Record<string, number> }[];
  shelf: MediaShelfItem[];
}

/** 簽售會的做法（沒回應＝照常舉辦） */
export type SigningStyle = "normal" | "big" | "ticket";
export const SIGNING_BOOST: Record<SigningStyle, number> = { normal: 1, big: 1.5, ticket: 0.5 };
/** 排隊客訴的機率（整理券不會有） */
export const SIGNING_COMPLAINT = 0.3;

export const SIGNING_EVENT: EventDef = {
  id: "media_signing",
  category: "festival",
  title: "簽售會／發售紀念活動",
  text: "首發的藝人要到場了。要怎麼辦這場活動？大型宣傳與照常舉辦都會從附近的商場拉走一些客人。",
  weight: 0,
  cooldownTicks: 0,
  effects: [],
  choice: {
    deadlineTicks: TICKS_PER_DAY / 4,
    defaultOption: "normal",
    options: [
      { id: "normal", label: "照常舉辦（附近對手來客 −3%）", effects: [] },
      { id: "big", label: `大型宣傳（花 ¥${TALENT_MEDIA.eventCost.toLocaleString("en-US")}，加成更高、對手 −6%）`, effects: [{ t: "funds", amount: -TALENT_MEDIA.eventCost }, { t: "traffic", persona: "all", mult: 1.04, ticks: TICKS_PER_DAY }] },
      { id: "ticket", label: "限量整理券（加成減半、不影響對手、沒有客訴）", effects: [] },
    ],
  },
};
// 只由系統發出的事件（不進 EVENTS，不會被隨機抽到）
EVENT_BY_ID[SIGNING_EVENT.id] = SIGNING_EVENT;
