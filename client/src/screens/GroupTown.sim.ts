// 集團首頁街景的純模型：後排是總部大樓與持股過半的商場，前排是各事業；超過畫得下的數量只記「還有幾個」。
export const W = 360;
export const H = 170;
export const BACK_Y = 86;
export const FRONT_Y = 156;
export const TOWER = { x: 158, w: 44, h: 70 };
export const MAX_MALLS = 4;
export const MAX_VENTURES = 8;
const MALL_X = [96, 212, 34, 274];
const MALL_W = 52;
const SLOT_W = W / MAX_VENTURES;

export interface TownInput {
  day: number;
  minute: number;
  weather: string;
  needPref: boolean;
  treasury: number;
  malls: { id: number; level: number; shops: number }[];
  ventures: { key: string; icon: string; net: number; event: boolean }[];
  /** 檯面下：醜聞（記者圍總部）、政界人脈（黑頭車／競選看板）、法務本部 */
  scandal?: boolean;
  politics?: number;
  legal?: number;
}

export interface TownSlot {
  id: string;
  /** 建築左緣、寬、高、地面 */
  x: number;
  w: number;
  h: number;
  y: number;
  label: string;
  /** 金流方向：in＝往總部（賺錢）、out＝總部往外貼（虧錢）、none＝沒有 */
  flow: "in" | "out" | "none";
  event: boolean;
}

export function layoutTown(inp: TownInput): { malls: TownSlot[]; ventures: TownSlot[]; moreMalls: number; moreVentures: number } {
  const malls = inp.malls.slice(0, MAX_MALLS).map((m, i): TownSlot => ({
    id: `m${m.id}`,
    x: MALL_X[i]!,
    w: MALL_W,
    h: 20 + Math.min(5, Math.max(1, m.level)) * 7,
    y: BACK_Y,
    label: `🏬 Lv.${m.level}`,
    flow: "in",
    event: false,
  }));
  const shown = inp.ventures.slice(0, MAX_VENTURES);
  const left = (W - shown.length * SLOT_W) / 2;
  const ventures = shown.map((v, i): TownSlot => ({
    id: v.key,
    x: Math.round(left + i * SLOT_W + 4),
    w: SLOT_W - 8,
    h: 22 + ((i * 7) % 15),
    y: FRONT_Y,
    label: v.icon,
    flow: v.net > 0 ? "in" : v.net < 0 ? "out" : "none",
    event: v.event,
  }));
  return { malls, ventures, moreMalls: inp.malls.length - malls.length, moreVentures: inp.ventures.length - ventures.length };
}

/** 一枚硬幣在 t（0–1）時的位置：建築門口 → 馬路 → 總部大門；out 反向走 */
export function coinAt(slot: TownSlot, t: number): { x: number; y: number } {
  const u = slot.flow === "out" ? 1 - t : t;
  const road = slot.y === FRONT_Y ? 106 : 92;
  const from = { x: slot.x + slot.w / 2, y: slot.y - 3 };
  const to = { x: TOWER.x + TOWER.w / 2, y: BACK_Y - 3 };
  const pts = [from, { x: from.x, y: road }, { x: to.x, y: road }, to];
  const lens = pts.slice(1).map((p, i) => Math.abs(p.x - pts[i]!.x) + Math.abs(p.y - pts[i]!.y));
  let d = Math.min(1, Math.max(0, u)) * lens.reduce((a, b) => a + b, 0);
  for (let i = 0; i < lens.length; i++) {
    if (d <= lens[i]! || i === lens.length - 1) {
      const k = lens[i] ? d / lens[i]! : 1;
      return { x: pts[i]!.x + (pts[i + 1]!.x - pts[i]!.x) * k, y: pts[i]!.y + (pts[i + 1]!.y - pts[i]!.y) * k };
    }
    d -= lens[i]!;
  }
  return to;
}

/** 總部金庫的亮窗層數（0–8）：集團庫每多一個位數多亮一層 */
export function treasuryFloors(treasury: number): number {
  return treasury <= 0 ? 0 : Math.max(1, Math.min(8, Math.floor(Math.log10(treasury)) - 3));
}
