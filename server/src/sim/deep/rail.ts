// rail（私鐵與沿線）的深度模擬：施工佇列、班次與導流契約的動作。規則與每日營收在 shared/src/game/rail.ts（spec.day，純函式）。
// 錢一律走 wallet；工程款發包時一次付清（退場只退 50%）；颱風日工期順延一天。
import { ALL_VENTURE_BY_KIND, RAIL, SPECS, type GCtx, type GDay, type GState, type MallState } from "@coidle/shared";
import { addLog } from "../state";
import { pay, walletOf } from "../wallet";
import type { DeepSim } from "./index";

type Err = string | null;
type Asset = "tracks" | "stations" | "trains";
const ASSETS: Asset[] = ["tracks", "stations", "trains"];
const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;
const specAsset = (id: Asset) => SPECS.rail!.assets.find((a) => a.id === id)!;

const railOf = (v: GState) => {
  v.deep ??= {};
  return (v.deep.rail ??= {}) as NonNullable<GState["deep"]>["rail"] & { queue?: { id: string; asset: Asset; start: number; due: number }[]; service?: 1 | 2 | 3; contract?: 0 | 1 | 2 };
};

/** 現有＋施工中的數量 */
function planned(v: GState, a: Asset): number {
  const q = (railOf(v).queue ?? []).filter((x) => x.asset === a).length;
  return (v.assets[a] ?? 0) + q;
}

/** 發包施工：先檢查數量上限（等級、車站≤區間+1、編成≤區間×2）與同時施工上限，付款後排進佇列 */
export function buildProject(s: MallState, v: GState, asset: string, day: number): Err {
  if (!ASSETS.includes(asset as Asset)) return "沒有這種工程";
  const a = asset as Asset;
  const def = specAsset(a);
  const st = railOf(v);
  if ((st.queue ?? []).length >= RAIL.maxQueue) return `同時施工最多 ${RAIL.maxQueue} 件`;
  const have = planned(v, a);
  if (have >= def.max(s.level)) return `以現在的規模，${def.name}最多 ${def.max(s.level)} ${def.unit}`;
  const tracks = planned(v, "tracks");
  if (a === "stations" && have + 1 > tracks + 1) return "車站最多比區間多一座：先蓋區間";
  if (a === "trains" && have + 1 > tracks * 2) return "編成最多是區間的兩倍：先蓋區間";
  if (walletOf(s, v) < def.cost) return `資金不足（工程款 ${money(def.cost)}）`;
  pay(s, v, def.cost);
  s.today.fixed += def.cost;
  v.profit -= def.cost;
  (st.queue ??= []).push({ id: `${a}${day}${st.queue.length}`, asset: a, start: day, due: day + RAIL.buildDays[a]! });
  return null;
}

/** 中止施工：退 50% 工程款 */
export function cancelProject(s: MallState, v: GState, id: string): Err {
  const st = railOf(v);
  const i = (st.queue ?? []).findIndex((x) => x.id === id);
  if (i < 0) return "找不到這件工程";
  const p = st.queue![i]!;
  const back = Math.round(specAsset(p.asset).cost * 0.5);
  pay(s, v, -back);
  v.profit += back;
  st.queue!.splice(i, 1);
  return null;
}

export const railSim: DeepSim = {
  init(_s, v) {
    v.deep ??= {};
    v.deep.rail = { service: 2, contract: 0, queue: [] };
  },
  daily(s, v, key, c: GCtx, base: GDay): GDay {
    const st = railOf(v);
    const storm = (c.weather?.hours.storm ?? 0) >= 6;
    for (const p of [...(st.queue ?? [])]) {
      if (storm) p.due += 1; // 颱風日停工
      if (c.day >= p.due) {
        v.assets[p.asset] = (v.assets[p.asset] ?? 0) + 1;
        st.queue = st.queue!.filter((x) => x !== p);
        addLog(s, "build", `🚃 「${v.name ?? ALL_VENTURE_BY_KIND.rail!.name}」的${specAsset(p.asset).name}完工了。`);
      }
    }
    return base;
  },
  act(s, v, _key, action, args, day) {
    const st = railOf(v);
    switch (action) {
      case "build":
        return buildProject(s, v, String(args.asset), day);
      case "cancelBuild":
        return cancelProject(s, v, String(args.id));
      case "setService": {
        const n = Number(args.level);
        if (n !== 1 && n !== 2 && n !== 3) return "班次密度要是 1、2、3";
        st.service = n;
        return null;
      }
      case "setContract": {
        const n = Number(args.tier);
        if (n !== 0 && n !== 1 && n !== 2) return "契約等級要是 0、1、2";
        st.contract = n;
        return null;
      }
      default:
        return "沒有這個動作";
    }
  },
};
