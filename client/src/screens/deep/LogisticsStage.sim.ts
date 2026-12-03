// 物流調度室場景的純模型（不依賴 Pixi／DOM，有測試）：車隊進出碼頭、裝卸、員工搬貨、叉車、環境生命。
// 輸入是從事業狀態整理出的快照（snapshotOf），動畫只是示意，帳目以伺服器為準。
import type { GState } from "@coidle/shared";
import { VEHICLES, WAREHOUSES } from "../../../../shared/src/game/deep/logisticsData";
import { fleetCount, whCount } from "../../../../shared/src/game/deep/logisticsSim";
import type { LogisticsExt } from "../../../../shared/src/game/deep/logisticsTypes";
import { makeRng } from "../../stage/crowd";
import { BAYS, BAY_W, DOCK_Y, PLATFORM_Y, ROAD_Y, STAGE_W, TRUCK_STYLE } from "./LogisticsStage.geo";

export type Weather = "clear" | "cloudy" | "rain" | "storm";

export interface StageInput {
  day: number;
  /** 遊戲分鐘 0–1439 */
  minute: number;
  month: number;
  weather: Weather;
  temp: number;
  fleet: { id: string; n: number }[];
  util: number;
  placed: number;
  demand: number;
  warehouses: { id: string; n: number; fill: number }[];
  fatigue: number;
  hasEvent: boolean;
  eventId?: string;
  /** 內部運量保留等級、應收帳款的筆數 */
  internal: number;
  /** 承包中的跨集團委託數 */
  deals?: number;
  ar: number;
}

export function snapshotOf(v: GState, st: LogisticsExt, env: { day: number; minute: number; month: number; weather: Weather; temp: number }): StageInput {
  const fleet = VEHICLES.map((d) => ({ id: d.id, n: fleetCount(v, st, d.id) })).filter((x) => x.n > 0);
  const t = st.today;
  const lastUtil = v.last?.m.palletUtil ?? 0.6;
  const warehouses = WAREHOUSES.map((d) => ({ id: d.id, n: whCount(v, st, d.id), fill: d.pallets > 0 ? lastUtil : 1 })).filter((x) => x.n > 0);
  const placed = t ? Object.values(t.routes).reduce((n, r) => n + r.p, 0) : 0;
  const demand = t ? Object.values(t.routes).reduce((n, r) => n + r.d, 0) : 0;
  return { ...env, fleet, util: t?.util ?? 0, placed, demand, warehouses, fatigue: st.crew.fatigue, hasEvent: !!st.ev, eventId: st.ev?.id, internal: st.internal ?? 0, ar: st.ar?.length ?? 0 };
}

export const MAX_SHOWN = 8;

/** 舞台上畫出的車：依種類輪流挑，最多 MAX_SHOWN 輛（其他視為在外面跑） */
export function shownFleet(fleet: { id: string; n: number }[], max = MAX_SHOWN): string[] {
  const left = fleet.map((f) => ({ ...f }));
  const out: string[] = [];
  while (out.length < max && left.some((f) => f.n > 0)) {
    for (const f of left) {
      if (f.n > 0 && out.length < max) {
        out.push(f.id);
        f.n--;
      }
    }
  }
  return out;
}

/** 這一刻想讓幾輛車在外面／碼頭忙：車數×利用率，夜間與暴風減量 */
export function activeTarget(shown: number, inp: Pick<StageInput, "util" | "minute" | "weather">): number {
  const h = inp.minute / 60;
  const work = h >= 5 && h < 23 ? 1 : 0.4;
  const wx = inp.weather === "storm" ? 0.5 : 1;
  return Math.min(shown, Math.round(shown * Math.min(1, inp.util) * work * wx));
}

export type TruckState = "parked" | "leaving" | "away" | "arriving" | "docking" | "loading" | "undocking" | "parking";

export interface Truck {
  id: number;
  kind: string;
  state: TruckState;
  x: number;
  y: number;
  /** 1＝面向右 */
  dir: 1 | -1;
  timer: number;
  bay: number;
  slot: number;
  /** 這趟是卸貨還是裝貨 */
  unload: boolean;
}

export interface Worker {
  id: number;
  x: number;
  y: number;
  dir: 1 | -1;
  frame: 0 | 1 | 2;
  variant: number;
  carrying: boolean;
  /** 正在幫哪個車位忙（-1＝閒晃） */
  bay: number;
  target: number;
  wait: number;
}

export interface Forklift {
  x: number;
  y: number;
  dir: 1 | -1;
  up: boolean;
  pallet: boolean;
  home: number;
  target: number;
  wait: number;
}

export interface Cloud { x: number; y: number; w: number; speed: number }
export interface Bird { x: number; y: number; vx: number; ph: number }
export interface Puff { x: number; y: number; life: number }

/** 停車位（車底中心），右前方的停車場 */
export const SLOTS = [
  { x: 376, y: 177 },
  { x: 340, y: 189 },
  { x: 330, y: 177 },
];

export const OFF_RIGHT = STAGE_W + 70;
const ROAD_SPEED = 52;

export class Depot {
  trucks: Truck[] = [];
  workers: Worker[] = [];
  forklifts: Forklift[] = [];
  clouds: Cloud[] = [];
  birds: Bird[] = [];
  puffs: Puff[] = [];
  cat = { x: 150, y: PLATFORM_Y + 6, dir: 1 as 1 | -1, wait: 3 };
  time = 0;
  private rnd = makeRng(4242);
  private shownKey = "";
  private dispatchIn = 1;
  private nextId = 1;

  constructor() {
    for (let i = 0; i < 4; i++) this.clouds.push({ x: this.rnd() * STAGE_W, y: 8 + this.rnd() * 40, w: 30 + this.rnd() * 30, speed: 2 + this.rnd() * 3 });
    for (let i = 0; i < 2; i++) this.birds.push({ x: this.rnd() * STAGE_W, y: 30 + this.rnd() * 30, vx: 10 + this.rnd() * 10, ph: this.rnd() * 6 });
  }

  /** 車隊組成變了就重建（保留已在跑的狀態不重要，重建即可） */
  private sync(inp: StageInput): void {
    const shown = shownFleet(inp.fleet);
    const key = shown.join(",");
    if (key === this.shownKey) return;
    this.shownKey = key;
    // 停車場放得下的先停著，其餘當作在外面跑（晚點才回來）
    this.trucks = shown.map((kind, i) => {
      const inLot = i < SLOTS.length;
      const s = SLOTS[i] ?? { x: OFF_RIGHT, y: ROAD_Y };
      return { id: this.nextId++, kind, state: (inLot ? "parked" : "away") as TruckState, x: inLot ? s.x : OFF_RIGHT, y: inLot ? s.y : ROAD_Y, dir: -1 as 1 | -1, timer: 2 + i * 3, bay: 0, slot: inLot ? i : -1, unload: i % 2 === 0 };
    });
    const hasWork = shown.length > 0;
    const nWorkers = hasWork ? Math.min(6, 2 + Math.ceil(shown.length / 2)) : 1;
    this.workers = Array.from({ length: nWorkers }, (_, i) => ({ id: i, x: BAYS[i % BAYS.length]!, y: PLATFORM_Y + 7, dir: 1, frame: 0, variant: 5 + i * 7, carrying: false, bay: -1, target: BAYS[i % BAYS.length]!, wait: this.rnd() * 3 }));
    this.forklifts = [];
    if (shown.some((k) => k === "reefer" || k === "t10" || k === "trailer" || k === "trucks")) this.forklifts.push({ x: BAYS[1]!, y: PLATFORM_Y + 7, dir: 1, up: false, pallet: false, home: BAYS[1]!, target: BAYS[1]!, wait: 1 });
    if (inp.warehouses.some((w) => w.id === "cold" || w.id === "wh_frozen")) this.forklifts.push({ x: 30, y: 168, dir: 1, up: false, pallet: true, home: 30, target: 62, wait: 1 });
  }

  private isRoadBlocked(t: Truck, dir: 1 | -1): boolean {
    for (const o of this.trucks) {
      if (o === t || (o.state !== "leaving" && o.state !== "arriving" && o.state !== "parking") || o.dir !== dir) continue;
      const ahead = (o.x - t.x) * dir;
      if (ahead > 0 && ahead < 56) return true;
    }
    return false;
  }

  private bayFree(b: number): boolean {
    return !this.trucks.some((t) => t.bay === b && (t.state === "docking" || t.state === "loading" || t.state === "undocking" || (t.state === "arriving")));
  }

  update(dt: number, inp: StageInput): void {
    dt = Math.min(dt, 0.1);
    this.time += dt;
    this.sync(inp);
    const wxSlow = inp.weather === "storm" ? 0.6 : inp.weather === "rain" ? 0.82 : inp.temp <= 2 ? 0.8 : 1;
    const speed = ROAD_SPEED * wxSlow;
    const target = activeTarget(this.trucks.length, inp);
    const active = this.trucks.filter((t) => t.state !== "parked" && t.state !== "parking").length;

    // 派車
    this.dispatchIn -= dt;
    if (this.dispatchIn <= 0) {
      this.dispatchIn = 1.2 + this.rnd() * 1.5;
      if (active < target) {
        const t = this.trucks.find((x) => x.state === "parked");
        if (t) {
          t.state = "leaving";
          t.dir = 1;
          t.slot = -1;
        }
      }
    }

    for (const t of this.trucks) {
      const st = TRUCK_STYLE[t.kind]!;
      switch (t.state) {
        case "leaving": {
          // 先下到道路，再往右開出畫面
          if (t.y < ROAD_Y - 0.5) t.y = Math.min(ROAD_Y, t.y + 30 * dt);
          else if (!this.isRoadBlocked(t, 1)) t.x += speed * dt;
          if (t.x > OFF_RIGHT) {
            t.state = "away";
            t.timer = 4 + this.rnd() * 8;
          }
          break;
        }
        case "away": {
          t.timer -= dt;
          if (t.timer <= 0) {
            const free = BAYS.findIndex((_, b) => this.bayFree(b));
            if (free >= 0 && active <= target + 1) {
              t.bay = free;
              t.state = "arriving";
              t.x = OFF_RIGHT;
              t.y = ROAD_Y;
              t.dir = -1;
              t.unload = this.rnd() < 0.5;
            } else t.timer = 1.5;
          }
          break;
        }
        case "arriving": {
          if (!this.isRoadBlocked(t, -1)) t.x -= speed * dt;
          const stopX = BAYS[t.bay]! + st.w * 0.12;
          if (t.x <= stopX) {
            t.x = stopX;
            t.state = "docking";
          }
          break;
        }
        case "docking": {
          t.y -= 22 * dt;
          if (t.y <= DOCK_Y) {
            t.y = DOCK_Y;
            t.state = "loading";
            t.timer = 6 + this.rnd() * 5;
          }
          break;
        }
        case "loading": {
          t.timer -= dt;
          if (t.timer <= 0) t.state = "undocking";
          break;
        }
        case "undocking": {
          t.y += 22 * dt;
          if (t.y >= ROAD_Y) {
            t.y = ROAD_Y;
            t.bay = 0;
            if (this.trucks.filter((o) => o.state !== "parked" && o.state !== "parking").length <= target) {
              t.state = "leaving";
              t.dir = 1;
            } else {
              const free = SLOTS.findIndex((_, k) => !this.trucks.some((o) => o !== t && o.slot === k));
              t.slot = free;
              t.state = free >= 0 ? "parking" : "leaving";
              t.dir = 1;
            }
          }
          break;
        }
        case "parking": {
          const s = SLOTS[t.slot] ?? SLOTS[0]!;
          if (t.x < s.x - 1) {
            t.dir = 1;
            if (!this.isRoadBlocked(t, 1)) t.x = Math.min(s.x, t.x + speed * dt);
          } else if (Math.abs(t.y - s.y) > 0.5) t.y += Math.sign(s.y - t.y) * 24 * dt;
          else {
            t.x = s.x;
            t.y = s.y;
            t.dir = -1;
            t.state = "parked";
          }
          break;
        }
        default:
          break;
      }
    }

    // 員工：裝卸中的碼頭才有人搬貨，其餘在月台上巡
    const loadingBays = this.trucks.filter((t) => t.state === "loading");
    const wspeed = 16 * (1 - Math.min(0.5, inp.fatigue / 160));
    this.workers.forEach((w, i) => {
      const tr = loadingBays[i % Math.max(1, loadingBays.length)];
      w.bay = tr ? tr.bay : -1;
      if (w.wait > 0) {
        w.wait -= dt;
        w.frame = 0;
        return;
      }
      if (tr) {
        const door = BAYS[tr.bay]!;
        const rear = tr.x + (tr.dir === -1 ? 1 : -1) * 0 + (tr.dir === -1 ? 6 : -6);
        // 在門與車尾之間來回；單趟到達就換手上有沒有貨
        const toRear = tr.unload ? !w.carrying : w.carrying;
        w.target = toRear ? Math.max(door - BAY_W / 2 + 4, Math.min(rear, door + BAY_W / 2 + 12)) : door;
      } else if (Math.abs(w.x - w.target) < 1) {
        w.target = 110 + this.rnd() * 190;
        w.wait = 1 + this.rnd() * 3;
        w.carrying = false;
      }
      const dx = w.target - w.x;
      if (Math.abs(dx) < 1.5) {
        if (tr) {
          w.carrying = !w.carrying;
          w.wait = 0.25;
        }
        w.frame = 0;
        return;
      }
      w.dir = dx > 0 ? 1 : -1;
      w.x += w.dir * wspeed * dt;
      w.y = tr ? DOCK_Y - 2 : PLATFORM_Y + 7;
      w.frame = (Math.floor(this.time * 5 + w.id) % 2 === 0 ? 1 : 2) as 1 | 2;
    });

    // 叉車
    for (const f of this.forklifts) {
      if (f.wait > 0) {
        f.wait -= dt;
        continue;
      }
      const dx = f.target - f.x;
      if (Math.abs(dx) < 1.5) {
        f.up = !f.up;
        f.pallet = !f.pallet;
        f.wait = 0.7 + this.rnd() * 1.2;
        f.target = f.target === f.home ? (f.home < 100 ? 62 : f.home + 26 + this.rnd() * 20) : f.home;
        continue;
      }
      f.dir = dx > 0 ? 1 : -1;
      f.x += f.dir * 22 * dt;
    }

    // 環境
    for (const c of this.clouds) {
      c.x += c.speed * dt * (inp.weather === "storm" ? 3 : 1);
      if (c.x > STAGE_W + 30) c.x = -c.w;
    }
    for (const b of this.birds) {
      b.x += b.vx * dt;
      b.ph += dt * 6;
      if (b.x > STAGE_W + 10) {
        b.x = -10;
        b.y = 24 + this.rnd() * 40;
      }
    }
    const cat = this.cat;
    if (cat.wait > 0) cat.wait -= dt;
    else {
      cat.x += cat.dir * 8 * dt;
      if (cat.x < 100 || cat.x > 300 || this.rnd() < 0.004) {
        cat.dir = (cat.dir === 1 ? -1 : 1) as 1 | -1;
        cat.wait = 2 + this.rnd() * 5;
        cat.x = Math.max(100, Math.min(300, cat.x));
      }
    }
    if (inp.warehouses.some((w) => w.id === "cold" || w.id === "wh_frozen") && this.rnd() < dt * 1.5) this.puffs.push({ x: 44 + this.rnd() * 20, y: 150, life: 1 });
    for (const p of this.puffs) {
      p.y -= 10 * dt;
      p.x += 3 * dt;
      p.life -= dt * 0.7;
    }
    this.puffs = this.puffs.filter((p) => p.life > 0);
  }
}
