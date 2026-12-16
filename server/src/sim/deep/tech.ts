// tech（科技・電商支付）的深度模擬：蓋／收物流中心、取貨櫃站、支付營運中心；點數、配送費、促銷、資安、開拓團隊方案；每日會員、訂單與支付結算。
// 規則在 shared/src/game/deep/techRules.ts。錢一律走 wallet（和 ventureOps 同樣的記帳）。
import { towerSiteOf, initTech, specOfKey, techDay, techOf, type GCtx, type GDay, type GState, type MallState, type TechAssetId } from "@coidle/shared";
import { credit, walletOf } from "../wallet";
import { interopRailShare } from "../synergy";
import type { DeepSim } from "./index";

type Err = string | null;
const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;
const ASSETS: TechAssetId[] = ["fc", "locker", "hub", "tower", "wifi", "buy"];

/** 商場裡的店數（取貨櫃站與支付的連動輸入） */
function refreshLinks(s: MallState, v: GState): void {
  const d = techOf(v);
  d.link = s.shops.length;
  if (s.site) {
    const t = towerSiteOf(s.site);
    d.towerSub = t.subMult;
    d.towerUp = t.upkeepMult;
  } else {
    delete d.towerSub;
    delete d.towerUp;
  }
}

/** 大數據分析只看已經發生的客流：每日結算時（日報之前）今天的來客組數 */
function refreshMall(s: MallState, v: GState): void {
  techOf(v).mallGroups = s.today.groups;
    techOf(v).railShare = techOf(v).interop === 1 ? interopRailShare(s) : 0; // 點數互通：私鐵持卡比例
}

export function build(s: MallState, v: GState, key: string, id: unknown, n: unknown): Err {
  if (!ASSETS.includes(id as TechAssetId)) return "沒有這種設施";
  const asset = id as TechAssetId;
  const a = specOfKey(key)?.assets.find((x) => x.id === asset);
  if (!a) return "沒有這種設施";
  const k = Math.max(1, Math.min(10, Math.round(Number(n) || 1)));
  const cur = v.assets[asset] ?? 0;
  const max = a.max(s.level);
  if (cur + k > max) return `以現在的規模，${a.name}最多 ${max} ${a.unit}`;
  const cost = k * a.cost;
  if (walletOf(s, v) < cost) return `資金不足（要 ${money(cost)}）`;
  credit(s, v, -cost);
  s.today.fixed += cost;
  v.profit -= cost;
  v.assets[asset] = cur + k;
  return null;
}

export function sell(s: MallState, v: GState, key: string, id: unknown): Err {
  if (!ASSETS.includes(id as TechAssetId)) return "沒有這種設施";
  const asset = id as TechAssetId;
  const a = specOfKey(key)?.assets.find((x) => x.id === asset);
  const cur = v.assets[asset] ?? 0;
  if (!a || cur <= 0) return "沒有可以收掉的";
  const refund = a.cost * a.refund;
  credit(s, v, refund);
  s.today.repairs = Math.max(0, s.today.repairs - refund);
  v.profit += refund;
  v.assets[asset] = cur - 1;
  return null;
}

const tier = (x: unknown, max: number): number | null => {
  const n = Number(x);
  return Number.isInteger(n) && n >= 0 && n <= max ? n : null;
};

export const techSim: DeepSim = {
  init(s, v) {
    v.deep ??= {};
    v.deep.tech = {};
    initTech(v);
    refreshLinks(s, v);
  },
  daily(s, v, _key, c: GCtx, base: GDay): GDay {
    const d = techOf(v);
    if (d.users === undefined) initTech(v);
    refreshLinks(s, v);
    refreshMall(s, v);
    const out = techDay(v, c);
    return { day: base.day, revenue: out.revenue, cost: out.cost, m: out.m };
  },
  act(s, v, key, action, args) {
    const d = techOf(v);
    refreshLinks(s, v);
    switch (action) {
      case "build":
        return build(s, v, key, args.asset, args.n);
      case "sell":
        return sell(s, v, key, args.asset);
      case "setInterop": {
        d.interop = args.on === true || args.on === 1 ? 1 : 0;
        return null;
      }
      case "setPoints": {
        const n = tier(args.tier, 3);
        if (n === null) return "點數方案要是 0–3";
        d.points = n as 0 | 1 | 2 | 3;
        return null;
      }
      case "setShip": {
        const n = tier(args.tier, 2);
        if (n === null) return "配送費方案要是 0–2";
        d.ship = n as 0 | 1 | 2;
        return null;
      }
      case "setPromo": {
        const n = tier(args.tier, 2);
        if (n === null) return "促銷方案要是 0–2";
        d.promo = n as 0 | 1 | 2;
        return null;
      }
      case "setSec": {
        const n = tier(args.tier, 2);
        if (n === null) return "資安等級要是 0–2";
        d.sec = n as 0 | 1 | 2;
        return null;
      }
      case "setPush": {
        const n = tier(args.tier, 2);
        if (n === null) return "開拓團隊強度要是 0–2";
        d.push = n as 0 | 1 | 2;
        return null;
      }
      case "setAna": {
        const n = tier(args.tier, 2);
        if (n === null) return "分析等級要是 0–2";
        if (n > 0 && (v.assets.wifi ?? 0) <= 0) return "要先蓋館內網路節點，才有地方量測客流";
        d.ana = n as 0 | 1 | 2;
        return null;
      }
      default:
        return "沒有這個動作";
    }
  },
};
