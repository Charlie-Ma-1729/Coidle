// 廣告街景的人、車、鳥與雲的模擬（純邏輯，不依賴 Pixi／DOM，可確定性重現）。
// 只負責「看起來有人有車」，不影響伺服器帳目。座標是 AdsMap 的邏輯像素。
import { makeRng, type Rng } from "../../stage/crowd";
import { MAP_W } from "./AdsMap";
import type { SlotView } from "./AdsMap";

/** 腳底的 y（人）／車底的 y */
export const Y_WALK = 96; // 人行道
export const Y_BRIDGE = 79; // 商場與停車場之間的天橋
export const Y_MALL = 194; // 商場裡的走道
export const Y_ROAD_A = 105; // 遠車道（往右）
export const Y_ROAD_B = 111; // 近車道（往左）
export const Y_RAIL = 29; // 高架軌道（電車底）
export const SEAT_Y = 189; // 美食街座位

export type ActorKind = "ped" | "car" | "bus" | "train" | "bird" | "cloud" | "pigeon" | "sit" | "puff" | "confetti";
export type Lane = "walk" | "bridge" | "mall";

export interface Actor {
  id: number;
  kind: ActorKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** 外觀變體（人／車的色彩與造型） */
  v: number;
  lane?: Lane;
  /** 剩餘壽命（秒），沒有＝跑出畫面才消失 */
  ttl?: number;
  /** 看到螢幕時冒眼睛的剩餘秒數 */
  eye: number;
  /** 帶傘 */
  umbrella?: boolean;
  /** 動畫相位（走路步伐、拍翅） */
  ph: number;
  /** 電車：包裝成廣告的車廂數與廣告主色相（-1＝空白版位） */
  wrap?: { n: number; hue: number };
}

export interface WorldInput {
  /** 人流熱度 0–1 */
  heat: number;
  wet: boolean;
  storm: boolean;
  night: boolean;
  /** 事件：活動日人潮 */
  crowdEvent: boolean;
  /** 事件：有人（稽查員）要站到某個位置 */
  inspector?: { x: number; y: number } | null;
  /** 效能降級後的人數上限 */
  cap: number;
  /** 午餐／晚餐時段（美食街有人坐） */
  mealtime: boolean;
  /** 車廂看板（私鐵協同）：電車上的廣告車廂 */
  railcar?: { n: number; hue: number };
}

/** 電車通過的間隔（秒） */
const TRAIN_EVERY = 26;
/** 美食街的座位（桌子位置）；10 張 */
export const SEATS = Array.from({ length: 10 }, (_, i) => ({ x: 8 + i * 24 + 7, y: SEAT_Y }));

export class World {
  actors: Actor[] = [];
  private rng: Rng;
  private nextId = 1;
  private acc = { walk: 0, mall: 0, bridge: 0, car: 0, bird: 0, cloud: 0, puff: 0 };
  private trainClock = 12;
  private busClock = 9;
  private seated = new Set<number>();

  constructor(seed = 21) {
    this.rng = makeRng(seed);
  }

  private add(a: Omit<Actor, "id" | "eye" | "ph"> & { ph?: number }): Actor {
    const actor: Actor = { eye: 0, ph: this.rng() * 6, ...a, id: this.nextId++ };
    this.actors.push(actor);
    return actor;
  }

  /** 開場先暖機，讓畫面一開始就有人車 */
  warm(inp: WorldInput, seconds = 24): void {
    for (let i = 0; i < seconds * 4; i++) this.step(0.25, inp);
  }

  step(dt: number, inp: WorldInput): void {
    const r = this.rng;
    const heat = Math.min(1, inp.heat + (inp.crowdEvent ? 0.4 : 0));
    const rate = (base: number, k: number): number => base + k * heat;
    const accrue = (key: keyof typeof this.acc, perSec: number): number => {
      this.acc[key] += dt * perSec;
      const n = Math.floor(this.acc[key]);
      this.acc[key] -= n;
      return n;
    };
    const peds = this.actors.filter((a) => a.kind === "ped").length;
    const room = peds < inp.cap;
    // 人行道
    for (let n = accrue("walk", room ? rate(0.25, 1.9) : 0); n > 0; n--) {
      const dir = r() < 0.5 ? 1 : -1;
      this.add({ kind: "ped", lane: "walk", x: dir > 0 ? -8 : MAP_W + 8, y: Y_WALK + Math.floor(r() * 3) - 1, vx: dir * (inp.wet ? 18 : 11) * (0.8 + r() * 0.5), vy: 0, v: Math.floor(r() * 48), umbrella: inp.wet });
    }
    // 商場內走道
    for (let n = accrue("mall", room ? rate(0.15, 1.1) : 0); n > 0; n--) {
      const dir = r() < 0.5 ? 1 : -1;
      this.add({ kind: "ped", lane: "mall", x: dir > 0 ? -8 : MAP_W + 8, y: Y_MALL - Math.floor(r() * 4), vx: dir * 14 * (0.8 + r() * 0.5), vy: 0, v: Math.floor(r() * 48) });
    }
    // 天橋（短，只有幾個人）
    for (let n = accrue("bridge", room ? 0.1 + 0.5 * heat : 0); n > 0; n--) {
      const dir = r() < 0.5 ? 1 : -1;
      this.add({ kind: "ped", lane: "bridge", x: dir > 0 ? 212 : 238, y: Y_BRIDGE, vx: dir * 13, vy: 0, v: Math.floor(r() * 48), umbrella: inp.wet });
    }
    // 車（兩線道；雨天慢）
    for (let n = accrue("car", 0.12 + 0.35 * heat); n > 0; n--) {
      const right = r() < 0.5;
      this.add({ kind: "car", x: right ? -24 : MAP_W + 24, y: right ? Y_ROAD_A : Y_ROAD_B, vx: (right ? 1 : -1) * (inp.wet ? 34 : 50) * (0.8 + r() * 0.4), vy: 0, v: Math.floor(r() * 6) });
    }
    // 公車：固定間隔、很長、側面有廣告
    this.busClock -= dt;
    if (this.busClock <= 0) {
      this.busClock = 14 + r() * 10;
      const right = r() < 0.5;
      this.add({ kind: "bus", x: right ? -44 : MAP_W + 44, y: right ? Y_ROAD_A : Y_ROAD_B, vx: (right ? 1 : -1) * 32, vy: 0, v: Math.floor(r() * 360) });
    }
    // 電車（高架，整列）
    this.trainClock -= dt;
    if (this.trainClock <= 0) {
      this.trainClock = TRAIN_EVERY + r() * 10;
      const right = r() < 0.5;
      this.add({ kind: "train", x: right ? -90 : MAP_W + 90, y: Y_RAIL, vx: (right ? 1 : -1) * 70, vy: 0, v: Math.floor(r() * 3), wrap: inp.railcar && inp.railcar.n > 0 ? { ...inp.railcar } : undefined });
    }
    // 鳥、雲、鴿子
    for (let n = accrue("bird", inp.wet ? 0 : 0.06); n > 0; n--) this.add({ kind: "bird", x: r() < 0.5 ? -6 : MAP_W + 6, y: 6 + r() * 16, vx: (r() < 0.5 ? 1 : -1) * (14 + r() * 10), vy: (r() - 0.5) * 3, v: 0 });
    for (let n = accrue("cloud", 0.03); n > 0; n--) this.add({ kind: "cloud", x: -30, y: 2 + r() * 14, vx: 2 + r() * 3, vy: 0, v: Math.floor(r() * 3) });
    // 炊煙／蒸氣（老街的拉麵店、地下通風口）
    for (let n = accrue("puff", 1.4); n > 0; n--) this.add({ kind: "puff", x: 301 + r() * 3, y: 52, vx: 1 + r() * 2, vy: -(5 + r() * 4), v: 0, ttl: 2.2 });
    if (inp.crowdEvent) for (let n = 0; n < 2; n++) if (r() < dt * 14) this.add({ kind: "confetti", x: 60 + r() * 200, y: 30, vx: (r() - 0.5) * 10, vy: 18 + r() * 14, v: Math.floor(r() * 6), ttl: 4 });
    // 地面上偶爾有鴿子
    if (!inp.wet && !inp.night && this.actors.filter((a) => a.kind === "pigeon").length < 3 && r() < dt * 0.05) this.add({ kind: "pigeon", x: 30 + r() * 250, y: Y_WALK + 2, vx: 0, vy: 0, v: 0, ttl: 12 });

    // 美食街的座位：用餐時段坐滿，其他時段慢慢離開
    const want = Math.round(SEATS.length * (inp.mealtime ? 0.4 + 0.6 * heat : 0.1 * heat));
    for (let i = 0; i < SEATS.length; i++) {
      const occupied = this.seated.has(i);
      if (!occupied && this.seated.size < want && r() < dt * 0.6) {
        this.seated.add(i);
        this.add({ kind: "sit", x: SEATS[i]!.x, y: SEATS[i]!.y, vx: 0, vy: 0, v: Math.floor(r() * 48), ttl: 18 + r() * 24, lane: undefined, ph: i });
      }
    }

    // 移動
    for (const a of this.actors) {
      a.x += a.vx * dt;
      a.y += a.vy * dt;
      a.ph += dt * (a.kind === "ped" ? 9 : a.kind === "bird" ? 14 : 1);
      a.eye = Math.max(0, a.eye - dt);
      if (a.ttl !== undefined) a.ttl -= dt;
      // 行人遇到稽查員或事件，不特別處理；遇到前方有人就稍微放慢（避免疊成一團）
    }
    const gone = (a: Actor): boolean => (a.ttl !== undefined && a.ttl <= 0) || a.x < -110 || a.x > MAP_W + 110 || (a.kind === "puff" && a.y < 30) || (a.kind === "confetti" && a.y > 100) || (a.lane === "bridge" && (a.x < 208 || a.x > 242));
    for (const a of this.actors) if (a.kind === "sit" && gone(a)) this.seated.delete(Math.round(a.ph));
    this.actors = this.actors.filter((a) => !gone(a));
    if (this.actors.length > 260) this.actors.splice(0, this.actors.length - 260);
  }
}

/** 行人走過亮著的螢幕下方就抬頭看（視覺上冒個眼睛）；回傳被看到的次數 */
export function lookAtScreens(actors: Actor[], views: SlotView[]): number {
  let looks = 0;
  for (const w of actors) {
    if (w.kind !== "ped" || w.eye > 0 || w.lane === "bridge") continue;
    const outside = w.lane === "walk";
    for (const v of views) {
      if (v.content.kind !== "contract" || v.rect.y < 112 !== outside) continue;
      if (Math.abs(w.x - (v.rect.x + v.rect.w / 2)) < 2) {
        w.eye = 1.1;
        looks++;
        break;
      }
    }
  }
  return looks;
}
