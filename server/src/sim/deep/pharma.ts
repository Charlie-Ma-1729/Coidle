// pharma（藥妝・醫療）的深度模擬：開店／診所／配送倉、診所開設許可、備貨天數、醫師、會員點數；每日訊號、庫存與收支。
// 規則在 shared/src/game/deep/pharmaRules.ts。錢一律走 wallet（和 ventureOps 同樣的記帳）。
import {
  CAT_IDS,
  LINK_CATEGORIES,
  PH,
  RND,
  TOPIC_BY_ID,
  labsOf,
  newProject,
  offersOf,
  phaseCost,
  rndOf,
  startPhase,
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
const ASSETS: PharmaAssetId[] = ["store", "clinic", "depot", "lab"];

/** 立項候選每 30 天換一批（依世界種子，所以每座商場看到的不同） */
function refreshOffers(s: MallState, v: GState, day: number): void {
  const d = pharmaOf(v);
  const win = Math.floor(day / RND.offerWindow);
  if (d.offerWin === win && d.offers) return;
  const r = rndOf(d);
  const taken = new Set([...r.projects.map((p) => p.topic), ...r.products.map((p) => p.topic)]);
  d.offers = offersOf(day, s.seed, taken).map((t) => t.id);
  d.offerWin = win;
}

/** 更新「位置」帶來的輸入：氣候區、商場裡的藥妝／診所／美容類店數 */
function refreshLinks(s: MallState, v: GState): void {
  const d = pharmaOf(v);
  d.zone = zoneOfSite(s.site);
  // 自己進駐的店不算「商場的健康／美容店」，避免自己幫自己加客流
  const others = s.shops.filter((x) => !x.tenant?.chain?.vkey.startsWith("pharma"));
  d.link = others.filter((x) => LINK_CATEGORIES.includes(x.category)).length;
  d.clinical = others.filter((x) => x.category === "clinic" || x.category === "dental").length;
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

const spendOut = (s: MallState, v: GState, n: number): void => {
  credit(s, v, -n);
  s.today.fixed += n;
  v.profit -= n;
};

/** 立項：要有空的研究所；從目前的候選題目選一個；付一期成本（全沉沒） */
export function startProjectAct(s: MallState, v: GState, topic: unknown, day: number): Err {
  const d = pharmaOf(v);
  const r = rndOf(d);
  const t = TOPIC_BY_ID[String(topic)];
  if (!t) return "沒有這個題目";
  if (r.projects.length >= Math.min(RND.maxPipes, labsOf(v))) return labsOf(v) === 0 ? "要先蓋研究所" : "研究所都在忙，再蓋一間或等進行中的專案結束";
  const taken = new Set([...r.projects.map((p) => p.topic), ...r.products.map((p) => p.topic)]);
  if (taken.has(t.id)) return "這個題目已經在做或已經上市了";
  refreshOffers(s, v, day);
  if (!(d.offers ?? []).includes(t.id)) return "這個題目現在不在候選名單裡（每 30 天換一批）";
  const cost = phaseCost(t, 1, false, d.clinical ?? 0);
  if (walletOf(s, v) < cost) return `資金不足（${t.kind === "device" ? "認證" : "一期試驗"}要 ${money(cost)}）`;
  const { cost: paid } = newProject(r, t, day, s.seed, d.clinical ?? 0);
  spendOut(s, v, paid);
  d.offers = (d.offers ?? []).filter((x) => x !== t.id);
  return null;
}

/** 關卡：繼續（付下一階段成本）或加碼（成本 +50%、成功率 +10 個百分點、工期 ×0.75） */
export function gateAct(s: MallState, v: GState, id: unknown, boost: boolean, day: number): Err {
  const d = pharmaOf(v);
  const r = rndOf(d);
  const p = r.projects.find((x) => x.id === String(id));
  if (!p || p.state !== "gate") return "這個專案不在等你決定";
  const t = TOPIC_BY_ID[p.topic]!;
  const cost = phaseCost(t, p.phase, boost, d.clinical ?? 0);
  if (walletOf(s, v) < cost) return `資金不足（下一階段要 ${money(cost)}）`;
  const paid = startPhase(p, day, boost, d.clinical ?? 0);
  spendOut(s, v, paid);
  return null;
}

export function abandonAct(v: GState, id: unknown): Err {
  const r = rndOf(pharmaOf(v));
  const p = r.projects.find((x) => x.id === String(id));
  if (!p) return "沒有這個專案";
  r.projects = r.projects.filter((x) => x !== p);
  r.failed += 1;
  r.sunk += p.spent;
  return null;
}

export const pharmaSim: DeepSim = {
  init(s, v, _key, day) {
    v.deep ??= {};
    v.deep.pharma = {};
    initPharma(v);
    refreshLinks(s, v);
    refreshOffers(s, v, day);
  },
  daily(s, v, _key, c: GCtx, base: GDay): GDay {
    const d = pharmaOf(v);
    if (!d.stock) initPharma(v);
    refreshLinks(s, v);
    refreshOffers(s, v, c.day);
    if (d.lic?.state === "pending" && c.day >= (d.lic.due ?? 0)) {
      d.lic = { state: "ok" };
      addLog(s, "info", `🩺 「${v.name ?? "藥妝・醫療"}」的診所開設申報通過了，可以開診所了。`);
    }
    const rate = s.hq?.cardRate ?? 0;
    if (rate > 0) d.card = { rate, mall: s.hq?.cardMallMembers ?? 0 };
    else delete d.card;
    const out = pharmaDay(v, c);
    for (const t of out.logs) addLog(s, "info", `💊 「${v.name ?? "藥妝・醫療"}」${t}`);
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
      case "startProject":
        return startProjectAct(s, v, args.topic, day);
      case "gate":
        return gateAct(s, v, args.id, !!args.boost, day);
      case "abandon":
        return abandonAct(v, args.id);
      case "setQc": {
        const n = Number(args.tier);
        if (n !== 0 && n !== 1 && n !== 2) return "品管等級要是 0、1、2";
        d.qc = n;
        return null;
      }
      case "setSupply": {
        const n = Number(args.tier);
        if (n !== 0 && n !== 1 && n !== 2) return "方案要是 0、1、2";
        d.supply = n;
        return null;
      }
      default:
        return "沒有這個動作";
    }
  },
};
