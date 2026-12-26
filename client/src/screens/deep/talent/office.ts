// 藝人事務所主畫面的純邏輯（可測，不碰 Pixi／DOM）：房間怎麼排、藝人站哪裡、現在最該做什麼。
import { JOB_BY_ID, artistsOf, canLesson, jobBlocker, jobsOf, rosterMax, talentOf, type GState, type TalentArtist } from "@coidle/shared";
import { talentById } from "../../../../../shared/src/game/talent/pool";
import { poseOf, type Pose } from "../TalentStage.sim";

export type RoomId = "stage" | "studio" | "practice" | "lounge" | "desk" | "office";

export const ROOM_W = 128;
export const ROOM_H = 96;
export const ROOF = 28;
export const GROUND = 14;

export const ROOM_NAME: Record<RoomId, string> = { stage: "舞台", studio: "錄音室", practice: "練習室", lounge: "休息室", desk: "櫃台", office: "社長室" };

export interface Room {
  id: RoomId;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Plan {
  W: number;
  H: number;
  rooms: Room[];
}

/** 直向畫面 2 欄 3 層、橫向 3 欄 2 層；兩種都是同樣六個房間 */
export function planOf(portrait: boolean): Plan {
  const order: RoomId[] = ["stage", "studio", "practice", "lounge", "desk", "office"];
  const cols = portrait ? 2 : 3;
  // 直向手機比較瘦長：房間拉高，整棟樓才填得滿
  const h = portrait ? ROOM_H + 30 : ROOM_H;
  const rows = 6 / cols;
  return {
    W: cols * ROOM_W + 8,
    H: ROOF + rows * h + GROUND,
    rooms: order.map((id, i) => ({ id, x: 4 + (i % cols) * ROOM_W, y: ROOF + Math.floor(i / cols) * h, w: ROOM_W, h })),
  };
}

export const roomOfPose = (p: Pose): RoomId => (p === "record" ? "studio" : p === "live" ? "stage" : p === "lesson" ? "practice" : "lounge");

export interface Actor {
  id: string;
  name: string;
  room: RoomId;
  pose: Pose;
  /** 腳底中心（場景座標） */
  x: number;
  y: number;
  stamina: number;
  /** 頭上的提示：挖角、合約快到期、累了、閒著 */
  mark: "poach" | "contract" | "tired" | "hurt" | "idle" | null;
}

export function markOf(v: GState, a: TalentArtist, day: number): Actor["mark"] {
  if ((a.hurt ?? 0) > day) return "hurt";
  if (a.poach) return "poach";
  if (a.end - day <= 30) return "contract";
  if (a.stamina < 40) return "tired";
  if (!a.job && !a.lesson && a.plan !== "rest" && !talentOf(v).auto) return "idle";
  return null;
}

export function actorsOf(v: GState, plan: Plan, day: number): Actor[] {
  const count = new Map<RoomId, number>();
  const total = new Map<RoomId, number>();
  for (const a of artistsOf(v)) {
    const room = roomOfPose(poseOf(a, day).pose);
    total.set(room, (total.get(room) ?? 0) + 1);
  }
  return artistsOf(v)
    .slice(0, 16)
    .map((a) => {
      const { pose } = poseOf(a, day);
      const room = roomOfPose(pose);
      const i = count.get(room) ?? 0;
      count.set(room, i + 1);
      const crowded = total.get(room)!;
      const r = plan.rooms.find((x) => x.id === room)!;
      const col = i % 6;
      const row = Math.floor(i / 6);
      return {
        id: a.id,
        name: talentById(a.id)?.name ?? a.id,
        room,
        pose,
        x: r.x + (crowded <= 4 ? 20 + col * 30 : 16 + col * 19 + (row % 2) * 9),
        y: r.y + r.h - 15 - row * 22,
        stamina: a.stamina,
        mark: markOf(v, a, day),
      };
    });
}

export interface NextStep {
  text: string;
  /** 按下去要打開什麼 */
  open: { room: RoomId } | { artist: string };
  urgent?: boolean;
}

/** 新手任務：依序五步 */
export function tutorialOf(v: GState): { label: string; done: boolean }[] {
  const t = talentOf(v);
  const artists = artistsOf(v);
  const worked = (v.last?.m.gigs ?? 0) > 0 || artists.some((a) => a.job || (a.done ?? 0) > 0);
  return [
    { label: "決定專攻", done: !!t.area },
    { label: "徵選", done: !!t.cands?.length || artists.length > 0 },
    { label: "簽下藝人", done: artists.length > 0 },
    { label: "送去上課", done: artists.some((a) => a.lesson) || worked },
    { label: "接第一個案子", done: worked },
  ];
}

/** 現在最該做的一件事（只回一件） */
export function nextStep(v: GState, day: number): NextStep {
  const t = talentOf(v);
  const artists = artistsOf(v);
  const name = (a: TalentArtist) => talentById(a.id)?.name ?? a.id;
  if (v.event) return { text: "有突發事件等你決定", open: { room: "office" }, urgent: true };
  if (!t.area) return { text: "先到櫃台決定事務所的專攻", open: { room: "desk" } };
  if (artists.length === 0 && !t.cands?.length && t.pending) return { text: "徵選報名中，過幾天到櫃台看候選人", open: { room: "desk" } };
  if (artists.length === 0) return t.cands?.length ? { text: "從候選名單簽下第一位藝人", open: { room: "desk" } } : { text: "到櫃台辦一場徵選，找第一位藝人", open: { room: "desk" } };
  const poach = artists.find((a) => a.poach);
  if (poach) return { text: `別家在挖 ${name(poach)}，要不要慰留？`, open: { artist: poach.id }, urgent: true };
  const ending = artists.find((a) => a.end - day <= 30);
  if (ending) return { text: `${name(ending)} 的合約剩 ${Math.max(0, ending.end - day)} 天，談續約`, open: { artist: ending.id }, urgent: true };
  const offer = (t.offers ?? []).find((o) => {
    const job = JOB_BY_ID[o.job];
    return !!job && artists.some((a) => !jobBlocker(v, a, job, day, "offer"));
  });
  if (offer) return { text: `${offer.client} 寄來邀約，派人去接`, open: { room: "desk" } };
  if (!tutorialOf(v)[3]!.done) {
    const pupil = artists.find((a) => !a.job && !canLesson(v, a, day));
    if (pupil) return { text: `送 ${name(pupil)} 去上第一堂課`, open: { artist: pupil.id } };
  }
  if (!t.auto) {
    const tired = artists.find((a) => !a.job && !a.lesson && a.stamina < 40 && a.plan !== "rest" && !((a.hurt ?? 0) > day));
    if (tired) return { text: `${name(tired)} 很累了，讓對方休養`, open: { artist: tired.id } };
    const idle = artists.find((a) => !a.job && !a.lesson && a.plan !== "rest" && jobsOf(a.area).some((j) => !j.group && !jobBlocker(v, a, j, day)));
    if (idle) return { text: `${name(idle)} 閒著，幫對方接個案子`, open: { artist: idle.id } };
  }
  if (artists.length < rosterMax(v)) return { text: "還有空位，可以再徵選一位藝人", open: { room: "desk" } };
  if (!t.auto) return { text: "人手滿了：開「自動排檔」可以省下手動排案子", open: { room: "office" } };
  return { text: "一切順利。到社長室看看收支", open: { room: "office" } };
}
