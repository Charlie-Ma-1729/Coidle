// estate（不動產開發）的深度模擬：買地、發包蓋大樓、中止、拆除、賣地、商場連動契約；完工時建物上線。
// 規則與每日收支在 shared/src/game/estate.ts（spec.day，純函式）。錢一律走 wallet；颱風日工期順延一天。
import {
  ALL_VENTURE_BY_KIND,
  ESTATE,
  SITE,
  SITE_FEATURE,
  siteLandPrice,
  siteOf,
  buildCostOf,
  isPref,
  landIndex,
  lotCostOf,
  lotsMax,
  prefName,
  type PrefId,
  type EstateBuilding,
  type EstateDeep,
  type EstateDistrict,
  type EstateLot,
  type GCtx,
  type GDay,
  type GState,
  type MallState,
} from "@coidle/shared";
import { addLog } from "../state";
import { pay, walletOf } from "../wallet";
import type { DeepSim } from "./index";

type Err = string | null;
const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;
const DISTRICTS = Object.keys(ESTATE.districts) as EstateDistrict[];
const KINDS = Object.keys(ESTATE.buildings) as EstateBuilding[];
const ASSET_OF: Record<EstateBuilding, string> = { housing: "housing", office: "offices" };

const deepOf = (v: GState): EstateDeep => {
  v.deep ??= {};
  return (v.deep.estate ??= {}) as EstateDeep;
};
const lotsOf = (v: GState): EstateLot[] => (deepOf(v).lots ??= []);
const findLot = (v: GState, id: unknown): EstateLot | undefined => lotsOf(v).find((l) => l.id === String(id));
const queueLen = (v: GState): number => lotsOf(v).filter((l) => l.build).length;
const spendOut = (s: MallState, v: GState, n: number): void => {
  pay(s, v, n);
  s.today.fixed += n;
  v.profit -= n;
};
const takeBack = (s: MallState, v: GState, n: number): void => {
  pay(s, v, -n);
  v.profit += n;
};
const setAsset = (v: GState, id: string, delta: number): void => {
  v.assets[id] = Math.max(0, (v.assets[id] ?? 0) + delta);
};

export function buyLot(s: MallState, v: GState, district: string, pref: unknown): Err {
  if (!DISTRICTS.includes(district as EstateDistrict)) return "沒有這個地區";
  if (!isPref(pref)) return "要選一個都道府縣";
  const cost = lotCostOf(district as EstateDistrict, pref);
  const max = lotsMax(s.level);
  if (lotsOf(v).length >= max) return `以現在的規模，最多持有 ${max} 塊地`;
  if (walletOf(s, v) < cost) return `資金不足（地價 ${money(cost)}）`;
  const st = deepOf(v);
  const seq = (st.seq ?? 0) + 1;
  st.seq = seq;
  spendOut(s, v, cost);
  lotsOf(v).push({ id: `L${seq}`, district: district as EstateDistrict, pref: pref as PrefId });
  setAsset(v, "lots", 1);
  return null;
}

export function buildOn(s: MallState, v: GState, lotId: unknown, kind: unknown, day: number): Err {
  const lot = findLot(v, lotId);
  if (!lot) return "沒有這塊地";
  if (!KINDS.includes(kind as EstateBuilding)) return "沒有這種建物";
  if (lot.building) return "這塊地已經有建物了";
  if (lot.build) return "這塊地正在施工";
  if (queueLen(v) >= ESTATE.maxQueue) return `同時施工最多 ${ESTATE.maxQueue} 件`;
  const b = ESTATE.buildings[kind as EstateBuilding];
  const cost = buildCostOf(kind as EstateBuilding, lot.pref);
  if (walletOf(s, v) < cost) return `資金不足（工程款 ${money(cost)}）`;
  spendOut(s, v, cost);
  lot.build = { kind: kind as EstateBuilding, start: day, due: day + b.days };
  return null;
}

export function cancelBuild(s: MallState, v: GState, lotId: unknown): Err {
  const lot = findLot(v, lotId);
  if (!lot?.build) return "這塊地沒有施工中的案子";
  takeBack(s, v, Math.round(buildCostOf(lot.build.kind, lot.pref) * ESTATE.cancelRefund));
  delete lot.build;
  return null;
}

export function demolish(s: MallState, v: GState, lotId: unknown): Err {
  const lot = findLot(v, lotId);
  if (!lot?.building) return "這塊地沒有完工的建物";
  takeBack(s, v, Math.round(buildCostOf(lot.building, lot.pref) * ESTATE.demolishRefund));
  setAsset(v, ASSET_OF[lot.building], -1);
  delete lot.building;
  delete lot.since;
  return null;
}

/** 賣地：只能賣空地；價格＝取得成本 × 0.9 × 地價指數（指數低時賣會虧，高時才賺一點） */
export function sellLot(s: MallState, v: GState, lotId: unknown, day: number): Err {
  const lot = findLot(v, lotId);
  if (!lot) return "沒有這塊地";
  if (lot.building || lot.build) return "只能賣空地：先拆除建物或中止施工";
  const price = Math.round(lotCostOf(lot.district, lot.pref) * ESTATE.landSale * landIndex(day, lot.pref));
  takeBack(s, v, price);
  deepOf(v).lots = lotsOf(v).filter((l) => l !== lot);
  setAsset(v, "lots", -1);
  return null;
}

/**
 * 買下自己商場所在地（階段 7.5d 自有地）：事業現金 → 系統（和稅金同類的離開遊戲現金，不是跨玩家路徑）。
 * 買下後商場免付地租；價款不計入事業資產（不虛增估值）。賣回退 SITE.landSellPct，差額留在系統。
 */
/** 集團本部買賣的是某座持股 100% 商場的地：回傳那一列（地的狀態寫回該商場由伺服器做） */
const hqLandTarget = (s: MallState, mallId: unknown) => s.hq?.wholly?.find((w) => w.id === Number(mallId));

export function buyMallLand(s: MallState, v: GState, day: number, mallId?: unknown): Err {
  if (!SITE_FEATURE.enabled) return "車站位置還沒開放";
  if (s.hq) {
    const t = hqLandTarget(s, mallId);
    if (!t) return "要指定一座集團持股 100% 的商場";
    const station = siteOf(t.site);
    if (!station || !t.site) return "這座商場還沒有所在車站";
    if (t.site.owned) return "這塊地已經是自己的了";
    if (t.site.landlord !== undefined) return "這塊地是別的集團的，不能買";
    const cost = Math.round(siteLandPrice(station, day, t.site.crowd ?? 0));
    if (walletOf(s, v) < cost) return `資金不足（地價 ${money(cost)}）`;
    spendOut(s, v, cost);
    t.site = { ...t.site, owned: true, landPrice: cost };
    addLog(s, "info", `🏞️ 「${v.name ?? ALL_VENTURE_BY_KIND.estate!.name}」替「${t.name}」買下了 ${station.name} 站的商場用地（${money(cost)}），之後免付地租。`);
    return null;
  }
  const st = siteOf(s.site);
  if (!st || !s.site) return "商場還沒有所在車站";
  if (s.site.owned) return "這塊地已經是自己的了";
  const price = Math.round(siteLandPrice(st, day, s.site.crowd ?? 0));
  if (walletOf(s, v) < price) return `資金不足（地價 ${money(price)}）`;
  spendOut(s, v, price);
  s.site = { ...s.site, owned: true, landPrice: price };
  addLog(s, "info", `🏞️ 「${v.name ?? ALL_VENTURE_BY_KIND.estate!.name}」買下了 ${st.name} 站的商場用地（${money(price)}），之後免付地租。`);
  return null;
}

export function sellMallLand(s: MallState, v: GState, mallId?: unknown): Err {
  if (s.hq) {
    const t = hqLandTarget(s, mallId);
    if (!t) return "要指定一座集團持股 100% 的商場";
    if (!t.site?.owned) return "商場用地不是自己的";
    const price = Math.round((t.site.landPrice ?? 0) * SITE.landSellPct);
    takeBack(s, v, price);
    const { owned: _o2, landPrice: _p2, ...left } = t.site;
    t.site = left;
    addLog(s, "info", `🏞️ 賣回「${t.name}」的商場用地，收回 ${money(price)}，之後要付地租。`);
    return null;
  }
  if (!s.site?.owned) return "商場用地不是自己的";
  const back = Math.round((s.site.landPrice ?? 0) * SITE.landSellPct);
  takeBack(s, v, back);
  const { owned: _o, landPrice: _p, ...rest } = s.site;
  s.site = rest;
  addLog(s, "info", `🏞️ 賣回商場用地，收回 ${money(back)}，之後要付地租。`);
  return null;
}

function complete(s: MallState, v: GState, lot: EstateLot, day: number): void {
  const kind = lot.build!.kind;
  delete lot.build;
  lot.building = kind;
  lot.since = day;
  setAsset(v, ASSET_OF[kind], 1);
  addLog(s, "build", `🏙️ 「${v.name ?? ALL_VENTURE_BY_KIND.estate!.name}」的${ESTATE.buildings[kind].name}（${prefName(lot.pref)}・${ESTATE.districts[lot.district].name}）完工了，開始招租。`);
}

export const estateSim: DeepSim = {
  init(_s, v) {
    v.deep ??= {};
    v.deep.estate = { lots: [], tieUp: 0, seq: 0 } satisfies EstateDeep;
  },
  daily(s, v, _key, c: GCtx, base: GDay): GDay {
    const storm = (c.weather?.hours.storm ?? 0) >= 6;
    for (const lot of [...lotsOf(v)]) {
      if (!lot.build) continue;
      if (storm) lot.build.due += 1; // 颱風日停工
      if (c.day >= lot.build.due) complete(s, v, lot, c.day);
    }
    return base;
  },
  act(s, v, _key, action, args, day) {
    switch (action) {
      case "buyLot":
        return buyLot(s, v, String(args.district), args.pref);
      case "build":
        return buildOn(s, v, args.lot, args.kind, day);
      case "cancelBuild":
        return cancelBuild(s, v, args.lot);
      case "demolish":
        return demolish(s, v, args.lot);
      case "sellLot":
        return sellLot(s, v, args.lot, day);
      case "buyMallLand":
        return buyMallLand(s, v, day, args.mallId);
      case "sellMallLand":
        return sellMallLand(s, v, args.mallId);
      case "setTieUp": {
        const n = Number(args.tier);
        if (n !== 0 && n !== 1 && n !== 2) return "契約等級要是 0、1、2";
        deepOf(v).tieUp = n;
        return null;
      }
      default:
        return "沒有這個動作";
    }
  },
};
