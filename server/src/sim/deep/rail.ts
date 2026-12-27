// rail（私鐵與沿線）的深度模擬：施工佇列、單一路線的路網（蓋到第幾段、哪些節點設站）、班次與導流契約的動作。
// 規則與每日營收在 shared/src/game/rail.ts（spec.day，純函式）；路線目錄在 shared/src/game/railLines.ts。
// 路線的營業許可（全服每條線只有一家）由 server/src/world/railLines.ts 的服務登記，成功後呼叫這裡的 grantLicense 寫進事業。
// 錢一律走 wallet；工程款發包時一次付清（退場只退 50%）；颱風日工期順延一天。
import {
  ALL_VENTURE_BY_KIND,
  CARD_TRANSIT,
  cleanCardName,
  RAIL,
  THROUGH,
  assetOf,
  type ThroughId,
  RAIL_LINE_BY_ID,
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
} from "@coidle/shared";
import { addLog } from "../state";
import { pay, walletOf } from "../wallet";
import type { DeepSim } from "./index";

type Err = string | null;
type Asset = "tracks" | "stations" | "trains";
const ASSETS: Asset[] = ["tracks", "stations", "trains"];
const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;
const specAsset = (id: Asset | "counter") => SPECS.rail!.assets.find((a) => a.id === id)!;

const railOf = (v: GState): RailDeep => {
  v.deep ??= {};
  return (v.deep.rail ??= {}) as RailDeep;
};

/** 把推出來的 segs／nodes 寫進狀態（舊存檔第一次動到路網時）；segs 一律存成數字 */
function materialize(v: GState): void {
  const st = railOf(v);
  if (typeof st.segs === "number" && st.nodes) return;
  const net = railNetOf(v);
  st.segs = net.segs;
  st.nodes = [...net.stations];
}

/** 現有＋施工中的數量 */
function planned(v: GState, a: Asset): number {
  const q = (railOf(v).queue ?? []).filter((x) => x.asset === a).length;
  return (v.assets[a] ?? 0) + q;
}

/** 這個事業能不能取得這條線的營業許可（登記由 world 服務做）：回傳不能的理由；fee＝許可費 */
export function licenseBlocker(s: MallState, v: GState, lineId: string): Err {
  const def = RAIL_LINE_BY_ID[lineId];
  if (!def) return "沒有這條路線";
  if (def.listed) return `${def.name}已經由上市的${def.listed.company}經營`;
  if (railOf(v).line) return "這個事業已經有路線了（一個事業只經營一條線）";
  if ((v.assets.tracks ?? 0) > def.nodes.length - 1) return "事業現有的區間比這條線還長，換一條更長的線";
  if ((v.assets.stations ?? 0) > def.nodes.length) return "事業現有的車站比這條線的節點還多，換一條更長的線";
  if (walletOf(s, v) < def.license) return `資金不足（許可費 ${money(def.license)}）`;
  return null;
}

/** 領許可：付許可費（系統回收）、記下路線。舊存檔既有的區間與車站接到這條線的起點。 */
export function grantLicense(s: MallState, v: GState, lineId: string): void {
  const def = RAIL_LINE_BY_ID[lineId]!;
  const net = railNetOf(v); // 領許可前先看舊資料（舊存檔的區間數與車站）
  const st = railOf(v);
  pay(s, v, def.license);
  s.today.fixed += def.license;
  v.profit -= def.license;
  st.line = lineId;
  st.segs = Math.min(net.segs, def.nodes.length - 1);
  st.nodes = net.line === null ? net.stations.map((id) => `${lineId}.${id.split(".")[1]}`) : [];
  addLog(s, "build", `🚃 「${v.name ?? ALL_VENTURE_BY_KIND.rail!.name}」取得了「${def.name}」的營業許可。`);
}

export interface BuildOpts {
  node?: string;
  /** 編成買中古車 */
  used?: boolean;
}

/**
 * 發包施工：先檢查數量上限（等級、編成≤區間×2）與同時施工上限，付款後排進佇列。
 * 區間：沿著這條線從起點一段段往下蓋，要先領到路線許可、沒到終點。
 * 車站：要指定節點（沒指定就挑第一個接得到的空節點）：節點要接得到（含施工中的區間）、還沒有車站、也沒有別件工程在蓋它。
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
  const net = railNetOf(v);
  const plan = railPlannedSegs(v);
  let node: string | undefined;
  if (a === "tracks") {
    const why = railCanExtend(st.line ?? null, plan);
    if (why) return why;
  } else if (a === "stations") {
    if (!st.line) return "還沒取得路線的營業許可";
    const taken = [...net.stations, ...(st.queue ?? []).filter((q) => q.asset === "stations" && q.node).map((q) => q.node!)];
    node = opts.node ?? railFirstFreeNode(st.line, plan, taken) ?? undefined;
    if (!node || !parseRailNode(node)) return "沒有這個節點";
    if (!railNodeReachable(node, st.line, plan)) return "這個節點還沒有軌道連到：先蓋區間";
    if (taken.includes(node)) return "這個節點已經有車站了";
  }
  const used = a === "trains" && !!opts.used;
  const price = used ? Math.round(def.cost * RAIL.usedCar.price) : def.cost;
  if (walletOf(s, v) < price) return `資金不足（工程款 ${money(price)}）`;
  if (st.line) materialize(v);
  pay(s, v, price);
  s.today.fixed += price;
  v.profit -= price;
  (st.queue ??= []).push({ id: `${a}${day}${st.queue.length}`, asset: a, start: day, due: day + (used ? RAIL.usedCar.days : RAIL.buildDays[a]!), ...(node ? { node } : {}), ...(used ? { used } : {}) });
  return null;
}

/** 中止施工：退 50% 工程款 */
export function cancelProject(s: MallState, v: GState, id: string): Err {
  const st = railOf(v);
  const i = (st.queue ?? []).findIndex((x) => x.id === id);
  if (i < 0) return "找不到這件工程";
  const p = st.queue![i]!;
  const back = Math.round(specAsset(p.asset).cost * (p.used ? RAIL.usedCar.price : 1) * 0.5);
  pay(s, v, -back);
  v.profit += back;
  st.queue!.splice(i, 1);
  return null;
}

/** 完工：資產數量＋路網（區間數、車站記下節點） */
function complete(v: GState, p: NonNullable<RailDeep["queue"]>[number]): void {
  const st = railOf(v);
  if (p.used) st.used = (st.used ?? 0) + 1;
  if (st.line) {
    materialize(v);
    if (p.asset === "tracks") st.segs = (st.segs ?? 0) + 1;
    else if (p.asset === "stations") {
      const node = p.node ?? railFirstFreeNode(st.line, railPlannedSegs(v), st.nodes!) ?? undefined;
      if (node && !st.nodes!.includes(node)) st.nodes!.push(node);
    }
  }
  v.assets[p.asset] = (v.assets[p.asset] ?? 0) + 1;
}

export const railSim: DeepSim = {
  init(_s, v) {
    v.deep ??= {};
    v.deep.rail = { service: 2, contract: 0, queue: [] } satisfies RailDeep;
  },
  daily(s, v, _key, c: GCtx, base: GDay): GDay {
    const st = railOf(v);
    const storm = (c.weather?.hours.storm ?? 0) >= 6;
    if (st.refit && st.refit <= c.day) {
      delete st.refit;
      st.used = Math.max(0, (st.used ?? 0) - 1);
    }
    for (const p of [...(st.queue ?? [])]) {
      if (storm) p.due += 1; // 颱風日停工
      if (c.day >= p.due) {
        st.queue = st.queue!.filter((x) => x !== p);
        complete(v, p);
        addLog(s, "build", `🚃 「${v.name ?? ALL_VENTURE_BY_KIND.rail!.name}」的${specAsset(p.asset).name}完工了。`);
      }
    }
    // 協同收入：廣告的車廂看板租金、飯店的套票分潤（付款方已記成本，這裡記營收）
    const ib = st.inbox;
    const extra = Math.round((ib?.ads ?? 0) + (ib?.pkg ?? 0) + (ib?.card ?? 0));
    if (ib && extra !== 0) {
      st.earned = { ads: (st.earned?.ads ?? 0) + (ib.ads ?? 0), pkg: (st.earned?.pkg ?? 0) + (ib.pkg ?? 0), card: (st.earned?.card ?? 0) + (ib.card ?? 0) };
      delete st.inbox;
      return { ...base, revenue: base.revenue + extra };
    }
    return base;
  },
  act(s, v, _key, action, args, day) {
    const st = railOf(v);
    switch (action) {
      case "build":
        return buildProject(s, v, String(args.asset), day, { node: args.node === undefined ? undefined : String(args.node), used: args.used === true });
      case "through": {
        const t = THROUGH[String(args.partner) as ThroughId];
        if (!t) return "沒有這個對象";
        const st = railOf(v);
        if (st.through?.some((x) => x.id === args.partner)) return "已經簽過了";
        if (assetOf(v, "stations") < t.stations) return `車站要有 ${t.stations} 座以上`;
        if (walletOf(s, v) < t.fee) return "事業的資金不足";
        pay(s, v, t.fee);
        s.today.fixed += t.fee;
        v.profit -= t.fee;
        (st.through ??= []).push({ id: args.partner as ThroughId, since: day + t.days });
        addLog(s, "info", `🚆 與${t.name}簽下直通運轉協定，${t.days} 天後開始。`);
        return null;
      }
      case "refitTrain": {
        const st = railOf(v);
        if (!(st.used ?? 0)) return "沒有中古車要整修";
        if (st.refit) return "已經有一組在整修";
        const price = Math.round(specAsset("trains").cost * RAIL.usedCar.refitPrice);
        if (walletOf(s, v) < price) return `資金不足（${money(price)}）`;
        pay(s, v, price);
        s.today.fixed += price;
        v.profit -= price;
        st.refit = day + RAIL.usedCar.refitDays;
        return null;
      }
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
      case "buyCounter": {
        const def = specAsset("counter");
        const have = v.assets.counter ?? 0;
        if (s.level < CARD_TRANSIT.minLevel) return `商場 Lv${CARD_TRANSIT.minLevel} 才能設交通卡發卡櫃台`;
        if (have >= def.max(s.level)) return `以現在的規模，${def.name}最多 ${def.max(s.level)} ${def.unit}`;
        if (!st.line || (v.assets.tracks ?? 0) < 1) return "要先取得路線並蓋好區間，才能發行交通卡";
        if (walletOf(s, v) < def.cost) return `資金不足（${def.name} ${money(def.cost)}）`;
        pay(s, v, def.cost);
        s.today.fixed += def.cost;
        v.profit -= def.cost;
        v.assets.counter = have + 1;
        st.card ??= { tier: 1, share: 0 };
        return null;
      }
      case "setCard": {
        const n = Number(args.tier);
        if (n !== 0 && n !== 1 && n !== 2) return "折扣檔位要是 0、1、2";
        if (!(v.assets.counter ?? 0)) return "還沒有發卡櫃台";
        (st.card ??= { share: 0 }).tier = n;
        return null;
      }
      case "setCardInterop": {
        if (!(v.assets.counter ?? 0)) return "還沒有發卡櫃台";
        (st.card ??= { tier: 1, share: 0 }).interop = args.on === true || args.on === 1 ? 1 : 0;
        return null;
      }
      case "nameCard": {
        const name = cleanCardName(args.name);
        if (name === null) return `卡名要 1–${CARD_TRANSIT.nameMax} 字，不能有特殊符號`;
        if (!(v.assets.counter ?? 0)) return "還沒有發卡櫃台";
        (st.card ??= { tier: 1, share: 0 }).name = name;
        return null;
      }
      default:
        return "沒有這個動作";
    }
  },
};
