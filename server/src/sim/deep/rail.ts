// rail（私鐵與沿線）的深度模擬：施工佇列、路網（哪條線蓋到哪、哪個節點設站）、班次與導流契約的動作。
// 規則與每日營收在 shared/src/game/rail.ts（spec.day，純函式）；路網在 shared/src/game/railNet.ts。
// 錢一律走 wallet；工程款發包時一次付清（退場只退 50%）；颱風日工期順延一天。
import {
  ALL_VENTURE_BY_KIND,
  RAIL,
  RAIL_ROUTES,
  RAIL_ROUTE_IDS,
  SPECS,
  parseRailNode,
  railCanExtend,
  railFirstFreeNode,
  railNetOf,
  railNodeReachable,
  railPlannedSegs,
  type GCtx,
  type GDay,
  type GState,
  type MallState,
  type RailDeep,
  type RailRouteId,
} from "@coidle/shared";
import { addLog } from "../state";
import { pay, walletOf } from "../wallet";
import type { DeepSim } from "./index";

type Err = string | null;
type Asset = "tracks" | "stations" | "trains";
const ASSETS: Asset[] = ["tracks", "stations", "trains"];
const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;
const specAsset = (id: Asset) => SPECS.rail!.assets.find((a) => a.id === id)!;

const railOf = (v: GState): RailDeep => {
  v.deep ??= {};
  return (v.deep.rail ??= {}) as RailDeep;
};

/** 舊存檔第一次動到路網時，把推出來的 segs／nodes 寫進狀態（之後才會精確追蹤） */
function materialize(v: GState): void {
  const st = railOf(v);
  if (st.segs && st.nodes) return;
  const net = railNetOf(v);
  st.segs ??= { ...net.segs };
  st.nodes ??= [...net.stations];
}

/** 現有＋施工中的數量 */
function planned(v: GState, a: Asset): number {
  const q = (railOf(v).queue ?? []).filter((x) => x.asset === a).length;
  return (v.assets[a] ?? 0) + q;
}

export interface BuildOpts {
  route?: string;
  node?: string;
}

/**
 * 發包施工：先檢查數量上限（等級、編成≤區間×2）與同時施工上限，付款後排進佇列。
 * 區間要指定路線（預設湖東線 a）：要先接得到接點、沒到終點；車站要指定節點（沒指定就挑第一個接得到的空節點）：
 * 節點要接得到（含施工中的區間）、還沒有車站、也沒有別件工程在蓋它。
 */
export function buildProject(s: MallState, v: GState, asset: string, day: number, opts: BuildOpts = {}): Err {
  if (!ASSETS.includes(asset as Asset)) return "沒有這種工程";
  const a = asset as Asset;
  const def = specAsset(a);
  const st = railOf(v);
  if ((st.queue ?? []).length >= RAIL.maxQueue) return `同時施工最多 ${RAIL.maxQueue} 件`;
  const have = planned(v, a);
  if (have >= def.max(s.level)) return `以現在的規模，${def.name}最多 ${def.max(s.level)} ${def.unit}`;
  if (a === "trains" && have + 1 > planned(v, "tracks") * 2) return "編成最多是區間的兩倍：先蓋區間";
  let route: RailRouteId | undefined;
  let node: string | undefined;
  const net = railNetOf(v);
  const plan = railPlannedSegs(v);
  if (a === "tracks") {
    route = (opts.route ?? "a") as RailRouteId;
    if (!RAIL_ROUTE_IDS.includes(route)) return "沒有這條路線";
    const why = railCanExtend(route, net.segs, plan);
    if (why) return why;
  } else if (a === "stations") {
    const taken = [...net.stations, ...(st.queue ?? []).filter((q) => q.asset === "stations" && q.node).map((q) => q.node!)];
    node = opts.node ?? railFirstFreeNode(plan, taken) ?? undefined;
    if (!node || !parseRailNode(node)) return "沒有這個節點";
    if (!railNodeReachable(node, plan)) return "這個節點還沒有軌道連到：先蓋區間";
    if (taken.includes(node)) return "這個節點已經有車站了";
  }
  if (walletOf(s, v) < def.cost) return `資金不足（工程款 ${money(def.cost)}）`;
  materialize(v);
  pay(s, v, def.cost);
  s.today.fixed += def.cost;
  v.profit -= def.cost;
  (st.queue ??= []).push({ id: `${a}${day}${st.queue.length}`, asset: a, start: day, due: day + RAIL.buildDays[a]!, ...(route ? { route } : {}), ...(node ? { node } : {}) });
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

/** 完工：資產數量＋路網（區間算進該線、車站記下節點） */
function complete(v: GState, p: NonNullable<RailDeep["queue"]>[number]): void {
  materialize(v);
  const st = railOf(v);
  if (p.asset === "tracks") {
    const r = p.route ?? "a";
    st.segs![r] = (st.segs![r] ?? 0) + 1;
  } else if (p.asset === "stations") {
    const node = p.node ?? railFirstFreeNode(railPlannedSegs(v), st.nodes!) ?? undefined;
    if (node && !st.nodes!.includes(node)) st.nodes!.push(node);
  }
  v.assets[p.asset] = (v.assets[p.asset] ?? 0) + 1;
}

export const railSim: DeepSim = {
  init(_s, v) {
    v.deep ??= {};
    v.deep.rail = { service: 2, contract: 0, queue: [], segs: { a: 0, b: 0, c: 0 }, nodes: [] } satisfies RailDeep;
  },
  daily(s, v, _key, c: GCtx, base: GDay): GDay {
    const st = railOf(v);
    const storm = (c.weather?.hours.storm ?? 0) >= 6;
    for (const p of [...(st.queue ?? [])]) {
      if (storm) p.due += 1; // 颱風日停工
      if (c.day >= p.due) {
        st.queue = st.queue!.filter((x) => x !== p);
        complete(v, p);
        const where = p.asset === "tracks" ? `（${RAIL_ROUTES[p.route ?? "a"].name}）` : "";
        addLog(s, "build", `🚃 「${v.name ?? ALL_VENTURE_BY_KIND.rail!.name}」的${specAsset(p.asset).name}${where}完工了。`);
      }
    }
    return base;
  },
  act(s, v, _key, action, args, day) {
    const st = railOf(v);
    switch (action) {
      case "build":
        return buildProject(s, v, String(args.asset), day, { route: args.route === undefined ? undefined : String(args.route), node: args.node === undefined ? undefined : String(args.node) });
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
