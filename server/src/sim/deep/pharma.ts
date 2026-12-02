// pharma（藥妝・醫療）的深度模擬：開店／診所／配送倉、診所開設許可、備貨天數、醫師、會員點數；每日訊號、庫存與收支。
// 規則在 shared/src/game/deep/pharmaRules.ts。錢一律走 wallet（和 ventureOps 同樣的記帳）。
import {
  CAT_IDS,
  LINK_CATEGORIES,
  PH,
  specOfKey,
  zoneOfSite,
  clinicsOf,
  initPharma,
  licenseOk,
  pharmaDay,
  pharmaOf,
  type CatId,
  type GCtx,
  type GDay,
  type GState,
  type MallState,
  type PharmaAssetId,
} from "@coidle/shared";
import { addLog } from "../state";
import { credit, walletOf } from "../wallet";
import type { DeepSim } from "./index";

type Err = string | null;
const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;
const ASSETS: PharmaAssetId[] = ["store", "clinic", "depot"];

/** 更新「位置」帶來的輸入：氣候區、商場裡的藥妝／診所／美容類店數 */
function refreshLinks(s: MallState, v: GState): void {
  const d = pharmaOf(v);
  d.zone = zoneOfSite(s.site);
  d.link = s.shops.filter((x) => LINK_CATEGORIES.includes(x.category)).length;
}

export function build(s: MallState, v: GState, key: string, id: unknown, n: unknown): Err {
  if (!ASSETS.includes(id as PharmaAssetId)) return "沒有這種設施";
  const asset = id as PharmaAssetId;
  const spec = specOfKey(key);
  const a = spec?.assets.find((x) => x.id === asset);
  if (!a) return "沒有這種設施";
  const k = Math.max(1, Math.min(10, Math.round(Number(n) || 1)));
  const cur = v.assets[asset] ?? 0;
  const max = a.max(s.level);
  if (cur + k > max) return `以現在的規模，${a.name}最多 ${max} ${a.unit}`;
  if (asset === "clinic" && !licenseOk(pharmaOf(v))) return "診所要先通過開設申報（先按「申請診所開設許可」）";
  const cost = k * a.cost;
  if (walletOf(s, v) < cost) return `資金不足（要 ${money(cost)}）`;
  credit(s, v, -cost);
  s.today.fixed += cost;
  v.profit -= cost;
  v.assets[asset] = cur + k;
  return null;
}

export function sell(s: MallState, v: GState, key: string, id: unknown): Err {
  if (!ASSETS.includes(id as PharmaAssetId)) return "沒有這種設施";
  const asset = id as PharmaAssetId;
  const a = specOfKey(key)?.assets.find((x) => x.id === asset);
  const cur = v.assets[asset] ?? 0;
  if (!a || cur <= 0) return "沒有可以收掉的";
  if (asset === "clinic") {
    // 收診所：醫師數不能超過診所數 × 額外上限
    const d = pharmaOf(v);
    d.doctors = Math.min(d.doctors ?? 0, (cur - 1) * PH.extraDoctorMax);
  }
  const refund = a.cost * a.refund;
  credit(s, v, refund);
  s.today.repairs = Math.max(0, s.today.repairs - refund);
  v.profit += refund;
  v.assets[asset] = cur - 1;
  return null;
}

export function applyClinic(s: MallState, v: GState, day: number): Err {
  const d = pharmaOf(v);
  if (d.lic?.state === "ok") return "診所開設申報已經通過了";
  if (d.lic?.state === "pending") return "申報審查中，等核發";
  if (walletOf(s, v) < PH.licenseFee) return `資金不足（規費與代辦費 ${money(PH.licenseFee)}）`;
  credit(s, v, -PH.licenseFee);
  s.today.fixed += PH.licenseFee;
  v.profit -= PH.licenseFee;
  d.lic = { state: "pending", due: day + PH.licenseDays };
  return null;
}

export const pharmaSim: DeepSim = {
  init(s, v) {
    v.deep ??= {};
    v.deep.pharma = {};
    initPharma(v);
    refreshLinks(s, v);
  },
  daily(s, v, _key, c: GCtx, base: GDay): GDay {
    const d = pharmaOf(v);
    if (!d.stock) initPharma(v);
    refreshLinks(s, v);
    if (d.lic?.state === "pending" && c.day >= (d.lic.due ?? 0)) {
      d.lic = { state: "ok" };
      addLog(s, "info", `🩺 「${v.name ?? "藥妝・醫療"}」的診所開設申報通過了，可以開診所了。`);
    }
    const out = pharmaDay(v, c);
    return { day: base.day, revenue: out.revenue, cost: out.cost, m: out.m };
  },
  act(s, v, key, action, args, day) {
    const d = pharmaOf(v);
    refreshLinks(s, v);
    switch (action) {
      case "build":
        return build(s, v, key, args.asset, args.n);
      case "sell":
        return sell(s, v, key, args.asset);
      case "applyClinic":
        return applyClinic(s, v, day);
      case "setCover": {
        const cat = String(args.cat) as CatId;
        if (!CAT_IDS.includes(cat)) return "沒有這個品類";
        const n = Math.round(Number(args.days));
        if (!Number.isFinite(n) || n < PH.coverMin || n > PH.coverMax) return `備貨天數要在 ${PH.coverMin}–${PH.coverMax} 之間`;
        (d.cover ??= {})[cat] = n;
        return null;
      }
      case "hireDoctor": {
        const cl = clinicsOf(v);
        if (!licenseOk(d) || cl <= 0) return "要先有通過申報的診所";
        if ((d.doctors ?? 0) >= cl * PH.extraDoctorMax) return `每間診所最多再加 ${PH.extraDoctorMax} 位醫師`;
        d.doctors = (d.doctors ?? 0) + 1;
        return null;
      }
      case "fireDoctor":
        if ((d.doctors ?? 0) <= 0) return "沒有額外聘的醫師";
        d.doctors = (d.doctors ?? 0) - 1;
        return null;
      case "setLoyalty": {
        const n = Number(args.tier);
        if (n !== 0 && n !== 1 && n !== 2) return "方案要是 0、1、2";
        d.loyalty = n;
        return null;
      }
      default:
        return "沒有這個動作";
    }
  },
};
