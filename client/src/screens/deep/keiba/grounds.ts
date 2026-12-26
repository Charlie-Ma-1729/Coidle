// 賽馬場園區主畫面的版面（不碰 Pixi／DOM）：各區位置、畫面上可以直接點的人和馬。
import { ISSUES, dayOfTick, keibaOf, type GState, type KeibaIssue } from "@coidle/shared";

export type AreaId = "track" | "stand" | "stable" | "pasture" | "stalls" | "parking";
export interface Area {
  id: AreaId;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface GroundsPlan {
  W: number;
  H: number;
  areas: Area[];
}

const NAME: Record<AreaId, string> = { track: "跑道・轉播", stand: "看台", stable: "廄舍", pasture: "繁殖牧場", stalls: "攤位街", parking: "停車接駁" };
const a = (id: AreaId, x: number, y: number, w: number, h: number): Area => ({ id, name: NAME[id], x, y, w, h });

export function groundsPlan(portrait: boolean): GroundsPlan {
  return portrait
    ? { W: 260, H: 420, areas: [a("track", 4, 4, 252, 132), a("stand", 4, 140, 252, 56), a("stable", 4, 200, 124, 100), a("pasture", 132, 200, 124, 100), a("stalls", 4, 304, 252, 56), a("parking", 4, 364, 252, 52)] }
    : { W: 500, H: 264, areas: [a("track", 4, 4, 300, 144), a("stand", 4, 152, 300, 52), a("stalls", 4, 208, 300, 52), a("stable", 308, 4, 188, 96), a("pasture", 308, 104, 188, 96), a("parking", 308, 204, 188, 56)] };
}

export interface Spot {
  key: string;
  kind: "trainer" | "recruit" | "foal" | "issue";
  issue?: KeibaIssue;
  id: string;
  name: string;
  x: number;
  y: number;
  /** 需要處理（幼駒成長完成） */
  alert?: boolean;
}

/** 廄舍裡的練馬師與招募牌、牧場裡的幼駒 */
export function spotsOf(v: GState, plan: GroundsPlan, tick: number): Spot[] {
  const d = keibaOf(v);
  const today = dayOfTick(tick);
  const stable = plan.areas.find((x) => x.id === "stable")!;
  const pasture = plan.areas.find((x) => x.id === "pasture")!;
  const trainers = (d.hired ?? []).map((t, i): Spot => ({ key: `t${t.id}`, kind: "trainer", id: t.id, name: t.name, x: stable.x + 22 + i * 34, y: stable.y + stable.h - 12 }));
  const gate: Spot = { key: "recruit", kind: "recruit", id: "", name: "招募", x: stable.x + stable.w - 14, y: stable.y + stable.h - 12 };
  const foals = (d.foals ?? []).slice(0, 6).map((f, i): Spot => ({
    key: `f${f.id}`,
    kind: "foal",
    id: String(f.id),
    name: today >= f.ready ? "成長完成" : `${f.ready - today} 天`,
    x: pasture.x + 24 + (i % 3) * 38,
    y: pasture.y + 46 + Math.floor(i / 3) * 34,
    ...(today >= f.ready ? { alert: true } : {}),
  }));
  // 開賽日狀況冒在發生的那一區上
  const used = new Map<string, number>();
  const issues = (d.issues ?? []).map((q): Spot => {
    const def = ISSUES[q.kind];
    const a = plan.areas.find((x) => x.id === def.area)!;
    const k = used.get(def.area) ?? 0;
    used.set(def.area, k + 1);
    const x = q.kind === "queue" ? a.x + 2 + (q.slot! + 0.5) * ((a.w - 4) / 10) : a.x + a.w / 2 - 20 + k * 44;
    return { key: `i${q.id}`, kind: "issue", id: String(q.id), issue: q, name: `${def.icon} ${def.title}`, x, y: a.y + a.h / 2 + 8, alert: true };
  });
  return [...trainers, gate, ...foals, ...issues];
}
