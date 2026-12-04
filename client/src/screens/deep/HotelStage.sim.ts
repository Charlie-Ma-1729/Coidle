// 飯店動態場景的純邏輯（不依賴 Pixi／DOM，可測試）：剖面圖版面、房態、住客與粒子的示意動畫。
// 動畫只是示意（和商場主畫面的人潮一樣），帳目以伺服器為準；房態與人數由 `hx`（v.deep.hotel）換算。
import { makeRng, type Rng } from "../../stage/crowd";
import { ROOM_IDS, type HotelDeep, type RoomId } from "../../../../shared/src/game/deep/hotelData";
import { BATHS } from "../../../../shared/src/game/deep/hotelSpa";

export const W = 360;
/** 建築左右各延伸的街景寬度（畫面比 360 寬時露出來，不留黑邊） */
export const EX = 300;
/** 上下延伸（窗格是直的時露出來） */
export const EY = 260;
const SPAN = (W + 2 * EX) / W;
export const H = 226;
export const GROUND = 192;
export const FLOOR_H = 22;
export const B_X = 18;
export const B_W = 236;
export const LOBBY = { x0: B_X, x1: 118 };
export const KITCHEN = { x0: 118, x1: 170 };
export const BATHDOOR = { x0: 170, x1: B_X + B_W };
export const COUNTER_X = 70;
export const STAIR_X = 112;
export const POOL = { x: 266, y: 176, w: 80, h: 14 };

export type CellStatus = "vacant" | "occupied" | "reserved" | "leaving" | "closed";

export interface RoomCell {
  type: RoomId;
  /** 同房型的第幾間 */
  slot: number;
  x: number;
  y: number;
  w: number;
  h: number;
  floor: number;
}

export interface Layout {
  floors: number;
  cols: number;
  cells: RoomCell[];
  roofY: number;
}

/** 剖面圖版面：房型依序由下往上、由左往右排（同房型相鄰，好分辨） */
export function layoutRooms(rooms: Partial<Record<RoomId, number>>): Layout {
  const list: { type: RoomId; slot: number }[] = [];
  for (const r of ROOM_IDS) for (let i = 0; i < (rooms[r] ?? 0); i++) list.push({ type: r, slot: i });
  const total = list.length;
  const floors = Math.max(1, Math.min(5, Math.ceil(total / 8)));
  const cols = Math.max(1, Math.ceil(total / floors));
  const cw = (B_W - 8) / cols;
  const cells: RoomCell[] = list.map((c, i) => {
    const floor = Math.floor(i / cols);
    const col = i % cols;
    return { ...c, floor, x: B_X + 4 + col * cw, y: GROUND - 36 - (floor + 1) * FLOOR_H + 3, w: Math.max(5, cw - 2), h: FLOOR_H - 6 };
  });
  return { floors, cols, cells, roofY: GROUND - 36 - floors * FLOOR_H - 8 };
}

export interface StageInput {
  day: number;
  /** 遊戲分鐘 0–1439 */
  minute: number;
  rooms: Partial<Record<RoomId, number>>;
  /** 各房型：今晚住客數、其中連住（昨晚就在）的數、昨晚住客數 */
  tonight: Partial<Record<RoomId, number>>;
  stayover: Partial<Record<RoomId, number>>;
  lastNight: Partial<Record<RoomId, number>>;
  prices: Partial<Record<RoomId, number>>;
  arrivals: number;
  walked: number;
  meals: boolean;
  springs: number;
  baths: { main: number; open: number; priv: number; sauna: number; foot: number };
  steam: number;
  spaScore: number;
  water: number;
  shut: boolean;
  closeBath: boolean;
  event: string | null;
  cond: number;
  rating: number;
  month: number;
  weather: "clear" | "cloudy" | "rain" | "storm";
  temp: number;
  /** 旅客套票：同縣私鐵車站數（有開套票才有；場景遠景會有電車經過） */
  pkgStations?: number;
  /** 同縣同集團的不動產完工大樓數（遠景辦公大樓） */
  estateTowers?: number;
  /** 已建置的旅館科技（屋頂太陽熱板、門口自助機等） */
  tech?: string[];
  /** 生效中的集團連動數（門口的旗子）、未回覆差評數（櫃台上方的對話框） */
  links?: number;
  bad?: number;
  /** 承包中的跨集團委託數 */
  deals?: number;
  /** 自有品牌營運中的商場設施（true＝沒虧損） */
  entry?: boolean[];
}

/** 由飯店狀態換算場景輸入 */
export function buildInput(h: HotelDeep, day: number, minute: number, wx: { kind: StageInput["weather"]; temp: number }, month: number, price: (r: RoomId) => number): StageInput {
  const tonight: Partial<Record<RoomId, number>> = {};
  const stayover: Partial<Record<RoomId, number>> = {};
  const last: Partial<Record<RoomId, number>> = {};
  const arrive: Partial<Record<RoomId, number>> = {};
  for (const e of h.pipe) {
    if (e.a <= day && day < e.a + e.n) {
      tonight[e.r] = (tonight[e.r] ?? 0) + e.k;
      if (e.a === day) arrive[e.r] = (arrive[e.r] ?? 0) + e.k;
    }
  }
  // 每日結算後，今晚最後一夜的預約已從管線清掉：用結算的住房數補差（依空間比例分給各房型）
  if (h.today && h.today.day === day) {
    const known = Object.values(tonight).reduce((a, b) => a + (b ?? 0), 0);
    let extra = h.today.sold - known;
    const total = ROOM_IDS.reduce((a, r) => a + (h.rooms[r] ?? 0), 0) || 1;
    for (const r of ROOM_IDS) {
      const room = h.rooms[r] ?? 0;
      if (!room || extra <= 0) continue;
      const add = Math.min(extra, Math.max(0, room - (tonight[r] ?? 0)), Math.ceil(((h.today.sold - known) * room) / total));
      tonight[r] = (tonight[r] ?? 0) + add;
      extra -= add;
    }
  }
  // 連住與昨晚：連住＝今晚住客扣掉今天抵達；昨晚＝連住＋今天退房的（假設退房數約等於抵達數）
  for (const r of ROOM_IDS) {
    const st = Math.max(0, (tonight[r] ?? 0) - (arrive[r] ?? 0));
    stayover[r] = st;
    last[r] = Math.min(h.rooms[r] ?? 0, st + (arrive[r] ?? 0));
  }
  const prices: Partial<Record<RoomId, number>> = {};
  for (const r of ROOM_IDS) if ((h.rooms[r] ?? 0) > 0) prices[r] = price(r);
  const b = h.baths ?? {};
  return {
    day,
    minute,
    rooms: h.rooms,
    tonight,
    stayover,
    lastNight: last,
    prices,
    arrivals: h.today?.arrivals ?? 3,
    walked: h.today?.walked ?? 0,
    meals: Object.values(h.plans).some((m) => m && m !== "none"),
    springs: h.springs?.length ?? 0,
    baths: { main: b.main_bath ?? 0, open: b.open_bath ?? 0, priv: b.private_bath ?? 0, sauna: b.sauna ?? 0, foot: b.foot_bath ?? 0 },
    steam: Math.min(1, ((h.spaScore ?? 30) - 20) / 70),
    spaScore: h.spaScore ?? 30,
    water: h.water ?? 90,
    shut: (h.shut ?? 0) > day,
    closeBath: (h.closeBath ?? 0) > day,
    event: h.ev?.id ?? null,
    cond: h.cond,
    rating: h.rep.rating,
    month,
    weather: wx.kind,
    temp: wx.temp,
  };
}

const hash = (a: number, b: number): number => {
  let x = (a ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (b >>> 0), 0x85ebca6b) >>> 0;
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
};
const unit = (a: number, b: number): number => hash(a, b) / 4294967296;
/** 這間房今天幾點亮燈（入住）與幾點熄燈（退房） */
export const onMinute = (day: number, c: RoomCell): number => 15 * 60 + Math.floor(unit(day * 131 + c.floor, c.slot * 17 + c.x) * 240);
export const offMinute = (day: number, c: RoomCell): number => 8 * 60 + Math.floor(unit(day * 97 + c.floor, c.slot * 29 + c.x) * 150);

/** 房態：客房在這個時刻的狀態 */
export function roomStatus(c: RoomCell, inp: StageInput): CellStatus {
  if (inp.shut) return "closed";
  const tonight = (inp.tonight[c.type] ?? 0) > c.slot;
  const stay = (inp.stayover[c.type] ?? 0) > c.slot;
  const last = (inp.lastNight[c.type] ?? 0) > c.slot;
  const m = inp.minute;
  if (m < 10 * 60 + 30) {
    // 早上：昨晚住的人退房（連住的不動）
    if (last && !stay) return m < offMinute(inp.day, c) ? "occupied" : "leaving";
    if (stay) return "occupied";
    return "vacant";
  }
  if (tonight) {
    if (stay) return "occupied";
    return m >= onMinute(inp.day, c) ? "occupied" : "reserved";
  }
  return "vacant";
}

// ───────── 住客與粒子 ─────────
export type AgentRole = "arrive" | "leave" | "bather" | "tray" | "walked";
export interface Agent {
  id: number;
  role: AgentRole;
  x: number;
  y: number;
  color: number;
  face: 1 | -1;
  /** 路徑（邏輯像素） */
  path: { x: number; y: number }[];
  wait: number;
  /** 進房間後消失：目標房的座標 */
  gone?: boolean;
  luggage: boolean;
  shake: number;
}
export interface Particle {
  kind: "steam" | "smoke" | "rain" | "snow" | "leaf" | "petal" | "cloud";
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  color: number;
}

const SHIRTS = [0xd9534f, 0x4f8fe3, 0x52b788, 0xf0a030, 0xe05fa2, 0x8a5ff0, 0x3a8fb0, 0xe8e8ee];

export class HotelCrowd {
  agents: Agent[] = [];
  parts: Particle[] = [];
  private nextId = 1;
  private spawnT = { arrive: 3, leave: 5, bather: 4, tray: 6 };
  private rng: Rng;
  constructor(seed = 0x0ca7) {
    this.rng = makeRng(seed);
  }

  private add(a: Omit<Agent, "id" | "luggage" | "shake" | "wait"> & Partial<Pick<Agent, "luggage" | "shake" | "wait">>): void {
    if (this.agents.length >= 40) return;
    this.agents.push({ id: this.nextId++, luggage: false, shake: 0, wait: 0, ...a });
  }

  update(dt: number, inp: StageInput, layout: Layout): void {
    const r = this.rng;
    const hour = inp.minute / 60;
    const busy = inp.shut ? 0 : 1;
    // 入住（14–19 時）：人從左邊走進大廳排隊，辦手續，再走向樓梯
    this.spawnT.arrive -= dt;
    if (this.spawnT.arrive <= 0) {
      this.spawnT.arrive = 4 + r() * 8;
      const window = hour >= 14 && hour < 19.5;
      if (window && busy && inp.arrivals > 0) {
        this.add({ role: "arrive", x: 0, y: GROUND - 3, color: SHIRTS[Math.floor(r() * SHIRTS.length)]!, face: 1, luggage: true, path: [{ x: COUNTER_X - 6 + r() * 12, y: GROUND - 3 }, { x: STAIR_X, y: GROUND - 3 }] });
      }
    }
    // 退房（8–10:30）：從樓梯走出去，到左邊離開
    this.spawnT.leave -= dt;
    if (this.spawnT.leave <= 0) {
      this.spawnT.leave = 4 + r() * 8;
      if (hour >= 8 && hour < 10.5 && busy) {
        this.add({ role: "leave", x: STAIR_X, y: GROUND - 3, color: SHIRTS[Math.floor(r() * SHIRTS.length)]!, face: -1, luggage: true, path: [{ x: COUNTER_X, y: GROUND - 3 }, { x: -6, y: GROUND - 3 }] });
      }
      // 客滿被轉介他館的客人在櫃台搖頭
      if (hour >= 15 && hour < 19 && inp.walked > 0 && r() < 0.5) {
        this.add({ role: "walked", x: 0, y: GROUND - 3, color: 0x9aa3b8, face: 1, luggage: true, shake: 2.5, path: [{ x: COUNTER_X - 12, y: GROUND - 3 }, { x: -6, y: GROUND - 3 }] });
      }
    }
    // 泡湯（17–22 時，有浴場才有）：從浴場入口走到池邊
    this.spawnT.bather -= dt;
    if (this.spawnT.bather <= 0) {
      this.spawnT.bather = 3 + r() * 6;
      const bathing = hour >= 16.5 && hour < 22.5 && !inp.closeBath && !inp.shut;
      if (bathing && inp.baths.open > 0) {
        this.add({ role: "bather", x: BATHDOOR.x1 - 6, y: GROUND - 3, color: 0xf3f0e6, face: 1, path: [{ x: POOL.x - 4, y: GROUND - 3 }, { x: POOL.x + 6 + r() * (POOL.w - 14), y: POOL.y + 6 }], wait: 18 + r() * 40 });
      }
    }
    // 仲居端晚餐（17:30–20）：廚房→樓梯
    this.spawnT.tray -= dt;
    if (this.spawnT.tray <= 0) {
      this.spawnT.tray = 5 + r() * 8;
      if (inp.meals && hour >= 17.5 && hour < 20 && !inp.shut) {
        this.add({ role: "tray", x: KITCHEN.x0 + 8, y: GROUND - 3, color: 0xe07a5f, face: -1, path: [{ x: STAIR_X, y: GROUND - 3 }], wait: 3 });
      }
    }
    // 移動
    const speed = 22;
    for (const a of this.agents) {
      if (a.shake > 0) a.shake -= dt;
      const t = a.path[0];
      if (!t) {
        if (a.wait > 0) a.wait -= dt;
        else a.gone = true;
        continue;
      }
      const dx = t.x - a.x;
      const dy = t.y - a.y;
      const d = Math.hypot(dx, dy);
      const step = speed * dt;
      if (Math.abs(dx) > 0.1) a.face = dx > 0 ? 1 : -1;
      if (d <= step) {
        a.x = t.x;
        a.y = t.y;
        a.path.shift();
        // 櫃台前停一下辦手續
        if (a.role === "arrive" && a.path.length === 1) a.wait += 0;
      } else {
        a.x += (dx / d) * step;
        a.y += (dy / d) * step;
      }
    }
    this.agents = this.agents.filter((a) => !a.gone);
    this.particles(dt, inp, layout);
  }

  private particles(dt: number, inp: StageInput, layout: Layout): void {
    const r = this.rng;
    const P = this.parts;
    const push = (p: Particle): void => {
      if (P.length < 260) P.push(p);
    };
    // 溫泉蒸氣：露天池與大浴場排氣口
    if (inp.steam > 0 && !inp.closeBath) {
      if (inp.baths.open > 0 && r() < dt * (3 + 9 * inp.steam)) push({ kind: "steam", x: POOL.x + 4 + r() * (POOL.w - 8), y: POOL.y, vx: (r() - 0.5) * 3, vy: -(5 + r() * 5), life: 0, max: 2.6 + r() * 1.5, size: 3 + r() * 3, color: 0xf2f6ff });
      if (inp.baths.main > 0 && r() < dt * (2 + 4 * inp.steam)) push({ kind: "steam", x: BATHDOOR.x0 + 30 + r() * 30, y: GROUND - 38, vx: (r() - 0.5) * 2, vy: -(6 + r() * 4), life: 0, max: 2.2 + r(), size: 3 + r() * 2, color: 0xf2f6ff });
    }
    // 廚房煙囪（用餐時段）
    const h = inp.minute / 60;
    if (inp.meals && ((h >= 6.5 && h < 9) || (h >= 16.5 && h < 20.5)) && r() < dt * 3) push({ kind: "smoke", x: KITCHEN.x0 + 26, y: layout.roofY + 2, vx: 2 + r() * 2, vy: -(4 + r() * 3), life: 0, max: 3 + r() * 1.5, size: 2.5 + r() * 2, color: 0xc9cde0 });
    // 天氣與季節
    const winter = inp.month === 12 || inp.month <= 2;
    const snowing = winter && inp.temp <= 4 && inp.weather !== "storm" && (inp.weather === "rain" || inp.weather === "cloudy" || inp.temp <= 3);
    const wet = (inp.weather === "rain" || inp.weather === "storm") && !snowing;
    if (wet && r() < dt * SPAN * (inp.weather === "storm" ? 140 : 70)) push({ kind: "rain", x: -EX + r() * (W + 2 * EX + 40), y: -4, vx: inp.weather === "storm" ? -26 : -8, vy: 120 + r() * 50, life: 0, max: 2, size: 1, color: 0x9fb8e8 });
    if (snowing && r() < dt * SPAN * (inp.weather === "rain" ? 70 : 40)) push({ kind: "snow", x: -EX + r() * (W + 2 * EX), y: -2, vx: (r() - 0.5) * 8, vy: 10 + r() * 8, life: 0, max: 16, size: 1.5, color: 0xffffff });
    if (!wet && (inp.month === 10 || inp.month === 11) && r() < dt * 7 * SPAN) push({ kind: "leaf", x: -EX + r() * (W + 2 * EX), y: -2, vx: -4 + r() * 10, vy: 8 + r() * 8, life: 0, max: 22, size: 2, color: [0xd9622b, 0xe8a317, 0xb8321f][Math.floor(r() * 3)]! });
    if (!wet && (inp.month === 3 || inp.month === 4) && r() < dt * 7 * SPAN) push({ kind: "petal", x: -EX + r() * (W + 2 * EX), y: -2, vx: -3 + r() * 8, vy: 7 + r() * 6, life: 0, max: 24, size: 1.5, color: 0xffc9dc });
    if (inp.weather !== "clear" && r() < dt * 0.25) push({ kind: "cloud", x: -EX - 40, y: 8 + r() * 28, vx: 3 + r() * 3, vy: 0, life: 0, max: 240, size: 20 + r() * 16, color: wet ? 0x6b7390 : 0xdfe6f5 });
    for (const p of P) {
      p.life += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === "steam" || p.kind === "smoke") p.size += dt * 1.2;
      if (p.kind === "leaf" || p.kind === "petal") p.x += Math.sin(p.life * 3 + p.y) * 0.25;
    }
    this.parts = P.filter((p) => p.life < p.max && p.y < GROUND + 2 && p.x < W + 50);
  }
}

/** 一天的天色（0＝深夜 … 1＝白天），給背景漸層用 */
export function daylight(minute: number): number {
  const h = minute / 60;
  if (h < 5 || h >= 20) return 0;
  if (h < 7) return (h - 5) / 2;
  if (h < 17.5) return 1;
  return 1 - (h - 17.5) / 2.5;
}

export function cellAt(layout: Layout, x: number, y: number): RoomCell | null {
  return layout.cells.find((c) => x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) ?? null;
}

export const EVENT_COLOR: Record<string, number> = {
  food_poison: 0x8bc34a,
  onsen_break: 0xe05a47,
  legionella: 0xa468d8,
  inspection: 0x4f8fe3,
  label_exposed: 0xf0a030,
  chef_poach: 0xe05fa2,
  pipe_leak: 0x3a8fb0,
};

export const BATH_LABEL = (id: keyof typeof BATHS): string => BATHS[id].name;
