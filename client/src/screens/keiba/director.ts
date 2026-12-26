// 自動導播：依時間與比賽事件決定「現在是哪一段、用哪個鏡位、重播播到哪」。純函式＋一個記住上次切鏡的小狀態。
import { metersAt, standingsAt, type Timeline } from "@coidle/shared";
import { poseAt, type Track } from "./world";

export type Shot = "paddock" | "parade" | "gatewide" | "gate" | "side" | "close" | "wide" | "corner" | "front" | "finish" | "sky" | "winner";
export const MANUAL_SHOTS: { id: Shot; label: string }[] = [
  { id: "wide", label: "全景" },
  { id: "side", label: "側面跟拍" },
  { id: "front", label: "正面直線" },
  { id: "corner", label: "彎道" },
  { id: "gate", label: "閘門" },
  { id: "finish", label: "終點" },
  { id: "sky", label: "俯瞰" },
  { id: "paddock", label: "亮相圈" },
];

export type Phase = "soon" | "paddock" | "betting" | "parade" | "load" | "race" | "after" | "replay" | "replaysky" | "photo" | "official";
export const PHASE_LABEL: Record<Phase, string> = { soon: "開播前", paddock: "亮相圈", betting: "投票受付中", parade: "熱身", load: "投注截止", race: "レース", after: "衝線", replay: "REPLAY", replaysky: "REPLAY・俯瞰", photo: "寫真判定", official: "確定" };

export interface Program {
  phase: Phase;
  /** 畫面上要畫的比賽秒數（重播時和現在時間不同） */
  raceT: number;
}

const REPLAY_AT = 7;

/** 進閘時間表（距起跑秒數）。馬開始走的時間和字幕、號角共用，才不會字幕慢半拍。奇數號先進。 */
export const LOAD_FIRST = -50;
export const LOAD_STEP = 3.2;
/** 每匹馬走進閘門要幾秒 */
export const LOAD_WALK = 6;
export const loadedAt = (no: number, n: number): number => LOAD_FIRST + (no % 2 === 1 ? (no - 1) / 2 : Math.ceil(n / 2) + no / 2 - 1) * LOAD_STEP;
export function loadingCall(t: number, n: number): string {
  if (t < LOAD_FIRST - LOAD_WALK) return "投注截止。各馬在閘門後方繞圈等待。";
  if (t < loadedAt(2, n) - LOAD_WALK) return "號角響起！單號馬先進閘。";
  if (t < loadedAt(n - (n % 2), n)) return "接著雙號馬進閘。";
  return "各馬進閘完畢，即將起跑。";
}
/** t＝距發走的秒數（負＝發走前） */
export function programAt(t: number, tl: Timeline | null): Program {
  if (t < -660) return { phase: "soon", raceT: 0 };
  if (t < -480) return { phase: "paddock", raceT: 0 };
  if (t < -180) return { phase: "betting", raceT: 0 };
  if (t < -60) return { phase: "parade", raceT: 0 };
  if (t < 0) return { phase: "load", raceT: 0 };
  if (!tl) return { phase: "race", raceT: t };
  const win = tl.finish[tl.order[0]! - 1]!;
  const end = tl.duration;
  if (t <= end + 1) return { phase: "race", raceT: t };
  const a = t - end - 1;
  if (a < REPLAY_AT) return { phase: "after", raceT: t };
  // 重播只放衝線前後：側面慢動作 4.5 秒前開始，再俯瞰一次
  if (a < 19) return { phase: "replay", raceT: Math.max(0, win - 4.5 + (a - REPLAY_AT) * 0.5) };
  if (a < 31) return { phase: "replaysky", raceT: Math.max(0, win - 5 + (a - 19) * 0.6) };
  if (a < 60) return { phase: "photo", raceT: win };
  return { phase: "official", raceT: end };
}

export interface DirectorState {
  shot: Shot;
  since: number;
}

/** 這一刻「想要」的鏡位 */
export function wantedShot(p: Program, tl: Timeline | null, tr: Track): Shot {
  switch (p.phase) {
    case "soon":
    case "paddock":
    case "betting": return "paddock";
    case "parade": return "parade";
    case "load": return "gatewide";
    case "replay": return "close";
    case "replaysky": return "sky";
    case "photo": return "finish";
    case "official": return "winner";
    case "after": return "close";
    case "race": break;
  }
  if (!tl) return "gate";
  const t = p.raceT;
  const win = tl.finish[tl.order[0]! - 1]!;
  if (t < 2.5) return "gate";
  if (t >= win - 5 && t <= win + 2) return "finish";
  const order = standingsAt(tl, t);
  const lead = metersAt(tl, order[0]!, t);
  const rest = tl.distance - lead;
  if (rest <= 0) return "close";
  if (rest < 100) return "side";
  if (rest < 300) return "front";
  if (rest < tr.straight) return "side";
  const turning = poseAt(tr, -rest, 2).turning;
  if (turning) return Math.floor(t / 9) % 3 === 2 ? "close" : "corner";
  if (t < 14) return "side";
  return Math.floor(t / 11) % 2 === 0 ? "wide" : "side";
}

/** 一個鏡頭至少停 3 秒；終點鏡頭優先（衝線前不再切走） */
export function direct(prev: DirectorState, want: Shot, now: number, phaseChanged: boolean): DirectorState {
  if (want === prev.shot) return prev;
  if (!phaseChanged && want !== "finish" && (prev.shot === "finish" ? now - prev.since < 6 : now - prev.since < 3)) return prev;
  return { shot: want, since: now };
}
