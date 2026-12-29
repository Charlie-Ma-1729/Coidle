// 藝人經紀動態場景的純邏輯（可測）：把事業狀態轉成場景輸入——每位藝人在哪個區（練習室／舞台／錄音室／休息室）、人潮大小。
// 場景本體（Pixi）在 TalentStage.ts；這裡不碰 Pixi。
import { runsOf, stageOf, JOB_BY_ID, artistsOf, fansOf, roomsOf, studiosOf, talentOf, troupesOf, tStrHash, type GState, type Specialty, type TalentArtist } from "@coidle/shared";

export const W = 360;
export const H = 170;
/** 有進駐商場時多出來的街景高度 */
export const STREET_H = 52;
/** 有發行中的作品時多出來的海報牆高度 */
export const POSTER_H = 70;
export const sceneHeight = (entry: boolean[] | undefined, posters = 0): number => H + (entry?.length ? STREET_H : 0) + (posters ? POSTER_H : 0);
/** 場景最多畫 24 位（遊戲上限） */
export const MAX_ARTISTS = 24;

export type Zone = "practice" | "stage" | "studio" | "lounge";
export type Pose = "lesson" | "live" | "record" | "rest" | "idle" | "hurt";

export interface ArtistView {
  id: string;
  area: Specialty;
  zone: Zone;
  pose: Pose;
  /** 0–1 */
  stamina: number;
  morale: number;
  pop: number;
  /** 同一區內的第幾位（排位置用） */
  slot: number;
  /** 衣服顏色序號 */
  tint: number;
  /** 收到他社的挖角邀約（頭上飄信封） */
  poach: boolean;
  /** 所屬團體的序號（-1＝個人）：同團穿同色服裝、團體案子時整隊同步跳 */
  troupe: number;
  /** 正在做外部邀約（電視台攝影機來拍） */
  ext: boolean;
  /** 特別安排：場地演出（聚光燈）、拍電影（場記板） */
  special?: "venue" | "film";
  /** 研修生／預かり：掛初心者マーク */
  rookie?: boolean;
}
export interface TroupeView {
  area: "idol" | "band";
  chem: number;
  /** 周邊授權中（場景裡的周邊攤與夾娃娃機亮燈） */
  merch: boolean;
  /** 團體案子進行中的成員數 */
  working: number;
  size: number;
}

export interface StageInput {
  /** 首發中／上架期的作品（海報牆） */
  posters?: { icon: string; live: boolean; malls: number }[];
  day: number;
  minute: number;
  area: Specialty | null;
  artists: ArtistView[];
  fans: number;
  rooms: number;
  studios: number;
  /** 有待處理的事件 */
  event: boolean;
  troupes: TroupeView[];
  /** 邀約箱裡待回覆的外部邀約數（場景右上角的信件） */
  offers: number;
  /** 自製電影：拍攝中（場記板）、上映中（海報） */
  film?: "shooting" | "showing";
  /** 自有品牌營運中的商場活動場地（true＝沒虧損）；有的話場景下方多一條街景 */
  entry?: boolean[];
}

export function poseOf(a: TalentArtist, day: number): { zone: Zone; pose: Pose } {
  if ((a.hurt ?? 0) > day) return { zone: "lounge", pose: "hurt" };
  const runs = runsOf(a);
  if (a.lesson) return { zone: "practice", pose: "lesson" };
  if (runs.length) {
    // 同時有好幾件時，依日子輪流出現在錄音室／舞台
    const r = runs[day % runs.length]!;
    const j = JOB_BY_ID[r.id];
    const onStage = a.area === "voice" ? ["event", "songlive", "reading", "ownevent", "xvenue"].includes(r.id) : !j?.studio;
    return onStage ? { zone: "stage", pose: "live" } : { zone: "studio", pose: "record" };
  }
  if (stageOf(a) === "trainee" && a.plan !== "rest") return { zone: "practice", pose: "lesson" };
  if (a.plan === "rest") return { zone: "lounge", pose: "rest" };
  return { zone: "lounge", pose: "idle" };
}

export function snapshotOf(v: GState, ctx: { day: number; minute: number }, eventPending: boolean): StageInput {
  const count: Record<Zone, number> = { practice: 0, stage: 0, studio: 0, lounge: 0 };
  const troupeList = troupesOf(v);
  const troupeIdx = (id: string): number => troupeList.findIndex((g) => g.members.includes(id));
  // 同團的人排在一起（先放進同一區時相鄰）
  const ordered = [...artistsOf(v)].sort((a, b) => (troupeIdx(a.id) < 0 ? 99 : troupeIdx(a.id)) - (troupeIdx(b.id) < 0 ? 99 : troupeIdx(b.id)));
  const artists = ordered
    .slice(0, MAX_ARTISTS)
    .map((a): ArtistView => {
      const p = poseOf(a, ctx.day);
      return { id: a.id, area: a.area, ...p, stamina: a.stamina / 100, morale: a.morale / 100, pop: a.pop, slot: count[p.zone]++, tint: tStrHash(a.id) % 6, poach: false, troupe: troupeIdx(a.id), ext: runsOf(a).some((r) => JOB_BY_ID[r.id]?.ext), special: runsOf(a).map((r) => JOB_BY_ID[r.id]?.special).find(Boolean), rookie: stageOf(a) === "trainee" || stageOf(a) === "junior" };
    });
  return { day: ctx.day, minute: ctx.minute, entry: ((v as { entry?: { stores?: { net?: number }[] } }).entry?.stores ?? []).map((x) => (x.net ?? 0) >= 0), area: talentOf(v).area ?? null, artists, fans: artistsOf(v).reduce((s, a) => s + fansOf(a), 0), rooms: roomsOf(v), studios: studiosOf(v), event: eventPending,
    offers: (talentOf(v).offers ?? []).length,
    film: talentOf(v).film ? "shooting" : (talentOf(v).screening?.until ?? -1) >= ctx.day ? "showing" : undefined,
    troupes: troupeList.map((g) => ({
      area: g.area,
      chem: g.chem,
      merch: !!g.merch && g.merch.until > ctx.day,
      size: g.members.length,
      working: artistsOf(v).filter((a) => g.members.includes(a.id) && runsOf(a).some((r) => JOB_BY_ID[r.id]?.group)).length,
    })),
  };
}

/** 人潮人數：粉絲數換算（每 1,500 粉絲一個點，最多 80）；舞台上沒人時只剩路人 */
export function crowdSize(fans: number, onStage: boolean): number {
  const n = Math.min(80, Math.round(fans / 1500));
  return onStage ? n : Math.round(n * 0.3);
}

/** 各區的站位（場景座標）：同一區的人依 slot 排成兩列 */
export function spotOf(zone: Zone, slot: number): { x: number; y: number } {
  const col = slot % 6;
  const row = Math.floor(slot / 6);
  switch (zone) {
    case "practice":
      return { x: 20 + (slot % 8) * 13, y: 78 + Math.floor(slot / 8) * 16 };
    case "stage":
      return { x: 140 + col * 17, y: 68 + row * 6 };
    case "studio":
      return { x: 268 + (col % 3) * 26, y: 84 + Math.floor(slot / 6) * 9 };
    default:
      return { x: 20 + (slot % 8) * 14, y: 138 + Math.floor(slot / 8) * 12 };
  }
}

/** 窗外亮度 0–1（早 6 點亮、傍晚 18 點暗） */
export const daylight = (minute: number): number => {
  const h = (minute / 60) % 24;
  if (h < 5 || h >= 19.5) return 0.05;
  if (h < 7) return 0.05 + ((h - 5) / 2) * 0.95;
  if (h < 17) return 1;
  return 1 - ((h - 17) / 2.5) * 0.95;
};
