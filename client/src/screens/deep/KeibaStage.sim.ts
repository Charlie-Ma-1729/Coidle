// 競馬事業場景的純模型：資產數量 → 畫面上擺什麼、鏡頭框哪裡。不依賴 Pixi／DOM。
import { cam, type Cam } from "../../ui/camera";

export const W = 360;
export const H = 170;

export interface KeibaStageInput {
  course: number;
  stand: number;
  night: number;
  food: number;
  offtrack: number;
  stable: number;
  farm: number;
  raceDay: boolean;
  crowd: number;
  day: number;
  minute: number;
  weather: string;
  event: boolean;
}

export interface Layout {
  /** 看台區塊數（最多 5） */
  stands: number;
  /** 廄舍棟數（畫面最多 6） */
  barns: number;
  stalls: number;
  booths: number;
  mares: number;
  foals: number;
  /** 跑道上的馬：開催日是一整群，平日是晨操的幾匹 */
  runners: number;
  /** 看台上的人 */
  people: number;
}

export function layoutOf(i: KeibaStageInput): Layout {
  const stands = Math.min(5, Math.ceil(i.stand / 3));
  const mares = Math.min(7, Math.ceil(i.farm / 8));
  return {
    stands,
    barns: Math.min(6, Math.ceil(i.stable / 2)),
    stalls: Math.min(6, Math.ceil(i.food / 3)),
    booths: Math.min(3, Math.ceil(i.offtrack / 8)),
    mares,
    foals: Math.floor(mares / 2),
    runners: i.course <= 0 ? 0 : i.raceDay ? Math.max(6, Math.min(10, 6 + Math.floor(i.stable / 6))) : Math.min(3, 1 + Math.floor(i.stable / 6)),
    people: i.raceDay ? Math.min(90, Math.max(stands * 6, Math.round(i.crowd / 500))) : Math.min(4, stands),
  };
}

export const keibaCams = (i: KeibaStageInput): Cam[] => {
  const l = layoutOf(i);
  return [
    ...(l.stands > 0 ? [cam("stand", "看台", 0, 20, 170, 100)] : []),
    ...(i.course > 0 ? [cam("track", "跑道", 80, 66, 200, 70)] : []),
    ...(l.barns > 0 ? [cam("stable", "廄舍", 236, 30, 124, 74)] : []),
    ...(l.mares > 0 ? [cam("farm", "牧場", 232, 118, 128, 52)] : []),
  ];
};
